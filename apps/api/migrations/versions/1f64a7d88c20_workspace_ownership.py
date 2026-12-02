"""Backfill workspace ownership without rewriting historical payloads."""

import sqlalchemy as sa
from alembic import op

revision = "1f64a7d88c20"
down_revision = "f3b28c5d901a"
branch_labels = None
depends_on = None

LEGACY = "00000000-0000-0000-0000-000000000001"
# Frozen at this revision. Each entry lists the tenant-owned parents; the
# existing composite asset/lab and version/rule references also inherit
# ownership through their lab and rule respectively.
PARENTS = {
    "laboratories": {},
    "assets": {"laboratory_id": "laboratories"},
    "linux_lab_bindings": {"laboratory_id": "laboratories"},
    "lab_verifications": {"laboratory_id": "laboratories"},
    "campaigns": {"laboratory_id": "laboratories"},
    "campaign_tests": {"campaign_id": "campaigns"},
    "campaign_runs": {
        "campaign_id": "campaigns",
        "laboratory_id": "laboratories",
        "schedule_id": "schedules",
    },
    "approvals": {
        "run_id": "campaign_runs",
        "schedule_authorization_id": "schedule_authorizations",
    },
    "test_executions": {"asset_id": "assets", "run_id": "campaign_runs"},
    "runner_dispatches": {"execution_id": "test_executions"},
    "runner_receipts": {"execution_id": "test_executions"},
    "runner_cleanups": {"execution_id": "test_executions"},
    "execution_steps": {"execution_id": "test_executions", "run_id": "campaign_runs"},
    "telemetry_events": {"execution_id": "test_executions"},
    "validation_results": {"execution_id": "test_executions"},
    "detection_evidence": {"event_id": "telemetry_events", "result_id": "validation_results"},
    "detection_rules": {},
    "rule_versions": {"rule_id": "detection_rules"},
    "rule_test_links": {"rule_id": "detection_rules"},
    "audit_events": {},
    "schedules": {"campaign_id": "campaigns", "laboratory_id": "laboratories"},
    "schedule_authorizations": {"schedule_id": "schedules"},
    "schedule_occurrences": {
        "authorization_id": "schedule_authorizations",
        "run_id": "campaign_runs",
        "schedule_id": "schedules",
    },
    "scheduled_reports": {
        "authorization_id": "schedule_authorizations",
        "occurrence_id": "schedule_occurrences",
        "previous_run_id": "campaign_runs",
        "run_id": "campaign_runs",
        "schedule_id": "schedules",
    },
    "wazuh_bindings": {"asset_id": "assets", "laboratory_id": "laboratories"},
    "telemetry_collections": {"execution_id": "test_executions"},
    "atomic_documents": {},
    "atomic_entries": {"document_id": "atomic_documents"},
    "atomic_reviews": {"entry_id": "atomic_entries"},
}
TENANT_UNIQUES = {
    "laboratories": ("name",),
    "detection_rules": ("sigma_id",),
    "campaign_runs": ("requested_by", "idempotency_key"),
    "atomic_documents": ("source_commit", "technique_id"),
}


def target_tables():
    return sorted({target for parents in PARENTS.values() for target in parents.values()})


def upgrade():
    op.create_table(
        "workspaces",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("name", sa.String(120), nullable=False, unique=True),
    )
    op.execute(f"INSERT INTO workspaces VALUES ('{LEGACY}', CURRENT_TIMESTAMP, 'Workspace legado')")
    op.create_table(
        "workspace_memberships",
        sa.Column("workspace_id", sa.String(36), sa.ForeignKey("workspaces.id"), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("role", sa.String(20), nullable=False),
        sa.CheckConstraint("role in ('administrator','operator','viewer')", name="role"),
    )
    op.create_index("ix_workspace_memberships_user_id", "workspace_memberships", ["user_id"])
    op.execute(
        f"INSERT INTO workspace_memberships (workspace_id, user_id, role) "
        f"SELECT '{LEGACY}', id, role FROM users"
    )

    # Adding a constant default preserves every existing row and avoids firing
    # the history triggers on rule reviews, Atomic metadata and frozen reports.
    for table in PARENTS:
        op.add_column(
            table,
            sa.Column("workspace_id", sa.String(36), server_default=LEGACY, nullable=False),
        )
        op.create_foreign_key(
            f"fk_{table}_workspace_id_workspaces", table, "workspaces", ["workspace_id"], ["id"]
        )
        op.create_index(f"ix_{table}_workspace_id", table, ["workspace_id"])
    for table in target_tables():
        op.create_unique_constraint(f"uq_{table}_id_workspace", table, ["workspace_id", "id"])
    for table, columns in TENANT_UNIQUES.items():
        op.drop_constraint(f"uq_{table}_{columns[0]}", table, type_="unique")
        op.create_unique_constraint(f"uq_{table}_workspace_id", table, ["workspace_id", *columns])
    for table, parents in PARENTS.items():
        for column, parent in parents.items():
            op.create_foreign_key(
                f"fk_{table}_{column}_workspace",
                table,
                parent,
                ["workspace_id", column],
                ["workspace_id", "id"],
            )
    op.execute("""
        CREATE FUNCTION guard_workspace_ownership() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            RAISE EXCEPTION 'Workspace ownership is immutable' USING ERRCODE = '23514';
        END;
        $$
    """)
    for table in PARENTS:
        op.execute(f"""
            CREATE TRIGGER workspace_ownership_guard BEFORE UPDATE OF workspace_id ON {table}
            FOR EACH ROW WHEN (OLD.workspace_id IS DISTINCT FROM NEW.workspace_id)
            EXECUTE FUNCTION guard_workspace_ownership()
        """)


def downgrade():
    op.execute(f"""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM workspaces WHERE id <> '{LEGACY}') THEN
                RAISE EXCEPTION 'Additional workspaces exist; downgrade refused';
            END IF;
        END;
        $$
    """)
    for table, parents in PARENTS.items():
        op.execute(f"DROP TRIGGER workspace_ownership_guard ON {table}")
        for column in parents:
            op.drop_constraint(f"fk_{table}_{column}_workspace", table, type_="foreignkey")
    op.execute("DROP FUNCTION guard_workspace_ownership()")
    for table in target_tables():
        op.drop_constraint(f"uq_{table}_id_workspace", table, type_="unique")
    for table, columns in TENANT_UNIQUES.items():
        op.drop_constraint(f"uq_{table}_workspace_id", table, type_="unique")
        op.create_unique_constraint(f"uq_{table}_{columns[0]}", table, list(columns))
    for table in PARENTS:
        op.drop_column(table, "workspace_id")
    op.drop_table("workspace_memberships")
    op.drop_table("workspaces")
