<p align="center">
  <img src="docs/banner.svg" alt="Meeting Copilot — Talk. We take the notes." width="100%">
</p>

<p align="center">
  <a href="#-quick-start"><img alt="Status" src="https://img.shields.io/badge/status-MVP-6d5dfc?style=flat-square"></a>
  <img alt="Python" src="https://img.shields.io/badge/python-3.12-3776AB?style=flat-square&logo=python&logoColor=white">
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white">
  <img alt="React" src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black">
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-16-4169E1?style=flat-square&logo=postgresql&logoColor=white">
  <img alt="Whisper" src="https://img.shields.io/badge/speech--to--text-local%20Whisper-111827?style=flat-square">
  <img alt="OpenRouter" src="https://img.shields.io/badge/LLM-OpenRouter-8b5cf6?style=flat-square">
</p>

<p align="center">
  <b>An AI note-taker for Google Meet calls and in-room meetings.</b><br>
  It listens, transcribes, and turns the conversation into decisions, requirements and tasks,<br>
  each one linked to the exact moment it was said. You review, approve, and get back to work.
</p>

<p align="center">
  <a href="#-features">Features</a> ·
  <a href="#-how-it-works">How it works</a> ·
  <a href="#-accuracy-first">Accuracy</a> ·
  <a href="#-quick-start">Quick start</a> ·
  <a href="#-roadmap">Roadmap</a>
</p>

<br>

<p align="center">
  <img src="docs/screenshots/report.png" alt="Meeting report" width="92%">
</p>

---

## ✨ Features

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🎙️ Capture anything</h3>
      <ul>
        <li><b>Google Meet / Teams / Zoom web</b>: records the call tab's audio plus your mic, no bot joins the call</li>
        <li><b>In the room</b>: a laptop mic for in-person meetings</li>
        <li><b>Upload</b> MP3, WAV, M4A, MP4, WebM… or <b>paste</b> a transcript / VTT export</li>
        <li>Live transcript while you talk; the full re-transcription runs when you stop</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>🧠 Understands, not just summarizes</h3>
      <ul>
        <li>Executive summary, key points, <b>decisions</b> (final vs provisional)</li>
        <li><b>Features & requirements</b> grouped by module, with status</li>
        <li>Problems, blockers, open questions & follow-ups</li>
        <li>A 14-section report, exportable to Markdown</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>✅ Tasks with the right owner</h3>
      <ul>
        <li>Detects direct assignments, volunteers and self-commitments</li>
        <li>“By Friday” becomes a real date in the meeting's timezone</li>
        <li>No owner said? It stays <b>unassigned</b>: never guessed</li>
        <li>Drafts → you approve → published to the board</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>📋 Built-in task workspace</h3>
      <ul>
        <li>Kanban, list and calendar views with drag & drop</li>
        <li>Comments, full change history, AI vs manual badges</li>
        <li>Every task links back to its meeting & quote</li>
        <li>Searchable knowledge base across all meetings</li>
      </ul>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/review-tasks.png" alt="Review extracted tasks" width="49%">
  <img src="docs/screenshots/transcript.png" alt="Transcript with speakers and audio" width="49%">
</p>
<p align="center">
  <img src="docs/screenshots/capture.png" alt="Capture a Google Meet call" width="49%">
  <img src="docs/screenshots/search.png" alt="Knowledge base search" width="49%">
</p>

---

## 🔄 How it works

```mermaid
flowchart LR
    A["🎧 Meet tab audio<br/>+ microphone"] --> L["⚡ Live preview<br/>WebSocket"]
    U["📁 Upload / 📝 transcript"] --> I
    L --> I["🎛️ ffmpeg<br/>16 kHz mono"]
    I --> W["🗣️ Whisper<br/>(local)"]
    W --> D["👥 Speaker<br/>diarization"]
    D --> X["🧠 LLM extraction<br/>(OpenRouter)"]
    X --> V{"🛡️ Verifier<br/>(plain code)"}
    V -- evidence found --> R["📄 Report<br/>pending review"]
    V -- no evidence --> Z["🗑️ Dropped"]
    R --> H["🧑‍💻 You approve"]
    H --> B["📋 Task board"]
```

