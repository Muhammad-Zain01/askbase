import pytest
from pydantic import ValidationError

from app.core.providers import PROVIDERS
from app.schemas.model_roles import ChatModel, EmbeddingProfile, IndexProfile


@pytest.mark.parametrize("provider", ["openai", "openrouter"])
def test_direct_and_routed_identifiers(provider):
    ref = ChatModel.resolve(provider, None)
    assert ref.model == PROVIDERS[provider].default_model
    assert ref.provider == provider
    override = ChatModel.resolve(provider, "openai/gpt-5-mini")
    assert override.transport_id == ("gpt-5-mini" if provider == "openai" else "openai/gpt-5-mini")
    with pytest.raises(ValidationError):
        ChatModel(provider=provider, model="unqualified")
    profile = EmbeddingProfile.resolve(provider, "openai/text-embedding-3-small")
    assert profile.dimensions == 1536
    assert profile.transport_id == ("text-embedding-3-small" if provider == "openai" else profile.model)
    assert profile.document_mode == profile.query_mode == "text"
    assert EmbeddingProfile.model_validate_json(profile.model_dump_json()) == profile


def test_disabled_or_mismatched_roles_are_rejected():
    for provider, model in [("disabled", "openai/gpt-5-mini"), ("openai", "other/model")]:
        with pytest.raises(ValidationError):
            ChatModel.resolve(provider, model)
    with pytest.raises(ValueError):
        EmbeddingProfile.resolve("openai", "unknown/model")
    with pytest.raises(ValidationError):
        ChatModel(provider="openai", model="openai/gpt-5-mini", api_key="sentinel")


def test_profile_identity_excludes_credentials_and_answer_model():
    vector = EmbeddingProfile.resolve("openrouter", "openai/text-embedding-3-small")
    index = IndexProfile(embedding=vector, chunk_size=1000, chunk_overlap=150)
    for chat in ("openai/gpt-5-mini", "anthropic/claude-sonnet-5.5"):
        assert ChatModel.resolve("openrouter", chat).model == chat
        assert index.fingerprint == IndexProfile.model_validate(index.model_dump()).fingerprint
    for key, change in (("revision", "v2"), ("normalization", "l2"), ("query_mode", "query"),
                        ("document_mode", "passage"), ("preprocessing", "trim"), ("dimensions", 3072),
                        ("provider", "openai")):
        changed = vector.model_copy(update={key: change})
        assert index.model_copy(update={"embedding": changed}).fingerprint != index.fingerprint
        with pytest.raises(ValueError):
            if key != "provider":
                changed.require_supported()
            else:
                vector.require_match(changed)
    assert index.model_copy(update={"chunk_size": 800}).fingerprint != index.fingerprint


def test_answer_configuration_does_not_change_the_index():
    from app.schemas.settings import PipelineSettings

    draft = PipelineSettings(embedding_profile=EmbeddingProfile.resolve("openrouter", "openai/text-embedding-3-small"),
                             embedding_slot="primary", provider="openrouter", chat_model="openai/gpt-5-mini",
                             embedding_model="openai/text-embedding-3-small",
                             chunk_size=1000, chunk_overlap=150, top_k=5, instructions="")
    assert len(draft.indexing().fingerprint) == 64
    changed = draft.model_copy(update={"provider": "openai", "chat_model": "openai/other", "top_k": 1, "instructions": "New"})
    assert changed.indexing().fingerprint == draft.indexing().fingerprint
