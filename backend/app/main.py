import logging
import threading
import time
from collections import defaultdict
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.v1.router import api_router
from app.core.config import get_settings
from app.core.database import Base, SessionLocal, engine
from app.services.seed_rules import seed_initial_metadata
from app.services.voice_service import warmup_voice_runtime

settings = get_settings()

logging.basicConfig(
    level=logging.INFO if settings.APP_ENV.lower() == "production" else logging.DEBUG,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger("tradecheck.api")

# In-memory sliding-window rate limiter with bounded IP pruning
_rate_buckets: dict[str, list[float]] = defaultdict(list)


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Production must rely on explicit Alembic migrations rather than auto create_all
    if settings.APP_ENV.lower() != "production":
        Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_initial_metadata(db)
    finally:
        db.close()
    should_warm_voice = settings.APP_ENV.lower() != "test" and (
        settings.APP_ENV.lower() != "production" or settings.ENABLE_LOCAL_VOICE_WARMUP
    )
    if should_warm_voice:
        threading.Thread(target=warmup_voice_runtime, daemon=True, name="musafir-warmup").start()
    else:
        logger.info("Skipping local Whisper/Kokoro warmup in %s mode (cloud/Gemini Live active).", settings.APP_ENV)
    yield


app = FastAPI(
    title="TradeCheck AI API",
    version="1.0.0",
    description="AI-Powered International Trade Documentation & Compliance Intelligence Platform",
    lifespan=lifespan,
)


@app.middleware("http")
async def security_and_rate_limit_middleware(request: Request, call_next):
    client_ip = request.client.host if request.client else "unknown"
    now = time.time()

    if len(_rate_buckets) > 2000:
        stale_ips = [ip for ip, ts in _rate_buckets.items() if not ts or now - ts[-1] >= 60.0]
        for ip in stale_ips:
            _rate_buckets.pop(ip, None)

    window = _rate_buckets[client_ip]
    _rate_buckets[client_ip] = [t for t in window if now - t < 60.0]
    if len(_rate_buckets[client_ip]) >= settings.RATE_LIMIT_REQUESTS_PER_MINUTE:
        return JSONResponse(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            content={"detail": "Rate limit exceeded. Please retry shortly."},
        )
    _rate_buckets[client_ip].append(now)

    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "SAMEORIGIN"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response


# Register CORSMiddleware LAST so it wraps outermost (including 429 rate limit responses)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_origin_regex=settings.CORS_ORIGIN_REGEX or None,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Organisation-Id"],
    expose_headers=["X-Visemes", "X-Audio-Duration-Ms"],
)


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={"detail": "Internal server error."},
    )


@app.get("/health", tags=["System"])
def health_check():
    return {
        "status": "ok",
        "service": "TradeCheck AI Backend",
        "environment": settings.APP_ENV,
    }


app.include_router(api_router, prefix=settings.API_V1_PREFIX)
