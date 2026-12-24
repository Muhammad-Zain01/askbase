"""Direct Messages and generateContent transports for the existing LangChain agent."""
import json
from typing import Any
from uuid import uuid4

import httpx
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage, SystemMessage, ToolMessage
from langchain_core.outputs import ChatGeneration, ChatResult
from langchain_core.utils.function_calling import convert_to_openai_tool
from pydantic import Field, PrivateAttr, SecretStr

from app.core.errors import ServiceError, TIMEOUT
from app.core.providers import PROVIDERS
from app.schemas.model_roles import ChatModel
from app.schemas.usage import Quantities, model_usage
from app.services.usage_service import Scope, measure_async

INVALID = "The model did not return a usable answer. Try a different question or model."
MAX_REPLY_BYTES = 2 * 1024 * 1024
# Where a message keeps the provider's own form of its tool calls, signatures included.
PARTS = "native_parts"


def token_sum(usage: dict, required: str, *optional: str) -> int | None:
    counts = [usage.get(required), *(usage.get(name, 0) for name in optional)]
    if all(type(value) is int and value >= 0 for value in counts):
        return sum(counts)
    return None


def quantities(data: dict, anthropic: bool) -> Quantities:
    usage = data.get("usage" if anthropic else "usageMetadata")
    if not isinstance(usage, dict):
        return Quantities()
    if anthropic:
        inputs = token_sum(usage, "input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens")
        outputs = usage.get("output_tokens")
        cached, written = usage.get("cache_read_input_tokens"), usage.get("cache_creation_input_tokens")
        reasoning = None
    else:
        inputs = usage.get("promptTokenCount")
        outputs = token_sum(usage, "candidatesTokenCount", "thoughtsTokenCount")
        cached, written = usage.get("cachedContentTokenCount"), None
        reasoning = usage.get("thoughtsTokenCount")
    return model_usage(dict(prompt_tokens=inputs, completion_tokens=outputs,
                            prompt_tokens_details=dict(cached_tokens=cached, cache_write_tokens=written),
                            completion_tokens_details=dict(reasoning_tokens=reasoning)))


