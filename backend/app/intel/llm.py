"""Thin LLM client with one job: a prompt in, a validated JSON object out.

Gemini via google-genai when GEMINI_API_KEY is set. Without a key the client
falls back to `TemplateLLM`, a deterministic stand-in that fills the same
contracts from the op-code templates, so the whole demo runs offline and
tests do not depend on the network.

Everything the model returns is validated with a pydantic schema before any
other code sees it. The model never receives prices.
"""

from __future__ import annotations

import asyncio
import json
import logging
from typing import Protocol, TypeVar

from pydantic import BaseModel, ValidationError

log = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)

# gemini-2.5-flash is closed to new API keys; flash-lite answers in ~1s where 3.5-flash took ~40s.
MODEL_NAME = "gemini-3.5-flash-lite"
# Customer Q&A is interactive: past this, give up and let the caller fall back (handoff / template).
TIMEOUT_S = 20


class LLM(Protocol):
    name: str

    async def complete_json(self, *, system: str, user: str, schema: type[T]) -> T: ...


class LLMError(RuntimeError):
    pass


class GeminiLLM:
    name = f"gemini:{MODEL_NAME}"

    def __init__(self, api_key: str, model: str = MODEL_NAME) -> None:
        from google import genai  # imported lazily so the fallback has no dependency
        from google.genai import types

        self._client = genai.Client(api_key=api_key)
        self._types = types
        self._model = model
        self.name = f"gemini:{model}"

    async def complete_json(self, *, system: str, user: str, schema: type[T]) -> T:
        cfg = self._types.GenerateContentConfig(
            system_instruction=system,
            response_mime_type="application/json",
            response_schema=schema,
            temperature=0,
        )
        try:
            resp = await asyncio.wait_for(
                self._client.aio.models.generate_content(model=self._model, contents=user, config=cfg), TIMEOUT_S
            )
            return schema.model_validate_json(resp.text)
        except ValidationError as exc:
            raise LLMError(f"model returned JSON that failed validation: {exc}") from exc
        except TimeoutError as exc:
            raise LLMError(f"model took longer than {TIMEOUT_S}s") from exc
        except Exception as exc:  # network, quota, safety block
            raise LLMError(str(exc)) from exc


class TemplateLLM:
    """Offline stand-in. Each caller registers how to build its schema from the
    user payload (which callers always send as JSON)."""

    name = "template:offline"

    def __init__(self) -> None:
        self._handlers: dict[type[BaseModel], callable] = {}

    def register(self, schema: type[T], handler) -> None:
        self._handlers[schema] = handler

    async def complete_json(self, *, system: str, user: str, schema: type[T]) -> T:
        handler = self._handlers.get(schema)
        if handler is None:
            raise LLMError(f"no offline handler for {schema.__name__}")
        try:
            payload = json.loads(user)
        except json.JSONDecodeError as exc:
            raise LLMError("offline LLM expects the user payload as JSON") from exc
        return handler(payload)


def build_llm(api_key: str | None, model: str | None = None) -> LLM:
    if api_key:
        try:
            return GeminiLLM(api_key, model or MODEL_NAME)
        except Exception as exc:  # missing package, bad key format
            log.warning("Gemini unavailable (%s); using offline templates", exc)
    llm = TemplateLLM()
    # Callers register their offline handlers on import.
    from app.intel import draft_reply, explain, qa  # noqa: F401  (registration side effect)

    explain.register_offline(llm)
    qa.register_offline(llm)
    draft_reply.register_offline(llm)
    return llm
