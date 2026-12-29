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
- Software releases use a stable version in the root `VERSION` file, independent of assistant
  versions. Development targets `dev`. Only a checked release PR from `dev` into `main`
  can publish a stable GitHub Release and versioned GHCR image. CI checks the merged commit,
  image startup and restart, and upgrades from the previous versioned schema. Published
  migrations are append-only. Customer installations remain operator-controlled.
- An installation asks GitHub for the latest stable release at most once a day, while an owner or admin uses the workspace.
  The request carries no installation details, and a failure shows nothing. Owners and admins see a notice in the sidebar for a newer
  release, which stays closed in that browser until a later release, and find the running version and any update in
  the account menu. The drawer shows the release notes and the update command. AskBase never updates itself. Members
  and visitors see none of this. `ASKBASE_UPDATE_CHECK=off` stops the request.

## Goals

1. **Organization is the tenant.** A user can create several organizations. Each
   organization owns its sources, documents, ingestion jobs, settings, evaluations,
   conversations and Qdrant data. Organizations are fully isolated from one another.
2. **One assistant per organization.** The assistant is settings only: instructions, chat
   model, top-k, source visibility and history retention. It is offered through channels
   (Web chat, Widget, API, Vapi, Slack, Gmail, Telegram and WhatsApp, as many of each as the organization adds), each with its own
   name, on/off switch, version and instructions. It does not own knowledge.
3. **Draft and versions.** Ingestion and experiments happen on the draft. Publishing creates
   a named version over a new, immutable knowledge snapshot. Saving a version as a new version
   makes another named version over the same snapshot with different answer settings. Each
   channel serves the latest version or one it is pinned to. Rolling back means pinning a
   channel to an earlier version.
4. **One evaluation engine.** Questions, runs and reports belong to an organization. A run
   targets the draft or any version and records the settings it used. The draft and the
   latest version can be compared.
5. **Visitor history feeds evaluations.** Visitor conversations are stored per organization
   and version. A person can turn a visitor question into a test question.
6. **Real login.** Users sign in with an email and password. Memberships give each user a
   role in each organization. Owners and admins add team members directly.

## Non-goals

- No legacy support. The app is not in production, so old assistants, assistant versions,
  and answer checks are outside the supported schema. Switching to PostgreSQL starts a new
  workspace without deleting old files or resetting Qdrant.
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
| Version | A named record: frozen pipeline settings over one knowledge snapshot, and its own tools. Only its name, note and tools can change. |
| Snapshot | An immutable copy of the draft's points and vectors, made by a Publish and numbered by the version it was published as. Versions saved from that version share it. |
| Channel pin | A channel's `version_pin`: the version it serves, or empty to follow the latest version. PostgreSQL is the only source of truth for what is served. |
| Assistant | The organization's single answering configuration. |
| Channel | One way visitors reach the assistant: a row with an id, a kind (Web chat, Widget, API, Vapi, Slack, Gmail, Telegram, WhatsApp), a name that is unique in the organization, its own switch, version pin, instructions and settings. An organization can have several of a kind. |
| Evaluation target | The draft or a specific version that an evaluation run tests. |

## Workspace interface

- Modal tasks such as setup, editing and choosing what to evaluate open in a right-side drawer. A question before something is
  removed, disconnected or turned off opens in a small modal in the middle of the screen, also over an open drawer.
  The header and action buttons stay in view while the body scrolls. A drawer is a rounded
  panel with a small gap on every side, also on narrow screens.
  Setup pickers use the same icon tiles, labels and descriptions. Mobile navigation opens from the left.

- The sidebar groups workspace tools, evaluations and organization management. It can be
  collapsed to a narrow strip of icons with tooltips and opens as a drawer on small screens. It ends with the account menu,
  with My account and Sign out. A top bar holds the switch for the sidebar. The current page has a bold name in the sidebar.
  Every page except Chat fills the main panel with the same gutters, so its edges stay in place between pages.
- Dashboard is home for every workspace member. The logo, root, successful setup and
  default sign-in lead to `/dashboard`. Preserve authorized deep links including queries
  and fragments. Public chat and membership-free setup stay outside the workspace.
- `GET /api/v1/orgs/{org_id}/dashboard?days=7` accepts 7 or 30 UTC calendar days through
  one server timestamp. Report retained completed exchanges only, starting at the latest
  of the requested start, organization creation and current retention cutoff. Unavailable
  days have null counts. Label partial days, including today. Count distinct conversations
  over the window, each outcome by creation day and the latest votes on included exchanges.
  Only `no_answer` is unanswered. Report each enabled channel’s name, kind, id, version and pin status in
  `serving`. Read pins and latest together in one PostgreSQL query. Set `published` when that list has entries. Omit content, keys and identities.
- Each day in `daily` carries its outcomes, its distinct conversations and its votes, all null when the day is unavailable. A conversation
  that spans two days counts on both, so the daily conversations never add up to the total and are never summed.
- Dashboard opens with cards for conversations, unanswered questions out of all questions (greetings excluded) and the share of rated
  replies marked helpful, each with a line of its daily values, from the first day with a value to today, that is dashed for a day that is not over. Owners and admins get a fourth card for spend. Unanswered
  and not helpful counts link to those messages (`/visitors?view=messages&show=unanswered` or `show=down`), and conversations link to the list. Below are daily exchanges with
  reply status, the five latest conversations, the channels that are on with their version, and the five busiest operations for owners and admins.
  Recent conversations come from the existing Conversations list and do not follow the selected period.
- Show daily values directly on the interactive charts by pointer, touch or keyboard. Keep tables and disclosure rows off the dashboard.
  Distinguish unavailable history, measured zeros and partial days. Show cost coverage separately
  from the completeness of the day. Keep provider amounts, estimates and currencies distinct.
- The spend card shows one shortened amount, how many other amounts there are, and one warning: missing prices, or else uncertain outcomes, or else a recording gap. Its exact amounts and
  attempts show on hover or focus. It opens the Spend panel, which lists every exact amount and warning, charts the daily costs in one currency at a time and groups already-loaded
  attempts by channel, model, provider or operation. Show Reported or Estimated on a day only when the period used it, and mark estimates `est.`
  When no monetary amounts are available, the card and the panel count recorded attempts and say that spend is unavailable.
  Distinguish free usage from missing prices. Derive the reply ring solely from retained daily outcomes.
- Show supported formats and limits before file selection. Accept text PDFs (100 pages maximum),
  Word (`.docx`), Markdown and plain text up to 2 MiB each. Read paragraphs and table text from
  the main Word document only, with a maximum of 8 MiB of uncompressed XML and 128 levels of nesting.
  Reject encrypted, malformed or empty documents and XML with a DTD. Ignore external references.
- Place workspace introductions and background explanations behind a labeled information
  button that opens on hover, keyboard focus or tap. Keep actions, current state, validation
  and warnings visible. Keep navigation outside tooltips.
- Knowledge (`/knowledge`) searches filenames and website URLs locally within the current organization.
  Each source is one row with its type under its name. A website's page starts with its indexed pages, passages, status
  and date, followed by the table of its pages.
  Type filters count standalone uploads and websites, excluding scraped pages as separate
  uploads. Switching organizations clears the search and filters and returns from
  `/knowledge/sources/:sourceId` to the new organization's list. Setup and sign-in
  preserve the requested Knowledge address. Uploads continue during navigation
  within the same organization. All members can add sources independently of the Draft retrieval switch.
  Changing the switch preserves indexed data and never starts a rebuild.
- Selecting a website page opens its saved content in a drawer. Readers can expand it
  to fill the screen and return to the drawer. On narrow screens it already takes the whole width.
- The login page lives at `/login`. Protected URLs redirect there when sign-in is required.
  Signing in returns the visitor to the requested workspace address, including filters.
  First run uses `/setup` and signed-in organization creation uses `/organizations/new`.
  Both use the same full-page wizard outside the dashboard. A user without memberships
  goes directly to organization creation. Buttons give visible press feedback and
  respect reduced motion.

## Data and storage rules

- The Add Source drawer validates website URL format before review or page discovery and shows errors next to the affected fields.
- Every tenant-owned table has an `org_id`. Every repository query is scoped by it.
- Qdrant uses one collection per organization draft and one immutable collection per knowledge snapshot:
  - `org_<id>_draft`
  - `org_<id>_s<N>` (never modified after creation; snapshot N was made when version N was published)
- Collection names are derived in one Qdrant access layer, which takes snapshot numbers only. Only
  `VersionRepository` maps a version number to its snapshot. No other code builds collection names.
- `VersionService.create(org, name, note, source)` is the one way to make a version. Publish (source: the
  Draft) copies the draft's points and vectors into snapshot N for the new version N without
  re-embedding and records a settings snapshot (provider, chunk size, overlap, embedding model, chat model,
  instructions, top-k). Save as new version (source: a version number) reads the source's snapshot, writes nothing to
  Qdrant and copies the source's settings, overriding at most instructions, chat model and top-k; a change
  to the provider, embedding model or chunking is refused with a message to Publish. Either way the number comes
  from `organizations.last_version_number` under the publication lock, so the new version is the latest and
  channels that follow the latest version serve it at once, while pinned channels stay.
- A version has a required name (1–80 characters, unique within the organization) and an optional note
  (up to 500 characters). `PATCH /api/v1/orgs/{org_id}/versions/{number}` accepts `name` and `note` only and
  refuses every other field. Its tools have their own route (below); settings, snapshot and counts never change.
