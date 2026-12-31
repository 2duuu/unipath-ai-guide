"""Runs the real app from a copy of the backend, so tests can change its catalog file.

Contract: docs/decisions/0010-separate-student-data.md and 0037-real-programs-in-the-catalog.md. The copy has its own data folder,
so nothing here can touch the tracked catalog or a local working database.
"""
import hashlib
import json
import os
import secrets
import shutil
import sqlite3
import subprocess
import sys
from contextlib import closing
from pathlib import Path

from sqlalchemy import JSON

from app.db.database import Base

BACKEND = Path(__file__).resolve().parents[2]
# The invented catalog that existing tests and journeys use, and the one the website loads (0037)
CATALOG = BACKEND / "tests" / "data" / "test_catalog.db"
WEBSITE_CATALOG = BACKEND / "data" / "catalog.db"
# The tables from before quiz version 2, whose reviewed content does not change (0017).
FIRST_TABLES = ("universities", "programs", "courses", "admission_criteria")
# `program_details` is listed from the moment the app has it.
CATALOG_TABLES = tuple(name for name in (*FIRST_TABLES, "program_details") if name in Base.metadata.tables)
STATE_TABLE = "catalog_state"
STUDENT_TABLES = tuple(sorted(set(Base.metadata.tables) - {*CATALOG_TABLES, STATE_TABLE}))

# Starts the app, then runs a script that may use `client` and set `result`.
PROBE = """
import json, os, sys, time
from fastapi.testclient import TestClient
from sqlalchemy import event
from sqlalchemy.engine import Engine
from app.main import app

if os.environ.get("ENFORCE_FOREIGN_KEYS"):
    @event.listens_for(Engine, "connect")
    def enforce(connection, _record):
        connection.execute("PRAGMA foreign_keys = ON")

output, script, ready, go = sys.argv[1:]
if ready:
    open(ready, "w").close()
    while not os.path.exists(go):
        time.sleep(0.001)
with TestClient(app) as client:
    scope = {"client": client, "result": None}
    exec(script, scope)
with open(output, "w") as file:
    json.dump(scope["result"], file)
"""


class Start:
    """One start of the app in its own process."""

    def __init__(self, process, output_file):
        self.output, _ = process.communicate(timeout=60)
        self.started = process.returncode == 0 and output_file.exists()
        self.result = json.loads(output_file.read_text()) if self.started else None


class BackendCopy:
    def __init__(self, folder):
        self.root = folder / "backend"
        shutil.copytree(BACKEND / "app", self.root / "app")
        shutil.copytree(BACKEND / "data" / "translations", self.root / "data" / "translations")
        self.data = self.root / "data"
        self.catalog = self.data / "catalog.db"
        self.database = folder / "working.db"
        self._runs = 0

    def launch(self, script="", ready="", go="", **env):
        """`DATABASE_URL=None` leaves it unset, so the app uses its default."""
        self._runs += 1
        output = self.root.parent / f"result-{self._runs}.json"
        settings = {
            **{key: value for key, value in os.environ.items() if key != "APP_ENV" and not key.startswith("LLM_")},
            "DATABASE_URL": f"sqlite:///{self.database}",
            "JWT_SECRET_KEY": secrets.token_urlsafe(48),
            **env,
        }
        process = subprocess.Popen(
            [sys.executable, "-W", "ignore", "-c", PROBE, str(output), script, str(ready), str(go)],
            cwd=self.root, env={key: value for key, value in settings.items() if value is not None},
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
        )
        return process, output

    def start(self, script="", **env):
        return Start(*self.launch(script, **env))

    def start_ok(self, script="", **env):
        run = self.start(script, **env)
        assert run.started, run.output
        return run.result

    def start_together(self, count):
        """Start several processes that all reach the app's startup at the same moment."""
        go = self.root.parent / f"go-{self._runs}"
        ready = [self.root.parent / f"ready-{self._runs}-{number}" for number in range(count)]
        launched = [self.launch(ready=path, go=go) for path in ready]
        while not all(path.exists() for path in ready):
            assert all(process.poll() is None for process, _ in launched), "a process stopped before startup"
        go.touch()
        return [Start(*item) for item in launched]


def _plain(table, column, value):
    """JSON is compared by meaning; SQL NULL and JSON null both reach the app as None.
    SQLite stores a JSON number, such as 6 semesters, as a number and not as text."""
    is_json = isinstance(Base.metadata.tables[table].columns[column].type, JSON)
    return json.loads(value) if is_json and isinstance(value, str) else value


