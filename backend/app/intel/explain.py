"""Turn a technician's note into a plain-language, bilingual explanation.

Contract
  in : transcript, op_code, tech severity, OEM limit/unit (if any), template
  out: ExplainResult {reading, unit, urgency, explanation_en, explanation_es}

Rules the prompt enforces and the code re-checks
  * The only numbers allowed in the output are the extracted reading and the
    OEM limit. No prices, no percentages the tech did not say.
  * Urgency comes from the spec check when a limit exists; the model may only
    set urgency for condition-only items (wipers, filters).
  * Output must stay close to the template; the model fills slots and may
    smooth grammar, nothing more.
"""

from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path

from pydantic import BaseModel, Field

from app.domain.spec_check import Severity, Urgency
from app.domain.spec_check import check as spec_check
from app.intel.llm import LLM, LLMError

TEMPLATES_PATH = Path(__file__).resolve().parents[2] / "specs" / "op_code_templates.json"

_NUMBER = re.compile(r"\d+(?:[.,]\d+)?")
_READING = re.compile(r"(\d+(?:\.\d+)?)\s*(mm|millimet(?:er|re)s?|/32|32nds?|percent|%|ph|cca)?", re.I)


class ExplainResult(BaseModel):
    reading: float | None = Field(description="Numeric measurement the technician stated, if any")
    unit: str | None = Field(description="Unit of the reading, copied from the OEM table when present")
    urgency: Urgency
    explanation_en: str = Field(min_length=10, max_length=400)
    explanation_es: str = Field(min_length=10, max_length=400)


SYSTEM_PROMPT = """You explain car repair findings to a customer who is not a mechanic.
You receive a technician's note, an op code, a sentence template in English and Spanish,
and sometimes an OEM limit. Fill the template.
Rules:
1. Use only numbers that appear in the technician note or the provided OEM limit. Never invent a number.
2. Never mention price, cost, dollars, discounts or time to complete. Another system handles pricing.
3. Keep the template's meaning. You may fix grammar and remove an unused slot sentence.
4. Calm, short, no exclamation marks, no fear words ("dangerous", "catastrophic").
5. Return JSON matching the schema exactly."""


@lru_cache(maxsize=1)
def _templates() -> dict:
    return json.loads(TEMPLATES_PATH.read_text())


def template_for(op_code: str) -> dict:
    t = _templates()
    return t["op_codes"].get(op_code, {})


def urgency_sentence(lang: str, urgency: Urgency) -> str:
    return _templates()["defaults"][lang][urgency.value]


def extract_reading(transcript: str) -> float | None:
    """Pull the first measurement-looking number out of a tech note."""
    m = _READING.search(transcript or "")
    return float(m.group(1)) if m else None


def _fill(template: str, *, reading: float | None, unit: str | None, limit: float | None, urgency_text: str) -> str:
    out = template.replace("{urgency_sentence}", urgency_text)
    out = out.replace("{reading}", f"{reading:g}" if reading is not None else "")
    out = out.replace("{limit}", f"{limit:g}" if limit is not None else "")
    out = out.replace("{unit}", _unit_label(unit))
    return re.sub(r"\s{2,}", " ", out).strip()


def _unit_label(unit: str | None) -> str:
    return {"mm": "mm", "32nds_in": "", "percent": "%", "percent_of_rated": "%", "ph": "pH"}.get(unit or "", unit or "")


def _offline(payload: dict) -> ExplainResult:
    """Deterministic fallback used when no Gemini key is configured."""
    reading = payload.get("reading")
    unit = payload.get("unit")
    limit = payload.get("limit")
    urgency = Urgency(payload["urgency"])
    tpl = payload["template"]
    return ExplainResult(
        reading=reading,
        unit=unit,
        urgency=urgency,
        explanation_en=_fill(
            tpl["en"], reading=reading, unit=unit, limit=limit, urgency_text=urgency_sentence("en", urgency)
        ),
        explanation_es=_fill(
            tpl["es"], reading=reading, unit=unit, limit=limit, urgency_text=urgency_sentence("es", urgency)
        ),
    )


def register_offline(llm) -> None:
    llm.register(ExplainResult, _offline)


def _allowed_numbers(reading: float | None, limit: float | None) -> set[str]:
    allowed: set[str] = set()
    for v in (reading, limit):
        if v is None:
            continue
        allowed.add(f"{v:g}")
        allowed.add(f"{v:.1f}")
        allowed.add(f"{v:.2f}")
        if float(v).is_integer():
            allowed.add(str(int(v)))
    allowed.add("32")  # tread template uses /32
    return allowed


def _validate_numbers(text: str, allowed: set[str]) -> None:
    for n in _NUMBER.findall(text):
        if n.replace(",", ".") not in allowed and n not in allowed:
            raise LLMError(f"explanation contains a number not in the source: {n}")


async def explain(
    llm: LLM,
    *,
    op_code: str,
    transcript: str,
    tech_severity: Severity,
    reading: float | None = None,
) -> tuple[ExplainResult, SpecCheckResult]:
    """Produce the bilingual explanation plus the spec check that gated it.

    Flow: extract reading (code) -> spec check (code) -> template fill (LLM or
    offline) -> number audit (code). The LLM cannot change urgency when an OEM
    limit exists; it only words the sentence.
    """
    tpl = template_for(op_code)
    if not tpl:
        raise LLMError(f"no template for op code {op_code}")

    if reading is None:
        reading = extract_reading(transcript)

    sc = spec_check(op_code, tech_severity, reading)
    payload = {
        "op_code": op_code,
        "transcript": transcript,
        "tech_severity": tech_severity.value,
        "reading": reading,
        "unit": sc.unit,
        "limit": sc.limit,
        "urgency": sc.urgency.value,
        "template": tpl["template"],
        "customer_name": tpl["customer_name"],
    }
    result = await llm.complete_json(system=SYSTEM_PROMPT, user=json.dumps(payload), schema=ExplainResult)

    # Code wins over model on anything the spec table decided.
    if sc.limit is not None:
        result.urgency = sc.urgency
    if result.reading is None:
        result.reading = reading
    result.unit = sc.unit or result.unit

    allowed = _allowed_numbers(result.reading, sc.limit)
    _validate_numbers(result.explanation_en, allowed)
    _validate_numbers(result.explanation_es, allowed)
    return result, sc


# re-export for type hints in callers
from app.domain.spec_check import SpecCheck as SpecCheckResult  # noqa: E402
