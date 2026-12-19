"""PostgreSQL baseline for an empty AskBase database."""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'pg_0001'
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('organizations',
    sa.Column('id', sa.Text(), nullable=False),
    sa.Column('name', sa.Text(), nullable=False),
    sa.Column('last_version_number', sa.Integer(), server_default='0', nullable=False),
    sa.Column('created_at', sa.Text(), nullable=False),
    sa.Column('updated_at', sa.Text(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_table('users',
    sa.Column('id', sa.Text(), nullable=False),
    sa.Column('email', sa.Text(), nullable=False),
    sa.Column('name', sa.Text(), nullable=False),
    sa.Column('password_hash', sa.Text(), nullable=False),
    sa.Column('created_at', sa.Text(), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('email')
    )
    op.create_table('api_keys',
    sa.Column('id', sa.Text(), nullable=False),
    sa.Column('name', sa.Text(), nullable=False),
    sa.Column('prefix', sa.Text(), nullable=False),
    sa.Column('digest', sa.Text(), nullable=False),
    sa.Column('created_at', sa.Text(), nullable=False),
    sa.Column('org_id', sa.Text(), nullable=False),
    sa.ForeignKeyConstraint(['org_id'], ['organizations.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('digest')
    )
    op.create_index(op.f('ix_api_keys_org_id'), 'api_keys', ['org_id'], unique=False)
    op.create_table('assistants',
    sa.Column('org_id', sa.Text(), nullable=False),
    sa.Column('instructions', sa.Text(), nullable=False),
    sa.Column('chat_model', sa.Text(), nullable=True),
    sa.Column('top_k', sa.Integer(), nullable=False),
    sa.Column('published', sa.Boolean(), nullable=False),
    sa.Column('show_sources', sa.Boolean(), nullable=False),
    sa.Column('allowed_origins', sa.JSON(), nullable=False),
    sa.Column('history_retention_days', sa.Integer(), nullable=False),
    sa.Column('updated_at', sa.Text(), nullable=False),
    sa.CheckConstraint('history_retention_days >= 1 AND history_retention_days <= 3650'),
    sa.CheckConstraint('top_k >= 1 AND top_k <= 20'),
    sa.ForeignKeyConstraint(['org_id'], ['organizations.id'], ),
    sa.PrimaryKeyConstraint('org_id')
    )
    op.create_table('auth_sessions',
    sa.Column('digest', sa.Text(), nullable=False),
    sa.Column('user_id', sa.Text(), nullable=False),
    sa.Column('created_at', sa.Text(), nullable=False),
    sa.Column('expires_at', sa.Text(), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ),
    sa.PrimaryKeyConstraint('digest')
    )
    op.create_index(op.f('ix_auth_sessions_user_id'), 'auth_sessions', ['user_id'], unique=False)
    op.create_table('chat_sessions',
    sa.Column('id', sa.Text(), nullable=False),
    sa.Column('title', sa.Text(), nullable=False),
    sa.Column('created_at', sa.Text(), nullable=False),
    sa.Column('updated_at', sa.Text(), nullable=False),
    sa.Column('org_id', sa.Text(), nullable=False),
    sa.ForeignKeyConstraint(['org_id'], ['organizations.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_chat_sessions_org_id'), 'chat_sessions', ['org_id'], unique=False)
    op.create_table('documents',
    sa.Column('id', sa.Text(), nullable=False),
    sa.Column('filename', sa.Text(), nullable=False),
    sa.Column('content_hash', sa.Text(), nullable=False),
    sa.Column('storage_path', sa.Text(), nullable=False),
    sa.Column('size_bytes', sa.Integer(), nullable=False),
    sa.Column('status', sa.Text(), server_default=sa.text("'pending'"), nullable=False),
    sa.Column('chunk_count', sa.Integer(), server_default=sa.text('0'), nullable=False),
    sa.Column('last_error', sa.Text(), nullable=True),
    sa.Column('created_at', sa.Text(), nullable=False),
    sa.Column('updated_at', sa.Text(), nullable=False),
    sa.Column('org_id', sa.Text(), nullable=False),
    sa.CheckConstraint("status IN ('pending', 'processing', 'ready', 'failed')"),
    sa.CheckConstraint('chunk_count >= 0'),
    sa.CheckConstraint('size_bytes >= 0'),
    sa.ForeignKeyConstraint(['org_id'], ['organizations.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('org_id', 'filename', 'content_hash')
    )
    op.create_index(op.f('ix_documents_org_id'), 'documents', ['org_id'], unique=False)
    op.create_table('evaluation_datasets',
    sa.Column('id', sa.Text(), nullable=False),
    sa.Column('document_id', sa.Text(), nullable=False),
    sa.Column('name', sa.Text(), nullable=False),
    sa.Column('revision', sa.Integer(), nullable=False),
    sa.Column('status', sa.Text(), nullable=False),
    sa.Column('source', sa.JSON(), nullable=False),
    sa.Column('config', sa.JSON(), nullable=False),
    sa.Column('created_at', sa.Text(), nullable=False),
    sa.Column('org_id', sa.Text(), nullable=False),
    sa.ForeignKeyConstraint(['org_id'], ['organizations.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_evaluation_datasets_document_id'), 'evaluation_datasets', ['document_id'], unique=False)
    op.create_index(op.f('ix_evaluation_datasets_org_id'), 'evaluation_datasets', ['org_id'], unique=False)
    op.create_table('evaluation_jobs',
    sa.Column('id', sa.Text(), nullable=False),
    sa.Column('kind', sa.Text(), nullable=False),
    sa.Column('target_id', sa.Text(), nullable=False),
    sa.Column('status', sa.Text(), nullable=False),
    sa.Column('completed', sa.Integer(), nullable=False),
    sa.Column('total', sa.Integer(), nullable=False),
    sa.Column('attempts', sa.Integer(), nullable=False),
    sa.Column('error', sa.Text(), nullable=True),
    sa.Column('created_at', sa.Text(), nullable=False),
    sa.Column('finished_at', sa.Text(), nullable=True),
    sa.Column('org_id', sa.Text(), nullable=False),
    sa.ForeignKeyConstraint(['org_id'], ['organizations.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_evaluation_jobs_org_id'), 'evaluation_jobs', ['org_id'], unique=False)
    op.create_index(op.f('ix_evaluation_jobs_status'), 'evaluation_jobs', ['status'], unique=False)
    op.create_table('evaluation_settings',
    sa.Column('org_id', sa.Text(), nullable=False),
    sa.Column('values', sa.JSON(), nullable=False),
    sa.ForeignKeyConstraint(['org_id'], ['organizations.id'], ),
    sa.PrimaryKeyConstraint('org_id')
    )
    op.create_table('ingestion_jobs',
    sa.Column('id', sa.Text(), nullable=False),
    sa.Column('kind', sa.Text(), nullable=False),
    sa.Column('target_id', sa.Text(), nullable=False),
    sa.Column('title', sa.Text(), nullable=False),
    sa.Column('status', sa.Text(), nullable=False),
    sa.Column('stage', sa.Text(), nullable=True),
    sa.Column('completed', sa.Integer(), nullable=False),
    sa.Column('total', sa.Integer(), nullable=False),
    sa.Column('attempts', sa.Integer(), nullable=False),
    sa.Column('error', sa.Text(), nullable=True),
    sa.Column('created_at', sa.Text(), nullable=False),
    sa.Column('finished_at', sa.Text(), nullable=True),
    sa.Column('details', sa.JSON(none_as_null=True), nullable=True),
    sa.Column('org_id', sa.Text(), nullable=False),
    sa.CheckConstraint("kind IN ('ingest_file', 'ingest_website', 'discover_website', 'reindex_draft')", name='ck_ingestion_jobs_kind'),
    sa.CheckConstraint("status IN ('queued', 'running', 'completed', 'failed')", name='ck_ingestion_jobs_status'),
    sa.ForeignKeyConstraint(['org_id'], ['organizations.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_ingestion_jobs_org_id'), 'ingestion_jobs', ['org_id'], unique=False)
    op.create_index('ix_ingestion_jobs_status', 'ingestion_jobs', ['status'], unique=False)
    op.create_index('uq_active_ingestion_job', 'ingestion_jobs', ['org_id', 'kind', 'target_id'], unique=True, postgresql_where=sa.text("status IN ('queued', 'running')"))
    op.create_table('memberships',
    sa.Column('org_id', sa.Text(), nullable=False),
    sa.Column('user_id', sa.Text(), nullable=False),
    sa.Column('role', sa.Text(), nullable=False),
    sa.Column('is_founder', sa.Boolean(), nullable=False),
    sa.Column('created_at', sa.Text(), nullable=False),
    sa.CheckConstraint("role IN ('owner', 'admin', 'member')"),
    sa.ForeignKeyConstraint(['org_id'], ['organizations.id'], ),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ),
    sa.PrimaryKeyConstraint('org_id', 'user_id')
    )
    op.create_index(op.f('ix_memberships_user_id'), 'memberships', ['user_id'], unique=False)
    op.create_table('organization_settings',
    sa.Column('org_id', sa.Text(), nullable=False),
    sa.Column('provider', sa.Text(), nullable=False),
    sa.Column('chat_model', sa.Text(), nullable=True),
    sa.Column('embedding_model', sa.Text(), nullable=False),
    sa.Column('chunk_size', sa.Integer(), nullable=False),
    sa.Column('chunk_overlap', sa.Integer(), nullable=False),
    sa.Column('updated_at', sa.Text(), nullable=False),
    sa.CheckConstraint('chunk_overlap >= 0 AND chunk_overlap < chunk_size'),
    sa.CheckConstraint('chunk_size >= 200 AND chunk_size <= 8000'),
    sa.ForeignKeyConstraint(['org_id'], ['organizations.id'], ),
    sa.PrimaryKeyConstraint('org_id')
    )
    op.create_table('provider_credentials',
    sa.Column('org_id', sa.Text(), nullable=False),
    sa.Column('provider', sa.Text(), nullable=False),
    sa.Column('encrypted_key', sa.Text(), nullable=False),
    sa.CheckConstraint("provider IN ('openrouter', 'openai')"),
    sa.ForeignKeyConstraint(['org_id'], ['organizations.id'], ),
    sa.PrimaryKeyConstraint('org_id', 'provider')
    )
    op.create_table('versions',
    sa.Column('id', sa.Text(), nullable=False),
    sa.Column('name', sa.Text(), nullable=False),
    sa.Column('note', sa.Text(), nullable=True),
    sa.Column('number', sa.Integer(), nullable=False),
    sa.Column('snapshot', sa.Integer(), nullable=False),
    sa.Column('settings', sa.JSON(), nullable=False),
    sa.Column('tools', sa.JSON(), nullable=False),
    sa.Column('point_count', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.Text(), nullable=False),
    sa.Column('org_id', sa.Text(), nullable=False),
    sa.ForeignKeyConstraint(['org_id'], ['organizations.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('org_id', 'name', name='uq_versions_org_name'),
    sa.UniqueConstraint('org_id', 'number', name='uq_versions_org_number')
    )
    op.create_index(op.f('ix_versions_org_id'), 'versions', ['org_id'], unique=False)
    op.create_table('sign_in_events',
    sa.Column('id', sa.Text(), nullable=False),
    sa.Column('user_id', sa.Text(), nullable=True),
    sa.Column('email', sa.Text(), nullable=False),
    sa.Column('success', sa.Boolean(), nullable=False),
    sa.Column('outcome', sa.Text(), nullable=False),
    sa.Column('address', sa.Text(), nullable=False),
    sa.Column('created_at', sa.Text(), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index('ix_sign_in_events_user_created', 'sign_in_events', ['user_id', 'created_at'], unique=False)
    op.create_table('tool_connections',
    sa.Column('org_id', sa.Text(), nullable=False),
    sa.Column('provider', sa.Text(), nullable=False),
    sa.Column('preferences', sa.JSON(), server_default='{}', nullable=False),
    sa.Column('encrypted_key', sa.Text(), nullable=False),
    sa.Column('origins', sa.Text(), nullable=False),
    sa.Column('restrict_websites', sa.Boolean(), server_default=sa.text('false'), nullable=False),
    sa.Column('tested_at', sa.Text(), nullable=True),
    sa.Column('verified', sa.Boolean(), nullable=False),
    sa.ForeignKeyConstraint(['org_id'], ['organizations.id'], ),
    sa.PrimaryKeyConstraint('org_id', 'provider')
    )
    op.create_table('tool_settings',
    sa.Column('org_id', sa.Text(), nullable=False),
    sa.Column('workspace_activity', sa.Boolean(), nullable=False),
    sa.Column('visitor_activity', sa.Boolean(), nullable=False),
    sa.Column('scraper', sa.Text(), nullable=True),
    sa.Column('search_web', sa.Text(), nullable=True),
    sa.Column('search_news', sa.Text(), nullable=True),
    sa.Column('map_site', sa.Text(), nullable=True),
    sa.Column('crawl_site', sa.Text(), nullable=True),
    sa.Column('research_web', sa.Text(), nullable=True),
    sa.Column('web_call_limit', sa.Integer(), server_default='3', nullable=False),
    sa.ForeignKeyConstraint(['org_id'], ['organizations.id'], ),
    sa.PrimaryKeyConstraint('org_id')
    )
    op.create_table('website_sources',
    sa.Column('id', sa.Text(), nullable=False),
    sa.Column('url', sa.Text(), nullable=False),
    sa.Column('extractor', sa.Text(), nullable=True),
    sa.Column('mode', sa.Text(), nullable=False),
    sa.Column('page_limit', sa.Integer(), nullable=False),
    sa.Column('status', sa.Text(), nullable=False),
    sa.Column('truncated', sa.Boolean(), nullable=False),
    sa.Column('error', sa.Text(), nullable=True),
    sa.Column('created_at', sa.Text(), nullable=False),
    sa.Column('org_id', sa.Text(), nullable=False),
    sa.ForeignKeyConstraint(['org_id'], ['organizations.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_website_sources_org_id'), 'website_sources', ['org_id'], unique=False)
    op.create_table('evaluation_cases',
    sa.Column('id', sa.Text(), nullable=False),
    sa.Column('dataset_id', sa.Text(), nullable=False),
    sa.Column('question', sa.Text(), nullable=False),
    sa.Column('reference_answer', sa.Text(), nullable=False),
    sa.Column('evidence', sa.JSON(), nullable=False),
    sa.Column('kind', sa.Text(), nullable=False),
    sa.Column('review_status', sa.Text(), nullable=False),
    sa.Column('position', sa.Integer(), server_default='0', nullable=False),
    sa.Column('org_id', sa.Text(), nullable=False),
    sa.ForeignKeyConstraint(['dataset_id'], ['evaluation_datasets.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['org_id'], ['organizations.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_evaluation_cases_dataset_id'), 'evaluation_cases', ['dataset_id'], unique=False)
    op.create_index(op.f('ix_evaluation_cases_org_id'), 'evaluation_cases', ['org_id'], unique=False)
    op.create_table('evaluation_runs',
    sa.Column('id', sa.Text(), nullable=False),
    sa.Column('dataset_id', sa.Text(), nullable=False),
    sa.Column('document_id', sa.Text(), nullable=False),
    sa.Column('revision', sa.Integer(), nullable=False),
    sa.Column('scope', sa.Text(), nullable=False),
    sa.Column('status', sa.Text(), nullable=False),
    sa.Column('config', sa.JSON(), nullable=False),
    sa.Column('cases', sa.JSON(), nullable=False),
    sa.Column('corpus', sa.JSON(), nullable=False),
    sa.Column('summary', sa.JSON(), nullable=False),
    sa.Column('created_at', sa.Text(), nullable=False),
    sa.Column('org_id', sa.Text(), nullable=False),
    sa.ForeignKeyConstraint(['dataset_id'], ['evaluation_datasets.id'], ),
    sa.ForeignKeyConstraint(['org_id'], ['organizations.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_evaluation_runs_document_id'), 'evaluation_runs', ['document_id'], unique=False)
    op.create_index(op.f('ix_evaluation_runs_org_id'), 'evaluation_runs', ['org_id'], unique=False)
    op.create_table('ingestion_attempts',
    sa.Column('id', sa.Text(), nullable=False),
    sa.Column('document_id', sa.Text(), nullable=False),
    sa.Column('attempt_number', sa.Integer(), nullable=False),
    sa.Column('status', sa.Text(), nullable=False),
    sa.Column('started_at', sa.Text(), nullable=False),
    sa.Column('finished_at', sa.Text(), nullable=True),
    sa.Column('error', sa.Text(), nullable=True),
    sa.Column('org_id', sa.Text(), nullable=False),
    sa.CheckConstraint("status IN ('processing', 'succeeded', 'failed')"),
    sa.CheckConstraint('attempt_number > 0'),
    sa.ForeignKeyConstraint(['document_id'], ['documents.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['org_id'], ['organizations.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('document_id', 'attempt_number')
    )
    op.create_index('idx_attempts_document', 'ingestion_attempts', ['document_id', 'started_at'], unique=False)
    op.create_index(op.f('ix_ingestion_attempts_org_id'), 'ingestion_attempts', ['org_id'], unique=False)
    op.create_table('messages',
    sa.Column('id', sa.Text(), nullable=False),
    sa.Column('session_id', sa.Text(), nullable=False),
    sa.Column('position', sa.Integer(), nullable=False),
    sa.Column('role', sa.Text(), nullable=False),
    sa.Column('content', sa.Text(), nullable=False),
    sa.Column('citations', sa.JSON(), nullable=False),
    sa.Column('retrieval', sa.JSON(none_as_null=True), nullable=True),
    sa.Column('created_at', sa.Text(), nullable=False),
    sa.Column('org_id', sa.Text(), nullable=False),
    sa.CheckConstraint("role IN ('user', 'assistant')"),
    sa.CheckConstraint('position > 0'),
    sa.ForeignKeyConstraint(['org_id'], ['organizations.id'], ),
    sa.ForeignKeyConstraint(['session_id'], ['chat_sessions.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('session_id', 'position')
    )
    op.create_index('idx_messages_session', 'messages', ['session_id', 'position'], unique=False)
    op.create_index(op.f('ix_messages_org_id'), 'messages', ['org_id'], unique=False)
    op.create_table('website_pages',
    sa.Column('id', sa.Text(), nullable=False),
    sa.Column('source_id', sa.Text(), nullable=False),
    sa.Column('url', sa.Text(), nullable=False),
    sa.Column('resolved_url', sa.Text(), nullable=True),
    sa.Column('title', sa.Text(), nullable=True),
    sa.Column('status', sa.Text(), nullable=False),
    sa.Column('error', sa.Text(), nullable=True),
    sa.Column('chunks', sa.Integer(), nullable=False),
    sa.Column('org_id', sa.Text(), nullable=False),
    sa.ForeignKeyConstraint(['org_id'], ['organizations.id'], ),
    sa.ForeignKeyConstraint(['source_id'], ['website_sources.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('source_id', 'url')
    )
    op.create_index(op.f('ix_website_pages_org_id'), 'website_pages', ['org_id'], unique=False)
    op.create_index(op.f('ix_website_pages_source_id'), 'website_pages', ['source_id'], unique=False)
    op.create_table('evaluation_results',
    sa.Column('id', sa.Text(), nullable=False),
    sa.Column('run_id', sa.Text(), nullable=False),
    sa.Column('case_id', sa.Text(), nullable=False),
    sa.Column('status', sa.Text(), nullable=False),
    sa.Column('data', sa.JSON(), nullable=False),
    sa.Column('org_id', sa.Text(), nullable=False),
    sa.ForeignKeyConstraint(['org_id'], ['organizations.id'], ),
    sa.ForeignKeyConstraint(['run_id'], ['evaluation_runs.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('run_id', 'case_id')
    )
    op.create_index(op.f('ix_evaluation_results_org_id'), 'evaluation_results', ['org_id'], unique=False)
    op.create_index(op.f('ix_evaluation_results_run_id'), 'evaluation_results', ['run_id'], unique=False)
    op.create_table('visitor_exchanges',
    sa.Column('id', sa.Text(), nullable=False),
    sa.Column('previous_exchange_id', sa.Text(), nullable=True),
    sa.Column('conversation_id', sa.Text(), nullable=False),
    sa.Column('version', sa.Integer(), nullable=False),
    sa.Column('question', sa.Text(), nullable=False),
    sa.Column('answer', sa.Text(), nullable=False),
    sa.Column('status', sa.Text(), nullable=False),
    sa.Column('sources', sa.JSON(), nullable=False),
    sa.Column('feedback', sa.Text(), nullable=True),
    sa.Column('promoted_case_id', sa.Text(), nullable=True),
    sa.Column('created_at', sa.Text(), nullable=False),
    sa.Column('org_id', sa.Text(), nullable=False),
    sa.CheckConstraint("feedback IS NULL OR feedback IN ('up', 'down')", name='ck_visitor_exchange_feedback'),
    sa.CheckConstraint("status IN ('pending', 'answered', 'conversation', 'no_answer')", name='ck_visitor_exchange_status'),
    sa.ForeignKeyConstraint(['org_id'], ['organizations.id'], ),
    sa.ForeignKeyConstraint(['promoted_case_id'], ['evaluation_cases.id'], ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index('ix_visitor_exchanges_org_conversation', 'visitor_exchanges', ['org_id', 'conversation_id', 'created_at'], unique=False)
    op.create_index('ix_visitor_exchanges_org_created', 'visitor_exchanges', ['org_id', 'created_at'], unique=False)
    op.create_index(op.f('ix_visitor_exchanges_org_id'), 'visitor_exchanges', ['org_id'], unique=False)


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index(op.f('ix_visitor_exchanges_org_id'), table_name='visitor_exchanges')
    op.drop_index('ix_visitor_exchanges_org_created', table_name='visitor_exchanges')
    op.drop_index('ix_visitor_exchanges_org_conversation', table_name='visitor_exchanges')
    op.drop_table('visitor_exchanges')
    op.drop_index(op.f('ix_evaluation_results_run_id'), table_name='evaluation_results')
    op.drop_index(op.f('ix_evaluation_results_org_id'), table_name='evaluation_results')
    op.drop_table('evaluation_results')
    op.drop_index(op.f('ix_website_pages_source_id'), table_name='website_pages')
    op.drop_index(op.f('ix_website_pages_org_id'), table_name='website_pages')
    op.drop_table('website_pages')
    op.drop_index(op.f('ix_messages_org_id'), table_name='messages')
    op.drop_index('idx_messages_session', table_name='messages')
    op.drop_table('messages')
    op.drop_index(op.f('ix_ingestion_attempts_org_id'), table_name='ingestion_attempts')
    op.drop_index('idx_attempts_document', table_name='ingestion_attempts')
    op.drop_table('ingestion_attempts')
    op.drop_index(op.f('ix_evaluation_runs_org_id'), table_name='evaluation_runs')
    op.drop_index(op.f('ix_evaluation_runs_document_id'), table_name='evaluation_runs')
    op.drop_table('evaluation_runs')
    op.drop_index(op.f('ix_evaluation_cases_org_id'), table_name='evaluation_cases')
    op.drop_index(op.f('ix_evaluation_cases_dataset_id'), table_name='evaluation_cases')
    op.drop_table('evaluation_cases')
    op.drop_index(op.f('ix_website_sources_org_id'), table_name='website_sources')
    op.drop_table('website_sources')
    op.drop_table('tool_settings')
    op.drop_table('tool_connections')
    op.drop_index('ix_sign_in_events_user_created', table_name='sign_in_events')
    op.drop_table('sign_in_events')
    op.drop_index(op.f('ix_versions_org_id'), table_name='versions')
    op.drop_table('versions')
    op.drop_table('provider_credentials')
    op.drop_table('organization_settings')
    op.drop_index(op.f('ix_memberships_user_id'), table_name='memberships')
    op.drop_table('memberships')
    op.drop_index('uq_active_ingestion_job', table_name='ingestion_jobs', postgresql_where=sa.text("status IN ('queued', 'running')"))
    op.drop_index('ix_ingestion_jobs_status', table_name='ingestion_jobs')
    op.drop_index(op.f('ix_ingestion_jobs_org_id'), table_name='ingestion_jobs')
    op.drop_table('ingestion_jobs')
    op.drop_table('evaluation_settings')
    op.drop_index(op.f('ix_evaluation_jobs_status'), table_name='evaluation_jobs')
    op.drop_index(op.f('ix_evaluation_jobs_org_id'), table_name='evaluation_jobs')
    op.drop_table('evaluation_jobs')
    op.drop_index(op.f('ix_evaluation_datasets_org_id'), table_name='evaluation_datasets')
    op.drop_index(op.f('ix_evaluation_datasets_document_id'), table_name='evaluation_datasets')
    op.drop_table('evaluation_datasets')
    op.drop_index(op.f('ix_documents_org_id'), table_name='documents')
    op.drop_table('documents')
    op.drop_index(op.f('ix_chat_sessions_org_id'), table_name='chat_sessions')
    op.drop_table('chat_sessions')
    op.drop_index(op.f('ix_auth_sessions_user_id'), table_name='auth_sessions')
    op.drop_table('auth_sessions')
    op.drop_table('assistants')
    op.drop_index(op.f('ix_api_keys_org_id'), table_name='api_keys')
    op.drop_table('api_keys')
    op.drop_table('users')
    op.drop_table('organizations')
