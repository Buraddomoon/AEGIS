import secrets
from typing import Annotated, Literal

import httpx
import yaml
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.encoders import jsonable_encoder
from fastapi.responses import HTMLResponse
from sigma.exceptions import SigmaError
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from aegis import (
    analytics,
    binding_review,
    identities,
    lab_registry,
    linux_labs,
    mfa,
    queries,
    rule_links,
    scheduling,
    schemas,
    services,
    telemetry,
    windows_labs,
    worker_heartbeat,
    workspace_db,
    workspaces,
)
from aegis.analytics_api import Scope as AnalyticsScope
from aegis.analytics_api import deliver as deliver_analysis
from aegis.analytics_api import router as analytics_router
from aegis.atomic_api import router as atomic_router
from aegis.catalog import store as catalog
from aegis.catalog.api import router as catalog_router
from aegis.cicd_api import router as cicd_router
from aegis.config import settings
from aegis.db import get_db
from aegis.domain.assistance import AssistanceUnavailable
from aegis.domain.recommendations import analyze_recommendations
from aegis.domain.validation import digest
from aegis.integrations import (
    elastic_config,
    investigation_assistance,
    sigma_conversion,
    sigma_mapping,
    sigma_readiness,
    sigma_validation,
)
from aegis.integrations.sigma_analysis import analyze as analyze_sigma
from aegis.integrations.sigma_index import IndexMismatch
from aegis.integrations.yaml_import import parse_sigma
from aegis.models import (
    LEGACY_WORKSPACE_ID,
    Asset,
    AttackTechnique,
    AuditEvent,
    Campaign,
    CampaignRun,
    CampaignTest,
    DetectionRule,
    Laboratory,
    LabVerification,
    LoginSession,
    RuleVersion,
    Schedule,
    ScheduleAuthorization,
    ScheduleOccurrence,
    TestDefinition,
    TestExecution,
    User,
    UserMfa,
)
from aegis.models import (
    now as models_now,
)
from aegis.operations import diagnostics
from aegis.report_downloads import pdf_download
from aegis.reporting import HTMLReportExporter, build_recommendation_report, build_report
from aegis.scheduled_report_api import router as scheduled_report_router
from aegis.security import (
    DUMMY_HASH,
    administrator,
    audit,
    create_session,
    current_user,
    hasher,
    rate_limit,
    redis_client,
    token_hash,
    verify_password,
)

router = APIRouter(prefix="/api/v1")
router.include_router(catalog_router)
router.include_router(atomic_router)
router.include_router(analytics_router)
router.include_router(scheduled_report_router)
router.include_router(cicd_router)
router.include_router(workspaces.router)
DB = Annotated[Session, Depends(get_db)]
Account = Annotated[User, Depends(current_user)]
InstallationAdmin = Annotated[User, Depends(administrator)]
Viewer = Annotated[User, Depends(workspaces.selected)]
Operator = Annotated[User, Depends(workspaces.operator)]
Admin = Annotated[User, Depends(workspaces.administrator)]
Offset = Annotated[int, Query(ge=0)]
Limit = Annotated[int, Query(ge=1, le=1000)]


@router.get("/health/live", tags=["Health"])
def live() -> dict:
    return {"status": "ok", "version": "0.2.0", "default_mode": "demo"}


@router.get("/health/ready", tags=["Health"])
def ready(db: DB, response: Response) -> dict:
    try:
        db.execute(text("SELECT 1"))
        redis_client().ping()
    except Exception:
        response.status_code = 503
        return {"status": "unavailable"}
    return {"status": "ready", "database": True, "redis": True}


def set_session_cookies(response: Response, token: str, csrf: str) -> None:
    options = {
        "secure": settings().secure_cookies,
        "samesite": "strict",
        "max_age": settings().session_hours * 3600,
        "path": "/",
    }
    response.set_cookie("aegis_session", token, httponly=True, **options)
    response.set_cookie("aegis_csrf", csrf, httponly=False, **options)


@router.post("/auth/login", tags=["Identity"])
def login(data: schemas.LoginAttempt, request: Request, response: Response, db: DB) -> dict:
    if request.headers.get("x-aegis-request") != "browser":
        raise HTTPException(403, "Cabeçalho de proteção do login ausente.")
    host = request.client.host if request.client else "unknown"
    rate_limit("login-ip:" + host, 40)
    rate_limit("login-account:" + data.username.lower(), 10)
    identities.lock(db)
    user = db.scalar(select(User).where(User.username == data.username.lower()))
    valid = verify_password(user.password_hash if user else DUMMY_HASH, data.password)
    if not user or not valid or not user.active:
        audit(db, None, "auth.failed", "login")
        db.commit()
        raise HTTPException(401, "Credenciais inválidas.")
    factor = db.get(UserMfa, user.id)
    recovered = False
    if factor is not None:
        mfa.require_origin(request)
        mfa.cipher()
        if data.factor is None:
            response.status_code = 202
            return {"mfa_required": True}
        recovered = mfa.consume_login_factor(factor, data.factor)
    old_token = request.cookies.get("aegis_session")
    if recovered:
        identities.revoke(db, user)
    elif old_token:
        previous = db.get(LoginSession, token_hash(old_token))
        if previous:
            db.delete(previous)
    token, csrf = create_session(db, user)
    if recovered and factor is not None:
        mfa.mark_recovery_session(factor, token)
        audit(db, user.id, "auth.mfa_recovery", user.id)
    if hasher.check_needs_rehash(user.password_hash):
        user.password_hash = hasher.hash(data.password)
    audit(db, user.id, "auth.login", user.id)
    db.commit()
    set_session_cookies(response, token, csrf)
    return {"user": schemas.UserRead.model_validate(user).model_dump(), "csrf_token": csrf}


@router.get("/auth/me", response_model=schemas.UserRead, tags=["Identity"])
def me(user: Account):
    return user


@router.get("/auth/mfa", tags=["Identity"])
def mfa_status(user: Account, request: Request, db: DB) -> dict:
    factor = db.get(UserMfa, user.id)
    return {
        "available": settings().mfa_encryption_key is not None,
        "enabled": factor is not None,
        "recovery_setup": factor is not None
        and mfa.allow_recovery_setup(factor, request.state.session.token_hash),
    }


@router.post("/auth/mfa/setup", tags=["Identity"])
def mfa_setup(data: schemas.MfaSetup, user: Account, request: Request, db: DB) -> dict:
    mfa.require_origin(request)
    user = identities.actor(db, request)
    mfa.limit_management(user.id)
    if not verify_password(user.password_hash, data.current_password):
        raise HTTPException(403, "Senha atual inválida.")
    factor = db.get(UserMfa, user.id)
    session_hash = request.state.session.token_hash
    if factor is not None and not mfa.allow_recovery_setup(factor, session_hash):
        mfa.consume_code(factor, data.code)
    result = mfa.start_setup(user.id, session_hash)
    db.commit()
    return result


