#!/usr/bin/env python
"""Idempotently seed an initial admin user so a fresh install can log in right away.

Reads ``BOOTSTRAP_ADMIN_EMAIL`` / ``BOOTSTRAP_ADMIN_PASSWORD`` from the environment
(or the repo-root ``.env``). Safety rules:

* Normal startup skips seeding if any user exists.
* Explicit offline recovery can create a new admin if there is none.
  It never changes existing roles or passwords.
* No-op if no password is configured — never creates an account with a blank /
  guessable password.

Normal startup exits 0 on creation or skip. Database errors and refused
recovery attempts exit non-zero.
"""
from __future__ import annotations

import argparse
import os
import re
import sys
from pathlib import Path

# Make the repo importable when this file is run directly (python scripts/seed_admin.py).
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from backend.config.env import load_local_env


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Seed the first administrator.")
    parser.add_argument(
        "--recover-missing-admin",
        action="store_true",
        help="Offline only: create a new administrator if users exist but no administrator does.",
    )
    recover = parser.parse_args(argv).recover_missing_admin
    load_local_env()
    email = (os.getenv("BOOTSTRAP_ADMIN_EMAIL") or "").strip().lower()
    password = os.getenv("BOOTSTRAP_ADMIN_PASSWORD") or ""

    if recover:
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email) or len(email) > 320:
            print("[seed-admin] Recovery requires a valid bootstrap email.", file=sys.stderr)
            return 1
        if not password.strip() or len(password) < 8 or len(password.encode("utf-8")) > 72:
            print(
                "[seed-admin] Recovery requires a password of at least 8 characters and at most 72 bytes.",
                file=sys.stderr,
            )
            return 1

    if not email or not password:
        print("[seed-admin] BOOTSTRAP_ADMIN_EMAIL/PASSWORD not set; skipping admin seed.")
        return 0

    try:
        from passlib.context import CryptContext

        from backend.models.user import User, UserRole
        from backend.shared.db import Base, SessionLocal, engine
        from sqlalchemy import func
        from sqlalchemy.exc import IntegrityError
    except Exception as exc:  # pragma: no cover - defensive
        print(f"[seed-admin] ERROR: dependencies unavailable ({exc}).", file=sys.stderr)
        return 1

    # Make sure the users table exists (idempotent; harmless if migrations already ran).
    try:
        Base.metadata.create_all(bind=engine, tables=[User.__table__])
    except Exception as exc:
        print(f"[seed-admin] ERROR: could not ensure users table ({exc}).", file=sys.stderr)
        return 1

    pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
    db = SessionLocal()
    try:
        if db.query(User.id).filter(User.role == UserRole.ADMIN).first() is not None:
            if recover:
                print("[seed-admin] Recovery refused: an admin already exists.", file=sys.stderr)
                return 1
            print("[seed-admin] an admin already exists; skipping admin seed.")
            return 0
        if recover:
            if db.query(User.id).filter(func.lower(User.email) == email).first() is not None:
                print("[seed-admin] Recovery requires an unused bootstrap email.", file=sys.stderr)
                return 1
        elif db.query(User.id).first() is not None:
            print(
                "[seed-admin] Users exist but no admin was found. Skipping seed. "
                "See the Getting Started guide for offline recovery.",
                file=sys.stderr,
            )
            return 0
        db.add(
            User(
                email=email,
                hashed_password=pwd_context.hash(password),
                role=UserRole.ADMIN,
            )
        )
        db.commit()
        print("[seed-admin] created initial admin account.")
    except IntegrityError:
        # Another process (e.g. a second replica) seeded concurrently: already exists.
        db.rollback()
        if recover:
            print("[seed-admin] Recovery failed: database constraint conflict.", file=sys.stderr)
            return 1
        print("[seed-admin] admin already exists (concurrent seed); skipping.")
        return 0
    except Exception as exc:
        db.rollback()
        print(f"[seed-admin] ERROR: could not seed admin ({type(exc).__name__}).", file=sys.stderr)
        return 1
    finally:
        db.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
