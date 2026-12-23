from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker, declarative_base
import logging
import os
import re

logger = logging.getLogger(__name__)

SQLITE_URL = "sqlite:///./data/issues.db"


def _normalize(url: str) -> str:
    # SQLAlchemy needs an explicit driver; hosts hand out postgres:// or postgresql://
    if url.startswith("postgres://"):
        return url.replace("postgres://", "postgresql+psycopg2://", 1)
    if url.startswith("postgresql://"):
        return url.replace("postgresql://", "postgresql+psycopg2://", 1)
    return url


# Why the configured database was not used; shown by /health. Never contains the URL.
DATABASE_FALLBACK_REASON = None

_SUPABASE_DIRECT_HOST = re.compile(r"^db\.([a-z0-9]+)\.supabase\.co$")


def _candidate_urls(configured: str):
    """Yield (label, url) pairs to try in order.

    A Supabase direct host (db.<ref>.supabase.co) resolves to IPv6 only, and
    hosts such as Render's free tier have no IPv6 route. Supabase's session
    pooler speaks IPv4 with the same password, so try it second.
    """
    yield "postgres", _normalize(configured)
    try:
        url = make_url(_normalize(configured))
    except Exception:
        return
    match = _SUPABASE_DIRECT_HOST.match(url.host or "")
    if not match:
        return
    pooler_host = os.environ.get("SUPABASE_POOLER_HOST", "aws-1-ap-south-1.pooler.supabase.com")
    pooled = url.set(host=pooler_host, port=5432, username=f"{url.username or 'postgres'}.{match.group(1)}")
    yield "postgres", pooled


def _describe_failure(url, error: Exception) -> str:
    """One log line saying where we tried to connect and why it failed, without the password."""
    try:
        parsed = make_url(url)
        where = f"host={parsed.host} port={parsed.port} user={parsed.username} db={parsed.database}"
        password = parsed.password or ""
    except Exception:
        where, password = "host=<unparseable DATABASE_URL>", ""
    reason = " ".join(str(getattr(error, "orig", error)).split())[:300]
    if password:
        reason = reason.replace(str(password), "***")
    return f"Database unreachable: {where} error={type(error).__name__}: {reason}"


def _sqlite_engine():
    os.makedirs("data", exist_ok=True)
    return create_engine(SQLITE_URL, connect_args={"check_same_thread": False})


def _build_engine():
    """Return (engine, backend_name).

    A dead or expired DATABASE_URL must not take the whole site down: if the
    configured database cannot be reached at startup we log loudly and run on
    local SQLite instead. /health reports which one is in use.
    """
    configured = (os.environ.get("DATABASE_URL") or "").strip()
    if not configured or configured.startswith("sqlite"):
        if configured:
            return create_engine(configured, connect_args={"check_same_thread": False}), "sqlite"
        return _sqlite_engine(), "sqlite"

    last_error = None
    for label, url in _candidate_urls(configured):
        try:
            candidate = create_engine(
                url,
                pool_pre_ping=True,
                pool_recycle=300,
                connect_args={"connect_timeout": 10},
            )
            with candidate.connect() as conn:
                conn.execute(text("SELECT 1"))
            return candidate, label
        except Exception as e:
            last_error = e
            # Never log the URL itself: it contains the password.
            # print() as well: this runs at import time, before logging is configured.
            message = _describe_failure(url, e)
            logger.error(message)
            print(message, flush=True)

    global DATABASE_FALLBACK_REASON
    DATABASE_FALLBACK_REASON = type(last_error).__name__ if last_error else "unknown"
    logger.error(
        "DATABASE_URL is set but the database is unreachable. "
        "Falling back to local SQLite; data will not survive a restart."
    )
    return _sqlite_engine(), "sqlite-fallback"


engine, DATABASE_BACKEND = _build_engine()
SQLALCHEMY_DATABASE_URL = str(engine.url.render_as_string(hide_password=True))
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
