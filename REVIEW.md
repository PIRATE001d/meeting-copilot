# REVIEW.md

What reviewers, human or AI, check in this repository. When the same problem
shows up in review twice, add it under "Recurring issues".

## What counts as a failure

- A workspace can read or change another workspace's meetings, tasks or transcripts (every query in `backend/app/api/` scopes by workspace).
- A model change in `backend/app/models/` without an Alembic migration in `backend/alembic/`.
- Secrets, API keys or recordings logged, committed, or sent to the frontend.
- Live-transcript state that drops, duplicates or reorders final turns, or lets an unconfirmed partial overwrite a final.
- An extracted decision, task or requirement that loses its link to the transcript moment it came from.
- A gate in `.agents/verify.sh` skipped or weakened without saying why.

## Per area

| Path | What matters | Owner |
|---|---|---|
| `backend/app/api/` | Auth on every route, workspace scoping, request validation | @PIRATE001d |
| `backend/app/pipeline/`, `backend/app/providers/` | Provider errors handled, no blocking calls in async code, cost of LLM/STT calls | @PIRATE001d |
| `backend/app/bot/` | The Meet bot never leaks the signed-in Chrome profile | @PIRATE001d |
| `frontend/src/` | Effects have complete deps, no state update per streamed token | @PIRATE001d |

## Ignore

- `frontend/dist/`, `backend/uv.lock`, `frontend/package-lock.json`
- `docs/screenshots/`, `samples/`, `backend/tests/fixtures/`
- `.agents/skills/` (vendored from the Agent Engineering Kit)

## How to report

- Cite a file and line for every finding (`backend/app/api/meetings.py:42`). Never guess a file name.
- Report only problems that would cause a failure listed above, or break a rule in `AGENTS.md`. Skip style nitpicks the linters do not enforce.
- Flag changes that make `AGENTS.md` or this file out of date.
- Start with a summary: the number of findings, or "No issues found."
- Stop after three review rounds. After that, review only the new diff.

## Recurring issues

- None recorded yet.