class NativeChat(BaseChatModel):
    """One instance per turn. The signed parts of a tool call stay on its message, which never outlives the turn."""

    reference: ChatModel
    credential: SecretStr = Field(exclude=True, repr=False)
    scope: Scope = Field(exclude=True, repr=False)
    root_async_client: httpx.AsyncClient = Field(exclude=True, repr=False)
    _names: dict[str, str] = PrivateAttr(default_factory=dict)

    @property
    def _llm_type(self) -> str:
        return self.reference.provider

    def _get_ls_params(self, stop=None, **kwargs):
        """The names a trace shows for this call. LangChain cannot read them from `reference`."""
        return {**super()._get_ls_params(stop=stop, **kwargs), "ls_provider": self.reference.provider,
                "ls_model_name": self.reference.model}

    @property
    def anthropic(self) -> bool:
        return self.reference.provider == "anthropic"

    def bind_tools(self, tools, **kwargs):
        declarations = []
        for tool in tools:
            function = convert_to_openai_tool(tool)["function"]
            schema = "input_schema" if self.anthropic else "parametersJsonSchema"
            declarations.append({"name": function["name"], "description": function.get("description", ""),
                                 schema: function["parameters"]})
        return self.bind(tools=declarations)

    def _history(self, messages: list[BaseMessage]) -> tuple[str, list[dict]]:
        system, turns = [], []
        field = "content" if self.anthropic else "parts"
        for message in messages:
            if isinstance(message, SystemMessage):
                system.append(message.text)
                continue
            role = "user"
            if isinstance(message, ToolMessage):
                identifier = message.tool_call_id
                if self.anthropic:
                    parts = [dict(type="tool_result", tool_use_id=identifier, content=message.text)]
                else:
                    result = dict(name=self._names[identifier], response={"result": message.text})
                    if not identifier.startswith("local_"):
                        result["id"] = identifier
                    parts = [{"functionResponse": result}]
            else:
                if isinstance(message, AIMessage):
                    role = "assistant" if self.anthropic else "model"
                if isinstance(message, AIMessage) and message.tool_calls:
                    parts = message.additional_kwargs[PARTS]
                    self._names.update({call["id"]: call["name"] for call in message.tool_calls})
                else:
                    parts = [dict(type="text", text=message.text) if self.anthropic else dict(text=message.text)]
            if turns and role == turns[-1]["role"]:
                turns[-1][field].extend(parts)
            else:
                turns.append({"role": role, field: list(parts)})
        return "\n".join(system), turns

    def _payload(self, messages: list[BaseMessage], tools: list[dict]) -> tuple[str, dict]:
        system, turns = self._history(messages)
        model = self.reference.transport_id
        if self.anthropic:
            body = dict(model=model, system=system, messages=turns, max_tokens=1400)
            if tools:
                body["tools"] = tools
            return "/messages", body
        body = dict(systemInstruction={"parts": [{"text": system}]}, contents=turns,
                    generationConfig={"maxOutputTokens": 4096})
        if tools:
            body["tools"] = [{"functionDeclarations": tools}]
        return f"/models/{model}:generateContent", body

    def _reply(self, data: dict, units: Quantities) -> ChatResult:
        if self.anthropic:
            if data["stop_reason"] not in ("end_turn", "tool_use"):
                raise ServiceError(502, INVALID)
            parts = data["content"]
        else:
            candidate, = data["candidates"]
            if candidate["finishReason"] != "STOP":
                raise ServiceError(502, INVALID)
            parts = candidate["content"]["parts"]
        calls, texts = [], []
        for part in parts:
            if part.get("thought") or part.get("type") in ("thinking", "redacted_thinking"):
                continue
            if "text" in part:
                texts.append(part["text"])
                continue
            if self.anthropic:
                if part["type"] != "tool_use":
                    raise ServiceError(502, INVALID)
                name, args, identifier = part["name"], part["input"], part["id"]
            else:
                call = part["functionCall"]
                name, args, identifier = call["name"], call.get("args", {}), call.get("id", "local_" + uuid4().hex)
            if (not isinstance(name, str) or not isinstance(args, dict) or not isinstance(identifier, str)
                    or not identifier or identifier in self._names):
                raise ServiceError(502, INVALID)
            self._names[identifier] = name
            calls.append(dict(name=name, args=args, id=identifier))
        if self.anthropic and (data["stop_reason"] == "tool_use") != bool(calls):
            raise ServiceError(502, INVALID)
        metadata = None
        if units.input_tokens is not None and units.output_tokens is not None:
            metadata = dict(input_tokens=units.input_tokens, output_tokens=units.output_tokens,
                            total_tokens=units.input_tokens + units.output_tokens,
                            input_token_details=dict(cache_read=units.cached_tokens or 0,
                                                     cache_creation=units.cache_write_tokens or 0),
                            output_token_details=dict(reasoning=units.reasoning_tokens or 0))
        message = AIMessage(content="".join(texts), tool_calls=calls, usage_metadata=metadata,
                            additional_kwargs={PARTS: parts} if calls else {})
        return ChatResult(generations=[ChatGeneration(message=message)])

    async def _agenerate(self, messages: list[BaseMessage], **kwargs: Any) -> ChatResult:
        path, body = self._payload(messages, kwargs.get("tools", []))
        provider = PROVIDERS[self.reference.provider]
        headers = provider.headers(self.credential.get_secret_value())
        try:
            async with measure_async(self.reference.provider, "answer", scope=self.scope,
                                     model=self.reference.model) as dispatch:
                assert dispatch is not None
                async with self.root_async_client.stream("POST", provider.url + path, headers=headers, json=body) as response:
                    dispatch.response(response.status_code)
                    if response.status_code in (408, 504):
                        raise ServiceError(504, TIMEOUT)
                    if response.status_code in (401, 402, 403):
                        raise ServiceError(503, "Check the model provider key, permissions and account balance.")
                    if response.status_code != 200:
                        raise ServiceError(502, "The model request failed. Check the provider, key and model access.")
                    raw = bytearray()
                    async for chunk in response.aiter_bytes():
                        if len(raw) + len(chunk) > MAX_REPLY_BYTES:
                            raise ServiceError(502, INVALID)
                        raw.extend(chunk)
                    data = json.loads(raw)
                    dispatch.quantities = quantities(data, self.anthropic)
            return self._reply(data, dispatch.quantities)
        except httpx.TimeoutException:
            raise ServiceError(504, TIMEOUT) from None
        except httpx.HTTPError:
            raise ServiceError(502, "Could not reach the model provider. Check the connection.") from None
        except (ValueError, KeyError, AttributeError, TypeError, RecursionError):
            raise ServiceError(502, INVALID) from None

    def _generate(self, messages, **kwargs):
        raise NotImplementedError("The agent uses asynchronous model calls.")
