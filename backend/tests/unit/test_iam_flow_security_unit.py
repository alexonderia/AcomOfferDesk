from __future__ import annotations

import pytest

from app.core.iam_flow import sanitize_next_path


@pytest.mark.parametrize(
    "next_path",
    [
        "https://evil.example",
        "//evil.example",
        "/\\evil.example",
        "/%5Cevil.example",
        "/%255Cevil.example",
        "/%2F%2Fevil.example",
        "/%252F%252Fevil.example",
        "javascript:alert(1)",
    ],
)
def test_sanitize_next_path_rejects_external_and_backslash_redirects(next_path: str) -> None:
    assert sanitize_next_path(next_path) == "/"


def test_sanitize_next_path_keeps_local_application_path() -> None:
    assert sanitize_next_path("/requests/123?tab=offers") == "/requests/123?tab=offers"


@pytest.mark.parametrize('missing_claim', ['iat', 'exp'])
def test_signed_flow_requires_issued_at_and_expiration(missing_claim, monkeypatch):
    import jwt
    from app.core.config import settings
    from app.core.iam_flow import create_iam_flow, decode_iam_flow
    from app.domain.exceptions import Unauthorized

    monkeypatch.setattr(settings, 'refresh_token_secret', 'flow-test-secret-' + 'x' * 32)
    flow = create_iam_flow('/requests')
    claims = jwt.decode(flow.cookie_token, options={'verify_signature': False})
    claims.pop(missing_claim)
    invalid = jwt.encode(claims, settings.resolved_refresh_token_secret, algorithm='HS256')
    with pytest.raises(Unauthorized):
        decode_iam_flow(invalid)
