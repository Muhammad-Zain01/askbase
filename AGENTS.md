# AskBase: Guide for coding agents

AskBase is a self-hosted RAG app: ingest documents and websites, chat with cited answers,
evaluate retrieval quality, and publish an assistant. It is a multi-tenant
system. Read [SPEC.md](docs/SPEC.md) for product requirements and follow the
[engineering checklist](docs/PROCESS.md) for every change.

## Target design in one paragraph

An organization is the tenant and owns all of its data. Each organization has one assistant
(settings only). Ingestion writes to a draft Qdrant collection. Publishing copies the draft
into an immutable knowledge snapshot and records a named version over it. Saving a version again makes another
version over the same snapshot. Each channel serves the latest version or one it is pinned to. Evaluations can target the
draft or any version. Visitor history can be promoted into evaluation questions.

## Layout

- `backend/`: FastAPI app in `backend/app/`
  - `routers/`, `controllers/`, `services/`, `repositories/`, `models/`, `schemas/`
  - `services/agent_service.py` runs one LangGraph agent for chat and evaluation. Register tools in `tools/registry.py`. Bind scope on the server.
  - `tools/answer_prompt.md` and `tools/knowledge_prompt.md` hold the base prompt; `tools/prompts.py` loads them. Keep them short.
  - `agent_events/wire.py` maps authorized tool calls into AgentDock events. Keep raw results out of events.
- `tools/runtime.py` defines `Operation`, `ToolGroup` and the per-turn evidence store. Register authenticated Draft groups in `tools/registry.py` under `DRAFT_GROUPS`; `tools/policy.py` defines the `ToolPolicy` that decides what a turn binds. Keep provider logic in adapters. Supply only authorized operations, strict input schemas, stable IDs, explicit budgets, permission rechecks and normalized citations. Test-only adapters live in `backend/tests/tool_adapters.py` (`TicketAdapter` for one organization, `day_tool` for journeys); patch them into `DRAFT_GROUPS` only in the tests that need them. `backend/tests/test_tool_registry.py` exercises the mechanism. Never register them in the application.
  - `workers/`: Celery worker
  - `migrations/`: Alembic
  - `tests/`: pytest
- `frontend/`: React, Vite, TypeScript. Pages in `src/app/pages/`, features in
  `src/features/`, API clients in `src/lib/api/`.
- Public guides and API examples live in the separate `askbase-landing` repository under
  `src/content/docs/docs/`. Keep the app free of guide routes and links. Use placeholders in examples.
- Shared UI tokens live in `frontend/src/design/themes.ts` and `frontend/src/index.css`.
  Use `src/ui/` for controls, including `buttonVariants` for links styled as buttons.
  Use `Table stack` for dense tables that need to wrap on narrow screens. Sidebar groups
  and page access are defined in `src/app/routes.ts`. The account menu is at the bottom of the sidebar, and of the navigation drawer on a phone.
  Follow the [design system](docs/DESIGN-SYSTEM.md).
- Dashboard is the signed-in home. Keep `HOME_PATH` and route tests aligned. Use one
  `useDashboard` request per organization and period. Aggregate in `DashboardRepository`,
  read the version each enabled channel serves from one keys-free `ChannelService.serving` call, and keep daily chart
  values available by keyboard, touch and mouse with `features/dashboard/daily-chart.tsx`.
  Recent conversations use the Conversations list endpoint, so the dashboard summary carries no visitor content.
  Keep each stat in its own `Stat` tile (`features/dashboard/stat.tsx`) with a trend line of its daily values, and link counts that need a look to the messages behind them.
  Conversations, Unanswered questions and Feedback are for every member. Spend is the fourth card, for owners and admins only, and opens the Spend panel (`spend.tsx`) with the
  exact amounts, warnings, daily costs and the breakdown by channel, model, provider or operation. Keep the dashboard free of tables and of text that repeats a number.
  Keep unavailable history distinct from zero and label partial days.
  When there are attempts without any amounts, use the existing usage response to chart counts and keep missing spend explicit. Shorten an amount only where its exact value is one step away.
  Never count pending exchanges or sum daily distinct conversations.
- Only owners and admins may request Dashboard usage. Bind a UsageRecorder scope at
  the authorized job, turn or probe. Count each actual SDK send once, including retries.
  Never charge callback aggregates. Preserve pending evidence across interrupted writes.
  Keep operator rates and reported credits distinct, use exact decimals, and never store
  prompts, tool arguments, URLs or customer labels in the ledger. The worker owns cleanup.
- The sign-in and setup layouts share `features/auth/auth-layout.tsx`. First-run and
  organization creation steps share `features/organizations/setup-wizard.tsx`. Keep `/login`,
  `/setup` and `/organizations/new` outside `AppShell`. `AuthGate` protects the workspace
  and redirects guests. The public assistant route remains outside that gate.
- `ReleaseService` compares the root `VERSION` with GitHub's latest stable release, at most once a day and only when an
  owner or admin has the workspace open. It sends nothing about the installation, fails silently and is switched off with
  `ASKBASE_UPDATE_CHECK=off`. `ReleaseProvider` (`features/release/`) feeds the notice at the bottom of both sidebar
  layouts, the version in the account menu and the What's new drawer. Dismissing is per browser and per release. Never add a button that updates the server.
- Knowledge uses `/knowledge` and `/knowledge/sources/:sourceId`. Keep the upload queue mounted
  across workspace navigation and scoped to the organization. Keep `file-rules.ts` aligned with
  `document_extension`. Read only the bounded main DOCX part with `word_document.py`. Never extract a ZIP to disk
  or resolve embedded references. Keep the 2 MiB file limit and 100-page PDF limit visible.
- Website source URL format checks live in `frontend/src/features/sources/website-url.ts`.
  Load saved page content only when a row opens `WebsitePagePreview`. Keep the same
  reader mounted when switching between the drawer and full-page view.
- `setup.sh` manages the same Docker installation locally and on a VPS. Docker bootstrap
  helpers live in `deploy/docker.sh`. `compose.yaml` runs the API with the built frontend,
  worker, PostgreSQL, Redis and Qdrant. Both launchers run Alembic before starting
  application processes. Use PostgreSQL through SQLAlchemy and Psycopg. Keep schema
  changes in Alembic and out of repository constructors. Set `TEST_DATABASE_URL` to a
  disposable PostgreSQL database for tests. Each test creates its own temporary schema.
