"""Serialize only validated text and visible citation references, never raw agent events."""
import json
from collections.abc import Iterator
from dataclasses import dataclass

from app.core.errors import PUBLIC_FAILURE
from app.schemas.assistant import VisitorAnswer
from app.schemas.openai_api import ChatCompletionRequest, ResponseRequest
from app.schemas.rag import ChatResponse

Answer = ChatResponse | VisitorAnswer
RequestBody = ChatCompletionRequest | ResponseRequest
DONE = "data: [DONE]\n\n"
HEADERS = {"Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no"}


def frame(data: dict, event: str = "") -> str:
    prefix = f"event: {event}\n" if event else ""
    return prefix + "data: " + json.dumps(data, separators=(",", ":")) + "\n\n"


def chat_object(identifier: str, model: str, created: int, *, stream: bool, choices: list[dict]) -> dict:
    return dict(id="chatcmpl-" + identifier, model=model, created=created,
                object="chat.completion.chunk" if stream else "chat.completion", choices=choices)


def usage_data(counts: dict[str, int] | None, chat: bool) -> dict | None:
    if not counts:
        return None
    input_name, output_name = ("prompt_tokens", "completion_tokens") if chat else ("input_tokens", "output_tokens")
    return {
        input_name: counts["input_tokens"], output_name: counts["output_tokens"],
        "total_tokens": counts["total_tokens"],
        input_name + "_details": {"cached_tokens": counts.get("cached_tokens", 0),
                                  "cache_write_tokens": counts.get("cache_write_tokens", 0)},
        output_name + "_details": {"reasoning_tokens": counts.get("reasoning_tokens", 0)},
    }


@dataclass(frozen=True)
class Output:
    body: RequestBody
    identifier: str
    created: int

    def chat(self, choices: list[dict]) -> dict:
        return chat_object(self.identifier, self.body.model, self.created, stream=bool(self.body.stream), choices=choices)

    def response(self, output: list[dict]) -> dict:
        return dict(id="resp_" + self.identifier, model=self.body.model, created_at=self.created, object="response",
                    output=output, status="completed" if output else "in_progress", error=None,
                    previous_response_id=self.body.previous_response_id, incomplete_details=None,
                    parallel_tool_calls=False, tools=[], tool_choice="none", usage=None)

    def completed(self, answer: Answer, counts: dict[str, int] | None) -> dict:
        chat = isinstance(self.body, ChatCompletionRequest)
        if chat:
            result = self.chat([dict(index=0, finish_reason="stop", logprobs=None,
                                     message=dict(role="assistant", content=answer.answer, refusal=None))])
        else:
            part = dict(type="output_text", text=answer.answer, annotations=[], logprobs=[])
            result = self.response([dict(id="msg_" + self.identifier, role="assistant", type="message",
                                         status="completed", content=[part])])
        result["usage"] = usage_data(counts, chat)
        result["citations"] = [c.model_dump(include={"id", "filename", "page", "chunk", "source_url", "source_title"})
                               for c in answer.citations]
        return result

    @staticmethod
    def event(seq: int, name: str, **fields) -> str:
        kind = "response." + name
        return frame(dict(type=kind, sequence_number=seq, **fields), kind)

    def initial(self) -> str:
        if isinstance(self.body, ChatCompletionRequest):
            return frame(self.chat([dict(index=0, delta={"role": "assistant", "content": ""}, finish_reason=None)]))
        return self.event(0, "created", response=self.response([]))

    def failure(self) -> str:
        if isinstance(self.body, ChatCompletionRequest):
            return frame({"error": dict(type="server_error", code="answer_failed", message=PUBLIC_FAILURE)}) + DONE
        failed = dict(self.response([]), status="failed", error=dict(code="server_error", message=PUBLIC_FAILURE))
        return self.event(1, "failed", response=failed)

    def finish(self, answer: Answer, counts: dict[str, int] | None) -> Iterator[str]:
        result = self.completed(answer, counts)
        if isinstance(self.body, ChatCompletionRequest):
            yield frame(self.chat([dict(index=0, delta={"content": answer.answer}, finish_reason=None)]))
            stop = self.chat([dict(index=0, delta={}, finish_reason="stop")])
            yield frame(dict(stop, citations=result["citations"]))
            if self.body.stream_options and self.body.stream_options.include_usage:
                yield frame(dict(self.chat([]), usage=result["usage"]))
            yield DONE
            return
        item = result["output"][0]
        part = item["content"][0]
        location = dict(output_index=0, content_index=0, item_id=item["id"])
        yield self.event(1, "in_progress", response=self.response([]))
        yield self.event(2, "output_item.added", output_index=0, item=dict(item, content=[], status="in_progress"))
        yield self.event(3, "content_part.added", **location, part=dict(part, text=""))
        yield self.event(4, "output_text.delta", **location, delta=answer.answer, logprobs=[])
        yield self.event(5, "output_text.done", **location, text=answer.answer, logprobs=[])
        yield self.event(6, "content_part.done", **location, part=part)
        yield self.event(7, "output_item.done", output_index=0, item=item)
        yield self.event(8, "completed", response=result)
