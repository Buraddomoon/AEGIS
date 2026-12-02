import argparse
import getpass
import os
import re

from sqlalchemy import select, text

from aegis import identities, workspace_db
from aegis.config import require_normal_operation
from aegis.db import session_factory
from aegis.models import User, Workspace, WorkspaceMembership
from aegis.security import audit, hasher
from aegis.seed import create_demo_lab, seed


def main():
    require_normal_operation()
    parser = argparse.ArgumentParser(description="Administração local ÆGIS")
    parser.add_argument(
        "command", choices=["bootstrap", "seed", "grant-runtime", "workspace-create"]
    )
    parser.add_argument("--name")
    parser.add_argument("--administrator")
    args = parser.parse_args()
    if args.command == "workspace-create":
        name = (args.name or "").strip()
        if not 3 <= len(name) <= 120 or not args.administrator:
            parser.error("Informe --name (3–120 caracteres) e --administrator (conta existente).")
        with session_factory()() as db:
            print(create_workspace(db, name, args.administrator.strip().lower()))
        return
    if args.name or args.administrator:
        parser.error("--name e --administrator são opções de workspace-create.")
    if args.command == "grant-runtime":
        grant_runtime()
        return
    with session_factory()() as db:
        if args.command == "seed":
            print(seed(db))
            return
        username = input("Nome do administrador: ").strip().lower()
        if not re.fullmatch(r"[a-z0-9_.@-]{3,80}", username):
            parser.error("Nome inválido.")
        if db.scalar(select(User).where(User.username == username)):
            parser.error("Usuário já existe; nenhum dado alterado.")
        password = getpass.getpass("Senha (mínimo 12 caracteres): ")
        if (
            len(password) < 12
            or len(password) > 128
            or password != getpass.getpass("Repita a senha: ")
        ):
            parser.error("Senha inválida ou confirmação diferente.")
        user = User(username=username, password_hash=hasher.hash(password), role="administrator")
        db.add(user)
        db.flush()
        audit(db, user.id, "user.bootstrap", user.id)
        db.commit()
        print("Administrador criado. Senha não foi registrada em arquivos ou logs.")


def create_workspace(db, name: str, username: str) -> str:
    if not workspace_db.installed(db) or not db.scalar(
        text("SELECT relrowsecurity FROM pg_class WHERE oid='campaign_runs'::regclass")
    ):
        raise SystemExit(
            "Aplique explicitamente a migração de isolamento antes de criar um workspace."
        )
    identities.lock(db)
    db.execute(text("SELECT pg_advisory_xact_lock(16490873)"))
    actor = db.scalar(select(User).where(User.username == username, User.active))
    if not actor:
        raise SystemExit("Conta ativa não encontrada.")
    if db.scalar(select(Workspace.id).where(Workspace.name == name)):
        raise SystemExit("Nome de workspace já utilizado.")
    workspace = Workspace(name=name)
    db.add(workspace)
    db.flush()
    workspace_db.scope(db, workspace.id)
    db.add(WorkspaceMembership(workspace_id=workspace.id, user_id=actor.id, role="administrator"))
    create_demo_lab(db, workspace.id)
    audit(db, None, "workspace.create", workspace.id, administrator_id=actor.id, synthetic=True)
    db.commit()
    return workspace.id


def grant_runtime():
    """Deployment-only grants; runtime containers never receive owner credentials."""
    require_normal_operation()
    from psycopg import sql

    from aegis.db import engine

    password = os.environ.get("APP_DB_PASSWORD", "")
    if len(password) < 24:
        raise SystemExit(
            "APP_DB_PASSWORD deve ser um segredo aleatório de pelo menos 24 caracteres."
        )
    with engine().raw_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1 FROM pg_roles WHERE rolname = 'aegis_app'")
            exists = cursor.fetchone()
            verb = "ALTER" if exists else "CREATE"
            cursor.execute(
                sql.SQL(
                    verb
                    + " ROLE aegis_app WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD {}"
                ).format(sql.Literal(password))
            )
            from aegis.operations.runtime_grants import RUNTIME_PERMISSIONS

            for statement in RUNTIME_PERMISSIONS:
                cursor.execute(statement)
        connection.commit()
    print(
        "Papel runtime configurado sem privilégios administrativos; evidências e auditoria append-only."
    )


if __name__ == "__main__":
    main()
