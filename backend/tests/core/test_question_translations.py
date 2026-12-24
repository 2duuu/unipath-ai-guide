"""
Quiz questions in the student's interface language (English or Romanian).

Contract (docs/decisions/0002-translated-quiz-questions.md):
- GET /api/questions/initial and /api/questions/extended read the
  Accept-Language header. Romanian ("ro", "ro-RO", ...) gets Romanian text;
  anything else, or no header, gets English. The language is never taken
  from the URL.
- Responses carry Content-Language and Vary: Accept-Language.
- Only display text changes: question text, option labels ("labels") and
  option descriptions. Question IDs, option IDs, types and fields are
  identical in every language, so answers and scoring are unaffected.
- Every question has a label and a description for every option, in both
  languages, and Romanian text uses comma-below s/t.
- Course and program names inside course-interest questions are catalog
  records and are shown as stored; only the surrounding wording changes.
"""
import copy

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine

from app.db.database import Base, SessionLocal, StudentProfileDB
from app.domain.models import FieldOfInterest, UserProfile
from app.quiz.extended import ExtendedInterviewSystem
from app.quiz.initial import InterviewSystem
from tests.core.quiz_profile_tokens import profile_headers

def _translations():
    # Imported inside each test so a missing module fails the tests that need
    # it, not the collection of the whole file.
    from app.quiz import translations as module
    return module


STRUCTURAL_KEYS = ("id", "type", "field", "options", "min", "max", "step", "course_id")
CEDILLA = set("şţŞŢ")


def initial_questions():
    return InterviewSystem().get_interview_questions()


def extended_questions_for_every_field():
    """Static extended questions for every primary field, without duplicates."""
    seen = {}
    for field in FieldOfInterest:
        profile = UserProfile()
        profile.fields_of_interest = [field]
        for question in ExtendedInterviewSystem(profile).get_extended_questions():
            seen.setdefault(question["id"], question)
    return list(seen.values())


def all_static_questions():
    return initial_questions() + extended_questions_for_every_field()


# --- Accept-Language resolution -------------------------------------------

@pytest.mark.parametrize(
    "header, expected",
    [
        (None, "en"),
        ("", "en"),
        ("ro", "ro"),
        ("ro-RO", "ro"),
        ("RO-ro", "ro"),
        ("ro-RO,ro;q=0.9,en-US;q=0.8,en;q=0.7", "ro"),
        ("en-GB,en;q=0.9", "en"),
        ("fr-FR,fr;q=0.9", "en"),
        ("fr;q=0.9, ro;q=0.5", "ro"),
        ("en;q=0.4, ro;q=0.8", "ro"),
        ("ro;q=0", "en"),
        ("*", "en"),
        ("not a language header;;;", "en"),
    ],
)
def test_resolve_language(header, expected):
    assert _translations().resolve_language(header) == expected


# --- Localizing question lists --------------------------------------------

@pytest.mark.parametrize("language", ["en", "ro"])
def test_localizing_keeps_ids_options_and_types(language):
    questions = all_static_questions()
    localized = _translations().localize_questions(questions, language)
    assert len(localized) == len(questions)
    for original, result in zip(questions, localized):
        for key in STRUCTURAL_KEYS:
            assert result.get(key) == original.get(key), (original["id"], key)


def test_localizing_does_not_mutate_the_input():
    questions = initial_questions()
    before = copy.deepcopy(questions)
    _translations().localize_questions(questions, "ro")
    assert questions == before


def test_english_text_is_unchanged():
    questions = all_static_questions()
    localized = _translations().localize_questions(questions, "en")
    for original, result in zip(questions, localized):
        assert result["question"] == original["question"]
        assert result["descriptions"] == original.get("descriptions", {})


