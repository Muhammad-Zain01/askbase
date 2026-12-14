# AskBase tool foundation, MCP and Custom API

Phase 17 keeps one LangChain `create_agent` loop on LangGraph. The shared registry supports new tools without changes to that loop. MCP and Custom API remain planned.

## Phase 17 · Shared tool foundation

Previously, `rag_service.py` counted every operation except knowledge retrieval against the web limit. The [registry](backend/app/tools/registry.py) now assigns limits by operation. The [ticket adapter](backend/tests/test_tool_registry.py) is a test fixture and never appears in a real workspace.

### Implementation

1. **Lock in current behavior.** Add regression tests for knowledge retrieval, all six web capabilities, mixed citations, follow-ups, activity visibility and cancellation. Preserve the current limits and provider settings.
2. **Define one tool contract.** Use [the shared runtime](backend/app/tools/runtime.py) with a stable operation ID, connection identity where applicable, typed inputs, approved description, permitted contexts, budget category, execution handler and result format. Keep provider-specific rules in each adapter. Reject duplicate IDs and ambiguous model-facing names.
3. **Resolve access per turn.** Derive the prompt and callable tools from the same authorized set. Bind organization, caller and target on the server. Keep verified connections separate from enabled operations. Recheck assignments and permissions immediately before dispatch. Deny unknown or revoked operations.
4. **Enforce limits and handle results centrally.** Validate the entire parallel batch before dispatch. Apply global limits to every call and web limits only to web tools. Keep evidence IDs, citation validation, safe errors and activity reporting consistent. Exclude secrets and raw provider payloads from logs and events.

### Acceptance checks

- [x] A test-only ticket lookup runs with web search disabled, requires no preliminary knowledge search and returns a cited answer. Adding it requires only a definition, adapter and registration. The agent loop stays unchanged.
- [x] Disabling a tool blocks pending calls before dispatch and removes it from the next turn’s prompt and callable list. Cross-organization access fails. Published chat, releases, response keys and evaluations remain knowledge-only.
- [x] Mixed parallel calls respect the shared budget and each tool’s limits. Rejected batches start zero requests. Cancelling a turn saves no partial messages.
- [x] Knowledge, Firecrawl and Context.dev pass regression tests and a Draft chat walkthrough. Run backend and frontend tests, typecheck, lint and the [repository review checklist](PROCESS.md). Record results before starting Phase 18.

### Verification · December 14, 2026

| Check | Result |
| --- | --- |
| Backend suite | 246 passed and 28 subtests passed. Five dependency deprecation warnings in the evaluation stack. |
| Frontend suite | 303 passed in 57 files. Type checking, lint and production build passed. Vite reported a large bundle warning. |
| Browser | Chrome passed document retrieval, Context.dev news, Firecrawl follow-up reading and the test-only ticket lookup with web access off. Verified citations, retrieval inspection, reload, hidden activity, cancellation and recovery. |
| Permissions and limits | Tests covered tenant isolation, membership removal, revoked assignments, malformed evidence, duplicate IDs, replay and rejected parallel batches. |

The walkthrough used the built frontend, FastAPI, LangChain, SQLite, isolated Redis and Qdrant. Scripted model responses and provider fixtures exercised the application paths without spending credits. Live provider availability and autonomous tool choice with a production model remain unverified. No credentials, application data or database migrations were required for this change.

## Later phases

**Phase 18 · Read-only MCP.** Connect trusted remote servers in Settings → Integrations using the official SDK and [Streamable HTTP](https://modelcontextprotocol.io/specification/latest/basic/transports). Test access, [discover tools](https://modelcontextprotocol.io/specification/latest/server/tools) and enable selected operations in Tools. Keep new operations off and require review after changes. Verify two servers with overlapping tool names end to end.

**Phase 19 · Custom API.** Let admins configure a fixed HTTPS GET endpoint, typed parameters and permitted response fields. Test with a filtered preview, then enable through the same registry. Verify that excluded fields never reach chat.

Before either connector ships, enforce outbound destination checks, encrypted credentials, upstream read-only permissions and bounded responses. Require [per-user OAuth](https://modelcontextprotocol.io/specification/latest/basic/authorization) for services with individual access rights. Defer large-catalog routing and write actions to separate reviews.
