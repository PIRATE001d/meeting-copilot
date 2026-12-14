<p align="center">
  <img src="docs/banner.svg" alt="Saidso — Talk. We take the notes." width="100%">
</p>

<p align="center">
  <a href="#-quick-start"><img alt="Status" src="https://img.shields.io/badge/status-MVP-1f5d50?style=flat-square"></a>
  <img alt="Python" src="https://img.shields.io/badge/python-3.12-3776AB?style=flat-square&logo=python&logoColor=white">
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white">
  <img alt="React" src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black">
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-16-4169E1?style=flat-square&logo=postgresql&logoColor=white">
  <img alt="Whisper" src="https://img.shields.io/badge/batch%20STT-local%20Whisper-111827?style=flat-square">
  <img alt="Deepgram" src="https://img.shields.io/badge/live%20STT-Deepgram%20Nova--3-13EF93?style=flat-square">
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
  <a href="#%EF%B8%8F-speech-to-text">Speech-to-text</a> ·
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
        <li><b>Live transcript</b> streamed by Deepgram with speaker turns as you talk; it becomes the meeting transcript, so the report starts the moment you stop</li>
        <li>English, French, Arabic and <b>Moroccan Darija</b>, mixed languages included</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>🧠 Understands, not just summarizes</h3>
      <ul>
        <li>Executive summary, key points, <b>decisions</b> (final vs provisional)</li>
        <li><b>Features & requirements</b> grouped by module, with status</li>
        <li>Problems, blockers, open questions & follow-ups</li>
        <li>A report organised as minutes, exportable to Markdown</li>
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
    participant App as Saidso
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
        Bot->>App: Stream ~128 ms audio chunks + captions over WebSocket
        App-->>You: Live transcript with speaker names (Deepgram streaming)
    end
    Note over Bot,Meet: Everyone left · removed · 5 min of silence · 4 h max
    Bot->>App: Leave → send captions
    App->>App: Live transcript → speaker names from captions → AI report
    App-->>You: Report + draft tasks to review
```

- **Visible, never hidden**: it joins under its own name, announces itself in the chat, and anyone can remove it.
- **Real speaker names**: it reads Meet's live captions, so the transcript says *Mohamed* instead of *Speaker 1*, and people seen in the call become meeting participants automatically.
- **Leaves on its own**: when everyone else has gone (participant count), after 5 minutes of silence, or after 4 hours.
- **Live transcript in the app**: while the bot is in the call, the meeting page shows what's being said with the speakers' Meet names, a second or two behind. Anyone with the meeting open can follow along.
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
    L -. "live preview" .-> DG["⚡ Deepgram<br/>streaming"]
    L --> I["🎛️ ffmpeg<br/>16 kHz mono"]
    I --> W["🗣️ Whisper (local)<br/>or Deepgram batch"]
    W --> D["👥 Speaker<br/>diarization"]
    D --> X["🧠 LLM extraction<br/>(OpenRouter)"]
    BOT -. "captions: who is speaking" .-> D
    X --> V{"🛡️ Verifier<br/>(plain code)"}
    V -- evidence found --> R["📄 Report<br/>pending review"]
    V -- no evidence --> Z["🗑️ Dropped"]
    R --> H["🧑‍💻 You approve"]
    H --> B["📋 Task board"]
```

1. **Capture.** The bot (or your browser) streams audio to the server, which forwards it to Deepgram for a live transcript with speaker turns in well under a second. Without a Deepgram key, a local Whisper rolling window does the live preview instead.
2. **Transcribe.** Audio is transcribed live by Deepgram streaming while the call runs, and that live transcript becomes the meeting transcript: no second pass, so the report starts right after the call. Speakers are named from Meet's captions (bot) or Deepgram's diarization. The audio is still stored for playback. If the live stream wasn't reliable (Deepgram fell back to local whisper, `LIVE_STT=whisper`, or `LIVE_AS_FINAL=false`), the recording is re-transcribed instead: by Whisper **on your machine** (default) or by Deepgram (`BATCH_STT=deepgram`).
3. **Extract.** An LLM reads the transcript in overlapping windows and proposes structured items as strict JSON.
4. **Verify.** Deterministic code checks every proposal against the transcript before anything is saved.
5. **Review.** Everything lands as *pending*. Approve in bulk or edit; only approved tasks reach the board.

---

## 🗣️ Speech-to-text

Two engines, picked per job. Both sit behind the same interface in `backend/app/providers/stt/`, so the browser, the bot and the pipeline don't care which one runs.

