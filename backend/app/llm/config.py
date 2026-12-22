"""LLM settings, read from server-side environment variables only."""
import logging
import os
from typing import Dict

from pydantic import BaseModel, Field, ValidationError

from app.core.packages import PackageTier

logger = logging.getLogger(__name__)

DEFAULT_MONTHLY_TOKENS = {
    PackageTier.FREE.value: 0,
    PackageTier.DECISION_CLARITY.value: 60_000,
    PackageTier.APPLICATION_PREP.value: 120_000,
    PackageTier.GUIDED_SUPPORT.value: 240_000,
}


class LLMSettings(BaseModel):
    enabled: bool = False
    base_url: str = ""
    model: str = ""
    api_key: str = Field("", repr=False)
    # Two attempts of 10 seconds stay below the frontend's 30-second limit.
    timeout_seconds: float = Field(10, gt=0)
    max_output_tokens: int = Field(1200, gt=0)
    max_retries: int = Field(1, ge=0, le=3)
    monthly_token_limits: Dict[str, int] = Field(default_factory=lambda: dict(DEFAULT_MONTHLY_TOKENS))

    @property
    def usable(self) -> bool:
        """True only when the feature is on and every connection setting is present."""
        return bool(self.enabled and self.base_url and self.model and self.api_key)


def get_llm_settings() -> LLMSettings:
    """Read settings from the environment. Invalid values turn the feature off."""
    values = {
        name: os.environ[f"LLM_{name.upper()}"].strip()
        for name in (
            "enabled", "base_url", "model", "api_key",
            "timeout_seconds", "max_output_tokens", "max_retries",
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
