"""Draft an advisor's reply to a handed-off customer question.

The advisor sees the draft and taps Send, Edit or Call. Prices in the draft
come only from the estimate totals passed in; the policy gate re-checks the
final text before it can be sent.
"""

from __future__ import annotations

import json

from pydantic import BaseModel, Field

from app.intel.llm import LLM

SYSTEM_PROMPT = """You draft a short text message from a service advisor to a car owner.
You get the customer's question and the facts the advisor has, including exact prices.
Rules:
1. Use prices exactly as given, formatted like $249.00. Never round or change them.
2. One to three sentences. Warm, direct, first person ("I").
3. If the facts do not answer the question, draft a message that says the advisor will call shortly.
4. Same language as the question.
Return JSON matching the schema."""


class ReplyDraft(BaseModel):
    text: str = Field(min_length=1, max_length=400)
    suggests_call: bool = False


class ReplyFacts(BaseModel):
    advisor_name: str
    customer_first_name: str
    vehicle: str
    question: str
    lines: list[dict]  # [{"description": str, "total": "$249.00", "status": "sent"|"approved"|...}]
    promise_window: str
    language: str


def _offline(payload: dict) -> ReplyDraft:
    f = payload
    es = f["language"] == "es"
    if f["lines"]:
        line = f["lines"][0]
        text = (
            f"Hola {f['customer_first_name']}, soy {f['advisor_name']}. {line['description']} cuesta {line['total']} con impuestos. Con gusto te llamo si prefieres hablarlo."
            if es
            else f"Hi {f['customer_first_name']}, this is {f['advisor_name']}. {line['description']} comes to {line['total']} including tax. Happy to call if you would rather talk it through."
        )
        return ReplyDraft(text=text, suggests_call=False)
    text = (
        f"Hola {f['customer_first_name']}, soy {f['advisor_name']}. Te llamo en unos minutos para resolverlo."
        if es
        else f"Hi {f['customer_first_name']}, this is {f['advisor_name']}. I will give you a quick call in a few minutes to sort this out."
    )
    return ReplyDraft(text=text, suggests_call=True)


def register_offline(llm) -> None:
    llm.register(ReplyDraft, _offline)


async def draft(llm: LLM, *, facts: ReplyFacts) -> ReplyDraft:
    return await llm.complete_json(system=SYSTEM_PROMPT, user=json.dumps(facts.model_dump()), schema=ReplyDraft)