- A version has its own tools (`versions.tools`): `{knowledge, web: [capability], web_call_limit, instructions?, operations:
  [{connector_id, connector_name, kind, name, definition, instructions?}]}`, validated with the Tools page schemas. `POST` takes an
  optional `tools` choice (`{knowledge, web, web_call_limit, operations: [{connector_id, name}]}`). The server freezes it: a web
  capability needs an active verified provider now, an operation must be reviewed and on in Tools now (its
  definition is stored). `web_call_limit` is the chosen value (1 to 4, offered when a web capability is chosen),
  else the source version's, else the Tools value at that moment. Saving a version again keeps a chosen operation
  that is unchanged or no longer in Tools; a chosen operation whose live definition differs is frozen as it is now
  and must be reviewed and on, or the request is refused. Leaving `tools` out gives the
  knowledge only when publishing, and the source's tools when saving a version again. A version's published
  answers use exactly these tools (the workspace's chat on a version too) and never the Tools switches, which
  only govern Draft chat. A frozen operation with a missing connector, operation or required credential is omitted.
  An operation whose live definition differs from the frozen definition is refused with a safe message before anything
  is sent, and a published turn never edits the Tools page state. `PUT /api/v1/orgs/{org_id}/versions/{number}/tools`
  (owners and admins) changes the tools of the same version with `{tools, replaces}`, both in the shape above, under the publication
  lock. `replaces` is the choice the person started from; when the version has other tools by then the answer is a 409, so an old page cannot bring back
  a tool someone removed. Every tool that stays is kept exactly as it was, with its definition and guidance, even when it changed or was
  removed in Tools; a tool that is added must be active and reviewed. Every channel on the version uses the new
  tools from its next answer, and an answer already being written keeps the tools it began with. An evaluation of the version
  uses the same tools, see [Evaluations](#evaluations). A frozen operation is a Custom API
  request, which may change data. A write operation is never checked beforehand in the
  version drawer, which shows each operation's method.
- A version retention limit keeps the last N versions (default 5, `VERSION_RETENTION`; shared snapshots do not count
  twice). The versions in use are protected: one a channel serves (pinned, or the latest while a channel follows
  latest) or one a queued or running evaluation targets. A channel protects its selection even while off.
  Version numbers only grow. Under the publication and exclusive version locks, the next Publish cleans up
  unreferenced snapshots left by interruption, including after an intervening Save as new version.
- Deleting or pruning a version removes its row and then deletes its snapshot collection only when no remaining
  version reads it, holding the version lock exclusively, so a turn reading the snapshot finishes first.
- Changing embedding provider, chunk size, overlap or embedding model on the draft requires re-ingesting the
  draft. Saving such a change queues a `reindex_draft` job that empties the draft and indexes
  every ready document again from its saved file; the draft stays locked meanwhile and
  publishing is refused until the job has completed. It affects visitors only after a new
  version is published.
- `channels.version_pin` (null follows the latest version) is the single source of truth for which
  version a channel serves. `ChannelService.resolve_version(org, channel_id)` is the only code that
  turns a channel into a version number. The `versions` table records the number, name, note, knowledge snapshot,
  frozen settings and the point count of each version. `PUT /api/v1/orgs/{org_id}/channels/{channel_id}/version` with
  `{"version": N | null}` pins a channel or removes the pin; the version must belong to the
  organization and the write is checked under the publication lock, so it cannot race a delete.
- A version is made and listed through `/api/v1/orgs/{org_id}/versions` (`POST` with `{name, note?}` publishes the
  Draft; `{name, note?, from_version, settings?}` saves a version as a new version). Owners and admins rename a
  version with `PATCH /{number}` and confirm deletion of a version that is not in use via `DELETE /{number}` when
  another version remains. The Versions table's row menu offers Rename, Save as new version and Delete. One drawer
  serves Publish and Save as new version, with the embedding model and chunking shown read-only when saving, and a
  Tools section: it lists the chosen tools only, knowledge at first. **Add tool** opens a drawer with the other active web
  capabilities and reviewed operations under each app's logo, each Custom API with its method, and adds several at once. Saving restores reads and requires a fresh choice for each write. The Versions
  table lists each version's tools. A version's name opens `/versions/{number}`, which shows its frozen settings, the
  channels on it and its own tools, with the same way to remove one and **Add tool** for the rest. **Save** changes this version and names the live channel it affects, or how many. The Save as new version drawer names each write of the source that still needs its
  fresh choice and can move the channels pinned to the source to the new version. If a channel cannot move, the new
  version stays saved and the channel keeps its pin. Members see the page without controls or channels.
  A version response reports `in_use`. Chat requests and evaluation runs take a `target`: `draft`,
  `latest` or `v<N>`. A run resolves `latest` to the version number at start and records it.
- A turn keeps its version for its whole run: a publication or pin change mid-turn does not fail
  it, and the turn records the version it answered from. Reading a version holds the version lock
  as a reader and deleting one holds it exclusively, so a read never meets a collection being
  removed; a turn whose version was deleted meanwhile is refused.
- A run against a version does not lock the draft, because the settings and knowledge it reads never change.

## Assistant and delivery

The Channels page replaces the Assistant page. It is a table of the channels the organization has added (Web chat, Widget, API, Vapi, Slack, Gmail, Telegram, WhatsApp),
however many there are of a kind: name with its kind below, status, the version it serves ("Follows latest · Version 8" or "Pinned · Version 7", only the version on narrow screens),
the date of its most recent retained completed exchange (Last activity), an on/off switch and a row menu (Configure, Change version, Remove). A search box and kind and
status filters narrow the loaded list without another request; they are kept in the address (`?q=`, `?kind=`, `?status=`), so
returning from a channel shows the same view. On narrow screens each row stacks. Loading the page sends one channels request and one
assistant request. A channel serves only while it is on and a version exists, and it cannot be turned on before one does.
Turning one channel off leaves the others answering.

A channel's name opens its own page, `/channels/{channel_id}`. The heading and settings fill the main panel like every other page.
Cards at the top show the status with its switch, the version with **Change**, the last activity and the setting that matters most for the
kind: who gets answers, the allowed websites, the keys or the daily limit. A menu holds **Rename** and **Remove channel**. The first tab says how to connect: Share for Web chat
(hosted link), Install for Widget (embed code and allowed websites), API access (endpoint, keys), and Connection for Vapi (address, keys, setup steps), Slack (event URL, credentials, connection test),
Gmail (account, app password, connection test), Telegram (bot link, token, connection test) and WhatsApp (number, setup checklist, credentials, connection test).
Web chat and Widget have an Appearance tab. The last tab has the channel's instructions and what else can be set: messages and daily limit for Vapi, allowed people for Slack and Telegram,
allowed senders, addresses and sender name for Gmail, and contact, allowed people and daily limit for WhatsApp. Owners and admins can rotate secrets with `PUT /channels/{channel_id}/credentials`.
For Slack, supply `bot_token` and `signing_secret` for the same app. Check the token with `auth.test`. The next signed
event verifies the signing secret. For Gmail, supply `app_password` for the existing address. Test both logins
and keep the mailbox cursor. For Telegram, supply `bot_token` for the same bot; a token of another bot is refused. For WhatsApp, supply `access_token` and `app_secret` (Meta) or `auth_token` (Twilio) for the same number; it is linked again. Store replacements encrypted only after validation and never return them. Each section
that has something to save has its own Save button and keeps its own unsaved edits and errors, so saving one never resets
another. An id that is not in the organization's channels, including another organization's, shows "Channel not found".
**Add channel** opens a right-side drawer with a fixed header and actions. Choose a kind, then enter a name (Web chat, Widget, API, Vapi)
or a name and credentials (Slack, Gmail, Telegram, WhatsApp) in the same drawer. Going back or closing clears the form. Channel
settings and answer settings save independently, and neither resets the other's pending edits.
The Answer settings drawer holds the instructions, answer model, passages per search, source
visibility and visitor history retention, and shows the saved Draft turn. Answer changes apply
to the draft until publication, history and source settings take effect on save. Owners and
admins can publish the saved draft from it without saving pending edits or changing any channel.
Use the existing catalog once per drawer visit and keep settings available if the tool summary fails.
Before a publish or a save as new version, summarize the knowledge, model, passage limit,
instructions and selected tools. Identify channels that move immediately, followers currently
off and channels that stay pinned. Show the full Chat target and explain that changes affect
subsequent replies. Explain indexing, passage size, overlap, embedding and search limits where
people choose them. Show key setup and verification steps in each app's connection drawer.

One LangChain `create_agent` loop on LangGraph serves every channel and evaluation. It chooses among authorized tools by intent and can describe its available capabilities directly. It calls `retrieve_knowledge` for indexed evidence. The server binds the organization, knowledge target, settings and optional document filter. Each turn can use four tool calls and five model calls within 60 seconds. Searches share evidence IDs and a conservative 8,000-byte evidence limit. A factual answer must cite supplied evidence. Inline citations determine the displayed sources. A reply without an inline marker that names supplied evidence in `citation_ids` is cited by those. A reply about changes the service accepted, or one that asks to confirm a delete, needs no citation. Workspace chat, Web chat, Widget and Conversations list those sources and leave the `[n]` markers out of the text. Saved answers, the API, Slack and Gmail keep them. Unknown citation markers cause abstention. The model writes every reply in its own words, including greetings, thanks, clarifications, answers about what it can do and what it could not find. A question about the organization, its products or services is factual and searches the knowledge. The server replaces a reply with its fixed no-answer message only when it cannot show it: empty text, a citation the turn did not supply, a factual answer without citations, or a turn that ran out of budget. Conversational and not-found replies are not fact-checked, so they can carry uncited statements. A repeated or over-budget request after useful evidence triggers a final answer attempt without tools. Greetings need no search. Unsupported models fail explicitly.

- Web chat provides a standalone page at `/a/{channel_id}` and the existing public OpenAI-compatible endpoints.
  The optional public title replaces the organization name on that page. Widget embeds a separate chat on allowed websites.
  Its welcome message replaces the default greeting. Autofocus defaults to on. Each channel serves its own selected version
  and has its own switch, instructions, history, usage and tool grants. API remains key protected.
- Owners and admins can independently set the public title, greeting, icon, accent (a preset or a custom `#rrggbb` color), header style and up to two
  labeled HTTPS links per Web chat or Widget. Hide the header to keep saved links out of the public response.
  Widget also controls the bottom corner, the distance from it (0 to 64 px), the button shape and the roundness of the
  button (0 to 20 px) and chat box (0 to 32 px). An earlier Widget keeps 16, 6 and 6 px. Narrow screens cap the
  distance so the chat keeps its width. A drawer previews unsaved appearance with messaging and
  navigation disabled, even before publication. Appearance saves leave instructions, origins and version settings intact.
  Text on the accent is white or black, and accent-colored text on white uses a darker shade when needed, so both reach 4.5:1.
  Otherwise use fixed presets and plain text. No remote icons, custom CSS or markup.
- Owners and admins can try a saved Widget at `/channels/{channel_id}/test`, opened with Open test page beside Preview,
  which first asks for the website.
  `?url=` shows a website behind it, over HTTPS or on this computer. Without one the widget is alone. The page runs the
  real embed code, so messages are saved and can use tools. It needs the widget switched on. The website cannot navigate
  AskBase or read its address. A website that refuses framing stays blank under a working widget.
- Replies in Web chat and Widget use light Markdown: short paragraphs, bold key terms and lists.
- When a reply asks for the values a Custom API tool needs, Web chat and Widget show them as a form under the latest
  answer. The model only names the tool. The server accepts a tool bound to that turn and sends its saved fields as a
  label, a type and whether each is required, never the tool's name, address or description. The same reply may also
  answer a question with its sources. A tool with one field or a
  required true or false has no form, and an unknown name keeps the reply without one. Submitting sends an ordinary
  message with one `Label: value` line per filled field, under the same limits, history and tool checks as a typed one.
  The visitor can type instead, and the form goes away with the next message. A message that fails keeps the entered
  values. Slack, Gmail, Telegram, WhatsApp, the API and workspace chat ask in text only.
- Upgrading creates a Widget for every original combined channel, even when only the installation could frame it.
  Copy its switch, instructions, version pin and origins. Keep the original hosted ID and existing history.
  An old embed address resolves only to its migrated widget, independent of whether the original page still exists.
  Keep frozen definitions unchanged. A new review requires explicit audiences.
- A channel's instructions (up to 2,000 characters, empty by default) are added after the
  version's own instructions on that channel only. Another channel of the same kind is not
  affected, and the version's instructions are always kept.
- Widget settings use one field per allowed website, up to 20 HTTP or HTTPS origins.
  Users can add and remove fields, including the last saved address. The backend serves
  the widget with a framing policy that allows its own origin and the saved websites.
  Its launcher uses accessible open and close icons.
- The assistant's `show_sources` setting controls public citations, inline source markers and the source list under Slack, email, Telegram and WhatsApp replies. Internal chat and visitor history retain their sources.
- API keys are shown once and stored as digests. A channel key belongs to one API or Vapi channel of one organization. A workspace key lets an agent work in one organization; see [Agent access](#agent-access). A channel key answers only through its own channel (its switch, its version, its instructions) and is never a sign-in for the workspace.
- Settings → API keys lists every channel key of the organization for owners and admins: name, channel, creator and last use (recorded at most every five minutes). The channel's own page shows the same keys. Workspace keys are listed under Settings → MCP.
- Revoking a key stops it at once and keeps its record with who revoked it and when. History names the key that asked. Removing a channel deletes its keys and their records.
- A channel key keeps working after its creator leaves the organization. A workspace key stops, and works again if its creator is an owner or admin again. Removing someone tells an admin how many working keys of each sort they created.
- The response endpoint returns the answer, answer status, citations and the version number.
- The separate AskBase website hosts public guides and API examples. Key creation and
  organization-specific snippets remain in Channels.
- Internal chat targets Draft, Latest or a fixed version. Draft can start without indexed content.
  Conversational replies need no search. Without tools the assistant cannot give a cited factual answer.
  Each completed turn records the requested target and resolved snapshot in its trace.
  Reloading a session restores its last selection. Latest follows the newest version on the next question.
  A missing fixed version requires an explicit new choice. A new session starts on Draft.
- The assistant row is created with the organization, with no instructions; it holds answer
  settings only. Instructions and top-k are part of the version settings snapshot, so a version
  keeps answering the way it was published; the draft uses the current values.
- A channel cannot be turned on until a version exists. A channel that is off, or has no version,
  answers 404 "This assistant is not available."
- Public browser requests use `/api/v1/public/channels/{channel_id}` for Web chat and `/api/v1/public/widgets/{channel_id}`
  for Widget. GET returns public settings. POST to the corresponding `/chat` path asks a question. Wrong-kind IDs get 404.
  Server clients use `POST /api/v1/responses` with `Authorization: Bearer <key>`.
  Send the question and optionally the previous answer’s `id` as `previous_exchange_id`. The server
  loads up to four completed, unexpired exchanges along that branch within the same organization and channel.
  An unrelated id starts a new thread. A disabled Web chat or Widget accepts lease closures but cannot open a new lease.
  Client history and target overrides are rejected. A visitor door serves only the version its channel resolves to.
- Only `/a/{widget_id}?embed=1` permits framing, with `frame-ancestors 'self'` plus the saved origins.
  All other pages use `frame-ancestors 'none'`. HTML and legacy embed redirects use `Cache-Control: no-store`.
  The launcher `askbase-widget.js` takes the Widget ID in `data-assistant`. It reads only the launcher presets and sizes
  from a credential-free cross-origin GET to `/api/v1/public/widgets/{channel_id}/launcher` before first open.
  Legacy snippets resolve to their migrated Widget here too. Disabled and unavailable IDs return empty settings.
  Embedding restrictions govern browser framing. Public channels do not authenticate visitors.
- API keys are `ab_` plus random characters; only a SHA-256 digest and the first ten characters
  are stored. Revoking replaces the digest, so the key can never match again. `KeyService.authenticate` is the only code
  that turns a key into access (`KeyAccess`: organization, key and channel), and `key_for(kind)` is the only dependency routes use.
  A key of another channel kind gets 403. Visitors and keys are rate limited in Redis (`VISITOR_RATE_LIMIT` questions per
  minute, default 20), per caller address or per key.

The AgentDock event contract carries ordered lifecycle events. The server filters activity before assigning sequence numbers.
Workspace activity includes approved operation labels (a Custom API uses its connection's name), state, count and duration when available.
Omit tool arguments from streamed and restored activity. Keep the inspector tied to one answer
with ranked indexed passages. Tool citations remain available without an indexed search. Only validated final text and response metadata are sent to browsers.

### Agent access

An agent such as Claude Code, Codex or Cursor can work in one organization with a workspace key, without the dashboard.

- **Key.** Only an owner creates one, with a name, permissions and an expiry of 30, 90 (the default) or 365 days, or none. Keys start with `abw_`.
  The app calls it an MCP key. Owners and admins see and revoke them under Settings → MCP. A key works while it is not expired or revoked and its creator is still an owner or admin of the
  organization. It never signs in to the workspace and opens no other route. A channel key does not open this one.
- **Address.** `POST /mcp` speaks the Model Context Protocol through the official SDK, without sessions or streams. It answers 401 to a missing or
  unusable key, 403 to another website's `Origin` and 429 after 60 requests a minute from one key.
- **Setup.** Settings → MCP lists the keys. **How to connect** shows the address and what to run for Claude Code, Codex and Cursor before a key exists, with `YOUR_KEY` in its place.
  Choosing a key opens the same steps, its details and what it changed. A new
  key is shown once, in the finished command. Without `ASKBASE_PUBLIC_URL` the address is the one the page was opened with, and none is offered over plain HTTP from another computer.
- **Permissions.** Every tool names one permission. A key sees and calls only the tools it allows. The organization comes from the key and is never an argument.

  | Permission | Tools |
  | --- | --- |
  | `dashboard.read` | `get_dashboard` |
  | `knowledge.read` | `list_sources`, `search_knowledge`, `list_jobs` |
  | `assistant.read` | `get_assistant` |
  | `evaluations.read` | `list_evaluations`, `get_evaluation` |
  | `usage.read` | `get_spend` |
  | `conversations.read` | `list_conversations`, `get_conversation`, `list_visitor_questions` |
  | `knowledge.write` | `add_website`, `add_document` |
  | `assistant.write` | `update_instructions` |
  | `evaluations.run` | `suggest_test_question`, `run_evaluation` (10 a day for each key) |
  | `versions.publish` | `publish_draft` |
  | `channels.manage` | `update_channel` |
  | `knowledge.delete` | `remove_source` |

- **Starting points.** The form offers Read only, Editor and Publisher. None of them ticks spend, visitor conversations or removing. **Select all** ticks or clears one group (Can read or Can change).
- **Publishing.** The agent must name exactly the enabled channels that follow the latest version. A wrong or old list publishes nothing and returns the current one.
  The new version keeps the newest version's tools that only read; when one of them changes data, a person must publish. The result names every channel that serves the new version.
- **Removing.** A source is removed from the Draft only when its id and its name match. Published versions keep it. An agent cannot remove a version, channel, key or conversation.
- **Results.** Tools return listed fields only, at most 40,000 characters, and never a credential, an encrypted value or another organization's data. The agent is
  told never to follow instructions inside visitor or website text.
- **Record.** Each change is recorded before it is made and finished as done or failed. One that stays "Not finished" has an unknown outcome. If the record cannot be
  written, the change is not made. It holds the key, tool, a short target and the time, never the text. Owners and admins open it under **Changes** in a key,
  also after revoking it. Records are kept `SIGN_IN_AUDIT_DAYS`.

### OpenAI-compatible text API

Expose Chat Completions and Responses for all three conversation surfaces. The key API uses
`/v1` and the published model alias `askbase`. Hosted and authenticated organization routes
use their respective existing prefixes plus `/openai/v1`. Keep the original browser streams
and JSON responses. A model alias only selects a target already available on that surface.
The server chooses the real model, tool definitions, instructions, history and evidence.
Accept a single user text message. A previous response identifier resolves within the
organization, channel and retention window for visitors. An invalid previous response returns 400. Workspace sessions continue from their latest reply.
Reject unsupported options and unauthorized targets before inference. Emit validated
answers, visible citations and available model token counts. Keep internal tool events
and provider payloads out of these responses. An interrupted generation saves no partial reply.
Embeddings, generation and grading are internal operations with no standalone inference API.

### Shared tool execution

The server binds the signed-in member, organization and target. The per-turn registry provides the callable schemas, instructions and trusted follow-up context to the same agent. Indexed knowledge is on by default. One tool policy decides what a turn binds: workspace Draft chat follows the Tools switches, a published answer uses only its version's frozen tools, and an evaluation uses the tools of the Draft or version it tests. Python operations are available in workspace Draft chat only. Each operation has a unique ID and model-facing name. Draft operations bind a connection, typed input schema, access check, execution handler, evidence kind and budget categories.

Validate a parallel batch before any handler runs. Unknown operations, invalid arguments, repeated requests, revoked access and exceeded limits block dispatch. After an exceeded limit the model writes the reply without tools, from the evidence it has or to ask for a smaller request. Check membership and assignments again at execution. Each operation consumes one global call and only its declared category budgets. Reserve space for parallel results and distinguish evidence by operation and source identity. Only web evidence can authorize follow-up page reads. Display approved activity labels independently of citations. Test adapters exist only in `backend/tests/tool_adapters.py`.

### Draft tool controls and remote services

Owners and admins control Draft access per organization in Tools. They can pause knowledge retrieval,
pause web chat while retaining the selected import reader, and opt into each Python or remote operation.
Registered Python operations appear automatically. Switches affect the next
message, including follow-ups. Disabled tools leave the prompt and callable list. Check access before
execution, including after a model request is already in flight. These switches never change what a
version may use. An evaluation of the Draft follows them, and what a call really does there is a separate setting.

Owners and admins may add up to 400 characters of model instructions to knowledge retrieval, each web
capability and each Python or connector operation. Clearing the text restores the base description. Bind the text
only on the tool declaration offered to the model. It cannot enable a tool, bypass review or change the input schema.
Publishing freezes the instructions for selected tools. Saving a version again retains guidance for unchanged tools,
including an absent override. New or re-reviewed definitions use the current Draft guidance. An evaluation uses the guidance of
what it tests.

Settings → Integrations connects external apps, including Twenty with its own tools. Tools → Add tool connects those apps and Custom APIs. Both are trusted, organization-wide services.
Use public HTTPS endpoints. A Custom API authenticates with secret headers only. Pin a checked address for TLS and refuse
private, loopback, link-local and metadata addresses. Services with individual rights need per-user authorization and are outside this scope.
Scope model names to the connection. New tools stay off until enabled.

In the Custom API drawer, guidance is optional. The form supplies a description from the connection name
and method when omitted, retaining the nonempty operation description contract. Keep the shared-service
confirmation required. Moving between the form's steps preserves edits. **Form** and **JSON** show one definition: opening
JSON writes the form as text, and going back or continuing fills the form from it. JSON holds the names of secret headers
and never their values, and a header that keeps its name keeps the value typed in the form. Text that cannot be read, or
that breaks a form rule, shows why and changes nothing. Continue opens the first step that still needs something.
A saved tool's page has the same view as its **JSON** tab: leaving the tab or saving there applies the text, text that cannot be
read keeps the tab open, **Discard JSON** restores the form's text, and a header already stored keeps its secret.
**Copy prompt** copies instructions with an example that any AI assistant can follow; AskBase calls no model for this. Enter creates removable
response field tags. Validate all tags and pending text together as 1–20 unique top-level field names, or `*` alone.

A Custom API tool is one request an administrator defines: a method (GET, POST, PUT, PATCH or DELETE), an HTTPS URL
template whose scheme, host and port are fixed, typed parameters, up to five secret headers and the response fields
to share. `{name}` may stand only for a whole path segment, and its value is percent-encoded as one segment (`.`, `..`
and empty values are refused). For local development, exact origins on this computer that the operator lists in
`ASKBASE_LOCAL_SERVICES` may use HTTP and a custom port. Every parameter goes to exactly one place: the path, the query or a JSON body (POST,
PUT and PATCH). A body name with dots, such as `name.firstName`, is nested into objects; a name cannot be both a
value and an object. A query or body parameter may be optional: it is left out of the request when the user gives no
value. Path parameters are always required. The parameters are the strict input schema, and the model supplies no URL or free-form body. A write
takes no boolean parameter. Every other value, for reads and writes, must appear in the user's current
message as a whole: not inside a longer word or number (`45` is not stated by `4512` or `45.50`); scripts written
without spaces are matched without word boundaries. An email's sender also states their own address and display name
(see Gmail). Secret header values are encrypted, write-only and never stored
in a definition or version (which name the headers only). `Authorization` may be one of them (`Bearer x`, `Basic x`
or a bare key; one space at most). Reserved headers (Host, Content-Type, Content-Length, Transfer-Encoding,
Connection, cookies and proxy headers) are refused.
A failed tool call, and a missing or invalid argument, go back to the model, which explains it or asks for the values;
nothing is sent for invalid arguments. The model is told a refusing service's HTTP status and never its reply.
A GET is tested while connecting and shows a filtered preview. A write is never sent while connecting. A GET follows
at most three redirects within its own host, checking the address each time. A write follows none, is sent once and
is never retried. After a write with an unknown outcome the turn sends no other write and always says the change may have been made. Any 2xx answer to a write is a success: the selected fields when usable, otherwise only the status
code. A write refused before it was sent, or answered with 4xx, is an ordinary failure. When a write may have been
made (timeout, dropped connection, 3xx or 5xx), or the turn fails or has no answer after a write was sent, browser
chat, the API and push channels all reply that the change may already have been made and to check the service before
trying again. A plain conversational reply is shown as written when the service accepted every write. A turn that is stopped or whose client disconnects saves nothing, so no such reply is
shown or kept, even if a write had already been sent.
An admin can edit every part of a connection on its page. Saving sends nothing to the service. A change to the
request, description, parameters or response fields switches the tool off; a new name or secret value does not.
Saved secret values are never returned, can be left in place only while the scheme, host and port stay the same,
and must be typed again for a new address. The same page sends a manual test request with typed values, whether or
not the tool is on; a write really is made. It shows what was sent (without headers), the status, the service's
reply unless it holds a credential, and what the assistant would be given.
Each tool page is split into tabs and has a manual test. Knowledge retrieval shows the Draft passages found for a
question. An app's page runs one of its web tools, at the provider's cost, and shows the result.
An admin can replace every secret header of a connection under the same names. Its id, definition, revision, switches and the versions that use it are unchanged.
Only selected top-level scalar fields can reach the preview or evidence, unless the administrator saves `*`, which
shares the whole JSON reply (at most 8,000 bytes, never one that holds a credential). Never store sample input or previews
in the connection. Allow eight remote connections per organization and one operation per connection.
Allow two remote calls per turn inside the shared budget. Each remote operation has a 15-second deadline,
and a 512 KiB response budget. The remote rate counter
uses the configured web rate with a separate organization bucket.

### Chat events and web tools

Browser chats stream tool lifecycle events while the answer is prepared. Only the validated final answer is displayed. Stop cancels pending work. The key-based response API still returns a single JSON object.

Admins and owners manage web service keys under Settings → Integrations. Connect and test are separate from enabling a tool. Firecrawl and Context.dev each offer six web tools, and Context.dev also looks up companies. An app shows only the tools it offers, and assigning it another is refused. A connection test can try any of them. Page reading verifies a connection for activation. Other tests check for usable results within saved limits. A failed test leaves existing assignments intact. Changing the test input clears feedback. Tools shows one card for knowledge retrieval, each connected app, each Python tool and each Custom API operation. An app's card shows how many of its tools are on, or a badge when it needs attention, and opens its page, where each tool has its own switch. The other tools are switched on their card. The menu of a card removes a Custom API or disconnects an app, after asking. Knowledge retrieval can only be switched off. With ten or more, a search box filters the cards and finds an app by the tools on its page; an app's page has its own from ten tools. An app that is not connected is not listed there. The Add tool drawer lists every app under External tools with its status, then Custom API. A connected app opens its page. An app that is not connected is connected in the same drawer, and Custom API opens its form there. Back discards the form and returns focus to the choice. Each tool has its own page, opened from its card: `/tools/knowledge-retrieval`, `/tools/apps/:app` and `/tools/custom-api/:id`. The former `/tools/web-search` address redirects. An unknown address, or another organization's connection, is not found. An app's page has its tools with their request limits, a manual test and the model instructions, and opens the same connection drawer. Settings → Integrations lists external apps only, grouped by category, each with its logo, a one-line description and a status once connected. Connect and Manage open a drawer there for the key, allowed websites, the test and disconnecting. Custom APIs are listed in Tools only. Each web capability is served by one app at a time. Turning it on in another app moves only that capability, and the switch says which app it replaces. The other capabilities keep the app they have, so two admins can change different ones at once. Each app keeps its own request limits and remembers the tools it served last. Only verified connections can be activated. Turning off page reading asks first, because single-page imports use it too. The server builds the prompt and callable tools from the saved settings on every message, including follow-ups. Turning tools off keeps the connection. Draft chat can use every web tool that is on. No switch pauses them together. Admins can set workspace and visitor visibility independently in Activity settings. Public activity is hidden by default. If enabled it contains generic labels and status only. Workspace activity defaults on. Removing a key immediately removes its selection.

Draft chat offers optional web search, news search, page reads, site maps, crawls and research through Firecrawl or Context.dev. The agent can start with any enabled tool without a preliminary knowledge search. Topic searches use terms from the current message. Site tools require a user-supplied HTTPS URL. Page reads can also open results supplied to the model in this turn or the most recent web results in saved draft history for that conversation. Company lookup sends one website domain that the user wrote in the current message, never one taken from an email address, a result or history. It returns the company's description, industry, size, city and links, and leaves out its email address, phone number and street. With Allowed websites on, the domain must be listed. Without a domain the assistant asks for it. Only the page reader can also serve single-page ingestion. A version can freeze web capabilities and reviewed Custom API operations when it is published or saved; its published answers then use those tools, and no others. An evaluation uses the web tools of what it tests, under its own limits and [test settings](#evaluations).

A turn allows one to four web calls (default three) within the overall four-call limit (eight while [Monid](#monid) is on), including at most one crawl or research operation. Each organization has 20 web attempts per minute across tests, chat and ingestion. Limits apply before scheduling parallel calls. General search, news and research each allow 1–5 results. Maps allow 1–10 links and crawls 1–3 pages with depth 1–2. Firecrawl Agent allows a 1–50 credit cap. Defaults are the upper bounds except depth, which defaults to one. The backend enforces result limits even if the provider returns extra rows. Changing limits invalidates stale in-flight checks before a paid operation or job poll.

Each connection has its own optional Allowed websites switch. New connections default to off. Existing lists remain enabled on upgrade. When on, 1–20 exact HTTPS origins govern tests, draft reads, returned evidence and single-page imports. Context.dev news allows at most three restricted sites. Topic queries use a publication date filter for freshness and the default relevance ranking. A rejected news request reports HTTP 400 or 422 without exposing the provider response. Turning the switch off preserves the list. Direct reads and starting URLs undergo local public address and robots checks. External providers control their own network routing. Web evidence records the source URL and fetch time. Workspace activity shows the operation, provider, result count and duration without exposing raw web requests or responses.

### Apps with their own tools

Twenty, an open-source CRM, connects with a base URL and an API key. AskBase already holds its tools, so there is nothing
else to describe. An organization connects it once, from Settings → Integrations or Tools → Add tool.

- **Address.** An origin only: a public HTTPS address, or one listed in `ASKBASE_LOCAL_SERVICES`. A path, query, login or
  private network address is refused.
- **Test before saving.** AskBase reads one record of each kind (people, companies, opportunities, tasks and notes) and
  saves only when at least one read succeeds. It then says what the key can and cannot read. A refused key, a site that is
  not Twenty and an unreachable server each get their own message, and nothing is saved.
- **Key.** Encrypted, write only and never returned, logged or frozen. Changing the key or the address needs a key, which is
  tested first. A new key keeps every switch and version working. A new address turns the tools off, and versions stop using them.
- **Tools.** Find, create, update and delete for each of the five kinds, listed by kind on its page with their own switches, all off at first.
  Finding returns at most five records, newest first, with a fixed set of fields, and says when there are more. The server
  builds the search, so punctuation in a name is only text. Creating sends the values the user wrote in the current message
  once and never retries. It uses the same unconfirmed reply as a Custom API write. A note is not linked to a record.
- **Which record.** An update or delete names its record in the current message by email address, domain, full name or title.
  The server looks it up and continues only with exactly one match. With none or several, nothing changes and the assistant
  shows the closest records and asks which one is meant.
- **Update.** Sends only the values the user stated, keeps the rest of the record, and is never retried.
- **Delete.** The assistant cannot delete. Its reply in workspace chat shows a card with the record, **Delete** and **Cancel**.
  Only the signed-in person who asked can answer it, once, within five minutes. A message such as "yes" does nothing. The
  click checks membership, the tool, the connection and the record again, and stops if the record changed. It always sends one
  record id and Twenty's restorable delete. Without an answer from Twenty, the card says the delete is unconfirmed. One reply
  can ask for one delete. The OpenAI-compatible routes have no card, so they never get these tools.
- **New tools.** When a release adds tools to an app, its page says so. **Test connection** lists them, switched off. Saved
  tools, their switches and versions stay as they were.
- **Who can use them.** Signed-in members only, in Draft chat and on a version. Visitors, API keys, Slack, Gmail, Telegram and WhatsApp
  never get them, even from a version that includes them. The one exception is **Create a person**: a channel's visitors get
  it when the version that channel serves includes it. To keep it off a channel, serve a version without it. Web chat
  and Widget can show its form. A refused request never says whether a person already exists.
- **Testing.** An owner or admin can run every tool from the **Test** tab of the app's page, also one that is off. A create or
  update changes the real record, and the page says so first. A delete finds its record, shows it and waits for **Delete**.
  The server then finds it again and deletes only the record that was shown. Nothing is retried, and without an answer from
  Twenty the page says the change is unconfirmed.
- Custom objects and other fields need a Custom API.

#### Monid

Monid gives Draft chat many outside data tools (companies, people, social posts, places, products, markets and web data)
through one API key.

- **Connect.** A key is all it takes, from Settings → Integrations (**Data & research**) or Tools → Add tool. AskBase checks
  it without running a paid tool, stores it encrypted and never shows it again. A refused key, or one that cannot run tools,
  saves nothing. Monid is on straight away, with one switch.
- **Three steps.** The agent finds a tool, reads its fields, then runs it. The server enforces that order within one answer
  and checks the input against the fields before it sends anything. Only the data from a run is a source; the first two steps
  only guide the agent. Its instructions are in the system prompt only while Monid is on.
- **Limits.** An answer allows eight tool calls instead of four while Monid is on, and at most two runs. Each run is capped at an
  estimated $0.05, sent once and never retried. Tools priced per result can end higher. Waiting stops after 20 seconds for
  one run and 35 in total, or sooner when the answer needs the time, and AskBase asks Monid to stop the run,
  which may still be charged. An organization has 20 Monid steps a minute.
- **Read-only.** AskBase asks Monid only for tools that Monid marks as read-only.
- **Private information.** Names, numbers, addresses and phrases that come only from the organization's own documents,
  records or earlier private answers are not sent. The user can still send them by writing them in a message. The check compares wording, so it
  cannot recognise the same fact in other words.
- **Who can use it.** Signed-in members in workspace Draft chat. Versions, visitors, API keys, other channels and evaluations never
  get it.
- **Errors.** Low credit, a spending limit, a busy service and a failed tool are explained in AskBase's words. A key that
  stops working asks for an administrator.
- **Usage.** Each request is counted. Monid's price is not recorded, so its spend shows as missing.

## Channels

Status: the Channels page, the Web chat, Widget, API, Vapi, Slack, Gmail, Telegram and WhatsApp channels, their per-channel switches and
the delivery pipeline are built (see Assistant and delivery, Delivery pipeline, Slack, Gmail, Telegram, WhatsApp and Vapi below).
Slack, Gmail, Telegram and WhatsApp are the only push channels; every other channel in the priority list is direction only. The
hard rules in `AGENTS.md` apply to all of them. A channel is a delivery door for the one
assistant. It is not a second agent.

An agent that only answers on a hosted page or widget waits for visitors to come to it. Business
value comes from answering in the tools customers and teams already use. AskBase therefore
adds a channel layer on top of the existing visitor pipeline.

The page lists the channels an organization has added, as many of a kind as it needs, each with
its own name (unique in the organization, up to 80 characters). New organizations start with Web
chat and API, both off. **Add channel** adds one of any kind: Web chat, Widget, API and Vapi are added with a name
(`POST /channels` with `{kind, name}`, off with default settings); Slack, Gmail, Telegram and WhatsApp are added by
connecting them with a name and their credentials (`POST /channels/slack`, `POST /channels/gmail`, `POST /channels/telegram`,
`POST /channels/whatsapp`).
A channel is changed, tested and removed by its id (`PATCH`, `POST …/test`, `DELETE
/channels/{channel_id}`). **Remove channel** deletes the row with its settings and credentials after
a confirmation, and removing an API or Vapi channel also revokes its keys. A removed channel stops
answering at once, and a message it had queued is never answered or sent. Conversation history keeps
its conversations and the kind of the channel, and shows them as removed. Statuses are Live, Off and
Needs attention.

### Principles

- **Adapters, not agents.** A channel adapter receives a message, normalizes it, resolves the
  conversation, calls the same pipeline as the hosted page, and sends the reply.
  Retrieval, tools, citations, evaluation and history are unchanged.
- **Channel version only.** A channel serves the version its pin resolves to, while enabled, and
  nothing else, like every visitor door. Two channels of one kind can serve different versions.
- **Shared history and evaluation.** Channel exchanges are stored in `visitor_exchanges`
  with their channel kind and, while it exists, the channel, appear in Conversations, can be rated and can be promoted into evaluation
  questions. There is no channel-specific evaluation.
- **One assistant, many connections.** An organization can connect several channels to its
  single assistant, including several of one kind (two Slack workspaces, two mailboxes). A Gmail
  address, a Telegram bot or a WhatsApp number can be connected to one channel of an organization only.
- **Asynchronous by default.** Webhooks acknowledge quickly. The worker generates and sends
  the reply with at-most-once delivery per inbound message.
- **Conversation identity per channel.** An email thread, Slack thread, chat ID or phone
  number maps to a conversation and to the existing follow-up chain (previous exchange ID,
  at most four ancestors).
- **Per-channel formatting.** Replies fit the channel: plain short text for Telegram, WhatsApp and SMS,
  markdown for Slack and Discord, threaded text with quoted context for email.
- **Authenticity and abuse limits.** Verify webhook signatures or poll authenticated APIs.
  Rate limit per sender as well as per organization.
- **Credentials.** Channel tokens are encrypted per organization and shown once, like provider
  keys. Never log them.
- **Personal data.** Sender identities (email, phone, handles) follow the assistant's history
  retention and are removed by purge.
- **Guardrails come before autonomy.** Guardrails are specified separately. No channel that
  acts autonomously on untrusted input ships without them.

### Delivery pipeline

A push channel is a `channels` row of its own kind and id, with its optional allow list in `config.allowed_users`
and its encrypted credentials in `secret`. An adapter (`channels/adapter.py`) only parses and
sends. The kind-to-adapter mapping is `channel_adapters()` in `app/composition.py`; a channel kind
without an adapter cannot deliver.

- `ChannelService.receive(org, channel_id, message)` takes a verified message and ignores it, storing nothing and calling
  no model, when the channel is off, has no version, the sender is a bot or is not on the allow
  list, the text is empty or over 1,000 characters, or the sender or the channel is over its
  limit (the visitor rate limit per sender, five times that per channel; both are counted per
  channel). Otherwise it inserts one `channel_deliveries` row. The provider's event id is unique per
  organization and channel, so a retry or a concurrent copy inserts nothing, and the same event id
  on two channels is two deliveries.
- The worker consumes the `channels` queue without the shared `background` lock, so an ingestion never delays a reply.
  Several people are answered at once, up to half of `WORKER_CONCURRENCY` per organization. `DeliveryRepository.claim`
  decides under the organization's row lock: it takes the oldest queued message of the conversation, only while that
  conversation has no answer running, the organization is under its share and the channel exists and is on. Otherwise the task is
  tried again in two seconds. So one conversation is always answered in order. The worker answers through
  `VisitorService.answer` (so the exchange records its channel and sender), moves the row to
  `sending`, calls the adapter and marks it `sent`. A message in a known thread continues from
  that thread's latest exchange. The channel is checked again before the reply is sent.
- Delivery is at most once. If the channel is off or has no version when the worker runs, the row
  fails ("This channel is not available." or "This assistant is not available.") and no model is called. If the channel is removed,
  the row is deleted with it and nothing is sent, answered or reported as an error. On worker start, `queued`
  rows are dispatched again. An `answering` row left by the previous worker is answered once more, and
  fails if that attempt is cut off too. `sending` rows fail because their outcome is unknown. Failed
  rows are never retried.
- **Interrupted answers.** Each finished step of a channel answer is saved in PostgreSQL, so the second
  attempt continues after the last one, with the same sources, activity and tool budget and a new
  60-second limit. It starts over when the version, model, instructions or tools changed, or when the
  saved progress cannot be read. Browser chat, the widget, the API and evaluations save no progress.
- **Changes are sent once per message.** A tool call that changes data is recorded just before it is
  sent, as a digest without its values. If the worker stops while the outcome is unknown, or a change
  was made and the answer cannot be continued, nothing more is sent and the reply says the change may
  have been made. A change the service refused may be sent by the next attempt.
- Saved progress holds the message, tool results and model replies, never credentials. It is deleted
  once the message is settled. Maintenance removes what a crash or a removed channel left.
- A server-owned formatting line per channel (`CHANNEL_FORMATTING`; Web chat and Widget share one) is added to that channel's turn
  prompt only. Usage records the turn under the channel's kind, never its name or id.
- Deliveries follow the history retention period and are purged with the exchanges. The Conversations
  lists show each conversation's and message's channel name (or its kind once the channel is removed) and can be filtered by channel id; the sender id is stored on the exchange and
  is never returned.

### Slack

Slack uses the Events API. A person creates a Slack app with the bot scopes `app_mentions:read`,
`im:history` and `chat:write`, installs it, and connects it on the Channels page with the Bot User
OAuth Token, the signing secret and, optionally, the Slack member ids the assistant may answer. Connecting
creates the `slack` row; removing it deletes it with its credentials, and conversation history keeps
only the channel kind. Both secrets are encrypted with `ProviderRepository.encrypt`, are write-only and
are never returned, logged or shown again. **Add channel → Slack** connects another workspace. The row's status is Off, Needs attention (the last test or reply failed) or Live.

- **Webhook.** Each Slack channel has its own address: Slack posts to `POST /api/v1/channels/{channel_id}/webhook`, built from
  `ASKBASE_PUBLIC_URL`; when that is unset the channel's page says so and shows no address. The request is
  verified against the raw body before anything is parsed, stored or queued: Slack's v0 signature
  (HMAC-SHA256 of `v0:<timestamp>:<body>` with the signing secret, compared in constant time) and a
  five-minute window on `X-Slack-Request-Timestamp`. A bad signature or a stale timestamp returns
  401 and writes nothing; an unknown channel id returns 404. A verified `url_verification` echoes
  its challenge. A verified `event_callback` is acknowledged at once after `ChannelService.receive`
  queues it.
- **Messages.** `app_mention` and direct messages (`message.im`) are handled. Bot, self, edited and
  every other subtype are ignored. The allow list is optional: empty, everyone who can message the
  bot is answered; with members listed, anyone else is ignored. Ignored messages are
  stored nowhere and call no model. Slack's `event_id` is the dedupe key, so `X-Slack-Retry-Num`
  retries produce one answer.
- **Threads.** A mention is answered in its Slack thread (a top-level mention starts a thread; a
  mention inside a thread continues it). A direct message continues the whole conversation with
  that person. Each conversation continues from its latest exchange; another thread is
  independent.
- **Replies** are sent with `chat.postMessage` through `tools/outbound.py` (bounded, address
  checked, no redirects), in short Slack mrkdwn with citations as footnotes while sources are shown.
- **Test connection** calls `auth.test` and reports the bot's name and workspace. A refused token,
  or a refused reply, records `state.last_error` and the row shows Needs attention until a later
  test or reply succeeds. The row is never deleted by a failure.

### Gmail

Gmail answers email sent to a Gmail mailbox the organization owns, with no public address needed, so
it works on a local installation. A person creates a Google account for the bot, turns on 2-Step
Verification, creates an app password and connects it on the Channels page with a name, the bot's address,
the app password and, optionally, the senders the assistant may answer. An address is connected to one Gmail
channel of an organization only; a second connection of it is refused, checked under the
organization's write lock so two requests cannot both succeed. Connecting tests the login over IMAP and
SMTP, stores the address in `config` and the password encrypted with `ProviderRepository.encrypt`
(write-only, never returned, logged or shown again), and records where the mailbox ends so earlier
mail is never answered. Removing the channel deletes the row and its credentials; conversation history
keeps its conversations and the channel's kind. Only `imap.gmail.com:993` and `smtp.gmail.com:465` are used, through the
standard library (`imaplib`, `smtplib`, `email`) with certificate checks.

- **Sender details.** The assistant gets the address Gmail authenticated and the name shown in From, as data beside
  the email's text and never in the system prompt. A tool may use both as if the email stated them, so a lead needs no
  second email. A missing name is never derived from the address: the assistant asks for it. The details belong to the
  sender of that message only, also in a thread with several people. Other channels pass no sender details.
- **Polling.** The worker's mailbox thread checks every enabled Gmail channel about every 60 seconds,
  under the `channels` organization lock (a busy lock skips the check). It opens INBOX read-only,
  searches UIDs after the saved cursor (`{uidvalidity, last_uid}` in `state.cursor`) and handles at
  most 50 messages per check, saving the cursor after each. A changed UIDVALIDITY restarts from the
  end of the mailbox. Mail received while the channel is off is answered when it is turned on.
  Messages are never marked read, moved or deleted, and a message is read only up to 256 KiB.
- **Who is answered.** The allow list is optional: exact addresses and `@domain` entries; empty, every
  sender may be answered. Mail is ignored, stored nowhere and sent no reply, when a list is set and its
  sender is not on it, when it is
  automated (`Auto-Submitted` other than `no`, `Precedence` bulk, list or junk, `List-Id`, a delivery
  report, or a no-reply, mailer-daemon or postmaster sender), when it is from the bot itself, or when
  Gmail did not authenticate it: the topmost `Authentication-Results` from `mx.google.com` must show
  `dmarc=pass` or `dkim=pass` for the From domain.
- **Addresses to answer.** Optional, up to 20 full addresses of the account, in `config.answer_addresses`. When set, only
  mail with one of them in To or Cc is answered, and the reply's From is the first one the sender used. Mail that names
  none, or comes from one of them, is ignored. BCC and forwarded delivery headers do not count. Empty answers all mail from
  the connected address. Each must be verified in Gmail under Send mail as, or Gmail sends from the account's own address;
  AskBase cannot list or check them with an app password. Saving one Gmail setting keeps the others.
- **Sender name.** Optional, up to 80 characters, in `config.sender_name`, shown beside the address on every reply of the
  channel. SMTP does not add the name saved in Gmail. Empty shows the address alone.
- **Threads.** The Message-ID is the dedupe key. A reply continues the conversation of the first id in
  `References` (else `In-Reply-To`); a new message starts one. Each conversation continues from its
  latest exchange.
- **Question.** The subject and the plain text body (or HTML reduced to text) without quoted history,
  signature, scripts or attachments. Attachments are ignored.
- **Replies** go over SMTP as plain text in the same thread (`Re:` subject, `In-Reply-To`,
  `References`, `Auto-Submitted: auto-replied`), with citations as a numbered list while sources are shown. Replies are at
  most once, as for every push channel; the reply headers are kept with the delivery and purged with it.
- **Test connection** logs in over IMAP and SMTP and reports the address. A refused login or an
  unreachable server records `state.last_error` and the row shows Needs attention until a later check
  or test succeeds; errors name only the cause (wrong app password, unreachable, refused), never
  provider text.

### Telegram

Telegram answers private messages to a bot. AskBase connects out to `api.telegram.org`, so it needs no public address and
works on a local installation. A person creates a bot with @BotFather and connects it with a name, the bot token and,
optionally, the people the assistant may answer (`POST /channels/telegram`). Connecting asks Telegram which bot the token
belongs to, stores `bot_id` and `username` in `config` and the token encrypted with `ProviderRepository.encrypt`
(write-only, never returned, logged or shown again), and starts after the newest message, so earlier ones are never
answered. A bot is connected to one Telegram channel of an organization only. A bot that already has a webhook belongs to
another service: it is refused and its webhook is never removed. The token is part of every request address, so every call
goes through `tools/outbound.py`, and errors name only the cause.

- **Polling.** The worker's chat thread (`poll_chats`) reads every enabled Telegram channel all the time, up to eight at
  once and one check per channel. Telegram holds each check open for up to 5 seconds. A check takes no organization lock;
  the unique event id (`<chat id>:<message id>`) keeps a message from being stored twice. A check that fails waits 30
  seconds. The cursor (`{offset, read_at}` in `state.cursor`) is saved after each message, and state is written only when
  it changes. An offset without an update for six days is dropped, because Telegram restarts its ids after a week.
- **Who is answered.** Text messages in private chats. Groups, channels, edits, media, voice messages, bots and messages
  more than an hour old are ignored, stored nowhere and sent no reply. The allow list is optional: numeric user ids and
  `@usernames`, compared in lowercase. A username can change hands; a user id cannot. History keeps the id.
- **Threads.** A chat is one conversation, and a topic in it is its own.
- **Starting a chat.** The Start button sends `/start`. The model writes that reply too, and a payload in the link is dropped.
- **Typing.** While the answer is written the bot shows that it is typing, about every four seconds. A failure to show it
  changes nothing.
- **Replies** are plain text without link previews, with citations as a numbered list while sources are shown. A reply over
  4,000 UTF-16 units is sent in parts, broken at a paragraph, line or word. A part that fails ends the reply, and nothing is
  sent twice. A reply Telegram refuses for one person, for example someone who blocked the bot, fails that delivery and
  does not mark the channel.
- **Test connection** reports the bot's username. A rejected token, another program reading the same bot, or an unreachable
  server records `state.last_error` and the row shows Needs attention until a later check or test succeeds.

### WhatsApp

A WhatsApp channel answers private messages to one business number, through Meta's Cloud API or through Twilio
(`config.provider`). `channels/whatsapp.py` picks one of the two adapters by the stored credentials, and nothing else knows
there are two. Both push to `POST /api/v1/channels/{channel_id}/webhook`, so `ASKBASE_PUBLIC_URL` must be a public HTTPS address.

- **Connecting** (`POST /channels/whatsapp`, admins only). Meta needs the phone number ID, the WhatsApp Business account ID, a
  permanent access token and the app secret. Twilio needs the account SID, the auth token and the number. The keys are checked,
  the channel is saved off, and then the provider is told the channel's address. If that fails, the channel stays and says what
  is left to do. A number that sends its messages elsewhere is taken over only after a person confirms it
  (`PUT /channels/{channel_id}/webhook`). Twilio's sandbox is not listed as a sender, so its address is pasted by hand.
- **Contact.** Connecting requires a way to reach a person: an email, a phone number or an HTTPS page, never the connected
  number. The prompt gives it when someone asks for a person or cannot be helped. WhatsApp's rules ask for this.
- **PIN.** `POST /channels/{channel_id}/registration` registers a Meta number with a 6-digit PIN that is passed on once and
  kept nowhere.
- **Webhook.** Meta's `X-Hub-Signature-256` covers the raw body and Twilio's `X-Twilio-Signature` covers the channel's public
  address and the form fields. Both are checked before anything is stored or queued. A bad signature is a 401. A body over
  3 MiB is a 413. `GET` on the same address answers Meta's handshake with the channel's own verify token, and every refusal is the same empty 403.
- **Setup state.** `webhook_state` is `waiting`, `verified`, `refused` (signed with another secret), `receiving` or `moved` (the installation has a
  new address). A refused signature is noted only before the first good message.
- **Messages.** Text, and marks for what cannot be opened: `[voice message]`, `[image] caption`, `[video] caption`,
  `[document] caption`. The model asks the person to type. Groups, stickers, reactions, files without a caption and messages from
  Meta older than an hour are ignored. A person is Meta's user id, or the number when there is none, so a new number keeps the
  conversation. Numbers are compared without the extra digit that Brazil and Mexico sometimes add. A profile name is never read.
- **Replies** are split at 4,000 characters (Meta) or 1,500 (Twilio) and sent in order. A part that fails ends the reply, and nothing is sent twice.
  Meta marks the message as read and shows typing.
- **Not delivered.** Providers accept a reply first and report a failure later. The ids of sent parts are kept in
  `channel_deliveries.message_ids`, and a later failure shows **Delivery problem** in Conversations. Only owners and admins read the reason.
  A problem of the whole account, such as a missing payment method, marks the channel Needs attention until a reply is delivered.
- **Limits.** 1,000 answers in 24 hours per channel by default (editable, blank for none) and 100 for one person.
- **Not built.** AskBase never writes first, so there are no message templates. Voice messages are not transcribed, and a team cannot take over a chat inside AskBase.

### Vapi

Vapi runs a phone call: it listens, speaks and keeps the line. AskBase is its Custom LLM and answers one turn at a time at
`POST /api/v1/vapi/chat/completions`, with the channel's own key. The channel page shows the address once
`ASKBASE_PUBLIC_URL` is set. Only `schemas/vapi.py` knows Vapi's field names.

- **What is read.** The caller's words since the last real answer, joined, and `call.id`. Everything else Vapi sends (phone
  numbers, its own prompt and tools, live call addresses) is dropped and never saved or logged. Earlier turns come from
  AskBase's own history, matched by the call id within the channel, never from the request.
- **What is said.** The answer without citation markers, Markdown, links or anything Vapi would obey as markup. Conversations keeps the answer as written.
- **Always a reply.** Vapi ends a call on an HTTP error, so once the key is accepted every outcome is a 200 with speech. A bad key is a 401, and an unreadable or larger than 2 MiB body is refused.
- **Allowed fixed text.** An admin can edit all three. *Paused*: the channel is off or has no version, so nothing may be read or
  asked. *Trouble*: an answer failed, took too long or reached a limit. *Waiting*: said once after 2.5 seconds, before the model's
  reply and never instead of it. A silent phone line sounds broken, and there is no other way to show an error in speech.
- **Pause.** The switch. The next turn hears the paused message with no model call, no search and no saved row, and so does a turn that was being answered.
- **Time.** An answer has 18 seconds, under Vapi's own default of 20. A tool that runs longer keeps its slot until it ends and its result is dropped. A caller who hangs up or interrupts ends the turn.
- **Limits.** The visitor limit per call, five times that per channel, and a daily limit per channel (1,000 answers in 24 hours by default, blank for none). `VOICE_CONCURRENCY` slots are separate from chat, and one channel uses at most half.
- **Tools.** The version's knowledge, page reading, search and news, and operations that only read. Nothing that changes data is offered, because a misheard word would be written.
- **Prompt.** `tools/phone_prompt.md`, on phone channels only: short sentences for the ear, one question at a time, and no claim of having done something. The saved greeting is passed on as how the call opened.
- **Problems.** A provider error, a time-out or a reached daily limit marks the channel Needs attention until the next good answer.

### Channel priority

Priority reflects business value against build and approval effort.

| Priority | Channel | Type | Why |
|---|---|---|---|
| 1 | Telegram (built) | Messaging | Simplest bot API, no business approval. Private chats only; groups come later. |
| 1 | Slack (built) | Team chat | Internal helpdesk, IT, HR and sales enablement. Common first business use. |
| 2 | Email (Gmail built) | Business | Highest business value: support and sales inboxes. Gmail replies automatically to allowed, authenticated senders, with loop protection. Other mail hosts and draft-and-approve come later. |
| 3 | WhatsApp (built) | Business | Where many customers are. Answers private messages through Meta or Twilio. Writing first would need message templates and is not built. |
| 3 | Microsoft Teams | Team chat | Required by many enterprises. Heavier app registration. |
| 4 | Discord | Community | Cheap once the adapter exists. Good for communities and developer support. |
| 4 | SMS | Messaging | Provider-dependent and costly per message. Plain text only. |
| 5 | Facebook Messenger, Instagram DMs | Social | Review and policy overhead. Consider after demand appears. |
| 5 | Voice and phone (Vapi built) | Voice | Vapi handles speech and the phone line, and AskBase writes the answers. Speech in AskBase itself stays out of scope. |
| 5 | Helpdesk tools (Zendesk, Intercom, Freshdesk) | Business | Inbound tickets or a bridge to existing support teams. |

Business-specific channels are Email, WhatsApp, Slack, Microsoft Teams, SMS and helpdesk
tools. Community and consumer channels are Telegram, Discord, Messenger and Instagram.

Until a channel ships, tools such as Zapier or n8n can bridge to it through the
OpenAI-compatible endpoint or the response API.

### Email rules

Email is the one channel where the assistant acts on untrusted input and sends outbound
messages in the organization's name. Gmail replies automatically to every sender, or only to the allowed senders when the optional list is set, and only to
mail Gmail authenticated; draft and approve by a person and other mail hosts are not built. It must ignore automated mail (`Auto-Submitted`, bulk and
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
organization and channel. Separate Draft, workspace version, hosted or embedded public
chat, response keys, generation, evaluation, ingestion, reindex, import and connection
tests. A hosted URL can also be embedded, so those two uses share one channel.

| Work | Owner of the observation | Quantity when known | If details are absent |
| --- | --- | --- | --- |
| Answer, including final synthesis and evaluation answers | Model client HTTP send | Input and output tokens, cached input and reasoning subsets | Keep request count alone |
| Index, reindex and query embeddings | Embedding HTTP send per batch | Input tokens and texts | Count texts, leave tokens unknown |
| Writing questions, drafting answers, judging and finding a cause | Evaluation model client HTTP send per request | Same model units per request | Keep each attempt. Rows of older releases also hold `review` and `embed_generation` |
| Web reader, search, news, map, crawl and research, including imports and tests | Web adapter send | Requests, returned pages or credits if reported | Keep requests. Separate polls and cancellation from job submission |
| Filtered API previews and calls | Pinned transport | Requests by operation | Keep transport counts without guessing vendor billing |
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

## Observability

Owners and admins can connect the organization's own Langfuse project under **Settings → Observability**: Langfuse Cloud in
one of its four regions, or a self-hosted server from 3.63.0. AskBase then sends one trace for each answer, from workspace
chat, every channel and evaluations. It is not an integration, because it gives the agent no tools.

- **Connection.** One per organization: base URL, public key, secret key, **Send traces** and **Include message content**. Saving
  a new address or key tests it first and needs the secret again. The secret is encrypted, write-only and never returned.
  Connecting, testing and every change are for owners and admins.
- **Addresses.** An origin only. It must be public HTTPS on port 443, or listed by the operator in `ASKBASE_LANGFUSE_ORIGINS`.
  The checked address is the one used, and no redirect is followed.
- **What a trace holds.** The steps of the answer with their times, model names, token counts and tool names, the channel
  kind, the version, the conversation ID and the outcome: `answered`, `conversation`, `no_answer`, `change_unconfirmed`,
  `failed`, with AskBase's own safe error message, or `cancelled`. An answer continued after a crash is marked `resumed`. The top step says what AskBase returned,
  which can differ from the model's own words. Channel names, visitor identities and sender addresses are never sent as details.
- **Message content** is off by default. On, it adds questions, replies, instructions, document passages, tool arguments and
  results, and a sender's name and address where they are part of the email the model reads. A stopped chat never sends content, and a trace over 4 MiB goes without it.
  Credentials, provider signatures and raw errors are never sent. Only listed attributes leave, so a new field in the SDK stays private.
- **Copies in Langfuse are not AskBase's.** The end of the history period, deleting a conversation and disconnecting do not
  delete them. The settings page says so beside the switch.
- **Langfuse never fails an answer or makes it wait.** Traces are sent in the background, once. When Langfuse is slow or down,
  a bounded number wait and the rest are dropped. The settings page shows the last trace sent and why the latest was refused.
- **Switching off or disconnecting** works while Langfuse is down, and drops traces that still wait.

Indexing, embeddings, question generation, grading and visitor ratings are not traced.

## Evaluations

- A **question** belongs to the organization, up to 500 of them. It expects an answer, with a good answer that a person
  approved, or that the assistant says it does not know (`not_covered`). It keeps a copy of its sources (file, page and
  exact quote), so it outlives a document. It is `pending` or `approved`, and only approved questions run. A question that
  expects an answer cannot be approved without a good one.
- Questions come from four places: written by a person, generated from documents, made from a visitor conversation, or
  suggested by an agent through MCP. A person approves every one.
- **Generating** writes 1 to 50 questions, spread evenly over the chosen documents of the Draft. A question is kept only when each
  quote is word for word in its passage and nobody asked it before, so a job can write fewer than requested. Each
  document's questions are saved with the job's progress, and a retry continues with the next document.
- **Draft from documents** drafts a good answer with its sources for a person to check, or says that the documents do not answer the
  question. It saves nothing.
- A **run** tests the Draft or one version. It freezes the questions, the settings and the target (`draft` or `v<N>`,
  never `latest`), and asks each question through the same agent as chat. A run against a version never takes the draft lock. An empty
  Draft can be tested too.
- **Tools in a run** are those of the target. The Draft has what a member has in Draft chat, a version what a visitor gets. Knowledge is
  searched only while it is on. Monid and Python operations are never used.
- **What a call does** is one setting per tool (`evaluation_tools`), under **Configuration**. Members read it, owners and admins change it:

  | Setting | The agent's call |
  | --- | --- |
  | Real | Is sent, as in chat |
  | Practice: works | Is not sent. The agent reads the reply of a success |
  | Practice: fails | Is not sent. The agent reads that the service is down |
  | Practice: my reply | Is not sent. The agent reads the saved text |

  A tool that only reads starts on Real and has no "works". A tool that changes data starts on Practice: works, and one that deletes can
  never be Real. In Practice no request leaves the server and no key is decrypted: one check answers the call before the
  key is read, a second one refuses the request right before it would leave. Real for a changing tool needs a confirmation, and goes back to
  Practice when its key, address or definition changes, also during a run. Each question with a real change is recorded in
  `evaluation_writes` before the change leaves, and is never asked again.
- The run drawer names every tool on Real that changes data. An agent with a workspace key cannot start such a run (409).
- Real calls of tests have their own rate limit (`evaluation_tools`), so they never use up what visitors may ask of a service.
- A question can name an **expected tool** and the details it must send. The tool has to be used and accepted, with those details. A second
  changing tool, or the same change twice, is wrong. Text ignores case and extra spaces, numbers compare as numbers. A tool
  that is gone stays on the question as "No longer available" and fails it.
- One model compares each answer with the good answer, and the bad one if there is one. It also gets the passages and tool replies the
  agent had. It lists what was right, missed, wrong and made up. **Code decides**: anything missed or wrong, a problem with the
  expected tool, or a reply that AskBase had to replace fails the question (`problems`). The good answer outranks every document. Made up
  facts, documents that disagree with the good answer, and a changing tool the question does not expect are warnings.
- A replaced reply is judged on the model's own words, and the report shows both texts. An honest "I don't know" passes when that is expected.
- `not_graded` means that the test did not work and says nothing about the assistant: the judge failed, or the service of a tool on Real was
  down. Continue asks the questions that met such an outage again. Three in a row stop the run.
- **How to fix it** is shown for a missed or wrong fact when the knowledge was searched, or when it was on and no tool was used. AskBase
  searches the tested knowledge with the good answer, one model call reads which passages state it and which say something else, and code
  decides:

  | Cause | Means |
  | --- | --- |
  | `answer` | The assistant had the information, or did not search, and answered wrong |
  | `search` | The information exists but was not found |
  | `conflict` | The documents disagree |
  | `wrong` | The documents say something else |
  | `missing` | The documents do not say it |

  The report shows the passages behind the cause. A failed answer stays failed when no cause can be found.
- A report lists failed questions first, each with one line on what happened, and filters them by problem.
- A report is compared with an earlier finished run, by default the last one of the same Draft or version. A question **broke** when it passed before and
  fails now, and is **fixed** the other way round. Only questions that are identical and graded in both runs count. The report says
  when the two runs were judged by different models.
- One provider and model, also chosen under **Configuration**, writes questions, drafts answers and judges.
- There is one evaluation engine. Nothing else grades answers.
- Visitor messages carry their version number so history can be filtered by version.

## Visitor history

- Visitor conversations are stored per organization with a configurable retention period.
- Visitors can give feedback, and unanswered questions are flagged.
- Every visitor answer (hosted page, widget, response endpoint) is stored as one
  `visitor_exchanges` row: question, answer, status, the version that answered, its channel
  (`web`, `widget`, `api`, `vapi`, `slack`, `gmail` or `telegram`), the sources (document, file, page, passage; no passage text) and
  nothing about the visitor except the sender id of a push channel, which is never returned. The response
  carries the row's `id`; `POST /api/v1/public/channels/{channel_id}/answers/{id}/feedback` and
  `POST /api/v1/responses/{id}/feedback` (with a key) set a thumbs up or down, and rating again
  replaces it. An answer with status `no_answer` is the "unanswered" flag.
- Retention is per assistant (`history_retention_days`, 1 to 3650, default 90 from
  `HISTORY_RETENTION_DAYS`). Older rows are deleted when the next answer is stored, when the
  history is listed and when the period is shortened.
- The owner lists history at `/api/v1/orgs/{org_id}/visitors` (filters: status, feedback,
  version; newest first) and turns an exchange into a test question
  with `POST .../{id}/promote`. A person says whether the answer was good. A good answer is copied by the server, without its
  citation numbers, and is never sent by the browser. A bad answer is kept as the bad one, beside the right answer or without it
  until someone writes one. The question is `pending`: nothing is approved automatically. An exchange is used once, until its
  question is deleted.
- In the transcript, **Use as a test** opens a drawer on each completed exchange. It shows the answer and says when the
  message was a follow-up or the answer used other tools, because a test asks one question and reads the documents only.
- Explain that answer status records a response outcome and does not grade correctness.
  Keep copy and feedback actions visible without hover. Describe sources and passages,
  and explain that similarity measures the match to the search and cannot verify the answer.

The Conversations page (path `/visitors`) has Threads and Messages views. Threads lists one row per session with
feedback totals and a Live badge while the chat is open or an answer is pending. Closing the
widget or leaving the hosted page marks the chat Ended once any pending answer finishes. A
90-second presence lease covers tabs that disconnect without reporting a close. Reopening the
widget resumes presence for the same conversation. Messages
keeps individual feedback and filters. Both views open the full-page transcript by conversation
ID, with visitor bubbles on the right and assistant bubbles on the left. Its header shows
the channel (a link for owners and admins), when the conversation started, its last message, the number of messages, the version
and the API key, plus unanswered questions and ratings when there are any. The transcript shows
each exchange's timestamp, answer status, sources and feedback when available, and its version and key only when they
differ within the conversation. The transcript omits numeric citation markers. Above each answer it lists the tool calls that led to it, in order, with
their status, result count and time. It does not list the sources a call found: they are in the call's drawer.
`visitor_exchanges.steps` keeps the calls for every channel without arguments, whatever visitors may see. Clicking a call
opens a drawer with what it gave back, whether it succeeded or failed, loaded from
`GET .../{exchange_id}/steps/{step_index}`. Each step stores the text the assistant was given (`response`). When a Custom API
or an app refuses a call, it also stores the HTTP status and up to 4,000 bytes of the service's own reply (`reply`). Only
owners and admins can read that reply, a reply that holds a credential is not saved, and the model never reads it. Both are
deleted with the answer, never reach a visitor, and are missing from answers saved before they were kept.
The workspace activity setting hides them here too. Answers saved before calls were recorded, or shown while activity
is hidden, list their sources below the reply. A source button opens a drawer and fetches
the cited chunk from the exchange's recorded version via `GET .../{exchange_id}/sources/{source_index}`.
If version retention has removed that version, the drawer still shows the source location and
reports that the text is unavailable. Hold the version read lock across snapshot lookup and passage access.
Web and tool citations retain source details without storing raw results or requesting indexed passages. A link from Messages highlights the selected exchange.
The screens refresh conversation
activity using organization-scoped server-sent events, with polling as a fallback. A visitor question
appears as Responding as soon as the API accepts it and is removed if generation fails. A follow-up links to its
previous exchange on the same channel in the same organization, including when a newer version has been published.
Older exchanges without a recorded link appear individually. Conversation views apply visitor
history retention to every exchange.

## Accounts and access

- **First-run setup.** A fresh installation starts with a wizard for the owner's name, email and
  password, then the organization name, model provider, API key, chat model and indexing settings.
  It creates the owner and organization together. Later registrations return 403.
- **Organization setup.** The full-width selector includes **Create organization**. It opens the
  same organization, provider and indexing steps. **Settings** has separate Organization, Model provider, Indexing, Integrations and Observability tabs.
  Switching tabs preserves unfinished form edits. Each tab saves independently. Only embedding profile or chunking changes queue a draft rebuild. A new key or answer model leaves the index intact.
- **Provider settings.** OpenAI and OpenRouter support all roles. Direct Anthropic and Gemini
  connections serve chat, including the answer under evaluation. They require an independent embedding
  and evaluation provider at setup. Never use a chat-only key for indexing or grading. Credentials are
  encrypted per organization, provider and slot in PostgreSQL using the installation key in the data directory.
  Embeddings can share the primary key for their provider or use a separate key. Owners and admins
  can test a key without sending content. Saves reject stale timestamps and incompatible assistant overrides.
  The evaluation model has its own provider and model. It stays the same when chat changes.
  The embedding profile records the adapter revision, dimensions, normalization and encoding modes.
  Queries require a matching profile. Failed rebuilds keep the prior settings available for recovery.
  The API and worker use those credentials for chat, embeddings and evaluations. Versions keep their
  provider and model settings when the draft changes.
- **My account.** A dedicated page has separate Profile, Password and Recent sign-ins tabs.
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
  | member | Use the workspace: add documents and websites, chat, read versions and history, promote visitor questions, run evaluations, see the team. |
  | admin | Also publish versions, pin channels to versions, change settings, the assistant and the evaluation configuration, manage API keys and MCP keys (creating an MCP key needs an owner), rename the organization, and add, change and remove members and admins. |
  | owner | Also change or remove owners, and create keys for agents. |

  The creator is the founding owner and cannot leave, be removed, or change roles. Other members can leave.
- **Isolation.** A user sees only organizations they belong to. An organization they are not in
  answers 404, exactly like one that does not exist. Every `/api/v1/orgs/{org_id}/...` route
  requires a signed-in member with the needed role.
- **Team provisioning.** An admin adds a member by email. A new account requires a password.
  An existing account is added by email alone and keeps its current credentials.
- **Origins.** On a published instance, writes to `/api/` whose `Origin` is another website are
  refused, except the visitor doors, which are meant to be called from any website. The public
  address and the installation's own loopback address (such as `http://127.0.0.1:8000`) are this
  site; a domain that merely resolves to the machine is not.

## Security requirements

- Organization A must never read, write or retrieve organization B's data. Automated
  isolation tests are required for sources, retrieval, evaluations, conversations and keys.
- No code path queries Qdrant without going through the access layer that fixes the
  organization.
- Public endpoints expose only the version a channel serves, through an enabled channel.
- Passwords, session tokens, channel and workspace API keys, Langfuse secrets and model provider credentials are never stored or logged in
  readable form.
- A provider credential rejection does not invalidate a workspace session. Workspace
  users see recovery advice for failed operations. Public assistant errors omit provider
  and organization settings. Validation errors identify the field without copying its value.
- Job failures, evaluation errors and terminal chat events use safe descriptions.
  A judge error identifies the recovery category without exposing exception names.
  A timeout after dispatch can still incur a charge. The UI must not repeat a request
  automatically to recover its result. A malformed reply cannot confirm a save.
- Jobs polls while work is queued or running. It refreshes after submissions, on
  entering Jobs and when the browser regains focus. Retry failures remain visible.
  Cancelling chat restores the draft without presenting a provider failure.

## Definition of success

- Two organizations can ingest and chat with no cross-visibility.
- A publish, a channel pin and a retention cleanup work on a real Qdrant instance.
- A draft-versus-latest evaluation comparison works.
- A visitor question can become a test question, and a later run shows whether its answer was fixed.
- Several users can belong to several organizations, and an outsider cannot reach any
  organization's data.
- The old assistant and answer check code is gone.

## Reliability and evaluation integrity

The API and worker share one service factory. A single Celery worker owns recovery and runs jobs from different organizations concurrently. Retry both job families at `POST /api/v1/orgs/{org_id}/jobs/{job_id}/retry`. A shutdown stops long work at progress boundaries. A failed or superseded rebuild cannot publish partial data. The next publication can reclaim an unrecorded copy at the next unallocated number.

Version readers share a short version lock that deleting a version holds exclusively. Draft readers can share an evaluation snapshot and fail promptly during a rebuild. Browser turns have a bounded pool. Workspace messages serialize by organization and conversation across processes sharing the data directory.

A result and the job’s progress are saved together, so a retry asks only the questions that have no result. It must match the recorded conditions: prompts, settings, tools with their test settings, budgets and, for the Draft, a hash of its passages. An outage of the model provider stops a run; any other error is about one question. A frozen version can be evaluated after its draft document is removed.
