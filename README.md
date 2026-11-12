<p align="center">
  <img src="docs/banner.svg" alt="Meeting Copilot — Talk. We take the notes." width="100%">
</p>

<p align="center">
  <a href="#-quick-start"><img alt="Status" src="https://img.shields.io/badge/status-MVP-1f5d50?style=flat-square"></a>
  <img alt="Python" src="https://img.shields.io/badge/python-3.12-3776AB?style=flat-square&logo=python&logoColor=white">
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white">
  <img alt="React" src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black">
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-16-4169E1?style=flat-square&logo=postgresql&logoColor=white">
  <img alt="Whisper" src="https://img.shields.io/badge/speech--to--text-local%20Whisper-111827?style=flat-square">
  <img alt="OpenRouter" src="https://img.shields.io/badge/LLM-OpenRouter-1f5d50?style=flat-square">
  <img alt="Playwright" src="https://img.shields.io/badge/Meet%20bot-Playwright-2EAD33?style=flat-square&logo=playwright&logoColor=white">
</p>

<p align="center">
  <b>An AI note-taker for Google Meet calls and in-room meetings.</b><br>
  Invite the notetaker to your call like a colleague. It listens, transcribes, and turns the conversation into decisions, requirements and tasks,<br>
  each one linked to the exact moment it was said. You review, approve, and get back to work.
</p>

<p align="center">
  <a href="#-features">Features</a> ·
  <a href="#-the-notetaker-bot">Notetaker bot</a> ·
  <a href="#-how-it-works">How it works</a> ·
  <a href="#-accuracy-first">Accuracy</a> ·
  <a href="#-design">Design</a> ·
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
        <li><b>Notetaker bot</b>: paste a Google Meet link and <i>MohamedAiNoteTaker</i> joins the call as a participant, no extension needed</li>
        <li><b>Record this tab's call</b>: captures a Meet / Teams / Zoom web tab plus your mic, no bot in the call</li>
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
        <li><b>Search meetings</b>: find what was said or decided anywhere, and jump to the moment</li>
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
  <img src="docs/screenshots/search.png" alt="Search across meetings" width="49%">
</p>

---

## 🤖 The notetaker bot

Send a bot into the call instead of recording it yourself. It shows up in the participant list, takes the notes, and leaves on its own.

```mermaid
sequenceDiagram
    autonumber
    actor You
    participant App as Meeting Copilot
    participant Bot as Notetaker bot<br/>(headless Chrome)
    participant Meet as Google Meet
    You->>App: Paste the Meet link → Send notetaker
    App->>Bot: Start (bot worker)
    Bot->>Meet: Join as “MohamedAiNoteTaker”<br/>camera & mic off
    Meet-->>You: “Ask to join”
    You->>Meet: Admit
    Bot->>Meet: Chat: “I'm taking notes…” · turn on captions
    loop During the call
        Meet-->>Bot: Participants' audio + live captions (who's speaking)
        Bot->>App: Stream audio over WebSocket
    end
    Note over Bot,Meet: Everyone left · removed · 5 min of silence · 4 h max
    Bot->>App: Leave → send captions
    App->>App: Whisper → speaker names from captions → AI report
    App-->>You: Report + draft tasks to review
```

- **Visible, never hidden**: it joins under its own name, announces itself in the chat, and anyone can remove it.
- **Real speaker names**: it reads Meet's live captions, so the transcript says *Mohamed* instead of *Speaker 1*, and people seen in the call become meeting participants automatically.
- **Leaves on its own**: when everyone else has gone (participant count), after 5 minutes of silence, or after 4 hours.
- **Live status in the app**: Starting → Joining → Waiting to be admitted → Taking notes → Done, with a **Remove bot** button.

> [!NOTE]
> Google turns away anonymous guests coming from automated browsers, so the bot needs its own Google account. It's signed in once and then runs headless (no window). See [setting up the bot](#-setting-up-the-notetaker-bot).

---

## 🔄 How it works

```mermaid
flowchart LR
    BOT["🤖 Notetaker bot<br/>in Google Meet"] --> L
    A["🎧 Meet tab audio<br/>+ microphone"] --> L["⚡ Live stream<br/>WebSocket"]
    U["📁 Upload / 📝 transcript"] --> I
    L --> I["🎛️ ffmpeg<br/>16 kHz mono"]
    I --> W["🗣️ Whisper<br/>(local)"]
    W --> D["👥 Speaker<br/>diarization"]
    D --> X["🧠 LLM extraction<br/>(OpenRouter)"]
    BOT -. "captions: who is speaking" .-> D
    X --> V{"🛡️ Verifier<br/>(plain code)"}
    V -- evidence found --> R["📄 Report<br/>pending review"]
    V -- no evidence --> Z["🗑️ Dropped"]
    R --> H["🧑‍💻 You approve"]
    H --> B["📋 Task board"]
```

