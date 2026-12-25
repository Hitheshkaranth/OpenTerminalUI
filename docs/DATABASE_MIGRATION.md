# Database and migrations

## Which database

- **Docker Compose** starts a bundled Postgres 16 and sets `DATABASE_URL` to it by default.
- **Local development** (`OPENTERMINALUI_ENV=development`) may use SQLite, for example `DATABASE_URL=sqlite:////data/openterminal.db`.
- **Production** (an empty or `production` `OPENTERMINALUI_ENV`) refuses SQLite unless you opt in. See [UPGRADING-security-rehaul.md](UPGRADING-security-rehaul.md).

`postgresql://user:pass@host:5432/dbname` URLs are accepted as-is (the async layer converts them to `postgresql+asyncpg://`).

## Files

- `backend/shared/db.py`: sync engine and sessions (SQLite pragmas, pool settings)
- `backend/db/base.py`: async engine factory
- `backend/alembic.ini`, `backend/alembic/env.py`: Alembic configuration
- `backend/alembic/versions/`: migrations. Alembic owns the full schema: `0019_baseline_orm_tables` creates every ORM table, and `0020_tenant_ownership` backfills per-user ownership.

## Run migrations

```bash
alembic -c backend/alembic.ini upgrade head
```

Back up the database first. The Docker entrypoint (`backend/entrypoint.sh`) runs migrations automatically before starting the API.

## Notes

- On Postgres, BRIN indexes are created for selected timestamp-like columns.
- Keeping an existing SQLite Docker install: follow section 3 of [UPGRADING-security-rehaul.md](UPGRADING-security-rehaul.md).
