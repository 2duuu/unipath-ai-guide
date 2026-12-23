"""Synthetic data builders and assertions shared by the explain-results tests.

Nothing here describes a real university or student.
"""
import random
import re
import string
from dataclasses import dataclass
from datetime import datetime, timezone

from app.db import database
from app.db.database import ProgramDB, QuizResultDB, SessionLocal, StudentProfileDB, UniversityDB
from app.db.queries import UniversityDatabaseQuery
from app.domain.models import University, UserProfile
from app.quiz.initial import InterviewSystem

PROFILE_FIELDS = (
    "fields_of_interest",
    "career_focus",
    "academic_level",
    "budget_level",
    "location_preference",
    "language_preference",
)
COMPONENT_MAXIMA = {"academic": 30, "fields": 30, "budget": 20, "career": 10, "location": 10}
FACTS = ("city", "tuition_annual_eur", "languages_offered", "avg_gpa")

COMPLETE_ANSWERS = {
    "fields_of_interest": ["engineering"],
    "career_focus": "undecided",
    "academic_level": "good",
    "budget_level": "low",
    "location_preference": "romania",
    "language_preference": "either",
}

ADMISSION_WORDING = re.compile(
    r"guarantee|acceptance rate|likely to (be|get) (in\b|admitted|accepted)"
    r"|(chance|probability|likelihood|odds) of (admission|acceptance|being|getting)"
    r"|will (be admitted|be accepted|get in)|\b(safety|target|reach) (school|match|universit)",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class Uni:
    id: int
    name: str


@dataclass(frozen=True)
class Scenario:
    student_id: int
    result_id: int
    universities: list


def unique_word() -> str:
    """Letters only, so a generated name never adds a number to a statement."""
    return "".join(random.choices(string.ascii_lowercase, k=12))


def current_month() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m")


class SyntheticData:
    """Creates rows in the shared test database and removes exactly those rows."""

    def __init__(self):
        self.db = SessionLocal()
        self.student_ids = []
        self.university_ids = []

    def _add(self, row):
        self.db.add(row)
        self.db.commit()
        return row.id

    def student(self, tier="decision_clarity", **fields) -> int:
        # A large ID, so finding it in a payload cannot be a coincidence.
        student_id = self._add(
            StudentProfileDB(id=random.randint(10**8, 10**9), package_tier=tier, **fields)
        )
        self.student_ids.append(student_id)
        return student_id

    def university(self, name=None, programs=("engineering",), **fields) -> Uni:
        values = {
            "name": name or f"Synthetic University {unique_word()}",
            "city": "Testville",
            "country": "Romania",
            "tuition_annual_eur": 1000,
            "avg_gpa": 3.5,
            "languages_offered": ["Romanian", "English"],
            "description_en": "A synthetic record.",
            **fields,
        }
        university_id = self._add(UniversityDB(**values))
        self.university_ids.append(university_id)
        for field in programs:
            self._add(ProgramDB(university_id=university_id, name=f"Synthetic {field}", field=field))
        return Uni(university_id, values["name"])

    def quiz_result(self, student_id, university_names, answers=COMPLETE_ANSWERS) -> int:
        return self._add(
            QuizResultDB(
                student_profile_id=student_id,
                quiz_type="initial",
                matched_universities=university_names,
                quiz_answers=answers,
                created_at=datetime.now(timezone.utc).isoformat(),
            )
        )

    def scenario(self, universities=None, answers=COMPLETE_ANSWERS, **student) -> Scenario:
        """A student with one saved result; by default two contrasting universities."""
        if universities is None:
            universities = [
                self.university(),
                self.university(programs=("law",), country="Germany", tuition_annual_eur=20000, avg_gpa=3.9),
            ]
        student_id = self.student(**student)
        result_id = self.quiz_result(student_id, [u.name for u in universities], answers)
        return Scenario(student_id, result_id, universities)

    def add_usage(self, student_id, tokens, month=None):
        self._add(
            database.LLMUsageDB(
                student_profile_id=student_id,
                month=month or current_month(),
                task="explain_results",
                input_tokens=tokens,
                output_tokens=0,
                created_at=datetime.now(timezone.utc).isoformat(),
            )
        )

    def usage(self, student_id):
        """The usage rows of one student, read after the request committed them."""
        self.db.expire_all()
        return (
            self.db.query(database.LLMUsageDB)
            .filter(database.LLMUsageDB.student_profile_id == student_id)
            .all()
        )

    def cleanup(self):
        self.db.rollback()
        owned_by_student = [QuizResultDB]
        if hasattr(database, "LLMUsageDB"):
            owned_by_student.append(database.LLMUsageDB)
        for table in owned_by_student:
            self._delete(table, table.student_profile_id, self.student_ids)
        self._delete(StudentProfileDB, StudentProfileDB.id, self.student_ids)
        self._delete(ProgramDB, ProgramDB.university_id, self.university_ids)
        self._delete(UniversityDB, UniversityDB.id, self.university_ids)
        self.db.commit()
        self.db.close()

    def _delete(self, table, column, ids):
        self.db.query(table).filter(column.in_(ids)).delete(synchronize_session=False)


def model_reply(universities, note="") -> dict:
    """An answer that satisfies every rule in the "Model output" section of the contract."""

    def statement(text, *evidence_ids):
        return {"text": f"{text} {note}".strip(), "evidence_ids": list(evidence_ids)}

    return {
        "summary": statement(
            "These options follow the preferences you gave.",
            *[f"uni.{u.id}.score.total" for u in universities],
        ),
        "universities": [
            {
                "university_id": u.id,
                "reasons": [
                    statement(
                        "The yearly cost was compared with your budget.",
                        f"uni.{u.id}.score.budget",
                        "profile.budget_level",
                    )
                ],
                "tradeoffs": [
                    statement("Check whether the city suits you.", f"uni.{u.id}.score.location")
                ],
            }
            for u in universities
        ],
    }


def evidence_values(body) -> dict:
    return {item["id"]: item["value"] for item in body["evidence"]}


def points(value) -> float:
    """The points in "20 / 20"."""
    match = re.fullmatch(r"(\d+(?:\.\d+)?) / \d+", value)
    assert match, f"not in the 'points / maximum' format: {value!r}"
    return float(match.group(1))


def university_statements(university) -> list:
    return university["reasons"] + university["tradeoffs"]


def all_statements(body) -> list:
    return [body["summary"]] + [s for u in body["universities"] for s in university_statements(u)]


def cited(statements) -> set:
    return {evidence_id for s in statements for evidence_id in s["evidence_ids"]}


def assert_deterministic(response, reason) -> dict:
    """A 200 with a deterministic explanation in which every citation resolves."""
    assert response.status_code == 200, response.text
    body = response.json()
    assert (body["method"], body["fallback_reason"]) == ("deterministic", reason)
    assert body["summary"]["text"].strip()
    assert cited(all_statements(body)) <= set(evidence_values(body))
    return body


def profile_from(answers) -> UserProfile:
    """The profile the production quiz builds from the same answers."""
    interview = InterviewSystem()
    for question_id, answer in answers.items():
        interview.process_response(question_id, ",".join(answer) if isinstance(answer, list) else answer)
    return interview.get_profile()


def catalog_university(name) -> University:
    with UniversityDatabaseQuery() as query:
        return next(u for u in query.get_all_universities() if u.name == name)


def logged_text(caplog) -> str:
    """Everything logged except SQLAlchemy, which logs SQL only because caplog enables DEBUG."""
    return "\n".join(
        f"{record.getMessage()} {record.exc_text or ''}"
        for record in caplog.records
        if not record.name.startswith("sqlalchemy")
    )
