.PHONY: setup infra migrate api worker web dev test sample

setup:            ## install backend + frontend dependencies
	cd backend && uv sync
	cd frontend && npm install
	@test -f .env || (cp .env.example .env && echo "Created .env — set JWT_SECRET and OPENROUTER_* before running")

infra:            ## start Postgres + Redis
	docker compose up -d

migrate:
	cd backend && uv run alembic upgrade head

api:              ## FastAPI on :8010
	cd backend && uv run uvicorn app.main:app --reload --port 8010

worker:           ## background pipeline worker (transcription + AI)
	cd backend && uv run arq app.workers.main.WorkerSettings

web:              ## frontend on :5180
	cd frontend && npm run dev

dev: infra migrate ## run everything (Ctrl-C stops all)
	@trap 'kill 0' INT TERM; \
	$(MAKE) api & $(MAKE) worker & $(MAKE) web & wait

test:
	cd backend && uv run pytest -q
	cd frontend && npx tsc -b

sample:           ## generate samples/sample_meeting.wav with macOS voices
	scripts/make_sample_meeting.sh
