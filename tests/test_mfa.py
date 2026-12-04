from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import pyotp
import pytest
from aegis import mfa
from aegis.config import Settings, settings
from aegis.db import session_factory
from aegis.main import app
from aegis.models import AuditEvent, UserMfa
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from pydantic import SecretStr, ValidationError
from sqlalchemy import select

ORIGIN = "https://testserver"
PASSWORD = "Test-only-randomized-scope-23!"


@pytest.fixture
def mfa_clock(monkeypatch):
    clock = [datetime(2026, 12, 4, 12, 0, tzinfo=UTC)]
    monkeypatch.setattr(mfa, "now", lambda: clock[0])
    return clock


@pytest.fixture
def browser(db_ready, monkeypatch, mfa_clock):
    monkeypatch.setattr(settings(), "public_origin", ORIGIN)
    monkeypatch.setattr(settings(), "secure_cookies", True)
    monkeypatch.setattr(settings(), "mfa_encryption_key", SecretStr(Fernet.generate_key().decode()))
    with TestClient(app, base_url=ORIGIN, headers={"origin": ORIGIN}) as client:
        yield client


def login(client, *, username="viewer", password=PASSWORD, factor=None):
    data = {"username": username, "password": password}
    if factor is not None:
        data["factor"] = factor
    return client.post("/api/v1/auth/login", headers={"x-aegis-request": "browser"}, json=data)


def mutate(client, path, data, *, csrf=True, origin=ORIGIN):
    headers = {"origin": origin}
    if csrf:
        headers["x-csrf-token"] = client.cookies["aegis_csrf"]
    return client.post("/api/v1/auth/" + path, headers=headers, json=data)


def setup(client):
    response = mutate(client, "mfa/setup", {"current_password": PASSWORD})
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    return response.json()


def confirm(client, candidate, clock):
    authenticator = pyotp.TOTP(candidate["secret"])
    response = mutate(
        client,
        "mfa/confirm",
        {"setup_token": candidate["setup_token"], "code": authenticator.at(clock[0])},
    )
    assert response.status_code == 200
    return authenticator, response.json()["recovery_codes"]


def enroll(client, clock):
    assert login(client).status_code == 200
    return confirm(client, setup(client), clock)


def test_key_requires_https_and_is_not_in_config_repr():
    key = Fernet.generate_key().decode()
    with pytest.raises(ValidationError, match="MFA requires an exact HTTPS"):
        Settings(mfa_encryption_key=key)
    config = Settings(mfa_encryption_key=key, public_origin=ORIGIN, secure_cookies=True)
    assert key not in repr(config)
    with pytest.raises(ValidationError, match="Invalid MFA encryption key"):
        Settings(mfa_encryption_key="malformed", public_origin=ORIGIN, secure_cookies=True)


def test_setup_requires_password_origin_csrf_session_binding_and_expiry(
    browser, mfa_clock, monkeypatch
):
    assert login(browser).status_code == 200
    data = {"current_password": PASSWORD}
    assert mutate(browser, "mfa/setup", data, csrf=False).status_code == 403
    assert mutate(browser, "mfa/setup", data, origin="https://other.invalid").status_code == 403
    assert mutate(browser, "mfa/setup", {"current_password": "wrong"}).status_code == 403
    candidate = setup(browser)
    body = {
        "setup_token": candidate["setup_token"],
        "code": pyotp.TOTP(candidate["secret"]).at(mfa_clock[0]),
    }
    with TestClient(app, base_url=ORIGIN, headers={"origin": ORIGIN}) as other:
        assert login(other).status_code == 200
        assert mutate(other, "mfa/confirm", body).status_code == 403
    with monkeypatch.context() as patch:
        patch.setattr(mfa, "SETUP_TTL_SECONDS", -1)
        assert mutate(browser, "mfa/confirm", body).status_code == 403
    assert browser.get("/api/v1/auth/mfa").json()["enabled"] is False


def test_enrollment_revokes_old_sessions_and_persists_no_clear_secrets(browser, mfa_clock):
    assert login(browser).status_code == 200
    original = browser.cookies["aegis_session"]
    with TestClient(app, base_url=ORIGIN, headers={"origin": ORIGIN}) as other:
        assert login(other).status_code == 200
        candidate = setup(browser)
        _, codes = confirm(browser, candidate, mfa_clock)
        assert len(set(codes)) == 10
        assert browser.cookies["aegis_session"] != original
        assert browser.get("/api/v1/auth/me").status_code == 200
        assert other.get("/api/v1/auth/me").status_code == 401
        status = browser.get("/api/v1/auth/mfa").json()
    assert status == {"enabled": True, "available": True, "recovery_setup": False}
    with session_factory()() as db:
        factor = db.scalar(select(UserMfa))
        assert candidate["secret"] not in factor.encrypted_secret
        assert all(code not in factor.recovery_hashes for code in codes)
        audit = str([event.details for event in db.scalars(select(AuditEvent))])
        assert all(value not in audit for value in [*codes, candidate["secret"], PASSWORD])


