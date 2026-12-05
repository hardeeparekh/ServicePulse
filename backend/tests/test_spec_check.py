from app.domain.spec_check import Severity, SpecResult, Urgency, check


def test_worn_pad_marked_red_passes_and_is_urgent():
    r = check("BRK-PAD-FRT", Severity.RED, 2.5)
    assert r.result is SpecResult.PASS
    assert r.urgency is Urgency.NOW


def test_healthy_pad_marked_red_is_a_mismatch():
    r = check("BRK-PAD-FRT", Severity.RED, 6.0)
    assert r.result is SpecResult.MISMATCH
    assert r.expected_severity is Severity.GREEN
    assert "6" in r.reason


def test_caution_band_expects_yellow():
    r = check("BRK-PAD-FRT", Severity.YELLOW, 3.5)
    assert r.result is SpecResult.PASS
    assert r.urgency is Urgency.SOON


def test_optimistic_green_on_worn_item_is_caught():
    r = check("TIRE-TREAD", Severity.GREEN, 2.0)
    assert r.result is SpecResult.MISMATCH
    assert r.expected_severity is Severity.SAFETY


def test_max_direction_item():
    r = check("BRAKE-FLUID-H2O", Severity.RED, 3.5)
    assert r.result is SpecResult.PASS
    r = check("BRAKE-FLUID-H2O", Severity.GREEN, 1.0)
    assert r.result is SpecResult.PASS


def test_condition_only_item_uses_tech_colour():
    r = check("WIPER-FRT", Severity.YELLOW, None)
    assert r.result is SpecResult.NO_SPEC
    assert r.urgency is Urgency.SOON


def test_numeric_item_without_reading_is_held():
    r = check("BRK-PAD-RR", Severity.RED, None)
    assert r.result is SpecResult.MISMATCH
    assert "needs a measurement" in r.reason
