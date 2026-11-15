from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[3]  # repo root (contains .env)
BACKEND = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore")

    database_url: str = "postgresql+asyncpg://copilot:copilot@127.0.0.1:5435/copilot"
    test_database_url: str = "postgresql+asyncpg://copilot:copilot@127.0.0.1:5435/copilot_test"
    redis_url: str = "redis://127.0.0.1:6381/0"

    storage_backend: str = "local"
    storage_dir: str = "./data/recordings"
    s3_endpoint: str | None = None
    s3_access_key: str | None = None
    s3_secret_key: str | None = None
    s3_bucket: str = "recordings"

    jwt_secret: str = "change-me"
    access_token_minutes: int = 30
    refresh_token_days: int = 30
    frontend_origin: str = "http://localhost:5180"
    cookie_secure: bool = False

    openrouter_api_key: str | None = None
    openrouter_model: str | None = None
    openrouter_fallback_models: str | None = None  # comma-separated
    openrouter_base_url: str = "https://openrouter.ai/api/v1"
    llm_rpm: int = 15
    llm_window_tokens: int = 6000
    # Reasoning models (e.g. Nemotron) can spend the whole max_tokens budget thinking and return
    # no answer on a full transcript window. "off" disables reasoning; low|medium|high sets an
    # effort; empty string sends nothing and leaves the model's default.
    llm_reasoning: str = "off"

    whisper_model: str = "small"
    whisper_device: str = "cpu"
    whisper_compute_type: str = "int8"
    hf_token: str | None = None

    # Deepgram (shared by live streaming and the batch provider; keep in sync with live.py's block)
    deepgram_api_key: str | None = None
    deepgram_model: str = "nova-3"
    deepgram_language: str = "multi"
    deepgram_diarize: bool = True

    # AssemblyAI (live streaming and batch). Models unset = AssemblyAI's defaults; set
    # ASSEMBLYAI_MODELS to a comma list (batch speech_models) and ASSEMBLYAI_STREAMING_MODEL
    # (streaming speech_model, e.g. a multilingual one) to pin them.
    assemblyai_api_key: str | None = None
    assemblyai_models: str | None = None
    assemblyai_streaming_model: str | None = None
    assemblyai_diarize: bool = True

    # Batch STT for stored recordings: whisper (local) | deepgram | assemblyai (each needs its API key)
    batch_stt: str = "whisper"

    max_upload_mb: int = 1024

    # Notetaker bot
    api_internal_url: str = "http://127.0.0.1:8010"  # how the bot reaches this API
    bot_default_name: str = "Saidso Notetaker"
    bot_headless: bool = True
    # true = join as an anonymous guest (no Google account involved; Google often refuses these);
    # false = join as the notetaker's own Google account, signed in once with make bot-signin
    bot_guest: bool = True
    bot_profile_dir: str = "./data/bot-profile"  # Chrome profile the notetaker signs into
    bot_auth_state: str = "./data/bot-auth.json"  # its saved session; every meeting starts from it
    bot_admit_timeout_s: int = 600
    bot_alone_timeout_s: int = 120
    bot_silence_timeout_s: int = 300  # leave if the call has been silent this long
    bot_max_hours: float = 4
    bot_max_concurrent: int = 3  # meetings per bot worker; they share one Chrome
    # Calendar auto-join: the notetaker account's "Secret address in iCal format" (Google Calendar →
    # Settings → the calendar → Integrate calendar). A secret: never logged or returned by the API.
    bot_calendar_ics_url: str | None = None
    bot_calendar_poll_s: int = 120
    bot_calendar_join_lead_s: int = 60  # send the bot this long before the start time
    bot_calendar_lookahead_h: int = 48  # how far ahead Settings lists upcoming meetings

    # Live transcription engine for /live: deepgram | assemblyai (streaming, need their API key; fall
    # back to whisper without one) | whisper (local rolling window)
    live_stt: str = "deepgram"
    # When the live engine was reliable (Deepgram, no fallback), its transcript is the final one and
    # the recording isn't re-transcribed after the call. false = always re-transcribe.
    live_as_final: bool = True

    @property
    def storage_path(self) -> Path:
        p = Path(self.storage_dir)
        return p if p.is_absolute() else (BACKEND / p)


@lru_cache
def get_settings() -> Settings:
    return Settings()
