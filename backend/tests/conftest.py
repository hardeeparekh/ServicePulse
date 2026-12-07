"""Integration fixtures: a throwaway Postgres in Docker with the real schema.

Domain tests (test_etd, test_policy, ...) need none of this; fixtures here are
only pulled in by tests that ask for `client` or `seeded`.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
CONTAINER = "sp-test-db"
PORT = os.environ.get("SP_TEST_DB_PORT", "55432")
DB_URL = f"postgresql+asyncpg://postgres:pg@localhost:{PORT}/sp"


def _psql(sql_file: Path) -> None:
    with sql_file.open("rb") as fh:
        subprocess.run(
            ["docker", "exec", "-i", CONTAINER, "psql", "-q", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "sp"],
            stdin=fh,
            check=True,
            capture_output=True,
        )


@pytest.fixture(scope="session")
def database_url() -> str:
    if shutil.which("docker") is None:
        pytest.skip("docker not available")
    subprocess.run(["docker", "rm", "-f", CONTAINER], capture_output=True)
    subprocess.run(
        [
            "docker",
            "run",
            "-d",
            "--name",
            CONTAINER,
            "-e",
            "POSTGRES_PASSWORD=pg",
            "-e",
            "POSTGRES_DB=sp",
            "-p",
            f"{PORT}:5432",
            "postgres:16-alpine",
        ],
        check=True,
        capture_output=True,
    )
    for _ in range(60):
        ok = subprocess.run(
            ["docker", "exec", CONTAINER, "pg_isready", "-U", "postgres", "-d", "sp"], capture_output=True
        )
        if ok.returncode == 0:
            break
        time.sleep(0.5)
    time.sleep(1)
    _psql(ROOT / "supabase/local/0000_auth_stub.sql")
<<<<<<< Updated upstream
<<<<<<< Updated upstream
    for migration in sorted((ROOT / "supabase/migrations").glob("*.sql")):
        _psql(migration)
=======
    for mig in sorted((ROOT / "supabase/migrations").glob("*.sql")):
        _psql(mig)
>>>>>>> Stashed changes
=======
    for mig in sorted((ROOT / "supabase/migrations").glob("*.sql")):
        _psql(mig)
>>>>>>> Stashed changes
    yield DB_URL
    subprocess.run(["docker", "rm", "-f", CONTAINER], capture_output=True)


@pytest.fixture(scope="session")
def app_env(database_url):
    os.environ.update(
        DATABASE_URL=database_url,
        DEV_AUTH_BYPASS="true",
        SMS_DRY_RUN="true",
        APP_ENV="dev",
        GEMINI_API_KEY="",
        SUPABASE_URL="",
        SUPABASE_SERVICE_ROLE_KEY="",
    )
    from app.core.config import get_settings

    get_settings.cache_clear()
    return database_url


@pytest.fixture
async def client(app_env):
    import httpx
    from asgi_lifespan import LifespanManager

    from app.core import db
    from app.main import create_app
    from scripts import seed

    await db.dispose()
    app = create_app()
    async with LifespanManager(app):
        await seed.main(dispose=False)
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test/api/v1") as c:
            yield c
    await db.dispose()