@pytest.mark.parametrize("language", ["en", "ro"])
def test_every_option_has_a_label_and_description(language):
    localized = _translations().localize_questions(all_static_questions(), language)
    for question in localized:
        options = question.get("options") or []
        assert set(question["labels"]) == set(options), question["id"]
        assert set(question["descriptions"]) == set(options), question["id"]
        for option in options:
            assert question["labels"][option].strip(), (question["id"], option)
            assert question["descriptions"][option].strip(), (question["id"], option)


def test_english_labels_match_the_current_option_wording():
    """English labels are the option IDs in words, as the quiz showed them before."""
    localized = _translations().localize_questions(initial_questions(), "en")
    by_id = {q["id"]: q for q in localized}
    assert by_id["program_duration"]["labels"]["bachelor"] == "bachelor"
    assert by_id["fields_of_interest"]["labels"]["arts_humanities"] == "arts humanities"


def test_every_static_question_is_translated_to_romanian():
    questions = all_static_questions()
    localized = _translations().localize_questions(questions, "ro")
    untranslated = []
    for original, result in zip(questions, localized):
        if result["question"] == original["question"]:
            untranslated.append(f"{original['id']}: question")
        for option in original.get("options") or []:
            if result["descriptions"][option] == original["descriptions"][option]:
                untranslated.append(f"{original['id']}.{option}: description")
            if result["labels"][option] == option.replace("_", " "):
                untranslated.append(f"{original['id']}.{option}: label")
    # Words that are the same in both languages (for example "STEM", "IT").
    allowed = _translations().SAME_IN_BOTH_LANGUAGES
    untranslated = [u for u in untranslated if u.split(":")[0] not in allowed]
    assert untranslated == []


def test_romanian_samples_read_naturally():
    by_id = {q["id"]: q for q in _translations().localize_questions(initial_questions(), "ro")}
    assert by_id["program_duration"]["question"] == "Ce tip de program de studii te interesează?"
    assert by_id["program_duration"]["labels"]["bachelor"] == "licență"
    assert by_id["location_preference"]["descriptions"]["romania"] == "România"


def test_romanian_uses_comma_below_letters():
    localized = _translations().localize_questions(all_static_questions(), "ro")
    texts = []
    for question in localized:
        texts.append(question["question"])
        texts.extend(question["labels"].values())
        texts.extend(question["descriptions"].values())
    assert [t for t in texts if CEDILLA & set(t)] == []


def test_unknown_question_falls_back_to_english_text():
    question = {
        "id": "brand_new_question",
        "question": "A question nobody translated yet?",
        "type": "choice",
        "field": "x",
        "options": ["yes_please"],
        "descriptions": {"yes_please": "Yes, please"},
    }
    [result] = _translations().localize_questions([question], "ro")
    assert result["question"] == question["question"]
    assert result["descriptions"] == question["descriptions"]
    assert result["labels"] == {"yes_please": "yes please"}


# --- Course-interest questions --------------------------------------------

def course_question(course="Algoritmi și structuri de date", program="Calculatoare", university="Example University", city="Cluj-Napoca"):
    return _translations().course_interest_question(
        course_id=42,
        course_name=course,
        program_name=program,
        university_name=university,
        university_location=city,
    )


def test_course_question_keeps_its_structure():
    question = course_question()
    assert question["id"] == "course_interest_42"
    assert question["type"] == "choice"
    assert question["field"] == "course_preferences"
    assert question["course_id"] == 42
    assert question["options"] == ["high", "medium", "low", "none"]


def test_course_question_in_english_matches_previous_wording():
    question = course_question(course="Algorithms", program="Computer Science", university="Example University", city="Cluj-Napoca")
    assert question["question"] == (
        "Rate your interest in this course:\n\n"
        '"Algorithms" - Part of "Computer Science" program\n'
        "Example University - Cluj-Napoca\n"
    )
    assert question["descriptions"]["high"] == "High - Very interested, would definitely apply"


