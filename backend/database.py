from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker, declarative_base
import logging
import os

logger = logging.getLogger(__name__)

SQLITE_URL = "sqlite:///./data/issues.db"


def _normalize(url: str) -> str:
    # SQLAlchemy needs an explicit driver; hosts hand out postgres:// or postgresql://
    if url.startswith("postgres://"):
        return url.replace("postgres://", "postgresql+psycopg2://", 1)
    if url.startswith("postgresql://"):
        return url.replace("postgresql://", "postgresql+psycopg2://", 1)
    return url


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

    try:
        candidate = create_engine(
            _normalize(configured),
            pool_pre_ping=True,
            pool_recycle=300,
            connect_args={"connect_timeout": 10},
        )
        with candidate.connect() as conn:
            conn.execute(text("SELECT 1"))
        return candidate, "postgres"
    except Exception as e:
        # Never log the URL itself: it contains the password
        logger.error(
            "DATABASE_URL is set but the database is unreachable (%s). "
            "Falling back to local SQLite; data will not survive a restart.",
            type(e).__name__,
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