| | Live preview (`LIVE_STT`) | Recording (`BATCH_STT`) |
| --- | --- | --- |
| **Deepgram** (Nova-3, cloud) | Default. Streams over `wss://api.deepgram.com/v1/listen` with interim results, endpointing and live speaker labels. Participant names are sent as keyterms. | Optional. Uses Deepgram's speaker labels unless pyannote is configured, and merges pause-split utterances into sentences. |
| **Whisper** (faster-whisper, local) | Fallback: re-runs on a rolling 6–20 s window. Used automatically when there's no `DEEPGRAM_API_KEY` or Deepgram can't be reached. | Default. Runs on your machine, nothing leaves the server. |

- **Never stuck.** If the Deepgram socket drops, the server reconnects once and replays the missed audio with timestamps kept aligned; if that fails, the session carries on with Whisper and the app shows *Live preview degraded*.
- **Darija aware.** Pick *Moroccan Darija* on a meeting: Deepgram gets the regional `ar-MA` code for live streaming, Whisper gets base `ar`. *Auto-detect* uses Deepgram's `multi` mode for meetings that switch between Darija, French and English mid-sentence.
- **No dropped speech.** Silero VAD removes silence before Whisper, and Whisper's own no-speech gate is turned off so hard-to-transcribe speech (Darija, heavy accents) isn't cut out of the transcript.

Research notes and the rollout plan live in [`docs/realtime-transcript-plan.md`](docs/realtime-transcript-plan.md), [`docs/deepgram-open-questions.md`](docs/deepgram-open-questions.md) (language coverage, keyterms, diarization, pricing ≈ $0.011/min streaming with diarization) and an animated Whisper vs Deepgram explainer, [`docs/realtime-transcript-explainer.html`](docs/realtime-transcript-explainer.html).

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

- **Speech looks like speech.** Interface text is set in *Hanken Grotesk*; anything someone said out loud (transcript lines, evidence quotes, spoken deadlines) is set in the serif *Newsreader*, so a quote is never confused with UI.
- **Evidence is highlighted, like marked-up minutes.** Quotes carry a highlighter stroke and a clickable timecode that plays that moment. It's the one loud element on the page; everything else stays quiet.
- **Spruce green for work, red only for live.** Actions, focus and timecodes use spruce (`#1f5d50` light, `#96d2c2` dark) on a pale mint paper background; red is kept for recording and destructive actions. Light and dark themes share the same tokens (`frontend/src/index.css`), including `outline`, `topbar` and `mark-foreground`.
- **Flat and tight.** Hairline borders, almost no shadows, small corner radii (3–8 px), and a translucent top bar over the content panel.
- **Review comes first.** A meeting with anything pending opens on its Review tab: only the pending items, flagged first, with `j`/`k` to move and `a`/`r` to approve or reject, plus one click to approve everything unflagged. The report is the read view of the same items, and empty sections are left out.
- **Mixed scripts.** Quotes in Arabic script, Latin Darija and French sit side by side; speaker labels in the live view appear only once a second speaker is detected.
- **Works on a phone.** The sidebar becomes a slide-out menu below 1024 px, tables scroll inside their card, and nothing scrolls sideways at 375 px. Keyboard focus is always visible and reduced-motion is respected.

The design direction came from Anthropic's [`frontend-design`](https://github.com/anthropics/skills/tree/main/skills/frontend-design) skill, which is checked in at `.claude/skills/frontend-design/` so Claude Code picks it up for future UI work in this repo. The current look comes from a pass in [Google Stitch](https://stitch.withgoogle.com): the full design brief, with the design system and one prompt per screen, is in [`docs/stitch-design-brief.md`](docs/stitch-design-brief.md).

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

