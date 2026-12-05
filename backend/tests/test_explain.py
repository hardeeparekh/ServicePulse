import pytest

from app.domain.spec_check import Severity, SpecResult, Urgency
from app.intel.explain import ExplainResult, explain, extract_reading
from app.intel.llm import LLMError, build_llm


@pytest.fixture
def llm():
    return build_llm(api_key=None)  # offline templates


def test_extract_reading_handles_common_phrasings():
    assert extract_reading("front pads at 3 millimeters, rotors fine") == 3.0
    assert extract_reading("tread is 4/32 all round") == 4.0
    assert extract_reading("filters dirty, recommend replace") is None


async def test_worn_pads_card_is_bilingual_and_number_safe(llm):
    result, sc = await explain(
        llm,
        op_code="BRK-PAD-FRT",
        transcript="front pads measuring 3 millimeters, recommend replace",
        tech_severity=Severity.RED,
    )
    assert sc.result is SpecResult.PASS
    assert result.urgency is Urgency.NOW
    assert "3 mm" in result.explanation_en and "3 mm" in result.explanation_es
    assert "$" not in result.explanation_en


async def test_mismatch_still_explains_but_flags(llm):
    result, sc = await explain(
        llm, op_code="BRK-PAD-FRT", transcript="pads at 6 mm, marking red to be safe", tech_severity=Severity.RED
    )
    assert sc.result is SpecResult.MISMATCH
    assert result.urgency is Urgency.MONITOR  # the table, not the tech, sets urgency


async def test_unknown_op_code_raises(llm):
    with pytest.raises(LLMError):
        await explain(llm, op_code="NOPE", transcript="x", tech_severity=Severity.GREEN)


class _ChattyLLM:
    """Simulates a model that smuggles a price into the explanation."""

    name = "chatty"

    async def complete_json(self, *, system, user, schema):
        return ExplainResult(
            reading=3.0,
            unit="mm",
            urgency=Urgency.NOW,
            explanation_en="Pads at 3 mm, limit 3 mm. Only $199 today.",
            explanation_es="Pastillas a 3 mm, límite 3 mm.",
        )


async def test_number_audit_rejects_invented_numbers():
    with pytest.raises(LLMError):
        await explain(_ChattyLLM(), op_code="BRK-PAD-FRT", transcript="pads 3 mm", tech_severity=Severity.RED)
