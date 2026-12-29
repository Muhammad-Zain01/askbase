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

Check the release notes and database compatibility before updating. The older release-based
database layout cannot be upgraded in place. See [Upgrading from combined Web chat](#upgrading-from-combined-web-chat).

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

### Software releases

The initial packaged version is for new installations. Each stable GitHub Release lists
the tested Linux AMD64 image, for example `ghcr.io/muhammad-zain01/askbase:0.2.1`,
and its exact digest. Use the published digest for reproducible pulls once the package
is public. The image contains the frontend, API, worker code, migrations and
`/app/VERSION`. It still needs PostgreSQL, Redis, Qdrant, persistent storage and the
separate migration and worker commands in Compose.

When a newer release is out, owners and admins see a notice in the sidebar. **What's new** opens the
release notes and the update command. The account menu always shows the version you run. AskBase asks GitHub
about once a day and sends nothing about your installation. Set `ASKBASE_UPDATE_CHECK=off` in `.env` and run
`./setup.sh restart` to stop it.

Publishing leaves your running installation alone. The existing `./setup.sh update`
follows the checkout's configured upstream and builds from source. Use a clean tracking
branch for this command. To test an exact release on a new installation, check out its
Git tag and run `./setup.sh` there. A detached tag has no upstream for automatic updates.
Do not track `dev` on a customer server. For release maintainers, see the
[release workflow](PROCESS.md#release-workflow).

## Features

- **Import documents and websites.** Upload text-based PDF (up to 100 pages), Word (`.docx`), Markdown or plain text files up to 2 MiB each. Save older `.doc` files as `.docx` first. Word imports use paragraphs and table text from the main document. Images, headers and attachments are excluded. Split large files if the main Word XML exceeds 8 MiB. For websites, enter a full HTTP or HTTPS URL to import one page or discover pages to scrape. The drawer flags invalid addresses next to the URL field. Review the sources before sending them for indexing.
- **Check activity.** Dashboard opens after setup or sign-in. Choose 7 or 30 days.
  Select **Unanswered questions** or **Feedback** to open the messages that need a look, **Conversations** for the whole list, or a recent conversation to read it.
  The line on a card shows its daily values, dashed for today.
  Hover or tap a day in the chart, or focus it and use the arrow keys, Home or End, to see that day’s values. A dash marks unavailable history
  and a striped bar a UTC day that is not over. A longer retention setting cannot bring back deleted history.
  A conversation that spans two days counts once in the total. Votes belong to the date of the
  exchange. **Live channels** shows the version each channel answers with. A pin marks a channel that stays on its version.
- **Review usage.** Owners and admins see a **Spend** card on Dashboard. Hover over it for the exact amounts, or select it to open the costs per day and
  by channel, model, provider or operation. Totals cover recorded attempts in the selected period. Amounts marked **est.** are worked out from your configured rates. Use the currency selector
  when multiple currencies appear. Select a day to see its spend and missing prices. A dash means no amount is available.
  When prices are unavailable, the card and the chart count recorded attempts. **Busiest operations** shows which work took the most attempts. Some cancelled
  requests can still cost money. Check the provider's records before retrying.
- **Manage your sources.** Hover over, focus or tap the information icon next to **Knowledge** for indexing help and file limits. Search filenames and URLs on **Knowledge**, or filter the list to documents or websites. Select a website page to read its saved Markdown in a drawer. Choose **Full page** to expand it. You can also inspect file ingestion attempts and delete sources or individual website pages. Reuploading the same file reuses its document record.
- **Control retrieval.** Owners and admins can switch **Knowledge** on or off for Draft chat in **Tools**. Turning it off keeps the index intact. You can still add sources. Use **Settings → Indexing** to change how documents are processed.
- **Chat with citations.** Try a greeting or ask what the assistant can do. Open a citation for its evidence or use **Inspect retrieval** on an indexed answer to review ranked passages.
- **Choose a target.** Draft uses current settings. Latest follows the newest version. A numbered version keeps the same snapshot. Reopen a conversation to continue from its last saved choice. If a version is unavailable, select another target. Stop cancels a pending turn. If a connection drops, reopen the conversation before retrying.
- **Inspect retrieval.** See which passages were retrieved, their ranks and similarity scores, what reached the model, and how long retrieval took. Similarity measures how closely a passage matches the search. Check the passage to assess the answer.
- **Track background work.** The Jobs page shows progress, errors, and retry options for file ingestion, website discovery and indexing, question generation, and evaluation runs.
- **Evaluate the answers.** Collect test questions: generate them from your documents, write your own, or take them from conversations. Approve the ones you trust and run them against the Draft or a version. The report says which answers passed, what the others missed, got wrong or made up, which tools were used, and how to fix it. Run the same questions again to see what broke and what was fixed.
- **Work in organizations.** Each organization has its own sources, documents, conversations, evaluations and settings, and cannot see another organization's data. Switch or create organizations from the sidebar and rename them in Settings.
- **Publish versions.** Ingestion works on a draft. Choose **Publish version**, enter a name (required, unique in the organization) and an optional note, and check the saved settings, knowledge, tools and channel list before confirming. Channels that follow the latest version serve it at once. A version’s knowledge and answer settings never change. Open its menu and choose **Rename** to edit its name and note. To try other instructions, a different chat model or another number of passages without copying the knowledge again, choose **Save as new version**; the embedding model and chunking are shown read-only because they belong to the saved knowledge, and changing them needs a new Publish. Choose a version’s name to open its page, with its settings, the channels on it and its tools. Remove tools there or choose **Add tool**, then **Save**. This changes the same version, and its channels use the new tools from their next answer. **Save as new version** asks you to select tools that change data again. Tick **Move pinned channels to the new version** to take along the channels pinned to the one you started from. A saved version becomes the latest, so channels that follow the latest version move to it while pinned channels stay. Owners and admins can use a version’s menu to permanently delete it unless a channel selects it (even while off) or a queued or running evaluation uses it. The saved passages are removed only when no other version still reads them. To roll back, change a channel's version on the Channels page. Chat and evaluations can target the draft or any version.
- **Offer the assistant in channels.** Each organization has one assistant: instructions, model and passages per search, set under **Channels → Answer settings**. Turn on **Web chat** (a hosted chat link), **Widget** (embedded website chat) and **API** (an API-key protected response endpoint) separately, and add as many of each, and of Slack, Gmail, Telegram and WhatsApp, as you need. Each answers from the version it serves (the latest unless you pin it), under the name and instructions you give it. Choose whether to show citations in **Answer settings**.
- **Review visitor conversations.** On **Conversations**, use **Threads** to see each conversation and its activity, or **Messages** to filter individual questions and feedback. Both views open a transcript with visitor bubbles on the right and assistant bubbles on the left. The top of the page shows the channel, when the conversation started, the number of messages and the version that answered. Above each answer you see the tools that ran, in order. A failed call is shown in red. Click a call to see what it gave back, then open a result to read it. When a service refused it, owners and admins also see the service’s own reply. Answers from before this was recorded list only their sources. “Answered” means the assistant supplied an answer. Review its accuracy separately. Choose **Use as a test** below an answer and say whether it was good. After a bad one, write the good answer, use **Draft from documents**, or add it later.
- **Inspect a visitor reply’s sources.** Click an indexed source to open the cited passage from the version that answered. Web and tool citations identify the source without saving the raw result. The drawer keeps the source location visible if the version has been removed.
- **Learn from visitors.** Every visitor question is kept for a period you set, with the answer, the version that gave it, and any thumbs up or down. The Conversations page lists them, flags unanswered questions, and turns a question into a test question.
- **Adjust the settings.** Each organization chooses its chat model, embedding model, chunk size and overlap. Indexing settings apply the next time a source is indexed.

## Navigation

Use the top bar to collapse the sidebar to its icons or expand it again, or open the navigation drawer on a phone.
The sidebar groups pages under Workspace, Evaluations and Organization. Open your account at the bottom of the sidebar to visit **My account**
(your profile, password and recent sign-ins, each in its own tab) or sign out. New installations open guided setup at `/setup`. After setup, private links
take you to `/login` and return you to the requested page once you sign in. Choose **Create
organization** in the sidebar to open the full-page wizard at `/organizations/new`.

Owners and admins copy the embed code from a Widget and create server keys on an API channel, under **Channels**.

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

The page lists the channels you have added. **Last activity** shows the latest completed exchange still in history for each channel. Choose **Add channel** to add Web chat, Widget, API, Slack, Gmail, Telegram or WhatsApp, and give it a name that no other channel uses. You can add several channels of one kind, for example one Web chat for your docs pinned to an older version and another for your shop that follows the latest. In the drawer, choose the kind and enter a name. Slack, Gmail, Telegram and WhatsApp also require credentials. Select **Back** to pick a different kind and clear the form. A new channel starts off and its page opens. Use the search box and the **Kind** and **Status** filters to narrow the table; opening a channel and going back keeps them. Each row has a switch and a menu with **Configure**, **Change version** and **Remove channel**; the name opens the channel's page too. The cards at the top show its status with the switch, its version, the last activity and its main setting. The first tab says how to connect the channel, and **Settings** (or **Instructions**) holds the rest. Instructions are optional and are added after the assistant's own on that channel only. **Save changes** appears in a section once you edit it, so saving one never discards edits in another. The **…** menu renames or removes the channel. A channel can be turned on only once a version exists. To remove a channel, use **Remove channel** in the menu of its page or its row. It stops answering at once; removing API also revokes its keys. Conversation history is kept. Each row shows the version the channel serves: **Follows latest** moves to each new version as it is published, and **Pinned** stays on one version. Use **Change version** (in the row's menu or on the channel's page) to pin a channel to an earlier version (a rollback) or to follow the latest again.

- **Web chat** provides the standalone hosted link once enabled. **Public title** replaces the organization name in the header and chat. Anyone with the link can ask questions.
- **Widget** provides a chat button. Add the exact origins of the sites that will embed it under **Allowed websites**, for example `https://shop.example.org` or `http://localhost:3000`. Include the port when needed. Leave out page paths and wildcards. An empty list allows framing only on the AskBase site itself. Save, copy **Embed code** before the closing `</body>` on your site, enable the widget and reload the page. Set a welcome message or turn off automatic focus on the question box to avoid opening a mobile keyboard immediately. The website list controls framing. Treat the channel as public and allow only tools and data safe for anonymous visitors.
- **API** shows the endpoint and creates and revokes keys for server applications. Copy a new key when it appears. A key works only through the API channel it was created on, so removing that channel revokes its keys. [API keys](#api-keys) lists the keys of every channel.
- **Slack** answers direct messages and mentions from the people you allow. See **Connect Slack** below.
- **Gmail** answers email sent to a Gmail address you own, optionally only from the senders you allow, with no public address needed. See **Connect Gmail** below.
- **Telegram** answers private messages to your bot, optionally only from the people you allow, with no public address needed. See **Connect Telegram** below.
- **WhatsApp** answers private messages to your business number, through Meta or Twilio. It needs a public address. See **Connect WhatsApp** below.
- **Answer settings** sets the instructions, answer model, number of passages per search, citations and how long to keep visitor history. **Next Draft turn** shows the saved values. Save your edits and try them in Draft chat. **Publish saved draft** makes a version from the saved settings and indexed content; channels that follow the latest version serve it at once. It leaves unsaved edits in the form and keeps every channel switch unchanged. Saving a shorter history period deletes older exchanges immediately.

### Customize Web chat or Widget

1. Open **Channels**, choose a Web chat or Widget and find **Appearance** below Version. Pick an accent color and icon. Choose **Custom** to use the color picker or enter your brand color, such as `#1d4ed8`. Text on it switches between white and black to stay readable. Enter a public title and welcome message or leave them blank for the defaults.
2. For a header, choose **White** or **Accent color**. Use **Add link** for up to two public destinations, such as a help center and a contact page. Use complete HTTPS URLs without private data or credentials. Links open in a new tab. **Hidden** keeps the links saved and removes them from the visitor view.
3. For a Widget, choose the bottom corner, how far the button sits from it, the button shape and how round the button and chat box are. You can also turn off automatic focus to avoid opening a phone keyboard.
4. Select **Preview** to check unsaved edits, even when the channel is off. Try closing and reopening the widget in the drawer. Links and messaging are inactive. Choose **Back to editing**, then **Save changes** or **Discard changes**.
5. Reload the hosted page or embedding website to see saved changes. Existing snippets work without recopying. If the site's content security policy blocks connections to AskBase, the button keeps its default look. The chat inside the frame still uses the saved appearance when framing is allowed.
6. For a Widget that is on, select **Open test page** and enter your website address to try the saved widget over it in a new tab, or leave it blank to see only the widget. This is a real chat: messages are saved, use your model and can run its tools. Some websites refuse to be shown inside another page and stay blank. After installing, check the widget on your website too, because this page does not test **Allowed websites**.

Use **Instructions** on that same channel to guide replies, for example “Keep replies short and ask one question at a time.” Save that section separately. Appearance preview does not run the assistant. Test replies in the enabled channel.

### Upgrading from combined Web chat

This split applies to databases built with the version-based schema and the `pg_0008_supabase_actions.py` migration. The older release-based schema also used revision `pg_0008` and requires a fresh database and new Qdrant collections. Back up that installation and keep it separate.

Back up the database before upgrading and update the API, worker and built frontend together. Each old Web chat keeps its link and gets a separate Widget with the same initial status, version selection, instructions and allowed websites. Names end in “· Widget” with a number if needed. An empty list still permitted same-site embeds, so those channels also get a widget. Existing snippets keep working. New installations should copy the current Widget code. Reload open chats after upgrading and recheck any pending change before confirming it.

Changes now apply to just the selected channel. To stop both surfaces, turn both off. Removing the hosted page leaves old embed codes working. Removing the widget stops its old and new codes. Older conversations remain under Web chat because their original surface was never recorded. New messages are attributed to the channel that served them.

New reviews support up to 50 channel IDs. If you previously selected more than 25 combined channels, review the expanded list before saving. For rollback, restore the matching pre-upgrade backup and application together. The migration refuses to merge independent configurations, widget history or public grants.

### Connect Slack

1. Open **Channels → Add channel → Slack**. The first step has an app manifest: at api.slack.com/apps choose **Create New App → From a manifest**, paste it, create the app and install it to your workspace. It adds the bot scopes `app_mentions:read`, `im:history` and `chat:write` and allows direct messages.
2. Set `ASKBASE_PUBLIC_URL` in `.env` to the HTTPS address of your installation and restart AskBase, so Slack can reach it. Without it the channel's page shows no event URL.
3. Choose **Next** in the drawer. Give the connection a name, then paste the **Bot User OAuth Token** (starts with `xoxb-`) and the **Signing secret** (Basic Information), and optionally list the Slack member ids the assistant may answer, separated by commas. Leave the list empty to answer everyone who can message the bot. A member id is under the person's profile, **More → Copy member ID**. Choose **Connect Slack**. The token and secret are stored encrypted and cannot be shown again. To rotate them, open **Credentials** on the channel and save both new values for the same Slack app. AskBase checks the token before saving and verifies the signing secret on the next event.
4. The last step shows the **Event URL** (it is also on the channel’s page). In your Slack app, open **Event Subscriptions**, turn them on, paste it as the Request URL (it shows Verified) and subscribe to the bot events `app_mention` and `message.im`. Save.
5. On the new channel's page, choose **Test connection** to see the bot's name and workspace. Then turn Slack on from the Channels list. It needs a version.

When the list has members, everyone else is ignored without a reply. A mention is answered in its thread; a direct message continues one conversation. Slack uses the version it serves, like the other channels. **Needs attention** means the last test or reply failed (for example a revoked token). Check the credentials and test again. **Remove channel** (on its page or in the row's menu) deletes the connection and its credentials but keeps the answers already shown in Conversations.

### Connect Gmail

1. Create a Google account for the assistant (a dedicated address such as `help.bot@gmail.com`; do not use a personal mailbox). Turn on **2-Step Verification**, then create an **app password** under Google Account → Security → App passwords. Keep IMAP enabled (it is on by default).
2. Open **Channels → Add channel → Gmail**. Give the connection a name, then enter the Gmail address and the app password (Google shows it in four groups; spaces are ignored), and optionally list the senders the assistant may answer, separated by commas or lines: full addresses, or `@example.com` for a whole domain. Leave it empty to answer everyone who emails the account. Choose **Connect Gmail**. An address can be connected to one Gmail channel only. The password is stored encrypted and cannot be shown again. Save a replacement in **Credentials** on the channel. AskBase checks both logins for the same address and keeps its place in the inbox.
3. Choose **Test connection** to confirm the login. Then turn Gmail on from the Channels list. It needs a version.
4. If the account has several addresses, open the channel's **Settings** tab and list the ones to answer in **Addresses to answer**, such as `hi@example.com`. Only mail with one of them in To or Cc is answered, and the reply comes from that address. Leave it empty to answer all mail in the inbox. Add and verify each address in Gmail first, under **Settings → Accounts → Send mail as**; otherwise Gmail sends the reply from the account's own address. Set **Sender name** to show a name beside the address; the name saved in Gmail is not added to these replies.

AskBase checks the mailbox about every minute from the worker, so no public URL is needed. It answers mail that arrives after you connect, in the same thread, as plain text with the sources listed. It never marks, moves or deletes mail. It ignores senders that are not on the list, automated mail (bulk, mailing lists, bounces, no-reply addresses), its own messages and mail Gmail could not authenticate. Mail that arrives while Gmail is off is answered once you turn it on. **Needs attention** means the last login or reply failed (for example a revoked app password). Save a new app password and test again. **Remove channel** deletes the connection and its credentials but keeps the answers already shown in Conversations.

### Connect Telegram

1. In Telegram, open a chat with [@BotFather](https://t.me/BotFather) and send `/newbot`. Choose a name, then a username that ends in `bot`. BotFather replies with a **bot token**, a number, a colon and letters. Use a bot that no other service answers from.
2. Open **Channels → Add channel → Telegram**. Give the connection a name and paste the token. Optionally list the people the assistant may answer, separated by commas or lines: usernames such as `@ann_lee`, or numeric user ids. Leave it empty to answer everyone who messages the bot. Choose **Connect Telegram**. The token is stored encrypted and cannot be shown again.
3. Choose **Test connection** to see the bot's username. Then turn Telegram on from the Channels list. It needs a version.
4. Copy **Bot link** from the channel's **Connection** tab, open it and choose **Start**. Ask a question your documents answer.

The worker reads new messages all the time, so no public URL is needed, only an outgoing connection to `api.telegram.org`. The bot shows that it is typing and answers in plain text with the sources listed. Each chat is one conversation. It answers text in private chats. It ignores groups, photos, files, voice messages, edits, messages over 1,000 characters, people who are not on the list and messages sent before you connected. If the bot was off or AskBase was stopped, only messages from the last hour are answered afterwards.

A username can be given up and taken by someone else, so prefer numeric ids where access matters. **Needs attention** means the last check or reply failed. **Telegram rejected the bot token** means it was replaced in BotFather: paste the new one in **Credentials**. **Another program is using this bot** means a second AskBase or another service reads the same bot: stop it there or connect a different bot. **Telegram could not be reached** means the server cannot connect to Telegram; some networks and countries block it. Check from the server that runs AskBase:

```bash
curl -sS -m 10 -o /dev/null -w '%{http_code}\n' https://api.telegram.org
```

A number means Telegram answers. A timeout means the network blocks it. **Remove channel** deletes the connection and its token but keeps the answers already shown in Conversations. The bot itself stays in Telegram; delete it in BotFather.

### Connect WhatsApp

You need a public HTTPS address (set `ASKBASE_PUBLIC_URL` and restart) and one of two accounts:

- **Meta** (recommended): straight from WhatsApp's owner. You need a Meta app with WhatsApp and a business number, or Meta's free test number.
- **Twilio**: if you already use it, or want to try its sandbox. Twilio adds its own price to Meta's.

A number that you connect stops working in the WhatsApp app, so nobody can reply from there. Do not use your personal number.

**Through Meta**

1. Choose **Channels → Add channel → WhatsApp → Meta** and follow the steps shown. Copy the **Phone number ID** and **WhatsApp Business account ID** from Meta's **API Setup** page, create a permanent access token for a system user with `whatsapp_business_messaging` and `whatsapp_business_management`, and copy the **App secret** from **App settings → Basic**.
2. Paste all four. Under the contact field, enter how people reach a human: an email, another phone number or an HTTPS page. The assistant gives it to anyone who asks for a person. Optionally list the numbers the assistant may answer, with their country code. Leave it empty to answer everyone.
3. AskBase tells Meta where to send messages. Finish what the checklist still shows, in Meta, and publish your Meta app so real messages arrive.
4. If the number shows **Not registered**, choose a 6-digit PIN on the **Connection** tab. Write it down, because AskBase does not keep it.

**Through Twilio**

1. Choose **Channels → Add channel → WhatsApp → Twilio**. Paste the **Account SID** and **Auth token** from the first page of the Twilio Console, and your WhatsApp number. An API key does not work here.
2. For a registered sender AskBase sets the address itself. For the sandbox, paste the address shown into **Sandbox settings → When a message comes in**, with the method POST.

Then send a message to the number, check that the channel says **Messages arrive**, and turn it on. It needs a version.

Each chat is one conversation, and several people are answered at the same time. The assistant asks people who send a voice message to type. It ignores groups, stickers and files without a caption. A message that waited over an hour is not answered. AskBase never writes first.

The channel stops at 1,000 answers in 24 hours. Change or clear this on the **Settings** tab. One person gets at most 100.

**Needs attention** says what is wrong, for example a revoked token or a missing payment method at Meta. **Delivery problem** beside an answer in Conversations means WhatsApp did not deliver that reply. If messages do not arrive after you change `ASKBASE_PUBLIC_URL`, choose **Connect to Meta** or **Connect to Twilio** again.

WhatsApp's rules apply to you: publish a privacy policy, and use the assistant for your own business, not as a general AI assistant. WhatsApp data may not train shared models, so check your model provider's data settings. **Remove channel** stops sending the number's messages to AskBase and deletes its keys. Answers in Conversations stay.

### Connect Vapi

Answer phone calls with [Vapi](https://vapi.ai). Vapi handles the voice and AskBase writes the answers. Vapi must be able to reach
AskBase at a public HTTPS address, so set `ASKBASE_PUBLIC_URL` and restart first.

1. Publish a version, then choose **Channels → Add channel → Vapi** and name it.
2. Copy the key. It is shown only once. In Vapi, open **Integrations → Custom LLM**, paste it into **API Key** and save.
3. In your Vapi assistant's model settings choose **Custom LLM**, then paste the **Model** and **Custom LLM URL** from AskBase.
4. Set Vapi's **First Message** and save the same text as the **Greeting** on the channel's **Settings** tab, so the assistant knows how the call opened. Leave Vapi's system prompt and tools empty.
5. Publish in Vapi, turn the channel on in AskBase, then choose **Talk** in Vapi.

Turn the channel off to pause it. Callers then hear the paused message, and nothing changes in Vapi. Removing the channel revokes its
keys, and calls end with an error. To hang up while paused, add the paused message to **End Call Phrases** in Vapi.

Calls use the version's knowledge and its tools that only read. The channel stops at 1,000 answers in 24 hours; change or clear this under
**Daily limit**. Each call is one conversation in Conversations. Vapi keeps its own recordings and transcripts under your Vapi settings.

### Settings tabs

**Organization** changes the workspace name. **Model provider** manages the provider, API key and chat model. **Indexing** controls the embedding provider, credential, model, chunk size and overlap. **Integrations** connects external tools. **MCP** connects an agent such as Claude Code. **API keys** lists the keys apps use to ask a channel. **Observability** sends traces to Langfuse. Switching tabs keeps unfinished edits while Settings is open. Each form saves only its own changes.

### API keys

A key lets an app or server ask one channel and opens nothing else in AskBase. Owners and admins manage these keys under **Settings → API keys**; the page of an API or Vapi channel shows its own keys too.

1. Add an API or Vapi channel under **Channels** if you have none.
2. Open **Settings → API keys**, choose **New key**, name the app that will use it and choose the channel.
3. Copy the key when it appears. It is shown only once.

**Last used** is up to five minutes behind. To replace a key, create a new one, switch your app to it, check that the new key shows a recent **Last used**, then revoke the old one. A revoked key stops at once and stays under **Revoked** with who revoked it and when. Conversations names the key behind each API answer. Removing a channel deletes its keys and their records, so revoke a key instead when you want to keep the record.

A key keeps working when the person who created it leaves. **Team → Remove from organization** tells you how many working keys they created; replace any they may have copied.

### MCP

An agent such as Claude Code, Codex or Cursor can read and change this organization for you through MCP. **Settings → MCP** lists the MCP keys, and
**How to connect** there shows the address and the steps for each agent. Admins can see and revoke these keys, but only an owner can create one.

1. Open **Settings → MCP** and choose **New key**.
2. Name the key and choose **Read only**, **Editor** or **Publisher**, or tick the permissions yourself. **Select all** ticks a whole group.
3. Choose when it expires, or **Never** for a key that works until you revoke it, and choose **Create key**.
4. Copy the key, choose your agent and run or save what the page shows. Codex and Cursor read the key from the environment variable `ASKBASE_KEY`.
5. Ask the agent: “Using AskBase, how did our assistant do this week?”

The agent connects to `/mcp` on your AskBase address. From another computer this needs HTTPS and `ASKBASE_PUBLIC_URL`. A plain HTTP address of another
computer is not offered, because the key could be read on the way.

An Editor changes the Draft only. A Publisher can also publish and change channels, and visitors get that at once. To undo a publish, choose the earlier
version for the channel. Removing sources is a separate permission. Published versions keep a removed source.

If one key has **Conversations** and also **Publish** or **Manage channels**, tell the agent to ask you before it changes anything. A visitor's message can
contain instructions. AskBase tells the agent not to follow them, but cannot guarantee it. For certainty, use one key for reading and another for
publishing. The same goes for websites you do not control. What an agent reads goes to the company that runs its model.

Choose a key to see how to connect it, its details and, under **Changes**, what it changed. **Not finished** means that AskBase stopped before it could record the result, so check the
result yourself. The list keeps `SIGN_IN_AUDIT_DAYS` days (90 by default) and stays after you revoke the key. The key stops when the
person who created it is no longer an owner or admin.

### Tools and integrations

Owners and admins manage **Draft chat** switches on **Tools**. Each switch applies to the current
organization and takes effect on the next message. Pausing web tools keeps the configured single-page
import reader. These switches affect Draft chat only. A published version answers with its own tools (knowledge by default; web capabilities and reviewed Custom API operations only
if you added them with **Add tool**). An evaluation uses the tools of the Draft or version it tests. Change a version’s tools later on the version’s own page. **Save as new version**
restores the source version’s reads. Add each write again if the new version should be allowed to change data. Python operations registered
in code appear here, and new ones start off.

#### Custom APIs

To guide the model, open the tool from **Tools** and choose **Model instructions** for the operation. An app has them on its **Instructions** tab.
Describe when to use it and which inputs to supply in up to 400 characters. For example, “For returns, search by
product name and purchase region.” The model receives this text alongside the tool description. Keep private data
and credentials out. Clear the field and save to restore the default. Try the result in Draft chat, then publish the
Draft with the tool selected. Copies of existing versions retain instructions for unchanged tools.

Choose **Tools → Add tool** and pick **Custom API** in the drawer. **Back** clears the form and returns to the tool list.
Use only trusted services that grant the
same access to everyone in this organization. If the service requires a token or key, issue a dedicated one with
no more rights than the tool needs. Personal credentials and services with per-user permissions are unsupported.
The service receives the arguments. The model provider may receive the resulting evidence.

- For **Custom API**, choose a method and enter an endpoint such as `https://orders.example.org/orders/{number}`.
  **When to use this tool** is optional. If you leave it blank, the assistant uses the connection name.
  Open **Parameters** to add inputs. A parameter named in the URL fills that path segment. Others go
  to the query or, for POST, PUT and PATCH, to a JSON body. A write takes no true or false parameter.
  Use **Secret headers** for authentication, such as `Authorization` with `Bearer your-token`.
  Values are stored encrypted and never shown again. In **Allowed response fields**, press Enter to
  add a name or a comma-separated list. Remove any tags you don’t want to share.
  A GET is tested with your sample values and shows a filtered preview (**Test and save**). A write is not sent
  while connecting (**Save**). Enable the tool in **Tools**; the assistant is told that a write changes data.
  A GET must return a JSON object. Only selected text, number and boolean fields are used. Any 2xx answer to a
  write is a success, with or without those fields. A write is sent once, follows no redirect and is never retried.
  If it may have been made but the answer failed, the reply says to check the service before trying again.
- To skip the typing, choose **JSON** at the top of the form, then **Copy prompt**. Paste the prompt into any AI assistant,
  add the service's API documentation after it, and paste the reply back into the box. **Continue** fills the form and opens
  the first step that still needs something, such as a secret value. Check the details before you save. Edits in the form or
  the JSON show in the other when you switch. A saved tool has a **JSON** tab on its page that works the same way. Never put a key or token in the JSON or in the AI chat.
- Use a public HTTPS address on the standard port without query strings, credentials or fragments. A GET may be
  redirected only within the same host.
  Put exact values in the current message; part of a longer word or number is not accepted. A turn can make two
  remote calls in total. To rotate a key, open the connection's page and use **Replace credentials**;
  versions keep working.
  Use **Remove tool** in the menu of its card, or under **Details** on its page, to remove it. Edit its tabs to change an endpoint or its parameters.

#### Twenty

Connect [Twenty](https://twenty.com) to let your team find, add, update and delete CRM records in chat.

1. In Twenty, open **Settings**, go to the API page and choose **Create API key**. Give the key a role that covers only the records your assistant needs.
2. In AskBase, open **Settings → Integrations** and choose **Connect** beside Twenty.
3. Enter the **Base URL**. Use `https://api.twenty.com` for Twenty Cloud or the public address of your own server, without a path.
4. Paste the **API key** and choose **Connect Twenty**. AskBase checks both and says which records the key can read.
5. Choose **Choose its tools** and turn on the ones you want. Try “Find Ann Example” in Draft chat.

To change a record, name it by email address, domain, full name or title and give the new value, for example “Set the job title of
ann@example.com to CTO”. If more than one record matches, nothing changes and the assistant asks which one you mean.

To delete one, ask for it, check the record on the card under the reply and press **Delete**. The card works once, for five minutes,
and only for the person who asked. Twenty keeps deleted records, so you can restore them there.

If you connected Twenty before update and delete existed, open **Manage connection** and choose **Test connection** to list the new
tools. If you made your own Custom API to add people, you can remove it once **Create a person** covers it.

To use the tools in a version, select them when you publish. Only signed-in members can use them, except **Create a person**:
people on a public channel can add themselves when its version includes that tool. To keep it off one channel, choose a version
without it on that channel's page.

For a Twenty server on the same computer as `./run.sh`, add its address to `ASKBASE_LOCAL_SERVICES`, for example
`http://localhost:3001`. When AskBase runs in Docker, `localhost` is the container itself, so use a public address.

The **Test** tab on Twenty's page runs any of its tools, also one that is off. Creating and updating there change real records,
so use a test record. A delete shows the record and asks before it removes it.

Use **Manage connection** on Twenty's page to replace the key, test it or disconnect.

#### Monid

Connect [Monid](https://monid.ai) to let your team ask for company, social, place, product and market data in Draft chat. One key covers all of its tools.

1. Create a key on [Monid's API keys page](https://app.monid.ai/access/api-keys). Tools are paid from your Monid credit.
2. In AskBase, open **Settings → Integrations** and choose **Connect** beside Monid.
3. Paste the **API key** and choose **Connect Monid**. The check runs no paid tool. Monid is on straight away.
4. In Draft chat try “What do people say about” and the name and city of a place.

The assistant finds a tool, reads its fields and runs it by itself. It runs at most two tools an answer, each capped at an estimated
$0.05; a tool priced per result can cost more. Monid receives the search terms and inputs. AskBase does not send names, numbers or phrases that appear only in your
documents or records, but it compares wording and cannot catch a fact told in other words. Write a value in your message to allow it.

Only signed-in members can use Monid, and only in Draft chat. Versions, channels and evaluations never do. Turn it off with its switch in
**Tools**, or remove the key with **Manage connection → Disconnect**.

If you go back to an AskBase release from before Monid, disconnect it first. Older releases cannot list it.

#### Web tools

Owners and admins choose **Connect** for Firecrawl or Context.dev in **Settings → Integrations**. Use the provider dashboard link in the drawer to create or copy a key, save it and test a public page. **Allowed websites** is off for new connections, so the provider can read any public HTTPS site. To limit access, turn it on and use **+ Add website** for each additional site. Enter up to 20 exact origins such as `https://docs.example.org` without paths, queries or wildcards. Turning it off keeps your saved list.

Save the connection and test a public page that matches your settings. A successful **Page reading** test confirms the provider returned Markdown and verifies the connection for activation. Choose another **Test capability** to check a search query, map, crawl or research request with the saved limits. A failed check leaves working tools enabled. Tests and tool calls may use credits. Then choose its tools from **Choose its tools** or in **Tools**. You can also connect an app from **Tools → Add tool**.

- Choose **News search** for current events and **General search** for other public sources. In **Draft** chat try “Find today's AI news”. With **Page reading** enabled, follow up with “Read the second result”. The agent can also combine web evidence with your indexed documents.
- Use **Website mapping** to list up to ten links or **Website crawling** to read up to three pages. Include a direct public HTTPS URL without a query or fragment. **Web research** uses Context.dev Answers or Firecrawl Agent for an explicit research request.
- Use **Company lookup** (Context.dev) with a website domain, for example “What does example.com do?”. It returns the description, industry, size and links in the reply. Each lookup costs 10 Context.dev credits at the time of writing and counts as one web call.
- The selected provider receives search terms or URLs and handles its own network requests. AskBase checks public addresses and robots rules for direct page reads and starting URLs. Enabled website lists filter results. Context.dev news supports up to three allowed websites. For today’s news, AskBase requests matches from the last 24 hours ranked by relevance.

**Tools** shows each connected app as one card with the number of tools that are on. Select it to open its page, where each tool has its own switch. Each web tool is served by one app at a time: turning it on in one app replaces the other for that tool only, and the switch says so first. **Turn on the usual tools** in the menu at the top of that page turns on the ones it served last, or search and page reading for a new app. Each app keeps its own limits. General search, news and research can each return 1–5 results. Mapping allows 1–10 links and crawling allows 1–3 pages at a link depth of 1 or 2. Firecrawl research also has a per-request credit cap of 1–50, initially 50. Reducing it may stop a job before completion.

Each turn allows four tool calls overall (eight while Monid is on), including up to three web calls by default. Only web operations count toward the web limit. AskBase checks the entire group of parallel calls before starting any of them. Set **Web calls per turn** from one to four. A turn can include one crawl or research request, which can cost several credits. Web tools follow these settings in workspace Draft chat; a version uses only the web capabilities and call limit it froze, and an evaluation uses those of the Draft or version it tests. **Activity settings** controls who sees tool activity in chat and in Conversations.

A search box appears on **Tools** or on an app's page once there are ten tools or more. An app's page also has its request limits, a test, model instructions and **Manage connection**. Changes apply to the next Draft message, even in an existing conversation. Draft chat can use every tool that is on. Turning off **Page reading** asks first, because single-page imports use it too. Changing a key or its website settings turns off that app's tools until you test it and select them again.

#### Tools in evaluations

An evaluation uses the same tools as the Draft or version it tests. **Evaluations → Configuration** decides what happens to each call:

- **Real** sends it. This is the start value of a tool that only reads. A web tool on Real is paid.
- **Practice: works** sends nothing and tells the agent that it worked. This is the start value of a tool that changes data.
- **Practice: fails** sends nothing and tells the agent that the service is down, so you can see what it tells a customer.
- **Practice: my reply** sends nothing and gives the agent the text you write.

A tool that deletes is never Real. If you set another changing tool to **Real**, every run adds or changes real records, so AskBase asks you to
confirm it and names it again before each run. Changing the key or the tool puts it back on Practice.

In a question you can choose an **Expected tool** and fill in the details it should send. Leave a detail empty if any wording is fine. The
report shows what the agent sent beside what you expected.

To keep a page, choose **Knowledge → Add source → Web pages** and opt into the provider for a single page. Publish the indexed draft when ready. The default website reader works without an integration.

## How it works

1. **Ingest.** FastAPI saves the input and queues a job in Redis. A Celery worker extracts text, splits it into chunks with LangChain, and stores embeddings and source metadata in Qdrant.
2. **Answer.** One LangChain agent runs on LangGraph. It can greet you directly, search for evidence, and refine the search before answering with citations. Choose a model that supports tools and JSON output.
3. **Evaluate.** Celery asks the approved questions through the same agent, with its own tools. Tools that change data are practised until you choose otherwise. A model compares each answer with the good answer you approved, and AskBase saves the report and its inputs.

| Component | Where to look |
| --- | --- |
| React, TypeScript, and Vite interface | [`frontend/src`](../frontend/src) |
| FastAPI routers, controllers, and services | [`backend/app`](../backend/app) |
| LangGraph retrieval and generation | [`AgentService`](../backend/app/services/agent_service.py) |
| Per-turn authorization, prompts and limits | [Tool registry](../backend/app/tools/registry.py) |
| Tool definitions and shared evidence | [Tool runtime](../backend/app/tools/runtime.py) |
| Apps with their own tools | [Twenty](../backend/app/tools/apps/twenty.py) and [Monid](../backend/app/tools/monid.py) |
| Custom APIs | [Remote tools](../backend/app/tools/remote.py), [API request template](../backend/app/tools/api_request.py) and [HTTPS transport](../backend/app/tools/outbound.py) |
| AgentDock event contract | [Event mapper](../backend/app/agent_events/wire.py) |
| Celery job execution | [`backend/app/workers`](../backend/app/workers) |
| PostgreSQL schema and Alembic migrations | [SQLAlchemy models](../backend/app/models) and [Alembic migrations](../backend/migrations) |

## OpenAI-compatible conversations

Choose an OpenAI client base URL on your own AskBase server. Keep response keys server-side.
For example, with the default local port the key API base URL is `http://127.0.0.1:8000/v1`.

| Base path | Authorization | Model |
| --- | --- | --- |
| `/v1` | Bearer response key from Channels → API | `askbase`, the API channel's version only, while API is on |
| `/api/v1/public/channels/{channel_id}/openai/v1` | Same public access and caller limits as hosted chat | `askbase`, that Web chat channel's version only, while it is on |
| `/api/v1/orgs/{org_id}/openai/v1` | Signed-in workspace session cookie with membership | `draft`, `latest` or a version such as `v1` |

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

- `CHAT_CONCURRENCY` defaults to 16 simultaneous browser turns. Excess turns receive a busy response. `VOICE_CONCURRENCY` defaults to 16 simultaneous phone call turns, and one Vapi channel uses at most half. `WORKER_CONCURRENCY` defaults to 8 background threads. Ingestion and evaluation jobs within an organization run one at a time. Slack, Gmail, Telegram and WhatsApp messages of one organization use at most half of the threads, and each conversation is answered in order. `WEB_RATE_LIMIT` defaults to 20 web attempts per organization per minute.
- `.env.example` lists the environment settings. `VERSION_RETENTION` (default 5) is how many of the newest versions are kept; any version a channel serves or an evaluation is using is always kept. The default embedding model is `openai/text-embedding-3-small`; each organization can choose another supported one in Settings. Every organization's vectors live in Qdrant collections named `org_<id>_...`.
- The launchers generate `ASKBASE_DB_PASSWORD` once in the private root `.env`. Keep it with your volumes. PostgreSQL 17 stores the application data in `postgres_data`. The API and worker use the `askbase` role and database. Local development connects on `127.0.0.1:5433` by default. Containers use `postgres:5432`.
- Both launchers run `alembic upgrade head` before starting AskBase. The initial PostgreSQL schema starts empty. Any previous SQLite files stay untouched. Create a new owner and enter your provider key again.
- To override the database connection, set `DATABASE_URL` to a dedicated PostgreSQL database reachable from the runtime. The Compose stack still starts its own PostgreSQL service. The snapshot and automatic update commands require the bundled database.
- Uploaded files and the installation encryption key stay under `data/`. Docker volumes persist the Qdrant index and Redis queue.
- Each organization stores its model provider credentials encrypted in PostgreSQL. The API and worker share the installation encryption key. Changing the embedding profile or chunking rebuilds Draft from saved files and website text. Follow **Jobs** to retry a failed build or load the previous settings in **Indexing** and save. Publishing waits for a complete rebuild. Published versions keep their settings.
- A provider’s primary key can serve answers, question generation, grading and embeddings. Review its listed uses before replacing it, including versions. Select **Separate embedding key** to rotate that key independently. Test checks authentication only. A chat change does not reindex. Resolve any incompatible override under **Channels → Answer settings** first.
- Choose the evaluation model under **Evaluations → Configuration**. It writes questions, drafts good answers and judges, with the provider’s primary key. It receives document passages, questions and answers. Changing it can change verdicts, and a report says when the runs it compares used different models.
- Before upgrading, stop writes, drain running jobs and back up the application, database, volumes and data directory together. Upgrade the API and worker together. To revert after splitting keys, restore the entire matching backup and previous application version. Never replace a missing encryption key.
- Early development checkouts reused migration IDs. Keep incompatible installations and their backups separate. Start with a fresh database and empty Qdrant collections for the first packaged installation. Versioned releases preserve prior migrations.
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

### Trace answers in Langfuse

Connect your own [Langfuse](https://langfuse.com) project to follow each answer through its model and tool calls.

1. In Langfuse, open the project's settings and create API keys.
2. In AskBase, open **Settings → Observability**. Choose **Langfuse Cloud** and your region, or **Self-hosted** and the base URL.
3. Paste the **Public key** and **Secret key** and choose **Connect**. AskBase checks them before it saves anything.
4. Ask something in Chat, then open **Traces** in Langfuse. The answer is there within a few seconds.

A trace shows the steps, times, models, token counts, tool names, channel, version and outcome. **Include message content** adds
the text: questions, replies, instructions, passages, tool results and email senders' names and addresses. It starts switched off.
Text you send stays in Langfuse until you delete it there, also after AskBase's history period ends or you disconnect.

If the badge says **Needs attention**, the card says why. Answers go on without Langfuse, and traces it missed are not sent again.

A self-hosted server needs Langfuse 3.63.0 or later. If it uses HTTP, another port or a private address, first add its origin to
`ASKBASE_LANGFUSE_ORIGINS` in `.env`, for example `http://langfuse:3000`, and run `./setup.sh restart`. The API and the worker must both
be able to reach it. Inside Docker, `localhost` is the container itself.

## Recover a failed request

A model key error leaves your session active. An administrator can check the
connection in Settings. Check Jobs for upload or evaluation progress and the
saved conversation for a chat result before retrying a timeout. The provider
may have processed the request and charged for it. Test a connection again
only when you are ready to make another request.

Slack, Gmail, Telegram and WhatsApp messages recover on their own. If the worker stops while
it answers one, it continues after a restart from the last finished step and sends
one reply. After two interrupted attempts the message is marked failed. If a tool
was changing something when the worker stopped, AskBase does not send the change
again. The reply says it may have been made, so check the other service first.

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

To check traces in a real Langfuse project, set `LANGFUSE_TEST_URL`, `LANGFUSE_TEST_PUBLIC_KEY` and `LANGFUSE_TEST_SECRET_KEY` to an empty test project in
your own shell and run `ASKBASE_TEST_LIVE_LANGFUSE=1 backend/.venv/bin/python -m pytest backend/tests/test_answer_tracing.py -k live`. The model is scripted, so it costs no model credits.

### Workspace browser tests

Use a disposable checkout without a real `.env`, provider keys or tracing configuration.
Build the frontend first. The runner needs Node, a locally available Playwright module
(resolvable by Node, for example through `NODE_PATH`) and its matching Chromium browser.
It does not install either. Set all four test URLs above to dedicated services on
`127.0.0.1` with unique, non-default ports; the runner refuses 5432, 5433, 6333, 6379 and 6380. Start with empty Qdrant and Redis instances.
Run one journey at a time, separately from pytest. Give each invocation an empty
worker broker database, for example by selecting a fresh database number on the
dedicated test Redis instance in `TEST_WORKER_REDIS_URL`.

```bash
cd backend
PYTHONPATH=. .venv/bin/python tests/workspace.py E0-A 1440
```

Choose `E7-setup` for native chat providers with an independent indexing provider. Choose `E6-B` for split credentials, stale checks and rotation. Choose `E0-A` for setup, indexing, chat, versions and evaluation, `E0-B` for settings
validation and session recovery, `E0-C` for chat stream and response API failures,
or `E0-D` for a failed embedding, denied cross-organization retry and successful owner retry. Run each at
both widths. For Dashboard select `E1-A` for login and navigation, `E1-B` for
retained activity and vote replacement, `E1-C` for a delayed response during a tenant
switch, or `E1-D` for empty and populated activity.
For Knowledge select `E2-A` for uploads, jobs and filters, `E2-B` for the saved page reader, `E2-C` for Draft
retrieval, or `E2-D` for organization isolation. For Channels and Tools select `E3-A` for answer settings,
`E3-B` for tool switches and racing turns, `E3-C` for web and connector setup, `E3-D` for roles and key scope,
`E3-E` for Slack, `E3-F` for Gmail, `E3-I` for Telegram, `E3-J` for Monid, `E3-K` for Langfuse, `E3-L` for API keys, `E3-M` for Vapi, `E3-N` for WhatsApp or `E3-O` for an agent that publishes. Choose `E8-A` for evaluations: generated questions, a visitor’s answer as a test, two runs, how to fix the failures and the comparison. Choose `E8-B` for tools in evaluations: a tool on Practice, a question that expects it, a run that fails, a fix and a run that passes. Choose `E3-G` to publish a Custom API write, rotate credentials, save a
read-only version and check channel pins, filters and organization isolation. Choose `E3-H` for Slack, Gmail, Telegram and WhatsApp
delivery through the worker and the Conversations page. These journeys use local fakes for external services.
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
