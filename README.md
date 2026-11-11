# Meeting Copilot

AI meeting intelligence: turns meeting audio into an evidence-backed report (summary, decisions,
features & requirements, problems, questions) and reviewable tasks with verified assignees and real
deadlines. Humans approve everything before it reaches the task board.

This is **Phase 1 (MVP)** of the roadmap: web app, upload/live-mic capture, local transcription,
AI extraction, review, report, task workspace and search. The browser extension, cross-meeting project
intelligence, AI chat, integrations and desktop app come later and plug into the same API
(see `/live` WebSocket protocol in `backend/app/api/live.py`).

## Quick start

Requirements: Docker, [uv](https://docs.astral.sh/uv/), Node 20+, ffmpeg (`brew install ffmpeg`).

```bash
make setup           # installs deps, creates .env
# edit .env: set OPENROUTER_API_KEY and OPENROUTER_MODEL (and optionally HF_TOKEN)
make dev             # Postgres + Redis (Docker), API :8010, worker, web :5180
```

Open http://localhost:5180, create an account and a workspace, add teammates (with name aliases),
then create a meeting and **upload a recording**, **record live**, or **paste a transcript**.

`make sample` generates `samples/sample_meeting.wav`, a 50-second scripted meeting spoken by
macOS voices that exercises the spec's assignment examples.

## Configuration (`.env`)

| Variable | Purpose |
| --- | --- |
| `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` | LLM used for extraction. Any OpenRouter model id works; `:free` models are fine for testing but rate-limited and less reliable. |
| `LLM_RPM` | Requests/minute the pipeline allows itself (free tier ≈ 20). |
| `WHISPER_MODEL` | `tiny` … `large-v3`. `small` is a good CPU default; `large-v3` for best accuracy. `WHISPER_DEVICE=mps` tries Apple-GPU acceleration. |
| `HF_TOKEN` | Enables speaker diarization (pyannote). Accept the terms of `pyannote/speaker-diarization-3.1` on Hugging Face, then `uv sync --extra diarization`. Without it, audio uploads produce one "Unknown Speaker" and self-commitments ("I'll do it") stay unassigned for review. Pasted transcripts with speaker names don't need it. |
| `STORAGE_BACKEND` | `local` (default, `backend/data/recordings`) or `s3` with `S3_*` vars. |

## How accuracy is enforced

The LLM proposes, deterministic code verifies (`backend/app/pipeline/extract/`):

- **Evidence**: every item must cite transcript segments, and each quote is fuzzy-matched against the
  cited segment. Items without verifiable evidence are dropped, and the dropped list is kept on the `ExtractionRun`.
- **Assignees**: a claimed owner is kept only if the cited segment names that person (direct
  assignment), or was spoken by that identified person (volunteered or self-commitment). Names are resolved against
  workspace members and aliases. Ambiguous or unknown names are flagged, never guessed.
- **Deadlines**: the LLM copies the spoken phrase, and code converts it to a date relative to the
  meeting date and timezone. Ambiguous phrases ("next Monday", "before the next meeting") are flagged.
- **Priority**: "stated" only when said explicitly. Inferred priorities are marked AI-suggested, and inferred
  "critical" is downgraded.
- **Duplicates**: merged within a meeting (fuzzy + LLM consolidation). Tasks resembling open tasks
  from other meetings are flagged. Re-running analysis keeps human-approved items.
- Everything is saved as **pending review**, and tasks as **drafts**, until approved and published.

## Development

```bash
make test            # backend pytest (needs `make infra`) + frontend type-check
```

- Backend: FastAPI, SQLAlchemy 2 (async), Alembic, arq worker, faster-whisper, OpenRouter. Code is in `backend/app`.
- Frontend: React + Vite + Tailwind, React Query, Zustand. Code is in `frontend/src`.
- Providers sit behind interfaces (`backend/app/providers/{stt,diarization,llm,storage}`), so the
  speech-to-text or LLM vendor can be swapped without touching the pipeline.