1. **Capture.** Audio streams to the server. You see a live transcript within seconds.
2. **Transcribe.** When you stop, the full recording is re-transcribed by Whisper **on your machine** with word timestamps, and speakers are separated.
3. **Extract.** An LLM reads the transcript in overlapping windows and proposes structured items as strict JSON.
4. **Verify.** Deterministic code checks every proposal against the transcript before anything is saved.
5. **Review.** Everything lands as *pending*. Approve in bulk or edit; only approved tasks reach the board.

---

## 🛡️ Accuracy first

> [!IMPORTANT]
> The LLM **proposes**; code **verifies**. Nothing the model says is stored unless it can be traced back to what was actually said.

| Rule | What happens |
| --- | --- |
| **Every item needs evidence** | Each item cites transcript lines; quotes are fuzzy-matched against them. Invented items are dropped and logged. |
| **Owners must be provable** | *“Mohamed, can you…”* → Mohamed. *“I'll take care of it”* → the identified speaker. A mere mention is not ownership. Unclear → unassigned + flagged. |
| **Dates are computed, not generated** | The model copies the spoken phrase; code resolves it against the meeting date. *“Next Monday”* or *“before the next meeting”* are flagged for confirmation. |
| **No invented urgency** | Priority is “stated” only when someone said it. Inferred priorities are marked AI-suggested; inferred *critical* is downgraded. |
| **No duplicates** | Repeated mentions merge into one item (the latest deadline or owner wins, and the change is noted). Similar open tasks from past meetings are flagged. |
| **Humans keep the last word** | Re-running the AI never overwrites anything you approved or edited. Every change is recorded in history. |

Live example from the sample meeting (real model output, after verification):

| Said in the meeting | Result |
| --- | --- |
| *“Mohamed, can you handle the authentication API?”* | ✅ **Mohamed**, direct assignment |
| *“Youssef should finish the Stripe integration by Friday. This is high priority.”* | ✅ **Youssef**, due **Nov 13**, priority **high (stated)** |
| *“Someone needs to investigate the checkout bug.”* | ⚪ Unassigned (*“someone”*) |
| *“I will send the report tomorrow.”* (speaker not identified) | ⚠️ Due **Nov 12**, unassigned, flagged for review |

---

## 🚀 Quick start

