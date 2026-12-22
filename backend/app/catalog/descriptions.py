"""
University descriptions in English and Romanian.

The catalog stores one English description per university. Romanian versions
live in data/translations/university_descriptions.ro.json, keyed by the stable
university ID, together with the English text each was translated from. A
translation is used only while that source still matches the catalog exactly,
so an edited description falls back to English until it is translated again.
Decision: docs/decisions/0004-translated-university-descriptions.md
"""
import json
from functools import lru_cache
from pathlib import Path
from typing import Dict

TRANSLATIONS_FILE = Path(__file__).resolve().parents[2] / "data" / "translations" / "university_descriptions.ro.json"


@lru_cache(maxsize=1)
def _romanian() -> Dict[str, Dict[str, str]]:
    try:
        return json.loads(TRANSLATIONS_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        # Missing or unreadable file: descriptions stay in English.
        return {}


def description_translations(university_id: int, english: str) -> Dict[str, str]:
    """{"en": english, "ro": ...} when a current translation exists, else {"en": english}."""
    if not english:
        return {}
    result = {"en": english}
    entry = _romanian().get(str(university_id))
    if entry and entry.get("source_en") == english and entry.get("ro"):
        result["ro"] = entry["ro"]
    return result
