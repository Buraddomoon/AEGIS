"""Add the closed Windows marker definition without rewriting existing scopes."""

import sqlalchemy as sa
from alembic import op

revision = "f81ed9436c20"
down_revision = "5505fbabf21c"
branch_labels = None
depends_on = None

CONSTRAINT = "ck_test_definitions_test_execution_kind"


def upgrade():
    op.drop_constraint(CONSTRAINT, "test_definitions", type_="check")
    op.create_check_constraint(
        op.f(CONSTRAINT),
        "test_definitions",
        "execution_kind in ('demo','linux_marker','windows_marker')",
    )


def downgrade():
    if op.get_bind().scalar(sa.text("SELECT 1 FROM laboratories WHERE kind = 'windows' LIMIT 1")):
        raise RuntimeError("Downgrade recusado com laboratório Windows registrado.")
    op.execute("DELETE FROM test_definitions WHERE id = 'windows-file-marker-v1'")
    op.drop_constraint(op.f(CONSTRAINT), "test_definitions", type_="check")
    op.create_check_constraint(
        CONSTRAINT, "test_definitions", "execution_kind in ('demo','linux_marker')"
    )
