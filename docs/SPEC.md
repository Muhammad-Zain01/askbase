# AskBase Specification

See the [engineering checklist](PROCESS.md) for code review, testing and verification.

## Installation and operations

- `./setup.sh` installs the same Compose stack locally and on a VPS. The application image
  contains the built frontend and API. A separate worker uses that image. PostgreSQL, Redis and Qdrant
  have persistent volumes. The API and worker share installation data under `data/`.
- Installation preserves configuration and data, checks readiness and reports blocking
  errors. System package installation requires explicit confirmation. `run.sh` is for development.
- PostgreSQL is the only relational store. One Alembic upgrade must succeed before the API
  and worker start. A fresh schema opens first-owner setup even if there are old SQLite files.
  The application leaves those files untouched and does not import their contents.
- Each API lifespan and worker owns its database engine, queue client and external service
  clients. FastAPI creates controllers per request. Authentication and organization access
  are resolved for each request and rechecked during visitor update streams. On shutdown,
  the API drains active chat work before closing shared resources.
- First-owner setup stays local.
  Backups stop writes while snapshotting data and all three volumes. Updates require a clean
  tracking branch and a successful backup before a fast-forward.

## Goals

1. **Organization is the tenant.** A user can create several organizations. Each
   organization owns its sources, documents, ingestion jobs, settings, evaluations,
   conversations and Qdrant data. Organizations are fully isolated from one another.
2. **One assistant per organization.** The assistant is settings only: instructions, chat
   model, top-k, source visibility and history retention. It is offered through channels
   (Web chat and API today), each with its own on/off switch. It does not own knowledge.
3. **Draft and releases.** Ingestion and experiments happen on the draft. Publishing creates
   an immutable release. Each channel serves the latest release or one it is pinned to.
   Rolling back means pinning a channel to an earlier release.
4. **One evaluation engine.** Questions, runs and reports belong to an organization. A run
   targets the draft or any release and records the settings it used. The draft and the
   latest release can be compared.
5. **Visitor history feeds evaluations.** Visitor conversations are stored per organization
   and release. A person can review a visitor question and promote it into an evaluation set.
6. **Real login.** Users sign in with an email and password. Memberships give each user a
   role in each organization. Owners and admins add team members directly.

## Non-goals

- No legacy support. The app is not in production, so old assistants, assistant versions,
  and answer checks are outside the supported schema. Switching to PostgreSQL starts a new
  workspace without deleting old files or resetting Qdrant.
- No Gmail integration for now. The old integration is removed entirely and is not shown in
  the UI. Email returns only as a planned delivery channel (see Channels), never as the old
  integration.
- No multiple assistants per organization.
- No per-source scoping of an assistant. The assistant uses the organization's knowledge.
- No billing or custom domains. Usage summaries are informational.

## Concepts

| Concept | Meaning |
| --- | --- |
| Organization | The tenant. Owns all data below. |
| User | A person with an account. Belongs to no organization until a membership says so. |
| Membership | A user's role in one organization: owner, admin or member. |
| Draft | The working knowledge base for an organization. Ingestion writes here. |
| Release | An immutable copy of the draft at publish time, plus a snapshot of pipeline settings. |
| Channel pin | A channel's `release_pin`: the release it serves, or empty to follow the latest release. PostgreSQL is the only source of truth for what is served. |
| Assistant | The organization's single answering configuration. |
| Channel | One way visitors reach the assistant (Web chat, API, Slack). One row per organization and kind, with its own switch and settings. |
| Evaluation target | The draft or a specific release that an evaluation run tests. |

## Workspace interface

- The sidebar groups workspace tools, evaluations and organization management. It can be
  hidden and opens as a drawer on small screens. The header shows the current location
  and account menu.
- Dashboard is home for every workspace member. The logo, root, successful setup and
  default sign-in lead to `/dashboard`. Preserve authorized deep links including queries
  and fragments. Public chat and membership-free setup stay outside the workspace.
- `GET /api/v1/orgs/{org_id}/dashboard?days=7` accepts 7 or 30 UTC calendar days through
  one server timestamp. Report retained completed exchanges only, starting at the latest
  of the requested start, organization creation and current retention cutoff. Unavailable
  days have null counts. Label partial days, including today. Count distinct conversations
  over the window, each outcome by creation day and the latest votes on included exchanges.
  Only `no_answer` is unanswered. Report the release Web chat serves (`release`) and whether it is
  pinned (`pinned`), read from PostgreSQL, independently of sharing. Omit content, keys and identities.
- Show supported formats and limits before file selection. Accept text PDFs (100 pages maximum),
  Word (`.docx`), Markdown and plain text up to 2 MiB each. Read paragraphs and table text from
  the main Word document only, with a maximum of 8 MiB of uncompressed XML and 128 levels of nesting.
  Reject encrypted, malformed or empty documents and XML with a DTD. Ignore external references.
- Place workspace introductions and background explanations behind a labeled information
  button that opens on hover, keyboard focus or tap. Keep actions, current state, validation
  and warnings visible. Keep navigation outside tooltips.
