"""calendar auto-join

Revision ID: 9e1f2a3b4c5d
Revises: 8d4e5f6a7b8c
Create Date: 2026-11-14 12:00:00.000000
"""
import sqlalchemy as sa

from alembic import op

revision = '9e1f2a3b4c5d'
down_revision = '8d4e5f6a7b8c'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('workspaces', sa.Column('calendar_auto_join', sa.Boolean(), nullable=False,
                                          server_default=sa.false()))
    op.add_column('meetings', sa.Column('calendar_event_key', sa.String(length=600), nullable=True))
    op.create_unique_constraint('uq_meetings_calendar_event_key', 'meetings', ['calendar_event_key'])
    op.add_column('users', sa.Column('calendar_workspace_id', sa.UUID(), nullable=True))
    op.create_foreign_key('fk_users_calendar_workspace_id', 'users', 'workspaces', ['calendar_workspace_id'],
                          ['id'], ondelete='SET NULL')


def downgrade() -> None:
    op.drop_constraint('fk_users_calendar_workspace_id', 'users', type_='foreignkey')
    op.drop_column('users', 'calendar_workspace_id')
    op.drop_constraint('uq_meetings_calendar_event_key', 'meetings', type_='unique')
    op.drop_column('meetings', 'calendar_event_key')
    op.drop_column('workspaces', 'calendar_auto_join')
