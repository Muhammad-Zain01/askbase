# AskBase

<img src="frontend/public/logo.svg" alt="AskBase logo" width="64" height="64">

AskBase is a self-hosted web app for asking questions about your documents and websites. It shows the passages behind each cited answer and gives you tools to measure how well the system finds and uses evidence.

**Retrieval-augmented generation (RAG)** means the app searches your indexed sources for relevant passages, then gives those passages to a language model to answer your question. When the available evidence is insufficient, AskBase can say so.

## Features

- **Import documents and websites.** Upload text-based PDF, Markdown, or plain text files. For websites, import one URL or discover pages and choose which ones to scrape. Review the sources before sending them for indexing.
- **Manage your sources.** View indexed pages, read the extracted Markdown, inspect file ingestion attempts, and delete sources or individual website pages. Reuploading the same file reuses its document record.
- **Chat with citations.** Save conversations and open cited passages with their source URL or PDF page number when available.
- **Inspect retrieval.** See which passages were retrieved, their ranks and similarity scores, what reached the model, and how long retrieval took.
- **Track background work.** The Jobs page shows progress, errors, and retry options for file ingestion, website discovery and indexing, question generation, and evaluation runs.
- **Evaluate the pipeline.** Write or generate test questions with reference answers and evidence. Review them, run Ragas evaluations, and compare saved reports when the runs used the same questions.
- **Adjust the defaults.** Choose a chat model or change chunk size and overlap. Chunk settings apply the next time a source is indexed.

## Quickstart

You’ll need **Python 3.12**, **Node.js 24** with npm, **Docker Compose**, and an **OpenRouter API key**. The commands below use a macOS or Linux shell.

```bash
git clone https://github.com/Muhammad-Zain01/askbase.git
cd askbase
test -f .env || cp .env.example .env
python3.12 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements.txt
npm --prefix frontend ci
```

Set `OPENROUTER_API_KEY` in the root `.env` and start Docker before running the app.

```bash
./run.sh
```

`run.sh` starts Redis and Qdrant in Docker and runs FastAPI, the Celery worker, and the Vite frontend locally. Press `Ctrl+C` to stop the local processes.

| Open | URL |
| --- | --- |
| AskBase | [127.0.0.1:5173](http://127.0.0.1:5173) |
| FastAPI docs | [127.0.0.1:8000/docs](http://127.0.0.1:8000/docs) |
| Qdrant dashboard | [127.0.0.1:6333/dashboard](http://127.0.0.1:6333/dashboard) |

### Try the sample

1. Open **Ingestion → Add source** and upload [sample-support-handbook.md](sample-support-handbook.md). Review and submit the upload.
2. When indexing completes in **Jobs**, open **Chat** and ask “How long is the Larkwell trial?” The handbook says **21 days**.
3. Open the citation to read the supporting passage, or select **Inspect retrieval** to see the other passages retrieved for that answer.
4. In **Evaluations → Questions**, add or generate questions, approve them, and run an evaluation. Open **Reports** to inspect the results.

### Run the API and worker in Docker

After configuring `.env`, stop the local `run.sh` session before starting the containerized API. The frontend still runs through Vite.

```bash
docker compose up -d --build --wait
npm --prefix frontend run dev
```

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

- `.env.example` lists the environment settings. `OPENROUTER_CHAT_MODEL` sets the default chat model. The default embedding model is `openai/text-embedding-3-small`.
- SQLite and the saved source files are stored under `data/`. Docker volumes persist the Qdrant index and Redis queue.
- The default OpenRouter integration sends text to the provider for embeddings, chat, and evaluations. Chat requests can include retrieved passages and recent conversation history.
- Website ingestion uses public server-rendered pages and respects `robots.txt`. Scanned pages or sites that require client-side JavaScript may yield little searchable text.

## Run the checks

```bash
(cd backend && .venv/bin/python -m unittest discover -s tests)
npm --prefix frontend run lint
npm --prefix frontend test
npm --prefix frontend run build
```

See [PLAN.md](PLAN.md) for the project roadmap and [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) for details on persistence and migrations.
