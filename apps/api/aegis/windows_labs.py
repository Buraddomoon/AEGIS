"""One host-reviewed Windows deployment with the existing campaign gates."""

import hashlib
import json
from datetime import timedelta

from fastapi import HTTPException
from pydantic import AwareDatetime, Field
from sqlalchemy import select, text

from aegis import linux_labs, workspace_db
from aegis.config import settings
from aegis.domain.validation import digest
from aegis.identities import approval_identities_valid
from aegis.integrations.windows_runner import WindowsConnection, WindowsRunnerClient
from aegis.integrations.windows_telemetry import COMPUTER, SID, SOURCE
from aegis.lab_registry import protected_read
from aegis.lab_runner.protocol import WINDOWS_BEHAVIOR, WINDOWS_TEST_ID, Message, WindowsJobSpec
from aegis.lab_runner.server import reject_duplicate_keys
from aegis.models import (
    LEGACY_WORKSPACE_ID,
    Asset,
    Laboratory,
    LabVerification,
    TestDefinition,
    now,
)
from aegis.security import audit

DEFINITION_ID = "windows-file-marker-v1"


class Deployment(Message):
    connection: WindowsConnection
    name: str = Field(min_length=3, max_length=120)
    owner: str = Field(min_length=3, max_length=120)
    isolation: str = Field(min_length=20, max_length=4000)
    allowed_until: AwareDatetime
    computer: str = Field(pattern=COMPUTER)
    executor_sid: str = Field(pattern=SID)


def configured():
    try:
        path = settings().windows_runner_config
        if path is None:
            raise ValueError("Configuração ausente.")
        deployment = Deployment.model_validate(
            json.loads(protected_read(path, 32768), object_pairs_hook=reject_duplicate_keys)
        )
        config = deployment.connection
        if (config.runner_id, config.laboratory_id, config.asset_id) != (
            config.identity.runner_id,
            config.identity.laboratory_id,
            config.identity.asset_id,
        ):
            raise ValueError("Identidades Windows divergentes.")
        material = {
            name: hashlib.sha256(
                protected_read(getattr(config, name), 65536, private=private)
            ).hexdigest()
            for name, private in (
                ("server_ca", False),
                ("client_cert", False),
                ("client_key", True),
            )
        }
        descriptor = {
            **config.identity.model_dump(mode="json"),
            "test_id": WINDOWS_TEST_ID,
            "configuration_hash": digest(
                {"deployment": deployment.model_dump(mode="json"), "material": material}
            ),
            "allowed_until": deployment.allowed_until.isoformat(),
        }
        return deployment, descriptor
    except (ValueError, OSError, RecursionError):
        raise HTTPException(409, "Vínculo Windows ausente, inválido ou indisponível.") from None


def deployment_descriptor(lab_id):
    _, descriptor = configured()
    if descriptor["laboratory_id"] != lab_id:
        raise HTTPException(409, "Laboratório difere do vínculo Windows revisado.")
    return descriptor


def telemetry_scope(lab_id, expected):
    deployment, descriptor = configured()
    if descriptor != expected or descriptor["laboratory_id"] != lab_id:
        raise HTTPException(409, "Fonte Windows mudou durante a revisão.")
    return {
        "provider": SOURCE,
        "configuration_hash": descriptor["configuration_hash"],
        "computer": deployment.computer,
        "executor_sid": deployment.executor_sid,
    }


def scoped_client(run):
    deployment, descriptor = configured()
    if descriptor != run.scope.get("runner") or descriptor["laboratory_id"] != run.laboratory_id:
        raise HTTPException(409, "Vínculo Windows difere do escopo persistido.")
    return WindowsRunnerClient(deployment.connection)


def recover(db, run):
    linux_labs.recover_dispatches(db, run, deployment_descriptor, scoped_client, WindowsJobSpec)


def preview(db):
    if workspace_db.current(db) != LEGACY_WORKSPACE_ID:
        raise HTTPException(409, "Laboratório Windows exige o workspace legado.")
    config, descriptor = configured()
    return {"name": config.name, "owner": config.owner, "isolation": config.isolation, **descriptor}


def latest_verification(db, lab):
    return db.scalar(
        select(LabVerification)
        .where(LabVerification.laboratory_id == lab.id)
        .order_by(LabVerification.created_at.desc(), LabVerification.id.desc())
        .limit(1)
    )


def binding_valid(db, lab):
    if lab.kind != "windows":
        return False
    try:
        descriptor = deployment_descriptor(lab.id)
    except HTTPException:
        return False
    latest = latest_verification(db, lab)
    return bool(latest and latest.configuration_hash == descriptor["configuration_hash"])


def verified(db, lab):
    if not binding_valid(db, lab):
        return False
    latest = latest_verification(db, lab)
    return bool(
        latest.success
        and latest.environment_version == lab.environment_version
        and latest.expires_at > now()
    )


def record_check(db, lab, actor, fingerprint, reason, *, success=False, expires_at=None):
    check = LabVerification(
        laboratory_id=lab.id,
        checked_by=actor.id,
        configuration_hash=fingerprint,
        environment_version=lab.environment_version,
        success=success,
        expires_at=expires_at or now(),
        reason=reason,
    )
    db.add(check)
    return check


