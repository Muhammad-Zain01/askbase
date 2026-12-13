# AskBase

<img src="frontend/public/logo.svg" alt="AskBase logo" width="64" height="64">

AskBase is a self-hosted web app for asking questions about your documents and websites. It shows the passages behind each cited answer and gives you tools to measure how well the system finds and uses evidence.

**Retrieval-augmented generation (RAG)** means the app searches your indexed sources for relevant passages, then gives those passages to a language model to answer your question. When the available evidence is insufficient, AskBase can say so.

## Install on a laptop or VPS

Use the same installer on macOS or Linux. You need Git, Bash, Docker with modern Compose
and an OpenRouter or OpenAI key for onboarding. Node and Python run inside Docker.

```bash
git clone https://github.com/Muhammad-Zain01/askbase.git
cd askbase
./setup.sh
```

The installer offers to install missing Docker packages on Ubuntu and Debian, or Docker
Desktop on macOS with Homebrew. It asks before making system changes. For unattended
installation, install [Docker and Compose](https://docs.docker.com/engine/install/) first.
If Docker Desktop prompts you to finish setup, complete that step and rerun the command.

The first build downloads dependencies. The script creates a private `.env` if missing,
builds React and FastAPI into one image, and runs the API, worker, Redis and Qdrant.
It checks readiness and keeps existing data and configuration on subsequent runs.
Stop any active `./run.sh` session before using the installer.

Open [AskBase](http://127.0.0.1:8000) and create the first owner and organization.
Choose a model provider, enter its key and review indexing settings. Keep the installation
private until the wizard finishes. [Documentation](http://127.0.0.1:8000/documentation)
works before sign-in.

### VPS access

The default installation only listens on the server's loopback interface. From your computer,
open a tunnel and keep it running while you complete setup at the local address above.

```bash
ssh -N -L 8000:127.0.0.1:8000 USER@SERVER
```

For a public instance, point your domain at the VPS, allow inbound TCP ports 80 and 443,
and run this on the server after creating the owner. Substitute your own domain.

```bash
./setup.sh https askbase.example.com
```

This sets `ASKBASE_PUBLIC_URL`, enables secure session cookies and starts the optional
[Caddy HTTPS proxy](https://caddyserver.com/docs/automatic-https). Open your domain over
HTTPS and sign in again. The proxy blocks first-owner registration. If you already operate
a reverse proxy, skip the HTTPS command, set `ASKBASE_PUBLIC_URL` to your HTTPS origin
in `.env`, run `./setup.sh` again and proxy to `127.0.0.1:8000`. Keep the database ports private.

### Manage the installation

Run these commands from the checkout as the installation owner.

| Command | Action |
| --- | --- |
| `./setup.sh status` | Show container status and health |
| `./setup.sh logs` | Follow recent logs until Ctrl+C |
| `./setup.sh stop` | Stop services and retain data |
| `./setup.sh start` | Start the installed images |
| `./setup.sh restart` | Restart services with the current configuration |
| `./setup.sh backup` | Briefly stop the running installation, take a snapshot and restart it |
| `./setup.sh update` | Back up, fast-forward a clean Git branch and rebuild if updates are available |

Running services restart with the Docker daemon. Keep the checkout name or preserve its
Compose project name in `COMPOSE_PROJECT_NAME` when moving it so the same volumes are used.
For a port conflict, stop the conflicting process or change the corresponding
`ASKBASE_PORT`, `ASKBASE_REDIS_PORT` or `ASKBASE_QDRANT_PORT` in `.env` and rerun
`./setup.sh`. Never run two installations against the same data directory.

**Backups contain secrets.** The private archive under `backups/` includes `.env`,
SQLite, uploads, the provider encryption key when present, and the Redis and Qdrant volumes.
Keep an encrypted copy off the server. Do not commit or share the archive. Caddy manages
its own certificates separately. Before restoring, stop all services. Restore the matching
`.env` and `data/` together with the archived `redis/` and `qdrant/` contents in their respective
empty Compose volumes. Do not mix versions of the database, encryption key or vector index.

## Features

- **Import documents and websites.** Upload text-based PDF, Markdown, or plain text files. For websites, enter a full HTTP or HTTPS URL to import one page or discover pages to scrape. The drawer flags invalid addresses next to the URL field. Review the sources before sending them for indexing.
- **Manage your sources.** Search filenames and URLs on Ingestion, or filter the list to documents or websites. View indexed pages, read the extracted Markdown, inspect file ingestion attempts, and delete sources or individual website pages. Reuploading the same file reuses its document record.
- **Chat with citations.** Save conversations and open cited passages with their source URL or PDF page number when available.
- **Inspect retrieval.** See which passages were retrieved, their ranks and similarity scores, what reached the model, and how long retrieval took.
- **Track background work.** The Jobs page shows progress, errors, and retry options for file ingestion, website discovery and indexing, question generation, and evaluation runs.
- **Evaluate the pipeline.** Generate questions from the indexed text with an evidence review, or write your own. Rate supporting passages and approve questions before running an evaluation. Reports show Ragas judge verdicts and Recall@k, MRR@k, and nDCG@k for reviewed passage labels. Compare runs that tested the same questions, including draft against a release.
- **Work in organizations.** Each organization has its own sources, documents, conversations, evaluations and settings, and cannot see another organization's data. Switch or create organizations from the sidebar and rename them in Settings.
- **Publish releases.** Ingestion works on a draft. Publishing copies the draft into an immutable release and makes it live, and you can switch back to an earlier release. Chat and evaluations can target the draft or any release.
- **Publish an assistant.** Each organization has one assistant: instructions, model and passages per answer. Turn it on for a hosted chat link, a website widget (for the websites you allow) and an API-key protected response endpoint. All of them answer from the live release. You can hide citations and the Sources list from visitors in Assistant. See the public [widget guide](http://127.0.0.1:8000/documentation/widget) and [Developer API](http://127.0.0.1:8000/documentation/api) for examples.
- **Review visitor conversations.** Use Conversations to see each session and its activity, or Messages to filter individual questions and feedback. Both views open a transcript with visitor bubbles on the right and assistant bubbles on the left. In a completed exchange, choose **Use as a test** from the three-dot menu to open the evaluation question drawer.
- **Inspect a visitor reply’s sources.** Click a source below the answer to open the cited passage from the release that answered. The drawer keeps the source location visible if the release has been removed.
- **Learn from visitors.** Every visitor question is kept for a period you set, with the answer, the release that gave it, and any thumbs up or down. The Visitors page lists them, flags unanswered questions, and turns a question into a draft evaluation question once you write its reference answer.
- **Adjust the settings.** Each organization chooses its chat model, embedding model, chunk size and overlap. Indexing settings apply the next time a source is indexed.

## Navigation

Use the header to hide or show the sidebar, or open the navigation drawer on a phone.
The sidebar groups pages under Workspace, Evaluations and Organization. Open your initials to visit **My account**
or sign out. New installations open guided setup at `/setup`. After setup, private links
take you to `/login` and return you to the requested page once you sign in. Choose **Create
organization** in the sidebar to open the full-page wizard at `/organizations/new`.

**Documentation** opens in its own tab from the workspace, login and setup headers. Visit
`/documentation` directly without signing in, including on a new installation. Use the topic
sidebar or mobile menu to find [setup instructions](http://127.0.0.1:8000/documentation/setup),
guides and the Developer API reference. Examples use placeholders. Copy your own widget
snippet and create server keys under **Assistant** as an owner or administrator.

### Try the sample

1. Open **Ingestion → Add source** and upload [sample-support-handbook.md](sample-support-handbook.md). Review and submit the upload.
2. When indexing completes in **Jobs**, open **Chat** and ask “How long is the Larkwell trial?” The handbook says **21 days**.
3. Open the citation to read the supporting passage, or select **Inspect retrieval** to see the other passages retrieved for that answer.
4. In **Evaluations → Questions**, add or generate questions, approve them, and run an evaluation. Open **Reports** to inspect the results.

Roles per organization: **members** use the workspace, **admins** also publish, change the
assistant and settings and manage keys and people, **owners** also manage owners. Everything is
described in [SPEC.md](SPEC.md#accounts-and-access).

## How it works

1. **Ingest.** FastAPI saves the input and queues a job in Redis. A Celery worker extracts text, splits it into chunks with LangChain, and stores embeddings and source metadata in Qdrant.
2. **Answer.** LangGraph runs retrieval and generation. The app embeds the question, retrieves ranked passages from Qdrant, and asks the configured model to answer with citations.
3. **Evaluate.** Celery runs approved questions through the same retrieval and answer pipeline. Ragas scores retrieval and answer quality, and AskBase saves the report and its inputs.

| Component | Where to look |
| --- | --- |
| React, TypeScript, and Vite interface | [`frontend/src`](frontend/src) |
| FastAPI routers, controllers, and services | [`backend/app`](backend/app) |
| LangGraph retrieval and generation | [`backend/app/graphs`](backend/app/graphs) |
| Celery job execution | [`backend/app/workers`](backend/app/workers) |
| SQLite schema and Alembic migrations | [Database schema](DATABASE_SCHEMA.md) and [`backend/migrations`](backend/migrations) |

## Configuration and storage

- `.env.example` lists the environment settings. `RELEASE_RETENTION` (default 5) is how many of the newest releases are kept; the live release is always kept. The default embedding model is `openai/text-embedding-3-small`; each organization can choose another supported one in Settings. Every organization's vectors live in Qdrant collections named `org_<id>_...`.
- SQLite and the saved source files are stored under `data/`. Docker volumes persist the Qdrant index and Redis queue.
- Each organization stores its model provider credentials encrypted in SQLite. The API and worker read the same credentials from the shared data directory. Switching providers rebuilds the draft. Existing releases keep their original provider and models.
- The selected provider receives text for embeddings, chat, and evaluations. Chat requests can include retrieved passages and recent conversation history.
- Website ingestion uses public server-rendered pages and respects `robots.txt`. Scanned pages or sites that require client-side JavaScript may yield little searchable text.

## Contributor development

For hot reload, use Python 3.12 and Node.js 24 with npm on the host. Start Docker, stop
the installed stack and use a local checkout without a public URL.

```bash
python3.12 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements.txt
npm --prefix frontend ci
./run.sh
```

Vite serves [the app](http://127.0.0.1:5173). FastAPI serves [API docs](http://127.0.0.1:8000/docs).
Ctrl+C stops local processes and leaves Redis and Qdrant running.

## Run the checks

Use disposable test services. Override `TEST_QDRANT_URL` and `TEST_REDIS_URL` to isolate
tests from an existing installation. The defaults use local port 6333 and Redis database 15
on port 6380. Install pytest in the development environment first.

```bash
backend/.venv/bin/python -m pytest backend/tests
npm --prefix frontend run typecheck
npm --prefix frontend run lint
npm --prefix frontend test
npm --prefix frontend run build
```

See [SPEC.md](SPEC.md) for the product design and [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) for details on persistence and migrations.
