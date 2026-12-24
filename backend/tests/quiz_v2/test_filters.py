"""Filters remove programs only for known values, and say what they removed.

Contract: docs/decisions/0017-quiz-v2-questions-and-scoring.md, "Filters" and "Responses".
"""
import pytest

from tests.quiz_v2.helpers import add_university, only, part, program, program_ids

ENGLISH_B2 = [{"language": "en", "level": "B2"}]
KNOWN = {"subjects": ["art"]}  # makes every program ranked for a student who chose art
ART = {"subjects": ["art"]}
CHEAP = {"tuition_eur": {"eu_eea": 1000}, "living_costs_eur": 4000}
COSTLY = {"tuition_eur": {"eu_eea": 1001}, "living_costs_eur": 4000}


def _left(body):
    """The programs that no filter removed, best first."""
    return program_ids([*body["matches"], *body["unranked"]])


def _filtered(body):
    return {entry["filter"]: (entry["removed"], entry["only"]) for entry in body["filtered"]}


def _case(name, quick, full, fitting, breaking, notice):
    return pytest.param(name.split(":")[0], quick, full, fitting, breaking, notice, id=name)


# Name, answers, a program that fits, one that breaks the rule, and the unknown program's notice.
# Programs are (details, columns, university columns).
CASES = [
    _case("degree", {"degree": "bachelor"}, {}, ({}, {}, {}), ({}, {"degree_level": "master"}, {}), "degree_unknown"),
    _case("languages: another", {"languages": ENGLISH_B2}, {}, ({"language_level": "B2"}, {}, {}),
          ({"language_level": "B2"}, {"language": "Romanian"}, {}), "language_unknown"),
    _case("over_budget", {"budget": "up_to_5000"}, {"deal_breakers": ["over_budget"], "citizenship": "eu_eea"},
          (CHEAP, {}, {}), (COSTLY, {}, {}), "cost_unknown"),
    _case("other_country", {"countries": ["RO", "DE"]}, {"deal_breakers": ["other_country"]},
          ({}, {}, {}), ({}, {}, {"country": "France"}), "country_unknown"),
    _case("entrance_exam", {}, {"deal_breakers": ["entrance_exam"]},
          ({"entrance_exam": False}, {}, {}), ({"entrance_exam": True}, {}, {}), "entrance_exam_unknown"),
    _case("no_dorm", {}, {"deal_breakers": ["no_dorm"]},
          ({"dorm": True}, {}, {}), ({"dorm": False}, {}, {}), "dorm_unknown"),
]
# What the unknown program needs, when leaving out the details is not enough
UNKNOWN = {
    "degree": ({}, {"degree_level": None}, {}), "languages": ({"language_level": "B2"}, {"language": None}, {}),
    "other_country": ({}, {}, {"country": None})}


@pytest.mark.parametrize("name, quick, full, fitting, breaking, notice", CASES)
def test_only_a_known_value_removes_a_program(student, name, quick, full, fitting, breaking, notice):
    unknown = UNKNOWN.get(name, ({}, {}, {}))
    for number, (details, own, place) in enumerate((fitting, breaking, unknown), start=1):
        add_university(number, program(number, {**KNOWN, **details}, **own), **place)
    body = student.full({**ART, **quick}, full)
    assert sorted(_left(body)) == [1, 3]
    assert _filtered(body) == {name: (1, 1)}
    notices = {result["program_id"]: result["notices"] for result in [*body["matches"], *body["unranked"]]}
    assert notices == {1: [], 3: [notice]}


@pytest.mark.parametrize("quick, full", [
    ({}, {}),
    ({"budget": "up_to_5000", "countries": ["DE"]}, {"citizenship": "eu_eea"}),
    ({"budget": "up_to_5000", "countries": ["DE"]}, {"citizenship": "eu_eea", "deal_breakers": ["none"]}),
    ({}, {"deal_breakers": ["over_budget", "other_country"]}),  # no budget and no countries to break
    ({"budget": "no_limit", "countries": ["anywhere"]}, {"deal_breakers": ["over_budget", "other_country"]}),
], ids=["nothing-asked", "no-deal-breakers", "none", "without-the-answer", "no-limit-and-anywhere"])
def test_a_rule_that_does_not_apply_removes_nothing_and_gives_no_notice(student, quick, full):
    """Even a program that breaks every rule stays."""
    add_university(1, program(1, {**KNOWN, "tuition_eur": {"eu_eea": 90_000}, "living_costs_eur": 9000,
                                  "entrance_exam": True, "dorm": False}, degree_level=None, language=None))
    add_university(2, program(2, KNOWN), country=None)
    body = student.full({**ART, **quick}, full)
    assert sorted(_left(body)) == [1, 2]
    assert body["filtered"] == []
    assert all(result["notices"] == [] for result in [*body["matches"], *body["unranked"]])


