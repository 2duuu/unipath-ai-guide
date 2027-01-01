"""The backend's settings on a host: DATABASE_URL, ALLOWED_ORIGINS and CLIENT_ADDRESS_HEADER
(docs/decisions/0038-hosting-on-free-plans.md).

They are read when the backend starts, so each case starts the real app in its own process, on a copy of
the backend with its own database. Every address and password is invented, and nothing is contacted.
"""
import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

import pytest

from tests.core.catalog_backend import BACKEND, OLD_CATALOG, BackendCopy, write_catalog

PASSWORD = "synthetic-secret-51c9"
SITE, WWW = "https://unihub.example.test", "https://www.unihub.example.test"
LOCALHOST = [f"http://localhost:{port}" for port in (3000, 5173, 8080, 8081, 8082, 8083, 8084)]
STRANGERS = ["https://evil.example.test", "http://unihub.example.test", "http://localhost:9999", "null"]
SETTINGS = dict.fromkeys(("ALLOWED_ORIGINS", "CLIENT_ADDRESS_HEADER", "QUIZ_VERSION", "QUIZ_SAMPLE_DATA", "COST_SAMPLE_DATA"))


@pytest.fixture
def start(tmp_path):
    """Starts several cases at once: {name: (settings, script)} gives {name: Start}."""
    def start(cases):
        def one(number, settings, script):
            copy = BackendCopy(tmp_path / str(number))
            write_catalog(copy.catalog, OLD_CATALOG)
            run = copy.start(script, **{**SETTINGS, **settings})
            run.files = {path.name for path in copy.data.iterdir()}
            return run

        for number in range(len(cases)):
            (tmp_path / str(number)).mkdir()
        with ThreadPoolExecutor(max_workers=4) as pool:
            return dict(zip(cases, pool.map(lambda item: one(item[0], *item[1]), enumerate(cases.values()))))

    return start


def _results(runs):
    for name, run in runs.items():
        assert run.started, f"{name}: {run.output[-1500:]}"
    return {name: run.result for name, run in runs.items()}


def _assert_refused(run, variable, *hidden):
    assert not run.started, "the backend started"
    # The lines of a traceback are code, which can name the variable without telling anyone what is wrong.
    message = "\n".join(line for line in run.output.splitlines() if not line.startswith("  "))
    assert variable in message, run.output[-1500:]
    for value in hidden:
        assert value not in run.output, "the value was printed"


# --- DATABASE_URL ---

URL_SCRIPT = """
from app.db.database import engine
result = [engine.url.drivername, engine.url.render_as_string(hide_password=False)]
"""
NEON = f"synthetic_owner:{PASSWORD}%40x@ep-synthetic-1.eu-central-1.aws.neon.test/neondb?channel_binding=require&sslmode=require"


def test_addresses_as_neon_shows_them_use_the_psycopg_3_driver():
    """Without starting, because nothing is at these addresses."""


    for scheme in ("postgres", "postgresql", "postgresql+psycopg"):
        script = ("from app.db.database import engine; "
                  "print(engine.url.render_as_string(hide_password=False), type(engine.dialect).__module__)")
        run = subprocess.run(
            [sys.executable, "-W", "ignore", "-c", script], cwd=BACKEND, capture_output=True, text=True, timeout=60,
            env={"PATH": "", "DATABASE_URL": f"{scheme}://{NEON}", "APP_ENV": "production"})
        assert run.stdout.split() == [f"postgresql+psycopg://{NEON}", "sqlalchemy.dialects.postgresql.psycopg"], (scheme, run.stderr[-800:])


def test_an_address_that_names_a_driver_is_unchanged_and_sqlite_is_allowed_everywhere(start, tmp_path):
    """Regression guard: an explicit address works as today, in production too."""
    addresses = {
        (scheme, environment): f"{scheme}:///{tmp_path / f'{number}.db'}"
        for number, (scheme, environment) in enumerate(
            (scheme, environment) for scheme in ("sqlite", "sqlite+pysqlite") for environment in (None, "production"))
    }
    runs = start({key: ({"DATABASE_URL": address, "APP_ENV": key[1]}, URL_SCRIPT) for key, address in addresses.items()})
    assert _results(runs) == {key: [key[0], address] for key, address in addresses.items()}


def test_without_an_address_development_uses_the_local_file(start):
    runs = start({value: ({"DATABASE_URL": value}, URL_SCRIPT) for value in (None, "", " \t")})
    for value, (driver, address) in _results(runs).items():
        assert (driver, address.replace("\\", "/").split("/")[-2:]) == ("sqlite", ["data", "app.db"]), repr(value)
        assert "app.db" in runs[value].files


