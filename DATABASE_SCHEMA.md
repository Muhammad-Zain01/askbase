# Database schema

SQLite lives at `data/rag.sqlite3`. Original uploads live in `data/uploads/`.
Docker Compose mounts this directory into the backend at `/app/data`.
The same paths are used by the local Python backend.

## Documents

| Column | Type | Purpose |
|---|---|---|
| id | TEXT, primary key | Stable UUID derived from the filename and content hash |
| filename | TEXT | Original filename for display and citations |
| content_hash | TEXT | SHA-256 hash of original file bytes |
| storage_path | TEXT | Path relative to the data directory |
| size_bytes | INTEGER | Original upload size |
| status | TEXT | pending, processing, ready, or failed |
| chunk_count | INTEGER | Chunk count from the last successful ingestion |
| last_error | TEXT, nullable | Sanitized failure message |
| created_at | TEXT | UTC creation timestamp |
| updated_at | TEXT | UTC time of the latest status update |

The combination of filename and content hash is unique. An identical reupload
keeps its ID. Different content currently receives a new ID, even when the
filename is the same.

## Ingestion attempts

| Column | Type | Purpose |
|---|---|---|
| id | TEXT, primary key | UUID for this run |
| document_id | TEXT, foreign key | References documents.id |
| attempt_number | INTEGER | Sequential run number within the document |
| status | TEXT | processing, succeeded, or failed |
| started_at | TEXT | UTC start time |
| finished_at | TEXT, nullable | UTC completion time |
| error | TEXT, nullable | Sanitized error for this attempt |

One document can have many attempts. The pair of document ID and attempt number
is unique. Attempt count is derived from these rows.

## Upload flow

1. Validate file extension and size.
2. Create or reuse the document record and start an attempt in one SQLite transaction.
3. Write the original file through a temporary path and atomically rename it.
4. Extract text, split it into chunks, generate embeddings, and upsert Qdrant points.
5. Mark the document ready and the attempt succeeded.

On failure, record the error and keep any saved original file. A concurrent
upload of the same document receives HTTP 409 while processing is active.
At startup, the single backend process marks interrupted attempts failed.

## Qdrant connection

Newly indexed chunks include `document_id`, `filename`, `page`, `chunk`, and
`text` in their payload. The document ID links each chunk to SQLite and the
saved original file. Existing vector-only documents gain this metadata when
their originals are reuploaded.

SQLite transactions cover the document and attempt records. File writes and
Qdrant writes are separate operations. A failed indexing request can have
written points before failing. Reupload retries use deterministic point IDs
to converge on the intended contents.

Indexing jobs can be retried with the saved original. Deletion removes the
document's chunks, its original, and the SQLite document and attempt rows.

## ORM and migrations

Typed SQLAlchemy models live in
[document.py](backend/app/models/document.py). The repository uses sessions for
queries and transactions. Document IDs, paths, and timestamp strings keep their
existing format. SQLAlchemy type annotations support static checking, while
Pydantic validates API input and SQLite enforces the database constraints.

Alembic owns schema changes in [migrations/versions](backend/migrations/versions).
Revision `0001` creates a fresh database or validates and adopts the original
prototype tables. Revision `0002` normalizes the attempts foreign key while
preserving rows and cascade behavior. Alembic tracks the applied revision in
`alembic_version`.

Backend startup applies pending migrations before serving requests, both in
local development and Docker. The application uses one backend process.

From `backend/`:

```bash
.venv/bin/python -m alembic current
.venv/bin/python -m alembic upgrade head
.venv/bin/python -m alembic check
```

After editing ORM models, generate and review a migration:

```bash
.venv/bin/python -m alembic revision --autogenerate -m "describe the schema change"
.venv/bin/python -m alembic upgrade head
```

SQLite batch migrations are enabled for table alterations. Review generated
migrations before applying them and back up persisted data before destructive
changes. Migration commands use `DATA_DIR` from the environment or root `.env`,
defaulting to the project's `data/` directory.


## Chat sessions (`chat_sessions`)

| Column | Type | Purpose |
|---|---|---|
| id | TEXT primary key | Session UUID; one session is one conversation |
| title | TEXT | Display name |
| created_at | TEXT | UTC creation timestamp |
| updated_at | TEXT | Latest successful turn or rename timestamp |

## Messages (`messages`)