# --- Fields ---


def test_only_programs_in_a_chosen_field_stay(student):
    """An unknown field is removed too: its row in the table says so."""
    add_university(1, program(1, {"quiz_field": "law"}), program(2, {"quiz_field": "education"}),
                   program(3, {"quiz_field": "arts_design"}), program(4))
    body = student.full({"fields": {"options": ["education", "law"], "main": "law"}})
    assert program_ids(body["matches"]) == [1, 2]
    assert _filtered(body) == {"fields": (2, 2)}


# --- Languages ---


@pytest.mark.parametrize("own, required, stays", [
    ("B1", "B1", True), ("B1", "B2", False), ("B2", "B1", True), ("B2", "C1", False), ("C1", "C1", True),
    ("C1", "C2", False), ("C2", "C2", True), ("native", "C2", True), ("native", "B1", True),
])
def test_the_required_level(student, own, required, stays):
    add_university(1, program(1, {**KNOWN, "language_level": required}))
    body = student.full({**ART, "languages": [{"language": "en", "level": own}]})
    assert _left(body) == ([1] if stays else [])
    assert _filtered(body) == ({} if stays else {"languages": (1, 1)})


@pytest.mark.parametrize("own, language, notices", [
    ("B1", "English", ["language_level_unknown"]), ("C1", "English", ["language_level_unknown"]),
    ("C2", "English", []), ("native", "English", []),  # no required level could be too high
    ("B1", None, ["language_unknown"]), ("native", None, ["language_unknown"]),
    ("B1", "Klingon", ["language_unknown"]),  # a name that is not in the fixed list
])
def test_an_unknown_language_or_level_is_one_notice(student, own, language, notices):
    add_university(1, program(1, KNOWN, language=language))
    body = student.full({**ART, "languages": [{"language": "en", "level": own}]})
    assert only(body)["notices"] == notices
    assert body["filtered"] == []


@pytest.mark.parametrize("name, code", [
    ("English", "en"), ("Romanian", "ro"), ("German", "de"), ("French", "fr"), ("Hungarian", "hu"), ("Spanish", "es"),
    ("Italian", "it"), ("Dutch", "nl")])
def test_language_names_become_codes(student, name, code):
    add_university(1, program(1, {**KNOWN, "language_level": "B2"}, language=name))
    results = {own: _left(student.full({**ART, "languages": [{"language": own, "level": "C1"}]}))
               for own in (code, "ro" if code == "en" else "en")}
    assert list(results.values()) == [[1], []]


@pytest.mark.parametrize("languages, stays", [
    ([("de", "C1")], [2]), ([("ro", "native"), ("fr", "B2")], [3]), ([("en", "C2"), ("ro", "native")], [1, 3]),
    ([("hu", "native")], []),
])
def test_the_teaching_language_must_be_one_of_the_students(student, languages, stays):
    add_university(1, *[
        program(number, {**KNOWN, "language_level": "B2"}, language=language)
        for number, language in enumerate(("English", "German", "Romanian"), start=1)])
    answer = [{"language": language, "level": level} for language, level in languages]
    assert _left(student.full({**ART, "languages": answer})) == stays


@pytest.mark.parametrize("language, level, stays", [("en", "B2", True), ("ro", "B2", True), ("de", "C2", False)])
def test_one_fitting_teaching_language_is_enough(student, language, level, stays):
    add_university(1, program(1, {**KNOWN, "language_level": "B2"}, language="Romanian, English"))
    body = student.full({**ART, "languages": [{"language": language, "level": level}]})
    assert bool(_left(body)) == stays


@pytest.mark.parametrize("language, own, required, notices", [
    ("Romanian, Klingon", ("en", "C2"), "B2", ["language_unknown"]),
    ("Romanian, Klingon", ("en", "B1"), None, ["language_unknown"]),
    ("English, Klingon", ("en", "B1"), "C1", ["language_unknown"]),  # the known one needs a higher level
    ("English, Klingon", ("en", "C1"), "B2", []),  # one fits, so the other does not matter
    ("Romanian, German", ("en", "C2"), "B2", None),
], ids=["no-known-one-fits", "level-unknown-too", "level-too-low", "one-fits", "all-known"])
def test_a_program_stays_if_an_unknown_teaching_language_could_fit(student, language, own, required, notices):
    add_university(1, program(1, {**KNOWN, **({"language_level": required} if required else {})}, language=language))
    body = student.full({**ART, "languages": [{"language": own[0], "level": own[1]}]})
    if notices is None:
        assert (_left(body), _filtered(body)) == ([], {"languages": (1, 1)})
    else:
        assert (only(body)["notices"], body["filtered"]) == (notices, [])