- Knowledge (`/knowledge`) searches filenames and website URLs locally within the current organization.
  Type filters count standalone uploads and websites, excluding scraped pages as separate
  uploads. Switching organizations clears the search and filters and returns from
  `/knowledge/sources/:sourceId` to the new organization's list. Setup and sign-in
  preserve the requested Knowledge address. Uploads continue during navigation
  within the same organization. Owners and admins see links to Tools and indexing
  settings. All members can add sources independently of the Draft retrieval switch.
  Changing the switch preserves indexed data and never starts a rebuild.
- Selecting a website page opens its saved content in a drawer. Readers can expand it
  to fill the screen and return to the drawer. On narrow screens it opens at full width.
- The login page lives at `/login`. Protected URLs redirect there when sign-in is required.
  Signing in returns the visitor to the requested workspace address, including filters.
  First run uses `/setup` and signed-in organization creation uses `/organizations/new`.
  Both use the same full-page wizard outside the dashboard. A user without memberships
  goes directly to organization creation. Buttons give visible press feedback and
  respect reduced motion.

## Data and storage rules

- The Add Source drawer validates website URL format before review or page discovery and shows errors next to the affected fields.
- Every tenant-owned table has an `org_id`. Every repository query is scoped by it.
- Qdrant uses one collection per organization draft and one immutable collection per release:
  - `org_<id>_draft`
  - `org_<id>_r<N>` (never modified after creation)
- Collection names are derived in one Qdrant access layer. No other code builds them.
- Publishing copies the draft's points and vectors into a new release collection without
  re-embedding, records a settings snapshot (provider, chunk size, overlap, embedding model, chat model,
  instructions, top-k). Channels that follow the latest release serve it at once.
- A release retention limit keeps the last N releases (default 5, `RELEASE_RETENTION`). The
  releases in use are protected: one a channel serves (pinned, or the latest while a channel follows
  latest) or one a queued or running evaluation targets. Release numbers only grow.
- Changing embedding provider, chunk size, overlap or embedding model on the draft requires re-ingesting the
  draft. Saving such a change queues a `reindex_draft` job that empties the draft and indexes
  every ready document again from its saved file; the draft stays locked meanwhile and
  publishing is refused until the job has completed. It affects visitors only after a new
  release is published.
- `channels.release_pin` (null follows the latest release) is the single source of truth for which
  release a channel serves. `ChannelService.resolve_release` is the only code that turns a channel
  into a release number. The `releases` table records the number, optional name, settings snapshot
  and the point count of each release. `PUT /api/v1/orgs/{org_id}/channels/{kind}/release` with
  `{"release": N | null}` pins a channel or releases the pin; the release must belong to the
  organization and the write is checked under the publication lock, so it cannot race a delete.
- A release is published and listed through `/api/v1/orgs/{org_id}/releases` (`POST` publishes).
  Owners and admins can enter a name of up to 80 characters at publication and confirm
  deletion of a release that is not in use via `DELETE /{number}` when another release remains.
  A release response reports `in_use`. Chat requests and evaluation runs take a `target`: `draft`,
  `latest` or `r<N>`. A run resolves `latest` to the release number at start and records it.
- A turn keeps its release for its whole run: a publication or pin change mid-turn does not fail
  it, and the turn records the release it answered from. Reading a release holds the release lock
  as a reader and deleting one holds it exclusively, so a read never meets a collection being
  removed; a turn whose release was deleted meanwhile is refused.
- A run against a release does not lock the draft, because a release never changes.

## Assistant and delivery

The Channels page replaces the Assistant page. It lists Web chat, API and Slack, each with a status,
an on/off switch and a drawer. Loading the page sends one channels request and one assistant
request; opening a channel drawer sends none. A channel serves only while it is on and a release
exists, and it cannot be turned on before one does. Each row shows the release it serves ("Follows latest · Release 8" or "Pinned · Release 7") and a Change release action. Turning one channel off leaves the others
answering. Channel settings (the websites allowed to embed the widget, the response API's keys, Slack's connection and allowed people)
and answer settings save independently, and neither resets the other's pending edits.
The Answer settings drawer holds the instructions, answer model, passages per search, source
visibility and visitor history retention, and shows the saved Draft turn. Answer changes apply
to the draft until publication, history and source settings take effect on save. Owners and
admins can publish the saved draft from it without saving pending edits or changing any channel.
Use the existing catalog once per drawer visit and keep settings available if the tool summary fails.

One LangChain `create_agent` loop on LangGraph serves every channel and evaluation. It chooses among authorized tools by intent and can describe its available capabilities directly. It calls `retrieve_knowledge` for indexed evidence. The server binds the organization, knowledge target, settings and optional document filter. Each turn can use four tool calls and five model calls within 60 seconds. Searches share evidence IDs and a conservative 8,000-byte evidence limit. A factual answer must cite supplied evidence. Inline citations determine the displayed sources. Unknown citation markers cause abstention. Conversational replies use server-owned text and enabled capabilities. A repeated or over-budget request after useful evidence triggers a final answer attempt without tools. Greetings need no search. Unsupported models fail explicitly.