- Preserve `.env`, persistent volumes, `data/` and private backups. Use an isolated Compose
  project, disposable data directory and separate ports for installer tests.
- `run.sh`: local development (PostgreSQL, Redis and Qdrant in Docker, API, worker and Vite locally).

## Design rules

Follow the [design system](docs/DESIGN-SYSTEM.md) for every screen: layers, colour, type, spacing, buttons, tables, drawers,
charts, states and words. Change it together with the code. The rules that matter most:

- Colours, corners and fonts come from `themes.ts` through Tailwind names. No hex, `text-[..]` or `rounded-[..]` in components.
  Gradients come only from `glow-card`, `glow-key` and `glow-night` in `index.css`, with at most one `glow-card` on a page.
- Use the parts in `src/ui/`: `Tile`, `TileHeader`, `TileTable`, `FactTile`, `RoundIcon`, `Table`, `Segmented`, `SheetContent`,
  `ConfirmSheet`, `EmptyState`. Never build a second table, drawer or button style in a page. Never use a native checkbox or select.
- One `primary` button per view. Primary marks actions, focus and the current choice. Other colour means status only.
- Keep text short. Put background explanations in `info`, and keep actions, limits, validation, current state and warnings visible.
- `ScrollPage` alone sets a page's width and padding. Never cap or centre a page's content. Lay tiles out with container queries.
- `SheetContent` is a rounded panel with a gap on every side and holds modal tasks. `ConfirmSheet` asks before removing,
  disconnecting or turning something off. Prevent dismissal while saving.
- Every page uses the same parts: `ScrollPage`, `PageHeader`, then `Tile` with a `TileHeader` or `TileToolbar`, and `TileTable`, `TileList`
  or fields inside. Never put a tile in a tile: group with an inset (`rounded-xl bg-background`). Sign-in and setup use `auth-layout.tsx`.
- A channel section with one field passes `single`, so the field's label is its heading. Never show the same word twice.

## Commands

```bash
./setup.sh                                 # install or rebuild the Docker stack
./run.sh                                   # contributor hot reload
backend/.venv/bin/python -m pytest backend/tests
npm --prefix frontend run test
npm --prefix frontend run typecheck
npm --prefix frontend run lint
```

Docker app and API: `127.0.0.1:8000`. Development URLs: app `127.0.0.1:5173`, API docs `127.0.0.1:8000/docs`, Qdrant dashboard
`127.0.0.1:6333/dashboard`.

## Hard rules

1. **Tenant scoping.** Every tenant-owned table has `org_id`, and every repository query
   filters by it. Never read or write tenant data without an organization.
2. **One Qdrant access layer.** Collection names are derived in one place. Do not
   build collection names or call Qdrant directly from services, routers or workers.
3. **A version's knowledge and settings are immutable.** A version is a required name (unique per organization), an optional
   note, frozen settings, a knowledge snapshot and its tools. Only the name and note (`PATCH /versions/{number}`, `VersionRepository.describe`)
   and the tools (`PUT /versions/{number}/tools`, `VersionRepository.replace_tools`) ever change. Never modify a
   snapshot collection (`org_<id>_s<N>`) after it is created: change the draft and publish. Publish
   copies the draft into snapshot N for version N; Save as new version creates a version that reads
   its source's snapshot with no Qdrant write and may override only instructions, chat model,
   `top_k`, tools and web call limit, never the embedding profile or chunking. `VersionService.create` is the one way to make
   a version and allocates the number from `organizations.last_version_number` under the publication
   lock; numbers are permanent. Only `VersionRepository` maps a version number to its snapshot.
   Deleting or pruning removes the row, then deletes the snapshot only when no remaining version reads
   it, holding the version lock exclusively. Serialize deletion with publication, count retention in
   versions. Publish also removes unreferenced snapshots under the same locks after an interrupted copy. Never delete or prune a version a channel serves or a queued or running evaluation
   targets.
4. **Visitors query their channel's version only.** Public endpoints serve the version the
   channel resolves to while it is enabled, and nothing else.
5. **Release compatibility.** Delete obsolete code for unsupported pre-release schemas.
   Never rewrite a migration from a versioned release. Add and test a new revision.
6. **One assistant per organization.** Do not reintroduce multiple assistants, assistant
   versions or per-assistant knowledge copies.
7. **One evaluation engine.** Do not add a second evaluation or "answer checks" system.
8. **Secrets.** Channel and workspace API keys are shown once and stored as digests. Session tokens are stored
   as digests and passwords as salted hashes. Model provider keys are encrypted per organization,
   provider and slot by `ProviderRepository`. Never log keys or tokens or commit `.env` or the installation
   encryption key.

## Working method

