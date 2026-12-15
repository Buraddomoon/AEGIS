from functools import lru_cache
from pathlib import Path
from typing import Literal

from cryptography.fernet import Fernet
from pydantic import AnyHttpUrl, Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env", extra="ignore", env_ignore_empty=True, hide_input_in_errors=True
    )
    database_url: str = "postgresql+psycopg://aegis@localhost:18782/aegis"
    redis_url: str = "redis://localhost:18783/0"
    public_origin: str = "http://localhost:18780"
    secure_cookies: bool = False  # Loopback HTTP demo; HTTPS deployments must enable.
    session_hours: int = Field(default=8, ge=1, le=24)
    mfa_encryption_key: SecretStr | None = Field(default=None, repr=False)
    worker_poll_seconds: float = 0.5
    demo_step_seconds: float = Field(default=0.15, ge=0, le=5)
    web_dist: Path = Path("apps/web/dist")
    fixtures_path: Path = Path("fixtures")
    attack_review_cache: Path | None = None
    wazuh_url: str | None = None
    wazuh_username: str | None = None
    wazuh_password: str | None = None
    wazuh_ca_bundle: str | None = None
    wazuh_allowed_ip: str | None = None
    linux_runner_registry: Path | None = None
    linux_runner_config: Path | None = None
    windows_runner_config: Path | None = None
    linux_scheduling_enabled: bool = False
    github_ci_policy: Path | None = None
    defensive_profiles: Path | None = None
    elastic_security_profile: Path | None = None
    wazuh_collection_config: Path | None = None
    investigation_assistance_demo: bool = False
    sigma_validation_scope: Path | None = None
    operating_mode: Literal["normal", "recovery"] = "normal"
    recovery_access_token: SecretStr | None = Field(default=None, repr=False)
    recovery_reconciliation_id: str | None = Field(default=None, pattern=r"^[a-f0-9]{32}$")
    recovery_reconciliation_hash: str | None = Field(default=None, pattern=r"^[a-f0-9]{64}$")

    @model_validator(mode="after")
    def validate_browser_origin(self) -> "Settings":
        origin = AnyHttpUrl(self.public_origin)
        if (
            "*" in self.public_origin
            or origin.path != "/"
            or origin.query is not None
            or origin.fragment is not None
            or origin.username is not None
            or origin.password is not None
            or str(origin).removesuffix("/") != self.public_origin
        ):
            raise ValueError("PUBLIC_ORIGIN must be one exact HTTP(S) origin")
        if self.secure_cookies != (origin.scheme == "https"):
            raise ValueError("SECURE_COOKIES must be enabled for HTTPS and disabled for HTTP")
        if self.mfa_encryption_key is not None:
            if not self.secure_cookies:
                raise ValueError("MFA requires an exact HTTPS origin and secure cookies")
            try:
                Fernet(self.mfa_encryption_key.get_secret_value())
            except ValueError:
                raise ValueError("Invalid MFA encryption key") from None
        return self


@lru_cache
def settings() -> Settings:
    return Settings()


def require_normal_operation() -> None:
    if settings().operating_mode != "normal":
        raise RuntimeError("Operação bloqueada: aplicação em quarentena de recuperação.")
