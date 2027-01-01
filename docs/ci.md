# Continuous integration

Workflow: `.github/workflows/ci.yml`. It runs on every pull request and every push
to `main` (it also listens for `merge_group`; see "Merging with auto-merge"). A small
`changes` job decides which areas a pull request touches and which end-to-end journeys
it can affect; the checks then run in parallel. A new push to a pull request cancels that pull request's run still
in progress; runs on `main` are never cancelled.

| Job | Runs | Required check |
| --- | --- | --- |
| Frontend | `npm ci`, `npm run lint`, `npm run typecheck`, `npm test` (vitest), `npm run build` | yes |
| Backend | `pip install -r requirements-dev.txt`, `python -m pytest -n auto`, `python -m pytest -n auto -m database --no-cov` on PostgreSQL, then a check that `data/catalog.db` and `tests/data/test_catalog.db` are tracked and unchanged | yes |
| Journeys 1/8, 2/8, ... | Playwright on desktop and mobile (Pixel 7): the built site (`vite preview`) against the real API, split into up to 8 parallel jobs | no, see End-to-end |
| End-to-end | the result of all Journeys jobs, and the tests of the journey selection (`node --test .github/scripts/*.test.mjs`) | yes |
| Security | gitleaks secret scan, `npm audit` (production, high and critical), `pip-audit` (backend runtime) | yes |

npm and pip downloads are cached by `actions/setup-node` and `actions/setup-python`.

## Which jobs run

On `push` to `main` and on `merge_group`, every job runs. On a pull request, the
`changes` job lists the files the pull request changes (`git diff --name-only
--no-renames HEAD^1 HEAD` on the merge commit, no third-party action) and applies these rules:

| Changed files | Frontend | Backend | End-to-end | Security |
| --- | --- | --- | --- | --- |
| `.github/workflows/**` | run | run | run | run |
| `backend/**` only | skip | run | selected journeys | run |
| `frontend/**` only | run | skip | selected journeys | run |
| docs only (`docs/**`, any `*.md`) | skip | skip | no journeys | run |
| anything else (root config, `.github/dependabot.yml`, ...) | run | run | run | run |

A file matching several areas turns on each of them; `*.md` files are docs even
inside `backend/` or `frontend/`.

Why this does not block merging: the skip is a job-level `if`. GitHub reports a job
skipped by its `if` as "skipped", and a skipped required check counts as passing. A
workflow-level `paths:` filter is deliberately not used, because then the workflow
would not start at all and the required checks would stay "expected" forever.

Fail-safe: each skippable job runs when `needs.changes.result != 'success'`, so if
the detection job fails, everything runs instead of being skipped. The skip can
only happen on pull requests; every push to `main` runs the full suite again after
merging.

## Which journeys run

End-to-end was by far the slowest check (15 to 16 minutes on 2026-12-25, against about
4 for Backend and 3 for Frontend). The first run with 8 jobs and every journey took 6 minutes
from start to end, the slowest job a little over 5. Two things shorten it:

**Only the journeys a change can affect.** `.github/scripts/select-e2e.mjs` lists for
each journey the pages and API routes it tests (`JOURNEYS`), and follows their imports
through the code. A changed file selects every journey that uses it, for example:

| Change | Journeys |
| --- | --- |
| `components/applications/Checklist.tsx` | applications, documents, letter, recommendation, training |
| `lib/comparison/pdf.ts` | those that open the comparison |
| scoring (`backend/app/matching/`, `backend/app/quiz/`) | those that take a quiz |
| one journey's own file | that journey |
| what every page or route uses (header, translations, `db/database.py`, ...) | all |
| a file the script cannot place: configuration, dependencies, data, deleted or moved files, code that no journey uses | all |
| the test catalog in `backend/tests/data/` | all |
| only unit tests, the rest of `backend/tests/` or docs | none |

`quiz.spec.ts` and `universities.spec.ts` join every selection as a short check that the
site, the API and the quiz work together. The unit and integration tests are not
selected: Frontend and Backend run all of theirs, at the same time as the journeys.

**Parallel jobs.** The chosen journeys are split into 1 to 8 jobs (`--shard`), each with
its own servers and databases, by their measured duration (`seconds` in `JOURNEYS`; a
wrong number only makes the jobs less even). Journeys must therefore not depend on each
other, also within one file.

The limit of the selection: it follows imports, not behavior. A change can in rare cases
break a journey that was not selected; then the full run on `main` after merging fails.
Watch that run, and fix `JOURNEYS` if a journey was missing. To run everything on a pull
request, change a file that selects all, or run `npm run test:e2e` locally.

When you add a journey, add it to `JOURNEYS`; its tests fail until you do, and until then
the journey runs on every change. When a journey starts to use another page or route,
add that too (a test notices pages opened with `goto("...")`, but not links or API calls).

The required check "End-to-end (Playwright)" is a job of its own that always runs. It
passes only if every Journeys job passed, or if the detection succeeded and chose none.

## Parallel backend tests