| Column | Type | Purpose |
|---|---|---|
| id | TEXT primary key | Message UUID |
| session_id | TEXT foreign key | References chat_sessions.id, ON DELETE CASCADE |
| position | INTEGER | Positive, ordered message number within the session |
| role | TEXT | user or assistant |
| content | TEXT | Question or generated answer |
| citations | JSON | Citation snapshots; empty list for user messages |
| created_at | TEXT | UTC creation timestamp |

The pair `(session_id, position)` is unique and indexed. Completed turns append
one user message and one assistant message in a single transaction. Citation
snapshots retain source text, document ID, filename, page, chunk, citation ID,
and retrieval score even if the source is subsequently reingested.

## Runtime settings (`app_settings`)

| Column | Type | Purpose |
|---|---|---|
| id | INTEGER primary key | Singleton row; constrained to 1 |
| chat_model | TEXT nullable | Custom OpenRouter chat model; NULL uses configured default |
| chunk_size | INTEGER | 200–8000 characters, initially 1000 |
| chunk_overlap | INTEGER | Nonnegative and less than chunk size, initially 150 |
| updated_at | TEXT | UTC time of last settings update |

Startup initializes the singleton if absent without replacing saved settings.
Model defaults remain in configuration/code, and credentials are never persisted
here. Revision `0003` adds these three tables without changing document records.
The SQLAlchemy models share `app/db/base.py`; importing `app.models` registers
all models for Alembic schema comparisons. `alembic_version` remains Alembic's
internal migration-tracking table.

## Evaluations — migration 0004

- `evaluation_datasets`: UUID `id`, indexed `document_id`, `name`, `revision`,
  `status`, JSON `source` snapshot (file hash, passages and generation usage), JSON
  `config`, `created_at`.
- `evaluation_cases`: UUID `id`, indexed `dataset_id` FK (cascade on dataset deletion),
  `question`, `reference_answer`, JSON `evidence`, `kind`, `review_status`.
- `evaluation_jobs`: UUID `id`, `kind`, `target_id`, indexed `status`, `completed`,
  `total`, `attempts`, `error`, `created_at`, `finished_at`.
- `evaluation_runs`: UUID `id`, `dataset_id` FK, indexed `document_id`, `revision`,
  `scope`, `status`, JSON `config`, approved `cases` snapshot, `corpus` manifest,
  `summary`, `created_at`.
- `evaluation_results`: UUID `id`, indexed `run_id` FK (cascade), `case_id`, `status`,
  JSON `data` (case snapshot, execution trace, metrics, judge usage/errors).
  Unique `(run_id, case_id)` prevents duplicate results when resuming jobs.
- `evaluation_settings`: singleton `id=1` managed by the repository, JSON `values`
  validated through Pydantic before persistence. No API keys.

Document references deliberately preserve historical reports independently of
source-file lifecycle. Run case snapshots are immutable; editing a dataset bumps
its revision rather than altering existing reports. Qdrant payloads now include
`index_version` (ingestion attempt ID), `chunk_size`, and `chunk_overlap`; historical
payloads retain null/unknown provenance until re-ingestion.

### Migration 0005: question order

`evaluation_cases.position` (INTEGER, default 0) gives every question a stable place in
its dataset. Case ids are random UUIDs, so they cannot order anything; the API lists
cases by `position`, then `id`, and a run's results come back in the order of its saved
question snapshot. Existing cases are numbered in insertion order (SQLite `rowid`) by the
migration. `position` is an internal ordering column: it is left out of API responses and
of the saved run snapshots, so clients that send a case back for editing and reports
saved before the column existed keep exactly the same shape.

New runs also store `config.dataset_fingerprint`, a short hash of the approved questions,
expected answers and evidence they asked. Two runs with the same fingerprint asked the
same thing even if the dataset's revision number moved in between. Older runs lack it and
are compared by revision instead. Saving a question without changing it no longer
increments the dataset revision.


## Background ingestion and retrieval inspection

- `ingestion_jobs` stores file and website jobs. Each row has a target ID, title,
  status, current stage, completed and total units, attempt count, error, and
  timestamps. A partial unique index prevents two active jobs for the same
  target. File progress counts pipeline stages. Website progress counts
  discovered pages. Job history can outlive its source.
- `messages.retrieval` stores the assistant message's retrieval latency and
  ranked passage snapshots, including similarity and whether each passage was
  sent to the model. This field is nullable for older messages and user turns.

## Website page discovery

Migration `0008` adds a JSON `details` field to `ingestion_jobs`. Discovery jobs
store the requested URL limit and the discovered URLs. Selected-page ingestion
jobs store the approved URLs so worker restarts and job retries preserve scope.