For the live transcript, add a [Deepgram](https://console.deepgram.com) key too (optional: without it, live preview falls back to local Whisper):

```ini
DEEPGRAM_API_KEY=...
LIVE_STT=deepgram     # deepgram | whisper
BATCH_STT=whisper     # whisper (local) | deepgram
```

```bash
make dev          # Postgres + Redis, API :8010, worker, bot worker, web :5180
```

Open **http://localhost:5180** → create an account → add your teammates → **Meetings** → **Send notetaker** → paste a Meet link.

**Or run everything in Docker** (only Docker and a `.env` are needed, no uv or Node):

```bash
make up           # builds and starts Postgres, Redis, API, worker, bot worker and web
```

Open **http://localhost:8090** (set `WEB_PORT` in `.env` to change it). The API also listens on :8010. Recordings, Whisper models and the bot profile live in named Docker volumes; `make down` stops the stack and keeps them. `make infra` still starts only Postgres + Redis for `make dev`.

To use [AssemblyAI](https://www.assemblyai.com) instead of Deepgram, set `ASSEMBLYAI_API_KEY`, `LIVE_STT=assemblyai` and `BATCH_STT=assemblyai` (model settings are in `.env.example`).

> [!TIP]
> No meeting handy? `make sample` generates `samples/sample_meeting.wav`, a 50-second scripted meeting spoken by macOS voices. Upload it to see the whole pipeline.

### 🤖 Setting up the notetaker bot

One-time setup, about 2 minutes:

1. Create a Google account for the notetaker (e.g. *Saidso Notetaker*). Meet shows its name in the call.
2. Sign it in once: as an admin, open **Settings → System check** and click **Connect** next to *Notetaker Google account*. A tab opens showing the bot's browser; sign in to Google there and click **Done**.
   With the bot running from source on macOS there's no virtual screen, so the Chrome window opens on that machine instead.
   From a terminal: `make bot-signin` (Docker, then open http://localhost:6080/vnc.html) or `make bot-login` (from source).
3. That's it. Every meeting starts from that saved sign-in, so one account can be in several meetings at once.
   Each bot container runs up to `BOT_MAX_CONCURRENT` meetings in one shared Chrome; for more, `docker compose up -d --scale bot=N`.

Then: **Meetings → Send notetaker → paste the Meet link → Admit the bot in Meet.**

**Or let it join on its own: calendar auto-join.** Invite the notetaker's Google account to a Google Meet event, and the bot joins a minute or two before it starts. Setup:

1. Signed in as the notetaker, open Google Calendar → **Settings** → its calendar → **Integrate calendar**, and copy the **Secret address in iCal format**.
2. Put it in `.env` as `BOT_CALENDAR_ICS_URL=…` and recreate the bot container. Treat it like a password: anyone with it can read the calendar.
3. In Saidso, an admin turns on **Settings → Calendar auto-join**, and each person who invites the notetaker turns on **Send meetings I invite the notetaker to here** in the workspace they want. The list there shows which invites the bot will join.

Each person picks one workspace for their own invites, and only they can change it, so being added to someone else's workspace never redirects your meetings. The meeting is created as the organizer, who must still be a member (not a viewer) there. Invites from anyone else are ignored. In the notetaker's Google Calendar settings, set **Add invitations to my calendar** to *only if the sender is known*, so strangers can't put events on it.

> [!TIP]
> Google ties a sign-in to the profile where it happened, so copying an existing Chrome profile (`make bot-use-profile NAME="…"`) still asks for the password once. If the bot ever fails to join, it saves a screenshot of what it saw in `backend/data/bot-debug/`.

<details>
<summary><b>📞 Recording a call without the bot</b></summary>

1. Join the call in a Chrome tab.
2. In Saidso, open your meeting → **Record a call tab** → **Choose meeting tab & start**.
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
| `DEEPGRAM_API_KEY` | Enables Deepgram. Empty = everything runs on local Whisper. |
| `DEEPGRAM_MODEL` / `DEEPGRAM_LANGUAGE` / `DEEPGRAM_DIARIZE` | `nova-3`, `multi` (code-switching) and `true` by default. A meeting's own language setting overrides `DEEPGRAM_LANGUAGE`. |
| `LIVE_STT` | `deepgram` (default; falls back to Whisper without a key or connection) or `whisper` for the live preview. |
| `LIVE_AS_FINAL` | `true` (default): a reliable Deepgram live transcript is the final transcript, no re-transcription after the call. `false` always re-transcribes. |
| `BATCH_STT` | `whisper` (default, local) or `deepgram` for the full re-transcription of recordings. |
| `WHISPER_MODEL` | `tiny` → `large-v3`. `small` is a good CPU default. `WHISPER_DEVICE=mps` tries Apple-GPU acceleration. |
| `HF_TOKEN` | Enables speaker diarization (pyannote). Accept the [model terms](https://huggingface.co/pyannote/speaker-diarization-3.1), then `cd backend && uv sync --extra diarization`. Without it, audio is attributed to “Unknown Speaker”. |
| `STORAGE_BACKEND` | `local` (default) or `s3` with `S3_*` variables. |
| `BOT_HEADLESS` | `true` (default) runs the bot with no window; `false` shows its Chrome window for debugging. |
| `BOT_DEFAULT_NAME` | Name used when the bot joins as a guest (a signed-in bot shows its Google account name). |
| `BOT_ADMIT_TIMEOUT_S` / `BOT_ALONE_TIMEOUT_S` / `BOT_SILENCE_TIMEOUT_S` | How long it waits to be admitted (600), stays after everyone leaves (120), and stays in a silent call (300). |
| `BOT_MAX_HOURS` / `BOT_MAX_CONCURRENT` | Longest meeting (4 h) and how many bots run at once (3). |
| `BOT_CALENDAR_ICS_URL` | The notetaker calendar's secret iCal address. Turns on calendar auto-join; each workspace still opts in under Settings. |
| `BOT_CALENDAR_POLL_S` / `BOT_CALENDAR_JOIN_LEAD_S` | How often the calendar is read (120 s) and how early the bot is sent (at least 60 s before the start, up to one poll earlier). |
</details>

<details>
<summary><b>🔒 Privacy</b></summary>

- With the defaults, recordings are transcribed locally with Whisper. If you set a `DEEPGRAM_API_KEY`, the **live** audio stream is sent to Deepgram (and stored recordings too, with `BATCH_STT=deepgram`). Leave the key empty, or set `LIVE_STT=whisper`, to keep all audio on your server.
- Only transcript **text** is sent to the LLM you configure.
- There's no hidden recording: capture is always started by a person, and the bot joins under its own name and announces itself in the chat.
- The bot's Google sign-in lives in `backend/data/bot-profile/` on your machine and is never committed.
- Workspace-scoped access control: owner / admin / member / viewer.
</details>

---

## 🧱 Tech stack

| Layer | Tools |
| --- | --- |
| **Frontend** | React 19 · TypeScript · Vite · Tailwind CSS v4 · Radix UI · TanStack Query · Zustand · dnd-kit · self-hosted Hanken Grotesk + Newsreader (Fontsource) |
| **Backend** | Python 3.12 · FastAPI · SQLAlchemy 2 (async) · Alembic · Pydantic v2 · arq workers · WebSockets |
| **AI** | Deepgram Nova-3 (streaming + batch STT, raw WebSocket, no SDK) · faster-whisper + Silero VAD (local STT) · pyannote (diarization) · OpenRouter (any LLM) |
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
│   │   ├── providers/      # stt (whisper, deepgram, deepgram_live) · diarization · llm · storage
│   │   └── workers/        # arq jobs: pipeline worker + bot worker
│   ├── alembic/            # migrations
│   └── tests/              # rules + end-to-end golden tests
├── frontend/src/
│   ├── features/           # meetings · tasks · search · team · overview
│   ├── components/         # UI kit (buttons, fields, evidence quotes, badges)
│   └── lib/                # API client, queries, types
├── docs/                   # screenshots, Stitch design brief, Deepgram plan & research
├── scripts/                # sample meeting generators, demo seed, README screenshot capture
├── .claude/skills/         # frontend-design skill used for the UI
├── .mcp.json               # Deepgram docs + dg CLI MCP servers for Claude Code
└── docker-compose.yml
```
</details>

```bash
make test         # backend tests (Postgres required: `make infra`) + frontend type-check
```

> [!TIP]
> Working on the Deepgram integration with Claude Code? `.mcp.json` registers two project MCP servers: `deepgram-docs` (Deepgram's documentation search) and `deepgram` (the [`dg` CLI](https://developers.deepgram.com) running `dg mcp`, which must be installed and on your `PATH`).

To refresh the screenshots in `docs/screenshots/` after a UI change, seed a clean demo workspace once (the `ahmed@demo.test` account, a team, and the two sample recordings plus a pasted transcript), then capture against your local `make dev`. The capture script signs in with a short-lived token minted from your own `JWT_SECRET`:

```bash
cd backend && uv run python ../scripts/seed_demo.py
PYTHONPATH=. uv run python ../scripts/screenshots.py --email ahmed@demo.test --meeting "Mobile auth planning"
```

> [!NOTE]
> arq workers don't reload code. After pulling backend changes, restart `make dev` (or `make worker`) before reprocessing meetings.

---

## 🗺️ Roadmap

- [x] **Phase 1: Core meeting intelligence.** Capture, transcription, extraction, verification, review, report, tasks, search.
- [x] Google Meet / Teams / Zoom web capture via tab audio
- [x] **Notetaker bot for Google Meet**: joins as a participant, names speakers from captions, leaves on its own
- [x] **Realtime transcript with Deepgram**: streaming live preview with speaker turns, Whisper fallback, Moroccan Darija support
- [x] **Calendar auto-join**: invite the notetaker's Google account to a Meet event and it joins at start time
- [ ] Notetaker bot for Microsoft Teams and Zoom web
- [ ] **Phase 2: Live assistant.** Chrome extension with an in-call floating panel and live task detection
- [ ] **Phase 3: Project intelligence.** Memory across meetings, evolving requirements, decision history, *“ask your meetings”* chat
- [ ] **Phase 4: Integrations.** Jira, Linear, Slack, GitHub, calendar sync, reminders
- [ ] **Phase 5: Desktop app.** System audio for any app (Zoom desktop, Discord…), global shortcuts

<p align="center"><img src="docs/screenshots/board.png" alt="Task board" width="92%"></p>

<p align="center"><sub>Built by <a href="https://github.com/PIRATE001d">@PIRATE001d</a></sub></p>
