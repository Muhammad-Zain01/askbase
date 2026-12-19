# AskBase: Guide for coding agents

AskBase is a self-hosted RAG app: ingest documents and websites, chat with cited answers,
evaluate retrieval quality, and publish an assistant. It is a multi-tenant
system. Read [SPEC.md](docs/SPEC.md) for product requirements and follow the
[engineering checklist](docs/PROCESS.md) for every change.

## Target design in one paragraph

An organization is the tenant and owns all of its data. Each organization has one assistant
(settings only). Ingestion writes to a draft Qdrant collection. Publishing copies the draft
into an immutable release collection. Each channel serves the latest release or one it is pinned to. Evaluations can target the
draft or any release. Visitor history can be promoted into evaluation questions.

## Layout

- `backend/`: FastAPI app in `backend/app/`
  - `routers/`, `controllers/`, `services/`, `repositories/`, `models/`, `schemas/`
  - `services/rag_service.py` runs one LangGraph agent for chat and evaluation. Register tools in `tools/registry.py`. Bind scope on the server.
  - `agent_events/wire.py` maps authorized tool calls into AgentDock events. Keep raw results out of events.
- `tools/runtime.py` defines `Operation`, `ToolGroup` and the per-turn evidence store. Register authenticated Draft groups in `tools/registry.py` under `DRAFT_GROUPS`. Keep provider logic in adapters. Supply only authorized operations, strict input schemas, stable IDs, explicit budgets, permission rechecks and normalized citations. See `backend/tests/test_tool_registry.py` for the test-only adapter. Never register it in the application.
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
  and page access are defined in `src/app/routes.ts`. The header contains the account menu.
  Follow the design rules below.
- Dashboard is the signed-in home. Keep `HOME_PATH` and route tests aligned. Use one
  `useDashboard` request per organization and period. Aggregate in `DashboardRepository`,
  read the release Web chat serves through `ChannelService`, and keep daily chart
  values available by keyboard. Never count pending exchanges or sum daily distinct visitors.
- Only owners and admins may request Dashboard usage. Bind a UsageRecorder scope at
  the authorized job, turn or probe. Count each actual SDK send once, including retries.
  Never charge callback aggregates. Preserve pending evidence across interrupted writes.
  Keep operator rates and reported credits distinct, use exact decimals, and never store
  prompts, tool arguments, URLs or customer labels in the ledger. The worker owns cleanup.
- The sign-in and setup layouts share `features/auth/auth-layout.tsx`. First-run and
  organization creation steps share `features/organizations/setup-wizard.tsx`. Keep `/login`,
  `/setup` and `/organizations/new` outside `AppShell`. `AuthGate` protects the workspace
  and redirects guests. The public assistant route remains outside that gate.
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

The interface is modern and minimal: white surfaces on a cool light canvas, ink text, an indigo `primary`
(`accent` has the same value), hairline borders, soft rounded corners and very soft shadows. Primary leads: it marks
primary keys, focus, selection, the active sidebar item, active tabs, switches and checkboxes when on, links, progress,
the current step and icon tiles. Other colour means status only (success, warning, danger). No gradients on surfaces,
no glow, no illustration or decorative imagery, no emoji, no oversized hero type.

- **Tokens.** Colours, corners and fonts come from `themes.ts` only (through Tailwind names; no hex in components).
  Corners: `rounded-sm` 6px (small chips, kbd, focus targets on links), `rounded-md` 8px (controls, menu items),
  `rounded-lg` 12px (cards, panels, menus, popovers, alerts), `rounded-xl` 16px (the main content panel, dialogs,
  the auth and setup cards, empty-state tiles). `rounded-full` is for badges, count pills, avatars, switches,
  progress bars, wizard steps and status dots. Never use arbitrary `rounded-[..]` (the checkbox's 5px is the one
  exception). Primary is `#4f46e5`; canvas `#f6f7f9`; borders `#e7e8ec`.
- **Type.** `text-2xs` 12px (labels, badges, kbd), `text-xs` 13px (help, table headers, metadata), `text-sm` 14px
  (body, tables, controls), `text-base` 15px (card and dialog titles), `text-lg` 17px, `text-xl` 22px (page titles,
  `font-semibold tracking-tight`), `text-2xl` 28px. Use `tabular-nums` for figures and `font-mono` for ids, keys,
  paths and code. No arbitrary `text-[..]` sizes.
