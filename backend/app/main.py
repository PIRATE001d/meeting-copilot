import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import auth, calendar, items, live, meetings, report, search, system, tasks, workspaces
from app.core.config import get_settings

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")


def create_app() -> FastAPI:
    s = get_settings()
    app = FastAPI(title="Saidso API", version="0.1.0")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[s.frontend_origin],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    api = "/api/v1"
    app.include_router(auth.router, prefix=api)
    for r in (workspaces, meetings, items, report, tasks, search, system, calendar):
        app.include_router(r.router, prefix=api)

    app.include_router(live.router)

    @app.get("/health")
    async def health():
        return {"status": "ok"}

    return app


app = create_app()
