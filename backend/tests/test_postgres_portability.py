"""Postgres is the Docker default; these guard DDL that only SQLite accepts."""
import re
from pathlib import Path

from backend.shared.sqlite_utils import portable_ddl

BACKEND = Path(__file__).resolve().parents[1]


def test_portable_ddl_translates_only_for_postgres():
    sql = "CREATE TABLE t (id INTEGER PRIMARY KEY AUTOINCREMENT, REALIZED_note TEXT, oi REAL NOT NULL)"
    assert portable_ddl(sql, "sqlite") == sql
    assert portable_ddl(sql, "postgresql") == (
        "CREATE TABLE t (id BIGSERIAL PRIMARY KEY, REALIZED_note TEXT, oi DOUBLE PRECISION NOT NULL)")


def test_migrations_do_not_default_booleans_to_integers():
    offenders = [
        f"{path.name}: {line.strip()}"
        for path in (BACKEND / "alembic" / "versions").glob("*.py")
        for line in path.read_text(encoding="utf-8").splitlines()
        if re.search(r"Boolean\(\).*server_default=(sa\.text\()?[\"'][01][\"']", line)
    ]
    assert offenders == []


def test_revision_ids_fit_the_version_column():
    ids = [re.search(r'^revision(?::\s*str)?\s*=\s*["\'](.+?)["\']', path.read_text(encoding="utf-8"), re.M)
           for path in (BACKEND / "alembic" / "versions").glob("*.py")]
    # Migration 0008 widens alembic_version.version_num from 32 to 64.
    assert ids and all(match and len(match.group(1)) <= 64 for match in ids)
