# Quiz version 1: backup

This keeps the current quiz recoverable while version 2 is designed and built
([`quiz-v2-design.md`](quiz-v2-design.md)).

## What is kept

| What | Where |
| --- | --- |
| Every question, option, label and description, in English and Romanian | [`quiz-v1-snapshot.json`](quiz-v1-snapshot.json), generated from the code |
| Complete working code, catalog and tests | Commit `3839cf9` on `main` |
| Scoring rules of the full quiz | [`0011-full-quiz-scoring.md`](../decisions/0011-full-quiz-scoring.md) |

- Quick quiz: 8 questions.
- Full quiz: 4 to 7 questions depending on the main field, plus up to 6 course ratings.
- Commit `3839cf9` is from before the course rating correction (COURSE-RATING-1). When
  returning to version 1, keep that correction.

## Scoring

**Quick quiz (universities):** grades 30, fields 30, budget 20, career 10, location 10.
Language is a filter.

**Full quiz (programs):** field and specialization 25, grades 18, courses 16, career goal,
class size, teaching and theory or practice 15, budget 6, learning style 6, interdisciplinary
5, international 5, location 4. Degree and language are filters.

## How to go back

Version 2 is the default ([decision 0020](../decisions/0020-quiz-v2-default.md)), and version 1 stays in the code.
Setting `QUIZ_VERSION=1` in the backend's environment and restarting it returns to version 1. Saved results
keep the version they were made with.

**If the version 1 code has been removed:** recover the files from Git, on a new branch:

```bash
git show 3839cf9:backend/app/quiz/initial.py
```

The relevant paths are `backend/app/quiz/`, `backend/app/matching/`,
`backend/app/domain/models.py`, `backend/app/api/routes/quiz.py`, `backend/data/catalog.db`,
`frontend/src/pages/Quiz.tsx` and `frontend/src/types/quiz.ts`. Do not copy them over newer
files without comparing: later features also change them.

The snapshot is a record for people and for comparison. The application does not read it.