- **Depth.** `.bevel` (primary and destructive keys: flat fill, faint top highlight, soft shadow, darker on hover),
  `.bevel-neutral` (neutral keys, selects, the organization switcher, the raised segment: white, hairline border,
  soft shadow, primary-tinted hover) and `.recessed` (text fields) in `index.css` are the only depth effects, plus
  `shadow-xs` on cards and the content panel and `shadow-pop` on popovers, dialogs and sheets. Use them through
  `src/ui/`; never copy their shadows into a page.
- **Colour.** Inline links use the `text-link` utility (primary, soft underline that strengthens on hover). Selected rows use
  `bg-primary/5`, the active sidebar item and chat session use `bg-primary/8 text-primary`, active tabs and
  segments use primary text, and tinted tiles (`EmptyState`, stat icons, `FileDrop`) use `bg-primary/8 text-primary`.
  Never use ink (`text-fg`, `border-fg`, `bg-fg`) for active, selected or current states. Status uses `Badge` tones.
- **Controls.** 36px high by default (`--control-h`); `sm` 32px for toolbars and table actions; `xs` 28px inside
  rows. One `primary` button per view; everything else is `outline`, `soft` or `ghost`. Selects are neutral keys,
  text inputs are flat fields with a primary focus border and a 3px primary ring. Use `ui/menu.tsx` for drop-down
  commands. Checkboxes are always `ui/checkbox.tsx` (Radix, 16px, primary when checked, `checked="indeterminate"`
  for a partial select-all); never use a native `<input type="checkbox">` or `accent-*` styling.
- **Layout.** The sidebar (15rem) sits on the canvas with the logo at the top; each page renders in the bordered
  `rounded-xl` panel beside it. Use `ScrollPage` and `PageHeader` for pages, with the same left edge everywhere: cap
  settings-style content with `max-w-3xl` but never centre it. Cards have a 20px pad (`--pad`), a header bar with a
  rule below and an optional tinted footer. Do not nest cards.
- **Drawers.** Use `ui/sheet.tsx` for modal tasks across the workspace. Open at the right edge with a fixed header,
  scrolling body and fixed footer for actions. Mobile navigation opens on the left. Use `SheetChoice` for setup
  options, `FormSheet` for single-step forms and `ConfirmSheet` for destructive actions. Keep Cancel available
  before confirmation and prevent dismissal while saving.
- **Tables.** Wrap them in a `Card` or `TableFrame`. Headers are 36px and tinted, rows 44px, 14px text, hairline
  rules, no zebra stripes. Put row actions in the last column as `ghost` `icon-sm` buttons or a menu. Status columns
  use `Badge` with `dot`.
- **Help.** Use `info` on page and card headers, settings rows and labeled fields for background explanations.
  Keep `InfoTip` content noninteractive. Keep actions, validation, current state and warnings visible.
- **Empty and loading.** `EmptyState` for empty lists, `Skeleton` rows for loading tables, and a short
  `role="status"` line for anything else.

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
3. **Releases are immutable.** Never modify a release collection after it is created. Change
   the draft, then publish a new release. Release names are optional. Keep release numbers
   permanent using `organizations.last_release_number`. Serialize deletion with publication
   and protect releases a channel serves and queued or running evaluation targets.
4. **Visitors query their channel's release only.** Public endpoints serve the release the
   channel resolves to while it is enabled, and nothing else.
5. **No legacy.** The app is not in production. Delete obsolete code instead of keeping
   compatibility paths, and rewrite migrations when needed.
6. **No Gmail.** The Gmail integration is removed. Do not add or show it.
7. **One assistant per organization.** Do not reintroduce multiple assistants, assistant
   versions or per-assistant knowledge copies.
8. **One evaluation engine.** Do not add a second evaluation or "answer checks" system.
9. **Secrets.** Response API keys are shown once and stored as digests. Session tokens are stored
   as digests and passwords as salted hashes. Model provider keys are encrypted per organization,
   provider and slot by `ProviderRepository`. Never log keys or tokens or commit `.env` or the installation
   encryption key.

## Working method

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

Use LangChain `create_agent` on LangGraph for all chat and evaluation turns. Draft chat uses one verified web provider at a time. Firecrawl and Context.dev each support search, news, reading, mapping, crawling and research. Register only assigned tools and let the agent choose by intent. Never add paid web reads to published chat or evaluations.