**Requirements:** Docker, [uv](https://docs.astral.sh/uv/), Node 20+, ffmpeg (`brew install ffmpeg`), Chrome or Edge for call capture.

```bash
git clone https://github.com/PIRATE001d/meeting-copilot.git
cd meeting-copilot
make setup        # installs backend + frontend deps, creates .env
```

Add your [OpenRouter](https://openrouter.ai/keys) key to `.env`:

```ini
OPENROUTER_API_KEY=sk-or-...
OPENROUTER_MODEL=nvidia/nemotron-3.5-super-vl:free
OPENROUTER_FALLBACK_MODELS=baidu/ernie-5.5-flash-preview:free,google/gemma-4-31b-it:free
```

```bash
make dev          # Postgres + Redis, API :8010, worker, web :5180
```

Open **http://localhost:5180** → create an account → add your teammates → **New meeting** → **Online call (Meet)**.

> [!TIP]
> No meeting handy? `make sample` generates `samples/sample_meeting.wav`, a 50-second scripted meeting spoken by macOS voices. Upload it to see the whole pipeline.

<details>
<summary><b>📞 Recording a Google Meet call</b></summary>

1. Join the call in a Chrome tab.
2. In Meeting Copilot, open your meeting → **Online call (Meet)** → **Choose meeting tab & start**.
3. Pick the **Chrome tab** with the call and switch on **“Also share tab audio”**.
4. Click **Stop & analyze** when you're done, or use Chrome's *Stop sharing*.

Recording is always visible and started by you. Let participants know they're being recorded.
</details>

<details>
<summary><b>⚙️ Configuration</b></summary>

| Variable | Purpose |
| --- | --- |
| `OPENROUTER_API_KEY` / `OPENROUTER_MODEL` | LLM for extraction. Any OpenRouter model id. `:free` models work but are slower and rate-limited. |
| `OPENROUTER_FALLBACK_MODELS` | Up to 2 comma-separated models, tried when the main one is busy. |
| `LLM_RPM` | Requests per minute the pipeline allows itself (free tier ≈ 20). |
| `WHISPER_MODEL` | `tiny` → `large-v3`. `small` is a good CPU default. `WHISPER_DEVICE=mps` tries Apple-GPU acceleration. |
| `HF_TOKEN` | Enables speaker diarization (pyannote). Accept the [model terms](https://huggingface.co/pyannote/speaker-diarization-3.1), then `cd backend && uv sync --extra diarization`. Without it, audio is attributed to “Unknown Speaker”. |
| `STORAGE_BACKEND` | `local` (default) or `s3` with `S3_*` variables. |
</details>

<details>
<summary><b>🔒 Privacy</b></summary>

- Audio never leaves your server: transcription runs locally with Whisper.
- Only transcript **text** is sent to the LLM you configure.
- There's no hidden recording: capture is always started and stopped by a person.
- Workspace-scoped access control: owner / admin / member / viewer.
</details>

---

## 🧱 Tech stack

| Layer | Tools |
| --- | --- |
| **Frontend** | React 19 · TypeScript · Vite · Tailwind CSS v4 · Radix UI · TanStack Query · Zustand · dnd-kit |
| **Backend** | Python 3.12 · FastAPI · SQLAlchemy 2 (async) · Alembic · Pydantic v2 · arq workers · WebSockets |
| **AI** | faster-whisper (local STT) · pyannote (diarization) · OpenRouter (any LLM) |
| **Data** | PostgreSQL 16 (full-text search) · Redis · local disk or S3 for recordings |

Providers sit behind small interfaces in `backend/app/providers/`, so the speech-to-text or LLM vendor can be swapped without touching the pipeline.

<details>
<summary><b>📁 Project structure</b></summary>

```
meeting-copilot/
├── backend/
│   ├── app/
│   │   ├── api/            # REST + live WebSocket endpoints
│   │   ├── models/         # SQLAlchemy models
│   │   ├── pipeline/
│   │   │   ├── process.py  # ingest → transcribe → diarize → extract
│   │   │   └── extract/    # prompts, schemas, verifier, assignees, deadlines, dedupe
│   │   ├── providers/      # stt · diarization · llm · storage
│   │   └── workers/        # arq background jobs
│   ├── alembic/            # migrations
│   └── tests/              # rules + end-to-end golden tests
├── frontend/src/
│   ├── features/           # meetings · tasks · knowledge · team · overview
│   ├── components/         # UI kit
│   └── lib/                # API client, queries, types
├── scripts/                # sample meeting generator
└── docker-compose.yml
```
</details>

```bash
make test         # backend tests (Postgres required: `make infra`) + frontend type-check
```

---

## 🗺️ Roadmap

- [x] **Phase 1: Core meeting intelligence.** Capture, transcription, extraction, verification, review, report, tasks, search.
- [x] Google Meet / Teams / Zoom web capture via tab audio
- [ ] **Phase 2: Live assistant.** Chrome extension with an in-call floating panel and live task detection
- [ ] **Phase 3: Project intelligence.** Memory across meetings, evolving requirements, decision history, *“ask your meetings”* chat
- [ ] **Phase 4: Integrations.** Jira, Linear, Slack, GitHub, calendar sync, reminders
- [ ] **Phase 5: Desktop app.** System audio for any app (Zoom desktop, Discord…), global shortcuts

<p align="center"><img src="docs/screenshots/board.png" alt="Task board" width="92%"></p>

<p align="center"><sub>Built by <a href="https://github.com/PIRATE001d">@PIRATE001d</a></sub></p>
