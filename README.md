# AskBase

<img src="frontend/public/logo.svg" alt="AskBase logo" width="64" height="64">

AskBase is a self-hosted web app for asking questions about your documents and websites. It shows the passages behind each cited answer and gives you tools to measure how well the system finds and uses evidence.

**Retrieval-augmented generation (RAG)** means the app searches your indexed sources for relevant passages, then gives those passages to a language model to answer your question. When the available evidence is insufficient, AskBase can say so.

## Features

- **Import documents and websites.** Upload text-based PDF, Markdown, or plain text files. For websites, enter a full HTTP or HTTPS URL to import one page or discover pages to scrape. The drawer flags invalid addresses next to the URL field. Review the sources before sending them for indexing.
- **Manage your sources.** Search filenames and URLs on Ingestion, or filter the list to documents or websites. View indexed pages, read the extracted Markdown, inspect file ingestion attempts, and delete sources or individual website pages. Reuploading the same file reuses its document record.
- **Chat with citations.** Save conversations and open cited passages with their source URL or PDF page number when available.
- **Inspect retrieval.** See which passages were retrieved, their ranks and similarity scores, what reached the model, and how long retrieval took.
- **Track background work.** The Jobs page shows progress, errors, and retry options for file ingestion, website discovery and indexing, question generation, and evaluation runs.
- **Evaluate the pipeline.** Generate questions from the indexed text with an evidence review, or write your own. Rate supporting passages and approve questions before running an evaluation. Reports show Ragas judge verdicts and Recall@k, MRR@k, and nDCG@k for reviewed passage labels. Compare runs that tested the same questions, including draft against a release.
- **Work in organizations.** Each organization has its own sources, documents, conversations, evaluations and settings, and cannot see another organization's data. Switch or create organizations from the sidebar and rename them in Settings.
- **Publish releases.** Ingestion works on a draft. Publishing copies the draft into an immutable release and makes it live, and you can switch back to an earlier release. Chat and evaluations can target the draft or any release.
- **Publish an assistant.** Each organization has one assistant: instructions, model and passages per answer. Turn it on for a hosted chat link, a website widget (for the websites you allow) and an API-key protected response endpoint. All of them answer from the live release. You can hide citations and the Sources list from visitors in Assistant. See the public [widget guide](http://127.0.0.1:5173/documentation/widget) and [Developer API](http://127.0.0.1:5173/documentation/api) for examples.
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
sidebar or mobile menu to find [setup instructions](http://127.0.0.1:5173/documentation/setup),
guides and the Developer API reference. Examples use placeholders. Copy your own widget
snippet and create server keys under **Assistant** as an owner or administrator.

## Quickstart

You’ll need **Python 3.12**, **Node.js 24** with npm, **Docker Compose**, and a key from **OpenRouter** or **OpenAI**. The commands below use a macOS or Linux shell.

```bash
git clone https://github.com/Muhammad-Zain01/askbase.git
cd askbase
test -f .env || cp .env.example .env
python3.12 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements.txt
npm --prefix frontend ci
```

Start Docker before running the app. Enter your model provider key in the setup wizard or organization Settings.

```bash
./run.sh
```

`run.sh` starts Redis and Qdrant in Docker and runs FastAPI, the Celery worker, and the Vite frontend locally. Press `Ctrl+C` to stop the local processes.

| Open | URL |
| --- | --- |
| AskBase | [127.0.0.1:5173](http://127.0.0.1:5173) |
| AskBase documentation | [127.0.0.1:5173/documentation](http://127.0.0.1:5173/documentation) |
| FastAPI docs | [127.0.0.1:8000/docs](http://127.0.0.1:8000/docs) |
| Qdrant dashboard | [127.0.0.1:6333/dashboard](http://127.0.0.1:6333/dashboard) |

### Try the sample

1. Open **Ingestion → Add source** and upload [sample-support-handbook.md](sample-support-handbook.md). Review and submit the upload.
2. When indexing completes in **Jobs**, open **Chat** and ask “How long is the Larkwell trial?” The handbook says **21 days**.
3. Open the citation to read the supporting passage, or select **Inspect retrieval** to see the other passages retrieved for that answer.
4. In **Evaluations → Questions**, add or generate questions, approve them, and run an evaluation. Open **Reports** to inspect the results.

### Run the API and worker in Docker

After configuring `.env`, stop the local `run.sh` session before starting the containerized stack.

```bash
docker compose up -d --build --wait
```

The container serves the built frontend and API at [127.0.0.1:8000](http://127.0.0.1:8000).
On a fresh installation, the setup wizard creates the owner and first organization together.
It collects your name, email, password, organization name, provider API key, models, and indexing settings.
Complete setup before allowing others to reach the instance. After setup, sign in or ask an owner or admin to add you from **Team**.
Use **Add team member** to set the password for a new account. An existing AskBase account joins with its current password when you add it by email.

Choose **Create organization** from the organization selector to use the same workspace setup again.
You can rename the organization and switch providers in **Settings**. Open **My account** to view your account,
change your password, and review recent sign-ins.

For a hosted instance, set `ASKBASE_PUBLIC_URL` to the HTTPS origin (this makes the session
cookie `Secure` and refuses writes from other websites). Put an HTTPS reverse proxy in front of
port 8000 and leave the Compose service bindings on loopback. Sign-in attempts are rate limited
and logged; see `LOGIN_RATE_LIMIT` and `SIGN_IN_AUDIT_DAYS` in `.env.example`. Back up `data/` and the Qdrant volume together. Keep `data/provider-encryption.key` with the backup so you can restore the encrypted model credentials.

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
- For an existing installation, save its model provider key in each organization's Settings. Credentials previously configured only in `.env` are no longer read by the app.
- The selected provider receives text for embeddings, chat, and evaluations. Chat requests can include retrieved passages and recent conversation history.
- Website ingestion uses public server-rendered pages and respects `robots.txt`. Scanned pages or sites that require client-side JavaScript may yield little searchable text.

## Run the checks

```bash
backend/.venv/bin/python -m pytest backend/tests
npm --prefix frontend run typecheck
npm --prefix frontend run lint
npm --prefix frontend test
npm --prefix frontend run build
```

See [PLAN.md](PLAN.md) for the project roadmap and [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) for details on persistence and migrations.
