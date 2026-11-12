# AGENTS.md — Meeting Copilot

An AI note-taker for Google Meet and in-room meetings: it records or joins a
call, transcribes it (Deepgram live, local Whisper batch), and extracts
decisions, requirements and tasks with OpenRouter LLMs. FastAPI + SQLAlchemy +
arq workers in `backend/` (Python 3.12, uv), React 19 + Vite + TypeScript in
`frontend/`, Postgres and Redis from `docker-compose.yml`.

## Layout

- `backend/app/api/` — HTTP and websocket routes (`live.py`, `live_hub.py` stream the live transcript).
- `backend/app/pipeline/` — transcription + extraction pipeline run by the arq worker (`app/workers/`).
- `backend/app/providers/` — STT, LLM, diarization and storage adapters.
- `backend/app/bot/` — Playwright Google Meet notetaker bot.
- `backend/alembic/` — migrations; every model change needs one.
- `frontend/src/features/<area>/` — pages per area (meetings, tasks, overview, …); shared UI in `frontend/src/components/`.

## Skills

Load the one skill that owns the task before starting. Skills live in
`.agents/skills/<name>/SKILL.md`.

| Task | Load before starting |
|---|---|
| Any task that edits files (route); vague request (brief first) | `.agents/skills/boost-prompt/SKILL.md` |
| Building or changing UI in `frontend/src/` | `.agents/skills/frontend-ui-engineering/SKILL.md` |
| React hooks, effects, live-transcript streaming state | `.agents/skills/react-next-performance/SKILL.md` |
| FastAPI routes, Pydantic schemas, async DB access in `backend/app/` | `.agents/skills/fastapi-python/SKILL.md` |
| Slow pipeline, transcription or extraction code | `.agents/skills/python-performance-optimization/SKILL.md` |
| Any other performance work | `.agents/skills/performance-optimization/SKILL.md` |
| Writing or changing tests, fixing a bug | `.agents/skills/test-audit/SKILL.md` |
| Auth, uploads, recordings, external APIs (Deepgram, OpenRouter, S3), LLM prompts | `.agents/skills/security-audit/SKILL.md` |
| Recording a design decision or changing the API contract | `.agents/skills/documentation-and-adrs/SKILL.md` |
| Feature done, before review | `.agents/skills/deslop/SKILL.md` |
| Session start or quality drops | `.agents/skills/context-engineering/SKILL.md` |
| Explaining dense output simply | `.agents/skills/bruh/SKILL.md` |
| Refreshing this file | `.agents/skills/agents-md/SKILL.md` |

Routing: before the first tool call of a task that edits files or runs more
than one command, state the route line (model · effort · helpers · sessions)
from `boost-prompt`'s Route mode. Helpers are pinned in `.claude/agents/`
(`scout`, `Explore`, `worker`, `reviewer`).

## Verification

All gates live in `.agents/verify.sh`; the pre-commit hook runs `--fast`, CI
runs the full script.

- `cd frontend && npm run lint` — oxlint; zero errors (warnings are tracked debt).
- `cd frontend && npx tsc -b` — required after touching `frontend/src/`.
- `cd backend && uv run pytest -q` — needs Postgres on :5435 (`make infra`); tests use the `copilot_test` database.
- `cd frontend && npm test` — vitest.
- `cd frontend && npm run build` — production bundle.

`ruff` is configured in `backend/pyproject.toml` but is not a gate yet: the
backend has outstanding lint and format findings. Don't mass-reformat files
you aren't otherwise changing.

Every suppression (`# noqa`, `oxlint-disable`, `@ts-ignore`) carries a reason
on the same line.

## Where rules live

- This file — routing, gates, repo-wide rules.
- `REVIEW.md` — what reviewers check and what counts as a failure.
- `docs/` — design notes and plans (e.g. `docs/realtime-transcript-plan.md`).

## Review protocol

1. The owning skill's workflow was followed.
2. `bash .agents/verify.sh` passes; paste the output in the handoff.
3. Run `deslop` over the branch diff.
4. A fresh-context reviewer (`/code-review` or the `reviewer` agent) checks the diff against `REVIEW.md`.
5. Changes to auth, uploads, recordings, external providers or LLM prompts get the `security-audit` sign-off.
6. Decide per `test-audit` whether a test is needed; new tests are seen failing first.
7. The PR body carries **Risk** (low/medium/high), **How to revert**, **Gates**, **Deslop**, plus **Security** and **Tests** when those apply — the `policy` workflow blocks the merge otherwise.
