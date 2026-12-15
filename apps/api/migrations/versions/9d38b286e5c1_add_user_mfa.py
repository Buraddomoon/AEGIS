"""Add opt-in authentication factors without changing existing accounts."""

import sqlalchemy as sa
from alembic import op

revision = "9d38b286e5c1"
down_revision = "f81ed9436c20"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "user_mfa",
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("encrypted_secret", sa.Text(), nullable=False),
        sa.Column("last_timecode", sa.Integer(), nullable=False),
        sa.Column("recovery_hashes", sa.ARRAY(sa.String(64)), nullable=False),
        sa.Column("recovery_session_hash", sa.String(64)),
        sa.Column("recovery_expires_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint("last_timecode >= 0", name="last_timecode"),
        sa.CheckConstraint(
            "(recovery_session_hash IS NULL) = (recovery_expires_at IS NULL)",
            name="recovery_session",
        ),
    )


def downgrade():
    if op.get_bind().scalar(sa.text("SELECT 1 FROM user_mfa LIMIT 1")):
        raise RuntimeError("Downgrade recusado enquanto houver contas com MFA ativo.")
    op.drop_table("user_mfa")
