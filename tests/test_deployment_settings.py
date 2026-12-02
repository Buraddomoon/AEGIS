import pytest
from aegis.config import Settings
from pydantic import ValidationError


@pytest.mark.parametrize(
    ("origin", "secure"),
    [
        ("http://localhost:18780", False),
        ("http://192.168.253.4:8080", False),
        ("http://[::1]:18780", False),
        ("https://aegis.localhost:18784", True),
        ("https://service.example", True),
    ],
)
def test_exact_browser_origins(origin, secure):
    assert (
        Settings(_env_file=None, public_origin=origin, secure_cookies=secure).public_origin
        == origin
    )


@pytest.mark.parametrize(
    "origin",
    [
        "*",
        "https://*.example",
        "https://service.example,https://other.example",
        "https://service.example/",
        "https://service.example/a",
        "https://service.example?",
        "https://service.example#",
        "https://user:secret@service.example",
        "https://service.example:443",
        "https://Service.example",
        " https://service.example",
        "file://service.example",
    ],
)
def test_invalid_origins_fail_without_echoing_input(origin):
    with pytest.raises(ValidationError) as error:
        Settings(_env_file=None, public_origin=origin, secure_cookies=True)
    assert "input_value" not in str(error.value)
    assert "secret@" not in str(error.value)


@pytest.mark.parametrize(
    ("origin", "secure"),
    [("https://service.example", False), ("http://localhost:18780", True)],
)
def test_origin_and_cookie_security_must_match(origin, secure):
    with pytest.raises(ValidationError, match="SECURE_COOKIES"):
        Settings(_env_file=None, public_origin=origin, secure_cookies=secure)
