"""Customer Q&A with advisor handoff.

Answers timing and vocabulary questions from verified RO facts. Anything about
money, scope, warranty or complaints is handed to the advisor. The handoff
rule is enforced in code by keyword *before* the model is called, and again on
the model's own `handoff` flag, so the model can add handoffs but never remove
one.
"""

from __future__ import annotations

import json
import re

from pydantic import BaseModel, Field

from app.intel.llm import LLM

_HANDOFF_TERMS = re.compile(
    r"\b(price|cost|how much|cheaper|discount|coupon|warranty|refund|quote|charge|"
    r"pay|bill|invoice|scope|instead|cancel|complain|manager|speak to|talk to|call me|"
    r"precio|cu[aá]nto|descuento|garant[ií]a|reembolso|cobrar|factura|cancelar|gerente|ll[aá]mame)\b",
    re.I,
)

SYSTEM_PROMPT = """You answer a car owner's question about their service visit using ONLY the facts provided.
Rules:
1. If the answer is not in the facts, say you will pass the question to their advisor and set handoff=true.
2. Never discuss price, cost, discounts, warranty, or whether work is necessary. Those go to the advisor (handoff=true).
3. Two short sentences at most. Friendly, plain words, no jargon unless the customer used it.
4. Answer in the language of the question (English or Spanish).
Return JSON matching the schema."""


class QAResult(BaseModel):
    answer: str = Field(min_length=1, max_length=300)
    handoff: bool
    handoff_reason: str | None = None


class ROFacts(BaseModel):
    """What the model is allowed to know. Deliberately price-free."""

    vehicle: str
    customer_step: str
    promise_window: str
    etd_status: str
    approved_items: list[str]
    pending_items: list[str]
    findings: list[str]  # plain-language explanations already approved for the customer
    language: str


def needs_handoff(question: str) -> str | None:
    m = _HANDOFF_TERMS.search(question)
    return f"question mentions '{m.group(0)}'" if m else None


def _offline(payload: dict) -> QAResult:
    q = payload["question"].lower()
    facts = payload["facts"]
    es = facts["language"] == "es"
    if any(w in q for w in ("when", "ready", "time", "long", "cuándo", "cuando", "lista", "listo", "hora")):
        ans = (
            f"Tu {facts['vehicle']} va {facts['etd_status'].replace('_', ' ')}. Ventana de recogida: {facts['promise_window']}."
            if es
            else f"Your {facts['vehicle']} is {facts['etd_status'].replace('_', ' ')}. Pickup window: {facts['promise_window']}."
        )
        return QAResult(answer=ans, handoff=False)
    if any(w in q for w in ("where", "status", "stage", "doing", "dónde", "donde", "estado")):
        ans = (
            f"Ahora mismo está en la etapa: {facts['customer_step'].replace('_', ' ')}."
            if es
            else f"Right now it is at the {facts['customer_step'].replace('_', ' ')} step."
        )
        return QAResult(answer=ans, handoff=False)
    if facts["findings"]:
        return QAResult(answer=facts["findings"][0], handoff=False)
    return QAResult(
        answer="Voy a pasar tu pregunta a tu asesor." if es else "I will pass that to your advisor.",
        handoff=True,
        handoff_reason="not answerable from RO facts",
    )


def register_offline(llm) -> None:
    llm.register(QAResult, _offline)


async def answer(llm: LLM, *, question: str, facts: ROFacts) -> QAResult:
    reason = needs_handoff(question)
    if reason:
        msg = (
            "Le paso esta pregunta a tu asesor, quien te responderá en breve."
            if facts.language == "es"
            else "I am passing this to your advisor, who will get back to you shortly."
        )
        return QAResult(answer=msg, handoff=True, handoff_reason=reason)

    payload = {"question": question, "facts": facts.model_dump()}
    result = await llm.complete_json(system=SYSTEM_PROMPT, user=json.dumps(payload), schema=QAResult)
    # Model may add a handoff, never remove the keyword one (already returned above).
    if result.handoff and not result.handoff_reason:
        result.handoff_reason = "model could not answer from facts"
    return result