1. **Capture.** The bot (or your browser) streams audio to the server. Recording from a tab or mic shows a live transcript within seconds.
2. **Transcribe.** When the call ends, the full recording is re-transcribed by Whisper **on your machine** with word timestamps. Speakers are named from Meet's captions (bot) or separated by diarization.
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

## 🎨 Design

The interface is built around one job: checking what the AI extracted against what people actually said.

<p align="center">
  <img src="docs/screenshots/overview.png" alt="Overview with the review queue" width="49%">
  <img src="docs/screenshots/signin.png" alt="Sign-in screen" width="49%">
</p>

- **Speech looks like speech.** Interface text is set in *Schibsted Grotesk*; anything someone said out loud (transcript lines, evidence quotes, spoken deadlines) is set in the serif *Newsreader*, so a quote is never confused with UI.
- **Evidence is highlighted, like marked-up minutes.** Quotes carry a highlighter stroke and a clickable timecode that plays that moment. It's the one loud element on the page; everything else stays quiet.
- **Spruce green for work, red only for live.** Actions, focus and timecodes use spruce (`#1f5d50`); red is kept for recording and destructive actions. Light and dark themes share the same tokens (`frontend/src/index.css`).
- **Review comes first.** The overview opens on the reports waiting for review, the sidebar shows the pending count, and a sticky bar on each report approves every unflagged item in one click. Empty report sections fold into the contents list instead of filling the page.
- **Works on a phone.** The sidebar becomes a slide-out menu below 1024 px, tables scroll inside their card, and nothing scrolls sideways at 375 px. Keyboard focus is always visible and reduced-motion is respected.

The design direction came from Anthropic's [`frontend-design`](https://github.com/anthropics/skills/tree/main/skills/frontend-design) skill, which is checked in at `.claude/skills/frontend-design/` so Claude Code picks it up for future UI work in this repo.

---

## 🚀 Quick start

