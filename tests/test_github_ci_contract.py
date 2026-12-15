import hmac
import json
import secrets
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from aegis.config import settings
from aegis.integrations import github_ci
from fastapi import HTTPException


def reviewed_policy(instant):
    return {
        "format": "aegis-github-ci/1",
        "repository_id": 123,
        "repository": "example/rules",
        "event": "push",
        "ref": "refs/heads/main",
        "commit": "1" * 40,
        "workspace_id": str(uuid4()),
        "campaign_id": str(uuid4()),
        "run_id": str(uuid4()),
        "approval_id": str(uuid4()),
        "responsible_id": str(uuid4()),
        "scope_hash": "2" * 64,
        "expires_at": (instant + timedelta(minutes=10)).isoformat(),
        "hmac_key": secrets.token_hex(32),
    }


def event_body(policy, instant, **overrides):
    return json.dumps(
        {
            **policy.coordinates(),
            "action": "dispatch",
            "delivery": str(uuid4()),
            "timestamp": int(instant.timestamp()),
            **overrides,
        }
    ).encode()


def signature(policy, body):
    key = bytes.fromhex(policy.hmac_key.get_secret_value())
    return "sha256=" + hmac.digest(key, b"aegis-github-ci/1\n" + body, "sha256").hex()


@pytest.fixture
def contract(monkeypatch):
    instant = datetime.now(UTC).replace(microsecond=0)
    policy = github_ci.Policy.model_validate_json(json.dumps(reviewed_policy(instant)))
    calls = []
    monkeypatch.setattr(
        github_ci, "rate_limit", lambda *args, **kwargs: calls.append((args, kwargs))
    )
    return policy, instant, calls


def test_authenticates_exact_bytes_and_limits_integration(contract):
    policy, instant, calls = contract
    body = event_body(policy, instant)
    signed = signature(policy, body)
    assert (
        github_ci.authenticate(policy, body, [signed], instant).coordinates()
        == policy.coordinates()
    )
    assert calls == [(("github-ci:123",), {"limit": 30, "seconds": 60})]
    for raw, headers in [(body + b" ", [signed]), (body, [signed, signed]), (body, [])]:
        with pytest.raises(HTTPException) as error:
            github_ci.authenticate(policy, raw, headers, instant)
        assert error.value.status_code == 401
    assert len(calls) == 1


@pytest.mark.parametrize(
    ("changes", "code"),
    [
        ({"repository_id": 124}, 403),
        ({"repository": "other/rules"}, 403),
        ({"ref": "refs/heads/other"}, 403),
        ({"commit": "3" * 40}, 403),
        ({"commit": "0" * 40}, 422),
        ({"event": "pull_request"}, 422),
        ({"action": "approve"}, 422),
        ({"campaign_id": "unreviewed"}, 422),
        ({"command": "unreviewed"}, 422),
        ({"target": "unreviewed"}, 422),
        ({"delivery": "unvalidated"}, 422),
        ({"timestamp": "1"}, 422),
    ],
)
def test_rejects_unreviewed_or_invalid_event(contract, changes, code):
    policy, instant, _ = contract
    body = event_body(policy, instant, **changes)
    with pytest.raises(HTTPException) as error:
        github_ci.authenticate(policy, body, [signature(policy, body)], instant)
    assert error.value.status_code == code


def test_rejects_signature_outside_window_expired_policy_and_duplicates(contract):
    policy, instant, _ = contract
    body = event_body(policy, instant)
    signed = signature(policy, body)
    for difference in (301, -31):
        with pytest.raises(HTTPException, match="janela"):
            github_ci.authenticate(policy, body, [signed], instant + timedelta(seconds=difference))
    expired = policy.model_copy(update={"expires_at": instant})
    with pytest.raises(HTTPException, match="política"):
        github_ci.authenticate(expired, body, [signed], instant)
    duplicate = b'{"commit":"unsigned",' + body[1:]
    with pytest.raises(HTTPException, match="inválido"):
        github_ci.authenticate(policy, duplicate, [signature(policy, duplicate)], instant)
    with pytest.raises(HTTPException, match="limite"):
        github_ci.authenticate(policy, b" " * (github_ci.MAX_EVENT_BYTES + 1), [signed], instant)


def test_policy_requires_protected_opt_in_and_redacts_key(monkeypatch, tmp_path):
    monkeypatch.setattr(settings(), "github_ci_policy", None)
    with pytest.raises(HTTPException) as disabled:
        github_ci.load_policy()
    assert disabled.value.status_code == 404
    path = tmp_path / "policy.json"
    data = reviewed_policy(datetime.now(UTC))
    path.write_text(json.dumps(data))
    path.chmod(0o600)
    monkeypatch.setattr(settings(), "github_ci_policy", path)
    policy = github_ci.load_policy()
    assert data["hmac_key"] not in repr(policy)
    assert "hmac_key" not in policy.model_dump()
    path.chmod(0o644)
    with pytest.raises(HTTPException) as invalid:
        github_ci.load_policy()
    assert invalid.value.status_code == 503