- Target `dev` for development. Never push directly to `main`. Only a release PR from this repository's
  `dev` may merge into `main`. Follow [Release workflow](docs/PROCESS.md#release-workflow) for the
  version bump, notes, checks and publication. Every merge to `main` starts a public release.
  A request for implementation alone does not authorize a push, merge, tag or release.

- Keep all [implementation plans](docs/PROCESS.md#planning) local to `docs/plans/`.
  Create the directory when needed. Never stage plans or link to them from tracked files.
- Define measurable success criteria before implementation. Follow the [code review](docs/PROCESS.md#code-review)
  and [testing](docs/PROCESS.md#testing) checklists during each phase. Include two-organization
  isolation tests for tenant data. [Verify each phase](docs/PROCESS.md#phase-completion) before
  starting the next. Remove the local plan after final verification.
- Update `docs/SPEC.md` and `AGENTS.md` when behavior or structure changes. Keep setup,
  usage and development instructions in [the guide](docs/GUIDE.md). Update the root
  `README.md` only when the introduction or feature summary changes.
- Review each commit against [pre-commit](docs/PROCESS.md#pre-commit) and the full outgoing
  diff against [pre-push](docs/PROCESS.md#pre-push). Record evidence and stop on failed or
  unverified required checks. Keep commits focused. Commit or push only when explicitly asked.

## Current status

Use LangChain `create_agent` on LangGraph for all chat and evaluation turns. Each web capability in Draft chat is served by one verified provider at a time, and different capabilities may use different providers. Firecrawl and Context.dev each support search, news, reading, mapping, crawling and research; only Context.dev has `lookup_company`. An adapter's `operations` lists what it offers, and the catalog and `PATCH /tools` follow it. Register only assigned tools and let the agent choose by intent. A published answer uses only its version's frozen tools, and an evaluation reads the knowledge only.

Phase 7 (real login) is complete. Users sign in with an email and
password (`AuthService`, cookie `askbase_session`, digest-only storage). `memberships` give a
role (`owner`, `admin`, `member`) per organization; routes depend on `OrgId` (any member) or
`AdminOrgId` (admin and owner) from `dependencies.py`, and a non-member gets a 404. The first
account and organization are created together through `SetupWizard`. The same wizard creates
additional organizations. Team admins add accounts directly, and the founding owner is protected
from removal or role changes. Sign-ins are rate limited and audited in `sign_in_events`.
OpenRouter and OpenAI settings are organization scoped, and versions keep their provider and
models. Freeze embedding profiles and credential slots for versions and jobs. Only
embedding profile and chunking changes rebuild Draft. Preserve independent generator
and judge choices. Never replace an unavailable installation key. Assistant visibility controls public citations. The Questions page disables its actions
and displays a loader while question generation is queued or running. Evaluation generation
instructions and quote validation live in `evaluation_generation.py`. Approved questions can
carry reviewed relevance grades on evidence passages. New reports save Ragas verdicts and
score ranked retrieval against snapshotted grades. Earlier phases:

Phase 6 (visitor history) is done. Every visitor answer is stored in `visitor_exchanges`
(organization, version number, question, answer, status, sources, feedback), kept for the
assistant's `history_retention_days` and deleted by `VisitorRepository.purge`. Visitors and
keys can rate an answer by its id; `no_answer` is the unanswered flag. The Conversations page lists
history and `HistoryService.promote` turns a question into a pending evaluation question after
a person writes the reference answer. Visitors lists conversation summaries and individual messages. The saved
transcript is addressed by conversation ID and shows visitor bubbles on the right and assistant bubbles on the left.
`Events.steps` records every tool call of a visitor turn (name, label, provider, status, count, time, `response` and `reply`; never arguments) into
`visitor_exchanges.steps`, independent of what the visitor may see, and `sources[].step` points at the call that first found the source.
`response` is the text the model was given. `reply` is a refusing service's status and bounded body, saved by `keep_reply` in `tools/remote.py` through `current_step`: owners and admins only, never with a credential, never in the graph's state, an event or a prompt.
`GET /visitors/{exchange_id}/steps/{step_index}` is the one way to read either, when a call's drawer opens (`step-response.tsx`); keep them out of every list.
`ExchangeSteps` shows the calls only, in order, and the drawer lists their results as closed rows; reading follows `workspace_activity`. Never send `steps` to a visitor.
The model keeps citing `[n]` because `answer_response` checks it. Chats and Conversations remove the markers with `withoutMarkers`; evaluations,
stored answers, the API, Slack, Gmail, Telegram and WhatsApp keep them.
Source buttons load passage text from the exchange's recorded version: `VersionService` maps it to its snapshot and `VectorRepository` reads that.
Hold the version read lock through the passage lookup. Keep web and tool citations separate from indexed passages.
The visible Use as a test action opens the evaluation question drawer for a completed exchange.
Require an explicit source, expected result and human reference. Response status describes what the
assistant returned. It makes no judgment about accuracy. Show copy and rating controls without hover.
Suggest up to one question per indexed passage within the saved default. Preserve manual overrides for
the same source and keep provider pricing available before generation.
Follow-ups pass only the previous exchange ID. Resolve at most four retained, completed ancestors within the same organization, channel and branch. Only enabled Web chats and widgets can open presence leases. Reject client-supplied visitor history. Insert promoted questions and link exchanges together in one transaction.
`VisitorUpdates` publishes per-organization Redis signals for the signed-in Visitors event stream.
`VisitorPresence` tracks open widget and hosted chats using short-lived leases. Evaluations (Phase 5), the assistant, hosted page, widget,
keys and rate limits (Phase 4), and drafts, versions and channel pins (Phase 3) are in place.

Workspace conversations keep target selection in the conversation store. Save requested and
resolved targets in the answer trace. Latest follows the newest version while a version number stays fixed.
The model writes every reply; `AgentService.answer_response` only checks citations and falls back to `NO_ANSWER`. Never add fixed text or an intent label that stands in for a model reply, and ask the real example questions in [Process](docs/PROCESS.md#real-questions) after changing prompts or reply handling. Keep activity free of raw arguments on the wire and in history. Offer the retrieval inspector
only for answers with indexed passages. Keep tool citations independent of this control.

Both original browser chat POSTs return AgentDock SSE. The original response API remains JSON.
Use `openai_router.py` and `agent_events/openai_wire.py` for OpenAI-compatible text requests
and SSE. Reuse the chat pool and existing target, member, key and visitor checks. Keep the
`askbase` model alias bound to the channel's version. Direct Anthropic and Gemini chat use `services/native_chat.py`.
Role support comes from `core/providers.py`. Keep signatures and raw parts on the turn's own messages (`native_parts`), never in history, events or logs. Chat cancellation must not save partial turns.
Use `core/errors.py` for safe error messages and recovery categories. Keep `ServiceError` text
application-owned. Never interpolate provider messages, input values or exception names into responses.
Run the browser journeys in `backend/tests/workspace.py` and `frontend/e2e/workspace.cjs`
with the isolated services described in the guide.

Settings uses `features/settings/settings-tabs.tsx` for keyboard navigation and URL fragments.
Channels (`/channels`, `features/channels/`) lists every channel from one `useChannels` request beside one
`useAssistant` request. `/channels` is a table (`ChannelsCard`: search, kind and status filters held in the address as
`?q=&kind=&status=`, filtered on the loaded list, no extra request; `Table stack`; row menu with Configure, Change version
and Remove; Add channel uses one right-side drawer for the picker and all five setup forms). `/channels/:channelId` is `ChannelPage`: `ChannelOverview` (status with the switch, version, last activity and the kind's main
setting), then tabs through `SettingsTabs`: Connection (Share, Install or API access for web, widget and API), Appearance for web and widget, and Settings
(Instructions when the kind has nothing else), with every panel kept mounted. Rename and Remove are in the Channel actions menu. Each kind exports a `…Connection` and a `…Settings` part (`features/channels/kinds/`); a section is a `ChannelSection`, which shows Save only once something changed,
or `ChannelPanel` with its own save, error and unsaved edits, so saving one never resets another. Keep the newest saved row when responses arrive out of order.
Last activity uses the latest retained completed exchange. Slack, Gmail, Telegram and WhatsApp rotate write-only secrets through
`PUT /channels/{channel_id}/credentials` after testing, preserving the channel and its cursor. It reads the channel from
the organization's own `useChannels` list, so an unknown or another organization's id is "not found"; table links hand
over their query string in router state so Back keeps the filters. Slack, Gmail, Telegram, WhatsApp, Vapi, Claude, Codex and Cursor marks are local SVGs in `src/ui/icons/` in the vendors' own colours, the one place outside `themes.ts` with hex values. Draw a channel's icon with `ChannelIcon`; never tint a vendor's mark.
Channels are rows with ids, as many of a kind (Web chat, Widget, API, Vapi,
Slack, Gmail, Telegram, WhatsApp) as the organization adds: a `channels` row holds a name that is unique in the organization, `instructions`,
`enabled` and `config`; `assistants` keeps answer settings only. Everything addresses a channel by its id, never by its kind.
A channel serves only while enabled, and `VisitorService.open(org, channel_id)` is the one gate;
`ChannelService.resolve_version(org, channel_id)` is the only code that turns a channel into a version number
(`channels.version_pin`, null follows the latest version). A channel's instructions are appended after the version's, on
that channel only. Hosted public routes use `/api/v1/public/channels/{channel_id}/…` and `/a/{channel_id}`.
Widget uses `/api/v1/public/widgets/{channel_id}/…` and `/a/{channel_id}?embed=1`. Enforce the kind on every route.
Only widget frames accept the saved origins. Resolve legacy embed IDs only for the frame and its launcher presentation.
Keep channel appearance in validated config. Share ChatSurface between live chats and the read-only preview.
The credential-free launcher route exposes only color, icon, shape and side presets and the bounded pixel sizes (`spacing`, `button_radius`,
`panel_radius`, whose limits and defaults match in `WidgetAppearance` and `WIDGET_SIZES`). Match askbase-widget.js
with CHAT_COLORS, ChatIcon and the foreground choice in `chat-theme.ts`. An accent is a preset or a lowercase `#rrggbb`, checked by the server, the browser and the launcher. Never start chat, presence or model calls in the appearance preview.
`/channels/:channelId/test?url=` (`WidgetTestPage`) runs the saved widget for real, outside `AppShell` but behind sign-in and `AdminOnly`.
`features/channels/widget-test.ts` builds its `srcdoc` from `widgetSnippet`, over a sandboxed website. Keep it signed-in only and never proxy the website.
Both use the same visitor UI and services. Keep new channels independent.

The keyed response and OpenAI endpoints take the channel from a channel key, which belongs to one API or Vapi channel (`api_keys.channel_id`,
cascade). `KeyService` (`services/key_service.py`) is the only code that creates, revokes or authenticates a key, and `key_for(kind)` in `http_providers.py`
is the only way a route accepts one; `test_api_keys.py` reads every route from the app, so a new open or keyed route must be added to its lists on purpose. `KEYED` names the kinds that have keys.
A row without `channel_id` is a workspace key for an agent (`abw_`, `permissions`, `expires_at`): only an owner creates one, and it stops when its creator is no longer an owner or admin.
`KeyService.authenticate_workspace` checks it on every request, `WorkspaceKeyDep` is the only way in, and `POST /mcp` (`mcp_router.py`) is its only route. A channel key never opens it.
`agent_access/` holds that door: `server.py` is the only code that knows the MCP SDK, `catalog.py` checks and runs every call, `read_tools.py` and `change_tools.py` list the tools. Each `AgentTool` names one permission from `schemas/keys.py`,
a Pydantic input that refuses unknown fields and an output model of listed fields. A tool calls the same services and controllers as the dashboard, takes the organization from the key and never opens a database, Qdrant or HTTP connection itself.
A tool that changes something names a `target` and needs a permission that does not end in `.read`; startup refuses anything else. `Catalog.change` writes `key_actions` "started" before the change and "done" or "failed" after it: no record, no change. Never put instructions, documents or questions in a record, log or trace.
`VersionService.publish_for_agent` is the only way an agent publishes: it needs the exact list of channels that change and refuses a version with a tool that changes data. Never give an agent a tool that removes a version, channel, key or conversation, or that handles credentials, members or roles.
Add a new permission to `KEY_PERMISSIONS` and `features/keys/permissions.ts` too, and keep spend, conversations and removing out of every starting point: only the person ticks them, one by one or with Select all. Tests are `test_agent_access.py` and `test_agent_changes.py`. Browser journeys E3-L and E3-O cover it.
Revoking keeps the row, sets `revoked_at` and `revoked_by`, and replaces the digest. `visitor_exchanges.key_id` has no foreign key and grants nothing. `features/keys/` holds Settings → MCP (`mcp-access.tsx`: the workspace keys, called MCP keys on screen, with the address and steps in the How to connect drawer, `ConnectSteps`; a row opens `KeyDetails`), Settings → API keys (channel keys only) and an API channel's own list. Never mix the two kinds in one list. `GET /orgs/{org_id}/mcp` gives admins the public address.
A wrong-kind browser id looks like an off channel. History keeps `visitor_exchanges.channel_kind` and
`channel_id` (set null when the channel is removed). The usage ledger records the kind only, never a channel name or id. Versions in use (served or targeted by
a queued or running evaluation) are never deleted or pruned. Keep answer settings and channel settings saved
separately and never reset one on saving the other. Preview saved knowledge, settings, chosen tools, enabled followers, disabled followers
and pins before creating a version. Reuse VersionDialog to publish the saved draft (name required) and let the
server freeze the configuration; the Versions table row menu opens drawers for Rename and Save as new version and a modal for Delete. `/versions/:number` is `VersionPage`: it finds the version in the organization's own `useVersions` list, and removing a tool or `AddTool` there saves to the same version (`updateVersionTools`). Save as new version is for other answer settings, and `selectionToSave` leaves the source's writes for a fresh choice. Keep the embedding model and chunking read-only when saving. Answer settings has a separate drawer opened by `/channels#answers` (Tools links to it). Each existing channel has its own page.
Web chat and Widget replies use light Markdown (`CHANNEL_FORMATTING`) and can carry a form (`FORM_CHANNELS` in `tools/prompts.py`). The model's
reply only names a bound tool in `form`; `ToolRegistry.form` returns that tool's fields, built by `form_fields` in `tools/remote.py` from its
saved parameters. Send labels, types and required flags only, never a tool name. `features/visitor/chat-form.tsx` submits an ordinary question
(`form-message.ts` writes one `Label: value` line per field, with numbers as the tool call repeats them, so `stated` accepts them). Never add a
form endpoint or send a tool's arguments from the browser, and keep the reply text usable without the form.
Push channels use one delivery pipeline: `ChannelService.receive` filters, rate limits and inserts a
`channel_deliveries` row (unique per organization, channel and event id; `channel_id` cascades on removal), and `ChannelDeliveryService` in the worker claims it
under the organization's row lock, which requires its channel to exist and be on, answers through `VisitorService.answer(org, channel_id, …, sender=)`, rechecks the channel before sending, and sends through the adapter in
`channel_adapters()` (`app/composition.py`; register each push channel there, never anywhere else). Deliveries run on the
`channels` queue without the `background` lock. `DeliveryRepository.claim` is the only code that decides whose turn it is: the oldest queued message of a conversation, one answer at a time in each conversation, and at most half of
`WORKER_CONCURRENCY` for one organization; `DeliveryBusy` means try again. Replies are at most once: recovery
fails `sending` rows and never resends them. An `answering` row last touched before this worker started is queued again, at most `MAX_ATTEMPTS` times.
Only these turns carry `Turn.delivery_id`. With it, `AgentService.answer_saved` saves each finished step through LangGraph's PostgreSQL checkpointer and
continues after the last one while `conditions` (version, model, prompt, tools) still match; otherwise it starts over. A step that a continued answer needs must be in the
graph's state: a call's evidence and activity travel as its result's artifact (`Supplied`), the turn's counters as `progress`. Never keep such state only in memory, and never
read "nothing is next" as "finished". `CheckpointRepository` is the only code that opens the checkpoint tables or builds a thread id (`<org_id>:<delivery_id>`); upgrading
`langgraph-checkpoint-postgres` may need a revision, which `test_checkpoints.py` detects. Never call the package's `setup()`.
`ToolWriteRepository` records a change right before its bytes leave: `started` means the outcome is unknown and always ends in `CHANGE_UNCONFIRMED`, `failed` may be sent again.
Every new way to send a change must pass `begin` to `outbound`. `test_answer_resume.py` stops an answer at every save, and `test_worker_recovery.py` kills real workers. The allow list is `config.allowed_users`; test adapters
live only under `backend/tests` and are never registered. Conversations (path `/visitors`) filters threads by `channel_id` and not-helpful ratings.
Slack (`channels/slack.py`, registered in `channel_adapters()`) only verifies, parses and calls Slack's Web API through
`tools/outbound.py`; its base URL is a constructor argument that only tests change. `POST /api/v1/channels/{channel_id}/webhook`
(`channel_webhook_router.py`, public) verifies the signature against the raw body before any parse or write, answers
`url_verification` and queues events through `ChannelService.receive`. The Add channel drawer connects Slack in three steps (app manifest, keys, then the new channel's event URL); the manifest and
event instructions live in `features/channels/kinds/slack-setup.tsx`, shared with the channel page. A Slack channel exists only once connected
(`POST /channels/slack` with a name, `POST /channels/{channel_id}/test`). The list returns added rows only: `POST /channels` with
`{kind: web|widget|api|vapi, name}` adds one and `DELETE /channels/{channel_id}` removes any (removing an `api` or `vapi` channel also deletes its keys).
An organization can connect several Slack workspaces. Its token and
signing secret are write-only and encrypted with `ProviderRepository.encrypt`. Its allow list is optional: empty answers everyone who can message the bot.
`ChannelService.record` keeps `state.last_error` for the Needs attention status. Browser journey E3-E covers it with a local fake Slack.
Gmail (`channels/gmail.py`, registered in `channel_adapters()`) uses the standard library only (`imaplib`, `smtplib`, `email`) against
`imap.gmail.com:993` and `smtp.gmail.com:465`; hosts and ports are constructor arguments that only tests change. Adapters split into
`WebhookAdapter` (Slack and WhatsApp) and `PolledAdapter` (Gmail and Telegram, `fetch(credentials, cursor)`); `ChannelAdapter` keeps `test` and `send(..., reply=)`.
A Gmail channel exists only once connected (`POST /channels/gmail` with a name, `POST /channels/{channel_id}/test`; the address is in
`config`, the app password encrypted with `ProviderRepository.encrypt`). An address is connected to one Gmail channel of an organization,
checked under the organization's write lock. The worker's `poll_mailboxes` thread calls `ChannelService.check(org, channel_id)` for each enabled
Gmail channel about every 60 seconds under the `channels` lock without blocking. The cursor lives in `state.cursor` and is saved after each message;
the Message-ID is the dedupe key and reply headers travel in `channel_deliveries.reply`. Mail is answered when the optional allow list is empty or matches, it is not
automated, not from the bot, and Gmail's `Authentication-Results` shows DMARC or aligned DKIM pass. `config.answer_addresses` (optional)
limits it to mail with one of those addresses in To or Cc and replies from that address, and `config.sender_name` is the name shown beside it; `ChannelService.receive` applies both.
The model writes the source list under a Slack or email reply, so `channel_formatting` asks for it only while `show_sources` is on. Tests use the fake IMAP/SMTP server in
`backend/tests/gmail_fixture.py` and never reach Google. Browser journey E3-F covers it. E3-H exercises every push channel through the worker.
Telegram (`channels/telegram.py`, registered in `channel_adapters()`) long polls the Bot API through `tools/outbound.py`; its base URL and clock are
constructor arguments that only tests change. The token is part of the URL, so never call Telegram any other way or put a URL in an error or a log.
A channel exists only once connected (`POST /channels/telegram` with a name and token); `config` holds `bot_id`, `username` and `allowed_users`, and
`IDENTITY` in `schemas/channels.py` names the keys only connecting may set. One bot belongs to one channel of an organization, checked before its messages are
read and again under the write lock. Never delete a bot's webhook. The worker's `poll_chats` thread calls `ChannelService.check` with no organization lock,
one check per channel; the event id `<chat id>:<message id>` stops duplicates, and `check` writes state only when it changes. Only private text chats are answered, none older than an hour.
`Inbound.handle` is for the allow list only. `ReplyRefused` fails one delivery without marking the channel. `TypingAdapter` shows typing while the model writes and
must end before the reply. The model answers `/start`. Tests use `backend/tests/telegram_fixture.py` and never reach Telegram. Browser journey E3-I covers it.
WhatsApp (`channels/whatsapp.py`, registered in `channel_adapters()`) picks `whatsapp_meta.py` or `whatsapp_twilio.py` by `credentials["provider"]`; nothing else may ask which one it is except connecting,
replacing keys and the page. Base URLs and Meta's clock are constructor arguments that only tests change, and every call goes through `tools/outbound.py`. Adapters may also be `HandshakeAdapter` (Meta checks the address with a GET),
`LinkedAdapter` (`link`, `unlink`: AskBase sets the address at the provider, and never replaces another service's unless a person confirmed) and `RegisteredAdapter` (the PIN: passed on once, never stored or logged). A webhook returns many
`messages` and `outcomes`; an `Outcome` is what the provider says later about a sent reply, found by `channel_deliveries.message_ids` within the organization and channel. `state.last_error` is the last call and the next good one clears it;
`state.delivery_error` is an account problem reported later and only a delivered reply clears it. Raise `ReplyRefused` for one person's problem. When Twilio's webhook is changed, send back every setting it had. The signature covers `ASKBASE_PUBLIC_URL`, never the
request's Host. `contact` is required, enters the prompt through `CONTACT_LINE` and is checked by `clean_contact`; keep it that strict. Compare numbers with `same_number`. The daily limit counts a message on its first attempt in the worker, 100 per person first.
A queued Telegram or WhatsApp message expires after an hour, unless an answer had begun. Tests use `whatsapp_fixture.py` and `twilio_fixture.py` and never reach Meta or Twilio. Browser journey E3-N covers it.
Vapi (`vapi_router.py`, `controllers/vapi_controller.py`) is a phone call's Custom LLM. `schemas/vapi.py` is the only code that knows Vapi's fields: read the caller's words and
`call.id`, and never log or save the rest. The key is checked before the body is read. After that every outcome is a 200 that says something, because Vapi ends a call on an
HTTP error: `paused_message`, `trouble_message` or `waiting_message` from `VapiConfig`, never new fixed text. Keep `CALL_SECONDS` under Vapi's 20 second default. `agent_events/speech.py` makes an answer
fit to be read aloud; the saved one keeps its markers. History comes from `visitor_exchanges.thread_key`, matched with the organization and channel, never from the request.
Calls have their own `ChatPool` (`VOICE_CONCURRENCY`, half per channel). `ToolPolicy.on_a_call` drops every tool that changes data and slow web tools for `VOICE_CHANNELS`; keep a new write or slow tool out of it.
`tools/phone_prompt.md` is the phone prompt, at most 1,000 characters. Tests are `test_vapi.py` and `test_speech.py` and never reach Vapi. Browser journey E3-M covers it.

Settings uses the shared tabs for Organization, Model provider, Indexing, Integrations, MCP, API keys and Observability. My account uses them for Profile, Password and Recent sign-ins.
Evaluations → Configuration (`/evaluations/settings`) uses them for Models, Scores and Limits: one form, saved together, that opens the tab with a mistake.
Preserve independent drafts and the `/settings#integrations` link from Tools.

Settings → Integrations manages encrypted web service credentials and an optional Allowed websites switch per provider. Keep saved origins when switched off. Use one HTTPS origin per field and enforce enabled lists for tests, draft chat and single-page imports. Widget and integration settings share `WebsiteInputs`. Widget origins are independent and allow HTTP localhost with a port and an empty list. Keep test progress and results in `features/settings/connection-test.tsx`. Show safe errors only and clear page-specific feedback when the URL changes. Tools (`features/tools/tool-groups.tsx`) is one grid of `ToolCard`: knowledge, connected apps, Python and Custom APIs, without group titles. Categories group apps in Settings → Integrations only. A connected app's card links to its page and shows how many tools are on, with a badge only when something needs attention; never list or switch its tools there. The other cards have their switch. `ToolMenu` (`remove-tool.tsx`) removes a Custom API or disconnects an app from its card. Keep a card's controls above the link that covers it. An app's page groups its tools in tiles (`Search` and `Websites`, or the kind of record), and a limit's value says what it counts. `PATCH /tools` changes only the capabilities it names, and `limits` must name their `provider`. `useAssign` is the one way the UI moves or turns off a web tool, and it confirms before page reading is turned off. Version tool choices are grouped by the app serving each capability now; a version never stores the app. Each tool has its own page: `/tools/knowledge-retrieval`, `/tools/apps/:app` (`app-page.tsx`; `/tools/web-search` only redirects) and `/tools/custom-api/:id`, opened from its card. Settings → Integrations (`features/settings/integrations.tsx`) shows external apps only, never Custom APIs: `APPS` in `features/integrations/apps.ts` is the one list of names, categories, one-line descriptions and logos, and `ConnectDrawer` holds the key, test and disconnecting. Logos are the vendors' official files stored in `features/integrations/logos/`; never load one from another site. The pages read the organization's own tool catalog, so an unknown or other organization's id is not found, and unknown `/tools/*` addresses are not found too. Add tool uses `ToolDrawer`. A connected app opens its page; any other is connected in the drawer. Custom API uses `ConnectorForm` in the same drawer and then opens its page with the preview. Reuse `features/settings/connection-editor.tsx` for website restrictions, key entry, testing and disconnecting in both drawers. Require verification before activation. Keep provider preferences separate from active assignments and validate request limits with `schemas/web.py`. Generate the agent prompt and callable tools from the same per-turn settings. Use Activity settings for visibility. Removing a tool preserves its connection. Both require admin access. Keep the server responsible for visibility, never expose credentials or raw provider results, and keep source visibility independent.

Keep editable model instructions separate from reviewed definitions, switches and credentials. Bind guidance only
to authorized tool descriptions in `ToolRegistry.bind`. Use the stable capability key across web providers and the
connector plus operation name for remote tools. Freeze selected guidance via `ToolFreezer`, keep source guidance
for unchanged tools on Save as new version, and leave evaluation retrieval on its standard description.

The Tools table controls workspace Draft chat. Owners and admins can switch knowledge, assigned web tools,
registered Python operations and individual remote operations on or off. A version freezes its own tools
when it is made (`versions.tools`: `knowledge`, web capabilities, `web_call_limit` and reviewed remote
operations with the definition reviewed then), validated by `VersionTools` in `schemas/web.py` and chosen
through `ToolFreezer` (`services/version_tools.py`). They are never part of `PATCH /versions/{number}`. `VersionService.change_tools` edits them in place: it keeps every tool that stays exactly as it was, and refuses a choice made from tools the version no longer has;
Save as new version restores reads in the drawer and requires a fresh choice for
each write (E3-G). A chosen operation adopts its reviewed new definition when it changes. The new version can
change the web call limit, and the Tools switches never change a version. Every
turn gets one `ToolPolicy` from `ToolService.policy_for`: workspace Draft follows the live switches, any
turn on a version (visitors, keys, channels, workspace chat on a version) uses its frozen tools, and
evaluations bind retrieval only whatever the version froze (the report records `tools: knowledge_only`).
`ToolRegistry` binds from that policy through one path; do not add `if published` branches. Web
capabilities recheck the active provider at dispatch. A frozen operation is not bound once its connector or
operation is gone, and is refused with no `tools/call` when the live definition differs from the frozen
one. A published turn never edits Draft connector state. The frozen web limit and `MAX_CALLS` are the turn
budget. Loading a Python group for the catalog uses an empty question. Keep factories side-effect free and put network calls in handlers.
Use a stable, unique operation ID distinct from the reserved switch names `knowledge` and `web`.
Keep new Python and remote tools off until reviewed. A version with no chosen tools answers from its knowledge only, and Python operations are never part of a version.
A failed tool call (502) and a missing or invalid argument go back to the model as a tool message, so it replies or asks; access and
configuration errors still end the turn, and a service's error body never reaches the model (only its HTTP status).
LangChain drops a dotted property from the tool schema a model reads, so `remote.model_schema` shows `name.firstName` as `name_firstName` and maps the call back.
Use `tools/remote.py` for Custom API calls, `tools/api_request.py` for the
Custom API request template, `tools/outbound.py` for bounded HTTPS, and `ConnectorRepository` for tenant-scoped state.
The Custom API form supplies a name-based description when guidance is blank. Keep response tags and
uncommitted input under the same field validation in `features/tools/connection-input.ts`. JSON mode (`connection-json.ts`)
reads and writes that same form in the browser, through `use-connection.ts` in both the drawer and the saved tool's **JSON** tab. Keep its prompt example valid and secret values out of its text.
Connections are shared by the whole organization. A Custom API operation may read or write
(GET, POST, PUT, PATCH, DELETE): its saved `request` is the only source of the method, URL, query, body and header
names, and parameters fill it only as typed values (a path parameter is one percent-encoded segment; a body name with dots, such as `name.firstName`, is nested into objects; an `optional` one is left out when it has no value). The model never
supplies a URL or a free-form body. A write is never sent while connecting, follows no redirect and is never retried;
a GET follows redirects only within its own host, rechecking the address. Only origins the operator lists in `ASKBASE_LOCAL_SERVICES` (this computer only, `tools/local_services.py`) may use HTTP, a custom port or a loopback address. A write takes no boolean, and every other
argument must be stated as a whole value in the current message (`stated` in `tools/remote.py`) or, for email, in the sender's own address or name
(`Turn.person`, set from the delivery's `reply` and placed before the email by `SENDER_DETAILS`; never put it in the system prompt or guess a missing name). Any 2xx answer to a
write is a success. Once a write was sent, `Turn.write_sent` makes `AgentService.run` answer a failed or unanswered turn
with `CHANGE_UNCONFIRMED` (a plain `conversation` reply is kept when the service accepted every write); do not let a later check turn a sent write into a failure. A Custom API authenticates with
secret headers only (`Authorization` included). Secret values are encrypted in
`draft_connectors`, are write-only, and never enter a definition, version, event, log or response. Replace them with
`PUT /tools/connectors/{id}/credentials`, which changes nothing else.
Recheck access at dispatch and require new approval after a definition changes.
Keep changed operation names in `draft_connectors.changed` until reviewed against the current revision.
Never expose unfiltered API data unless an administrator saved `*` as the response fields; keep the credential check and the 8,000 byte cap then too. Administrators edit a saved connection with `PUT /tools/connectors/{id}` (nothing is sent; a changed definition
switches it off; saved secrets are kept only for the same scheme, host and port) and call it by hand with
`POST /tools/connectors/{id}/test`, which shows the whole reply unless it holds a credential. Tool pages use tabs through `SettingsTabs` and keep
panels mounted so edits survive. `POST /tools/knowledge/test` searches Draft knowledge and `POST /tools/web/test` runs
one capability of a verified integration; neither saves or switches anything (`features/tools/built-in-tests.tsx`). Keep connecting shared in
`features/tools/tool-drawer.tsx` and `features/tools/connector-form.tsx` and operations and review in `features/tools/connector-sections.tsx`
across Tools and Settings.

An app with its own tools (Twenty, Monid) is one `draft_connectors` row per organization with `kind` set to the app and one definition per operation, built by its module in
`tools/apps/` and listed in `APPS` there. The module owns paths, filters, returned fields and the check that each value was stated; `remote.app_call` does the sending, so
an app module never opens a connection. Bump an operation's `version` whenever it would send something else. `POST` and `PUT /tools/apps/{app}` test the key before saving and
`POST /tools/apps/{app}/test` tests the saved one. A definition's `audience` is `workspace`, `optional` or `draft` (workspace Draft chat only, never frozen in a version); `remote.available` applies it when tools are bound and again before sending.
Only `create_person` is optional: visitors get it from the version their channel serves, and there is no other switch for it. Never give visitors a tool that reads, changes or deletes CRM records.
An update or delete finds its record on the server (`one` in `tools/apps/twenty.py`) and stops unless exactly one matches the name in the message. A delete tool has `confirm` in its
definition: it only sets `Turn.confirmation`, and is bound only when `Turn.can_confirm` is set, which only the browser chat route does. The card is saved in the message's `retrieval.confirmation` as a `PendingDelete`; serve it only as `Confirmation`,
without the record id. `POST /messages/{message_id}/confirmation` claims it under a row lock, then `ToolService.confirm_delete` checks everything again. `twenty.remove` is the only place that builds a delete: one record id and `soft_delete=true`, always. Never confirm from a chat message.
The Test tab runs every tool of an app except a `draft` one, on or off, through `ToolService.test_app`. A delete there first returns the record it found (`confirm`, never its id)
and is sent only when the same record comes back.
`ToolService.check_app` adds tools a release introduced, off, and never changes saved definitions or the revision.
In the browser, `ownTools` in `APPS` marks these apps, `AppConnection` is their form and `OwnAppTools` their list. `backend/tests/twenty_fixture.py` follows Twenty's own server rules; tests never reach a real one.

Monid (`tools/apps/monid.py` calls its API, `tools/monid.py` runs the turn) has a fixed `URL`, connects with a key alone (`keyOnly`) and has one switch, `research`, on at connect (`ON`).
`monid_group` turns that switch into `monid_discover`, `monid_inspect` and `monid_run`; an `Operation.switch` names the switch that governs it. The closure holds one answer's state: run only what was
inspected, inspect only what was found, `MAX_RUNS` runs, `RUN_WAIT` for one run and one shared `WAIT`, one send per run with an `Idempotency-Key` and never a resend. Keep `readonly` and `maxCost` on the server.
`Operation.guidance` marks text that helps the model: it is cut at `MAX_GUIDANCE_BYTES` and is never evidence, a citation or an activity count. `ToolGroup.max_calls` raises the budget of a turn that binds the group;
`registry.max_calls` is the one value the registry, the model call limit and the prompt use. `Notice` (`tools/apps/errors.py`) carries AskBase's own words to the model; never put a provider's text in one.
`private_text.copied` refuses values worded like private evidence or private earlier replies (`Turn.private_replies`) unless the user (`Turn.said`) or Monid supplied them. It compares wording only.
The agent's instructions are `tools/monid_prompt.md`, at most 1,000 characters. Tests use `backend/tests/monid_fixture.py` and never reach Monid. Browser journey E3-J covers it.

Observability sends one Langfuse trace per answer to the organization's own project (`langfuse_connections`, one row, admins only,
`/orgs/{org_id}/observability`). `AgentService.chat` and `evaluate` wrap the whole turn in `AnswerTracing.answer`, and every `ainvoke` passes `trace.callbacks()`;
a new way to run the agent must do both. `services/answer_tracing.py` owns it all: one SDK client per process that holds no key and has no network, a `Recorder` that
collects the steps, `payload()` that rebuilds them from `ALLOWED` (and `CONTENT` when the organization sends it), and one `Sender` thread that posts through `outbound`
once, never again. Never add an attribute, raw error, credential, channel name or visitor identity to a trace without review, and never let the SDK send anything itself.
With content off the SDK must not hold any message (`mask`, `plain`). The connection is read again before each send, so switching off drops what waits.
Tracing may never fail an answer or make it wait. Upgrading `langfuse` or OpenTelemetry needs `test_answer_tracing.py` and `test_traced_answers.py`. Only
origins in `ASKBASE_LANGFUSE_ORIGINS` may be private or use HTTP. The form is `features/settings/observability.tsx`; keep the content warning visible, never in an `InfoTip`.
Tests use `backend/tests/langfuse_fixture.py` and never reach Langfuse. Browser journey E3-K covers it.

Register web adapters in `services/tool_service.py` and implement them in `tools/scrapers.py`. Normalize provider evidence in `tools/web_results.py`. Context.dev natural-language news queries use date filters for freshness. Omit the company-only newest sort. Only the reader verifies the connection and serves authorized single-page ingestion. Other capability checks must leave activation unchanged. A failed probe must not revoke a working connection. Recheck the active provider per capability at execution time. Keep web calls within the per-turn budget, including parallel batches. Only saved draft web evidence from the same organization and session may authorize a follow-up read in Draft chat; a published answer may read only pages its own turn found.

## Reliability rules

- Construct services in `app/composition.py`. Each API lifespan and worker owns its own
  resources through `shared_services`. Add HTTP-only resources in `api_services`. Register
  cleanup as soon as a resource opens. Keep SQL sessions and tenant context local to each operation.
- Use named FastAPI providers in `app/http_providers.py` and their `Annotated` types in routes.
  Only `get_services` reads lifespan state. FastAPI caches controllers per request.
  Override providers in tests with `app.dependency_overrides`.
- Use `BackgroundJobs` for dispatch, recovery and claiming. Keep one recovery owner per data directory and serialize work by organization.
- Use `RetrievalService` for indexed searches. Share the corpus read lock for draft snapshots. Hold the version lock as a reader only while resolving a version to its snapshot and reading it; deleting a version holds it exclusively. Do not hold a database transaction over a provider call.
- Rank against the first indexed query before text truncation, aggregate every saved result and snapshot the complete evaluation prompt hash and budgets. Reject incompatible retries.
- Run the worker process test only with a separate disposable `TEST_WORKER_REDIS_URL`. Live paid provider checks require explicit opt-in and dedicated test credentials.
