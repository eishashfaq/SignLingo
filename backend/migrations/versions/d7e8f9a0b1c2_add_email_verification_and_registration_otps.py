"""add email verification and registration otps

Revision ID: d7e8f9a0b1c2
Revises: c4f2b8d19e3a
Create Date: 2026-12-09 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = "d7e8f9a0b1c2"
down_revision: Union[str, Sequence[str], None] = "c4f2b8d19e3a"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Add email verification fields and registration OTP challenges.

    Existing users are backfilled as verified so they can continue logging in.
    New registrations default to unverified at the application level.
    """

    op.add_column(
        "users",
        sa.Column(
            "email_verified",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )
    op.add_column(
        "users",
        sa.Column(
            "email_verified_at",
            sa.DateTime(timezone=True),
            nullable=True,
        ),
    )

    # Preserve existing users: mark all currently existing accounts as verified.
    op.execute(
        sa.text(
            """
            UPDATE users
            SET email_verified = true,
                email_verified_at = COALESCE(email_verified_at, created_at, now())
            WHERE email_verified = false
            """
        )
    )

    op.create_table(
        "registration_email_otps",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("code_hash", sa.String(length=64), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "last_sent_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column("consumed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "failed_attempts",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name="fk_registration_email_otps_user_id_users",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_registration_email_otps"),
    )
    op.create_index(
        "ix_registration_email_otps_user_created_at",
        "registration_email_otps",
        ["user_id", "created_at"],
        unique=False,
    )
    op.create_index(
        "ix_registration_email_otps_user_expires_at",
        "registration_email_otps",
        ["user_id", "expires_at"],
        unique=False,
    )


def downgrade() -> None:
    """Remove registration OTP storage and email verification fields."""

    op.drop_index(
        "ix_registration_email_otps_user_expires_at",
        table_name="registration_email_otps",
    )
    op.drop_index(
        "ix_registration_email_otps_user_created_at",
        table_name="registration_email_otps",
    )
    op.drop_table("registration_email_otps")
    op.drop_column("users", "email_verified_at")
    op.drop_column("users", "email_verified")