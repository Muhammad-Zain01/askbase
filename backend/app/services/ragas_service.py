"""Provider-specific Ragas adapter. No database or HTTP routing logic lives here."""
import asyncio
import math
import os
from importlib.metadata import version
from threading import Lock

from app.core.errors import ServiceError, failure_kind, is_provider_outage, known_cause, safe_error_message
from typing import Literal

from app.schemas.model_roles import ChatModel, EmbeddingProfile
from app.repositories.provider_repository import ProviderRepository
from app.services.evaluation_generation import grounded_cases, question_generator
from app.services.evaluation_judging import judge_verdicts
from app.services.model_service import checked_embeddings
from app.services.model_usage import AsyncModelClient, ModelCall, ModelClient
from app.services.usage_service import UsageRecorder, current_scope

# Disable optional Ragas telemetry; document content belongs to this application.
os.environ.setdefault("RAGAS_DO_NOT_TRACK", "true")


# Output limits for the generating and judging models. A judge reply that is cut off short is reported as a judge
# error (never as a zero score), so a limit that is too low shows up in reports instead of silently lowering scores.
GENERATOR_MAX_TOKENS = 4096
JUDGE_MAX_TOKENS = 8192


def judge_failure(error: Exception) -> str:
    # Keep optional judge dependencies lazy and isolate their exception vocabulary here.
    from instructor.core.exceptions import IncompleteOutputException, InstructorRetryException

    if isinstance(error, IncompleteOutputException):
        return "incomplete_output"
    if isinstance(error, InstructorRetryException) and known_cause(error) is None:
        return "invalid_output"
    return failure_kind(error)


class GenerationEmbeddings:
    def __init__(self, client, profile: EmbeddingProfile):
        self.client = client
        self.profile = profile

    def create(self, **options):
        result = self.client.create(**options)
        inputs = options["input"]
        count = 1 if isinstance(inputs, str) else len(inputs)
        result.data = checked_embeddings(result.data, count, self.profile)
        return result


class AsyncEmbeddings:
    """Ragas may use several event loops. Share the thread-safe job client and its lifetime."""

    def __init__(self, embeddings):
        self.embeddings = embeddings

    async def create(self, **options):
        return await asyncio.to_thread(self.embeddings.create, **options)


