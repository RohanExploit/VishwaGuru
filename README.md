<p align="center">
  <img src="./assets/readme/hero.svg" width="100%"
       alt="VishwaGuru — AI-powered civic action platform for India. Citizens report issues; AI generates action plans, WhatsApp messages, and email drafts.">
</p>

<p align="center">
  <a href="https://github.com/RohanExploit/VishwaGuru/stargazers">
    <img src="https://img.shields.io/github/stars/RohanExploit/VishwaGuru?style=flat-square&color=FF6B00&labelColor=0D1117" alt="Stars">
  </a>
  <a href="https://github.com/RohanExploit/VishwaGuru/issues">
    <img src="https://img.shields.io/github/issues/RohanExploit/VishwaGuru?style=flat-square&color=1A7FE8&labelColor=0D1117" alt="Issues">
  </a>
  <img src="https://img.shields.io/badge/Python-3.8+-3776AB?style=flat-square&labelColor=0D1117&logo=python&logoColor=white" alt="Python">
  <img src="https://img.shields.io/badge/React-18+-61DAFB?style=flat-square&labelColor=0D1117&logo=react&logoColor=61DAFB" alt="React">
  <img src="https://img.shields.io/badge/FastAPI-009688?style=flat-square&labelColor=0D1117&logo=fastapi&logoColor=white" alt="FastAPI">
  <img src="https://img.shields.io/badge/License-AGPL--3.0-22C55E?style=flat-square&labelColor=0D1117" alt="License">
  <img src="https://visitor-badge.laobi.icu/badge?page_id=RohanExploit.VishwaGuru&style=flat-square" alt="Visitors">
</p>

---

## Try it

**Live app: https://vishwaguru.onrender.com**

**Civic help desk: https://vishwaguru.onrender.com/agents/index.html**

It runs on free hosting, so the first request after a quiet spell can take up to a minute while the server wakes up. API health: https://vishwaguru-backend.onrender.com/health

---

## What's new (December 2026)

