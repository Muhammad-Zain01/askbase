# AskBase guide

[Installation](#install-on-a-laptop-or-vps) · [Try a website](#try-a-website) · [Chat and tools](#agentic-chat-and-tools) · [Development](#contributor-development) · [Testing](#run-the-checks)

## Install on a laptop or VPS

Use the same installer on macOS or Linux. You need Git, Bash, Docker with modern Compose
and an OpenRouter or OpenAI key for embeddings and evaluations. Direct Anthropic or Gemini chat requires its own key. Node and Python run inside Docker.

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
builds React and FastAPI into one image, and runs the API, worker, PostgreSQL, Redis and Qdrant.
It checks readiness and keeps existing data and configuration on subsequent runs.
Stop any active `./run.sh` session before using the installer.

Open [AskBase](http://127.0.0.1:8000) and create the first owner and organization.
Choose a model provider, enter its key and review indexing settings. Keep the installation
private until the wizard finishes.

### VPS access

The default installation only listens on the server's loopback interface. From your computer,
open a tunnel and keep it running while you complete setup at the local address above.

```bash
ssh -N -L 8000:127.0.0.1:8000 USER@SERVER
```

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
`ASKBASE_PORT`, `ASKBASE_POSTGRES_PORT`, `ASKBASE_REDIS_PORT` or `ASKBASE_QDRANT_PORT` in `.env` and rerun
`./setup.sh`. Never run two installations against the same data directory.

**Backups contain secrets.** The private archive under `backups/` includes `.env`,
uploads, the provider encryption key when present, and the PostgreSQL, Redis and Qdrant volumes.
Keep an encrypted copy off the server. Do not commit or share the archive.
Before restoring, stop all services. Restore the matching
`.env` and `data/` together with the archived `postgres/`, `redis/` and `qdrant/` contents in their respective
empty Compose volumes using the same PostgreSQL major version. Do not mix versions of the database, encryption key or vector index.

## Features

- **Import documents and websites.** Upload text-based PDF (up to 100 pages), Word (`.docx`), Markdown or plain text files up to 2 MiB each. Save older `.doc` files as `.docx` first. Word imports use paragraphs and table text from the main document. Images, headers and attachments are excluded. Split large files if the main Word XML exceeds 8 MiB. For websites, enter a full HTTP or HTTPS URL to import one page or discover pages to scrape. The drawer flags invalid addresses next to the URL field. Review the sources before sending them for indexing.
- **Check activity.** Dashboard opens after setup or sign-in. Choose 7 or 30 days.
  Open **Daily values** to read each UTC date by keyboard. Shaded days are outside
  available history. A longer retention setting cannot bring back deleted history.
  A conversation that spans two days counts once. Votes belong to the date of the
  exchange. Sharing and the current release are shown separately.
- **Review usage.** Owners and admins can expand **Usage and spend** on Dashboard
  to see UTC dates, operations, channels, providers and models. Totals cover recorded
  attempts in the selected period. A dash means no amount is available. Some cancelled
  requests can still cost money. Check the provider's records before retrying.
- **Manage your sources.** Hover over, focus or tap the information icon next to **Knowledge** for indexing help and file limits. Search filenames and URLs on **Knowledge**, or filter the list to documents or websites. Select a website page to read its saved Markdown in a drawer. Choose **Full page** to expand it. You can also inspect file ingestion attempts and delete sources or individual website pages. Reuploading the same file reuses its document record.
- **Control retrieval.** Owners and admins can follow **Draft retrieval in Tools** from Knowledge to change what Draft chat can search. Turning it off keeps the index intact. You can still add sources. Use **Indexing settings** to change how documents are processed.
- **Chat with citations.** Try a greeting or ask what the assistant can do. An admin can enable Date difference in Tools to try a task without files. Ask how many days fall between two dates. Open a citation for its evidence or use **Inspect retrieval** on an indexed answer to review ranked passages.
- **Choose a target.** Draft uses current settings. Latest follows the newest release. A numbered release keeps the same snapshot. Reopen a conversation to continue from its last saved choice. If a release is unavailable, select another target. Stop cancels a pending turn. If a connection drops, reopen the conversation before retrying.
- **Inspect retrieval.** See which passages were retrieved, their ranks and similarity scores, what reached the model, and how long retrieval took.
- **Track background work.** The Jobs page shows progress, errors, and retry options for file ingestion, website discovery and indexing, question generation, and evaluation runs.
- **Evaluate the pipeline.** Generate questions from the indexed text with an evidence review, or write your own. The suggested count starts at one question per passage up to the workspace default. Adjust the count and review provider pricing before generating. Rate supporting passages and approve questions before running an evaluation. Reports show Ragas judge verdicts and Recall@k, MRR@k, and nDCG@k for reviewed passage labels. Compare runs that tested the same questions, including draft against a release.
- **Work in organizations.** Each organization has its own sources, documents, conversations, evaluations and settings, and cannot see another organization's data. Switch or create organizations from the sidebar and rename them in Settings.
- **Publish releases.** Ingestion works on a draft. Choose **Publish release**, enter an optional name and confirm to make a fixed copy of the draft. Channels that follow the latest release serve it at once. Owners and admins can use a release’s menu to permanently delete it unless a channel serves it or an evaluation is using it; to roll back, change a channel's release on the Channels page. Chat and evaluations can target the draft or any release.
- **Offer the assistant in channels.** Each organization has one assistant: instructions, model and passages per search, set under **Channels → Answer settings**. Turn on **Web chat** (a hosted chat link and a website widget for the websites you allow) and **API** (an API-key protected response endpoint) separately. Each answers from the release it serves (the latest unless you pin it). Choose whether to show citations in **Answer settings**.
- **Review visitor conversations.** Use Conversations to see each session and its activity, or Messages to filter individual questions and feedback. Both views open a transcript with visitor bubbles on the right and assistant bubbles on the left. In a completed exchange, choose **Use as a test** from the three-dot menu to open the evaluation question drawer.
- **Inspect a visitor reply’s sources.** Click a source below the answer to open the cited passage from the release that answered. The drawer keeps the source location visible if the release has been removed.
- **Learn from visitors.** Every visitor question is kept for a period you set, with the answer, the release that gave it, and any thumbs up or down. The Visitors page lists them, flags unanswered questions, and turns a question into a draft evaluation question once you write its reference answer.
- **Adjust the settings.** Each organization chooses its chat model, embedding model, chunk size and overlap. Indexing settings apply the next time a source is indexed.

## Navigation

Use the header to hide or show the sidebar, or open the navigation drawer on a phone.
The sidebar groups pages under Workspace, Evaluations and Organization. Open your account at the bottom of the sidebar or navigation drawer to visit **My account**
or sign out. New installations open guided setup at `/setup`. After setup, private links
take you to `/login` and return you to the requested page once you sign in. Choose **Create
organization** in the sidebar to open the full-page wizard at `/organizations/new`.

Owners and admins can copy the widget snippet and create server keys under **Assistant**.

### Try a website

1. Open **Knowledge → Add source → Web pages** and paste a public URL. Select **Single page** or **Choose pages from website**, review the pages and start indexing.
2. When indexing finishes in **Jobs**, open **Chat** and ask a question the page answers. For example, if you added a pricing page, ask “What does the free plan include?”
3. Open the citation to read the supporting passage, or select **Inspect retrieval** to see the other passages retrieved for that answer.
4. In **Evaluations → Questions**, add or generate questions, approve them, and run an evaluation. Open **Reports** to inspect the results.

Roles per organization: **members** use the workspace, **admins** also publish, change the
assistant and settings and manage keys and people, **owners** also manage owners. Everything is
described in [SPEC.md](SPEC.md#accounts-and-access).

## Agentic chat and tools

Chat shows search progress while the agent works. Choose Stop to cancel a pending turn. Inspect retrieval shows passage ranks within each search.

Visitor follow-ups use the last answer’s ID as `previous_exchange_id`. Do not send a `history` array to the public chat or Responses API. Keep this ID private. The server loads the last four retained exchanges on the same branch.

### Channels

Each row has a switch and a **Configure** button. A channel can be turned on only once a release exists. The **Release** column shows what each channel serves: **Follows latest** moves to each new release as it is published, and **Pinned** stays on one release. Use the row's menu and **Change release** to pin a channel to an earlier release (a rollback) or to follow the latest again.

- **Web chat** provides the hosted link and the embed code. Enter one address per field under **Allowed websites**. Use **+ Add website** for another address or **×** to remove one, then save.
- **API** shows the endpoint and creates and revokes keys for server applications. Copy a new key when it appears.
- **Slack** answers direct messages and mentions from the people you allow. See **Connect Slack** below.
- **Answer settings** sets the instructions, answer model, number of passages per search, citations and how long to keep visitor history. **Next Draft turn** shows the saved values. Save your edits and try them in Draft chat. **Publish saved draft** makes a release from the saved settings and indexed content; channels that follow the latest release serve it at once. It leaves unsaved edits in the form and keeps every channel switch unchanged. Saving a shorter history period deletes older exchanges immediately.

### Connect Slack

1. In Slack, create an app (api.slack.com/apps) and add the bot token scopes `app_mentions:read`, `im:history` and `chat:write`. Under App Home, allow people to send direct messages to the app. Install the app to your workspace.
2. Set `ASKBASE_PUBLIC_URL` in `.env` to the HTTPS address of your installation and restart AskBase, so Slack can reach it. Without it the drawer shows no event URL.
3. Open **Channels → Slack → Configure**. Paste the **Bot User OAuth Token** (starts with `xoxb-`) and the **Signing secret** (Basic Information), and list the Slack member ids the assistant may answer, separated by commas. A member id is under the person's profile, **More → Copy member ID**. Choose **Connect Slack**. The token and secret are stored encrypted and cannot be shown again; to change them, disconnect and connect again.
4. Copy the **Event URL**. In your Slack app, open **Event Subscriptions**, turn them on, paste it as the Request URL (it shows Verified) and subscribe to the bot events `app_mention` and `message.im`. Save.
5. Choose **Test connection** to see the bot's name and workspace. Then turn Slack on from the Channels list. It needs a release and at least one allowed person.

People not on the list are ignored without a reply. A mention is answered in its thread; a direct message continues one conversation. Slack uses the release it serves, like the other channels. **Needs attention** means the last test or reply failed (for example a revoked token); connect Slack again or fix the token and test. **Disconnect** removes the connection and its credentials but keeps the answers already shown in Visitors.

### Settings tabs

**Organization** changes the workspace name. **Model provider** manages the provider, API key and chat model. **Indexing** controls the embedding provider, credential, model, chunk size and overlap. **Integrations** connects external tools. Switching tabs keeps unfinished edits while Settings is open. Each form saves only its own changes.

### Tools and integrations

Owners and admins manage **Draft chat** switches on **Tools**. Each switch applies to the current
organization and takes effect on the next message. Pausing Web search keeps the configured single-page
import reader. Switching off knowledge affects Draft chat only. Visitors, releases and evaluations still
use indexed knowledge. Try the local Python tool **Date difference** by switching it on and asking
“How many days are there from 2024-02-28 to 2024-03-01?” New Python operations start off.

#### MCP servers and custom APIs

Choose **Tools → Add tool** or **Settings → Integrations**. Use only trusted services that grant the
same read-only access to everyone in this organization. If the service requires a token, issue a dedicated
read-only bearer token. Personal credentials and services with per-user permissions are unsupported.
The service receives the lookup arguments. The model provider may receive the resulting evidence.

- For **MCP server**, enter a unique name and a public Streamable HTTP endpoint such as
  `https://tools.example.org/mcp`. Choose **Discover and save**. Review each description and input schema
  and enable the operations you need in **Tools**. Only explicitly read-only tools with supported scalar
  inputs appear. **Manage → Refresh tools** updates the list. Changed tools switch off.
  In **Tools**, choose **Review**, inspect the new description and input schema and select
  **Approve and enable** only if you trust this revision.
- For **Custom API**, enter a fixed endpoint such as `https://orders.example.org/status`. Describe the
  lookup, add any required query parameters and sample values, then enter comma-separated response fields.
  For example, test the integer parameter `number` with `42` and select `status, expected_delivery`.
  Choose **Test and save**, inspect the filtered preview and enable the tool in **Tools**.
  The endpoint must return a JSON object. Only selected text, number and boolean fields are used.
- Use a public HTTPS address on the standard port without query strings, credentials, fragments or redirects.
  Put exact text lookup values in the current message. A turn can make two remote calls in total.
  Use **Manage → Disconnect** to remove a connection and its tools. Reconnect to change a token or endpoint.

#### Web tools

Owners and admins enter service keys in **Settings → Integrations**. Choose Firecrawl or Context.dev and enter the API key. **Allowed websites** is off for new connections, so the provider can read any public HTTPS site. To limit access, turn it on and use **+ Add website** for each additional site. Enter up to 20 exact origins such as `https://docs.example.org` without paths, queries or wildcards. Turning it off keeps your saved list.

Save the connection and test a public page that matches your settings. A successful **Page reading** test confirms the provider returned Markdown and verifies the connection for activation. Choose another **Test capability** to check a search query, map, crawl or research request with the saved limits. A failed check leaves working tools enabled. Tests and tool calls may use credits. Open **Tools → Add tool → Web search** or **Settings → Integrations → Capabilities**. The picker shows both providers and their connection status. Select an unconnected provider to enter a key, configure **Allowed websites**, save and test a page. After a successful test choose **Continue to capabilities**. For an existing connection, use **Edit** beside **Allowed websites** to change its list. Review the switches and limits before activating a provider. General search, news search and page reading start selected for a new tool. Choose **Add web search** to activate them. Existing configurations retain their saved capabilities.

- Choose **News search** for current events and **General search** for other public sources. In **Draft** chat try “Find today's AI news”. With **Page reading** enabled, follow up with “Read the second result”. The agent can also combine web evidence with your indexed documents.
- Use **Website mapping** to list up to ten links or **Website crawling** to read up to three pages. Include a direct public HTTPS URL without a query or fragment. **Web research** uses Context.dev Answers or Firecrawl Agent for an explicit research request.
- The selected provider receives search terms or URLs and handles its own network requests. AskBase checks public addresses and robots rules for direct page reads and starting URLs. Enabled website lists filter results. Context.dev news supports up to three allowed websites. For today’s news, AskBase requests matches from the last 24 hours ranked by relevance.

Each integration remembers its own switches and limits when you switch providers. Only the saved active selection can run. General search, news and research can each return 1–5 results. Mapping allows 1–10 links and crawling allows 1–3 pages at a link depth of 1 or 2. Firecrawl research also has a per-request credit cap of 1–50, initially 50. Reducing it may stop a job before completion.

Each turn allows four tool calls overall, including up to three web calls by default. Only web operations count toward the web limit. AskBase checks the entire group of parallel calls before starting any of them. Set **Web calls per turn** from one to four. A turn can include one crawl or research request, which can cost several credits. Web tools are available only in workspace Draft chat. **Activity settings** controls who sees tool activity.

Use **Configure** on the Web search row to change providers or capabilities. **Save changes** updates the agent’s instructions and available actions for the next Draft message, even in an existing conversation. **Remove** disables all web capabilities and keeps the connection. Changing a key or its website settings clears that provider’s assignments until you test it and select its tools again.

To keep a page, choose **Knowledge → Add source → Web pages** and opt into the provider for a single page. Publish the indexed draft when ready. The default website reader works without an integration.

## How it works

1. **Ingest.** FastAPI saves the input and queues a job in Redis. A Celery worker extracts text, splits it into chunks with LangChain, and stores embeddings and source metadata in Qdrant.
2. **Answer.** One LangChain agent runs on LangGraph. It can greet you directly, search for evidence, and refine the search before answering with citations. Choose a model that supports tools and JSON output.
3. **Evaluate.** Celery runs approved questions through the same retrieval and answer pipeline. Ragas scores retrieval and answer quality, and AskBase saves the report and its inputs.

| Component | Where to look |
| --- | --- |
| React, TypeScript, and Vite interface | [`frontend/src`](../frontend/src) |
| FastAPI routers, controllers, and services | [`backend/app`](../backend/app) |
| LangGraph retrieval and generation | [`RagService`](../backend/app/services/rag_service.py) |
| Per-turn authorization, prompts and limits | [Tool registry](../backend/app/tools/registry.py) |
| Tool definitions and shared evidence | [Tool runtime](../backend/app/tools/runtime.py) |
| MCP sessions and custom APIs | [Remote tools](../backend/app/tools/remote.py) and [HTTPS transport](../backend/app/tools/outbound.py) |
| AgentDock event contract | [Event mapper](../backend/app/agent_events/wire.py) |
| Celery job execution | [`backend/app/workers`](../backend/app/workers) |
| PostgreSQL schema and Alembic migrations | [SQLAlchemy models](../backend/app/models) and [Alembic migrations](../backend/migrations) |

## OpenAI-compatible conversations

Choose an OpenAI client base URL on your own AskBase server. Keep response keys server-side.
For example, with the default local port the key API base URL is `http://127.0.0.1:8000/v1`.

| Base path | Authorization | Model |
| --- | --- | --- |
| `/v1` | Bearer response key from Channels → API | `askbase`, the API channel's release only, while API is on |
| `/api/v1/public/assistants/{org_id}/openai/v1` | Same public access and caller limits as hosted chat | `askbase`, the Web chat channel's release only, while Web chat is on |
| `/api/v1/orgs/{org_id}/openai/v1` | Signed-in workspace session cookie with membership | `draft`, `latest` or a release such as `r1` |

Use `POST /chat/completions` with one user message or `POST /responses` with a string
or one user message. Send up to 1,000 characters of text. Chat accepts a string or one
`text` part, Responses a string or one `input_text` part. The key API also lists its alias
at `GET /v1/models`. Provider model names and keys belong in Settings.

For a follow-up, send the last result's `id` in `previous_response_id` for Responses or
`metadata.previous_response_id` for Chat Completions. AskBase resolves the history.
Public history expires with visitor retention. Use the latest answer for a workspace
session. Unknown, expired or foreign references fail. Avoid automatic retries on timeouts.
Use `stream: true` for SSE. The server sends the text after validating grounding.
For Chat Completions, set `stream_options.include_usage` to receive the final usage chunk.
Usage covers the answer model calls in the turn. Dashboard also accounts for search,
embedding and tool calls. The `citations` extension contains visible source references.

This text subset rejects client-defined tools, instructions, replayed history,
sampling controls and media. It does not offer standalone embeddings or general
OpenAI services. Existing browser chat and `/api/v1/responses` retain their own formats.

## Configuration and storage

- `CHAT_CONCURRENCY` defaults to 16 simultaneous browser turns. Excess turns receive a busy response. `WORKER_CONCURRENCY` defaults to 4 background threads. Jobs within an organization run one at a time. `WEB_RATE_LIMIT` defaults to 20 web attempts per organization per minute.
- `.env.example` lists the environment settings. `RELEASE_RETENTION` (default 5) is how many of the newest releases are kept; any release a channel serves or an evaluation is using is always kept. The default embedding model is `openai/text-embedding-3-small`; each organization can choose another supported one in Settings. Every organization's vectors live in Qdrant collections named `org_<id>_...`.
- The launchers generate `ASKBASE_DB_PASSWORD` once in the private root `.env`. Keep it with your volumes. PostgreSQL 17 stores the application data in `postgres_data`. The API and worker use the `askbase` role and database. Local development connects on `127.0.0.1:5433` by default. Containers use `postgres:5432`.
- Both launchers run `alembic upgrade head` before starting AskBase. The initial PostgreSQL schema starts empty. Any previous SQLite files stay untouched. Create a new owner and enter your provider key again.
- To override the database connection, set `DATABASE_URL` to a dedicated PostgreSQL database reachable from the runtime. The Compose stack still starts its own PostgreSQL service. The snapshot and automatic update commands require the bundled database.
- Uploaded files and the installation encryption key stay under `data/`. Docker volumes persist the Qdrant index and Redis queue.
- Each organization stores its model provider credentials encrypted in PostgreSQL. The API and worker share the installation encryption key. Changing the embedding profile or chunking rebuilds Draft from saved files and website text. Follow **Jobs** to retry a failed build or load the previous settings in **Indexing** and save. Publishing waits for a complete rebuild. Live keeps the published settings.
- A provider’s primary key can serve answers, question generation, grading and embeddings. Review its listed uses before replacing it, including releases. Select **Separate embedding key** to rotate that key independently. Test checks authentication only. A chat change does not reindex. Resolve any incompatible override under **Channels → Answer settings** first.
- Choose the question writer and judge in evaluation defaults. A judge change affects report comparability. Writer and judge use saved primary keys. The writer receives source material and the judge receives questions, evidence and answers.
- Before upgrading, stop writes, drain running jobs and back up the application, database, volumes and data directory together. Upgrade the API and worker together. To revert after splitting keys, restore the entire matching backup and previous application version. Never replace a missing encryption key.
- After upgrading to channel release pins, every channel follows the latest release. If you had rolled back, re-pin a channel to that release on the Channels page.
- The embedding provider receives document passages and search queries. Chat requests can include retrieved passages and recent conversation history.
- Website ingestion uses public server-rendered pages and respects `robots.txt`. Scanned pages or sites that require client-side JavaScript may yield little searchable text.

### Optional usage rates

The API and worker read `usage-rates.json` from the installation data directory at startup.
Omit it to keep operations without provider prices unpriced. OpenRouter charges are
reported in credits. Keep those separate from currency estimates. The following
synthetic example prices one million tokens in each category.

```json
{
  "rates": [{
    "provider": "openai", "operation": "answer", "model": "openai/gpt-5-mini",
    "currency": "USD", "start": "2026-01-01T00:00:00Z",
    "unit": "million_tokens", "price": "2", "cached": "0.5", "output": "4"
  }]
}
```

Use catalog model names for model calls. Omit the model for other operations.
Other units are `request`, `texts`, `pages` and `credits`. A zero tariff means free.
Unreported quantities leave estimates incomplete. Use a timezone on every start
and optional exclusive end. Overlapping rates for the same provider, model and
operation prevent startup. Restart both processes after changing the file.
Stored charges retain their original rate revision. To flag a mistaken estimate,
add its operator revision from the affected organization's `usage_attempts` rows
to a top-level `withdrawn` array. Keep a backup before migrations. Downgrading
past `pg_0004` removes the ledger. Retained attempts expire after 90 days.
The worker runs cleanup every 15 minutes while active.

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
Ctrl+C stops local processes and leaves PostgreSQL, Redis and Qdrant running.

## Recover a failed request

A model key error leaves your session active. An administrator can check the
connection in Settings. Check Jobs for upload or evaluation progress and the
saved conversation for a chat result before retrying a timeout. The provider
may have processed the request and charged for it. Test a connection again
only when you are ready to make another request.

## Run the checks

Set `TEST_DATABASE_URL` to a disposable PostgreSQL database where the test role can create
schemas. Each test creates and removes a unique schema. The tests never use the application's
database URL as a fallback. Override `TEST_QDRANT_URL` and `TEST_REDIS_URL` to isolate
tests from an existing installation. The defaults use local port 6333 and Redis database 15
on port 6380. Install pytest in the development environment first.

```bash
backend/.venv/bin/python -m pytest backend/tests
npm --prefix frontend run typecheck
npm --prefix frontend run lint
npm --prefix frontend test
npm --prefix frontend run build
```

Set `TEST_WORKER_REDIS_URL` to a separate disposable broker for the Celery process test. To run paid web checks, supply dedicated `FIRECRAWL_API_KEY` and `CONTEXTDEV_API_KEY` environment variables and run `ASKBASE_TEST_LIVE_WEB=1 backend/.venv/bin/python -m pytest backend/tests/test_live_web.py`. These twelve checks include crawls and research and can spend credits.

### Workspace browser tests

Use a disposable checkout without a real `.env`, provider keys or tracing configuration.
Build the frontend first. The runner needs Node, a locally available Playwright module
(resolvable by Node, for example through `NODE_PATH`) and its matching Chromium browser.
It does not install either. Set all four test URLs above to dedicated services on
`127.0.0.1` with unique, non-default ports. Start with empty Qdrant and Redis instances.
Run one journey at a time, separately from pytest. Give each invocation an empty
worker broker database, for example by selecting a fresh database number on the
dedicated test Redis instance in `TEST_WORKER_REDIS_URL`.

```bash
cd backend
PYTHONPATH=. .venv/bin/python tests/workspace.py E0-A 1440
```

Choose `E7-setup` for native chat providers with an independent indexing provider. Choose `E6-B` for split credentials, stale checks and rotation. Choose `E0-A` for setup, indexing, chat, releases and evaluation, `E0-B` for settings
validation and session recovery, `E0-C` for chat stream and response API failures,
or `E0-D` for a failed embedding, denied cross-organization retry and successful owner retry. Run each at
both widths. For Dashboard select `E1-A` for login and navigation, `E1-B` for
retained activity and vote replacement, `E1-C` for a delayed response during a tenant
switch, or `E1-D` for empty and populated activity.
Use `E4-A` for a first turn without files, `E4-B` for the inspector and activity
settings, `E4-C` for cancellation and disconnects, and `E4-D` for Draft versus
published answers and visitor promotion. The latter uses two temporary loopback
sites to test the widget and simulates the judge while running the real evaluation worker.
For usage select `E5-B` for ingestion through evaluation, `E5-D` for a role downgrade
or `E5-E` for usage outages and switching tenants. The mixed parallel turn and worker
interruption tests live in `test_usage_runtime.py` and `test_worker.py`.
Use both widths, `1440` and `360`. The API and independent worker use a temporary schema,
temporary files, the worker broker and a local model fixture. Remove the disposable
services after the run, including any remaining rate counters and broker metadata.

See [SPEC.md](SPEC.md) for product requirements and [PROCESS.md](PROCESS.md) for the pre-commit and pre-push checklists.
