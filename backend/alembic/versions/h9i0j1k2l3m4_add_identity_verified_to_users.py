"""Add identity_verified to users

Revision ID: h9i0j1k2l3m4
Revises: g3h4i5j6k7l8
Create Date: 2026-12-03 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'h9i0j1k2l3m4'
down_revision: Union[str, Sequence[str], None] = 'g3h4i5j6k7l8'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Add identity_verified column to users (default False, NOT NULL).

    Existing users are migrated as NOT verified (identity_verified = false),
    which is the accepted operational cut-over.
    """
    op.add_column(
        'users',
        sa.Column(
            'identity_verified',
            sa.Boolean(),
            nullable=False,
            server_default='false',
        ),
    )


def downgrade() -> None:
    """Remove identity_verified column from users."""
    op.drop_column('users', 'identity_verified')
