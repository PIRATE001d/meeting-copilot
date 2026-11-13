# Backend image for the API and the arq workers (one image, different commands).
# Targets: `app` (api + worker) and `bot` (adds Google Chrome for the Meet notetaker).
FROM python:3.12-slim AS app
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*
# Repo layout is kept (/app/backend) because app.core.config derives paths from its location.
WORKDIR /app/backend
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy PYTHONUNBUFFERED=1 PATH="/app/backend/.venv/bin:$PATH"
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY . .
EXPOSE 8010
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8010"]

FROM app AS bot
# The bot launches real Chrome (channel="chrome"); Playwright installs it with its system libraries.
# x11vnc + noVNC let an admin sign the notetaker into Google from a browser (make bot-signin).
RUN playwright install --with-deps chrome \
    && apt-get update \
    && apt-get install -y --no-install-recommends x11vnc novnc websockify \
    && rm -rf /var/lib/apt/lists/*