def test_course_question_in_romanian_keeps_catalog_names():
    [localized] = _translations().localize_questions([course_question()], "ro")
    assert localized["question"].startswith("Cât de mult te interesează acest curs?")
    assert '"Algoritmi și structuri de date"' in localized["question"]
    assert '"Calculatoare"' in localized["question"]
    assert "Example University - Cluj-Napoca" in localized["question"]
    assert localized["labels"]["high"] == "mult"
    assert localized["options"] == ["high", "medium", "low", "none"]


def test_course_names_cannot_inject_formatting():
    """Catalog text is inserted as data; braces are not treated as placeholders."""
    [localized] = _translations().localize_questions([course_question(course="Intro {program_name} {0}")], "ro")
    assert '"Intro {program_name} {0}"' in localized["question"]


def test_extended_system_builds_course_questions_with_the_shared_helper():
    """The extended quiz must use course_interest_question so its text is translatable."""
    import inspect

    source = inspect.getsource(ExtendedInterviewSystem.get_course_interest_questions)
    assert "course_interest_question(" in source


# --- API ------------------------------------------------------------------

@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setenv("QUIZ_VERSION", "1")  # these are version 1's questions
    from app.api.routes import quiz

    app = FastAPI()
    app.include_router(quiz.router)
    return TestClient(app)


def test_initial_questions_default_to_english(client):
    response = client.get("/api/questions/initial")
    assert response.status_code == 200
    first = response.json()["questions"][0]
    assert first["question"] == "What type of degree program are you interested in?"
    assert first["labels"]["bachelor"] == "bachelor"
    assert response.headers["content-language"] == "en"
    assert "accept-language" in response.headers["vary"].lower()


def test_initial_questions_in_romanian(client):
    response = client.get("/api/questions/initial", headers={"Accept-Language": "ro-RO,ro;q=0.9"})
    assert response.status_code == 200
    questions = response.json()["questions"]
    assert questions[0]["question"] == "Ce tip de program de studii te interesează?"
    assert response.headers["content-language"] == "ro"
    english = client.get("/api/questions/initial").json()["questions"]
    assert [q["id"] for q in questions] == [q["id"] for q in english]
    assert [q["options"] for q in questions] == [q["options"] for q in english]


def test_unsupported_language_gets_english(client):
    response = client.get("/api/questions/initial", headers={"Accept-Language": "de-DE"})
    assert response.json()["questions"][0]["question"] == "What type of degree program are you interested in?"
    assert response.headers["content-language"] == "en"


def test_language_query_parameter_is_ignored(client):
    """The language comes from the header only, never from the URL."""
    response = client.get("/api/questions/initial?lang=ro")
    assert response.json()["questions"][0]["question"] == "What type of degree program are you interested in?"
    assert response.headers["content-language"] == "en"


def test_extended_questions_follow_the_header(client, tmp_path, monkeypatch):
    test_engine = create_engine(f"sqlite:///{tmp_path / 'questions.db'}")
    Base.metadata.create_all(bind=test_engine)
    monkeypatch.setitem(SessionLocal.kw, "bind", test_engine)
    with SessionLocal() as db:
        profile = StudentProfileDB(
            program_duration="bachelor", language_preference="either", fields_of_interest=["engineering"]
        )
        db.add(profile)
        db.commit()
        headers = profile_headers(profile.id)
    # No catalog in this test: skip the course-interest questions.
    monkeypatch.setattr(ExtendedInterviewSystem, "get_course_interest_questions", lambda self, max_courses=10: [])

    english = client.get("/api/questions/extended", headers=headers)
    romanian = client.get("/api/questions/extended", headers={**headers, "Accept-Language": "ro"})
    assert english.status_code == romanian.status_code == 200
    en_questions = english.json()["questions"]
    ro_questions = romanian.json()["questions"]
    assert [q["id"] for q in ro_questions] == [q["id"] for q in en_questions]
    assert ro_questions[0]["question"] != en_questions[0]["question"]
    assert romanian.headers["content-language"] == "ro"
    assert all("labels" in q for q in ro_questions)
