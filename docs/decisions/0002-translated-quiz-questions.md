# 0002: Quiz questions in the interface language

- Status: accepted
- Date: 2026-12-22
- Follows: 0001-configurable-language.md

## Context

After 0001 the interface could switch to Romanian, but the quiz questions, answer
options and option descriptions are defined in the backend (`app/quiz/initial.py`,
`app/quiz/extended.py`) and were always English.

## Decision

- `GET /api/questions/initial` and `GET /api/questions/extended` negotiate the
  language from the `Accept-Language` header (`app/quiz/translations.py`,
  `resolve_language`). Romanian tags (`ro`, `ro-RO`, with q-values) get Romanian;
  anything else gets English. The language is never read from the URL, so it does
  not appear in URLs or access logs. Responses send `Content-Language` and
  `Vary: Accept-Language`.
- The English definitions stay the source. `localize_questions` returns copies with
  Romanian `question`, `labels` and `descriptions` overlaid. Question IDs, option
  IDs, types and fields never change, so submitted answers and scoring are
  identical in both languages (verified: the same answers produce the same matches).
- Every question now carries `labels` (short option names). English labels are the
  option IDs in words, exactly as the quiz showed them before; the frontend shows
  `labels` and falls back to the old wording if a label is missing.
- Course-interest questions are built by `course_interest_question`. Course,
  program and university names are catalog records and are shown as stored; only
  the surrounding sentence and the rating options are translated. Catalog text is
  inserted with plain string replacement, never used as a format template.
- A question without a Romanian entry falls back to English instead of failing;
  `tests/core/test_question_translations.py` fails if any static question (for any
  primary field) is missing a Romanian question, label or description.
- The frontend sends `Accept-Language` with the current interface language and, if
  the student switches language mid-quiz, fetches the same questions again, keeping
  answers and position. If that request fails, the questions on screen stay.

## Remaining English in Romanian mode

Match explanations ("Why this match"), university catalog descriptions, course and
program names from the catalog, and API error messages. These need their own
translated sources or catalog fields.