Phase 7 (real login) is complete. Users sign in with an email and
password (`AuthService`, cookie `askbase_session`, digest-only storage). `memberships` give a
role (`owner`, `admin`, `member`) per organization; routes depend on `OrgId` (any member) or
`AdminOrgId` (admin and owner) from `dependencies.py`, and a non-member gets a 404. The first
account and organization are created together through `SetupWizard`. The same wizard creates
additional organizations. Team admins add accounts directly, and the founding owner is protected
from removal or role changes. Sign-ins are rate limited and audited in `sign_in_events`.
OpenRouter and OpenAI settings are organization scoped, and releases keep their provider and
models. Freeze embedding profiles and credential slots for releases and jobs. Only
embedding profile and chunking changes rebuild Draft. Preserve independent generator
and judge choices. Never replace an unavailable installation key. Assistant visibility controls public citations. The Questions page disables its actions
and displays a loader while question generation is queued or running. Evaluation generation
instructions and quote validation live in `evaluation_generation.py`. Approved questions can
carry reviewed relevance grades on evidence passages. New reports save Ragas verdicts and
score ranked retrieval against snapshotted grades. Earlier phases:

Phase 6 (visitor history) is done. Every visitor answer is stored in `visitor_exchanges`
(organization, release number, question, answer, status, sources, feedback), kept for the
assistant's `history_retention_days` and deleted by `VisitorRepository.purge`. Visitors and
keys can rate an answer by its id; `no_answer` is the unanswered flag. The Visitors page lists
history and `HistoryService.promote` turns a question into a pending evaluation question after
a person writes the reference answer. Visitors lists conversation summaries and individual messages. The saved
transcript is addressed by conversation ID and shows visitor bubbles on the right and assistant bubbles on the left.
Source buttons load passage text from the exchange's recorded release through `VectorRepository`.
The message actions menu opens the evaluation question drawer for a completed exchange.
Follow-ups pass only the previous exchange ID. Resolve at most four retained, completed ancestors within the organization and branch. Reject client-supplied visitor history. Insert promoted questions and link exchanges together in one transaction.
`VisitorUpdates` publishes per-organization Redis signals for the signed-in Visitors event stream.
`VisitorPresence` tracks open widget and hosted chats using short-lived leases. Evaluations (Phase 5), the assistant, hosted page, widget,
keys and rate limits (Phase 4), and drafts, releases and channel pins (Phase 3) are in place.

Workspace conversations keep target selection in the conversation store. Save requested and
resolved targets in the answer trace. Latest follows the newest release while a release number stays fixed.
Keep activity free of raw arguments on the wire and in history. Offer the retrieval inspector
only for answers with indexed passages. Keep tool citations independent of this control.

Both original browser chat POSTs return AgentDock SSE. The original response API remains JSON.
Use `openai_router.py` and `agent_events/openai_wire.py` for OpenAI-compatible text requests
and SSE. Reuse the chat pool and existing target, member, key and visitor checks. Keep the
`askbase` model alias bound to the channel's release. Direct Anthropic and Gemini chat use `services/native_chat.py`.
Role support comes from `core/providers.py`. Keep signatures and raw parts inside the turn. Chat cancellation must not save partial turns.
Use `core/errors.py` for safe error messages and recovery categories. Keep `ServiceError` text
application-owned. Never interpolate provider messages, input values or exception names into responses.
Run the browser journeys in `backend/tests/workspace.py` and `frontend/e2e/workspace.cjs`
with the isolated services described in the guide.

Settings uses `features/settings/settings-tabs.tsx` for keyboard navigation and URL fragments.
Channels (`/channels`, `features/channels/`) lists Web chat, API and Slack from one `useChannels` request beside one
`useAssistant` request; opening a channel drawer sends none. A `channels` row per organization and kind holds
`enabled` and `config`; `assistants` keeps answer settings only. A channel serves only while enabled, and
`VisitorService.open(org, kind)` is the one gate; `ChannelService.resolve_release` is the only code that turns a channel
into a release number (`channels.release_pin`, null follows the latest release). Releases in use (served or targeted by
a queued or running evaluation) are never deleted or pruned. Keep answer settings and channel settings saved
separately and never reset one on saving the other. Reuse ReleaseDialog to publish the saved draft and let the
server freeze the configuration. The drawer links use `/channels#answers`, `#web`, `#api` and `#slack`.
Push channels use one delivery pipeline: `ChannelService.receive` filters, rate limits and inserts a
`channel_deliveries` row (unique per organization, kind and event id), and `ChannelDeliveryService` in the worker claims it
with a conditional update, answers through `VisitorService.answer(channel=, sender=)` and sends through the adapter in
`channel_adapters()` (`app/composition.py`; register each push channel there, never anywhere else). Deliveries run on the
`channels` queue under their own per-organization lock, never the `background` lock. Replies are at most once: recovery
fails `sending` and stale `answering` rows and never resends. The allow list is `config.allowed_users`; test adapters
live only under `backend/tests` and are never registered. Visitors shows a Channel column only.
Slack (`channels/slack.py`, registered in `channel_adapters()`) only verifies, parses and calls Slack's Web API through
`tools/outbound.py`; its base URL is a constructor argument that only tests change. `POST /api/v1/channels/{channel_id}/webhook`
(`channel_webhook_router.py`, public) verifies the signature against the raw body before any parse or write, answers
`url_verification` and queues events through `ChannelService.receive`. A `slack` row exists only while connected
(`POST` and `DELETE /channels/slack`, `POST /channels/slack/test`; the list shows it as `setup` otherwise). Its token and
signing secret are write-only and encrypted with `ProviderRepository.encrypt`; it cannot be on with an empty allow list.
`ChannelService.record` keeps `state.last_error` for the Needs attention status. Browser journey E3-E covers it with a local fake Slack.

