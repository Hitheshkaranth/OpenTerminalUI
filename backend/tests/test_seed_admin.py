"""Exercise the startup seeder against a disposable users table."""
import pytest
from passlib.hash import bcrypt
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend.models.user import User, UserRole
from backend.shared import db
from scripts import seed_admin


@pytest.fixture
def users(monkeypatch):
    engine = create_engine("sqlite://")
    factory = sessionmaker(bind=engine)
    User.__table__.create(engine)
    monkeypatch.setattr(db, "engine", engine)
    monkeypatch.setattr(db, "SessionLocal", factory)
    monkeypatch.setattr(seed_admin, "load_local_env", lambda: None)
    monkeypatch.setenv("BOOTSTRAP_ADMIN_EMAIL", " Owner@Example.com ")
    monkeypatch.setenv("BOOTSTRAP_ADMIN_PASSWORD", "test-only-password")
    with factory() as session:
        yield session
    engine.dispose()


def add_user(users, email, role):
    users.add(User(email=email, role=role, hashed_password="unchanged"))
    users.commit()


def test_first_boot_and_restart(users):
    assert seed_admin.main([]) == 0
    admin = users.query(User).one()
    assert (admin.email, admin.role) == ("owner@example.com", UserRole.ADMIN)
    password_hash = admin.hashed_password
    assert seed_admin.main([]) == 0
    users.expire_all()
    assert users.query(User).one().hashed_password == password_hash


def test_recovery_requires_explicit_request(users, capsys):
    add_user(users, "first@example.com", UserRole.VIEWER)
    assert seed_admin.main([]) == 0
    assert "no admin" in capsys.readouterr().err
    assert users.query(User).one().role == UserRole.VIEWER

    assert seed_admin.main(["--recover-missing-admin"]) == 0
    users.expire_all()
    admin = users.query(User).filter_by(role=UserRole.ADMIN).one()
    assert admin.email == "owner@example.com"
    assert bcrypt.verify("test-only-password", admin.hashed_password)
    assert users.query(User).filter_by(role=UserRole.VIEWER).one().hashed_password == "unchanged"
    assert seed_admin.main(["--recover-missing-admin"]) != 0
    assert users.query(User).count() == 2


@pytest.mark.parametrize("email, role", [
    ("owner@example.com", UserRole.VIEWER),
    ("Owner@example.com", UserRole.TRADER),
    ("other@example.com", UserRole.ADMIN),
])
def test_recovery_never_promotes_or_replaces_an_account(users, email, role):
    add_user(users, email, role)
    assert seed_admin.main(["--recover-missing-admin"]) != 0
    users.expire_all()
    existing = users.query(User).one()
    assert (existing.email, existing.role, existing.hashed_password) == (email, role, "unchanged")


@pytest.mark.parametrize("password", ["", "short", " " * 12, "é" * 37])
def test_invalid_recovery_password(users, monkeypatch, password):
    monkeypatch.setenv("BOOTSTRAP_ADMIN_PASSWORD", password)
    assert seed_admin.main(["--recover-missing-admin"]) != 0
    assert users.query(User).count() == 0


@pytest.mark.parametrize("email", ["", "missing-domain", "a b@example.com", "a" * 321 + "@example.com"])
def test_invalid_recovery_email(users, monkeypatch, email):
    monkeypatch.setenv("BOOTSTRAP_ADMIN_EMAIL", email)
    assert seed_admin.main(["--recover-missing-admin"]) != 0
    assert users.query(User).count() == 0


def test_unconfigured_startup_still_skips(users, monkeypatch):
    monkeypatch.delenv("BOOTSTRAP_ADMIN_PASSWORD")
    assert seed_admin.main([]) == 0
    assert users.query(User).count() == 0
