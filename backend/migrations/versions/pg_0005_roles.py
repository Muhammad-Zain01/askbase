"""Freeze existing provider choices without touching keys or vector collections."""
import sqlalchemy as sa
from alembic import op

revision = "pg_0005"
down_revision = "pg_0004"

# Pin the old encoding and defaults here. Never import a changing runtime catalog.
_PROFILES = {"openai/text-embedding-3-small": 1536, "openai/text-embedding-3-large": 3072}
_DEFAULTS = {"openai": "openai/gpt-5-mini", "openrouter": "openai/gpt-6-luna"}
_AMBIGUOUS = "Cannot migrate ambiguous model settings. Restore the original snapshot and retry."


def _provider(config, role):
    provider = config.get("provider")
    model = config.get(role + "_model")
    if (provider not in _DEFAULTS or not isinstance(model, str) or "/" not in model
            or (provider == "openai" and not model.startswith("openai/"))):
        raise RuntimeError(_AMBIGUOUS)
    return provider


def _embedding(config, provider):
    model = config.get("embedding_model")
    if model not in _PROFILES:
        raise RuntimeError(_AMBIGUOUS)
    return dict(embedding_slot="primary", embedding_profile=dict(
        provider=provider, model=model, revision="openai-compatible-v1", dimensions=_PROFILES[model],
        normalization="provider", query_mode="text", document_mode="text", preprocessing="none"))


def _pipeline(config):
    if not isinstance(config, dict):
        raise RuntimeError(_AMBIGUOUS)
    return {**config, **_embedding(config, _provider(config, "chat"))}


def _dataset(config):
    if "provider" not in config and "embedding_model" not in config:
        return config  # A manually authored set did not use a generator.
    provider = _provider(config, "generator")
    config.pop("provider")
    return {**config, "generator_provider": provider, **_embedding(config, provider)}


def _run(config):
    provider = _provider(config, "judge")
    config.pop("provider")
    return {**config, "judge_provider": provider, "rag": _pipeline(config.get("rag"))}


def _rewrite(table, column, convert):
    db = op.get_bind()
    records = sa.table(table, sa.column("org_id"), sa.column("id"), sa.column(column, sa.JSON))
    update = records.update().where(records.c.org_id == sa.bindparam("tenant"),
                                    records.c.id == sa.bindparam("record")).values({column: sa.bindparam("new")})
    # Bound memory even for large reports. Never select cases, scores, evidence or ciphertext.
    rows = db.execute(sa.select(records).execution_options(yield_per=100))
    for batch in rows.partitions(100):
        changes = []
        for tenant, record, config in batch:
            if not isinstance(config, dict):
                raise RuntimeError(_AMBIGUOUS)
            changes.append(dict(tenant=tenant, record=record, new=convert(config)))
        db.execute(update, changes)


def _evaluation_defaults():
    # The old service substituted the current default on an incompatible saved choice.
    # Materialize that effective choice once, including tenants that never opened Defaults.
    op.execute("""
        INSERT INTO evaluation_settings (org_id, values)
        SELECT org_id, '{}'::json FROM organization_settings ON CONFLICT DO NOTHING
    """)
    db = op.get_bind()
    for provider, model in _DEFAULTS.items():
        db.execute(sa.text("""
            UPDATE evaluation_settings e SET values = (
              jsonb_build_object('question_count',25,'timeout',60,'retries',2,'concurrency',2,
                'metrics',jsonb_build_array('context_precision','context_recall','faithfulness','factual_correctness'))
              || e.values::jsonb || jsonb_build_object(
                'generator_provider',s.provider,'judge_provider',s.provider,
                'generator_model',CASE WHEN e.values->>'generator_model' LIKE :pattern
                  THEN e.values->>'generator_model' ELSE CAST(:model AS text) END,
                'judge_model',CASE WHEN e.values->>'judge_model' LIKE :pattern
                  THEN e.values->>'judge_model' ELSE CAST(:model AS text) END)
            )::json FROM organization_settings s WHERE s.org_id=e.org_id AND s.provider=:provider
        """), dict(provider=provider, model=model, pattern="openai/%" if provider == "openai" else "%/%"))


