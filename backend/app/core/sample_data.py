"""The switches for invented data. Each kind has its own, and none can be on in production."""
import os


def sample_is_on(setting: str) -> bool:
    """RuntimeError if the setting is misused, which must stop the start."""
    value = os.getenv(setting, "").strip().lower()
    if value in ("", "false"):
        return False
    if value != "true":
        raise RuntimeError(f"{setting} must be true or false")
    if os.getenv("APP_ENV", "").strip().lower() == "production":
        raise RuntimeError(f"{setting} must be off in production, because its values are invented")
    return True