- Web chat covers the hosted chat link and the widget. API covers the response endpoint and the
  OpenAI-compatible endpoints. Each channel's switch turns it on for the release it serves; an off
  channel returns "This assistant is not available." and the others keep answering.
- Widget settings (Web chat) use one field per allowed website, up to 20 HTTP or HTTPS origins.
  Users can add and remove fields, including the last saved address. The backend serves
  the widget with a framing policy that allows its own origin and the saved websites.
  Its launcher uses accessible open and close icons.
- The assistant's `show_sources` setting controls public citations and inline source markers. Internal chat and visitor history retain their sources.
- API keys belong to the API channel of one organization, are shown once, and are stored as digests.
- The response endpoint returns the answer, answer status, citations and the release number.
- The separate AskBase website hosts public guides and API examples. Key creation and
  organization-specific snippets remain in Channels.
- Internal chat targets Draft, Latest or a fixed release. Draft can start without indexed content.
  Safe conversational replies need no search. Without tools the assistant declines facts.
  Each completed turn records the requested target and resolved snapshot in its trace.
  Reloading a session restores its last selection. Latest follows the newest release on the next question.
  A missing fixed release requires an explicit new choice. A new session starts on Draft.
- The assistant row is created with the organization (off, no instructions, no allowed
  websites). Instructions and top-k are part of the release settings snapshot, so a release
  keeps answering the way it was published; the draft uses the current values.
- It cannot be turned on until a release exists. Turning it off, or having no release,
  makes every visitor door answer 404 "This assistant is not available."
- Visitor doors: `GET /api/v1/public/assistants/{org_id}` and `POST .../chat` (the hosted page
  and widget, no sign-in), and `POST /api/v1/responses` with `Authorization: Bearer <key>`.
  Send the question and optionally the previous answer’s `id` as `previous_exchange_id`. The server
  loads up to four completed, unexpired exchanges along that branch within the organization.
  Client history and target overrides are rejected. A visitor door serves only the release its channel resolves to.
- The hosted page is `/a/{org_id}`. It is served with `frame-ancestors 'self'` plus the allowed
  origins; every other page is `frame-ancestors 'none'`. These pages are sent with
  `Cache-Control: no-store`, so a changed list applies on the next load. `askbase-widget.js` adds a chat button
  that frames the hosted page with `?embed=1`.
- API keys are `ab_` plus random characters; only a SHA-256 digest and the first ten characters
  are stored. Visitors and keys are rate limited in Redis (`VISITOR_RATE_LIMIT` questions per
  minute, default 20), per caller address or per key.

The AgentDock event contract carries ordered lifecycle events. The server filters activity before assigning sequence numbers.
Workspace activity includes approved operation labels, state, count and duration when available.
Omit tool arguments from streamed and restored activity. Keep the inspector tied to one answer
with ranked indexed passages. Tool citations remain available without an indexed search. Only validated final text and response metadata are sent to browsers.

### OpenAI-compatible text API

Expose Chat Completions and Responses for all three conversation surfaces. The key API uses
`/v1` and the published model alias `askbase`. Hosted and authenticated organization routes
use their respective existing prefixes plus `/openai/v1`. Keep the original browser streams
and JSON responses. A model alias only selects a target already available on that surface.
The server chooses the real model, tool definitions, instructions, history and evidence.
Accept a single user text message. A previous response identifier resolves within the
organization and retention window. Workspace sessions continue from their latest reply.
Reject unsupported options and unauthorized targets before inference. Emit validated
answers, visible citations and available model token counts. Keep internal tool events
and provider payloads out of these responses. An interrupted generation saves no partial reply.
Embeddings, generation and grading are internal operations with no standalone inference API.

### Shared tool execution

The server binds the signed-in member, organization and target. The per-turn registry provides the callable schemas, instructions and trusted follow-up context to the same agent. Indexed knowledge is on by default and remains mandatory outside authenticated workspace Draft chat. Only authenticated workspace Draft chat can load additional tool groups. Each operation has a unique ID and model-facing name. Draft operations bind a connection, typed input schema, access check, execution handler, evidence kind and budget categories.

Validate a parallel batch before any handler runs. Unknown operations, invalid arguments, repeated requests, revoked access and exceeded limits block dispatch. Check membership and assignments again at execution. Each operation consumes one global call and only its declared category budgets. Reserve space for parallel results and distinguish evidence by operation and source identity. Only web evidence can authorize follow-up page reads. Display approved activity labels independently of citations. The ticket adapter exists only in tests.

### Draft tool controls and remote services

Owners and admins control Draft access per organization in Tools. They can pause knowledge retrieval,
pause web chat while retaining the selected import reader, and opt into each Python or remote operation.
Registered Python operations appear automatically. Date difference runs locally. Switches affect the next
message, including follow-ups. Disabled tools leave the prompt and callable list. Check access before
execution, including after a model request is already in flight. Published chat, releases, response keys
and evaluations stay knowledge-only.