def upgrade():
    db = op.get_bind()
    if db.scalar(sa.text("""
        SELECT EXISTS (SELECT FROM evaluation_jobs WHERE status='running')
            OR EXISTS (SELECT FROM ingestion_jobs WHERE status='running')
    """)):
        raise RuntimeError("Drain running jobs before upgrading model settings.")
    op.drop_constraint("provider_credentials_provider_check", "provider_credentials", type_="check")
    op.drop_constraint("provider_credentials_pkey", "provider_credentials", type_="primary")
    op.add_column("provider_credentials", sa.Column("slot", sa.Text, nullable=False, server_default="primary"))
    op.create_primary_key("provider_credentials_pkey", "provider_credentials", ["org_id", "provider", "slot"])
    op.create_check_constraint("ck_credential_slot", "provider_credentials", "slot IN ('primary','embedding')")
    op.add_column("organization_settings", sa.Column("embedding_provider", sa.Text))
    op.execute("UPDATE organization_settings SET embedding_provider=provider")
    op.alter_column("organization_settings", "embedding_provider", nullable=False)
    for slot, provider in (("answer_slot", "provider"), ("embedding_slot", "embedding_provider")):
        op.add_column("organization_settings", sa.Column(slot, sa.Text, nullable=False, server_default="primary"))
        op.create_foreign_key("fk_" + slot, "organization_settings", "provider_credentials",
                              ["org_id", provider, slot], ["org_id", "provider", "slot"])
    op.create_check_constraint("ck_answer_slot", "organization_settings", "answer_slot='primary'")
    if db.scalar(sa.text("""
        SELECT EXISTS (SELECT FROM organization_settings
          WHERE provider NOT IN ('openai','openrouter')
             OR embedding_model NOT IN ('openai/text-embedding-3-small','openai/text-embedding-3-large'))
    """)):
        raise RuntimeError(_AMBIGUOUS)
    if db.scalar(sa.text("""
        SELECT EXISTS (
          SELECT FROM (
            SELECT org_id, settings->>'provider' AS provider FROM releases
            UNION SELECT org_id, config->>'provider' FROM evaluation_datasets
              WHERE config->>'embedding_model' IS NOT NULL
            UNION SELECT org_id, config->>'provider' FROM evaluation_runs
            UNION SELECT org_id, config->'rag'->>'provider' FROM evaluation_runs
          ) frozen LEFT JOIN provider_credentials c
            ON c.org_id=frozen.org_id AND c.provider=frozen.provider AND c.slot='primary'
          WHERE c.org_id IS NULL
        )
    """)):
        raise RuntimeError(_AMBIGUOUS)
    op.add_column("organization_settings", sa.Column("previous_index", sa.JSON))
    op.add_column("organization_settings", sa.Column("embedding_profile", sa.JSON))
    settings = sa.table("organization_settings", sa.column("provider"), sa.column("embedding_model"),
                        sa.column("embedding_profile", sa.JSON))
    for provider in _DEFAULTS:
        for model in _PROFILES:
            profile = _embedding({"embedding_model": model}, provider)["embedding_profile"]
            db.execute(settings.update().where(settings.c.provider == provider, settings.c.embedding_model == model)
                       .values(embedding_profile=profile))
    op.alter_column("organization_settings", "embedding_profile", nullable=False)
    _evaluation_defaults()
    _rewrite("releases", "settings", _pipeline)
    _rewrite("evaluation_datasets", "config", _dataset)
    _rewrite("evaluation_runs", "config", _run)
    # A run may include multiple generated sets and hand-written questions. Never infer
    # the question writers from the evaluator defaults current when the run was queued.
    op.execute("""
        UPDATE evaluation_runs r SET config = (config::jsonb || jsonb_build_object(
          'generators', COALESCE((
            SELECT jsonb_agg(jsonb_build_object('provider', writer, 'model', model) ORDER BY writer, model)
            FROM (
              SELECT DISTINCT d.config->>'generator_provider' writer, d.config->>'generator_model' model
              FROM json_array_elements(r.cases) AS question
              JOIN evaluation_datasets d ON d.org_id=r.org_id AND d.id=question->>'dataset_id'
              WHERE d.config->>'generator_provider' IS NOT NULL
            ) writers
          ), '[]'::jsonb)))::json
    """)


def downgrade():
    if op.get_bind().scalar(sa.text("""
        SELECT EXISTS (SELECT FROM organization_settings) OR EXISTS (SELECT FROM provider_credentials)
            OR EXISTS (SELECT FROM releases) OR EXISTS (SELECT FROM evaluation_settings)
            OR EXISTS (SELECT FROM evaluation_datasets)
    """)):
        raise RuntimeError("Stop writes and restore the matched database, data and application backup.")
    for slot in ("answer_slot", "embedding_slot"):
        op.drop_constraint("fk_" + slot, "organization_settings", type_="foreignkey")
        op.drop_column("organization_settings", slot)
    op.drop_column("organization_settings", "previous_index")
    op.drop_column("organization_settings", "embedding_profile")
    op.drop_column("organization_settings", "embedding_provider")
    op.drop_constraint("provider_credentials_pkey", "provider_credentials", type_="primary")
    op.drop_column("provider_credentials", "slot")
    op.create_primary_key("provider_credentials_pkey", "provider_credentials", ["org_id", "provider"])
    op.create_check_constraint("provider_credentials_provider_check", "provider_credentials",
                               "provider IN ('openrouter','openai')")
