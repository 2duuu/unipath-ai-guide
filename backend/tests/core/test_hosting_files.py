"""What `render.yaml` tells the host of the API (docs/decisions/0038-hosting-on-free-plans.md, "Files for the hosts").

The website's file: frontend/src/lib/wrangler.test.ts.
"""
import re
from pathlib import Path

import pytest
import yaml  # installed with uvicorn[standard]

FILE = Path(__file__).resolve().parents[3] / "render.yaml"


@pytest.fixture
def blueprint():
    assert FILE.is_file(), "render.yaml is missing"
    return yaml.safe_load(FILE.read_text(encoding="utf-8"))


@pytest.fixture
def service(blueprint):
    assert set(blueprint) <= {"services", "previews"}, "only the API is there: no database, no group of settings"
    [service] = blueprint["services"]
    return service


@pytest.fixture
def settings(service):
    found = {each["key"]: {key: value for key, value in each.items() if key != "key"} for each in service["envVars"]}
    assert len(found) == len(service["envVars"]), "a setting is there twice"
    return found


def test_one_free_web_service_in_frankfurt(service):
    expected = {"type": "web", "runtime": "python", "plan": "free", "region": "frankfurt", "rootDir": "backend", "healthCheckPath": "/api/health"}
    assert {name: service.get(name) for name in expected} == expected
    assert "disk" not in service and service.get("numInstances", 1) == 1 and "scaling" not in service, "these cost money"


def test_every_change_of_main_is_deployed(service):
    """CI passes before a merge; a check of another service does not hold back the API (0038)."""
    assert (service["branch"], service["autoDeployTrigger"]) == ("main", "commit")
    assert "autoDeploy" not in service, "the older setting"


def test_the_server_gets_the_hosts_port_and_reads_no_forwarded_address(service):
    command = service["startCommand"].split()
    assert "app.main:app" in command and "--no-proxy-headers" in command
    assert command[command.index("--host") + 1] == "0.0.0.0"
    assert command[command.index("--port") + 1].strip("\"'") in ("$PORT", "${PORT}")
    assert not {"--proxy-headers", "--forwarded-allow-ips", "--reload"} & {word.split("=")[0] for word in command}
    assert re.search(r"-r\s+requirements\.txt\b", service["buildCommand"])


def test_the_settings_of_the_backend(settings):
    assert settings["APP_ENV"] == {"value": "production"}
    assert settings["CLIENT_ADDRESS_HEADER"] == {"value": "CF-Connecting-IP"}


def test_secrets_are_made_by_the_host_or_entered_by_the_owner(settings):
    assert settings["JWT_SECRET_KEY"] == {"generateValue": True}
    assert settings["DATABASE_URL"] == settings["ALLOWED_ORIGINS"] == {"sync": False}
    assert not re.search(r"postgres(ql)?(\+\w+)?://|neon\.tech|BEGIN [A-Z ]*KEY", FILE.read_text(encoding="utf-8"))


def test_ai_and_invented_data_stay_off(settings):
    """Python's version is the only other setting that the host may need."""
    assert set(settings) <= {"APP_ENV", "CLIENT_ADDRESS_HEADER", "JWT_SECRET_KEY", "DATABASE_URL", "ALLOWED_ORIGINS", "PYTHON_VERSION"}
    assert "LLM_" not in "".join(settings)