Settings uses the shared tabs for Organization, Model provider, Indexing and Integrations.
Preserve independent drafts and the `/settings#integrations` link from Tools.

Settings → Integrations manages encrypted web service credentials and an optional Allowed websites switch per provider. Keep saved origins when switched off. Use one HTTPS origin per field and enforce enabled lists for tests, draft chat and single-page imports. Web chat and integration settings share `WebsiteInputs`. Web chat origins are independent and allow HTTP localhost with a port and an empty list. Keep test progress and results in `features/settings/connection-test.tsx`. Show safe errors only and clear page-specific feedback when the URL changes. Tools lists active tools. List Web search once in Add tool and in the active table. Show every supported provider with its status. Reuse `features/settings/connection-editor.tsx` for website restrictions, key entry and testing in both drawers. Require verification before activation. Keep provider preferences separate from active assignments and validate request limits with `schemas/web.py`. Generate the agent prompt and callable tools from the same per-turn settings. Use Activity settings for visibility. Removing a tool preserves its connection. Both require admin access. Keep the server responsible for visibility, never expose credentials or raw provider results, and keep source visibility independent.

The Tools table controls Draft chat only. Owners and admins can switch knowledge, assigned web tools,
registered Python operations and individual remote operations on or off. Loading a Python group for the
catalog uses an empty question. Keep factories side-effect free and put network calls in handlers.
Use a stable, unique operation ID distinct from the reserved switch names `knowledge` and `web`.
Keep new Python and remote tools off until reviewed. Preserve knowledge-only behavior outside Draft.
Use `tools/remote.py` for the LangChain MCP sessions and filtered GET adapters, `tools/outbound.py`
for bounded HTTPS, and `ConnectorRepository` for tenant-scoped state. Only shared read-only services
are supported. Recheck access at dispatch and require new approval after an MCP definition changes.
Keep changed operation names in `draft_connectors.changed` until reviewed against the current revision.
Never expose bearer tokens, unfiltered API data or raw MCP messages. Keep setup and review shared in
`features/tools/connector-drawer.tsx` across Tools and Settings.

Register web adapters in `services/tool_service.py` and implement them in `tools/scrapers.py`. Normalize provider evidence in `tools/web_results.py`. Context.dev natural-language news queries use date filters for freshness. Omit the company-only newest sort. Only the reader verifies the connection and serves authorized single-page ingestion. Other capability checks must leave activation unchanged. A failed probe must not revoke a working connection. Recheck the active provider per capability at execution time. Keep web calls within the per-turn budget, including parallel batches. Only saved draft web evidence from the same organization and session may authorize a follow-up read.

## Reliability rules

- Construct services in `app/composition.py`. Each API lifespan and worker owns its own
  resources through `shared_services`. Add HTTP-only resources in `api_services`. Register
  cleanup as soon as a resource opens. Keep SQL sessions and tenant context local to each operation.
- Use named FastAPI providers in `app/http_providers.py` and their `Annotated` types in routes.
  Only `get_services` reads lifespan state. FastAPI caches controllers per request.
  Override providers in tests with `app.dependency_overrides`.
- Use `BackgroundJobs` for dispatch, recovery and claiming. Keep one recovery owner per data directory and serialize work by organization.
- Use `RetrievalService` for indexed searches. Share the corpus read lock for draft snapshots. Hold the release lock as a reader only while checking and reading a release; deleting a release holds it exclusively. Do not hold a database transaction over a provider call.
- Rank against the first indexed query before text truncation, aggregate every saved result and snapshot the complete evaluation prompt hash and budgets. Reject incompatible retries.
- Run the worker process test only with a separate disposable `TEST_WORKER_REDIS_URL`. Live paid provider checks require explicit opt-in and dedicated test credentials.