@router.post("/auth/mfa/confirm", tags=["Identity"])
def mfa_confirm(
    data: schemas.MfaConfirm, user: Account, request: Request, response: Response, db: DB
) -> dict:
    mfa.require_origin(request)
    user = identities.actor(db, request)
    mfa.limit_management(user.id)
    factor = db.get(UserMfa, user.id)
    if factor is None:
        factor = UserMfa(user_id=user.id)
        db.add(factor)
    codes = mfa.confirm_setup(factor, request.state.session.token_hash, data.setup_token, data.code)
    count = identities.revoke(db, user)
    token, csrf = create_session(db, user)
    audit(db, user.id, "auth.mfa_configured", user.id, revoked_sessions=count)
    db.commit()
    set_session_cookies(response, token, csrf)
    return {"recovery_codes": codes}


@router.post("/auth/mfa/remove", status_code=204, tags=["Identity"])
def mfa_remove(
    data: schemas.MfaRemove, user: Account, request: Request, response: Response, db: DB
):
    mfa.require_origin(request)
    user = identities.actor(db, request)
    mfa.limit_management(user.id)
    factor = db.get(UserMfa, user.id)
    if factor is None:
        raise HTTPException(409, "A autenticação em duas etapas não está ativa.")
    if not verify_password(user.password_hash, data.current_password):
        raise HTTPException(403, "Senha atual inválida.")
    mfa.consume_code(factor, data.code)
    db.delete(factor)
    count = identities.revoke(db, user)
    audit(db, user.id, "auth.mfa_removed", user.id, revoked_sessions=count)
    db.commit()
    response.delete_cookie("aegis_session", path="/", secure=True, httponly=True, samesite="strict")
    response.delete_cookie("aegis_csrf", path="/", secure=True, samesite="strict")


@router.post("/auth/logout", status_code=204, tags=["Identity"])
def logout(user: Account, request: Request, response: Response, db: DB):
    db.delete(request.state.session)
    audit(db, user.id, "auth.logout", user.id)
    db.commit()
    response.delete_cookie("aegis_session", path="/")
    response.delete_cookie("aegis_csrf", path="/")


@router.get("/users", tags=["Identity"])
def users(user: InstallationAdmin, db: DB, offset: Offset = 0, limit: Limit = 50) -> dict:
    items = db.scalars(select(User).order_by(User.username).offset(offset).limit(limit)).all()
    return {
        "items": [schemas.UserRead.model_validate(u).model_dump() for u in items],
        "total": db.scalar(select(func.count()).select_from(User)),
    }


@router.post("/users", response_model=schemas.UserRead, status_code=201, tags=["Identity"])
def create_user(data: schemas.UserCreate, user: InstallationAdmin, request: Request, db: DB):
    user = identities.actor(db, request, admin=True)
    rate_limit("user-create:" + user.id, 30, 3600)
    if db.scalar(select(User).where(User.username == data.username.lower())):
        raise HTTPException(409, "Nome de usuário já cadastrado.")
    item = User(
        username=data.username.lower(), password_hash=hasher.hash(data.password), role=data.role
    )
    db.add(item)
    db.flush()
    audit(db, user.id, "user.create", item.id, role=item.role)
    db.commit()
    return item


@router.patch("/users/{user_id}", response_model=schemas.UserRead, tags=["Identity"])
def update_user(
    user_id: str, data: schemas.UserUpdate, user: InstallationAdmin, request: Request, db: DB
):
    user = identities.actor(db, request, admin=True)
    item = identities.target(db, user_id)
    identities.update(db, user, item, data.role, data.active)
    db.commit()
    return item


@router.post("/auth/password", status_code=204, tags=["Identity"])
def change_password(data: schemas.PasswordChange, user: Account, request: Request, db: DB):
    user = identities.actor(db, request)
    factor = db.get(UserMfa, user.id)
    if factor is not None:
        mfa.require_origin(request)
    identities.password(
        db, user, user, data.new_password, data.current_password, factor=factor, code=data.mfa_code
    )
    db.commit()


@router.post("/users/{user_id}/password", status_code=204, tags=["Identity"])
def reset_password(
    user_id: str, data: schemas.PasswordReset, user: InstallationAdmin, request: Request, db: DB
):
    user = identities.actor(db, request, admin=True)
    if user_id == user.id:
        raise HTTPException(409, "Use a troca própria de senha com a senha atual.")
    identities.password(db, user, identities.target(db, user_id), data.new_password)
    db.commit()


@router.get("/users/{user_id}/sessions", tags=["Identity"])
def user_sessions(user_id: str, user: Account, request: Request, db: DB) -> dict:
    if user.id != user_id and user.role != "administrator":
        raise HTTPException(403, "Seu papel não permite esta operação.")
    identities.target(db, user_id)
    sessions = db.scalars(
        select(LoginSession)
        .where(LoginSession.user_id == user_id, LoginSession.expires_at > models_now())
        .order_by(LoginSession.expires_at)
    ).all()
    return {
        "items": [
            {
                "expires_at": s.expires_at,
                "current": s.token_hash == request.state.session.token_hash,
            }
            for s in sessions
        ],
        "total": len(sessions),
    }


@router.post("/users/{user_id}/sessions/revoke", status_code=204, tags=["Identity"])
def revoke_sessions(user_id: str, data: schemas.Confirm, user: Account, request: Request, db: DB):
    user = identities.actor(db, request)
    if user.id != user_id and user.role != "administrator":
        raise HTTPException(403, "Seu papel não permite esta operação.")
    count = identities.revoke(db, identities.target(db, user_id))
    audit(db, user.id, "user.sessions_revoke", user_id, revoked_sessions=count)
    db.commit()


@router.get("/labs", tags=["Laboratories"])
def labs(user: Viewer, db: DB, offset: Offset = 0, limit: Limit = 1000) -> dict:
    result = queries.page(
        db, select(Laboratory).order_by(Laboratory.name, Laboratory.id), offset, limit
    )
    items = [db.get(Laboratory, item["id"]) for item in result["items"]]
    return {
        **result,
        "items": [
            {
                **queries.record(lab),
                "synthetic": lab.kind == "demo",
                "active_run_state": (
                    db.get(CampaignRun, lab.active_run_id).state
                    if lab.active_run_id and db.get(CampaignRun, lab.active_run_id)
                    else None
                ),
                "connection_status": "synthetic"
                if lab.kind == "demo"
                else (
                    "connected"
                    if services.real_labs(lab.kind).verified(db, lab)
                    else "disconnected"
                ),
                "execution_capability": "demo-only"
                if lab.kind == "demo"
                else (
                    "linux-marker-only"
                    if lab.kind == "linux" and linux_labs.binding_valid(db, lab)
                    else "windows-marker-only"
                    if lab.kind == "windows" and windows_labs.binding_valid(db, lab)
                    else "disabled"
                ),
                "telemetry_source": "aegis-demo" if lab.kind == "demo" else None,
                "trust": linux_labs.trust_status(db, lab),
            }
            for lab in items
        ],
    }