- **[Civic help desk](https://vishwaguru.onrender.com/agents/index.html):** five AI agents that run in your browser, and a plain form that needs no AI. They find the responsible office, show the rule behind it, write the complaint and say when to ask again, in English, Hindi and Marathi. They work with no AI key in guided mode, or with an AI model you connect.
- **Agents that work across websites:** any site's agent can ask VishwaGuru which office is responsible, after its visitor agrees. The demo site in [`demo/shanti-nagar-residents`](./demo/shanti-nagar-residents) does this.
- **Find My MLA works again:** the lookup had stopped finding any pincode. All 20 sample pincodes now return their MLA.
- **Updated MLA names:** six of the 19 names now match the November 2024 election results.
- **Real numbers on the home page:** the count comes from the database. It used to start from a typed-in 1240.
- **Better pincode ranges:** Satara, Kolhapur and Solapur pincodes no longer match Thane.

Both agent sites pass the [agentic-web conformance check](https://github.com/cognizant-ai-labs/agentic-web/blob/main/conformance/README.md) in Chrome with a scripted model, and it runs again on every pull request that changes them.

**Not tested yet:** a chat with a hosted AI model, and the Hindi and Marathi text, which a native speaker still has to read.

---

## What is VishwaGuru?

VishwaGuru is an open-source platform that makes civic action effortless for Indian citizens. You describe a local issue — a broken road, a water problem, a safety concern — and the AI generates a ready-to-send WhatsApp message, a formal email, and a full action plan targeting the right official.

> **Mission:** Make democracy accessible to every Indian citizen through technology.

---

## How it works

```
Citizen describes issue  →  VishwaGuru AI (Gemini)  →  Action plan + draft messages
        │                                                        │
   Web UI or                                         WhatsApp · Email · Representative
   Telegram Bot                                            contact details
```

1. **Report** — submit an issue via the web interface or Telegram bot
2. **AI Analysis** — Gemini API identifies the issue type and responsible authority
3. **Action Plan** — receive a structured plan with ready-to-send messages in the right language

---

## Key Features

| Feature | Description |
|---------|-------------|
| 🤖 **AI Action Plans** | Gemini-powered drafts: WhatsApp messages, formal emails, step-by-step action guides |
| 🧭 **Civic help desk** | Five AI agents and a plain form that find the office, write the complaint and plan the follow-up, in English, Hindi and Marathi |
| 📱 **Multi-Platform** | Report via modern React web app or Telegram bot — no learning curve |
| 🏛 **India-Centric** | Built around Indian governance structure, representatives, and languages |
| ⚡ **Production-Ready** | SQLite for local dev, PostgreSQL for production; Firebase/Netlify/Render deploy |
| 🔒 **Open Source** | AGPL-3.0 — free, transparent, and community-driven |

---

## Agents in your browser

The civic help desk (`/agents/index.html`) runs five AI agents in the visitor's own browser: a front desk, a place finder, an office finder, a letter writer and a follow-up planner. They answer from VishwaGuru's own rules and show which rule they used. They can't send anything: the citizen edits the letter and sends it.

With no AI key the agents run in guided mode, which answers from the rules. The form on the same page needs no agents at all. Any other website's agent can ask three of the look-ups after its visitor agrees, and [`demo/shanti-nagar-residents`](./demo/shanti-nagar-residents) is an invented site that does so.

How it works, how to build it and what has not been tested yet: [`docs/CIVIC_DESK.md`](./docs/CIVIC_DESK.md).

---

## Where the project stands

- The home page shows real counts from the database. If the server can't be reached, the activity feed shows sample reports and labels them "Sample data".
- Office rules cover eight kinds of problem. Pincode and MLA data are small samples for Maharashtra.
- There are no email addresses or named officers for the offices, and no link to any government complaint system.

---

## Tech Stack

<p align="center">
  <img src="./assets/readme/section-stack.svg" width="100%"
       alt="Tech stack: React + Vite + Tailwind (frontend), Python + FastAPI (backend), SQLite + PostgreSQL (database), Google Gemini (AI), Telegram Bot, Firebase + Netlify + Render (deployment)">
</p>

---

## Quick Start

### 1 · Clone

```bash
git clone https://github.com/RohanExploit/VishwaGuru.git
cd VishwaGuru
```

### 2 · Configure environment

```bash
cp .env.example .env
```

Edit `.env`:

```env
TELEGRAM_BOT_TOKEN=your_bot_token
GEMINI_API_KEY=your_api_key
DATABASE_URL=sqlite:///./data/issues.db
```

### 3 · Backend

```bash
# Create virtual environment
python -m venv venv
venv\Scripts\activate          # Windows
# source venv/bin/activate     # Linux / macOS

pip install -r backend/requirements.txt

# Run (Windows)
set PYTHONPATH=backend & python -m uvicorn main:app --reload
```

Backend runs at `http://localhost:8000`

### 4 · Frontend

```bash
cd frontend
npm install
npm run dev
```

Frontend runs at `http://localhost:5173`

---

## Running Services

| Service | Command | URL |
|---------|---------|-----|
| Backend | `set PYTHONPATH=backend & python -m uvicorn main:app --reload` | `http://localhost:8000` |
| Frontend | `cd frontend && npm run dev` | `http://localhost:5173` |

---

## Deployment

| Platform | What deploys |
|----------|-------------|
| **Firebase** | Frontend hosting |
| **Netlify + Render** | Full-stack (static + API) |
| **Railway** | Containerized full-stack |

Deployment configs are in [`firebase.json`](./firebase.json), [`netlify.toml`](./netlify.toml), and [`render.yaml`](./render.yaml).

---

## Architecture

See [`ARCHITECTURE.md`](./ARCHITECTURE.md) for a full system diagram, data flow, and module breakdown.

---

## Contributing

Read [`CONTRIBUTING.md`](./CONTRIBUTING.md) for branch naming, commit style, and PR checklist.

---

## Contributors

- **[RohanExploit](https://github.com/RohanExploit)** — Creator & maintainer

---

## License

GNU Affero General Public License v3.0 — see [`LICENSE`](./LICENSE) for details.
