from sqlalchemy import text
from backend.database import engine
import logging

logger = logging.getLogger(__name__)

def add_missing_columns():
    """Add any column the models define that an existing table lacks.

    Deployed databases (including the SQLite file shipped in backend/data) were
    created by older versions of the models. create_all() never alters an
    existing table, so every query touching a newer column failed with a 500.
    """
    from sqlalchemy import inspect
    from backend.database import Base
    import backend.models  # noqa: F401  (registers the tables on Base)

    inspector = inspect(engine)
    existing_tables = set(inspector.get_table_names())
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
        for table in Base.metadata.sorted_tables:
            if table.name not in existing_tables:
                continue
            present = {col["name"] for col in inspector.get_columns(table.name)}
            for column in table.columns:
                if column.name in present:
                    continue
                col_type = column.type.compile(dialect=engine.dialect)
                try:
                    # Added as nullable with no constraints: safe on a populated table
                    conn.execute(text(f'ALTER TABLE "{table.name}" ADD COLUMN "{column.name}" {col_type}'))
                    logger.info(f"Migrated database: added {table.name}.{column.name}")
                except Exception as e:
                    logger.error(f"Could not add column {table.name}.{column.name}: {e}")


def lock_down_tables():
    """Turn on Postgres row-level security for the app's own tables.

    Some Postgres hosts also serve the public schema over a web API. Row-level
    security keeps that API away from tables only this backend should touch.
    No policies are added, so that API gets nothing. This app connects as the
    tables' owner, and owners are not subject to row-level security.
    """
    if engine.dialect.name != "postgresql":
        return
    from sqlalchemy import inspect
    from backend.database import Base
    import backend.models  # noqa: F401  (registers the tables on Base)

    existing_tables = set(inspect(engine).get_table_names())
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
        for table in Base.metadata.sorted_tables:
            if table.name not in existing_tables:
                continue
            try:
                conn.execute(text(f'ALTER TABLE "{table.name}" ENABLE ROW LEVEL SECURITY'))
            except Exception as e:
                logger.error(f"Could not enable row-level security on {table.name}: {e}")


def migrate_db():
    try:
        add_missing_columns()
    except Exception as e:
        logger.error(f"Schema sync failed: {e}")
    try:
        lock_down_tables()
    except Exception as e:
        logger.error(f"Could not lock down tables: {e}")
    _legacy_migrations()


