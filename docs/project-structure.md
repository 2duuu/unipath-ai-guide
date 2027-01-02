# Project structure

UniHub is split into two applications plus shared documentation. Each folder has one job.

```text
.
├── frontend/                     # React + TypeScript + Vite web app
│   ├── public/                   # Static files served as-is
│   ├── src/
│   │   ├── App.tsx, main.tsx     # Router and app bootstrap
│   │   ├── pages/                # One component per route (Quiz, Packages, Account, ...)
│   │   ├── components/
│   │   │   ├── layout/           # Navbar, Footer, ScrollToTop: used on every page; PublicPage and look.css: the look of the public pages
│   │   │   ├── landing/          # Homepage sections (Hero, Services, AI, Path, Example, Parents, ...) and the sphere of "How the AI works"
│   │   │   ├── comparison/       # Comparing programs and universities, and the downloads
│   │   │   ├── llm/              # "Explain these results" panel
│   │   │   ├── costs/            # Cost calculator: the form, the totals, the split and the files
│   │   │   ├── training/         # CV and letter training
│   │   │   ├── packages/         # Package cards, claim/upgrade buttons
│   │   │   └── ui/               # shadcn/ui primitives (generated; edit sparingly)
│   │   ├── contexts/             # React context providers (AuthContext)
│   │   ├── hooks/                # Reusable React hooks
│   │   ├── services/             # HTTP clients for the backend API
│   │   ├── i18n/                 # Interface copy (en.ts default, ro.ts), language store (index.ts) and checks
│   │   ├── lib/                  # Framework-free helpers (routes, packages, pending quiz, PDF, comparison files, cn)
│   │   ├── types/                # Shared TypeScript types
│   │   ├── assets/               # Images and the PDF font (with its licence)
│   │   └── test/                 # Vitest setup and tests
│   ├── index.html
│   ├── package.json              # npm scripts: dev, build, lint, test
│   └── vite.config.ts            # Dev server (port 3000) and /api proxy to :8084
│
├── backend/                      # FastAPI + SQLAlchemy API; SQLite here, PostgreSQL on the website
│   ├── app/
│   │   ├── main.py               # FastAPI app, CORS, startup, router registration
│   │   ├── api/
│   │   │   ├── schemas.py        # Request/response models
│   │   │   ├── serializers.py    # Engine results -> JSON
│   │   │   └── routes/           # system, auth, quiz, universities, packages, exports, comparisons, llm, applications, training, letters, recommendations, costs
│   │   ├── core/                 # security.py (JWT, hashing), hosting.py (settings of the host), packages.py (tiers and features)
│   │   ├── db/                   # database.py (engine, ORM models), queries.py, persistence.py
│   │   ├── costs/                # records.py: the invented costs of the test universities
│   │   ├── domain/               # models.py: Pydantic domain models and enums
│   │   ├── quiz/                 # initial.py and extended.py question flows; versions.py picks the version
│   │   │   └── v2/               # Version 2: questions, texts, answer checks, program data, scoring, comparison
│   │   ├── llm/                  # Optional LLM: explanations, rephrasing and interviews; prompts, checks, budget, switching between services
│   │   └── matching/             # engine.py (initial), refined_engine.py (program-level), comparison.py
│   ├── data/                     # real_programs.json (the real programs with their sources, our readings of the pages and their courses) and catalog.db, which is built from it, sample_program_details.json and sample_costs.json (invented); app.db and test DBs are generated
│   ├── scripts/                  # run_mvp.py (CLI flow), manual_test_scenarios.py, build_catalog.py (makes catalog.db), copy_database.py (backup), try_rephrase.py and try_letter.py (the real AI, by hand)
│   ├── tests/
│   │   ├── initial_quiz/         # Initial quiz + basic matching engine
│   │   ├── extended_quiz/        # Extended quiz, refined matching, DB queries
│   │   └── quiz_v2/              # Version 2, against docs/decisions/0017 and 0019
│   ├── requirements.txt          # Runtime dependencies
│   ├── requirements-dev.txt      # + pytest, pytest-cov, httpx
│   ├── pytest.ini
│   └── start_api.sh
│
├── docs/                         # All project documentation (see docs/README.md)
├── CLAUDE.md                     # Working agreement for AI agents
└── README.md                     # Setup and overview
```

## Where new code goes

| You are adding… | Put it in |
| --- | --- |
| A new page/route | `frontend/src/pages/`, add its English path to `frontend/src/lib/routes.ts` and register it in `App.tsx` |
| User-visible text | Add the key to both `frontend/src/i18n/en.ts` and `ro.ts`, read it with `useCopy()` (components) or `getCopy()` (plain modules); tests fail on hardcoded text or a missing translation |
| A component used by one area | the matching `frontend/src/components/<area>/` folder (create a new area folder if none fits) |
| A call to the backend | `frontend/src/services/` |
| A new API endpoint | a router in `backend/app/api/routes/`, with its models in `api/schemas.py` |
| Business logic (quiz, scoring) | `backend/app/quiz/` or `backend/app/matching/` (keep it free of FastAPI) |
| DB tables or queries | `backend/app/db/` |
| LLM integration | `backend/app/llm/` (see `docs/contracts.md` and `docs/decisions/0005-llm-strategy.md`) |
| A design decision | `docs/decisions/NNNN-title.md` |

## Commands

| Task | Command |
| --- | --- |
| Frontend dev server | `cd frontend && npm install && npm run dev` |
| Frontend checks | `cd frontend && npm run lint && npm test && npm run build` |
| Backend server | `cd backend && pip install -r requirements.txt && uvicorn app.main:app --port 8084 --reload` |
| Backend tests | `cd backend && pip install -r requirements-dev.txt && pytest` |
