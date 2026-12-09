"""AI providers behind one small interface.

`anthropic` (Claude) is the default. `openai_compatible` covers every service
that speaks the OpenAI Chat Completions API (OpenAI, OpenRouter, Ollama,
LM Studio, Azure OpenAI with a compatible base URL, and so on).
Later steps (collection -> Robot suite, prompt -> script) call `complete()`.
"""
from __future__ import annotations

from dataclasses import dataclass

import anthropic
import openai

from .settings import SettingsStore

CLAUDE_MODELS = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2"]
EFFORTS = ["low", "medium", "high", "xhigh", "max"]
# Server-side refusal fallback is offered for these models.
_FALLBACK_MODELS = {"claude-opus-5-5", "claude-sonnet-5-5", "claude-fable-5-2"}


class AIError(Exception):
    """A provider call failed; the message is safe to show in the UI."""


@dataclass
class Completion:
    text: str
    provider: str
    model: str


def secret_name(provider: str) -> str:
    return f"{provider}_api_key"


def complete(store: SettingsStore, prompt: str, system: str | None = None,
             provider: str | None = None, max_tokens: int = 16000) -> Completion:
    settings = store.load()["ai"]
    provider = provider or settings["active_provider"]
    cfg = settings["providers"].get(provider)
    if cfg is None:
        raise AIError(f"Unknown AI provider: {provider}")
    key = store.get_secret(secret_name(provider))
    if provider == "anthropic":
        return _complete_claude(cfg, key, prompt, system, max_tokens)
    if provider == "openai_compatible":
        return _complete_openai(cfg, key, prompt, system, max_tokens)
    raise AIError(f"Unknown AI provider: {provider}")


def _complete_claude(cfg: dict, key: str | None, prompt: str, system: str | None, max_tokens: int) -> Completion:
    # No key stored: let the SDK resolve ANTHROPIC_API_KEY or an `ant auth login` profile.
    client = anthropic.Anthropic(api_key=key) if key else anthropic.Anthropic()
    model = cfg.get("model") or "claude-opus-5-5"
    params: dict = {
        "model": model,
        "max_tokens": max_tokens,
        "messages": [{"role": "user", "content": prompt}],
        "output_config": {"effort": cfg.get("effort") or "medium"},
    }
    if system:
        params["system"] = system
    try:
        if model in _FALLBACK_MODELS:
            with client.beta.messages.stream(
                betas=["server-side-fallback-2026-07-01"], fallbacks="default", **params
            ) as stream:
                message = stream.get_final_message()
        else:
            with client.messages.stream(**params) as stream:
                message = stream.get_final_message()
    except anthropic.AuthenticationError as exc:
        raise AIError("Claude rejected the API key. Check it in Settings > AI.") from exc
    except anthropic.NotFoundError as exc:
        raise AIError(f"Model not found: {model}") from exc
    except anthropic.RateLimitError as exc:
        raise AIError("Claude rate limit reached. Try again shortly.") from exc
    except anthropic.APIStatusError as exc:
        raise AIError(f"Claude API error {exc.status_code}: {exc.message}") from exc
    except anthropic.APIConnectionError as exc:
        raise AIError("Cannot reach the Claude API. Check the network.") from exc
    except TypeError as exc:  # no credentials at all
        raise AIError("No Claude API key. Add one in Settings > AI.") from exc
    if message.stop_reason == "refusal":
        raise AIError("Claude declined this request.")
    text = "".join(b.text for b in message.content if b.type == "text")
    return Completion(text=text, provider="anthropic", model=message.model)


def _complete_openai(cfg: dict, key: str | None, prompt: str, system: str | None, max_tokens: int) -> Completion:
    model = cfg.get("model")
    if not model:
        raise AIError("Set a model name for the OpenAI-compatible provider.")
    client = openai.OpenAI(api_key=key or "not-needed", base_url=cfg.get("base_url") or None)
    messages = ([{"role": "system", "content": system}] if system else []) + [{"role": "user", "content": prompt}]
    try:
        resp = client.chat.completions.create(model=model, messages=messages, max_completion_tokens=max_tokens)
    except openai.AuthenticationError as exc:
        raise AIError("The provider rejected the API key.") from exc
    except openai.NotFoundError as exc:
        raise AIError(f"Model not found: {model}") from exc
    except openai.APIStatusError as exc:
        raise AIError(f"Provider error {exc.status_code}: {exc.message}") from exc
    except openai.APIConnectionError as exc:
        raise AIError("Cannot reach the provider. Check the base URL and network.") from exc
    return Completion(text=resp.choices[0].message.content or "", provider="openai_compatible", model=resp.model)
