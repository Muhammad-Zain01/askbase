<div align="center">

<img src="frontend/public/logo.svg" alt="AskBase logo" width="96" height="96">

# AskBase

**Open-source AI agent with your knowledge, your tools and built-in evaluations.**

Add your documents and websites, extend the agent with your own tools in code,<br>
and check its answers before you publish. Run it on your computer or your server.

[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
![Self-hosted](https://img.shields.io/badge/self--hosted-Docker-2496ED?logo=docker&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![LangGraph](https://img.shields.io/badge/LangGraph-1C3C3C?logo=langgraph&logoColor=white)
![Qdrant](https://img.shields.io/badge/Qdrant-DC244C?logo=qdrant&logoColor=white)

[🚀 Quick start](#-quick-start) •
[✨ What you get](#-what-you-get) •
[🧩 Your own tools](#-add-your-own-tools) •
[📸 Screenshots](#-screenshots) •
[📖 Guide](docs/GUIDE.md)

<br>

<img src="docs/screenshots/inspector.png" alt="A cited answer in AskBase beside the retrieval inspector" width="900">

</div>

---

## 💡 Why AskBase

Getting an agent to work on your own data takes a lot of setup before you can tell whether its answers are any good.
You need ingestion, search, an agent loop, citations, testing and somewhere to host it. AskBase comes with those
already connected.

## ✨ What you get

### 📚 Your knowledge

- Upload PDF, Word (`.docx`), Markdown and text files, or import pages from a website.
- Answers link to the exact passages they used, and say so when the documents do not cover a question.
- Inspect what was retrieved, how it ranked and what reached the model.

### 🧩 Your tools

- Web search, news, page reading, site mapping, crawling and research through Firecrawl or Context.dev.
- Connect read-only MCP servers and custom HTTPS APIs that read or change data, or add tools in Python.
- Owners and admins can switch individual tools on or off for draft chat.
- Each reply runs within a fixed budget of tool calls, model calls and time.

Draft chat follows those switches. A published version uses only the web, MCP and API tools you chose for it.

### 🧪 Built-in evaluations

- Generate test questions from your sources, or write your own, and approve the ones you trust.
- Score answers with Ragas, and measure retrieval against passages you label.
- Compare your draft with a published version before visitors see a change.

### 🚢 And everything around it

| | |
| --- | --- |
| **Dashboard** | See the version each enabled channel serves, daily visitor activity, unanswered questions and feedback. Owners and admins can also review usage and spend. |
| **Versions** | Work on a private draft, publish a fixed copy and pin a channel to an earlier one when needed. |
| **Channels** | Turn on a hosted chat page, a website widget, OpenAI-compatible Chat Completions and Responses for text, and Slack and Gmail for allowed people, each with its own switch. |
| **Visitor history** | Review conversations and feedback, and turn questions into test cases. |
| **Teams** | Each organization has its own sources, settings and member roles. |
| **Models** | Choose OpenAI, Anthropic, Gemini or OpenRouter for chat. Configure indexing and evaluation models separately. |
| **Control** | Self-hosted, with model provider keys encrypted per organization. |

## 📸 Screenshots

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/ingestion.png" alt="Knowledge page listing indexed documents"><br>
      <b>📚 Knowledge</b><br><sub>Manage the documents and websites in your draft.</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/chat.png" alt="Chat with cited answers"><br>
      <b>💬 Chat</b><br><sub>Answers cite the passages they came from.</sub>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/screenshots/questions.png" alt="Evaluation questions with review status"><br>
      <b>🧪 Evaluations</b><br><sub>Approve the questions you trust, then run them.</sub>
    </td>
    <td align="center">
      <img src="docs/screenshots/versions.png" alt="List of published versions"><br>
      <b>🚢 Versions</b><br><sub>Visitors only see what you publish.</sub>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/screenshots/hosted.png" alt="Hosted public assistant page"><br>
      <b>🤖 Hosted assistant</b><br><sub>A public chat page for a published version.</sub>
    </td>
    <td align="center">
      <img src="docs/screenshots/visitors.png" alt="Visitor conversations with feedback"><br>
      <b>👀 Conversations</b><br><sub>See what people ask and how they rate the answers.</sub>
    </td>
  </tr>
</table>

<sub>Screenshots use fictional sample data and scripted answers.</sub>

## 🚀 Quick start

You need **Git**, **Bash**, **Docker** with Compose, and an [OpenRouter](https://openrouter.ai) or [OpenAI](https://platform.openai.com) API key.

```bash
git clone https://github.com/Muhammad-Zain01/askbase.git
cd askbase
./setup.sh
```

Then open **http://127.0.0.1:8000**, create your organization and add your provider key.

To try AskBase, open **Knowledge → Add source → Web pages** and paste a public URL. Once indexing finishes, open **Chat**, ask a question about the page and check the citation.

The same installer works on a VPS. It only listens on the server's loopback address, so see [VPS access](docs/GUIDE.md#vps-access) for how to reach it.

### 🛠️ Everyday commands

| Command | What it does |
| --- | --- |
| `./setup.sh status` | Show container status and health |
| `./setup.sh logs` | Follow recent logs |
| `./setup.sh stop` | Stop services and keep your data |
| `./setup.sh backup` | Take a snapshot of the installation |
| `./setup.sh update` | Back up, pull the latest code and rebuild |

## 🧩 Add your own tools

A tool is an `Operation`: a name, a description, a typed input and a function that returns evidence the agent can
cite. This one looks up an order.

<details>
<summary><b>Example: <code>backend/app/tools/orders.py</code></b></summary>

```python
from pydantic import BaseModel, ConfigDict

from app.schemas.rag import Citation
from app.tools.runtime import Operation, ToolGroup


class Order(BaseModel):
    model_config = ConfigDict(extra="forbid")
    number: int


def orders_group(turn, service, question):
    async def look_up(args):
        status = "Shipped"  # call your own system here
        return [Citation(
            id=1, kind="tool", point_id=str(args.number), filename=f"Order {args.number}",
            text=status, page=None, chunk=1, chunk_size=len(status), chunk_overlap=0, score=None,
        )]

    return ToolGroup([Operation(
        operation_id="shop.order",
        name="look_up_order",
        description="Read the current status of an order.",
        schema=Order,
        kind="tool",
        connection_id="shop",
        check_access=lambda: None,  # raise here to revoke access
        identity=lambda args: args.number,
        execute=look_up,
    )])
```

Register it in `backend/app/tools/registry.py`:

```python
from app.tools.orders import orders_group

DRAFT_GROUPS = (web_group, remote_group, orders_group)
```

</details>

Restart the backend and enable the operation in **Tools** for each organization that needs it.
Check the organization and the signed-in user before returning private data. `turn.org_id` and `turn.user_id` are
bound by the server. [`tool_adapters.py`](backend/tests/tool_adapters.py) holds a fuller test adapter with call
limits and revocation.

## 🧠 How it works

1. **Add sources.** Upload files or import web pages into a private draft.
2. **Ask a question.** The agent searches your sources, uses the tools you enabled and cites what it found.
3. **Evaluate.** Run your approved questions and read the report.
4. **Publish when ready.** Visitors see the published version while you keep working on the draft.

## 🧱 Tech stack

| Layer | Tools |
| --- | --- |
| 🖥️ Frontend | React, TypeScript, Vite, Tailwind CSS |
| ⚡ Backend | FastAPI, SQLAlchemy, Alembic, PostgreSQL |
| 🧠 AI | LangChain, LangGraph, Ragas |
| 🗄️ Data and jobs | Qdrant, Redis, Celery |
| 📦 Deployment | Docker Compose |

## 👩‍💻 Development

```bash
python3.12 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements.txt
npm --prefix frontend ci
./run.sh
```

The app runs at `http://127.0.0.1:5173` with hot reload. The [guide](docs/GUIDE.md#run-the-checks) explains how to run the tests.

| Read | For |
| --- | --- |
| [📖 Guide](docs/GUIDE.md) | Installation, features, configuration and testing |
| [🎯 Spec](docs/SPEC.md) | Product goals and design |
| [🗺️ Process](docs/PROCESS.md) | Implementation phases |

## 🤝 Contributing

Issues and pull requests are welcome. Run the checks before opening a pull request.

## 📄 License

Licensed under the [MIT License](LICENSE). Authored by [Muhammad Zain](https://muhammad-zain.com). © 2026.

<div align="center">
<br>
<sub>If AskBase is useful to you, please ⭐ the repository.</sub>
</div>
