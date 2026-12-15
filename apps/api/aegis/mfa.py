"""TOTP verification and enrollment under the existing identity transaction lock."""

import json
import re
import secrets
from datetime import timedelta

import pyotp
from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException, Request
from pyotp.exceptions import OTPVerificationError

from aegis.config import settings
from aegis.models import UserMfa, now
from aegis.security import rate_limit, token_hash

SETUP_TTL_SECONDS = 600
RECOVERY_SESSION_SECONDS = 600
RECOVERY_CODE_COUNT = 10


def cipher() -> Fernet:
    key = settings().mfa_encryption_key
    if key is None:
        raise HTTPException(503, "Autenticação em duas etapas indisponível.")
    return Fernet(key.get_secret_value())


def require_origin(request: Request) -> None:
    if request.headers.get("origin") != settings().public_origin:
        raise HTTPException(403, "Origem não autorizada.")


def timecode(secret: str, code: str, last: int = -1) -> int:
    authenticator = pyotp.TOTP(secret)
    try:
        matched = authenticator.verify_and_get_timecode(code, for_time=now(), valid_window=1)
    except OTPVerificationError:
        raise HTTPException(403, "Código de autenticação inválido ou já utilizado.") from None
    if matched <= last:
        raise HTTPException(403, "Código de autenticação inválido ou já utilizado.")
    return matched


def enrolled_secret(factor: UserMfa) -> str:
    try:
        decrypted = cipher().decrypt(factor.encrypted_secret).decode("ascii")
    except (InvalidToken, UnicodeError):
        raise HTTPException(503, "Autenticação em duas etapas indisponível.") from None
    identifier, _, secret = decrypted.partition(":")
    if identifier != factor.user_id or not re.fullmatch(r"[A-Z2-7]{32}", secret):
        raise HTTPException(503, "Autenticação em duas etapas indisponível.")
    return secret


def consume_code(factor: UserMfa, code: str | None) -> None:
    if code is None or not re.fullmatch(r"[0-9]{6}", code):
        raise HTTPException(403, "Informe o código atual do aplicativo autenticador.")
    factor.last_timecode = timecode(enrolled_secret(factor), code, factor.last_timecode)


def consume_login_factor(factor: UserMfa, code: str) -> bool:
    if re.fullmatch(r"[a-fA-F0-9]{32}", code):
        enrolled_secret(factor)
        digest = token_hash(code.lower())
        remaining = [
            stored
            for stored in factor.recovery_hashes
            if not secrets.compare_digest(stored, digest)
        ]
        if len(remaining) == len(factor.recovery_hashes):
            raise HTTPException(403, "Código de recuperação inválido ou já utilizado.")
        factor.recovery_hashes = remaining
        return True
    consume_code(factor, code)
    return False


def allow_recovery_setup(factor: UserMfa, session_hash: str) -> bool:
    return (
        factor.recovery_session_hash == session_hash
        and factor.recovery_expires_at is not None
        and factor.recovery_expires_at > now()
    )


def mark_recovery_session(factor: UserMfa, token: str) -> None:
    factor.recovery_session_hash = token_hash(token)
    factor.recovery_expires_at = now() + timedelta(seconds=RECOVERY_SESSION_SECONDS)


def start_setup(user_id: str, session_hash: str) -> dict[str, str]:
    secret = pyotp.random_base32()
    payload = json.dumps([user_id, session_hash, secret]).encode("ascii")
    token = cipher().encrypt(payload).decode("ascii")
    return {"setup_token": token, "secret": secret}


def confirm_setup(factor: UserMfa, session_hash: str, setup_token: str, code: str) -> list[str]:
    encryption = cipher()
    try:
        identifier, bound_session, secret = json.loads(
            encryption.decrypt(setup_token.encode(), ttl=SETUP_TTL_SECONDS)
        )
    except (InvalidToken, UnicodeError, ValueError, TypeError):
        raise HTTPException(403, "Configuração de autenticação inválida ou expirada.") from None
    if identifier != factor.user_id or not secrets.compare_digest(bound_session, session_hash):
        raise HTTPException(403, "Configuração de autenticação inválida ou expirada.")
    matched = timecode(secret, code)
    recovery_codes = [secrets.token_hex(16) for _ in range(RECOVERY_CODE_COUNT)]
    factor.encrypted_secret = encryption.encrypt(f"{identifier}:{secret}".encode()).decode("ascii")
    factor.last_timecode = matched
    factor.recovery_hashes = [token_hash(item) for item in recovery_codes]
    factor.recovery_session_hash = None
    factor.recovery_expires_at = None
    return recovery_codes


def limit_management(user_id: str) -> None:
    rate_limit("mfa-management:" + user_id, 10, 300)
