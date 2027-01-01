"""A synthetic catalog and a student who takes version 2 over HTTP. Every value is invented."""
from app.db.database import CourseDB, ProgramDB, SessionLocal, UniversityDB
from tests.core.access_contract import sign_in
from tests.core.quiz_profile_tokens import HEADER

QUICK, SUBMIT_QUICK = "/api/questions/initial", "/api/submit/initial"
FULL, SUBMIT_FULL = "/api/questions/extended", "/api/submit/extended"


def program(id, details=None, courses=(), **columns):
    """A program for `add_university`. `details` are its known values; every other one is unknown."""
    return {
        "id": id, "details": details or {}, "courses": courses,
        "name": f"Program {id}", "field": "stem", "degree_level": "bachelor", "duration_years": 3,
        "language": "English", **columns,
    }


def add_university(id, *programs, **columns):
    # Imported here so that the missing table fails the tests, not their collection.
    from app.db.database import ProgramDetailDB

    values = {"name": f"University {id}", "city": "Iasi", "country": "Romania", **columns}
    with SessionLocal() as db:
        db.add(UniversityDB(id=id, **values))
        db.flush()  # PostgreSQL wants the university before its programs, and a program before its details
        for given in programs:
            given = dict(given)
            details, courses = given.pop("details"), given.pop("courses")
            db.add(ProgramDB(university_id=id, **given))
            db.flush()
            db.add_all(CourseDB(id=number, program_id=given["id"], name=f"Course {number}") for number in courses)
            db.add_all(
                ProgramDetailDB(program_id=given["id"], name=name, value=value, basis="official")
                for name, value in details.items())
        db.flush()
        # The model's defaults would replace an unknown value, such as the country.
        db.query(UniversityDB).filter_by(id=id).update(values)
        db.commit()


def answer_list(answers):
    return [{"question_id": question, "answer": answer} for question, answer in answers.items()]


def ok(response):
    assert response.status_code == 200, response.text
    return response.json()


class Student:
    """Answers are written as {question ID: answer}. The full quiz is taken with the full comparison."""

    def __init__(self, client):
        self.client = client
        self.account = sign_in()

    def submit_quick(self, answers, headers=None):
        return self.client.post(
            SUBMIT_QUICK, json={"answers": answer_list(answers), "quiz_version": 2}, headers=headers)

    def quick(self, answers, headers=None):
        """The quick quiz's results: universities."""
        return ok(self.submit_quick(answers, headers))

    def start(self, answers):
        """The headers of a student who has finished the quick quiz."""
        return {HEADER: self.quick(answers)["profile_token"]}

    def full_questions(self, answers, language="en"):
        return ok(self.client.get(FULL, headers={**self.start(answers), "Accept-Language": language}))["questions"]

    def submit_full(self, headers, answers):
        return self.client.post(SUBMIT_FULL, headers={**self.account, **headers}, json={"answers": answer_list(answers)})

    def full(self, quick, full=None):
        """The full quiz's results after both quizzes: programs."""
        return ok(self.submit_full(self.start(quick), full or {}))


def only(body):
    """The only result, ranked or not."""
    [result] = [*body["matches"], *body["unranked"]]
    return result


def part(result, name):
    [component] = [component for component in result["components"] if component["id"] == name]
    return component


def program_ids(results):
    return [result["program_id"] for result in results]


def university_ids(results):
    return [result["university_id"] for result in results]