def catalog_rows(path, tables=CATALOG_TABLES):
    """The catalog in a database file, limited to the columns the app has."""
    with closing(sqlite3.connect(f"file:{path}?mode=ro", uri=True)) as connection:
        result = {}
        for table in tables:
            columns = sorted(Base.metadata.tables[table].columns.keys())
            order = "program_id, name" if table == "program_details" else "id"
            rows = connection.execute(f"SELECT {', '.join(columns)} FROM {table} ORDER BY {order}")
            result[table] = [{c: _plain(table, c, v) for c, v in zip(columns, row)} for row in rows]
        return result


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True).encode()).hexdigest()


def file_hash(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def raw_rows(path, tables):
    """Rows exactly as stored; a missing table is None."""
    with closing(sqlite3.connect(f"file:{path}?mode=ro", uri=True)) as connection:
        existing = {name for (name,) in connection.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
        return {
            table: connection.execute(f"SELECT * FROM {table} ORDER BY 1").fetchall() if table in existing else None
            for table in tables
        }


# --- Synthetic catalogs ---


def university(id, name, **values):
    return {"id": id, "name": name, "name_en": name, "country": "Romania", "city": "Testville", **values}


def program(id, university_id, name, **values):
    return {"id": id, "university_id": university_id, "name": name, "field": "stem", **values}


def detail(program_id, name, value, **values):
    return {"program_id": program_id, "name": name, "value": value, "basis": "editorial", **values}


OLD_CATALOG = {
    "universities": [
        university(3, "Synthetic Alpha", languages_offered=["Română", "English"], notable_features=[]),
        university(7, "Synthetic Beta", tuition_eu=1500, avg_gpa=3.25, english_programs=1),
        university(12, "Synthetic Gamma", description_en="Line one\nLine two"),
    ],
    "programs": [
        program(4, 3, "Alpha program", accreditation=["ARACIS"]),
        program(9, 7, "Beta program", strength_rating=7.5),
    ],
    "courses": [
        {"id": 5, "program_id": 4, "name": "Alpha course", "year_of_study": 1},
        {"id": 6, "program_id": 9, "name": "Beta course"},
    ],
    "admission_criteria": [{"id": 2, "university_id": 7, "requires_admission_exam": 1, "required_documents": ["ID"]}],
    "program_details": [
        detail(4, "quiz_field", "engineering"),
        detail(4, "tuition_eur", {"eu_eea": 1000}, basis="official", source_url="https://example.test/fees",
               excerpt="Synthetic: 1000 EUR", retrieved_at="2026-12-01", academic_year="2026-2027"),
        detail(9, "specializations", ["software", "ai_data"]),
    ],
}
# Beta is gone with everything it had, two names swapped places, and there are new rows.
NEW_CATALOG = {
    "universities": [
        university(3, "Synthetic Gamma", languages_offered=["Română"]),
        university(12, "Synthetic Alpha", tuition_eu=900),
        university(20, "Synthetic Delta"),
    ],
    "programs": [program(4, 20, "Moved program"), program(30, 3, "New program", teaching_format=["project_based"])],
    "courses": [{"id": 5, "program_id": 30, "name": "Alpha course", "year_of_study": 2}],
    "admission_criteria": [{"id": 8, "university_id": 20, "min_ielts_score": 6.5}],
    "program_details": [detail(4, "quiz_field", "law"), detail(30, "dorm", False, basis="official")],
}


def write_catalog(path, catalog):
    """Write a catalog file without constraints, so tests can also write invalid ones."""
    path.unlink(missing_ok=True)
    with closing(sqlite3.connect(path)) as connection:
        for table, rows in catalog.items():
            if table not in CATALOG_TABLES:
                continue
            model = Base.metadata.tables[table]
            columns = [
                f"{c.name} {'INTEGER PRIMARY KEY' if c.name == 'id' else c.type.compile()}" for c in model.columns
            ]
            connection.execute(f"CREATE TABLE {table} ({', '.join(columns)})")
            for row in rows:
                values = [json.dumps(v) if isinstance(model.columns[c].type, JSON) else v for c, v in row.items()]
                connection.execute(
                    f"INSERT INTO {table} ({', '.join(row)}) VALUES ({', '.join('?' * len(row))})", values
                )
        connection.commit()
