"""LLM settings come from the environment, and the feature is off unless fully configured."""
import os

import pytest

from app.llm.config import get_llm_settings
from app.llm.provider import OpenAICompatibleProvider
from app.llm.service import get_llm_provider

COMPLETE = {
    "LLM_ENABLED": "true",
    "LLM_BASE_URL": "https://llm.example.test/v1",
    "LLM_MODEL": "synthetic-model",
    "LLM_API_KEY": "synthetic-key",
}


@pytest.fixture
def settings_from(monkeypatch):
    for name in list(os.environ):
        if name.startswith("LLM_"):
            monkeypatch.delenv(name)

    def read(environment):
        for name, value in environment.items():
            monkeypatch.setenv(name, value)
        return get_llm_settings()

    return read


def test_defaults_are_off_and_bounded(settings_from):
    settings = settings_from({})
    assert settings.enabled is False
    assert (settings.timeout_seconds, settings.max_output_tokens, settings.max_retries) == (10, 1200, 1)
    # The free package too: docs/decisions/0040-two-packages.md
    assert settings.monthly_token_limits == {
        "free": 10_000, "application_prep": 120_000, "guided_support": 240_000}


def test_every_variable_is_read(settings_from):
    settings = settings_from({
        **COMPLETE,
        "LLM_TIMEOUT_SECONDS": "7",
        "LLM_MAX_OUTPUT_TOKENS": "900",
        "LLM_MAX_RETRIES": "3",
        "LLM_MONTHLY_TOKENS_FREE": "777",
        "LLM_MONTHLY_TOKENS_APPLICATION_PREP": "1111",
        "LLM_MONTHLY_TOKENS_GUIDED_SUPPORT": "2222",
    })
    assert settings.enabled is True
    assert (settings.base_url, settings.model) == (COMPLETE["LLM_BASE_URL"], COMPLETE["LLM_MODEL"])
    assert (settings.timeout_seconds, settings.max_output_tokens, settings.max_retries) == (7, 900, 3)
    assert settings.monthly_token_limits["free"] == 777
    assert settings.monthly_token_limits["application_prep"] == 1111
    assert settings.monthly_token_limits["guided_support"] == 2222


@pytest.mark.parametrize("value", ["1111", "many"])
def test_the_setting_of_the_package_that_is_gone_is_ignored(settings_from, value):
    """A server that still has it keeps working."""
    settings = settings_from({**COMPLETE, "LLM_MONTHLY_TOKENS_DECISION_CLARITY": value})
    assert set(settings.monthly_token_limits) == {"free", "application_prep", "guided_support"}
    assert isinstance(get_llm_provider(settings), OpenAICompatibleProvider)


def test_complete_configuration_creates_the_provider(settings_from):
    assert isinstance(get_llm_provider(settings_from(COMPLETE)), OpenAICompatibleProvider)


@pytest.mark.parametrize("change", [
    {"LLM_ENABLED": "false"},
    {"LLM_BASE_URL": ""},
    {"LLM_MODEL": ""},
    {"LLM_API_KEY": ""},
], ids=lambda change: next(iter(change)))
def test_disabled_or_incomplete_configuration_has_no_provider(settings_from, change):
    assert get_llm_provider(settings_from({**COMPLETE, **change})) is None


@pytest.mark.parametrize("missing", list(COMPLETE))
def test_an_unset_variable_means_no_provider(settings_from, missing):
    environment = {name: value for name, value in COMPLETE.items() if name != missing}
    assert get_llm_provider(settings_from(environment)) is None


@pytest.mark.parametrize("name, value", [
    ("LLM_TIMEOUT_SECONDS", "inf"),
    ("LLM_TIMEOUT_SECONDS", "nan"),
    ("LLM_TIMEOUT_SECONDS", "0"),
    ("LLM_MAX_RETRIES", "many"),
    ("LLM_MONTHLY_TOKENS_APPLICATION_PREP", "many"),
    ("LLM_BASE_URL", "not a url"),
    ("LLM_BASE_URL", "llm.example.test/v1"),
    ("LLM_BASE_URL", "ftp://llm.example.test/v1"),
    ("LLM_BASE_URL", "https://"),
])
def test_invalid_value_disables_the_feature_without_logging_the_key(settings_from, caplog, name, value):
    assert get_llm_provider(settings_from({**COMPLETE, name: value})) is None
    assert COMPLETE["LLM_API_KEY"] not in caplog.text


def test_a_local_http_server_is_allowed(settings_from):
    settings = settings_from({**COMPLETE, "LLM_BASE_URL": "http://localhost:8000/v1"})
    assert isinstance(get_llm_provider(settings), OpenAICompatibleProvider)
