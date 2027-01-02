# UniHub

UniHub is a web application that helps students explore Romanian universities,
faculties, and study programs. Users complete a guided questionnaire and receive
personalised university and program matches. The app also supports accounts,
saved quiz attempts, package selection, feedback, and downloadable results.

The project is a full-stack application:

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, and React Router
- **Backend:** FastAPI, Pydantic, SQLAlchemy, and SQLite (PostgreSQL on the website)
- **Matching:** initial university matching followed by an extended
  program-specific assessment

## User journey

1. Open the quiz and answer the initial profile questions.
2. Review university matches based on the submitted profile.
3. Continue with the extended questionnaire for more specific program matches.
4. Compare two programs side by side, or three with a package. Without an account the results stay in the open tab; with one, every
   finished quiz and the latest comparison are saved and can be deleted again.
5. Select a support package or send feedback about the recommendations.

The main user-facing routes are:

| Route | Purpose |
| --- | --- |
| `/` | Landing page |
| `/cum-functioneaza` | How UniHub works |
| `/quiz` | Guided university and program quiz |
| `/facultati` | Faculties and study options |
| `/pachete` | Available support packages |
| `/pachete/checkout` | Package checkout |
| `/cont` | Authenticated account area |
| `/login` | Sign in |
| `/signup` | Create an account |
| `/contact` | Contact page |

## Requirements

For local development, install:

- Node.js 20 or newer
- npm
- Python 3.11 or newer

## Local development

### 1. Install frontend dependencies

```bash
cd frontend
npm install
```

### 2. Set up and start the backend

**Quickest way.** One command creates `backend/venv`, installs the dependencies and starts the API on port 8084. It works from any directory.

```powershell
# Windows PowerShell
.\backend\start_api.ps1
# if scripts are blocked: powershell -ExecutionPolicy Bypass -File backend\start_api.ps1
```

```bash
# macOS / Linux / Git Bash
./backend/start_api.sh
```

It reads your own settings from `backend/.env` when that file is there, such as those that turn the AI on. Copy `backend/.env.example` to start one.

**Manual setup** (if you prefer your own virtual environment). From the repository root on Windows PowerShell:

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r backend\requirements.txt
```

On macOS or Linux:

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements.txt
```

### 3. Start the backend (manual setup)

With the virtual environment activated, run this from the `backend/` directory:

```bash
cd backend
python -m uvicorn app.main:app --host 0.0.0.0 --port 8084 --reload
```

The backend is available at:

- API: <http://localhost:8084>
- Swagger UI: <http://localhost:8084/docs>
- ReDoc: <http://localhost:8084/redoc>

The database is initialised automatically when the API starts. The default
SQLite database is stored in `backend/data/app.db`. It holds accounts and quiz data, so Git
ignores it. The university catalog comes from the tracked `backend/data/catalog.db`; to change
the catalog, edit `backend/data/real_programs.json`, run `python -m scripts.build_catalog` in `backend/`
and restart the backend.

New students get version 2 of the quiz. To go back to the first quiz, start the backend with
`QUIZ_VERSION=1`. To try version 2 with invented program data, which the results mark, use
`QUIZ_SAMPLE_DATA=true`. To try the cost calculator with invented costs of test universities, use
`COST_SAMPLE_DATA=true`. See `backend/.env.example`.

#### Updating from a version that used `unihub.db`

Stop the backend, then run these from the repository root. The first command keeps your local
accounts; skip it to start with an empty database. The second discards local changes to the old
file, which would otherwise block the update. Do not commit that file: it holds account data.

```bash
cp backend/data/unihub.db backend/data/app.db
git checkout -- backend/data/unihub.db
git pull
```

### 4. Start the frontend

In a second terminal:

```bash
cd frontend
npm run dev
```

Open <http://localhost:3000>.

The Vite development server proxies `/api` requests to
`http://localhost:8084`. If the API is hosted elsewhere, create `frontend/.env`
(see `frontend/.env.example`):