def test_login_replay_expiry_and_lockout(browser, mfa_clock):
    authenticator, _ = enroll(browser, mfa_clock)
    with TestClient(app, base_url=ORIGIN, headers={"origin": ORIGIN}) as other:
        challenge = login(other)
        assert challenge.status_code == 202
        assert challenge.json() == {"mfa_required": True}
        assert not challenge.headers.get_list("set-cookie")
        assert other.get("/api/v1/auth/me").status_code == 401
        assert login(other, factor=authenticator.at(mfa_clock[0])).status_code == 403
        mfa_clock[0] += timedelta(seconds=120)
        assert (
            login(other, factor=authenticator.at(mfa_clock[0] - timedelta(seconds=90))).status_code
            == 403
        )
        code = authenticator.at(mfa_clock[0])
        success = login(other, factor=code)
        assert success.status_code == 200
        assert all(
            "Secure" in cookie and "SameSite=strict" in cookie
            for cookie in success.headers.get_list("set-cookie")
        )
        assert "HttpOnly" in success.headers.get_list("set-cookie")[0]
        assert login(other, factor=code).status_code == 403
        for _ in range(4):
            assert login(other, factor="invalid").status_code == 403
        assert login(other, factor=code).status_code == 429


def test_recovery_consumed_once_across_parallel_requests_and_replaces_factor(browser, mfa_clock):
    _, codes = enroll(browser, mfa_clock)
    with (
        TestClient(app, base_url=ORIGIN, headers={"origin": ORIGIN}) as first,
        TestClient(app, base_url=ORIGIN, headers={"origin": ORIGIN}) as second,
        ThreadPoolExecutor(max_workers=2) as pool,
    ):
        attempts = [pool.submit(login, client, factor=codes[0]) for client in (first, second)]
        results = [attempt.result().status_code for attempt in attempts]
        assert sorted(results) == [200, 403]
        recovered = (first, second)[results.index(200)]
        assert browser.get("/api/v1/auth/me").status_code == 401
        assert recovered.get("/api/v1/auth/mfa").json()["recovery_setup"] is True
        candidate = setup(recovered)
        prior_session = recovered.cookies["aegis_session"]
        fresh, fresh_codes = confirm(recovered, candidate, mfa_clock)
        assert recovered.cookies["aegis_session"] != prior_session
        assert recovered.get("/api/v1/auth/mfa").json()["recovery_setup"] is False
        assert login(browser, factor=codes[1]).status_code == 403
        assert not set(codes).intersection(fresh_codes)
        mfa_clock[0] += timedelta(seconds=30)
        assert login(browser, factor=fresh.at(mfa_clock[0])).status_code == 200


def test_missing_key_and_administrative_password_reset_do_not_bypass_factor(
    browser, mfa_clock, monkeypatch
):
    _, codes = enroll(browser, mfa_clock)
    with TestClient(app, base_url=ORIGIN, headers={"origin": ORIGIN}) as admin:
        assert login(admin, username="administrator").status_code == 200
        identifier = browser.get("/api/v1/auth/me").json()["id"]
        password = "Only a synthetic reset for MFA"
        response = admin.post(
            f"/api/v1/users/{identifier}/password",
            headers={"x-csrf-token": admin.cookies["aegis_csrf"]},
            json={"new_password": password, "confirm": True},
        )
        assert response.status_code == 204
        assert browser.get("/api/v1/auth/me").status_code == 401
        assert login(browser, password=password).status_code == 202
        with monkeypatch.context() as patch:
            patch.setattr(settings(), "mfa_encryption_key", None)
            assert login(browser, password=password, factor=codes[0]).status_code == 503
        assert login(browser, password=password, factor=codes[0]).status_code == 200


def test_removal_requires_fresh_factor_and_revokes_existing_sessions(browser, mfa_clock):
    authenticator, _ = enroll(browser, mfa_clock)
    payload = {
        "current_password": PASSWORD,
        "confirm": True,
        "code": authenticator.at(mfa_clock[0]),
    }
    assert mutate(browser, "mfa/remove", payload).status_code == 403
    mfa_clock[0] += timedelta(seconds=30)
    payload["code"] = authenticator.at(mfa_clock[0])
    assert mutate(browser, "mfa/remove", payload).status_code == 204
    assert browser.get("/api/v1/auth/me").status_code == 401
    assert login(browser).status_code == 200
    with session_factory()() as db:
        assert db.scalar(select(UserMfa)) is None


def test_password_change_requires_current_password_and_fresh_factor(browser, mfa_clock):
    authenticator, _ = enroll(browser, mfa_clock)
    replacement = "New password for an isolated MFA test"
    payload = {"current_password": PASSWORD, "new_password": replacement, "confirm": True}
    assert mutate(browser, "password", payload).status_code == 403
    payload["mfa_code"] = authenticator.at(mfa_clock[0])
    assert mutate(browser, "password", payload).status_code == 403
    mfa_clock[0] += timedelta(seconds=30)
    payload["mfa_code"] = authenticator.at(mfa_clock[0])
    assert mutate(browser, "password", payload).status_code == 204
    assert browser.get("/api/v1/auth/me").status_code == 401
    assert login(browser).status_code == 401
    assert login(browser, password=replacement).status_code == 202
