# 0004: University descriptions in English and Romanian

- Status: accepted
- Date: 2026-12-22
- Follows: 0001, 0002, 0003

## Context

The universities page shows a short description per university from the catalog
database (`universities.description_en`, else `description`). Every description is
English. The database file is tracked in git and is rewritten by local runs, so a
schema change or new column was avoided.

## Decision

- Romanian descriptions live in
  `backend/data/translations/university_descriptions.ro.json`, keyed by the stable
  university ID. Each entry stores `source_en` (the English text it was translated
  from) and `ro`. The file is plain JSON so translations can be reviewed in a diff.
- `app/catalog/descriptions.py` returns `{"en": ..., "ro": ...}` only while
  `source_en` matches the current catalog text exactly. If a description is edited,
  the old translation is ignored and English is shown until it is translated again;
  `tests/core/test_description_translations.py` fails so the gap is noticed.
- `GET /api/universities` keeps `description` (English) and adds
  `description_translations`. The universities page shows the entry for the current
  language and falls back to `description`; switching language needs no new request
  (same pattern as 0003).
- The translations are faithful: they keep each source's claims, acronyms and numbers
  (a test checks years and counts survive). Translating does not verify anything.

## Known data issues (not fixed here; owner: backend / catalog data)

- The descriptions carry no source, retrieval date or academic year, and several make
  evaluative or factual claims that CLAUDE.md requires to be sourced, for example
  "world-class", "Olympics-level training facilities", "highly selective admission",
  "43,000+ students" and founding years. They should be verified against official
  sources or replaced with neutral, sourced text; the Romanian file must then be
  updated (the stale check enforces this).
- Catalog entry 89, "Test Monolingual University", is a test fixture in the catalog
  database the app serves, so it appears on the universities page. CLAUDE.md says
  fixtures must never appear as real data.
- University names are stored without diacritics (for example "Universitatea Tehnica
  din Cluj-Napoca") and are shown as stored in both languages.
