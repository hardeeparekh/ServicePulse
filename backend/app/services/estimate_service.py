"""Estimate lines: the DMS quote the advisor builds, and the card it produces.

The customer card is drafted here, from the finding's approved explanation and
the DMS total. The line stays `draft` until that message is actually sent; the
customer never sees a line before the advisor (or auto-send policy) releases it.
"""

from __future__ import annotations

import json
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.policy import EstimateContext, MessageKind
from app.domain.spec_check import Severity, SpecResult
from app.intel import explain as explain_mod
from app.models import EstimateLine, InspectionFinding, RepairOrder
from app.services import audit, messaging

MENU_PATH = Path(__file__).resolve().parents[2] / "specs" / "menu_prices.json"


@lru_cache(maxsize=1)
def menu() -> dict[str, Any]:
    return json.loads(MENU_PATH.read_text())


def menu_item(op_code: str) -> dict[str, Any] | None:
    return menu()["items"].get(op_code)


def tax_for(parts_cents: int, labor_cents: int) -> int:
    return round((parts_cents + labor_cents) * menu()["tax_rate"])


def _severity_for(finding: InspectionFinding | None, requested: str | None) -> str:
    if requested:
        return requested
    return finding.tech_severity if finding is not None else "yellow"


async def create_lines(
    session: AsyncSession,
    ro: RepairOrder,
    specs: list[dict[str, Any]],
    *,
    created_by: str | None,
    is_asr: bool = True,
) -> list[EstimateLine]:
    """Create estimate lines from DMS payload entries or the advisor form.

    Each spec: {op_code, menu?, description?, parts_cents?, labor_cents?, labor_hours?,
                parts_in_stock?, parts_eta?, severity?}
    """
    findings = {
        f.op_code: f
        for f in await session.scalars(
            select(InspectionFinding).where(
                InspectionFinding.ro_id == ro.id, InspectionFinding.estimate_line_id.is_(None)
            )
        )
    }
    lines: list[EstimateLine] = []
    for spec in specs:
        op_code = spec["op_code"]
        item = menu_item(op_code) if spec.get("menu", True) else None
        parts = int(spec.get("parts_cents", item["parts_cents"] if item else 0))
        labor = int(spec.get("labor_cents", item["labor_cents"] if item else 0))
        finding = findings.get(op_code)
        tpl = explain_mod.template_for(op_code)
        description = (
            spec.get("description")
            or (item["description"] if item else None)
            or (tpl["customer_name"]["en"] if tpl else op_code)
        )
        line = EstimateLine(
            ro_id=ro.id,
            op_code=op_code,
            description=description,
            severity=_severity_for(finding, spec.get("severity")),
            is_asr=is_asr,
            parts_cents=parts,
            labor_cents=labor,
            tax_cents=tax_for(parts, labor) if (parts or labor) else 0,
            labor_hours=Decimal(str(spec.get("labor_hours", item["labor_hours"] if item else 0.5))),
            parts_in_stock=bool(spec.get("parts_in_stock", item["parts_in_stock"] if item else True)),
            parts_eta=spec.get("parts_eta"),
            menu_priced=item is not None and "parts_cents" not in spec,
            status="approved" if not is_asr else "draft",
            created_by=created_by,
        )
        session.add(line)
        await session.flush()
        if finding is not None:
            finding.estimate_line_id = line.id
        lines.append(line)
        await audit.record(
            session,
            ro_id=ro.id,
            actor_type="advisor" if created_by else "system",
            actor_id=created_by,
            action="estimate.line_created",
            details={"line_id": str(line.id), "op_code": op_code, "total_cents": line.total_cents, "is_asr": is_asr},
        )
    return lines


async def draft_cards(session: AsyncSession, ro: RepairOrder, lines: list[EstimateLine]) -> int:
    """Draft one customer card per ASR line through the policy gate. Returns count drafted."""
    count = 0
    for line in lines:
        if not line.is_asr:
            continue
        finding = await session.scalar(select(InspectionFinding).where(InspectionFinding.estimate_line_id == line.id))
        explanation_en = (finding.explanation_en if finding else None) or f"{line.description} is recommended."
        explanation_es = (finding.explanation_es if finding else None) or f"Se recomienda: {line.description}."
        spec_result = SpecResult(finding.spec_check) if finding else SpecResult.NO_SPEC
        text = messaging.estimate_text(
            explanation_en=explanation_en,
            explanation_es=explanation_es,
            total_cents=line.total_cents,
            approve_by=ro.approve_by_for_same_day,
            tz=ro.dealership.timezone,
        )
        msg = await messaging.draft_message(
            session,
            ro,
            kind=MessageKind.ESTIMATE,
            text=text,
            estimate_line_id=line.id,
            estimate=EstimateContext(
                total_cents=line.total_cents, severity=Severity(line.severity), spec_result=spec_result
            ),
        )
        if msg.status == "sent":
            line.status = "sent"
        count += 1
    return count


async def mark_sent(session: AsyncSession, line_id) -> None:
    """Called when the estimate card is delivered: the line becomes visible to the customer."""
    line = await session.get(EstimateLine, line_id)
    if line and line.status == "draft":
        line.status = "sent"
        await session.flush()
