"""Keep the legacy membership aligned when the installation role changes."""

from alembic import op

revision = "5505fbabf21c"
down_revision = "f5326407bf8a"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
        CREATE FUNCTION sync_legacy_account_role() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            UPDATE workspace_memberships SET role = NEW.role
            WHERE user_id = NEW.id
              AND workspace_id = '00000000-0000-0000-0000-000000000001';
            RETURN NEW;
        END;
        $$
    """)
    op.execute("""
        CREATE TRIGGER sync_legacy_account_role AFTER UPDATE OF role ON users
        FOR EACH ROW WHEN (OLD.role IS DISTINCT FROM NEW.role)
        EXECUTE FUNCTION sync_legacy_account_role()
    """)


def downgrade():
    op.execute("DROP TRIGGER sync_legacy_account_role ON users")
    op.execute("DROP FUNCTION sync_legacy_account_role()")
