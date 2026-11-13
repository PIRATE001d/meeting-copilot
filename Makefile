.PHONY: setup infra up down migrate api worker bot web dev test sample sample-darija bot-signin bot-login bot-use-profile

setup:            ## install backend + frontend dependencies
	cd backend && uv sync
	cd frontend && npm install
	@test -f .env || (cp .env.example .env && echo "Created .env — set JWT_SECRET and OPENROUTER_* before running")

infra:            ## start Postgres + Redis
	docker compose up -d

up:               ## run the whole app in Docker: web :8090, API :8010
	docker compose --profile app up -d --build

down:             ## stop everything started by up/infra
	docker compose --profile app down

migrate:
	cd backend && uv run alembic upgrade head

api:              ## FastAPI on :8010
	cd backend && uv run uvicorn app.main:app --reload --port 8010

worker:           ## background pipeline worker (transcription + AI)
	cd backend && uv run arq app.workers.main.WorkerSettings

bot:              ## notetaker bot worker (joins Google Meet calls)
	cd backend && uv run arq app.workers.bot.BotWorkerSettings

bot-signin:       ## Docker: sign the notetaker into its Google account at http://localhost:6080/vnc.html
	docker compose --profile signin run --rm --service-ports bot-signin

bot-login:        ## from source: sign the notetaker into its Google account in a local Chrome window
	cd backend && uv run python -m app.bot.login

bot-use-profile:  ## or: copy an existing signed-in Chrome profile, e.g. make bot-use-profile NAME="MohamedAiNoteTaker"
	cd backend && uv run python -m app.bot.use_profile "$(NAME)"

web:              ## frontend on :5180
	cd frontend && npm run dev

dev: infra migrate ## run everything (Ctrl-C stops all)
	@trap 'kill 0' INT TERM; \
	$(MAKE) api & $(MAKE) worker & $(MAKE) bot & $(MAKE) web & wait

test:
	cd backend && uv run pytest -q
	cd frontend && npx tsc -b

sample:           ## generate samples/sample_meeting.wav with macOS voices
	scripts/make_sample_meeting.sh

sample-darija:    ## generate samples/darija_meeting.wav, a meeting fully in Moroccan Darija
	scripts/make_darija_meeting.sh