Settings → Integrations and Tools → Add tool share setup for trusted organization-wide, read-only services.
Use public HTTPS endpoints, with an optional encrypted bearer credential. Reject redirects and pin a checked
address for TLS. Services with individual rights need per-user authorization and are outside this scope.
Never launch local MCP processes. AskBase is an MCP host. Use LangChain MCP adapter sessions over Streamable
HTTP. Discover read-only operations with supported flat input schemas. Scope model names to the connection.
New tools stay off until enabled. Refresh removes missing tools, keeps unchanged assignments and turns changed
definitions off. Remember changed operation names per connection across reloads. Only an explicit
approval matching the latest revision may re-enable them. Reject stale approvals and keep the
last confirmed switch state while reloading the catalog. Compare definitions again before invocation. A failed refresh leaves the saved catalog intact.

Custom API tools use GET with administrator-defined query types, a required test and a filtered preview.
Only selected top-level scalar fields can reach the preview or evidence. Never store sample input or previews
in the connection. Allow eight remote connections per organization and up to twenty compatible tools per server.
Allow two remote calls per turn inside the shared budget. Each remote operation has a 15-second deadline,
a 512 KiB response budget and up to twelve HTTP requests including protocol setup. The remote rate counter
uses the configured web rate with a separate organization bucket.

### Chat events and web tools

Browser chats stream tool lifecycle events while the answer is prepared. Only the validated final answer is displayed. Stop cancels pending work. The key-based response API still returns a single JSON object.

Admins and owners manage web service keys under Settings → Integrations. Connect and test are separate from enabling a tool. The drawer tests any of the six capabilities. Page reading verifies a connection for activation. Other tests check for usable results within saved limits. A failed test leaves existing assignments intact. Changing the test input clears feedback. Tools lists built-in and added tools with their integration, scope and status. The Add tool drawer lists Web search once alongside MCP server and Custom API. Configure lists both providers with their verification status. An admin can connect, edit allowed websites and test a provider inside the drawer. Each provider remembers its own capability switches and request limits. Only verified connections can be activated. Saving the tool assigns the selected capabilities to one provider and clears the other assignments in one transaction. The server builds the prompt and callable tools from the saved settings on every message, including follow-ups. Removing a tool keeps its connection. Admins can set workspace and visitor visibility independently in Activity settings. Public activity is hidden by default. If enabled it contains generic labels and status only. Workspace activity defaults on. Removing a key immediately removes its selection.

Draft chat offers optional web search, news search, page reads, site maps, crawls and research through Firecrawl or Context.dev. The agent can start with any enabled tool without a preliminary knowledge search. Topic searches use terms from the current message. Site tools require a user-supplied HTTPS URL. Page reads can also open results supplied to the model in this turn or the most recent web results in saved draft history for that conversation. Only the page reader can also serve single-page ingestion. Live chat, specific releases and evaluations cannot call web tools.

A turn allows one to four web calls (default three) within the overall four-call limit, including at most one crawl or research operation. Each organization has 20 web attempts per minute across tests, chat and ingestion. Limits apply before scheduling parallel calls. General search, news and research each allow 1–5 results. Maps allow 1–10 links and crawls 1–3 pages with depth 1–2. Firecrawl Agent allows a 1–50 credit cap. Defaults are the upper bounds except depth, which defaults to one. The backend enforces result limits even if the provider returns extra rows. Changing limits invalidates stale in-flight checks before a paid operation or job poll.

Each connection has its own optional Allowed websites switch. New connections default to off. Existing lists remain enabled on upgrade. When on, 1–20 exact HTTPS origins govern tests, draft reads, returned evidence and single-page imports. Context.dev news allows at most three restricted sites. Topic queries use a publication date filter for freshness and the default relevance ranking. A rejected news request reports HTTP 400 or 422 without exposing the provider response. Turning the switch off preserves the list. Direct reads and starting URLs undergo local public address and robots checks. External providers control their own network routing. Web evidence records the source URL and fetch time. Workspace activity shows the operation, provider, result count and duration without exposing raw web requests or responses.

## Channels

Status: the Channels page, the Web chat, API and Slack channels, their per-channel switches and
the delivery pipeline are built (see Assistant and delivery, Delivery pipeline and Slack below).
Slack is the only push channel; every other channel in the priority list is direction only. The
hard rules in `AGENTS.md` apply to all of them. A channel is a delivery door for the one
assistant. It is not a second agent.

An agent that only answers on a hosted page or widget waits for visitors to come to it. Business
value comes from answering in the tools customers and teams already use. AskBase therefore
adds a channel layer on top of the existing visitor pipeline.

### Principles

- **Adapters, not agents.** A channel adapter receives a message, normalizes it, resolves the
  conversation, calls the same pipeline as the hosted page, and sends the reply.
  Retrieval, tools, citations, evaluation and history are unchanged.
- **Channel release only.** Channels serve the release their pin resolves to, while enabled, and
  nothing else, like every visitor door.
- **Shared history and evaluation.** Channel exchanges are stored in `visitor_exchanges`
  with their channel, appear in Visitors, can be rated and can be promoted into evaluation
  questions. There is no channel-specific evaluation.
