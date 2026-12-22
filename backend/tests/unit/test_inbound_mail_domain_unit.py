import pytest

from app.domain.inbound_mail import InboundMailDelivery, resolve_routing_status


@pytest.mark.parametrize("decisions,expected", [
    ([], "unassigned"), (["pending"], "unassigned"),
    (["spam", "pending"], "unassigned"), (["spam", "spam"], "spam"),
])
def test_spam_requires_nonempty_unanimous_electorate(decisions, expected):
    assert resolve_routing_status(offer_id=None, decisions=decisions) == expected


def test_assignment_wins_over_old_spam_votes():
    assert resolve_routing_status(offer_id=42, decisions=["spam", "spam"]) == "assigned"


def test_unknown_decision_is_not_silently_counted_as_spam():
    with pytest.raises(ValueError):
        resolve_routing_status(offer_id=None, decisions=["unknown"])


@pytest.mark.parametrize("overrides", [{"uidvalidity": 0}, {"imap_uid": -1},
                                       {"folder": " "}, {"mailbox_key": ""}, {"raw_mime": b""}])
def test_invalid_delivery_identity_rejected(overrides):
    values = dict(mailbox_key="service", folder="INBOX", uidvalidity=1, imap_uid=1,
                  sender_email="company@example.test", subject="КП", raw_mime=b"Subject: KP\r\n\r\nBody")
    with pytest.raises(ValueError):
        InboundMailDelivery(**(values | overrides))
