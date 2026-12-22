# Continuous integration

Workflow: `.github/workflows/ci.yml`. It runs on every pull request and every push
to `main`. Its four jobs run in parallel, and a new push to a pull request cancels
the run still in progress.

| Job | Runs | Blocks merging |
| --- | --- | --- |
| Frontend | `npm ci`, `npm run lint`, `npm run typecheck`, `npm test` (vitest), `npm run build` | yes |
| Backend | `pip install -r requirements-dev.txt`, `python -m pytest`, then a check that `data/unihub.db` is unchanged | yes |
| End-to-end | Playwright on desktop and mobile (Pixel 7): the built site (`vite preview`) against the real API | yes |
| Security | gitleaks secret scan (blocks); `npm audit` and `pip-audit` (report only for now) | secrets only |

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
itself. The API uses a temporary copy of `backend/data/unihub.db`, so the journeys
never change the tracked catalog. The first time, run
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

- **Dependency audits are report-only.** When CI was added, `npm audit` listed 22
  vulnerable production packages (2 critical: jspdf, cross-spawn; 12 high, including
  axios and dompurify), and `pip-audit` flagged starlette (via FastAPI 0.104),
  python-jose and ecdsa. Dependabot (`.github/dependabot.yml`) opens weekly upgrade
  pull requests. Once those are merged, remove `continue-on-error` from the audit
  steps so they block.
- **Lint warnings:** 8 `react-refresh/only-export-components` warnings remain in
  shadcn/ui files and `AuthContext`. They are reported without failing.
- **Deployment** is not part of CI yet. CLAUDE.md requires a private Sites
  deployment by one release owner. Add it later as a manual-approval job.

## Secret scanning

`.gitleaksignore` lists reviewed false positives by fingerprint (placeholder tokens
in example commands). Add an entry only after checking that the finding is not a
real secret; never ignore a whole file or rule.