class RagasService:
    def __init__(self, providers: ProviderRepository, recorder: UsageRecorder):
        self.recorder = recorder
        self.providers = providers

    @staticmethod
    def grading_info():
        """What a report must record about how it was graded, read from what is installed rather than typed in."""
        return {"ragas_version": version("ragas"), "judge_max_tokens": JUDGE_MAX_TOKENS}

    def options(self, org_id: str, config: dict, role: Literal["generator", "judge", "embedding"]) -> dict:
        if role == "embedding":
            profile = EmbeddingProfile.model_validate(config["embedding_profile"])
            profile.require_supported()
            provider, slot = profile.provider, config["embedding_slot"]
        else:
            provider, slot = config[role + "_provider"], "primary"
        return self.providers.options(org_id, provider, slot, timeout=config["timeout"], max_retries=config["retries"])

    @staticmethod
    def meter(llm, usage):
        lock = Lock()
        def record(response):
            tokens = getattr(response, "usage", None)
            if tokens is None:
                return
            with lock:
                for key in ("prompt_tokens", "completion_tokens", "total_tokens"):
                    usage[key] = usage.get(key, 0) + (getattr(tokens, key, 0) or 0)
                usage["responses"] = usage.get("responses", 0) + 1
        llm.client.on("completion:response", record)

    def generate(self, org_id, passages, config, usage=None):
        try:
            with self.recorder.within(org_id, "generation"):
                return self._generate(org_id, passages, config, usage)
        except Exception as exc:
            if known_cause(exc) is not None:
                raise  # the provider, Qdrant or this app already has a readable message for it
            raise ServiceError(502, "The generator model could not produce usable questions. Try a different generator model or fewer questions, then retry.") from exc

    def _generate(self, org_id, passages, config, usage=None):
        from langchain_core.documents import Document
        from langchain_openai import OpenAIEmbeddings
        from openai import OpenAI
        from ragas.llms import llm_factory
        from ragas.embeddings import LangchainEmbeddingsWrapper
        from ragas.run_config import RunConfig

        writer = ChatModel.resolve(config["generator_provider"], config["generator_model"])
        profile = EmbeddingProfile.model_validate(config["embedding_profile"])
        options = self.options(org_id, config, "generator")
        vector_options = self.options(org_id, config, "embedding")
        scope = current_scope(org_id)
        generation = ModelCall(scope, writer.provider, "generate", writer.model)
        embedding = ModelCall(scope, profile.provider, "embed_generation", profile.model)
        review = ModelCall(scope, writer.provider, "review", writer.model)
        totals = usage if usage is not None else {}

        def generator_model(client):
            model = llm_factory(writer.transport_id, client=client,
                                max_tokens=GENERATOR_MAX_TOKENS, max_retries=config["retries"] + 1)
            self.meter(model, totals)
            return model

        with (OpenAI(**options, http_client=ModelClient(generation)) as client,
              OpenAI(**vector_options, http_client=ModelClient(embedding)) as vectors):
            llm = generator_model(client)
            checked = GenerationEmbeddings(vectors.embeddings, profile)
            embeddings = OpenAIEmbeddings(
                **vector_options, model=profile.transport_id,
                client=checked, async_client=AsyncEmbeddings(checked),
                check_embedding_ctx_length=False,
                model_kwargs={"encoding_format": "float"},
            )
            generator = question_generator(llm, LangchainEmbeddingsWrapper(embeddings))
            generated = generator.generate_with_chunks(
                [Document(page_content=p["text"], metadata={k: v for k, v in p.items() if k != "text"}) for p in passages],
                testset_size=config["question_count"],
                run_config=RunConfig(timeout=config["timeout"], max_retries=config["retries"], max_workers=config["concurrency"]),
                raise_exceptions=True,
            )
        with OpenAI(**options, http_client=ModelClient(review)) as reviewer:
            cases = grounded_cases(generated.samples, passages, generator_model(reviewer), config["question_count"])
        if not cases:
            raise ServiceError(422, "No generated question passed the evidence review. Try another document or generate a new batch.")
        return cases

    def score(self, org_id, case, execution, config, usage=None):
        with self.recorder.within(org_id, "evaluation"):
            return asyncio.run(self._score(org_id, case, execution, config, usage))

    async def _score(self, org_id, case, execution, config, usage=None):
        from openai import AsyncOpenAI
        from ragas.llms import llm_factory
        from ragas.metrics.collections import ContextPrecision, ContextRecall, Faithfulness, FactualCorrectness

        scores = {}
        if case["kind"] != "answer":
            scores = {name: {"value": None, "status": "not_applicable", "reason": "Behavior case."} for name in config["metrics"]}
            expected = "conversation" if case["kind"] == "greeting" else "insufficient_information"
            passed = execution.get("kind") == expected and not execution["citations"]
            scores["expected_behavior"] = {"value": float(passed), "status": "scored", "reason": "Checks response kind and absence of citations; review wording manually."}
            return scores
        contexts = [p["text"] for p in execution["retrieved_contexts"]]
        judge = ChatModel.resolve(config["judge_provider"], config["judge_model"])
        call = ModelCall(current_scope(org_id), judge.provider, "judge", judge.model)
        async with AsyncOpenAI(**self.options(org_id, config, "judge"), http_client=AsyncModelClient(call)) as client:
            llm = llm_factory(judge.transport_id, client=client, max_tokens=JUDGE_MAX_TOKENS, max_retries=config["retries"] + 1)
            self.meter(llm, usage if usage is not None else {})
            responses = []
            generate = llm.agenerate

            async def record_verdict(prompt, response_model):
                response = await generate(prompt, response_model)
                responses.append(response)
                return response

            llm.agenerate = record_verdict
            common = dict(user_input=case["question"], reference=case["reference_answer"], retrieved_contexts=contexts)
            metrics = {
                "context_precision": (ContextPrecision(llm=llm), common),
                "context_recall": (ContextRecall(llm=llm), common),
                "faithfulness": (Faithfulness(llm=llm), dict(user_input=case["question"], response=execution["answer"], retrieved_contexts=contexts)),
                "factual_correctness": (FactualCorrectness(llm=llm), dict(response=execution["answer"], reference=case["reference_answer"])),
            }
            for name in config["metrics"]:
                if not contexts and name in ("context_precision", "context_recall"):
                    scores[name] = {"value": 0.0, "status": "scored", "reason": "No passages retrieved for an answerable case."}
                    continue
                if name == "faithfulness" and execution.get("kind") == "insufficient_information":
                    scores[name] = {"value": None, "status": "not_applicable", "reason": "Abstention: use correctness to detect a missed answer."}
                    continue
                try:
                    metric, arguments = metrics[name]
                    responses.clear()
                    result = await asyncio.wait_for(metric.ascore(**arguments), timeout=config["timeout"] * 4)
                    value = float(result.value)
                    if not math.isfinite(value):
                        raise ValueError("Non-finite score")
                    scores[name] = {"value": value, "status": "scored", "reason": result.reason}
                    if verdicts := judge_verdicts(name, responses):
                        scores[name]["verdicts"] = verdicts
                except Exception as exc:
                    if is_provider_outage(exc):
                        raise  # every other question would fail the same way: let the job stop and say why
                    scores[name] = {"value": None, "status": "error", "error_type": judge_failure(exc),
                                    "reason": safe_error_message(exc)}
        return scores
