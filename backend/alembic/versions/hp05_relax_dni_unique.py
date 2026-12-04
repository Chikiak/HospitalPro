"""Relajar unicidad de users.dni para permitir colisiones entre no validados

Revision ID: hp05_relax_dni_unique
Revises: h9i0j1k2l3m4
Create Date: 2026-12-04 00:00:00.000000

Desde HP-05 el DNI deja de ser globalmente único: las colisiones entre
usuarios NO validados (identity_verified=false) se permiten a propósito
(otro pudo haberse confundido al escribir). La unicidad se exige solo contra
usuarios VALIDADOS (identity_verified=true) en el endpoint de cambio de
identidad (PATCH /users/me).

Se sustituye el índice único ix_users_dni por uno no único.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = 'hp05_relax_dni_unique'
down_revision: Union[str, Sequence[str], None] = 'h9i0j1k2l3m4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Sustituir el índice único de dni por uno no único."""
    op.drop_index(op.f('ix_users_dni'), table_name='users')
    op.create_index(op.f('ix_users_dni'), 'users', ['dni'], unique=False)


def downgrade() -> None:
    """Restaurar el índice único de dni."""
    op.drop_index(op.f('ix_users_dni'), table_name='users')
    op.create_index(op.f('ix_users_dni'), 'users', ['dni'], unique=True)