- **One assistant, many connections.** An organization can connect several channels to its
  single assistant.
- **Asynchronous by default.** Webhooks acknowledge quickly. The worker generates and sends
  the reply with at-most-once delivery per inbound message.
- **Conversation identity per channel.** An email thread, Slack thread, chat ID or phone
  number maps to a conversation and to the existing follow-up chain (previous exchange ID,
  at most four ancestors).
- **Per-channel formatting.** Replies fit the channel: plain short text for WhatsApp and SMS,
  markdown for Slack, Discord and Telegram, threaded text with quoted context for email.
- **Authenticity and abuse limits.** Verify webhook signatures or poll authenticated APIs.
  Rate limit per sender as well as per organization.
- **Credentials.** Channel tokens are encrypted per organization and shown once, like provider
  keys. Never log them.
- **Personal data.** Sender identities (email, phone, handles) follow the assistant's history
  retention and are removed by purge.
- **Guardrails come before autonomy.** Guardrails are specified separately. No channel that
  acts autonomously on untrusted input ships without them.

### Delivery pipeline

A push channel is a `channels` row of its own kind, with its allow list in `config.allowed_users`
and its encrypted credentials in `secret`. An adapter (`channels/adapter.py`) only parses and
sends. The kind-to-adapter mapping is `channel_adapters()` in `app/composition.py`; a channel kind
without an adapter cannot deliver.

- `ChannelService.receive` takes a verified message and ignores it, storing nothing and calling
  no model, when the channel is off, has no release, the sender is a bot or is not on the allow
  list, the text is empty or over 1,000 characters, or the sender or the channel is over its
  limit (the visitor rate limit per sender, five times that per channel). Otherwise it inserts
  one `channel_deliveries` row. The provider's event id is unique per organization and kind, so
  a retry or a concurrent copy inserts nothing.
- The worker consumes the `channels` queue under its own per-organization lock, never the shared
  `background` lock. It claims the row with a conditional update, answers through
  `VisitorService.answer` (so the exchange records its channel and sender), moves the row to
  `sending`, calls the adapter and marks it `sent`. A message in a known thread continues from
  that thread's latest exchange.
- Delivery is at most once. If the channel is off or has no release when the worker runs, the row
  fails with "This assistant is not available." and no model is called. On worker start, `queued`
  rows are dispatched again, `answering` rows older than the 60-second turn budget fail, and
  `sending` rows fail because their outcome is unknown. Failed rows are never retried.
- A server-owned formatting line per kind (`CHANNEL_FORMATTING`) is added to that channel's turn
  prompt only. Usage records the turn under the channel's own name.
- Deliveries follow the history retention period and are purged with the exchanges. The Visitors
  lists show each conversation's and message's channel; the sender id is stored on the exchange and
  is never returned.

### Slack

Slack uses the Events API. A person creates a Slack app with the bot scopes `app_mentions:read`,
`im:history` and `chat:write`, installs it, and connects it on the Channels page with the Bot User
OAuth Token, the signing secret and the Slack member ids the assistant may answer. Connecting
creates the `slack` row; disconnecting deletes it with its credentials, and Visitors history keeps
its channel name. Both secrets are encrypted with `ProviderRepository.encrypt`, are write-only and
are never returned, logged or shown again. Slack is listed on the page before it is connected, as
"Needs setup", and cannot be turned on until it is. The row's status is Off, Needs setup, Needs
attention (the last test or reply failed) or On.

- **Webhook.** Slack posts to `POST /api/v1/channels/{channel_id}/webhook`, an address built from
  `ASKBASE_PUBLIC_URL`; when that is unset the drawer says so and shows no address. The request is
  verified against the raw body before anything is parsed, stored or queued: Slack's v0 signature
  (HMAC-SHA256 of `v0:<timestamp>:<body>` with the signing secret, compared in constant time) and a
  five-minute window on `X-Slack-Request-Timestamp`. A bad signature or a stale timestamp returns
  401 and writes nothing; an unknown channel id returns 404. A verified `url_verification` echoes
  its challenge. A verified `event_callback` is acknowledged at once after `ChannelService.receive`
  queues it.
- **Messages.** `app_mention` and direct messages (`message.im`) are handled. Bot, self, edited and
  every other subtype are ignored, as is anyone not on the allow list (which must be non-empty
  before the channel can be turned on, and cannot be emptied while it is on). Ignored messages are
  stored nowhere and call no model. Slack's `event_id` is the dedupe key, so `X-Slack-Retry-Num`
  retries produce one answer.
- **Threads.** A mention is answered in its Slack thread (a top-level mention starts a thread; a
  mention inside a thread continues it). A direct message continues the whole conversation with
  that person. Each conversation continues from its latest exchange; another thread is
  independent.
- **Replies** are sent with `chat.postMessage` through `tools/outbound.py` (bounded, address
  checked, no redirects), in short Slack mrkdwn with citations as footnotes.
- **Test connection** calls `auth.test` and reports the bot's name and workspace. A refused token,
  or a refused reply, records `state.last_error` and the row shows Needs attention until a later
  test or reply succeeds. The row is never deleted by a failure.

