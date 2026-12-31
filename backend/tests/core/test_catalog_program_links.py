"""Each program in the test catalog belongs to its university.

Contract: docs/decisions/0012-catalog-program-links.md. The catalog is the invented one from before 0037. The file is only read.
"""
import sqlite3
from contextlib import closing

import pytest

from tests.core.catalog_backend import CATALOG, digest

LINKS = [
    (range(1, 8), 1, "Universitatea Politehnica din Bucuresti"),
    (range(8, 14), 23, "Universitatea Ovidius din Constanta"),
    (range(14, 21), 30, "Universitatea Alexandru Ioan Cuza din Iasi"),
    (range(21, 26), 44, "Universitatea Politehnica Timisoara"),
    (range(26, 28), 19, "Universitatea Babes-Bolyai din Cluj-Napoca"),
    (range(28, 32), 58, "Universitatea Romano-Americana din Bucuresti"),
    (range(32, 34), 5, "Universitatea din Bucuresti"),
    (range(34, 37), 6, "Universitatea de Medicina si Farmacie Carol Davila din Bucuresti"),
    (range(37, 38), 89, "Test Monolingual University"),
]
# Computed before the repair: the schema and every value, except programs.university_id.
REST_OF_CATALOG_DIGEST = "8aeb881cab6c587825ee8c73e13855328d024147b71dd0597b61ecd7d7f829a5"


@pytest.fixture(scope="module")
def catalog():
    with closing(sqlite3.connect(f"file:{CATALOG}?mode=ro", uri=True)) as connection:
        connection.row_factory = sqlite3.Row
        yield connection


@pytest.mark.parametrize("programs, university_id, university", LINKS, ids=[name for _, _, name in LINKS])
def test_programs_belong_to_their_university(catalog, programs, university_id, university):
    rows = catalog.execute(
        "SELECT programs.id FROM programs JOIN universities ON universities.id = university_id "
        "WHERE universities.id = ? AND universities.name = ? ORDER BY programs.id", (university_id, university))
    assert [row["id"] for row in rows] == list(programs)


def _rest_of_catalog(connection):
    """Every table as stored, including columns that the app does not use. `program_details` was
    added later, for quiz version 2, and has its own tests in tests/quiz_v2/test_program_data.py."""
    schema = [tuple(row) for row in connection.execute(
        "SELECT type, name, sql FROM sqlite_master WHERE tbl_name != 'program_details' ORDER BY name")]
    rows = {
        name: [dict(row) for row in connection.execute(f'SELECT * FROM "{name}" ORDER BY id')]
        for kind, name, _ in schema if kind == "table"
    }
    for program in rows["programs"]:
        del program["university_id"]
    return {"schema": schema, "rows": rows}


def test_nothing_else_in_the_catalog_changed(catalog):
    assert digest(_rest_of_catalog(catalog)) == REST_OF_CATALOG_DIGEST
