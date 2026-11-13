"""workspace notetaker name

Revision ID: 8d4e5f6a7b8c
Revises: 7c3a91d2e4b5
Create Date: 2026-11-12 18:00:00.000000
"""
from alembic import op
import sqlalchemy as sa


revision = '8d4e5f6a7b8c'
down_revision = '7c3a91d2e4b5'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('workspaces', sa.Column('bot_name', sa.String(length=60), nullable=True))


def downgrade() -> None:
    op.drop_column('workspaces', 'bot_name')
