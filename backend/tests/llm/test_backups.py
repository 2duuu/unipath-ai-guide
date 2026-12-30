"""LLM_BACKUPS: the next AI services, from the environment ("Settings" in docs/decisions/0035-switching-between-ai-services.md). No service is called."""
import json

import pytest

from app.llm.config import get_llm_settings
from app.llm.provider import OpenAICompatibleProvider
from app.llm.service import get_llm_provider
from tests.core.test_applications import SHORT
from tests.llm.test_rephrase import ENVIRONMENT, environment  # noqa: F401 (a fixture)

KEYS = {"ZZ_KEY_VARIABLE": "zz-second-key", "ZZ_OTHER_VARIABLE": "zz-third-key"}
GROQ = {"service_name": "Groq", "base_url": "https://zztwo.example.test/v1", "model": "zz-model-2", "api_key_variable": "ZZ_KEY_VARIABLE"}
OTHER = {**GROQ, "model": "zz-model-3", "extra_body": {"reasoning_effort": "none"}}


@pytest.fixture
def backups(environment, monkeypatch):  # noqa: F811
    """The settings with this list, or with this text."""
    def read(value, **changes):
        text = value if isinstance(value, str) else json.dumps(value)
        for name in KEYS:
            monkeypatch.delenv(name, raising=False)
        values = {**ENVIRONMENT, **KEYS, "LLM_BACKUPS": text, **changes}
        return environment({name: each for name, each in values.items() if each is not None})
    return read


def test_the_backups_are_read_in_order_with_the_key_of_their_variable(backups):
    from app.llm.config import LLMBackup

    third = {**OTHER, "service_name": "Synthetic Third", "api_key_variable": "ZZ_OTHER_VARIABLE"}
    settings = backups([GROQ, OTHER, third])
    assert settings.usable and settings.rephrase_usable
    assert all(isinstance(each, LLMBackup) for each in settings.backups)
    assert [(each.service_name, each.base_url, each.model, each.api_key, each.extra_body) for each in settings.backups] == [
        ("Groq", GROQ["base_url"], "zz-model-2", "zz-second-key", {}),
        ("Groq", GROQ["base_url"], "zz-model-3", "zz-second-key", {"reasoning_effort": "none"}),
        ("Synthetic Third", GROQ["base_url"], "zz-model-3", "zz-third-key", {"reasoning_effort": "none"}),
    ]
    assert settings.service_names == ["Cloudflare", "Groq", "Synthetic Third"]


def test_no_key_is_in_the_text_of_the_settings(backups):
    settings = backups([GROQ, OTHER])
    assert [each.api_key for each in settings.backups] == ["zz-second-key"] * 2
    for shown in (settings, settings.backups, *settings.backups):
        assert "zz-second-key" not in f"{shown!r} {shown!s}"


@pytest.mark.parametrize("value", [None, "", "  ", "[]"])
def test_without_backups_there_is_one_service_and_the_plain_provider(backups, value):
    settings = backups([], LLM_BACKUPS=value)
    assert (settings.usable, settings.backups, settings.service_names) == (True, [], ["Cloudflare"])
    assert isinstance(get_llm_provider(settings), OpenAICompatibleProvider)


def test_names_are_there_once_and_never_empty(backups):
    assert backups([OTHER, {**GROQ, "service_name": "Cloudflare"}]).service_names == ["Cloudflare", "Groq"]
    unnamed = backups([GROQ], LLM_SERVICE_NAME=None)
    assert unnamed.service_names == ["Groq"]
    assert (unnamed.usable, unnamed.rephrase_usable) == (True, False), "the student could not know every service"
    assert backups([], LLM_SERVICE_NAME=None).service_names == []


def test_with_backups_the_provider_switches(backups):
    from app.llm.switching import SwitchingProvider

    assert isinstance(get_llm_provider(backups([GROQ])), SwitchingProvider)


@pytest.mark.parametrize("change", [{"LLM_ENABLED": "false"}, {"LLM_API_KEY": None}, {"LLM_MODEL": None}, {"LLM_BASE_URL": None}], **SHORT)
def test_backups_do_not_replace_the_first_service(backups, change):
    settings = backups([GROQ], **change)
    assert (settings.usable, settings.rephrase_usable, get_llm_provider(settings)) == (False, False, None)


def test_backups_do_not_turn_rephrasing_on_in_production(backups):
    settings = backups([GROQ], APP_ENV="production")
    assert (settings.service_names, settings.usable, settings.rephrase_usable) == (["Cloudflare", "Groq"], True, False)


def _without(name):
    return {key: value for key, value in GROQ.items() if key != name}


@pytest.mark.parametrize("value", [
    "zz", "[", "null", "5", '"zz"', "{}", json.dumps(GROQ), '["zz"]', "[null]", "[[]]", f"{json.dumps([GROQ])} zz", "[NaN]",
    *([_without(name)] for name in GROQ), *([{**GROQ, name: empty}] for name in GROQ for empty in ("", "  ", None, 5)),
    *([{**GROQ, "base_url": address}] for address in ("zz", "zztwo.example.test/v1", "ftp://zztwo.example.test/v1", "https://")),
    *([{**GROQ, "extra_body": body}] for body in ([], ["zz"], "zz", 5, None)), json.dumps([GROQ])[:-2] + ', "extra_body": {"zz": NaN}}]',
    [{**GROQ, "zzextra": "zz"}], [{**GROQ, "api_key": "zz-second-key"}], [{**GROQ, "timeout_seconds": 5}], [{**GROQ, "api_key_variable": "ZZ_NOT_SET"}],
    [GROQ, _without("model")],
], **SHORT)
def test_an_invalid_list_turns_the_ai_off_and_no_value_is_logged(backups, caplog, value):
    _assert_off(backups(value), caplog)


@pytest.mark.parametrize("key", [None, "", "  "])
def test_an_empty_key_variable_turns_the_ai_off(backups, caplog, key):
    _assert_off(backups([OTHER, GROQ], ZZ_KEY_VARIABLE=key), caplog)


def _assert_off(settings, caplog):
    assert (settings.usable, settings.rephrase_usable, get_llm_provider(settings)) == (False, False, None)
    assert "backups" in caplog.text
    assert "zz" not in caplog.text.lower() and ENVIRONMENT["LLM_API_KEY"] not in caplog.text
    assert get_llm_settings().usable is False
