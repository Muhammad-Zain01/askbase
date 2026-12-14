<div align="center">

<img src="frontend/public/logo.svg" alt="AskBase logo" width="96" height="96">

# AskBase

**Ask your documents. Check every answer.**

A self-hosted AI assistant that answers questions about your documents and websites,<br>
and links each answer back to the passages it used.

[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
![Self-hosted](https://img.shields.io/badge/self--hosted-Docker-2496ED?logo=docker&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![LangGraph](https://img.shields.io/badge/LangGraph-1C3C3C?logo=langgraph&logoColor=white)
![Qdrant](https://img.shields.io/badge/Qdrant-DC244C?logo=qdrant&logoColor=white)

[🚀 Quick start](#-quick-start) •
[✨ Features](#-features) •
[📸 Screenshots](#-screenshots) •
[🧠 How it works](#-how-it-works) •
[📖 Guide](docs/GUIDE.md)

<br>

<img src="docs/screenshots/inspector.png" alt="A cited answer in AskBase beside the retrieval inspector" width="900">

</div>

---

## ✨ Features

| | |
| --- | --- |
| 📚 **Build a knowledge base** | Upload PDF, Markdown and text files, or import pages from a website. |
| 💬 **Chat with citations** | Ask follow-up questions and open the exact passage behind an answer. |
| 🔎 **Inspect retrieval** | See which passages were found, their ranks and scores, and what reached the model. |
| 🌐 **Search the web** | Connect Firecrawl or Context.dev in draft chat to find news, read pages, map sites and research topics. |
| 🧪 **Evaluate answers** | Generate or write test questions, score answers with Ragas and compare releases. |
| 🚢 **Publish releases** | Work on a private draft, then publish a fixed copy when it is ready. |
| 🤖 **Share your assistant** | Offer a hosted chat page, a website widget or an API. |
| 👀 **Learn from visitors** | Review conversations and feedback, and turn questions into test cases. |
| 👥 **Work across teams** | Give each organization its own sources, settings and member roles. |
| 🔐 **Keep control** | Run it on your own machine or server, with provider keys encrypted per organization. |

## 📸 Screenshots

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/ingestion.png" alt="Ingestion page listing indexed documents"><br>
      <b>📚 Ingestion</b><br><sub>Manage the documents and websites in your draft.</sub>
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
      <img src="docs/screenshots/releases.png" alt="List of published releases"><br>
      <b>🚢 Releases</b><br><sub>Visitors only see what you publish.</sub>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/screenshots/hosted.png" alt="Hosted public assistant page"><br>
      <b>🤖 Hosted assistant</b><br><sub>A public chat page for your live release.</sub>
    </td>
    <td align="center">
      <img src="docs/screenshots/visitors.png" alt="Visitor conversations with feedback"><br>
      <b>👀 Visitors</b><br><sub>See what people ask and how they rate the answers.</sub>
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

> [!TIP]
> No documents handy? Upload [`sample-support-handbook.md`](sample-support-handbook.md) and ask *“How long is the Larkwell trial?”*

The same installer works on a VPS. It only listens on the server's loopback address, so see [VPS access](docs/GUIDE.md#vps-access) for how to reach it.

### 🛠️ Everyday commands

| Command | What it does |
| --- | --- |
| `./setup.sh status` | Show container status and health |
| `./setup.sh logs` | Follow recent logs |
| `./setup.sh stop` | Stop services and keep your data |
| `./setup.sh backup` | Take a snapshot of the installation |
| `./setup.sh update` | Back up, pull the latest code and rebuild |

## 🧠 How it works

```mermaid
flowchart LR
    A[📄 Documents<br>and websites] --> B[⚙️ Celery worker<br>chunk and embed]
    B --> C[(🗂️ Draft<br>collection)]
    C -- publish --> D[(🔒 Release<br>collection)]
    C --> E[🤖 LangGraph agent]
    D --> E
    E --> F[💬 Answer<br>with citations]
```

1. **📥 Ingest.** A background worker extracts text, splits it into chunks and stores embeddings in Qdrant.
2. **💡 Answer.** One agent searches the knowledge base, refines the search when needed and cites its sources.
3. **📏 Evaluate.** Approved questions run through the same pipeline, and Ragas scores the results.

## 🧱 Tech stack

| Layer | Tools |
| --- | --- |
| 🖥️ Frontend | React, TypeScript, Vite, Tailwind CSS |
| ⚡ Backend | FastAPI, SQLAlchemy, Alembic, SQLite |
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

Released under the [MIT License](LICENSE). © 2026 Muhammad Zain.

<div align="center">
<br>
<sub>If AskBase is useful to you, please ⭐ the repository.</sub>
</div>