### Channel priority

Priority reflects business value against build and approval effort.

| Priority | Channel | Type | Why |
|---|---|---|---|
| 1 | Telegram | Messaging | Simplest bot API, no business approval. Proves the adapter design. |
| 1 | Slack (built) | Team chat | Internal helpdesk, IT, HR and sales enablement. Common first business use. |
| 2 | Email | Business | Highest business value: support and sales inboxes. Starts in draft-and-approve mode. Auto-reply comes later, with loop protection. |
| 3 | WhatsApp | Business | Where many customers are, but needs Meta business verification, message templates and the 24-hour reply window. Use the Meta Cloud API or a provider such as Twilio. |
| 3 | Microsoft Teams | Team chat | Required by many enterprises. Heavier app registration. |
| 4 | Discord | Community | Cheap once the adapter exists. Good for communities and developer support. |
| 4 | SMS | Messaging | Provider-dependent and costly per message. Plain text only. |
| 5 | Facebook Messenger, Instagram DMs | Social | Review and policy overhead. Consider after demand appears. |
| 5 | Voice and phone | Voice | Different pipeline (speech in and out). Out of scope until text channels are solid. |
| 5 | Helpdesk tools (Zendesk, Intercom, Freshdesk) | Business | Inbound tickets or a bridge to existing support teams. |

Business-specific channels are Email, WhatsApp, Slack, Microsoft Teams, SMS and helpdesk
tools. Community and consumer channels are Telegram, Discord, Messenger and Instagram.

Until a channel ships, tools such as Zapier or n8n can bridge to it through the
OpenAI-compatible endpoint or the response API.

### Email rules

Email is the one channel where the assistant acts on untrusted input and sends outbound
messages in the organization's name. It ships in stages: draft and approve by a person first,
then limited auto-reply. It must ignore automated mail (`Auto-Submitted`, bulk and
no-reply senders) to avoid reply loops, never quote content the visitor could not see, and treat message bodies and
attachments as untrusted text.

### Open questions

- Who is the first customer: a business answering its own customers, or a team using the
  agent internally?
- Where do human handoff and escalation fit when an answer is unanswered (`no_answer`)?

## Usage accounting

Owners and admins can read `GET /api/v1/orgs/{org_id}/dashboard/usage?days=7` for 7 or 30
UTC calendar days. Members retain access to operational activity. The usage response is
uncached. It separates reported and estimated amounts by currency, free operations,
unpriced or incomplete attempts and withdrawn rates. Show daily, channel, operation,
provider and model breakdowns. Only catalog model names are visible. Include local
counts, tracking start and incomplete coverage. Do not obtain prices when reading a report.

The recorder commits a pending identity before dispatch and rejects work if that write
fails. A missing terminal write leaves pending evidence and a coverage warning when
storage permits. The worker checks at startup and every 15 minutes, marks attempts
pending longer than 30 minutes uncertain and deletes detail older than 90 days.
Late receipts may supersede estimates once. Never replay a request for reconciliation.
Organization deletion removes coverage and attempts. Protect these records in backups
as sensitive operational data. A restore cannot recreate missing provider receipts.

The unit of observation is one dispatch. An answer can include several model calls and
searches. A job groups work without incurring an extra charge. The caller binds the
organization and channel. Separate Draft, workspace release, hosted or embedded public
chat, response keys, generation, evaluation, ingestion, reindex, import and connection
tests. A hosted URL can also be embedded, so those two uses share one channel.

| Work | Owner of the observation | Quantity when known | If details are absent |
| --- | --- | --- | --- |
| Answer, including final synthesis and evaluation answers | Model client HTTP send | Input and output tokens, cached input and reasoning subsets | Keep request count alone |
| Index, reindex and query embeddings | Embedding HTTP send per batch | Input tokens and texts | Count texts, leave tokens unknown |
| Ragas generation, quote review, generation embeddings and judgement | Ragas model client HTTP send per request | Same model units per request | Keep each attempt even without a completion callback |
| Web reader, search, news, map, crawl and research, including imports and tests | Web adapter send | Requests, returned pages or credits if reported | Keep requests. Separate polls and cancellation from job submission |
| MCP discovery and execution, filtered API previews and calls | Pinned transport | Requests by operation | Keep transport counts without guessing vendor billing |
| Direct website reads including robots and sitemaps | Pinned website connection | Fetches | Network and hosting expenses unknown |
| Local Python operations, extraction, vector reads and writes | Local operation boundary | Executions and elapsed milliseconds | Unknown resource costs |

Use validated provider charges if available, otherwise an explicit effective rate for the
observed units. Preserve unknown charges. A missing count differs from an observed zero.
Do not add reasoning tokens to output or cached tokens to input. Keep retries distinct.
Never add per-run token summaries or callback totals to individual attempts. Exclude
payloads, arguments, prompts, URLs, headers and identifying customer data. Never infer
a monthly bill, energy use or shared infrastructure overhead from these observations.
Database administration, broker traffic, DNS and storage maintenance are outside vendor
spend. Unpriced local observations do not establish that infrastructure is free.

