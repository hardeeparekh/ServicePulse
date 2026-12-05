"""MPI findings: transcript -> explanation + spec check -> stored finding.

No customer message is created here. The card is drafted only when the
advisor's estimate exists (estimate_service), because the MPI carries no price.
"""

from __future__ import annotations

import logging
from decimal import Decimal
from pathlib import Path
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.spec_check import Severity
from app.domain.spec_check import check as spec_check
from app.intel.explain import explain
from app.intel.llm import LLM, LLMError
from app.intel.transcribe import Transcriber
from app.models import InspectionFinding, RepairOrder
from app.services import audit

log = logging.getLogger(__name__)


def _dec(v: float | None) -> Decimal | None:
    return Decimal(str(v)) if v is not None else None


async def _transcript(payload: dict[str, Any], transcriber: Transcriber | None) -> str:
    if payload.get("transcript"):
        return str(payload["transcript"])
    if payload.get("audio_url") and transcriber and transcriber.available:
        return await transcriber.transcribe(Path(payload["audio_url"]))
    return ""


async def record_findings(
    session: AsyncSession,
    ro: RepairOrder,
    findings: list[dict[str, Any]],
    *,
    llm: LLM,
    transcriber: Transcriber | None,
) -> list[InspectionFinding]:
    """Per finding: {op_code, tech_severity, transcript?, reading?, clip_url?, audio_url?}."""
    rows: list[InspectionFinding] = []
    for payload in findings:
        op_code = str(payload["op_code"])
        severity = Severity(payload.get("tech_severity", "yellow"))
        transcript = await _transcript(payload, transcriber)
        reading = payload.get("reading")

        row = InspectionFinding(
            ro_id=ro.id,
            op_code=op_code,
            tech_severity=severity.value,
            transcript=transcript or None,
            clip_url=payload.get("clip_url"),
            reading=_dec(reading),
        )
        try:
            result, sc = await explain(
                llm, op_code=op_code, transcript=transcript, tech_severity=severity, reading=reading
            )
            row.reading = _dec(result.reading)
            row.reading_unit = result.unit
            row.spec_limit = _dec(sc.limit)
            row.spec_check = sc.result.value
            row.explanation_en = result.explanation_en
            row.explanation_es = result.explanation_es
            row.model_version = llm.name
        except LLMError as exc:
            sc = spec_check(op_code, severity, reading)
            row.spec_limit = _dec(sc.limit)
            row.reading_unit = sc.unit
            row.spec_check = sc.result.value
            log.warning("explain failed for %s on RO %s: %s", op_code, ro.ro_number, exc)
            await audit.record(
                session,
                ro_id=ro.id,
                actor_type="system",
                action="system.explain_failed",
                details={"op_code": op_code, "error": str(exc)},
            )
        session.add(row)
        await session.flush()
        rows.append(row)
        await audit.record(
            session,
            ro_id=ro.id,
            actor_type="technician",
            action="mpi.finding_recorded",
            details={
                "finding_id": str(row.id),
                "op_code": op_code,
                "tech_severity": severity.value,
                "reading": reading,
                "spec_check": row.spec_check,
            },
        )
    return rows
