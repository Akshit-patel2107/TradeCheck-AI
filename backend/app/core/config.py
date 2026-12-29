from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "TradeCheck AI"
    APP_ENV: str = "development"  # development | test | staging | production
    DEBUG: bool = True
    API_V1_PREFIX: str = "/api/v1"

    SECRET_KEY: str = "dev-tradecheck-secret-change-in-production-64bytes-minimum-key"
    SIGNING_SECRET: str = "dev-tradecheck-signing-secret-change-in-production"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 120
    REFRESH_TOKEN_EXPIRE_DAYS: int = 14
    SIGNED_URL_TTL_SECONDS: int = 900

    # Explicit non-prod gates (strictly disabled in staging/production)
    ALLOW_DEV_TOKEN_PREVIEW: bool = True
    ALLOW_FIRST_USER_SUPERADMIN: bool = False
    REQUIRE_EMAIL_VERIFIED_LOGIN: bool = False

    CORS_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000"
    CORS_ORIGIN_REGEX: str = ""
    FRONTEND_APP_URL: str = "http://localhost:3000"
    ENABLE_LOCAL_VOICE_WARMUP: bool = False

    DATABASE_URL: str = "sqlite:///./tradecheck_dev.db"

    STORAGE_BACKEND: str = "local"  # local | s3 | supabase
    LOCAL_STORAGE_PATH: str = "./storage/documents"
    S3_ENDPOINT_URL: str = ""
    S3_BUCKET_NAME: str = ""
    S3_ACCESS_KEY_ID: str = ""
    S3_SECRET_ACCESS_KEY: str = ""
    S3_REGION: str = "ap-south-1"
    MAX_UPLOAD_SIZE_MB: int = 25

    SUPABASE_URL: str = ""
    SUPABASE_ANON_KEY: str = ""
    SUPABASE_SERVICE_ROLE_KEY: str = ""
    SUPABASE_STORAGE_BUCKET: str = "trade-documents"

    REDIS_URL: str = "redis://localhost:6379/0"

    AI_DEFAULT_PROVIDER: str = "deterministic"  # gemini | openai | deterministic
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3.5-flash-lite"
    GEMINI_LIVE_MODEL: str = "gemini-2.5-flash-native-audio-latest"
    GEMINI_LIVE_VOICE: str = "Orus"
    OPENAI_API_KEY: str = ""
    OPENAI_MODEL: str = "gpt-4o-mini"

    # Digital Human Avatar (Stork Live + Gemini Live)
    AVATAR_PROVIDER: str = "stork_live"  # stork_live | tavus | simli | heygen | phoneme_orb
    STORK_SITE_KEY: str = ""
    STORK_DEFAULT_AVATAR: str = "b"
    PUBLIC_APP_DOMAIN: str = ""

    TESSERACT_CMD: str = ""
    OCR_DPI: int = 250

    # Modular Voice, Digital Human Avatar, Logistics & FX Adapters (never exposed to client)
    ELEVENLABS_API_KEY: str = ""
    ELEVENLABS_VOICE_ID: str = ""
    CARTESIA_API_KEY: str = ""
    CARTESIA_VOICE_ID: str = ""
    SARVAM_API_KEY: str = ""
    SARVAM_SPEAKER: str = "abhilash"
    OPENAI_TTS_MODEL: str = "tts-1-hd"
    OPENAI_TTS_VOICE: str = "onyx"

    # Real-Time Digital Human Video Adapters (Simli / HeyGen / Tavus)
    SIMLI_API_KEY: str = ""
    SIMLI_FACE_ID: str = ""
    HEYGEN_API_KEY: str = ""
    HEYGEN_AVATAR_ID: str = ""
    TAVUS_API_KEY: str = ""
    TAVUS_PAL_ID: str = ""
    TAVUS_FACE_ID: str = ""
    TAVUS_REPLICA_ID: str = ""
    TAVUS_PERSONA_ID: str = ""
    EXCHANGE_RATE_API_URL: str = ""
    CARRIER_TRACKING_API_URL: str = ""
    CARRIER_TRACKING_API_KEY: str = ""
    WTO_API_KEY: str = ""
    COMTRADE_API_KEY: str = ""

    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    EMAIL_FROM: str = "noreply@tradecheck.ai"
    SENTRY_DSN: str = ""

    CONFIDENCE_HIGH_THRESHOLD: float = 0.85
    CONFIDENCE_MEDIUM_THRESHOLD: float = 0.60

    RATE_LIMIT_REQUESTS_PER_MINUTE: int = 180

    @model_validator(mode="after")
    def validate_production_safety(self) -> "Settings":
        url = (self.DATABASE_URL or "").strip()
        if url.startswith("postgres://"):
            url = "postgresql://" + url[len("postgres://"):]
        if url.startswith("postgresql"):
            scheme, sep, rest = url.partition("://")
            if sep and rest:
                slash_idx = rest.find("/")
                authority = rest if slash_idx == -1 else rest[:slash_idx]
                suffix = "" if slash_idx == -1 else rest[slash_idx:]
                if "@" in authority and ":" in authority.rsplit("@", 1)[0]:
                    userinfo, hostpart = authority.rsplit("@", 1)
                    user, _, password = userinfo.partition(":")
                    if "@" in password:
                        password = password.replace("@", "%40")
                    url = f"{scheme}://{user}:{password}@{hostpart}{suffix}"
            if "supabase." in url.lower() and "sslmode=" not in url.lower():
                joiner = "&" if "?" in url else "?"
                url = f"{url}{joiner}sslmode=require"
        self.DATABASE_URL = url

        env = self.APP_ENV.lower()
        if env == "production":
            if self.DEBUG:
                raise ValueError("DEBUG must be False when APP_ENV='production'.")
            if (
                "dev-tradecheck" in self.SECRET_KEY
                or "dev-secret" in self.SECRET_KEY
                or "change-in-production" in self.SECRET_KEY
                or "replace-with" in self.SECRET_KEY
                or len(self.SECRET_KEY) < 32
            ):
                raise ValueError("Production requires a cryptographically random SECRET_KEY (>= 32 chars).")
            if (
                "dev-tradecheck" in self.SIGNING_SECRET
                or "dev-signing" in self.SIGNING_SECRET
                or "change-in-production" in self.SIGNING_SECRET
                or "replace-with" in self.SIGNING_SECRET
                or len(self.SIGNING_SECRET) < 32
            ):
                raise ValueError("Production requires a strong SIGNING_SECRET (>= 32 chars).")
            if self.DATABASE_URL.startswith("sqlite"):
                raise ValueError("SQLite is not supported when APP_ENV='production'; configure PostgreSQL DATABASE_URL.")
        return self

    @property
    def allow_dev_token_previews(self) -> bool:
        return self.APP_ENV.lower() in {"development", "test"} and self.DEBUG and self.ALLOW_DEV_TOKEN_PREVIEW

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip().rstrip("/") for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def storage_root(self) -> Path:
        p = Path(self.LOCAL_STORAGE_PATH)
        p.mkdir(parents=True, exist_ok=True)
        return p


@lru_cache
def get_settings() -> Settings:
    return Settings()
