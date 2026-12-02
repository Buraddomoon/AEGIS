"""Enforce transaction-local workspace scope for normal runtime connections."""

import sqlalchemy as sa
from alembic import op

revision = "f5326407bf8a"
down_revision = "1f64a7d88c20"
branch_labels = None
depends_on = None

LEGACY = "00000000-0000-0000-0000-000000000001"
SETTING = "NULLIF(current_setting('aegis.workspace_id', true), '')"
WORKSPACE = f"COALESCE({SETTING}, '{LEGACY}')"
TABLES = (
    "laboratories",
    "assets",
    "linux_lab_bindings",
    "lab_verifications",
    "campaigns",
    "campaign_tests",
    "campaign_runs",
    "approvals",
    "test_executions",
    "runner_dispatches",
    "runner_receipts",
    "runner_cleanups",
    "execution_steps",
    "telemetry_events",
    "validation_results",
    "detection_evidence",
    "detection_rules",
    "rule_versions",
    "rule_test_links",
    "audit_events",
    "schedules",
    "schedule_authorizations",
    "schedule_occurrences",
    "scheduled_reports",
    "wazuh_bindings",
    "telemetry_collections",
    "atomic_documents",
    "atomic_entries",
    "atomic_reviews",
)


def upgrade():
    for table in TABLES:
        op.alter_column(table, "workspace_id", server_default=sa.text(WORKSPACE))
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(f"""
            CREATE POLICY workspace_boundary ON {table}
            USING (workspace_id = {WORKSPACE} OR {SETTING} = '*')
            WITH CHECK (workspace_id = {WORKSPACE})
        """)
    # Preserve the one-workspace bootstrap contract for existing scripts.
    # When a second workspace exists, each new membership is explicit.
    op.execute(f"""
        CREATE FUNCTION enroll_single_workspace_user() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            IF NOT EXISTS (SELECT 1 FROM workspaces WHERE id <> '{LEGACY}') THEN
                INSERT INTO workspace_memberships (workspace_id, user_id, role)
                VALUES ('{LEGACY}', NEW.id, NEW.role);
            END IF;
            RETURN NEW;
        END;
        $$
    """)
    op.execute("""
        CREATE TRIGGER enroll_single_workspace_user AFTER INSERT ON users
        FOR EACH ROW EXECUTE FUNCTION enroll_single_workspace_user()
    """)


def downgrade():
    op.execute(f"""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM workspaces WHERE id <> '{LEGACY}') OR EXISTS (
                SELECT 1 FROM users u LEFT JOIN workspace_memberships m
                    ON m.user_id = u.id AND m.workspace_id = '{LEGACY}'
                WHERE m.role IS DISTINCT FROM u.role
            ) THEN
                RAISE EXCEPTION 'Workspace authorizations would change; downgrade refused';
            END IF;
        END;
        $$
    """)
    op.execute("DROP TRIGGER enroll_single_workspace_user ON users")
    op.execute("DROP FUNCTION enroll_single_workspace_user()")
    for table in TABLES:
        op.execute(f"DROP POLICY workspace_boundary ON {table}")
        op.execute(f"ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY")
        op.alter_column(table, "workspace_id", server_default=LEGACY)
