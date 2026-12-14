# Database schema

SQLite lives at `data/rag.sqlite3` and is created by Alembic (`backend/migrations`). Original uploads live in
`data/uploads/`. Vectors are not in SQLite: Qdrant holds one draft collection and one collection per release for
each organization (see `SPEC.md`). Docker Compose mounts `data/` into the backend at `/app/data`.

All timestamps are UTC ISO-8601 text. Primary keys are text identifiers.

## Tenancy rule

`organizations` is the tenant. **Every table below that has an `org_id` column belongs to one organization, and every
repository query on it filters by `org_id`** (`OrgRepository` in `backend/app/repositories/base.py`). The tables
without one are the people tables (`users`, `auth_sessions`, `sign_in_events`) and `organizations` itself. A person
reaches an organization only through `memberships`.

## Organizations and people

| Table | Purpose |
|---|---|
| `organizations` | The tenant: `id`, `name`, timestamps and `last_release_number` to prevent number reuse. |
| `users` | A person who can sign in: unique lower-case `email`, `name`, `password_hash` (scrypt with a random salt, never the password). Belongs to no organization. |
| `memberships` | A user's `role` (`owner`, `admin` or `member`) in an organization. Primary key `(org_id, user_id)`. `is_founder` marks the original owner, whose membership and role are protected. |
| `auth_sessions` | A signed-in browser. The primary key is the SHA-256 digest of the session cookie's token; the token is never stored. Rows expire at `expires_at` and are deleted when found expired. |
| `sign_in_events` | Audit trail of sign-in attempts: `email`, `user_id` (null for an unknown email), `outcome` (`signed_in`, `bad_password`, `unknown_email`, `too_many_attempts`), `address` and time. Never holds a password or token. Pruned after `SIGN_IN_AUDIT_DAYS`. |

## Configuration of an organization

| Table | Purpose |
|---|---|
| `organization_settings` | One row per organization: `provider`, `chat_model`, `embedding_model`, `chunk_size` (200-8000), `chunk_overlap` (less than the chunk size). Changing the provider, chunking or embedding model queues a `reindex_draft` job. |
| `provider_credentials` | Encrypted model provider key per `(org_id, provider)`. The encryption key resides in the installation data directory. |
| `assistants` | One row per organization, created with it: `instructions`, `chat_model` override, `top_k` (1-20), `published`, `show_sources`, `allowed_origins` (JSON list of websites that may frame the hosted page), `history_retention_days` (1-3650). |
| `api_keys` | Keys for the public response endpoint. Stores `name`, the first characters as `prefix`, and the SHA-256 `digest` (unique). The key itself is shown once. |
| `evaluation_settings` | One row per organization: the evaluation defaults as JSON. |
| `releases` | One row per published release: optional `name`, `number` (unique within the organization), the `settings` snapshot the release was built with, and `point_count`. The live release is whichever one the Qdrant alias points at; SQLite does not record it. |

## Knowledge (the draft)

| Table | Purpose |
|---|---|
| `documents` | Uploaded files: `filename`, `content_hash`, `storage_path`, `size_bytes`, `status` (`pending`, `processing`, `ready`, `failed`), `chunk_count`, `last_error`. Unique on `(org_id, filename, content_hash)`. |
| `ingestion_attempts` | One run of indexing a document, numbered per document, with status, times and a sanitized error. |
| `website_sources` | A website added as a source: `url`, `mode`, `page_limit`, `status`, `truncated`, `error`. |
| `website_pages` | The pages of a source, unique on `(source_id, url)`, with the resolved URL, title, status and chunk count. |
| `ingestion_jobs` | Queued background work (`ingest_file`, `ingest_website`, `discover_website`, `reindex_draft`) with status, stage, progress and attempts. A unique index allows one active job per kind and target. |

## Conversations and visitors

| Table | Purpose |
|---|---|
| `chat_sessions` | A conversation the team has with the draft or a release, titled and timestamped. |
| `messages` | The turns of a session, numbered per session, with `citations` and the `retrieval` details. |
| `visitor_exchanges` | Every visitor answer: `conversation_id` (scoped to the organization), optional `previous_exchange_id` (the exact parent on this branch), `release` that answered, `question`, `answer`, `status` (`answered`, `conversation`, `no_answer`), `sources` (document, file, page and passage number, never passage text), `feedback` (`up`, `down` or null) and `promoted_case_id`, which points at the evaluation question made from it (cleared if that question is deleted). Nothing identifies the visitor. Deleted after the assistant's `history_retention_days`. |

## Evaluation

| Table | Purpose |
|---|---|
| `evaluation_datasets` | A revision of the question set for a document: `revision`, `status`, `source` and `config` as JSON. |
| `evaluation_cases` | A question with its `reference_answer`, `evidence`, `kind`, `review_status` (pending questions wait for a person) and `position`. |
| `evaluation_runs` | A run of a dataset against the draft or a release. `config` records the target, the pipeline settings and the grading used, so runs can be compared fairly; `cases`, `corpus` and `summary` hold the inputs and scores. |
| `evaluation_results` | The result for each case of a run, unique on `(run_id, case_id)`. |
| `evaluation_jobs` | Queued evaluation work with status and progress. |

## Tool connections

Migration 0005 adds organization-scoped `tool_settings` (workspace and visitor activity visibility and the selected scraper) and `tool_connections` (one encrypted credential, allowed origins and verification state per organization and provider). Migration 0007 stores each list as a single comma-separated `origins` text value, with a separate `restrict_websites` flag. Existing lists remain enabled. New connections default to unrestricted, and switching the list off preserves its entries. Missing settings default to internal activity on, visitor activity off and no active scraper. Migration 0009 keeps `scraper` as the page reader and adds nullable provider names for `search_web`, `search_news`, `map_site`, `crawl_site` and `research_web`. These start off. The organization’s `web_call_limit` defaults to 3 (range 1–4). Migration 0010 adds a JSON `preferences` column to `tool_connections` for the last selected capabilities and request limits. Existing rows use the original limits until edited. The assignments in `tool_settings` determine which actions are active. Changing a connection clears its test and only the assignments using that provider. Workspace message retrieval JSON contains target, status and safe activity summaries.

Migration 0006 records the selected single-page extractor in `website_sources.extractor`. Jobs recheck the organization's selected provider and current credential before fetching. Saved Markdown is reused when retrying indexing.

Migration 0011 records the previous exchange on new visitor turns. Existing exchanges keep their conversation grouping. Their parent remains null because timestamps alone cannot establish a branch. Document and ingestion attempt IDs are required on new installations. On older SQLite tables with nullable primary keys, triggers reject new null IDs without rebuilding tables referenced by cascading foreign keys.
