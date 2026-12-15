import os
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

# Configure isolated test DB and storage before importing app
_TMP_DIR = tempfile.mkdtemp(prefix="tradecheck_test_")
os.environ["DATABASE_URL"] = f"sqlite:///{Path(_TMP_DIR) / 'test.db'}"
os.environ["LOCAL_STORAGE_PATH"] = str(Path(_TMP_DIR) / "storage")
os.environ["SECRET_KEY"] = "test-secret-key-at-least-32-chars-long"
os.environ["SIGNING_SECRET"] = "test-signing-secret-at-least-32-chars"
os.environ["AI_DEFAULT_PROVIDER"] = "deterministic"

from app.core.database import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.services.seed_rules import seed_initial_metadata  # noqa: E402


@pytest.fixture(scope="module")
def client():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_initial_metadata(db)
    finally:
        db.close()

    with TestClient(app) as c:
        yield c
