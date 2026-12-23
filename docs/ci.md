# Continuous integration

Workflow: `.github/workflows/ci.yml`. It runs on every pull request and every push
to `main`. Its four jobs run in parallel, and a new push to a pull request cancels
the run still in progress.

| Job | Runs | Blocks merging |
| --- | --- | --- |
| Frontend | `npm ci`, `npm run lint`, `npm run typecheck`, `npm test` (vitest), `npm run build` | yes |
| Backend | `pip install -r requirements-dev.txt`, `python -m pytest`, then a check that `data/catalog.db` is tracked and unchanged | yes |
| End-to-end | Playwright on desktop and mobile (Pixel 7): the built site (`vite preview`) against the real API | yes |
| Security | gitleaks secret scan, `npm audit` (production, high and critical), `pip-audit` (backend runtime) | yes |

"Blocks merging" takes effect once **Require status checks to pass** is enabled for
`main` (Settings → Branches → branch protection rule). Select the Frontend, Backend,
End-to-end and Security checks.

## Running the same checks locally

```bash
cd frontend
npm run lint && npm run typecheck && npm test && npm run build
npm run test:e2e        # needs: pip install -r ../backend/requirements.txt
cd ../backend
python -m pytest
```

`npm run test:e2e` starts the API on port 8084 and the built site on port 4173 by
itself. The API uses an empty temporary database and copies the catalog into it
from `backend/data/catalog.db`, so the journeys never change the catalog or a local database. The first time, run
`npx playwright install chromium`.

## End-to-end journeys (`frontend/e2e/`)

- Quick quiz: an answer is required to continue, answers are kept when going back,
  and results are ranked (scores 0–100, highest first) with an explanation for each.
- Keyboard: answering and moving on work with the keyboard (desktop).
- Full quiz: program recommendations after the quick quiz.
- Universities page: the catalog list, search, and the empty search result.

The selectors use page structure (classes, roles), not visible text, so the same
tests run in any interface language.

Not covered yet, because the features do not exist: **reset** (clearing answers,
results and saved state) and **side-by-side comparison**. CLAUDE.md requires both;
add their journeys together with the features.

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