# --- Degree and citizenship ---


def test_the_catalogs_capital_letters_do_not_change_the_degree(student):
    """One program in today's catalog is stored as "Bachelor"."""
    add_university(1, program(1, KNOWN, degree_level="Bachelor"))
    assert _left(student.full({**ART, "degree": "bachelor"})) == [1]


@pytest.mark.parametrize("degree, stays", [("doctorate", [1, 2, 3]), ("master", [4])])
def test_phd_is_a_doctorate(student, degree, stays):
    add_university(1, *[program(number, KNOWN, degree_level=level)
                        for number, level in enumerate(("phd", "PhD", "doctorate", "master"), start=1)])
    assert _left(student.full({**ART, "degree": degree})) == stays


def test_a_country_that_is_not_in_the_fixed_list_is_unknown(student):
    add_university(1, program(1, KNOWN), country="Atlantis")
    body = student.full({**ART, "countries": ["RO"]}, {"deal_breakers": ["other_country"]})
    assert only(body)["notices"] == ["country_unknown"]
    assert part(only(body), "country")["status"] == "unknown"


@pytest.mark.parametrize("citizenship, stays", [("eu_eea", True), ("other", False), (None, True)])
def test_the_budget_filter_uses_the_students_fee(student, citizenship, stays):
    add_university(1, program(1, {**KNOWN, "tuition_eur": {"eu_eea": 1000, "other": 1001}, "living_costs_eur": 4000}))
    body = student.full({**ART, "budget": "up_to_5000"}, {"deal_breakers": ["over_budget"], "citizenship": citizenship})
    assert bool(_left(body)) == stays


# --- Counts ---


def _add_programs_that_break_rules():
    """1 fits. 2 breaks the exam rule, 3 the dorm rule, 4 both, 5 the degree and dorm rules."""
    rules = {1: (False, True), 2: (True, True), 3: (False, False), 4: (True, False), 5: (False, False)}
    add_university(1, *[
        program(number, {**KNOWN, "entrance_exam": exam, "dorm": dorm},
                degree_level="master" if number == 5 else "bachelor")
        for number, (exam, dorm) in rules.items()])


DEAL_BREAKERS = {"deal_breakers": ["no_dorm", "entrance_exam"]}


def test_filters_count_what_they_remove_and_what_only_they_remove(student):
    _add_programs_that_break_rules()
    body = student.full({**ART, "degree": "bachelor"}, DEAL_BREAKERS)
    assert _left(body) == [1]
    # In the table's order, not in the order of the answer
    assert body["filtered"] == [
        {"filter": "degree", "removed": 1, "only": 0},
        {"filter": "entrance_exam", "removed": 2, "only": 1},
        {"filter": "no_dorm", "removed": 3, "only": 1},
    ]


def test_only_is_what_relaxing_one_filter_brings_back(student):
    _add_programs_that_break_rules()
    quick = {**ART, "degree": "bachelor"}
    assert _left(student.full(quick, {"deal_breakers": ["entrance_exam"]})) == [1, 3]
    assert _left(student.full(quick, {"deal_breakers": ["no_dorm"]})) == [1, 2]


def test_no_match_names_the_filters_and_relaxes_nothing(student):
    add_university(1, program(1, {**KNOWN, "quiz_field": "law"}, language="Romanian"))
    quick = {**ART, "fields": {"options": ["education"]}, "languages": ENGLISH_B2}
    body = student.full(quick)
    assert (body["matches"], body["unranked"]) == ([], [])
    assert body["total"] == {"ranked": 0, "unranked": 0}
    assert _filtered(body) == {"fields": (1, 0), "languages": (1, 0)}


def test_an_empty_catalog_is_not_an_error(student):
    body = student.full({**ART, "degree": "bachelor"})
    assert (body["matches"], body["unranked"], body["filtered"]) == ([], [], [])


def test_a_filter_does_not_change_the_scores(student):
    add_university(1, program(1, {**KNOWN, "dorm": True}), program(2, {**KNOWN, "dorm": False}))
    before = student.full(ART)["matches"]
    after = student.full(ART, {"deal_breakers": ["no_dorm"]})["matches"]
    assert program_ids(before) == [1, 2]
    assert after == before[:1]
    assert part(after[0], "support")["status"] == "not_asked"
