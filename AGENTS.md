# AskBase: Guide for coding agents

AskBase is a self-hosted RAG app: ingest documents and websites, chat with cited answers,
evaluate retrieval quality, and publish an assistant. It is a multi-tenant
system. Read [SPEC.md](SPEC.md) for the goals and [PROCESS.md](PROCESS.md) for the phase you
are working on.

## Target design in one paragraph

An organization is the tenant and owns all of its data. Each organization has one assistant
(settings only). Ingestion writes to a draft Qdrant collection. Publishing copies the draft
into an immutable release collection and moves a live alias to it. Evaluations can target the
draft or any release. Visitor history can be promoted into evaluation questions.

## Layout

- `backend/`: FastAPI app in `backend/app/`
  - `routers/`, `controllers/`, `services/`, `repositories/`, `models/`, `schemas/`
  - `graphs/rag_graph.py`: LangGraph retrieval and answer flow
  - `workers/`: Celery worker
  - `migrations/`: Alembic
  - `tests/`: pytest
- `frontend/`: React, Vite, TypeScript. Pages in `src/app/pages/`, features in
  `src/features/`, API clients in `src/lib/api/`.
- Public docs at `/documentation` use `app/pages/documentation-page.tsx` and
  `features/documentation/` under `frontend/src/`. Keep all topic routes outside
  `AuthGate` and use placeholders in examples. Never load session or tenant data there.
- Shared UI tokens live in `frontend/src/design/themes.ts` and `frontend/src/index.css`.
  Use `src/ui/` for controls, including `buttonVariants` for links styled as buttons.
  Use `Table stack` for dense tables that need to wrap on narrow screens. Sidebar groups
  and page access are defined in `src/app/routes.ts`. The header contains the account menu.
- The sign-in and setup layouts share `frontend/public/twilight.webp`. First-run and
  organization creation steps share `features/organizations/setup-wizard.tsx`. Keep `/login`,
  `/setup` and `/organizations/new` outside `AppShell`. `AuthGate` protects the workspace
  and redirects guests. The public assistant route remains outside that gate.
- Website source URL format checks live in `frontend/src/features/sources/website-url.ts`.
- `setup.sh` manages the same Docker installation locally and on a VPS. Docker bootstrap
  helpers live in `deploy/docker.sh`. `compose.yaml` runs the API with the built frontend,
  worker, Redis and Qdrant. Caddy is optional after owner registration.
- Preserve `.env`, persistent volumes, `data/` and private backups. Use an isolated Compose
  project, disposable data directory and separate ports for installer tests.
- `run.sh`: local development (Redis and Qdrant in Docker, API, worker and Vite locally).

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
2. **One Qdrant access layer.** Collection and alias names are derived in one place. Do not
   build collection names or call Qdrant directly from services, routers or workers.
3. **Releases are immutable.** Never modify a release collection after it is created. Change
   the draft, then publish a new release.
4. **Visitors query the live alias only.** Public endpoints serve the live release of a
   published assistant and nothing else.
5. **No legacy.** The app is not in production. Delete obsolete code instead of keeping
   compatibility paths, and rewrite migrations when needed.
6. **No Gmail.** The Gmail integration is removed. Do not add or show it.
7. **One assistant per organization.** Do not reintroduce multiple assistants, assistant
   versions or per-assistant knowledge copies.
8. **One evaluation engine.** Do not add a second evaluation or "answer checks" system.
9. **Secrets.** Response API keys are shown once and stored as digests. Session tokens are stored
   as digests and passwords as salted hashes. Model provider keys are encrypted per organization
   and provider by `ProviderRepository`. Never log keys or tokens or commit `.env` or the installation
   encryption key.

## Working method

- Work one phase at a time, in the order in `PROCESS.md`. Do not start the next phase until
  the current phase's "Done when" list is true.
- Add or update tests in the same change. Isolation tests are required from Phase 2 onward.
- Update `SPEC.md`, `AGENTS.md` and `README.md` when behavior or structure changes.
- Prefer small, focused commits. Do not commit unless asked.
- Before closing a phase, run the review checklist in `PROCESS.md`.

## Current status

Phase 7 (real login) is done: all seven phases are complete. Users sign in with an email and
password (`AuthService`, cookie `askbase_session`, digest-only storage). `memberships` give a
role (`owner`, `admin`, `member`) per organization; routes depend on `OrgId` (any member) or
`AdminOrgId` (admin and owner) from `dependencies.py`, and a non-member gets a 404. The first
account and organization are created together through `SetupWizard`. The same wizard creates
additional organizations. Team admins add accounts directly, and the founding owner is protected
from removal or role changes. Sign-ins are rate limited and audited in `sign_in_events`.
OpenRouter and OpenAI settings are organization scoped, and releases keep their provider and
models. Assistant visibility controls public citations. The Questions page disables its actions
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
Follow-ups pass the previous exchange ID, and `VisitorRepository` resolves it within the organization.
`VisitorUpdates` publishes per-organization Redis signals for the signed-in Visitors event stream.
`VisitorPresence` tracks open widget and hosted chats using short-lived leases. Evaluations (Phase 5), the assistant, hosted page, widget,
keys and rate limits (Phase 4), and drafts, releases and the live alias (Phase 3) are in place.