def _legacy_migrations():
    """
    Perform database migrations.
    This is a simple MVP migration strategy.
    """
    try:
        # AUTOCOMMIT: on Postgres one failed "already exists" statement would otherwise
        # abort the transaction and silently skip every statement after it.
        with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
            # Check for upvotes column and add if missing
            try:
                # SQLite doesn't support IF NOT EXISTS in ALTER TABLE
                # So we just try to add it and ignore error if it exists
                conn.execute(text("ALTER TABLE issues ADD COLUMN upvotes INTEGER DEFAULT 0"))
                logger.info("Migrated database: Added upvotes column.")
            except Exception:
                pass

            # Check if index exists or create it
            try:
                conn.execute(text("CREATE INDEX ix_issues_upvotes ON issues (upvotes)"))
                logger.info("Migrated database: Added index on upvotes column.")
            except Exception:
                pass

            # Add index on created_at for faster sorting
            try:
                conn.execute(text("CREATE INDEX ix_issues_created_at ON issues (created_at)"))
                logger.info("Migrated database: Added index on created_at column.")
            except Exception:
                pass

            # Add index on status for faster filtering
            try:
                conn.execute(text("CREATE INDEX ix_issues_status ON issues (status)"))
                logger.info("Migrated database: Added index on status column.")
            except Exception:
                pass

            # --- New Migrations ---

            # Add action_plan column
            try:
                conn.execute(text("ALTER TABLE issues ADD COLUMN action_plan TEXT"))
                print("Migrated database: Added action_plan column.")
            except Exception:
                pass

            # Add index on user_email
            try:
                conn.execute(text("CREATE INDEX ix_issues_user_email ON issues (user_email)"))
                print("Migrated database: Added index on user_email column.")
            except Exception:
                pass

            # Add index on source
            try:
                conn.execute(text("CREATE INDEX ix_issues_source ON issues (source)"))
                print("Migrated database: Added index on source column.")
            except Exception:
                pass

            # Add latitude column
            try:
                conn.execute(text("ALTER TABLE issues ADD COLUMN latitude FLOAT"))
                print("Migrated database: Added latitude column.")
            except Exception:
                pass

            # Add longitude column
            try:
                conn.execute(text("ALTER TABLE issues ADD COLUMN longitude FLOAT"))
                print("Migrated database: Added longitude column.")
            except Exception:
                pass

            # Add index on latitude for faster spatial queries
            try:
                conn.execute(text("CREATE INDEX ix_issues_latitude ON issues (latitude)"))
                logger.info("Migrated database: Added index on latitude column.")
            except Exception:
                # Index likely already exists
                pass

            # Add index on longitude for faster spatial queries
            try:
                conn.execute(text("CREATE INDEX ix_issues_longitude ON issues (longitude)"))
                logger.info("Migrated database: Added index on longitude column.")
            except Exception:
                # Index likely already exists
                pass

            # Add composite index for optimized spatial+status queries
            try:
                conn.execute(text("CREATE INDEX ix_issues_status_lat_lon ON issues (status, latitude, longitude)"))
                logger.info("Migrated database: Added composite index on status, latitude, longitude.")
            except Exception:
                # Index likely already exists
                pass

            # Add location column
            try:
                conn.execute(text("ALTER TABLE issues ADD COLUMN location VARCHAR"))
                print("Migrated database: Added location column.")
            except Exception:
                pass

            # Add action_plan column
            try:
                conn.execute(text("ALTER TABLE issues ADD COLUMN action_plan TEXT"))
                print("Migrated database: Added action_plan column.")
            except Exception:
                pass

            # Add index on user_email
            try:
                conn.execute(text("CREATE INDEX ix_issues_user_email ON issues (user_email)"))
                logger.info("Migrated database: Added index on user_email column.")
            except Exception:
                # Index likely already exists
                pass

            # --- Grievance Migrations ---
            # Add latitude column to grievances
            try:
                conn.execute(text("ALTER TABLE grievances ADD COLUMN latitude FLOAT"))
                logger.info("Migrated database: Added latitude column to grievances.")
            except Exception:
                pass

            # Add longitude column to grievances
            try:
                conn.execute(text("ALTER TABLE grievances ADD COLUMN longitude FLOAT"))
                logger.info("Migrated database: Added longitude column to grievances.")
            except Exception:
                pass

            # Add address column to grievances
            try:
                conn.execute(text("ALTER TABLE grievances ADD COLUMN address VARCHAR"))
                logger.info("Migrated database: Added address column to grievances.")
            except Exception:
                pass

            # Add index on latitude (grievances)
            try:
                conn.execute(text("CREATE INDEX ix_grievances_latitude ON grievances (latitude)"))
            except Exception:
                pass

            # Add index on longitude (grievances)
            try:
                conn.execute(text("CREATE INDEX ix_grievances_longitude ON grievances (longitude)"))
            except Exception:
                pass

            # Add composite index for spatial+status (grievances)
            try:
                conn.execute(text("CREATE INDEX ix_grievances_status_lat_lon ON grievances (status, latitude, longitude)"))
                logger.info("Migrated database: Added composite index on status, latitude, longitude for grievances.")
            except Exception:
                pass

            # Add composite index for status+jurisdiction (grievances)
            try:
                conn.execute(text("CREATE INDEX ix_grievances_status_jurisdiction ON grievances (status, current_jurisdiction_id)"))
                logger.info("Migrated database: Added composite index on status, jurisdiction for grievances.")
            except Exception:
                pass

            logger.info("Database migration check completed.")
    except Exception as e:
        logger.error(f"Database migration error: {e}")