## Evaluations

- Questions, reference answers and evidence belong to an organization.
- Suggest one question per indexed passage up to the saved count, within 1–50. Changing the source
  resets the suggestion. Keep edits when moving between steps. Show paid-call guidance and a link
  to the provider’s pricing before generation. Show metric questions alongside the scores.
- Generation uses saved passages and AskBase grounding instructions, with most candidates
  focused on a single passage when possible. An evidence review checks
  premises in the question, claims in the expected answer, and answer coverage using only those
  passages. The app verifies every returned quote verbatim. Accepted questions wait for approval,
  and a batch may return fewer questions than requested.
- While question generation is queued or running, the Questions page displays a loader and
  disables its actions. The question list and actions return when generation completes or fails.
- A run records its target, the settings used, and the metrics scored.
- Reviews can grade an evidence passage as partially or directly relevant. Answerable questions
  receive Recall@k, reciprocal rank (averaged as MRR@k), and graded nDCG@k using their snapshotted
  labels and the run's top-k. Unlabeled passages contribute zero gain. If a question has no labels
  or a labeled quote cannot be matched to the same passage in the target, ranked metrics are N/A.
- New reports save the actual Ragas judge verdicts and reasons used for scoring. Historical
  reports retain their recorded metrics and findings.
- Reports for different targets can be compared, including draft against the latest release. Two reports
  are comparable when they asked the same questions (the same fingerprint), searched the same
  scope and were graded the same way; what was tested (target, model, instructions, top-k,
  chunking, embedding model, prompt) may differ and is listed as the difference.
- A run's `config` records `target` (`draft` or `r<N>`, never `latest`), `rag` (the pipeline the
  target answered with) and the grading settings. A run against a release never takes the draft
  lock.
- There is one evaluation engine. Nothing else grades answers.
- Visitor messages carry their release number so history can be filtered by release.

## Visitor history

- Visitor conversations are stored per organization with a configurable retention period.
- Visitors can give feedback, and unanswered questions are flagged.
- Every visitor answer (hosted page, widget, response endpoint) is stored as one
  `visitor_exchanges` row: question, answer, status, the release that answered, its channel
  (`web`, `api` or `slack`), the sources (document, file, page, passage; no passage text) and
  nothing about the visitor except the sender id of a push channel, which is never returned. The response
  carries the row's `id`; `POST /api/v1/public/assistants/{org_id}/answers/{id}/feedback` and
  `POST /api/v1/responses/{id}/feedback` (with a key) set a thumbs up or down, and rating again
  replaces it. An answer with status `no_answer` is the "unanswered" flag.
- Retention is per assistant (`history_retention_days`, 1 to 3650, default 90 from
  `HISTORY_RETENTION_DAYS`). Older rows are deleted when the next answer is stored, when the
  history is listed and when the period is shortened.
- The owner lists history at `/api/v1/orgs/{org_id}/visitors` (filters: status, feedback,
  release; newest first) and promotes an exchange with `POST .../{id}/promote`. Promoting needs
  a document, the question text and a reference answer typed by a person, and creates a
  `pending` evaluation question in that document's newest question set; nothing is approved
  automatically and the visitor's answer is never copied in as the reference. An exchange is
  promoted once, until its evaluation question is deleted.
- In the visitor transcript, choose **Use as a test** from a completed exchange's message
  actions menu to open a drawer for drafting an evaluation question and writing its reference answer.

Visitors has Conversations and Messages views. Conversations lists one row per session with
feedback totals and a Live badge while the chat is open or an answer is pending. Closing the
widget or leaving the hosted page marks the chat Ended once any pending answer finishes. A
90-second presence lease covers tabs that disconnect without reporting a close. Reopening the
widget resumes presence for the same conversation. Messages
keeps individual feedback and filters. Both views open the full-page transcript by conversation
ID, with visitor bubbles on the right and assistant bubbles on the left. The transcript shows
each exchange's timestamp, release, answer status, sources and feedback when available. The
transcript omits trailing numeric citation markers. A source button opens a drawer and fetches
the cited chunk from the exchange's recorded release via `GET .../{exchange_id}/sources/{source_index}`.
If release retention has removed that release, the drawer still shows the source location and
reports that the text is unavailable. A link from Messages highlights the selected exchange.
The screens refresh conversation
activity using organization-scoped server-sent events, with polling as a fallback. A visitor question
appears as Responding as soon as the API accepts it and is removed if generation fails. A follow-up links to its
previous exchange in the same organization, including when a newer release has been published.
Older exchanges without a recorded link appear individually. Conversation views apply visitor
history retention to every exchange.

## Accounts and access

- **First-run setup.** A fresh installation starts with a wizard for the owner's name, email and
  password, then the organization name, model provider, API key, chat model and indexing settings.
  It creates the owner and organization together. Later registrations return 403.
- **Organization setup.** The full-width selector includes **Create organization**. It opens the
  same organization, provider and indexing steps. **Settings** has separate Organization, Model provider, Indexing and Integrations tabs.
  Switching tabs preserves unfinished form edits. Each tab saves independently. Only embedding profile or chunking changes queue a draft rebuild. A new key or answer model leaves the index intact.
