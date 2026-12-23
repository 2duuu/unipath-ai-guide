"""Responses tied to a quiz profile must never be cached (docs/decisions/0007)."""
from tests.core.quiz_profile_tokens import profile_headers
from tests.core.test_quiz_profile_tokens import (  # noqa: F401 (client is a fixture)
    _profile,
    _quick_quiz,
    _send,
    client,
    each_request,
)


def _assert_not_cacheable(response, status):
    assert response.status_code == status
    assert response.headers.get("Cache-Control") == "no-store"


@each_request
def test_profile_responses_are_not_cacheable(client, path):  # noqa: F811
    _assert_not_cacheable(_send(client, path, headers=profile_headers(_profile("stem"))), 200)
    _assert_not_cacheable(_send(client, path), 403)
    _assert_not_cacheable(_send(client, path, headers=profile_headers(999_999)), 404)


def test_the_response_with_the_token_is_not_cacheable(client):  # noqa: F811
    token = _quick_quiz(client)["profile_token"]
    assert token
    response = client.post("/api/submit/initial", json={"answers": []})
    _assert_not_cacheable(response, 200)
