"""One host-provisioned Elastic Security profile for a dedicated lab and asset."""

import json
import re
import ssl
from hashlib import sha256
from pathlib import Path
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, SecretStr

from aegis.config import settings
from aegis.domain.validation import digest
from aegis.integrations.indexer_transport import pinned_origin
from aegis.lab_registry import protected_read

PROVIDER = "elastic-security"


class ElasticPolicy(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, str_strip_whitespace=True)
    schema_id: Literal["elastic-security-9.4/1"]
    laboratory_id: UUID
    asset_id: UUID
    host_id: str = Field(pattern=r"^[A-Za-z0-9_.-]{1,128}$")
    expected_rule: str = Field(pattern=r"^[A-Za-z0-9_.-]{1,80}$")
    space_id: str = Field(pattern=r"^aegis-[a-z0-9][a-z0-9_-]{0,16}$")
    telemetry_index: str = Field(pattern=r"^aegis-events-[a-z0-9][a-z0-9_-]{0,46}$")
    clock_skew_seconds: Literal[5] = 5
    ingestion_window_seconds: Literal[30] = 30
    ingestion_wait_seconds: Literal[30] = 30
    poll_interval_seconds: Literal[2] = 2
    request_timeout_seconds: Literal[3] = 3

    @property
    def alerts_alias(self) -> str:
        return f".alerts-security.alerts-{self.space_id}"


class ElasticProfile(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, hide_input_in_errors=True)
    revision: int = Field(ge=1)
    url: str
    allowed_ip: str
    ca_file: Path
    api_key_file: Path
    policy: ElasticPolicy


class ResolvedElasticProfile(BaseModel):
    model_config = ConfigDict(frozen=True)
    profile: ElasticProfile
    api_key: SecretStr
    ca: str = Field(repr=False)

    def scope(self) -> dict:
        profile = self.profile
        return {
            "provider": PROVIDER,
            "revision": profile.revision,
            "policy": profile.policy.model_dump(mode="json"),
            "configuration_hash": digest(
                {
                    "profile": profile.model_dump(mode="json"),
                    "ca_sha256": sha256(self.ca.encode()).hexdigest(),
                }
            ),
        }


def load_profile() -> ResolvedElasticProfile | None:
    path = settings().elastic_security_profile
    if path is None:
        return None

    def unique_fields(pairs):
        fields = dict(pairs)
        if len(fields) != len(pairs):
            raise ValueError("Campo duplicado no perfil.")
        return fields

    try:
        profile = ElasticProfile.model_validate(
            json.loads(protected_read(path, 16384), object_pairs_hook=unique_fields)
        )
        pinned_origin(profile.url, profile.allowed_ip)
        api_key = protected_read(profile.api_key_file, 4096).decode("ascii").rstrip("\r\n")
        if not re.fullmatch(r"[A-Za-z0-9+/]{1,4094}={0,2}", api_key):
            raise ValueError("Formato de chave inválido.")
        ca = protected_read(profile.ca_file, 65536, private=False).decode()
        ssl.create_default_context(cadata=ca)
    except (ValueError, OSError):
        raise ValueError("Perfil Elastic Security indisponível ou inválido.") from None
    return ResolvedElasticProfile(profile=profile, api_key=SecretStr(api_key), ca=ca)
