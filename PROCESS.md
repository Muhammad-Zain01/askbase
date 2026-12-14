# AskBase Process

Phases 0–7 established the application. The [agentic RAG record](AGENTIC_RAG_PLAN.mdx) tracks phases 8–15. This is how the work in [SPEC.md](SPEC.md) is carried out. Do the phases in
order. A phase is finished only when its "Done when" list is true and its tests pass.

## Rules for every phase

1. **No legacy.** Delete old code instead of leaving it behind, and do not add compatibility
   shims. The app is not in production, so migrations may be rewritten from scratch.
2. **Tenant safety first.** Every tenant-owned query is scoped by `org_id`. Qdrant is reached
   only through the single access layer.
3. **Tests ship with the phase.** Backend tests (`pytest`) and frontend tests, typecheck and
   lint all pass before moving on.
4. **One phase at a time.** Do not start a phase until the previous one is done and reviewed.
5. **Keep docs current.** Update `SPEC.md`, `AGENTS.md` and `README.md` in the phase that
   changes them.
6. **Small, reviewable changes.** Prefer several focused commits over one large one.

## Phase 0: Docs and guardrails

- Write `SPEC.md`, `PROCESS.md` and `AGENTS.md`.
- Done when the three files exist and match the agreed design.

## Phase 1: Clean slate

The single-user prototype, unused integrations and old assistant UI were removed.
All new installations use the organization-scoped schema.

## Phase 2: Organizations as the data boundary

- Add an `organizations` table. Put `org_id` on sources, documents, jobs, settings,
  evaluations and conversations.
- Scope every repository by `org_id`.
- Add the single Qdrant access layer that derives collection names from the organization.
- Add organization settings: chunk size, overlap, embedding model, chat model.
- Frontend: an organization switcher in the sidebar, and creating and renaming organizations.
- Authentication was the single owner token in these phases; Phase 7 replaced it.

Done when two organizations can ingest and chat with no cross-visibility, proven by an
automated isolation test.

## Phase 3: Draft, releases and the live alias

- Ingestion writes to `org_<id>_draft`.
- Add a `releases` table storing the settings snapshot and collection name.
- Publish copies the draft's points and vectors into `org_<id>_r<N>`, records the snapshot
  and moves the `org_<id>_live` alias. Rollback moves it back.
- Add retention: keep the last N releases and never delete the live one.
- Chunk, overlap or embedding changes trigger a draft re-ingest.
- Confirm alias behavior against Qdrant's documentation before building this phase.

Done when publish, rollback and retention work on a real Qdrant instance, and chat and
evaluation can target the draft or a release.

## Phase 4: The single assistant

- Create the assistant together with the organization: instructions, model, top-k, on/off.
- Publish page: hosted link, widget with allowed origins, API keys, and the response endpoint
  answering from the live alias.
- Add the developer documentation page.
- Internal chat can target the draft or the live release.

Done when unpublishing makes visitor endpoints return an error, and the API key, widget and
hosted link all work against the live release.

## Phase 5: Evaluations on one engine

- Questions, runs and reports belong to an organization. A run records its target and
  settings.
- Compare reports across targets, including draft against live.
- Remove any remaining Answer checks code.

Done when a draft-versus-live comparison works and nothing references Answer checks.

## Phase 6: Visitor history to evaluation data

- Store visitor conversations with the organization and release number, with a retention
  setting.
- Add feedback and an "unanswered" flag.
- Add a review screen that promotes a visitor question into a draft evaluation question,
  with a person providing the reference answer.

Done when a visitor question can be promoted into an evaluation set.

## Phase 7: Real login

- Users, sign in and sessions.
- Memberships and roles per organization.
- Per-organization API keys managed by members with the right role.
- Replace the single owner token and remove its configuration.
- Harden for a real deployment: rate limits, audit of sign-ins, and documented setup.

Done when several users can belong to several organizations and an outsider cannot access
any organization's data.

## Workspace setup and delivery follow-up

- Share organization, provider and indexing steps between first run and organization creation.
- Store provider credentials per organization, and use them from the API and worker.
- Create members directly from Team and protect the founding owner.
- Keep account details private and documentation public at `/documentation`.
- Verify the widget with the published assistant and test both states of the visitor Sources setting.

## Test strategy

- Isolation tests (organization A can never reach organization B) run from Phase 2 onward.
- Release tests cover publish, rollback and alias switching against a real Qdrant instance.
- Every phase ends with passing backend tests, frontend tests, typecheck and lint.

## Review checklist before closing a phase

- Does every new query carry `org_id`?
- Is Qdrant used only through the access layer?
- Is there any leftover legacy code or unused file?
- Do the docs describe what was built?
- Do all tests pass?

## Agentic RAG delivery

Follow [the implementation checklist](AGENTIC_RAG_PLAN.mdx) in order. Each phase includes focused tests, tenant isolation and the repository checks above. Keep one runtime and leave evaluation redesign separate.

- Phase 8 establishes the baseline with scripted provider responses.
- Phase 9 replaces the fixed graph with the shared agent and knowledge tool.
- Phase 10 verifies the AgentDock wire contract.
- Phase 11 changes both browser chats to streamed turns.
- Phase 12 manages provider credentials in Settings → Integrations. Tools controls execution and visibility.
- Phase 13 adds Firecrawl for authorized draft URLs.
- Phase 14 adds Context.dev using the same tool.
- Phase 15 verifies the installation and end-to-end behavior.
- Phase 16 extends draft chat with independently assigned web capabilities, mixed evidence and bounded follow-up calls.
- [Phase 17](MCP_CUSTOM_API_PLAN.md) unifies per-turn tool registration, authorization, batch limits and evidence. Prove extensibility with a test-only operation before adding connectors.

The workspace saves a user and assistant message together. Visitor chat and response keys
save one exchange per completed turn and share publication and rate checks. A failed turn
must leave neither partial messages nor a pending exchange. The worker uses the run's saved
settings, document filter and existing result fields.

## Reliability verification

Use isolated Redis and Qdrant instances. Exercise concurrent live reads during publication, crash recovery before release allocation, draft rebuild failures, report pagination past 100 cases, concurrent visitor promotions and the real Celery consumer. Check the browser chat, cancellation, saved sources, tool tests and provider selection. Keep paid contract checks separate from the default suite.