def register(db, actor, expected_hash):
    # One Windows binding per configured deployment and no conflict with an existing lab.
    db.execute(text("SELECT pg_advisory_xact_lock(16490873)"))
    proposed = preview(db)
    fingerprint = proposed["configuration_hash"]
    if expected_hash != fingerprint:
        raise HTTPException(409, "Confirme o hash do vínculo Windows atual.")
    definition = db.get(TestDefinition, DEFINITION_ID)
    if not definition or not definition.approved or not test_matches(definition, proposed):
        raise HTTPException(409, "Definição Windows ausente. Revise a migração e o seed host-only.")
    if db.get(Laboratory, proposed["laboratory_id"]) or db.get(Asset, proposed["asset_id"]):
        raise HTTPException(409, "Identidade do laboratório/ativo já está registrada.")
    lab = Laboratory(
        id=proposed["laboratory_id"],
        kind="windows",
        name=proposed["name"],
        owner=proposed["owner"],
        isolation=proposed["isolation"],
        description="VM Windows revisada para marcador benigno de uso único.",
        authorized=False,
    )
    db.add(lab)
    db.flush()
    db.add(
        Asset(
            id=proposed["asset_id"],
            laboratory_id=lab.id,
            name=proposed["name"],
            platform="Windows",
            synthetic=False,
            external_id=f"windows:{proposed['asset_id']}",
        )
    )
    record_check(db, lab, actor, fingerprint, "Vínculo Windows registrado. Preflight pendente.")
    audit(db, actor.id, "lab.windows_register", lab.id, configuration_hash=fingerprint)
    db.commit()
    return lab


def preflight(db, lab, actor):
    if workspace_db.current(db) != LEGACY_WORKSPACE_ID or not binding_valid(db, lab):
        raise HTTPException(409, "Binding Windows não corresponde ao registro revisado.")
    deployment, descriptor = configured()
    fingerprint, revision = descriptor["configuration_hash"], lab.environment_version
    success = False
    reason = "Preflight Windows falhou ou a janela aprovada expirou."
    if deployment.allowed_until > now():
        remote = None
        try:
            remote = WindowsRunnerClient(deployment.connection)
            remote.preflight()
            success, reason = True, "mTLS, plataforma, instância e binário Windows confirmados."
        except Exception:
            pass  # No raw transport or certificate details in the acknowledgement.
        finally:
            if remote:
                remote.close()
    locked = db.scalar(
        select(Laboratory)
        .where(Laboratory.id == lab.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if (
        locked is None
        or locked.environment_version != revision
        or not binding_valid(db, locked)
        or deployment_descriptor(lab.id)["configuration_hash"] != fingerprint
    ):
        raise HTTPException(409, "Vínculo mudou durante o preflight Windows.")
    check = record_check(
        db,
        locked,
        actor,
        fingerprint,
        reason,
        success=success,
        expires_at=min(now() + timedelta(minutes=5), deployment.allowed_until),
    )
    audit(db, actor.id, "lab.preflight", lab.id, success=success, configuration_hash=fingerprint)
    db.commit()
    return check


def test_matches(test, identity):
    return (
        test.id == DEFINITION_ID
        and test.execution_kind == "windows_marker"
        and test.platform == "Windows"
        and test.version == 1
        and test.behavior == WINDOWS_BEHAVIOR
        and identity.get("test_id") == WINDOWS_TEST_ID
    )


def seed_profile(db):
    if db.get(TestDefinition, DEFINITION_ID) is None:
        db.add(
            TestDefinition(
                id=DEFINITION_ID,
                name="Windows • marcador benigno real",
                version=1,
                description="Cria um marcador próprio de 43 bytes em VM Windows isolada.",
                platform="Windows",
                behavior=WINDOWS_BEHAVIOR,
                execution_kind="windows_marker",
                cleanup="Remover o marcador e diretório exclusivos depois de confirmar término.",
                prerequisites="Registro revisado, preflight mTLS e aprovação segregada em janela autorizada.",
                risk="low",
                approved=True,
                expected_rule="",
                demo_outcome="",
            )
        )


def approval_valid(db, run, approval):
    if (
        workspace_db.current(db) != LEGACY_WORKSPACE_ID
        or run.synthetic
        or run.schedule_id
        or approval is None
        or approval.schedule_authorization_id
        or approval.approved_by == run.requested_by
        or approval.expires_at <= now()
        or not approval_identities_valid(db, run, approval)
    ):
        return False
    lab = db.get(Laboratory, run.laboratory_id)
    if not lab or not lab.authorized or not verified(db, lab):
        return False
    try:
        descriptor = deployment_descriptor(lab.id)
    except HTTPException:
        return False
    if run.scope.get("runner") != descriptor or run.scope.get("asset_id") != descriptor["asset_id"]:
        return False
    test = db.get(TestDefinition, DEFINITION_ID)
    asset = db.get(Asset, descriptor["asset_id"])
    return bool(
        test
        and test.approved
        and test_matches(test, descriptor)
        and asset
        and not asset.synthetic
        and asset.platform == "Windows"
        and asset.laboratory_id == lab.id
    )
