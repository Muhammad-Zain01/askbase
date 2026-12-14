from dataclasses import dataclass
from typing import Literal

ProviderId = Literal["openrouter", "openai"]


@dataclass(frozen=True)
class Provider:
    name: str
    url: str
    chat_models: tuple[str, ...]
    model_prefix: str = ""

    @property
    def default_model(self) -> str:
        return self.chat_models[0]

    def model_id(self, model: str) -> str:
        return model.removeprefix(self.model_prefix)


PROVIDERS: dict[ProviderId, Provider] = {
    "openrouter": Provider("OpenRouter", "https://openrouter.ai/api/v1", (
        "openai/gpt-6-luna", "openai/gpt-6-luna-pro", "openai/gpt-6.2-astra",
        "anthropic/claude-opus-5.5", "anthropic/claude-sonnet-5.5", "anthropic/claude-haiku-5.5",
        "google/gemini-4-neon", "deepseek/deepseek-v4.1-flash", "mistralai/mistral-large-4-0",
        "qwen/qwen4-max", "meta-llama/llama-4-maverick",
    )),
    "openai": Provider("OpenAI", "https://api.openai.com/v1", (
        "openai/gpt-5-mini", "openai/gpt-6-luna", "openai/gpt-6.2-astra",
    ), model_prefix="openai/"),
}


def provider_model(value: str) -> str:
    vendor, _, model = value.partition("/")
    if not vendor or not model or any(char.isspace() for char in value):
        raise ValueError("Use a provider/model identifier, for example openai/gpt-6-luna.")
    return value


def accepts_chat_model(provider: ProviderId, model: str) -> bool:
    try:
        provider_model(model)
    except ValueError:
        return False
    return provider == "openrouter" or (provider == "openai" and model.startswith("openai/"))
