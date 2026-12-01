from datetime import UTC, datetime, timedelta
from decimal import Decimal
from urllib.parse import parse_qs, urlparse

import pytest

from app.application.exports import safe_cell
from app.application.messaging import build_ics, customer_to_business_link
from app.domain.appointments import (
    Appointment,
    AppointmentSource,
    AppointmentStatus,
    allowed_transitions,
    ensure_transition,
    generate_booking_code,
)
from app.domain.catalog import Service
from app.domain.customers import normalize_phone
from app.domain.errors import InvalidTransitionError, ValidationError
from app.domain.payments import Payment, PaymentMethod, PaymentStatus
from app.domain.settings import BusinessSettings
from app.domain.users import Role, User, validate_password_strength
from app.infrastructure.security.crypto import Argon2PasswordHasher, HmacTokenService


@pytest.mark.parametrize(
    "raw",
    [
        "+54 9 381 522-4292",
        "0381 15 522 4292",
        "381 5224292",
        "5493815224292",
        "(0381) 15-522-4292",
        "+5493815224292",
        "3815224292",
    ],
)
def test_phone_normalization_variants(raw: str) -> None:
    assert normalize_phone(raw) == "+5493815224292"


def test_phone_buenos_aires_two_digit_area() -> None:
    assert normalize_phone("011 15 4444 5555") == "+5491144445555"


def test_international_phone_kept() -> None:
    assert normalize_phone("+34 600 123 456") == "+34600123456"


@pytest.mark.parametrize("raw", ["", "123", "abc", "381 52"])
def test_invalid_phones(raw: str) -> None:
    with pytest.raises(ValidationError):
        normalize_phone(raw)


def test_valid_transitions() -> None:
    ensure_transition(AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED)
    ensure_transition(AppointmentStatus.CONFIRMED, AppointmentStatus.IN_PROGRESS)
    ensure_transition(AppointmentStatus.IN_PROGRESS, AppointmentStatus.COMPLETED)
    ensure_transition(AppointmentStatus.CONFIRMED, AppointmentStatus.NO_SHOW)


@pytest.mark.parametrize(
    ("src", "dst"),
    [
        (AppointmentStatus.PENDING, AppointmentStatus.COMPLETED),
        (AppointmentStatus.CANCELLED, AppointmentStatus.CONFIRMED),
        (AppointmentStatus.COMPLETED, AppointmentStatus.CANCELLED),
        (AppointmentStatus.NO_SHOW, AppointmentStatus.CONFIRMED),
        (AppointmentStatus.IN_PROGRESS, AppointmentStatus.CANCELLED),
    ],
)
def test_invalid_transitions(src: AppointmentStatus, dst: AppointmentStatus) -> None:
    with pytest.raises(InvalidTransitionError):
        ensure_transition(src, dst)


def test_terminal_states_have_no_transitions() -> None:
    for s in (AppointmentStatus.COMPLETED, AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW):
        assert allowed_transitions(s) == frozenset()


def test_booking_code_format_and_randomness() -> None:
    codes = {generate_booking_code() for _ in range(500)}
    assert len(codes) == 500
    assert all(c.startswith("RN-") and len(c) == 9 for c in codes)


def _service(**kw) -> Service:  # type: ignore[no-untyped-def]
    base = {
        "id": 1,
        "slug": "x",
        "name": "X",
        "description": "",
        "category_id": None,
        "duration_minutes": 60,
        "price": Decimal("100"),
        "buffer_minutes": 0,
        "image_url": None,
        "active": True,
        "online_booking": True,
        "display_order": 0,
    }
    base.update(kw)
    return Service(**base)


def test_incomplete_services_are_not_bookable() -> None:
    assert _service().is_bookable_online
    assert not _service(price=None).is_bookable_online
    assert not _service(duration_minutes=None).is_bookable_online
    assert not _service(active=False).is_bookable_online
    assert not _service(online_booking=False).is_bookable_online
    assert _service(price=None).missing_configuration == ["precio"]


def test_payment_validation() -> None:
    p = Payment(None, 1, Decimal("1500.5"), PaymentMethod.CASH, PaymentStatus.PAID, datetime.now(UTC), None, None)
    assert p.amount == Decimal("1500.50")
    with pytest.raises(ValidationError):
        Payment(None, 1, Decimal("0"), PaymentMethod.CASH, PaymentStatus.PENDING, None, None, None)
    with pytest.raises(ValidationError):
        Payment(None, 1, Decimal("10.123"), PaymentMethod.CASH, PaymentStatus.PENDING, None, None, None)
    with pytest.raises(ValidationError):
        Payment(None, 1, Decimal("10"), PaymentMethod.CASH, PaymentStatus.PAID, None, None, None)


def test_user_lockout_after_failed_logins() -> None:
    now = datetime.now(UTC)
    u = User(1, "a@b.c", "A", Role.STAFF, "h")
    for _ in range(5):
        u.register_failed_login(now)
    assert u.is_locked(now)
    assert not u.is_locked(now + timedelta(minutes=16))
    assert u.has_role(Role.STAFF) and not u.has_role(Role.ADMIN)


def test_password_strength() -> None:
    validate_password_strength("Recuperar2030!")
    for weak in ("corta1", "solamenteletras", "1234567890123"):
        with pytest.raises(ValidationError):
            validate_password_strength(weak)


def test_argon2id_hashing() -> None:
    h = Argon2PasswordHasher()
    digest = h.hash("Recuperar2030!")
    assert digest.startswith("$argon2id$")
    assert h.verify(digest, "Recuperar2030!")
    assert not h.verify(digest, "otra")
    assert not h.verify("no-es-un-hash", "x")


def test_tokens_are_unpredictable_and_peppered() -> None:
    a, b = HmacTokenService("pepper-uno-0123456789"), HmacTokenService("pepper-dos-0123456789")
    t1, t2 = a.generate(), a.generate()
    assert t1 != t2 and len(t1) >= 43
    assert a.digest(t1) == a.digest(t1)
    assert a.digest(t1) != b.digest(t1)


def _appointment() -> Appointment:
    start = datetime(2030, 3, 4, 13, 0, tzinfo=UTC)  # 10:00 en Tucumán
    return Appointment(
        1,
        "RN-ABC234",
        1,
        1,
        start,
        start + timedelta(hours=1),
        0,
        AppointmentStatus.CONFIRMED,
        AppointmentSource.ONLINE,
        "Masajes",
        60,
        Decimal("100"),
    )


def test_whatsapp_link_is_encoded() -> None:
    url = customer_to_business_link(_appointment(), BusinessSettings())
    parsed = urlparse(url)
    assert parsed.netloc == "wa.me" and parsed.path == "/5493815224292"
    text = parse_qs(parsed.query)["text"][0]
    assert text == (
        "¡Hola, REINITIUM! Reservé un turno para Masajes el día 04/03/2030 a las 10:00. "
        "Mi código de reserva es RN-ABC234."
    )
    assert " " not in parsed.query


def test_ics_file() -> None:
    ics = build_ics(_appointment(), BusinessSettings(), now=datetime(2030, 1, 1, tzinfo=UTC), domain="ejemplo.com")
    assert "DTSTART:20300304T130000Z" in ics and "UID:RN-ABC234@ejemplo.com" in ics
    assert "San Martín 56\\, primer piso" in ics
    assert ics.endswith("END:VCALENDAR\r\n")


@pytest.mark.parametrize("value", ["=SUM(A1)", "+1", "-1", "@cmd"])
def test_csv_formula_injection_is_neutralized(value: str) -> None:
    assert safe_cell(value).startswith("'")
    assert safe_cell("Juan") == "Juan"