The backend suite runs with pytest-xdist (`-n auto`, one worker per CPU core).
Each worker uses its own SQLite test database, prefixed with the worker id
(`backend/data/gw0_test_unihub.db`, `gw0_test_initial_quiz.db`, ...); a serial run
keeps the plain names. These files are ignored by `.gitignore`
(`backend/data/*.db*`). Coverage is combined across workers by pytest-cov.

`COVERAGE_CORE=sysmon` makes Python measure coverage in a faster way. On 1,167 of the tests
(locally, 4 cores) it took 39 s instead of 47 s, with the same coverage. On GitHub the
whole Backend job took 206 s with it, against 217 to 235 s before.

## Backend tests on PostgreSQL

The website's database is PostgreSQL ([0038](decisions/0038-hosting-on-free-plans.md)), so the tests that use a database run twice in
the Backend job: on SQLite, and then on an empty PostgreSQL 18, the version at Neon, in a service container.
`TEST_POSTGRES_URL` is the address of that server, for a user who may create databases. Without it everything runs on SQLite, and the tests
that need PostgreSQL (`test_postgres.py`, and some of `test_copy_database.py`) are skipped.

- **Which tests:** those marked `database`. `tests/conftest.py` marks every test that uses `temporary_database` or `empty_postgres`
  (`tests/core/synthetic_backend.py`), itself or in a fixture. In a new test, use `temporary_database` instead of an engine of your own.
- **How it stays short:** about 4,600 of the 5,900 tests run again, without coverage. Each worker has one database, whose tables are made
  once and emptied before each test; making them for each test took about 0.3 s. Locally, with 4 cores, this step took
  a little over 3 minutes, half the time of all tests on SQLite. Its time on GitHub is not measured yet.
- **Only on SQLite:** the one test about SQLite giving a deleted ID again is skipped on PostgreSQL. Tests that start the app on a
  file of their own (`BackendCopy`) and the older suites `initial_quiz`, `extended_quiz` and part of `llm`, which share the database in `DATABASE_URL`, are not marked.
  `test_postgres.py` repeats the rules of the start and the catalog for PostgreSQL.

PostgreSQL is stricter: it checks that a row exists before another one refers to it. In fixtures, call `db.flush()` after the
university or the account and before what belongs to it.

To run them locally, start an empty server and name it:

```bash
docker run --rm -d -p 5432:5432 -e POSTGRES_HOST_AUTH_METHOD=trust postgres:18
cd backend
TEST_POSTGRES_URL=postgresql://postgres@localhost:5432/postgres python -m pytest -n auto -m database --no-cov
```

The tests make databases named `unihub_test_...` and `unihub_start_...` there and remove them at the end. Never name a server with real data.

## Merging with auto-merge

The repository uses auto-merge ("Allow auto-merge" is enabled in the repository
settings). On a pull request, click **Enable auto-merge** and choose a merge commit;
GitHub merges it as soon as the four required checks pass:

- Frontend (lint, types, unit tests, build)
- Backend (pytest)
- End-to-end (Playwright)
- Security (secrets, dependencies)

Do not make "Detect changed areas" required; it only decides which of the others run.

"Require branches to be up to date before merging" stays on in the **protect main**
ruleset. A pull request that falls behind `main` therefore needs **Update branch**
(Dependabot rebases its own pull requests); auto-merge then completes once the new
run passes.

Merge queue: GitHub offers merge queues only for repositories owned by an
organization, so this personal-account repository has no "Require merge queue"
option. The workflow already listens for `merge_group` and skips only the gitleaks
step there, because `gitleaks/gitleaks-action` does not support that event (a queued
batch contains only commits already scanned by their pull request's run, and the push
to `main` scans again; `npm audit` and `pip-audit` still run). If the repository ever
moves to an organization, a merge queue would work without workflow changes; until
then the trigger is inert.

## Running the same checks locally

```bash
cd frontend
npm run lint && npm run typecheck && npm test && npm run build
npm run test:e2e        # needs: pip install -r ../backend/requirements.txt
cd ../backend
python -m pytest -n auto   # or plain `python -m pytest` for a serial run
```

To see which journeys your change needs (commits since `main`, and uncommitted files), and to run them:

```bash
node .github/scripts/select-e2e.mjs --base origin/main
cd frontend && npx playwright test applications.spec.ts documents.spec.ts   # the names it printed
```

If it prints nothing, no journey is needed. (`playwright test` without names runs all of them.)

`npm run test:e2e` starts the API with quiz version 1 (`QUIZ_VERSION=1`) on port 8084, a second one with
the default, version 2, invented program data and the invented costs of the test universities on port 8085 (for `e2e/quiz-v2.spec.ts`, `e2e/costs.spec.ts` and the account page in `e2e/saved.spec.ts`), a third one
as the website has it on port 8086 (for `e2e/real-catalog.spec.ts`), and the built site on port 4173 by
itself. Each API uses an empty temporary database and copies a catalog into it, so the journeys never change a catalog or a local database.
The first two have the invented test catalog, `backend/tests/data/test_catalog.db` (setting `CATALOG_FILE`, for tests only); the third has the
website's own, `backend/data/catalog.db`, without invented values ([decision 0037](decisions/0037-real-programs-in-the-catalog.md)). The first time, run
`npx playwright install chromium`.