def test_without_an_address_production_does_not_start(start):
    cases = {(value, environment): ({"DATABASE_URL": value, "APP_ENV": environment}, "")
             for value, environment in ((None, "production"), ("", "production"), (" \t", "production"), (None, " Production\t"))}
    for case, run in start(cases).items():
        _assert_refused(run, "DATABASE_URL")
        assert "app.db" not in run.files, case


def test_an_address_that_cannot_be_used_is_not_printed(start):
    addresses = {
        "no address": f"synthetic {PASSWORD}",
        "a port that is not a number": f"postgres://synthetic_owner:{PASSWORD}@db.example.test:port/neondb",
        "an unknown database": f"synthetic://synthetic_owner:{PASSWORD}@db.example.test/neondb",
    }
    for name, run in start({name: ({"DATABASE_URL": address}, "") for name, address in addresses.items()}).items():
        _assert_refused(run, "DATABASE_URL", addresses[name], PASSWORD, "synthetic_owner")


def test_the_password_is_not_printed_when_the_server_does_not_answer(start):
    """Port 9 of this machine refuses the connection at once. Regression guard."""
    address = f"postgresql://synthetic_owner:{PASSWORD}@127.0.0.1:9/neondb"
    [run] = start({"closed": ({"DATABASE_URL": address}, "")}).values()
    assert not run.started
    assert "psycopg2" not in run.output, "the other driver was used"
    assert PASSWORD not in run.output and address not in run.output


# --- ALLOWED_ORIGINS ---

ORIGINS_SCRIPT = f"""
result = []
for origin in {[SITE, WWW, "http://127.0.0.1:4173", *LOCALHOST, *STRANGERS]!r}:
    answer = client.get("/api/health", headers={{"Origin": origin}})
    asked = client.options("/api/auth/me", headers={{
        "Origin": origin, "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "authorization"}})
    allowed = [each.headers.get("access-control-allow-origin") for each in (answer, asked)]
    assert answer.status_code == 200 and allowed in ([origin] * 2, [None] * 2), (origin, allowed)
    if allowed[0]:
        result.append(origin)
"""


def test_the_allowed_websites(start):
    cases = {
        "unset": (None, None, LOCALHOST), "empty": ("", None, LOCALHOST), "blank": (" \t", "development", LOCALHOST),
        "production unset": (None, "production", []), "production blank": ("  ", " PRODUCTION ", []),
        "one": (SITE, None, [SITE]), "one in production": (SITE, "production", [SITE]),
        "several": (f" {SITE}/ ,{WWW},  http://127.0.0.1:4173/ ", "production", [SITE, WWW, "http://127.0.0.1:4173"]),
        "localhost that is named": (f"{SITE},http://localhost:5173", "production", [SITE, "http://localhost:5173"]),
    }
    results = _results(start({
        name: ({"ALLOWED_ORIGINS": value, "APP_ENV": environment}, ORIGINS_SCRIPT) for name, (value, environment, _) in cases.items()}))
    assert results == {name: allowed for name, (*_, allowed) in cases.items()}


@pytest.mark.parametrize("values", [
    ["*", f"{SITE},*", "https://*.synthetic-9f3.test", "null"],
    ["synthetic-9f3.test", "//synthetic-9f3.test", "ftp://synthetic-9f3.test", "https:synthetic-9f3.test", "https://", "https://:443"],
    ["https://synthetic-9f3.test/path", "https://synthetic-9f3.test?x=1", "https://synthetic-9f3.test#x", "https://synthetic-9f3.test/?"],
    ["https://synthetic-9f3:word@unihub.example.test", "https://synthetic-9f3.test:port", "https://synthetic-9f3.test:99999",
     "https://synthetic-9f3.test https://unihub.example.test", f"{SITE};https://synthetic-9f3.test"],
], ids=["any website", "no http address", "more than a host", "no single host and port"])
def test_anything_else_as_a_website_stops_the_start(start, values):
    for value, run in start({value: ({"ALLOWED_ORIGINS": value}, "") for value in values}).items():
        assert not run.started, f"started with {value}"
        _assert_refused(run, "ALLOWED_ORIGINS", "synthetic-9f3")


# --- CLIENT_ADDRESS_HEADER ---

# `fail` gives 50 wrong sign-ins with an invented name each, and `status` is the next one's answer.
ADDRESS_SCRIPT = """
import itertools, os, pathlib
from starlette.testclient import TestClient as Client
from app.main import app

names = itertools.count()

def status(headers={}, connection="198.51.100.1"):
    body = {"username": f"synthetic_ghost_{next(names)}", "password": "synthetic-wrong-1"}
    return Client(app, client=(connection, 50000)).post("/api/auth/login", json=body, headers=headers).status_code

def fail(headers=lambda number: {}, **connection):
    assert {status(headers(number), **connection) for number in range(50)} == {401}

result = {}
"""
OWN = "CF-Connecting-IP"


