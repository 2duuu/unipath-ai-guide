"""LLM settings, read from server-side environment variables only."""
import json
import logging
import os
from typing import Annotated, Any, Dict

from pydantic import BaseModel, BeforeValidator, Field, ValidationError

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
    monthly_token_limits: Dict[str, int] = Field(default_factory=lambda: dict(DEFAULT_MONTHLY_TOKENS))

    @property
    def usable(self) -> bool:
        """True only when the feature is on and every connection setting is present."""
        return bool(self.enabled and self.base_url and self.model and self.api_key)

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
            "rephrase_enabled", "service_name", "extra_body",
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