- **Provider settings.** OpenAI and OpenRouter support all roles. Direct Anthropic and Gemini
  connections serve chat, including the answer under evaluation. They require an independent embedding
  and evaluation provider at setup. Never use a chat-only key for indexing or grading. Credentials are
  encrypted per organization, provider and slot in PostgreSQL using the installation key in the data directory.
  Embeddings can share the primary key for their provider or use a separate key. Owners and admins
  can test a key without sending content. Saves reject stale timestamps and incompatible assistant overrides.
  Generator and judge selections use their own provider and model. They remain fixed when chat changes.
  The embedding profile records the adapter revision, dimensions, normalization and encoding modes.
  Queries require a matching profile. Failed rebuilds keep the prior settings available for recovery.
  The API and worker use those credentials for chat, embeddings and evaluations. Releases keep their
  provider and model settings when the draft changes.
- **My account.** A dedicated page shows account information, password change, and recent sign-ins.
- **Passwords** are 10 to 200 characters and stored as salted scrypt hashes. A sign-in with an
  unknown email takes as long as one with a wrong password and gives the same message.
- **Sessions** are a random token in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` when
  `ASKBASE_PUBLIC_URL` is HTTPS), valid for `SESSION_DAYS`. Only the token's SHA-256 digest is
  stored. Changing the password signs out every other browser.
- **Sign-in limits and audit.** Attempts are limited per address and per email
  (`LOGIN_RATE_LIMIT` per 15 minutes). Every attempt is recorded in `sign_in_events` (outcome,
  address, time; no secrets), kept `SIGN_IN_AUDIT_DAYS`, and the latest are shown to the account.
- **Roles.**

  | Role | May |
  | --- | --- |
  | member | Use the workspace: add documents and websites, chat, read releases and history, promote visitor questions, run evaluations, see the team. |
  | admin | Also publish releases, pin channels to releases, change settings, the assistant and evaluation defaults, manage API keys, rename the organization, and add, change and remove members and admins. |
  | owner | Also change or remove owners. |

  The creator is the founding owner and cannot leave, be removed, or change roles. Other members can leave.
- **Isolation.** A user sees only organizations they belong to. An organization they are not in
  answers 404, exactly like one that does not exist. Every `/api/v1/orgs/{org_id}/...` route
  requires a signed-in member with the needed role.
- **Team provisioning.** An admin adds a member by email. A new account requires a password.
  An existing account is added by email alone and keeps its current credentials.
- **Origins.** On a published instance, writes to `/api/` whose `Origin` is another website are
  refused, except the visitor doors, which are meant to be called from any website.

## Security requirements

- Organization A must never read, write or retrieve organization B's data. Automated
  isolation tests are required for sources, retrieval, evaluations, conversations and keys.
- No code path queries Qdrant without going through the access layer that fixes the
  organization.
- Public endpoints expose only the release a channel serves, through an enabled channel.
- Passwords, session tokens, response API keys and model provider credentials are never stored or logged in
  readable form.
- A provider credential rejection does not invalidate a workspace session. Workspace
  users see recovery advice for failed operations. Public assistant errors omit provider
  and organization settings. Validation errors identify the field without copying its value.
- Job failures, evaluation errors and terminal chat events use safe descriptions.
  New judge errors identify the recovery category without exposing exception names.
  A timeout after dispatch can still incur a charge. The UI must not repeat a request
  automatically to recover its result. A malformed reply cannot confirm a save.
- Jobs polls while work is queued or running. It refreshes after submissions, on
  entering Jobs and when the browser regains focus. Retry failures remain visible.
  Cancelling chat restores the draft without presenting a provider failure.

## Definition of success

- Two organizations can ingest and chat with no cross-visibility.
- A publish, a channel pin and a retention cleanup work on a real Qdrant instance.
- A draft-versus-latest evaluation comparison works.
- A visitor question can be promoted into an evaluation set.
- Several users can belong to several organizations, and an outsider cannot reach any
  organization's data.
- The old assistant, answer check and Gmail code is gone.

## Reliability and evaluation integrity

The API and worker share one service factory. A single Celery worker owns recovery and runs jobs from different organizations concurrently. Retry both job families at `POST /api/v1/orgs/{org_id}/jobs/{job_id}/retry`. A shutdown stops long work at progress boundaries. A failed or superseded rebuild cannot publish partial data. The next publication can reclaim an unrecorded copy at the next unallocated number.

Release readers share a short release lock that deleting a release holds exclusively. Draft readers can share an evaluation snapshot and fail promptly during a rebuild. Browser turns have a bounded pool. Workspace messages serialize by organization and conversation across processes sharing the data directory.

Ranked retrieval metrics use the first indexed query’s original ranks before the evidence budget is applied. Report totals and retries include every case across all datasets. Compare judge providers and ranking methods, and show changes in answer provider, prompt and budgets. A frozen release can be evaluated after its draft document is removed. New retries must match the recorded evaluation conditions.
