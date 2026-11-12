"""live segments on recordings

Revision ID: 7c3a91d2e4b5
Revises: 50d17e572d7a
Create Date: 2026-11-12 17:00:00.000000
"""
from alembic import op
import sqlalchemy as sa


revision = '7c3a91d2e4b5'
down_revision = '50d17e572d7a'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('recordings', sa.Column('live_segments', sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column('recordings', 'live_segments')