@router.patch("/labs/{lab_id}/authorization", tags=["Laboratories"])
def authorize_lab(lab_id: str, data: schemas.LabAuthorization, user: Admin, db: DB) -> dict:
    lab = db.scalar(select(Laboratory).where(Laboratory.id == lab_id).with_for_update())
    if not lab:
        raise HTTPException(404, "Laboratório não encontrado.")
    if lab.kind not in services.EXECUTION_KINDS:
        raise HTTPException(409, "Tipo de laboratório não suportado.")
    if lab.kind == "linux" and data.authorized and not linux_labs.verified(db, lab):
        raise HTTPException(
            409, "Autorização Linux exige binding revisado e preflight mTLS vigente."
        )
    if lab.kind == "windows" and data.authorized and not windows_labs.verified(db, lab):
        raise HTTPException(409, "Autorização Windows exige vínculo revisado e preflight vigente.")
    if lab.authorized != data.authorized:
        lab.authorized = data.authorized
        if lab.kind == "demo" or not data.authorized:
            lab.environment_version += 1
        audit(
            db,
            user.id,
            "lab.authorization",
            lab.id,
            authorized=lab.authorized,
            environment_version=lab.environment_version,
        )
    db.commit()
    return queries.record(lab)


@router.get("/labs/linux/connections", tags=["Laboratories"])
def linux_connections(user: Admin, db: DB, offset: Offset = 0, limit: Limit = 25) -> dict:
    workspaces.require_host_profile(db)
    if settings().linux_runner_registry is None:
        return {"mode": "legacy", "items": [], "total": 0, "offset": offset, "limit": limit}
    try:
        entries = lab_registry.load().entries
        return {
            "mode": "registry",
            "items": [lab_registry.public(e) for e in entries[offset : offset + limit]],
            "total": len(entries),
            "offset": offset,
            "limit": limit,
        }
    except (ValueError, OSError):
        raise HTTPException(409, "Registro host-only inválido ou indisponível.") from None


@router.post("/labs/linux/register", status_code=201, tags=["Laboratories"])
def register_linux(data: schemas.LinuxRegistration, user: Admin, db: DB) -> dict:
    workspaces.require_host_profile(db)
    rate_limit("linux-register:" + user.id, 10, 3600)
    try:
        return queries.record(linux_labs.register(db, data, user))
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Nome ou identidade já cadastrado; revise o registro.") from None


@router.post("/labs/{lab_id}/preflight", tags=["Laboratories"])
def preflight_linux(lab_id: str, data: schemas.Confirm, user: Admin, db: DB) -> dict:
    rate_limit("linux-preflight:" + user.id, 10, 60)
    lab = services.get_or_404(db, Laboratory, lab_id)
    return queries.record(services.real_labs(lab.kind).preflight(db, lab, user))


@router.get("/labs/windows/connection", tags=["Laboratories"])
def windows_connection(user: Admin, db: DB) -> dict:
    workspaces.require_host_profile(db)
    return windows_labs.preview(db)


@router.post("/labs/windows/register", status_code=201, tags=["Laboratories"])
def register_windows(data: schemas.WindowsRegistration, user: Admin, db: DB) -> dict:
    workspaces.require_host_profile(db)
    rate_limit("windows-register:" + user.id, 10, 3600)
    try:
        return queries.record(windows_labs.register(db, user, data.configuration_hash))
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Nome ou identidade Windows já cadastrado.") from None


@router.get(
    "/labs/{lab_id}/binding-review",
    response_model=schemas.BindingReviewRead,
    tags=["Laboratories"],
)
def review_linux_binding(lab_id: str, user: Admin, db: DB) -> dict:
    rate_limit("binding-review:" + user.id, 30, 60)
    with analytics.read_snapshot(db) as snapshot:
        lab = services.get_or_404(snapshot, Laboratory, lab_id)
        return binding_review.review(snapshot, lab)


@router.get("/labs/{lab_id}/verifications", tags=["Laboratories"])
def lab_verifications(
    lab_id: str, user: Viewer, db: DB, offset: Offset = 0, limit: Limit = 25
) -> dict:
    services.get_or_404(db, Laboratory, lab_id)
    return queries.page(
        db,
        select(LabVerification)
        .where(LabVerification.laboratory_id == lab_id)
        .order_by(LabVerification.created_at.desc()),
        offset,
        limit,
    )