## End-to-end journeys (`frontend/e2e/`)

- Quick quiz: an answer is required to continue, answers are kept when going back,
  and results are ranked (scores 0–100, highest first) with an explanation for each.
- Keyboard: answering and moving on work with the keyboard (desktop).
- Full quiz: program recommendations after the quick quiz.
- Comparison page and exports: add, limit, replace and remove programs, the basic comparison of a free student, getting the package in
  checkout and then the full comparison without a new quiz, and the downloaded PDF and Excel files, in English and Romanian and with the keyboard alone.
- Signing in from the results: a student who creates an account from the comparison returns to the
  same comparison and results, and the quiz is in the account.
- Comparing universities: added from the universities list, without the quiz.
- Explanations: a free student has the saved quick quiz (version 2) explained on the account page, in English.
- Account page on a phone: every section and tab fits at 360 and 320 px, with a long name and address and an open explanation,
  without cut or overlapping text, in English and Romanian (mobile only).
- Reset: "Start over" clears answers, results and saved state, also after a reload.
- My applications: from signed out to an account with the package, through the profile to the page, an application, a date with its countdown, a reload,
  done and deleted, in English and Romanian, with the keyboard alone on desktop and 360 px wide on mobile.
- Track deadline: a program found by its name on the universities page is added with its date only after the confirmation, in both languages,
  with the keyboard alone on desktop and 360 px wide on mobile.
- Documents page: the upload button only says that it is not available yet.
- Document checklist: documents added, made ready, changed and deleted, with their due date in the bell and the countdown, in English and Romanian, with
  the keyboard alone on desktop and 320 px wide on mobile; long names on a phone held upright and sideways; the folder with and without motion.
- The description of a pop-up window has a contrast of at least 4.5:1 in the light and the dark colours.
- Reminders: the bell shows a date on any page without opening a menu, the choice of days stays after a reload, and
  the link to Google Calendar has the date filled in (Google itself is never reached), in English and Romanian, with the keyboard on desktop and 360 px wide on mobile.
- Header: nothing wraps, is cut off, overlaps or scrolls sideways at nine widths from 320 to 1440 px, signed in and out, in English and
  Romanian, also in the open mobile menu; and the profile panel with the keyboard alone.
- Public pages: no sideways scrolling at 320, 768 and 1440 px, "Book now" shows the form for a session below the header, in English and Romanian;
  on the homepage and the page about the AI, nothing moves with reduced motion and the texts have enough contrast (text over pictures and radial gradients is not measured).
- Services: the package menu fits without scrolling in a window 720 px high, the mobile menu has no sideways overflow at 320 px, in English and
  Romanian, and both work with the keyboard alone, without a stop at what is coming soon.
- CV training: from the document checklist to the CV, sections written, a reload, the preview, the PDF file and deleting, in English and Romanian, with the
  keyboard alone on desktop and 320 px wide on mobile; long texts at 320, 768 and 844 px; two tabs at once; and the picture with and without motion.
- Motivation letter, without AI: from the document checklist to the letter, an answer, a text, a reload, the preview, both PDF files, the history and deleting,
  in English and Romanian, with the keyboard alone on desktop and 320 px wide on mobile; long texts at 320, 768 and 1024 px; and the picture with and without motion.
- Recommendation letter: from the document checklist to the request, the teacher, a reload, the fact sheet, the ready message, copying it, the PDF file and
  deleting, in English and Romanian, with the keyboard alone on desktop and 320 px wide on mobile; the draft for the teacher to sign, from the choice
  to the PDF file, in English; long texts at 320, 768 and 1024 px.
- The path and the stopwatch in the countdown: each stands still within 5 seconds, and at once with reduced motion.
- Universities page: the catalog list, search, and the empty search result.
- The website's own catalog: a quiz with a preference for the Netherlands (in English) or Germany (in Romanian), and two programs compared, each with a deadline
  and the link to its source; without invented values, 360 px wide on mobile. It names no program, so a change of the catalog does not break it.

The selectors use page structure (classes, roles), not visible text, so the same
tests run in any interface language.

## Known gaps to close

- **Dependency audits block merging** since the security upgrade (production npm
  packages and backend runtime packages had 0 known vulnerabilities then). Moderate
  npm findings and development-only packages are not gated; Dependabot
  (`.github/dependabot.yml`) opens weekly upgrade pull requests for those.
- **Lint warnings:** 8 `react-refresh/only-export-components` warnings remain in
  shadcn/ui files and `AuthContext`. They are reported without failing.
- **Deployment** is not part of CI yet. CLAUDE.md requires a private Sites
  deployment by one release owner. Add it later as a manual-approval job.

## Secret scanning

`.gitleaksignore` lists reviewed false positives by fingerprint (placeholder tokens
in example commands). Add an entry only after checking that the finding is not a
real secret; never ignore a whole file or rule.

The workflow token is `contents: read` for every job; only the Security job also has
`pull-requests: read`, because gitleaks lists a pull request's commits through the
GitHub API, which a private repository does not allow without that permission.
