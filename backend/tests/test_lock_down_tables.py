from unittest.mock import MagicMock, patch

import backend.init_db as init_db


def _run(dialect, tables):
    engine = MagicMock()
    engine.dialect.name = dialect
    conn = engine.connect.return_value.execution_options.return_value.__enter__.return_value
    inspector = MagicMock()
    inspector.get_table_names.return_value = tables
    with patch.object(init_db, "engine", engine), patch("sqlalchemy.inspect", return_value=inspector):
        init_db.lock_down_tables()
    return [str(call.args[0]) for call in conn.execute.call_args_list]


def test_postgres_tables_get_row_level_security():
    assert _run("postgresql", ["issues", "grievance_followers", "someone_elses_table"]) == [
        'ALTER TABLE "issues" ENABLE ROW LEVEL SECURITY',
        'ALTER TABLE "grievance_followers" ENABLE ROW LEVEL SECURITY',
    ]


def test_sqlite_is_left_alone():
    assert _run("sqlite", ["issues"]) == []
