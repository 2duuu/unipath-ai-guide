# UniHub backend

FastAPI + SQLAlchemy + SQLite API for the UniHub quiz, matching engine, accounts and packages.

## Run

```bash
cd backend
python3 -m venv venv && source venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --port 8084 --reload
```

Once running:
- API: <http://localhost:8084>
- Interactive docs: <http://localhost:8084/docs>

Or do all of that in one command, from any directory:
- macOS/Linux/Git Bash: `./backend/start_api.sh`
- Windows PowerShell: `.\backend\start_api.ps1`

Both create `backend/venv` if needed, install the requirements and start the API on port 8084.

## Test

```bash
pip install -r requirements-dev.txt
pytest
```

`pytest.ini` sets `pythonpath = .`, so run it from `backend/`. The tests create their own SQLite databases under `data/`; those files are ignored by git.

## Layout

| Path | Responsibility |
| --- | --- |
| `app/main.py` | FastAPI app, CORS, startup, router registration |
| `app/api/routes/` | HTTP endpoints, grouped by area (system, auth, quiz, universities, packages) |
| `app/api/schemas.py` | Request/response models |
| `app/core/` | Auth/JWT (`security.py`) and package tiers/features (`packages.py`) |
| `app/db/` | Engine and ORM models (`database.py`), catalog queries (`queries.py`), profile/feedback writes (`persistence.py`) |
| `app/domain/models.py` | Pydantic domain models and enums |
| `app/quiz/` | Initial and extended question flows |
| `app/matching/` | Initial (`engine.py`) and program-level (`refined_engine.py`) matching |
| `scripts/` | Command-line runner and manual scenarios |
| `tests/` | `initial_quiz/` and `extended_quiz/` suites |

See [`../docs/project-structure.md`](../docs/project-structure.md) for the full repository layout.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | `sqlite:///backend/data/unihub.db` | SQLAlchemy database URL |
| `APP_ENV` | not set | Set to `production` when deployed, so the backend refuses to start without a private key |
| `JWT_SECRET_KEY` | a random key per process | At least 32 characters. Without it, sign-ins end at every restart and several workers do not accept each other's tokens. Create one with `python -c "import secrets; print(secrets.token_urlsafe(48))"` |
