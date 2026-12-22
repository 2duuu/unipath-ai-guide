# 0003: Match explanations in English and Romanian

- Status: accepted
- Date: 2026-12-22
- Follows: 0001-configurable-language.md, 0002-translated-quiz-questions.md

## Context

The "Why this match" text was assembled in English inside the matching engines
(`app/matching/engine.py`, `app/matching/refined_engine.py`). It is also stored with
saved results, printed in the PDF report and checked by existing tests.

## Decision

- The engines record reasons as codes with parameters (for example
  `("strong_programs", {"fields": ["engineering"]})`). `app/matching/explanations.py`
  renders them. `Explanation` is a `str` whose value is the English text, exactly as
  before (pinned by tests, including a characterization case recorded from the engine
  before the change), so `reasoning`, stored results and the PDF are unchanged.
- Each serialized match carries `reasoning_translations: {"en": ..., "ro": ...}`. The
  frontend shows the entry for the current language and falls back to `reasoning`.
  Because both languages arrive with the results, switching language on the results
  page needs no new request; re-submitting would save a duplicate profile.
- Scores, ranking and match types are computed exactly as before; only the text
  assembly moved.
- Catalog names (programs, courses, fields as stored) are inserted verbatim, never used
  as format templates. Student preference values (career, location, fields of
  interest) reuse the Romanian labels from the quiz questions.

## Limitations

- Saved quiz results keep the English explanation (the database stores one text).
- The engines can label a match "safety" while listing "academic reach", in both
  languages, because the match type and the academic phrase are computed
  independently. This predates the change and belongs to the ranking owner.