@router.post("/labs/{lab_id}/recover", tags=["Laboratories"])
def recover_lab(lab_id: str, data: schemas.Confirm, user: Admin, db: DB) -> dict:
    # Lock in the same order as start/cancel: run first, then laboratory.
    observed_lab = services.get_or_404(db, Laboratory, lab_id)
    observed_run_id = observed_lab.active_run_id
    run = services.locked_run(db, observed_run_id) if observed_run_id else None
    lab = db.scalar(
        select(Laboratory)
        .where(Laboratory.id == lab_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if lab.active_run_id != observed_run_id:
        raise HTTPException(409, "Reserva do laboratório mudou durante a revisão.")
    if not run or run.state != "CLEANUP_FAILED" or lab.kind not in services.EXECUTION_KINDS:
        raise HTTPException(
            409, "Recuperação disponível apenas para laboratório reservado por CLEANUP_FAILED."
        )
    if lab.kind in ("linux", "windows"):
        services.real_labs(lab.kind).recover(db, run)
    lab.active_run_id = None
    audit(db, user.id, "lab.cleanup_reviewed", lab.id, run_id=run.id, synthetic=run.synthetic)
    db.commit()
    return queries.record(lab)


@router.get("/labs/{lab_id}/wazuh-binding", tags=["Integrations"])
def wazuh_binding(lab_id: str, user: Viewer, db: DB) -> dict:
    return telemetry.status(db, services.get_or_404(db, Laboratory, lab_id))


@router.put("/labs/{lab_id}/wazuh-binding", tags=["Integrations"])
def review_wazuh_binding(
    lab_id: str, data: schemas.WazuhBindingReview, user: Admin, db: DB
) -> dict:
    rate_limit("wazuh-binding:" + user.id, 10, 3600)
    lab = db.scalar(select(Laboratory).where(Laboratory.id == lab_id).with_for_update())
    if not lab:
        raise HTTPException(404, "Laboratório não encontrado.")
    try:
        telemetry.bind(db, lab, user, data.review, data.profile_id, data.confirm_configuration_hash)
        return telemetry.status(db, lab)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            409, "Agente/ativo já vinculado; remova o vínculo anterior após revisão."
        ) from None


@router.post("/labs/{lab_id}/wazuh-binding/test", tags=["Integrations"])
def diagnose_wazuh_binding(lab_id: str, data: schemas.WazuhDiagnostic, user: Admin, db: DB) -> dict:
    rate_limit("wazuh-test:" + user.id, 5, 60)
    lab = db.scalar(select(Laboratory).where(Laboratory.id == lab_id).with_for_update())
    if not lab:
        raise HTTPException(404, "Laboratório não encontrado.")
    return telemetry.diagnose(db, lab, user, data.confirm_configuration_hash)


@router.post("/labs/{lab_id}/wazuh-binding/remove", tags=["Integrations"])
def remove_wazuh_binding(lab_id: str, data: schemas.WazuhRemoval, user: Admin, db: DB) -> dict:
    rate_limit("wazuh-binding:" + user.id, 10, 3600)
    lab = db.scalar(select(Laboratory).where(Laboratory.id == lab_id).with_for_update())
    if not lab:
        raise HTTPException(404, "Laboratório não encontrado.")
    telemetry.unbind(db, lab, user, data.confirm_configuration_hash)
    return telemetry.status(db, lab)


@router.get("/assets", tags=["Laboratories"])
def assets(
    user: Viewer, db: DB, laboratory_id: str | None = None, offset: Offset = 0, limit: Limit = 1000
) -> dict:
    query = select(Asset).order_by(Asset.name, Asset.id)
    if laboratory_id:
        services.get_or_404(db, Laboratory, laboratory_id)
        query = query.where(Asset.laboratory_id == laboratory_id)
    result = queries.page(db, query, offset, limit)
    definitions = db.scalars(
        select(TestDefinition).where(TestDefinition.approved).order_by(TestDefinition.id)
    ).all()
    for item in result["items"]:
        lab = db.get(Laboratory, item["laboratory_id"])
        backend = services.real_labs(lab.kind)
        if lab.kind == "demo" and item["synthetic"]:
            allowed = [t.id for t in definitions if t.execution_kind == "demo"]
        elif (lab.kind, item["platform"]) in {
            ("linux", "Linux"),
            ("windows", "Windows"),
        } and not item["synthetic"]:
            try:
                identity = backend.deployment_descriptor(lab.id)
                if not backend.binding_valid(db, lab):
                    raise HTTPException(409, "Binding revisado indisponível.")
                allowed = [
                    t.id
                    for t in definitions
                    if identity["asset_id"] == item["id"] and backend.test_matches(t, identity)
                ]
            except HTTPException:
                allowed = []
        else:
            allowed = []
        item.update(
            authorized=lab.authorized,
            available_test_ids=allowed,
            connection_status="synthetic"
            if item["synthetic"] and lab.kind == "demo"
            else "connected"
            if allowed and backend.verified(db, lab)
            else "disconnected",
        )
    return result


@router.get("/assets/{asset_id}/history", tags=["Laboratories"])
def asset_history(
    asset_id: str, user: Viewer, db: DB, offset: Offset = 0, limit: Limit = 25
) -> dict:
    asset = services.get_or_404(db, Asset, asset_id)
    return queries.page(
        db,
        select(TestExecution)
        .join(CampaignRun, CampaignRun.id == TestExecution.run_id)
        .where(TestExecution.asset_id == asset.id, CampaignRun.laboratory_id == asset.laboratory_id)
        .order_by(TestExecution.created_at.desc(), TestExecution.id),
        offset,
        limit,
    )


@router.get("/techniques", tags=["ATT&CK"])
def techniques(
    user: Viewer,
    db: DB,
    q: str = Query("", max_length=100),
    tactic: str | None = None,
    platform: str | None = None,
    coverage: str | None = None,
    mode: Literal["demo", "linux"] = "demo",
    lifecycle: Literal["active", "revoked", "deprecated", "absent", "all"] = "active",
    catalog_release_id: str | None = Query(None, pattern=r"^[a-f0-9]{64}$"),
    offset: Offset = 0,
    limit: Limit = 50,
) -> dict:
    try:
        current = catalog.reference(db)
    except catalog.CatalogError as error:
        raise HTTPException(409, str(error)) from None
    if catalog_release_id is not None and catalog_release_id != current["release_id"]:
        raise HTTPException(409, "Catálogo mudou durante a consulta; atualize os resultados.")
    query = select(AttackTechnique).order_by(AttackTechnique.id)
    if lifecycle == "absent":
        query = query.where(~AttackTechnique.present_in_current)
    elif lifecycle != "all":
        query = query.where(AttackTechnique.present_in_current)
        if lifecycle == "active":
            query = query.where(~AttackTechnique.revoked, ~AttackTechnique.deprecated)
        elif lifecycle == "revoked":
            query = query.where(AttackTechnique.revoked)
        else:
            query = query.where(~AttackTechnique.revoked, AttackTechnique.deprecated)
    if q:
        query = query.where(
            AttackTechnique.name.ilike(f"%{q}%") | AttackTechnique.id.ilike(f"%{q}%")
        )
    if tactic:
        query = query.where(AttackTechnique.tactics.any(tactic))
    if platform:
        query = query.where(AttackTechnique.platforms.any(platform))
    outcomes = queries.technique_outcomes(db, mode)
    if coverage:
        query = query.where(
            AttackTechnique.present_in_current,
            ~AttackTechnique.revoked,
            ~AttackTechnique.deprecated,
        )
        ids = [key for key, value in outcomes.items() if value == coverage]
        query = query.where(
            AttackTechnique.id.not_in(outcomes)
            if coverage == "NOT_TESTED"
            else AttackTechnique.id.in_(ids)
        )
    result = queries.page(db, query, offset, limit)
    for item in result["items"]:
        item["coverage"] = outcomes.get(item["id"], "NOT_TESTED")
        item["catalog_status"] = (
            "absent"
            if not item["present_in_current"]
            else "revoked"
            if item["revoked"]
            else "deprecated"
            if item["deprecated"]
            else "active"
        )
        item["coverage_applicable"] = item["catalog_status"] == "active"
    result["catalog"] = current
    result["catalog_release_id"] = current["release_id"]
    return result


@router.get("/techniques/{technique_id}", tags=["ATT&CK"])
def technique_detail(
    technique_id: str,
    user: Viewer,
    db: DB,
    mode: Literal["demo", "linux"] = "demo",
    catalog_release_id: str | None = Query(None, pattern=r"^[a-f0-9]{64}$"),
) -> dict:
    current = catalog.reference(db)
    if catalog_release_id is not None and catalog_release_id != current["release_id"]:
        raise HTTPException(409, "Catálogo mudou; recarregue a consulta da técnica.")
    technique = services.get_or_404(db, AttackTechnique, technique_id)
    tests = db.scalars(
        select(TestDefinition).where(
            TestDefinition.technique_id == technique_id,
            TestDefinition.execution_kind == ("demo" if mode == "demo" else "linux_marker"),
        )
    ).all()
    history, observed = [], []
    for result, execution, run in queries.completed_results(db, mode):
        scoped = next(t for t in run.scope["test_definitions"] if t["id"] == execution.test_id)
        if scoped["technique_id"] == technique_id:
            observed.append((result, execution, run))
            history.append(
                {
                    "run_id": run.id,
                    "outcome": result.outcome,
                    "created_at": result.created_at,
                    "synthetic": run.synthetic,
                    "catalog_release_id": run.scope.get("attack_catalog", {}).get("release_id"),
                    "catalog_version": run.scope.get("attack_catalog", {}).get("version"),
                    "catalog_scope_recorded": "attack_catalog" in run.scope,
                    "technique_snapshot": next(
                        (
                            t
                            for t in run.scope.get("attack_techniques", [])
                            if t["id"] == technique_id
                        ),
                        None,
                    ),
                }
            )
    from aegis.catalog.context import detail as context_detail
    from aegis.models import AttackCatalogRelease

    document = catalog.checked(db.get(AttackCatalogRelease, current["release_id"]))
    context = context_detail(document, technique_id)
    context["catalog"] = current
    context["document_format"] = document.format
    observations = queries.observed_telemetry(db, observed[-30:])
    return {
        **queries.record(technique),
        "catalog_status": catalog.lifecycle(technique),
        "current_catalog": current,
        "coverage": queries.technique_outcomes(db, mode).get(technique_id, "NOT_TESTED"),
        "tests": [
            {
                **queries.record(t),
                "catalog_mapping_status": catalog.lifecycle(technique),
                "available_for_new_scope": t.approved
                and catalog.lifecycle(technique) == "active"
                and linux_labs.reviewed_profile_available(t),
            }
            for t in tests
        ],
        "coverage_history": history[-30:],
        "mode": mode,
        "catalog_context": context,
        "observed_telemetry": observations,
        "telemetry_sources": sorted(
            {source["source"] for row in observations for source in row["sources"]}
        ),
        "operational_rules": [],
        "planned_rule_links": rule_links.snapshot_links(db, [t.id for t in tests]),
        "limitation": "Regras Sigma cadastradas não são regras implantadas no SIEM.",
    }


@router.get("/tests", tags=["Tests"])
def tests(user: Viewer, db: DB) -> dict:
    catalog.shared(db)
    return {
        "items": [
            {
                **queries.record(t),
                "catalog_mapping_status": catalog.lifecycle(db.get(AttackTechnique, t.technique_id))
                if t.technique_id
                else "unmapped",
                "available_for_new_scope": t.approved
                and linux_labs.reviewed_profile_available(t)
                and (
                    not t.technique_id
                    or catalog.lifecycle(db.get(AttackTechnique, t.technique_id)) == "active"
                ),
            }
            for t in db.scalars(select(TestDefinition).order_by(TestDefinition.id))
        ]
    }


@router.get("/campaigns", tags=["Campaigns"])
def campaigns(user: Viewer, db: DB, offset: Offset = 0, limit: Limit = 50) -> dict:
    result = queries.page(db, select(Campaign).order_by(Campaign.created_at.desc()), offset, limit)
    for item in result["items"]:
        item["test_ids"] = list(
            db.scalars(select(CampaignTest.test_id).where(CampaignTest.campaign_id == item["id"]))
        )
    return result


@router.post("/campaigns", status_code=201, tags=["Campaigns"])
def create_campaign(data: schemas.CampaignCreate, user: Operator, db: DB) -> dict:
    if len(set(data.test_ids)) != len(data.test_ids):
        raise HTTPException(422, "Testes duplicados.")
    lab = services.get_or_404(db, Laboratory, data.laboratory_id)
    if not lab.authorized or lab.kind not in services.EXECUTION_KINDS:
        raise HTTPException(409, "Selecione laboratório autorizado.")
    for test_id in data.test_ids:
        test = services.get_or_404(db, TestDefinition, test_id)
        if not test.approved or test.execution_kind != services.EXECUTION_KINDS[lab.kind]:
            raise HTTPException(409, "Teste fora da allowlist ou incompatível com laboratório.")
    if data.asset_id:
        asset = services.get_or_404(db, Asset, data.asset_id)
        if asset.laboratory_id != lab.id or asset.synthetic != (lab.kind == "demo"):
            raise HTTPException(409, "Ativo não pertence ao laboratório/modo selecionado.")
    campaign = Campaign(
        name=data.name,
        objective=data.objective,
        laboratory_id=lab.id,
        created_by=user.id,
        asset_id=data.asset_id,
    )
    db.add(campaign)
    db.flush()
    for test_id in data.test_ids:
        db.add(CampaignTest(campaign_id=campaign.id, test_id=test_id))
    db.flush()
    services.snapshot_scope(db, campaign)
    audit(db, user.id, "campaign.create", campaign.id, test_ids=data.test_ids)
    db.commit()
    return queries.campaign_detail(db, campaign)


@router.post(
    "/campaigns/{campaign_id}/runs",
    response_model=schemas.RunRead,
    status_code=201,
    tags=["Executions"],
)
def request_run(campaign_id: str, data: schemas.RunRequest, user: Operator, db: DB):
    try:
        return services.request_run(db, campaign_id, user, data.idempotency_key)
    except IntegrityError:
        db.rollback()
        # A concurrent request may have committed the same unique key.
        return services.request_run(db, campaign_id, user, data.idempotency_key)


@router.get("/executions", tags=["Executions"])
def executions(
    user: Viewer,
    db: DB,
    state: str | None = None,
    campaign_id: str | None = None,
    mode: Literal["demo", "linux", "windows"] | None = None,
    offset: Offset = 0,
    limit: Limit = 50,
) -> dict:
    query = select(CampaignRun).order_by(CampaignRun.created_at.desc())
    if mode is not None:
        query = query.where(analytics.execution_mode(mode))
    if state:
        query = query.where(CampaignRun.state == state)
    if campaign_id:
        query = query.where(CampaignRun.campaign_id == campaign_id)
    return queries.page(db, query, offset, limit)


@router.get("/executions/{run_id}", tags=["Executions"])
def execution_detail(run_id: str, user: Viewer, db: DB) -> dict:
    with analytics.read_snapshot(db) as snapshot:
        detail = jsonable_encoder(queries.execution_detail(snapshot, run_id))
        return {
            **detail,
            "recommendation_analysis": analyze_recommendations(detail),
            "assistance_available": (
                settings().investigation_assistance_demo
                and detail["synthetic"]
                and detail["state"] == "COMPLETED"
            ),
        }


@router.post("/executions/{run_id}/assistance", tags=["Executions"])
def investigation_draft(run_id: str, user: Operator, db: DB, response: Response) -> dict:
    if not settings().investigation_assistance_demo:
        raise HTTPException(404, "Assistência desativada.")
    rate_limit("investigation-assistance:" + user.id, 10, 60)
    response.headers["Cache-Control"] = "no-store"
    try:
        with analytics.read_snapshot(db) as snapshot:
            return investigation_assistance.preview(
                snapshot, run_id, investigation_assistance.demo_provider
            )
    except AssistanceUnavailable as exc:
        raise HTTPException(422, str(exc)) from None


@router.get("/reports/{run_id}/recommendations", tags=["Reports"])
def recommendation_report(
    run_id: str,
    user: Viewer,
    db: DB,
    expected_analysis_sha256: Annotated[str, Query(pattern=r"^[a-f0-9]{64}$")],
    format: Literal["json", "html", "pdf"] = "json",
):
    rate_limit("analysis-report:" + user.id, 30, 60)
    with analytics.read_snapshot(db) as snapshot:
        data = build_recommendation_report(queries.execution_detail(snapshot, run_id))
        if data["analysis"]["integrity_sha256"] != expected_analysis_sha256:
            raise HTTPException(
                409, "Análise ou política mudou; recarregue a execução antes de exportar."
            )
    return deliver_analysis(db, user, data, format)


@router.post("/executions/{run_id}/approve", tags=["Executions"])
def approve(run_id: str, data: schemas.Approve, user: Admin, db: DB) -> dict:
    run = services.locked_run(db, run_id)
    if not secrets.compare_digest(run.scope_hash, data.confirm_scope_hash):
        raise HTTPException(409, "Hash revisado não corresponde ao escopo solicitado.")
    item = services.approve_run(
        db,
        run_id,
        user,
        data.validity_minutes,
        data.max_duration_seconds,
        confirm_real=data.confirm_real_execution,
    )
    return queries.record(item)


@router.post("/executions/{run_id}/start", response_model=schemas.RunRead, tags=["Executions"])
def start(run_id: str, data: schemas.Confirm, user: Operator, db: DB):
    return services.start_run(db, run_id, user)


@router.post("/executions/{run_id}/cancel", response_model=schemas.RunRead, tags=["Executions"])
def cancel(run_id: str, user: Operator, db: DB):
    return services.cancel_run(db, run_id, user)


@router.post("/executions/{run_id}/reject", response_model=schemas.RunRead, tags=["Executions"])
def reject(run_id: str, user: Admin, db: DB):
    return services.cancel_run(db, run_id, user, reject=True)


@router.get("/schedules", tags=["Scheduling"])
def schedules(user: Viewer, db: DB, offset: Offset = 0, limit: Limit = 50) -> dict:
    return queries.page(db, select(Schedule).order_by(Schedule.created_at.desc()), offset, limit)


@router.post("/schedules", status_code=201, tags=["Scheduling"])
def create_schedule(data: schemas.ScheduleCreate, user: Operator, db: DB) -> dict:
    rate_limit("schedule-create:" + user.id, 30, 3600)
    return queries.record(scheduling.create(db, data, user))


@router.get("/schedules/{schedule_id}", tags=["Scheduling"])
def schedule_detail(schedule_id: str, user: Viewer, db: DB) -> dict:
    item = services.get_or_404(db, Schedule, schedule_id)
    grants = db.scalars(
        select(ScheduleAuthorization)
        .where(ScheduleAuthorization.schedule_id == item.id)
        .order_by(ScheduleAuthorization.created_at.desc())
    ).all()
    return {
        **queries.record(item),
        "authorizations": [queries.record(g) for g in grants],
        "plan": scheduling.plan(item),
        "synthetic": item.scope["synthetic"],
    }


@router.get("/schedules/{schedule_id}/occurrences", tags=["Scheduling"])
def schedule_occurrences(
    schedule_id: str, user: Viewer, db: DB, offset: Offset = 0, limit: Limit = 50
) -> dict:
    services.get_or_404(db, Schedule, schedule_id)
    return queries.page(
        db,
        select(ScheduleOccurrence)
        .where(ScheduleOccurrence.schedule_id == schedule_id)
        .order_by(ScheduleOccurrence.scheduled_for.desc()),
        offset,
        limit,
    )


@router.post("/schedules/{schedule_id}/approve", tags=["Scheduling"])
def approve_schedule(schedule_id: str, data: schemas.ScheduleApprove, user: Admin, db: DB) -> dict:
    return queries.record(
        scheduling.approve(
            db, schedule_id, user, data.confirm_plan_hash, confirm_real=data.confirm_real_execution
        )
    )


@router.post("/schedules/{schedule_id}/pause", tags=["Scheduling"])
def pause_schedule(schedule_id: str, data: schemas.Confirm, user: Operator, db: DB) -> dict:
    return queries.record(scheduling.stop_schedule(db, schedule_id, user, revoke=False))


@router.post("/schedules/{schedule_id}/revoke", tags=["Scheduling"])
def revoke_schedule(schedule_id: str, data: schemas.Confirm, user: Admin, db: DB) -> dict:
    return queries.record(scheduling.stop_schedule(db, schedule_id, user, revoke=True))


@router.get("/rule-test-links", tags=["Sigma"])
def test_rule_links(
    user: Viewer,
    db: DB,
    rule_id: str | None = None,
    test_id: str | None = None,
    include_retired: bool = False,
    offset: Offset = 0,
    limit: Limit = 50,
) -> dict:
    return rule_links.list_links(
        db,
        rule_id=rule_id,
        test_id=test_id,
        include_retired=include_retired,
        offset=offset,
        limit=limit,
    )


@router.post("/rules/{rule_id}/test-links", status_code=201, tags=["Sigma"])
def review_test_rule(rule_id: str, data: schemas.RuleTestReview, user: Operator, db: DB) -> dict:
    return queries.record(rule_links.review(db, rule_id, data, user))


@router.delete("/rules/{rule_id}/test-links/{link_id}", tags=["Sigma"])
def retire_test_rule(rule_id: str, link_id: str, user: Operator, db: DB) -> dict:
    return queries.record(rule_links.retire(db, rule_id, link_id, user))


@router.get("/rules", tags=["Sigma"])
def rules(user: Viewer, db: DB, offset: Offset = 0, limit: Limit = 50) -> dict:
    result = queries.page(
        db, select(DetectionRule).order_by(DetectionRule.created_at.desc()), offset, limit
    )
    for item in result["items"]:
        item["status"] = "syntax_validated_not_deployed"
    return result


@router.get("/rules/{rule_id}/versions", tags=["Sigma"])
def rule_versions(rule_id: str, user: Viewer, db: DB) -> dict:
    services.get_or_404(db, DetectionRule, rule_id)
    return {
        "items": [
            queries.record(v)
            for v in db.scalars(
                select(RuleVersion)
                .where(RuleVersion.rule_id == rule_id)
                .order_by(RuleVersion.version.desc())
            )
        ]
    }


def checked_rule_version(db: Session, rule_id: str, version_id: str) -> RuleVersion:
    saved = services.get_or_404(db, RuleVersion, version_id)
    if saved.rule_id != rule_id:
        raise HTTPException(404, "Versão não encontrada nesta regra.")
    if digest(saved.content) != saved.sha256:
        raise HTTPException(409, "Integridade do conteúdo da versão não confere.")
    return saved


@router.get("/rules/{rule_id}/versions/{version_id}/analysis", tags=["Sigma"])
def rule_analysis(rule_id: str, version_id: str, user: Viewer, db: DB) -> dict:
    saved = checked_rule_version(db, rule_id, version_id)
    rate_limit("sigma-analysis:" + user.id, 60, 60)
    try:
        result = analyze_sigma(saved.content)
    except (SigmaError, yaml.YAMLError, ValueError, TypeError, RecursionError):
        raise HTTPException(
            422,
            "Conteúdo não analisável dentro dos limites estáticos; consulte o YAML e o guia Sigma.",
        ) from None
    return {
        "rule_id": rule_id,
        "rule_version_id": saved.id,
        "rule_version": saved.version,
        **result,
    }


@router.get("/sigma/conversion-profiles", tags=["Sigma"])
def conversion_profiles(user: Viewer) -> dict:
    rate_limit("sigma-profiles:" + user.id, 60, 60)
    try:
        return sigma_readiness.profiles()
    except sigma_readiness.BackendMetadataUnavailable:
        raise HTTPException(503, "Metadados revisados de conversão indisponíveis.") from None


@router.get("/rules/{rule_id}/versions/{version_id}/conversion-readiness", tags=["Sigma"])
def conversion_readiness(
    rule_id: str,
    version_id: str,
    user: Viewer,
    db: DB,
    profile_id: Annotated[str, Query(max_length=80)] = sigma_readiness.PROFILE_ID,
) -> dict:
    if profile_id != sigma_readiness.PROFILE_ID:
        raise HTTPException(404, "Perfil de conversão não encontrado.")
    saved = checked_rule_version(db, rule_id, version_id)
    rate_limit("sigma-readiness:" + user.id, 30, 60)
    try:
        result = sigma_readiness.assess(saved.content, profile_id)
    except sigma_readiness.BackendMetadataUnavailable:
        raise HTTPException(503, "Metadados revisados de conversão indisponíveis.") from None
    except (SigmaError, yaml.YAMLError, ValueError, TypeError, RecursionError):
        raise HTTPException(
            422, "Conteúdo não analisável dentro dos limites de preparação Sigma."
        ) from None
    return {
        "rule_id": rule_id,
        "rule_version_id": saved.id,
        "rule_version": saved.version,
        **result,
    }


@router.get("/rules/{rule_id}/versions/{version_id}/mapping-preview", tags=["Sigma"])
def rule_mapping_preview(
    rule_id: str,
    version_id: str,
    user: Viewer,
    db: DB,
    profile_id: Annotated[str, Query(max_length=80)] = sigma_readiness.PROFILE_ID,
) -> dict:
    if profile_id != sigma_readiness.PROFILE_ID:
        raise HTTPException(404, "Perfil de mapeamento não encontrado.")
    saved = checked_rule_version(db, rule_id, version_id)
    rate_limit("sigma-mapping:" + user.id, 30, 60)
    try:
        result = sigma_mapping.preview(saved.content, profile_id)
    except sigma_mapping.MappingUnavailable:
        raise HTTPException(503, "Pipeline de prévia indisponível para esta versão.") from None
    except (SigmaError, yaml.YAMLError, ValueError, TypeError, RecursionError):
        raise HTTPException(422, "Conteúdo fora dos limites da prévia Sigma.") from None
    result.pop("document_sha256")
    result.update(rule_id=rule_id, rule_version_id=saved.id, rule_version=saved.version)
    result["document_sha256"] = digest(result)
    return result


@router.get("/sigma/query-profiles", tags=["Sigma"])
def query_profiles(user: Viewer) -> dict:
    rate_limit("sigma-query-profiles:" + user.id, 60, 60)
    return sigma_conversion.profiles()


@router.get("/rules/{rule_id}/versions/{version_id}/query", tags=["Sigma"])
def rule_query(
    rule_id: str,
    version_id: str,
    user: Viewer,
    db: DB,
    profile_id: Annotated[str, Query(max_length=80)] = sigma_conversion.worker.PROFILE_ID,
) -> dict:
    if profile_id != sigma_conversion.worker.PROFILE_ID:
        raise HTTPException(404, "Perfil de consulta não encontrado.")
    saved = checked_rule_version(db, rule_id, version_id)
    rate_limit("sigma-query:" + user.id, 30, 60)
    try:
        result = sigma_conversion.convert(saved.content, profile_id)
    except sigma_conversion.ConversionUnavailable:
        raise HTTPException(503, "Conversor isolado indisponível ou fora da revisão.") from None
    except (SigmaError, yaml.YAMLError, ValueError, TypeError, RecursionError):
        raise HTTPException(422, "Conteúdo fora dos limites de conversão Sigma.") from None
    result.pop("document_sha256")
    result.update(rule_id=rule_id, rule_version_id=saved.id, rule_version=saved.version)
    result["document_sha256"] = digest(result)
    return result


@router.post("/rules/{rule_id}/versions/{version_id}/query-validation", tags=["Sigma"])
def validate_rule_query(
    rule_id: str,
    version_id: str,
    data: schemas.SigmaValidation,
    user: Admin,
    db: DB,
) -> dict:
    saved = checked_rule_version(db, rule_id, version_id)
    workspaces.require_host_profile(db)
    rate_limit("sigma-validation:" + user.id, 2, 60)
    try:
        return sigma_validation.validate_query(
            saved.content, rule_id, version_id, data.confirm_scope_sha256
        )
    except (sigma_validation.ValidationBlocked, IndexMismatch):
        raise HTTPException(
            409, "Consulta bloqueada: escopo/revisão/mapping ausente ou divergente."
        ) from None
    except sigma_conversion.ConversionUnavailable:
        raise HTTPException(503, "Conversor isolado indisponível ou fora da revisão.") from None
    except (SigmaError, yaml.YAMLError, ValueError, TypeError, KeyError, RecursionError):
        raise HTTPException(422, "Conteúdo/resposta fora do contrato de validação Sigma.") from None
    except (httpx.HTTPError, OSError, TimeoutError):
        raise HTTPException(503, "Transporte Indexer indisponível.") from None


@router.post("/rules", status_code=201, tags=["Sigma"])
def import_rule(data: schemas.SigmaImport, user: Operator, db: DB) -> dict:
    try:
        parsed = parse_sigma(data.content)
    except Exception:
        raise HTTPException(
            422,
            "Sigma inválido. Verifique UUID, logsource, detection, condition e limites YAML/modificadores; aliases são proibidos.",
        ) from None
    if any(not db.get(AttackTechnique, t) for t in parsed["techniques"]):
        raise HTTPException(422, "Técnica referenciada não existe no catálogo ativo.")
    rule = db.scalar(
        select(DetectionRule).where(DetectionRule.sigma_id == parsed["sigma_id"]).with_for_update()
    )
    content_hash = digest(data.content)
    if not rule:
        rule = DetectionRule(title=parsed["title"], sigma_id=parsed["sigma_id"], latest_version=1)
        db.add(rule)
        db.flush()
    else:
        latest = db.scalar(
            select(RuleVersion).where(
                RuleVersion.rule_id == rule.id, RuleVersion.version == rule.latest_version
            )
        )
        if latest and latest.sha256 == content_hash:
            return {**queries.record(rule), "unchanged": True}
        rule.latest_version += 1
        rule.title = parsed["title"]
    version = RuleVersion(
        rule_id=rule.id,
        version=rule.latest_version,
        content=data.content,
        sha256=content_hash,
        techniques=parsed["techniques"],
        created_by=user.id,
    )
    db.add(version)
    audit(db, user.id, "sigma.import", rule.id, version=version.version, sha256=content_hash)
    db.commit()
    return {**queries.record(rule), "status": "syntax_validated_not_deployed"}


@router.get("/reports", tags=["Reports"])
def reports(
    user: Viewer, db: DB, scope: AnalyticsScope, offset: Offset = 0, limit: Limit = 50
) -> dict:
    with analytics.read_snapshot(db) as snapshot:
        resolved, scope_hash, _, _ = analytics.resolve(snapshot, scope)
        query = analytics.run_query(resolved)
        analytics.run_count(snapshot, query)
        result = queries.page(
            snapshot, query.where(CampaignRun.state == "COMPLETED"), offset, limit
        )
        return {**result, "scope_sha256": scope_hash, "selection": resolved}


@router.get(
    "/reports/{run_id}", tags=["Reports"], responses={200: {"content": {"application/pdf": {}}}}
)
def report(run_id: str, user: Viewer, db: DB, format: Literal["json", "html", "pdf"] = "json"):
    with analytics.read_snapshot(db) as snapshot:
        detail = queries.execution_detail(snapshot, run_id)
        data = build_report(detail)
    pdf = pdf_download(data, f"aegis-{detail['id']}.pdf", user.id) if format == "pdf" else None
    audit(db, user.id, "report.export", run_id, format=format)
    db.commit()
    if pdf is not None:
        return pdf
    if format == "html":
        return HTMLResponse(
            HTMLReportExporter().export(data),
            headers={"Content-Disposition": f'attachment; filename="aegis-{detail["id"]}.html"'},
        )
    return data


@router.get("/connectors", tags=["Integrations"])
def connectors(user: Viewer, db: DB) -> dict:
    worker = worker_heartbeat.read()["status"] == "recent"
    host_profiles = workspace_db.current(db) == LEGACY_WORKSPACE_ID
    elastic = None
    if host_profiles:
        try:
            elastic = elastic_config.load_profile()
        except ValueError:
            pass
    if not host_profiles:
        configured = False
    elif settings().linux_runner_registry is not None:
        try:
            configured = bool(lab_registry.load().entries)
        except (ValueError, OSError):
            configured = False
    else:
        configured = bool(linux_labs.configured_hash())
    return {
        "items": [
            {
                "id": "demo",
                "name": "Adaptador demonstrativo",
                "status": "synthetic",
                "synthetic": True,
                "description": "Eventos gerados em memória e persistidos.",
            },
            {
                "id": "wazuh",
                "name": "Wazuh Indexer",
                "synthetic": False,
                "status": "configured_unverified"
                if host_profiles and settings().wazuh_url and settings().defensive_profiles is None
                else "disconnected",
                "description": "Somente leitura. Conexão externa ainda não validada.",
            },
            {
                "id": elastic_config.PROVIDER,
                "name": "Elastic Security",
                "synthetic": False,
                "status": "configured_unverified" if elastic else "disconnected",
                "description": "Consulta somente leitura de alertas e telemetria do laboratório configurado.",
            },
        ],
        "profiles_enabled": host_profiles and settings().defensive_profiles is not None,
        "worker_online": worker,
        "scheduling": "approved_demo_only",
        "lab_mode": "linux_opt_in" if configured else "not_configured",
    }


@router.get("/operations/diagnostics", tags=["Operations"])
def operational_diagnostics(request: Request, user: Operator, db: DB) -> dict:
    try:
        return {**diagnostics.read(db), "request_id": request.state.request_id}
    except SQLAlchemyError:
        raise HTTPException(503, "Diagnóstico operacional indisponível no PostgreSQL.") from None


@router.post("/connectors/wazuh/test", tags=["Integrations"])
def test_wazuh(user: Admin, db: DB) -> dict:
    workspaces.require_host_profile(db)
    from aegis.integrations.wazuh import configured_provider

    rate_limit("wazuh-test:" + user.id, 5, 60)
    if settings().defensive_profiles is not None:
        raise HTTPException(409, "Use o diagnóstico do binding revisado do laboratório.")
    try:
        provider = configured_provider()
        provider.test_connection()
    except ValueError:
        raise HTTPException(
            409, "Wazuh não configurado: exige HTTPS, IP fixado, credenciais e CA válida."
        ) from None
    except Exception:
        raise HTTPException(
            502, "Falha na conexão Wazuh. Verifique TLS, acesso e credenciais no ambiente."
        ) from None
    audit(db, user.id, "wazuh.connection_test", "wazuh", success=True)
    db.commit()
    return {
        "status": "connected",
        "scope": "indexer_read_only",
        "limitation": "Conectividade não comprova ingestão de telemetria nem detecção.",
    }


@router.get("/audit", tags=["Audit"])
def audit_events(
    user: Admin, account: Account, db: DB, offset: Offset = 0, limit: Limit = 50
) -> dict:
    query = select(AuditEvent).order_by(AuditEvent.created_at.desc())
    if account.role != "administrator":
        query = query.where(
            ~AuditEvent.action.startswith("auth."),
            ~AuditEvent.action.startswith("user."),
            ~AuditEvent.action.startswith("recovery."),
        )
    return queries.page(db, query, offset, limit)