```dotenv
VITE_API_BASE_URL=http://localhost:8084
```

## API overview

The frontend communicates with the backend through these primary endpoints:

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Health check |
| `GET` | `/api/questions/initial` | Load the initial quiz |
| `POST` | `/api/submit/initial` | Submit answers and get university matches |
| `GET` | `/api/questions/extended` | Load the extended quiz for a profile |
| `POST` | `/api/submit/extended` | Submit answers and get program matches |
| `POST` | `/api/exports/comparison` | Data for the paid PDF and Excel exports |
| `POST` | `/api/feedback` | Submit recommendation feedback |
| `GET` | `/api/quiz/results` | Get the authenticated user's results |
| `GET` | `/api/quiz/attempts` | Get saved quiz attempts |
| `POST` | `/api/quiz/save-attempt` | Save a quiz attempt |
| `DELETE` | `/api/quiz/attempts/{id}`, `/api/quiz/results/{id}` | Delete a saved quiz |
| `GET`, `PUT`, `DELETE` | `/api/quiz/latest-results` | The account's latest comparison |
| `GET` | `/api/stats` | Get application statistics |

Interactive API documentation is available at <http://localhost:8084/docs>
while the backend is running.

## Project structure

```text
.
├── frontend/          # React + TypeScript + Vite app (pages, components, services, lib)
├── backend/
│   ├── app/           # FastAPI app: api/routes, core, db, domain, quiz, matching
│   ├── data/          # SQLite database
│   ├── scripts/       # CLI runner and manual scenarios
│   └── tests/         # initial_quiz/ and extended_quiz/ suites
├── docs/              # All documentation
└── CLAUDE.md          # Working agreement for AI agents
```

See [`docs/project-structure.md`](docs/project-structure.md) for the detailed
layout and where new code should go. Other documentation:

- [`docs/README.md`](docs/README.md): documentation index
- [`backend/README.md`](backend/README.md): backend setup, layout and configuration
- [`docs/integration/FRONTEND_BACKEND_INTEGRATION.md`](docs/integration/FRONTEND_BACKEND_INTEGRATION.md):
  frontend/backend integration details

## Testing and quality checks

GitHub Actions runs all of these on every pull request: lint, type checks, unit
tests, the build, backend tests, end-to-end journeys and a secret scan. See
[`docs/ci.md`](docs/ci.md).

Run the frontend checks from `frontend/`:

```bash
npm test
```

Run the type checks:

```bash
npm run typecheck
```

Run the end-to-end journeys (this starts the API and the built site by itself, and
needs the backend's Python dependencies installed):

```bash
npm run test:e2e
```

Run the frontend linter:

```bash
npm run lint
```

Run the production frontend build:

```bash
npm run build
```

Run the backend tests from `backend/` after activating the Python environment:

```bash
cd backend
python -m pip install -r requirements-dev.txt
python -m pytest
```

For a quick manual API check:

```bash
curl http://localhost:8084/api/health
curl http://localhost:8084/api/questions/initial
```

## Configuration and security

For production deployments:

- Export `APP_ENV=production` and a private `JWT_SECRET_KEY` of at least 32 characters in the
  backend's environment. It refuses to start without the key, and does not load `.env` files.
- Set `DATABASE_URL` to the hosted PostgreSQL database. In production the backend refuses to start without it.
- Set `VITE_API_BASE_URL` to the public API URL when the frontend and backend
  are deployed separately.
- Set `ALLOWED_ORIGINS` to the website's address. In production no website may call the API without it.
- The steps for Render, Cloudflare and Neon are in [docs/hosting.md](docs/hosting.md).
- Do not commit `.env` files, credentials, API keys, or production database
  files.

## Deployment notes

There is no deployment configuration in the repository yet. For production, use
HTTPS, persistent database storage, managed secrets, and a production-grade
database if multiple instances or high traffic are expected.
