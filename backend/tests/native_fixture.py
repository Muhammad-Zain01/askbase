"""Native loopback responses. Reject wrong paths, headers, roles or missing call signatures."""
import json

from support import final

NATIVE_MODELS = {"anthropic": "anthropic/claude-sonnet-5-5", "gemini": "google/gemini-3.6-flash"}


def respond(handler, provider, body):
    server = handler.server
    server.native_requests.append((provider, body))
    mode = server.mode
    if mode == "pause":
        server.entered.set()
        server.resume.wait(20)
    if mode == "timeout":
        return 504, {"error": "private-provider-sentinel"}
    anthropic = provider == "anthropic"
    if anthropic:
        assert handler.headers.get("anthropic-version") == "2023-06-01"
        assert body["model"] == NATIVE_MODELS[provider].split("/")[1]
        assert body["system"] and body["tools"][0]["input_schema"]["type"] == "object"
        last = body["messages"][-1]["content"][0]
        returned = last["type"] == "tool_result"
        if returned:
            assert last["tool_use_id"] == "test_call" and "30 days" in last["content"]
    else:
        assert body["systemInstruction"]
        assert body["tools"][0]["functionDeclarations"][0]["parametersJsonSchema"]["type"] == "object"
        last = body["contents"][-1]["parts"][0]
        returned = "functionResponse" in last
        if returned:
            assert body["contents"][-2]["parts"][0]["thoughtSignature"] == "fixture-signature"
            assert "30 days" in str(last["functionResponse"]["response"])
    call = not returned and mode != "empty"
    answer = final("30 days. [1]", [1]) if returned else final("Unknown", [], "insufficient_information")
    args = {"query": "How long?"} if mode != "malformed" else {"foreign_id": "private-provider-sentinel"}
    if anthropic:
        part = (dict(type="tool_use", id="test_call", name="retrieve_knowledge", input=args) if call
                else dict(type="text", text=answer["content"]))
        reason = "refusal" if mode == "blocked" else ("tool_use" if call else "end_turn")
        return 200, dict(type="message", role="assistant", content=[part], stop_reason=reason,
                         usage=dict(input_tokens=38, cache_read_input_tokens=10, cache_creation_input_tokens=2, output_tokens=10))
    part = (dict(functionCall=dict(name="retrieve_knowledge", args=args), thoughtSignature="fixture-signature")
            if call else dict(text=answer["content"]))
    return 200, dict(candidates=[dict(content=dict(role="model", parts=[part]),
                                      finishReason="SAFETY" if mode == "blocked" else "STOP")],
                     usageMetadata=dict(promptTokenCount=50, candidatesTokenCount=8,
                                        thoughtsTokenCount=2, cachedContentTokenCount=10, totalTokenCount=60))


def native_post(handler):
    if handler.path == "/api/v1/messages":
        provider, header = "anthropic", "x-api-key"
    elif handler.path == "/api/v1/models/gemini-3.6-flash:generateContent":
        provider, header = "gemini", "x-goog-api-key"
    else:
        return False
    assert handler.headers.get(header) == provider + "-fixture"
    assert not handler.headers.get("Authorization")
    body = json.loads(handler.rfile.read(int(handler.headers["Content-Length"])))
    status, data = respond(handler, provider, body)
    encoded = json.dumps(data).encode()
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json")
    handler.send_header("Content-Length", str(len(encoded)))
    handler.end_headers()
    try:
        handler.wfile.write(encoded)
    except BrokenPipeError:
        assert handler.server.mode == "pause"
    return True