def _address_case(script, header=OWN):
    return {"CLIENT_ADDRESS_HEADER": header}, ADDRESS_SCRIPT + script


def test_the_visitors_address_from_the_header_of_the_host(start):
    cases = {
        "the header counts, whatever the connection": _address_case("""
fail(lambda n: {"CF-Connecting-IP": "203.0.113.5"})
result = [status({"CF-Connecting-IP": "203.0.113.5"}, "198.51.100.2"), status({"CF-Connecting-IP": "203.0.113.6"}), status()]
"""),
        "in another spelling of its name": _address_case("""
fail(lambda n: {"CF-Connecting-IP": "203.0.113.5"})
result = [status({"CF-Connecting-IP": "203.0.113.5"}, "198.51.100.2"), status({"CF-Connecting-IP": "203.0.113.6"}), status()]
""", "cf-connecting-ip"),
        "version 6": _address_case("""
fail(lambda n: {"CF-Connecting-IP": ["2001:db8::1", "2001:DB8:0:0:0:0:0:1"][n % 2]})
result = [status({"CF-Connecting-IP": "2001:db8::1"}, "198.51.100.2"), status({"CF-Connecting-IP": "2001:db8::2"}), status()]
"""),
    }
    assert _results(start(cases)) == dict.fromkeys(cases, [429, 401, 401])


def test_headers_that_a_visitor_can_write_do_not_count(start):
    forged = """{name: f"203.0.113.{n}" for name in ("X-Forwarded-For", "X-Real-IP", "True-Client-IP", "Forwarded")}"""
    cases = {
        # The same address of the host with other forged ones, and then a forged one of the limited visitor.
        "with the host's header": _address_case(f"""
fail(lambda n: {{"CF-Connecting-IP": "192.0.2.9", **{forged}}})
n = 200
result = [status({{"CF-Connecting-IP": "192.0.2.9", **{forged}}}), status({{"X-Forwarded-For": "192.0.2.9", "CF-Connecting-IP": "192.0.2.10"}})]
"""),
        "without the host's header": _address_case(f"""
fail(lambda n: {forged})
n = 200
result = [status({forged}), status({{"X-Forwarded-For": "198.51.100.1"}}, "198.51.100.2")]
"""),
        # Regression guards: without the setting no header is read.
        **{f"no setting ({value!r})": _address_case(f"""
fail(lambda n: {{"CF-Connecting-IP": f"203.0.113.{{n}}", **{forged}}})
n = 200
result = [status({{"CF-Connecting-IP": "203.0.113.200"}}), status({{"CF-Connecting-IP": "198.51.100.1"}}, "198.51.100.2")]
""", value) for value in (None, "", "  ")},
    }
    assert _results(start(cases)) == dict.fromkeys(cases, [429, 401])


def test_without_one_address_in_the_header_the_connection_counts(start):
    garbage = ["", "synthetic", "203.0.113.5, 203.0.113.6", "203.0.113.5 203.0.113.6", "203.0.113.5:443", "999.1.1.1", "203.0.113.0/24",
               "2001:db8::zz", "[2001:db8::1]", "1", "localhost", "a" * 5000, "' OR 1=1 --", "203.0.113.5;x"]
    cases = {
        "missing": _address_case("fail()\nresult = [status(), status(connection='198.51.100.2'), status({'CF-Connecting-IP': '203.0.113.5'})]"),
        "not an address": _address_case(f"""
garbage = {json.dumps(garbage)}
fail(lambda n: {{"CF-Connecting-IP": garbage[n % len(garbage)]}})
limited = {{status({{"CF-Connecting-IP": each}}) for each in garbage}} | {{status()}}
assert limited == {{429}}, limited
result = [429, status({{"CF-Connecting-IP": garbage[1]}}, "198.51.100.2"), status({{"CF-Connecting-IP": "203.0.113.5"}})]
"""),
    }
    assert _results(start(cases)) == dict.fromkeys(cases, [429, 401, 401])


def test_the_address_from_the_header_is_not_stored_readably(start):
    settings, script = _address_case("""
status({"CF-Connecting-IP": "203.0.113.5"})
from app.db.database import LoginFailureDB, SessionLocal
with SessionLocal() as db:
    rows = [(row.key, row.failed_at) for row in db.query(LoginFailureDB)]
result = [len(rows), "203.0.113.5" in str(rows), len({key for key, _ in rows})]
""")
    assert _results(start({"stored": (settings, script)})) == {"stored": [2, False, 2]}
