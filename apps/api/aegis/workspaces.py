"""Workspace selection and member administration for authenticated accounts."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from aegis import identities, schemas, workspace_db
from aegis.db import get_db
from aegis.models import LEGACY_WORKSPACE_ID, User, Workspace, WorkspaceMembership
from aegis.security import audit, current_user

router = APIRouter(tags=["Workspaces"])
DB = Annotated[Session, Depends(get_db)]
Account = Annotated[User, Depends(current_user)]


def selected(request: Request, db: DB, account: Account) -> User:
    values = request.headers.getlist("x-aegis-workspace")
    workspace_id = values[0] if values else LEGACY_WORKSPACE_ID
    try:
        if len(values) > 1 or str(UUID(workspace_id)) != workspace_id:
            raise ValueError
    except ValueError:
        raise HTTPException(400, "Identificador de workspace inválido.") from None
    if not (role := workspace_db.role(db, account, workspace_id)):
        raise HTTPException(
            403,
            "Sua conta não tem acesso a este workspace.",
            headers={"X-AEGIS-Workspace-Access": "denied"},
        )
    if workspace_db.installed(db):
        try:
            workspace_db.assert_isolation(db)
        except workspace_db.IsolationUnavailable as error:
            raise HTTPException(503, str(error)) from None
        workspace_db.scope(db, workspace_id)
    # Detached principal: workspace role is never persisted to the account.
    return User(id=account.id, active=account.active, username=account.username, role=role)


def require_roles(*roles: str):
    def dependency(user: User = Depends(selected)) -> User:
        if user.role not in roles:
            raise HTTPException(403, "Seu papel no workspace não permite esta operação.")
        return user

    return dependency


operator = require_roles("administrator", "operator")
administrator = require_roles("administrator")
Admin = Annotated[User, Depends(administrator)]


def require_host_profile(db: Session) -> None:
    if workspace_db.current(db) != LEGACY_WORKSPACE_ID:
        raise HTTPException(404, "Integração de host indisponível neste workspace.")


@router.get("/workspaces")
def list_workspaces(account: Account, db: DB) -> dict:
    if not workspace_db.installed(db):
        return {
            "items": [{"id": LEGACY_WORKSPACE_ID, "name": "Workspace legado", "role": account.role}]
        }
    return {
        "items": [
            {"id": identifier, "name": name, "role": role}
            for identifier, name, role in db.execute(
                select(Workspace.id, Workspace.name, WorkspaceMembership.role)
                .join(WorkspaceMembership, WorkspaceMembership.workspace_id == Workspace.id)
                .where(WorkspaceMembership.user_id == account.id)
                .order_by(Workspace.name, Workspace.id)
            )
        ]
    }


def members_query(workspace_id: str):
    return (
        select(User.id, User.username, User.active, WorkspaceMembership.role)
        .join(WorkspaceMembership, WorkspaceMembership.user_id == User.id)
        .where(WorkspaceMembership.workspace_id == workspace_id)
    )


@router.get("/workspace/members")
def members(
    _: Admin, db: DB, offset: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=100)
) -> dict:
    if not workspace_db.installed(db):
        raise HTTPException(409, "Gestão de membros exige a migração de workspace.")
    rows = (
        db.execute(
            members_query(workspace_db.current(db))
            .order_by(User.username, User.id)
            .offset(offset)
            .limit(limit + 1)
        )
        .mappings()
        .all()
    )
    return {
        "items": [dict(row) for row in rows[:limit]],
        "offset": offset,
        "more": len(rows) > limit,
    }


def locked_manager(db: Session, request: Request) -> User:
    if not workspace_db.installed(db):
        raise HTTPException(409, "Gestão de membros exige a migração de workspace.")
    account = identities.actor(db, request)
    if workspace_db.role(db, account, workspace_db.current(db)) != "administrator":
        raise HTTPException(403, "Seu papel no workspace não permite esta operação.")
    return account


@router.post("/workspace/members", status_code=201)
def add_member(data: schemas.WorkspaceMemberAdd, request: Request, _: Admin, db: DB) -> dict:
    manager = locked_manager(db, request)
    workspace_id = workspace_db.current(db)
    target = db.scalar(select(User).where(User.username == data.username.lower(), User.active))
    if not target:
        raise HTTPException(404, "Conta ativa não encontrada.")
    if db.get(WorkspaceMembership, (workspace_id, target.id)):
        raise HTTPException(409, "A conta já pertence a este workspace.")
    db.add(WorkspaceMembership(workspace_id=workspace_id, user_id=target.id, role=data.role))
    audit(db, manager.id, "workspace.member.add", target.id, role=data.role)
    db.commit()
    return {
        "id": target.id,
        "username": target.username,
        "active": target.active,
        "role": data.role,
    }


def change_member(user_id: str, new_role: str | None, request: Request, db: Session) -> None:
    manager = locked_manager(db, request)
    workspace_id = workspace_db.current(db)
    membership = db.get(WorkspaceMembership, (workspace_id, user_id))
    if membership is None:
        raise HTTPException(404, "Membro não encontrado neste workspace.")
    previous = membership.role
    if new_role == previous:
        return
    if previous == "administrator":
        identities.preserve_workspace_admin(db, workspace_id, user_id)
    if new_role is None:
        db.delete(membership)
        audit(db, manager.id, "workspace.member.remove", user_id, previous_role=previous)
    else:
        membership.role = new_role
        audit(
            db, manager.id, "workspace.member.role", user_id, previous_role=previous, role=new_role
        )
    db.commit()


@router.patch("/workspace/members/{user_id}", status_code=204)
def update_member(
    user_id: str, data: schemas.WorkspaceMemberRole, request: Request, _: Admin, db: DB
):
    change_member(user_id, data.role, request, db)


@router.delete("/workspace/members/{user_id}", status_code=204)
def remove_member(user_id: str, data: schemas.Confirm, request: Request, _: Admin, db: DB):
    change_member(user_id, None, request, db)