**Requirements:** Docker, [uv](https://docs.astral.sh/uv/), Node 20+, ffmpeg (`brew install ffmpeg`), Google Chrome (used by the bot and for tab capture).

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
make dev          # Postgres + Redis, API :8010, worker, bot worker, web :5180
```

Open **http://localhost:5180** → create an account → add your teammates → **Meetings** → **Send notetaker** → paste a Meet link.

> [!TIP]
> No meeting handy? `make sample` generates `samples/sample_meeting.wav`, a 50-second scripted meeting spoken by macOS voices. Upload it to see the whole pipeline.

### 🤖 Setting up the notetaker bot

One-time setup, about 2 minutes:

1. Create a Google account for the bot (e.g. a free Gmail named *MohamedAiNoteTaker*).
2. Sign it into the bot's own Chrome profile. A normal Chrome window opens; sign in, then quit it with <kbd>⌘</kbd> <kbd>Q</kbd>:
   ```bash
   make bot-login
   ```
3. That's it. `make dev` runs the bot worker, or start it alone with `make bot`. It runs headless from now on.

Then: **Meetings → Send notetaker → paste the Meet link → Admit the bot in Meet.**

> [!TIP]
> Google ties a sign-in to the profile where it happened, so copying an existing Chrome profile (`make bot-use-profile NAME="…"`) still asks for the password once. If the bot ever fails to join, it saves a screenshot of what it saw in `backend/data/bot-debug/`.

<details>
<summary><b>📞 Recording a call without the bot</b></summary>

1. Join the call in a Chrome tab.
2. In Meeting Copilot, open your meeting → **Record a call tab** → **Choose meeting tab & start**.
3. Pick the **Chrome tab** with the call and switch on **“Also share tab audio”**.
4. Click **Stop & analyze** when you're done, or use Chrome's *Stop sharing*.

Recording is always visible and started by you. Let participants know they're being recorded.
</details>

<details>
<summary><b>⚙️ Configuration</b></summary>

| Variable | Purpose |
| --- | --- |
| `OPENROUTER_API_KEY` / `OPENROUTER_MODEL` | LLM for extraction. Any OpenRouter model id. `:free` models work but are slower and rate-limited. |
| `OPENROUTER_FALLBACK_MODELS` | Up to 2 comma-separated models, tried when the main one is busy or returns nothing. |
| `LLM_REASONING` | `off` (default) stops reasoning models from spending their whole budget thinking; or `low` / `medium` / `high`. |
| `LLM_RPM` | Requests per minute the pipeline allows itself (free tier ≈ 20). |
| `WHISPER_MODEL` | `tiny` → `large-v3`. `small` is a good CPU default. `WHISPER_DEVICE=mps` tries Apple-GPU acceleration. |
| `HF_TOKEN` | Enables speaker diarization (pyannote). Accept the [model terms](https://huggingface.co/pyannote/speaker-diarization-3.1), then `cd backend && uv sync --extra diarization`. Without it, audio is attributed to “Unknown Speaker”. |
| `STORAGE_BACKEND` | `local` (default) or `s3` with `S3_*` variables. |
| `BOT_HEADLESS` | `true` (default) runs the bot with no window; `false` shows its Chrome window for debugging. |
| `BOT_DEFAULT_NAME` | Name used when the bot joins as a guest (a signed-in bot shows its Google account name). |
| `BOT_ADMIT_TIMEOUT_S` / `BOT_ALONE_TIMEOUT_S` / `BOT_SILENCE_TIMEOUT_S` | How long it waits to be admitted (600), stays after everyone leaves (120), and stays in a silent call (300). |
| `BOT_MAX_HOURS` / `BOT_MAX_CONCURRENT` | Longest meeting (4 h) and how many bots run at once (3). |
</details>

<details>
<summary><b>🔒 Privacy</b></summary>

- Audio never leaves your server: transcription runs locally with Whisper.
- Only transcript **text** is sent to the LLM you configure.
- There's no hidden recording: capture is always started by a person, and the bot joins under its own name and announces itself in the chat.
- The bot's Google sign-in lives in `backend/data/bot-profile/` on your machine and is never committed.
- Workspace-scoped access control: owner / admin / member / viewer.
</details>

---

## 🧱 Tech stack

| Layer | Tools |
| --- | --- |
| **Frontend** | React 19 · TypeScript · Vite · Tailwind CSS v4 · Radix UI · TanStack Query · Zustand · dnd-kit · self-hosted Schibsted Grotesk + Newsreader (Fontsource) |
| **Backend** | Python 3.12 · FastAPI · SQLAlchemy 2 (async) · Alembic · Pydantic v2 · arq workers · WebSockets |
| **AI** | faster-whisper (local STT) · pyannote (diarization) · OpenRouter (any LLM) |
| **Meet bot** | Playwright + Google Chrome · in-page WebRTC audio capture · live-caption speaker names |
| **Data** | PostgreSQL 16 (full-text search) · Redis · local disk or S3 for recordings |

Providers sit behind small interfaces in `backend/app/providers/`, so the speech-to-text or LLM vendor can be swapped without touching the pipeline.

<details>
<summary><b>📁 Project structure</b></summary>

```
meeting-copilot/
├── backend/
│   ├── app/
│   │   ├── api/            # REST + live WebSocket endpoints
│   │   ├── bot/            # Google Meet notetaker (join, audio capture, captions)
│   │   ├── models/         # SQLAlchemy models
│   │   ├── pipeline/
│   │   │   ├── process.py  # ingest → transcribe → diarize → extract
│   │   │   └── extract/    # prompts, schemas, verifier, assignees, deadlines, dedupe
│   │   ├── providers/      # stt · diarization · llm · storage
│   │   └── workers/        # arq jobs: pipeline worker + bot worker
│   ├── alembic/            # migrations
│   └── tests/              # rules + end-to-end golden tests
├── frontend/src/
│   ├── features/           # meetings · tasks · search · team · overview
│   ├── components/         # UI kit (buttons, fields, evidence quotes, badges)
│   └── lib/                # API client, queries, types
├── scripts/                # sample meeting generator, README screenshot capture
├── .claude/skills/         # frontend-design skill used for the UI
└── docker-compose.yml
```
</details>

```bash
make test         # backend tests (Postgres required: `make infra`) + frontend type-check
```

To refresh the screenshots in `docs/screenshots/` after a UI change, run this against your local `make dev` with an existing local account (it signs in with a short-lived token minted from your own `JWT_SECRET`):

```bash
cd backend && PYTHONPATH=. uv run python ../scripts/screenshots.py --email you@example.test
```

---

## 🗺️ Roadmap

- [x] **Phase 1: Core meeting intelligence.** Capture, transcription, extraction, verification, review, report, tasks, search.
- [x] Google Meet / Teams / Zoom web capture via tab audio
- [x] **Notetaker bot for Google Meet**: joins as a participant, names speakers from captions, leaves on its own
- [ ] Calendar auto-join: invite the bot's email to an event and it joins at start time
- [ ] Notetaker bot for Microsoft Teams and Zoom web
- [ ] **Phase 2: Live assistant.** Chrome extension with an in-call floating panel and live task detection
- [ ] **Phase 3: Project intelligence.** Memory across meetings, evolving requirements, decision history, *“ask your meetings”* chat
- [ ] **Phase 4: Integrations.** Jira, Linear, Slack, GitHub, calendar sync, reminders
- [ ] **Phase 5: Desktop app.** System audio for any app (Zoom desktop, Discord…), global shortcuts

<p align="center"><img src="docs/screenshots/board.png" alt="Task board" width="92%"></p>

<p align="center"><sub>Built by <a href="https://github.com/PIRATE001d">@PIRATE001d</a></sub></p>
