"""LLM settings, read from server-side environment variables only."""
import json
import logging
import os
from typing import Annotated, Any, Dict, List

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, StringConstraints, TypeAdapter, ValidationError

from app.core.packages import PackageTier

logger = logging.getLogger(__name__)

DEFAULT_MONTHLY_TOKENS = {
    PackageTier.FREE.value: 10_000,
    PackageTier.DECISION_CLARITY.value: 60_000,
    PackageTier.APPLICATION_PREP.value: 120_000,
    PackageTier.GUIDED_SUPPORT.value: 240_000,
}


def _json(value: Any) -> Any:
    def refuse(name: str):
        raise ValueError("not JSON")  # NaN and Infinity, which Python would accept
    return json.loads(value, parse_constant=refuse) if isinstance(value, str) else value


Filled = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class LLMBackup(BaseModel):
    """A service to ask when the ones before it cannot answer (docs/decisions/0035-switching-between-ai-services.md)."""
    service_name: Filled
    base_url: str = Field(pattern=r"^https?://[^\s/]+")
    model: Filled
    api_key: Filled = Field(repr=False)
    extra_body: Dict[str, Any] = Field(default_factory=dict)


class _BackupEntry(BaseModel):
    """A backup as it is written in LLM_BACKUPS, with the name of the variable that holds its key."""
    model_config = ConfigDict(extra="forbid")
    service_name: Any
    base_url: Any
    model: Any
    api_key_variable: Filled
    extra_body: Any = Field(default_factory=dict)


_BACKUP_ENTRIES = TypeAdapter(List[_BackupEntry])


def _backups(value: Any) -> Any:
    if not isinstance(value, str):
        return value
    return [
        {**entry.model_dump(exclude={"api_key_variable"}), "api_key": os.environ.get(entry.api_key_variable, "")}
        for entry in _BACKUP_ENTRIES.validate_python(_json(value))
    ]


class LLMSettings(BaseModel):
    enabled: bool = False
    base_url: str = Field("", pattern=r"^$|^https?://[^\s/]+")
    model: str = ""
    api_key: str = Field("", repr=False)
    timeout_seconds: float = Field(10, gt=0, allow_inf_nan=False)
    max_output_tokens: int = Field(1200, gt=0)
    max_retries: int = Field(1, ge=0, le=3)
    # More fields for each request, such as the one that stops a model from thinking first. A JSON object.
    extra_body: Annotated[Dict[str, Any], BeforeValidator(_json)] = Field(default_factory=dict)
    # Rephrasing in the CV has a switch of its own (docs/decisions/0031-rephrasing-with-ai-in-the-cv.md).
    rephrase_enabled: bool = False
    service_name: str = ""  # shown to the student, who has to know where the text goes
    # The next services, in order. Timeout, output and monthly limits are shared by all.
    backups: Annotated[List[LLMBackup], BeforeValidator(_backups)] = Field(default_factory=list)
    monthly_token_limits: Dict[str, int] = Field(default_factory=lambda: dict(DEFAULT_MONTHLY_TOKENS))

    @property
    def usable(self) -> bool:
        """True only when the feature is on and every connection setting is present."""
        return bool(self.enabled and self.base_url and self.model and self.api_key)

    @property
    def service_names(self) -> List[str]:
        """Every service that may get a text, in order and each once."""
        names = [self.service_name, *(backup.service_name for backup in self.backups)]
        return list(dict.fromkeys(name for name in names if name))

    @property
    def rephrase_wanted(self) -> bool:
        return bool(self.usable and self.rephrase_enabled and self.service_name)

    @property
    def rephrase_usable(self) -> bool:
        """Never in production: that needs a decision on consent for students under 18."""
        return self.rephrase_wanted and not _is_production()


def _is_production() -> bool:
    return os.getenv("APP_ENV", "").strip().lower() == "production"


def warn_if_rephrasing_is_blocked() -> None:
    if _is_production() and get_llm_settings().rephrase_wanted:
        logger.warning(
            "Rephrasing with AI stays off in production, see docs/decisions/0031-rephrasing-with-ai-in-the-cv.md"
        )


def get_llm_settings() -> LLMSettings:
    """Read settings from the environment. Invalid values turn the feature off."""
    values = {
        name: os.environ[f"LLM_{name.upper()}"].strip()
        for name in (
            "enabled", "base_url", "model", "api_key",
            "timeout_seconds", "max_output_tokens", "max_retries",
            "rephrase_enabled", "service_name", "extra_body", "backups",
        )
        if os.environ.get(f"LLM_{name.upper()}", "").strip()
    }
    limits = {
        tier: os.environ.get(f"LLM_MONTHLY_TOKENS_{tier.upper()}", "").strip() or default
        for tier, default in DEFAULT_MONTHLY_TOKENS.items()
    }
    try:
        return LLMSettings(**values, monthly_token_limits=limits)
    except ValidationError as error:
        # Name the settings only: values may contain the API key.
        names = sorted({str(item["loc"][0]) for item in error.errors()})
        logger.error("Invalid LLM settings (%s); LLM features are disabled", ", ".join(names))
        return LLMSettings()
