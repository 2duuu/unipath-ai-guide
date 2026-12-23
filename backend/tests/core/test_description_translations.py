"""
University catalog descriptions in English and Romanian.

Contract (docs/decisions/0004-translated-university-descriptions.md):
- Romanian descriptions live in data/translations/university_descriptions.ro.json,
  keyed by stable university ID. Each entry stores the English text it was
  translated from ("source_en") and the Romanian text ("ro").
- description_translations(university_id, english) returns {"en": english, "ro": ...}
  only when the stored source matches the current English exactly; a stale or
  missing translation yields {"en": english} (the frontend then shows English).
- GET /api/universities keeps "description" (English) and adds
  "description_translations".
"""
import json
import sqlite3
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[2]
TRANSLATIONS = BACKEND / "data" / "translations" / "university_descriptions.ro.json"
CATALOG = BACKEND / "data" / "catalog.db"
CEDILLA = set("şţŞŢ")


def module():
    from app.catalog import descriptions
    return descriptions


def catalog_descriptions():
    # Read-only, so a missing catalog is an error and not a new, empty file.
    with sqlite3.connect(f"file:{CATALOG}?mode=ro", uri=True) as conn:
        rows = conn.execute("select id, description_en, description from universities").fetchall()
    return {uid: (en or plain or "") for uid, en, plain in rows}


def load_file():
    return json.loads(TRANSLATIONS.read_text(encoding="utf-8"))


def test_translation_file_is_valid_and_keyed_by_university_id():
    data = load_file()
    assert data, "no translations"
    for key, entry in data.items():
        assert key.isdigit(), key
        assert set(entry) == {"source_en", "ro"}, key
        assert entry["source_en"].strip() and entry["ro"].strip(), key


def test_every_catalog_description_has_a_current_romanian_translation():
    data = load_file()
    for uid, english in catalog_descriptions().items():
        if not english:
            continue
        entry = data.get(str(uid))
        assert entry, f"university {uid} has no Romanian description"
        assert entry["source_en"] == english, f"university {uid}: translation is stale"


def test_romanian_text_differs_from_english_and_uses_comma_below_letters():
    for key, entry in load_file().items():
        assert entry["ro"] != entry["source_en"], key
        assert not (CEDILLA & set(entry["ro"])), key


def test_translation_keeps_numbers_from_the_source():
    """Years and counts in the source (e.g. 1818, 43,000) must survive translation."""
    import re
    for key, entry in load_file().items():
        for number in re.findall(r"\d+", entry["source_en"].replace(",", "")):
            assert number in entry["ro"].replace(".", ""), (key, number)


def test_current_source_returns_both_languages():
    m = module()
    data = load_file()
    key, entry = next(iter(data.items()))
    assert m.description_translations(int(key), entry["source_en"]) == {"en": entry["source_en"], "ro": entry["ro"]}


def test_stale_translation_falls_back_to_english():
    m = module()
    key, entry = next(iter(load_file().items()))
    edited = entry["source_en"] + " Edited."
    assert m.description_translations(int(key), edited) == {"en": edited}


def test_unknown_university_or_empty_description():
    m = module()
    assert m.description_translations(999999, "Some text.") == {"en": "Some text."}
    assert m.description_translations(1, "") == {}


def test_universities_endpoint_includes_translations():
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from app.api.routes import universities

    class Uni:
        id = 1
        name = "Universitatea Politehnica din Bucuresti"
        name_en = None
        city = "Bucharest"
        country = "Romania"
        description = None
        tuition_annual_eur = None
        tuition_annual_ron = None
        acceptance_rate = None
        student_count = None
        founded_year = None
        type = "public"
        website = None
        national_rank = None

    entry = load_file()["1"]
    Uni.description_en = entry["source_en"]

    class Query:
        def __init__(self, items):
            self.items = items
        def filter(self, *a, **k):
            return self
        def all(self):
            return self.items
        def count(self):
            return len(self.items)

    class Session:
        def query(self, model):
            return Query([Uni()] if model.__name__ == "UniversityDB" else [])
        def close(self):
            pass

    app = FastAPI()
    app.include_router(universities.router)
    original = universities.SessionLocal
    universities.SessionLocal = Session
    try:
        body = TestClient(app).get("/api/universities").json()
    finally:
        universities.SessionLocal = original
    uni = body["universities"][0]
    assert uni["description"] == entry["source_en"]
    assert uni["description_translations"] == {"en": entry["source_en"], "ro": entry["ro"]}
