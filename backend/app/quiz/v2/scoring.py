"""Version 2's scoring. Pure: answers and program data in, results out.

Contract: docs/decisions/0017-quiz-v2-questions-and-scoring.md, "Scoring" and "Filters". Any change
to the rules or points needs a new SCORING_VERSION. Fractions keep equal scores exactly equal.
"""
from collections import defaultdict
from dataclasses import dataclass
from fractions import Fraction
from typing import Any, Dict, List, NamedTuple, Optional, Sequence, Tuple, Union

from app.quiz.v2.data import ProgramData
from app.quiz.v2.questions import COURSE_PREFIX, FIELD_QUESTIONS, GRADE_RANGES, LEVELS, NOT_SURE, main_field

SCORING_VERSION = "quiz-v2-1"

UNKNOWN, NOT_ASKED = "unknown", "not_asked"
# A part's score from 0 to 1, or why it does not count
Score = Union[int, Fraction, str]

HALF = Fraction(1, 2)
PRIORITY = Fraction(3, 2)
RATINGS = {"high": Fraction(1), "medium": Fraction(6, 10), "low": Fraction(3, 10), "none": Fraction(0)}
BUDGETS = {"up_to_5000": 5000, "up_to_10000": 10000, "up_to_15000": 15000, "up_to_25000": 25000}
SMALL_TOWN_BELOW, BIG_CITY_FROM = 100_000, 500_000
THEORY = tuple(option for option in FIELD_QUESTIONS["theory_practice"].options if option != NOT_SURE)
ANALYTICAL = tuple(option for option in FIELD_QUESTIONS["analytical_creative"].options if option != NOT_SURE)
CLASS_SIZES = ("small", "medium", "large")
STUDY_PREFERENCES = {
    "mostly_theory": {"pure_theory": 1, "mostly_theory": 1, "balanced": HALF},
    "mix": {"balanced": 1, "mostly_theory": HALF, "applied_science": HALF},
    "applied_projects": {"applied_science": 1, "industry_applications": 1, "balanced": HALF},
}


# --- Parts ---


def _share(wanted: Optional[Sequence[str]], offered: Optional[Sequence[str]]) -> Score:
    """How many of the wanted options are offered."""
    if not wanted:
        return NOT_ASKED
    if offered is None:
        return UNKNOWN
    return Fraction(sum(option in offered for option in wanted), len(wanted))


def _any(wanted: Optional[Sequence[str]], offered: Optional[Sequence[str]]) -> Score:
    share = _share(wanted, offered)
    return share if isinstance(share, str) else int(share > 0)


def _nearness(wanted: Optional[str], offered: Optional[str], scale: Sequence[str]) -> Score:
    if not wanted:
        return NOT_ASKED
    if offered is None:
        return UNKNOWN
    return {0: 1, 1: HALF}.get(abs(scale.index(wanted) - scale.index(offered)), 0)


def _several(answers: dict, name: str, alone: str) -> Optional[list]:
    """A multiple choice answer, or None if the only choice is the one that excludes the others."""
    chosen = answers.get(name)
    return None if chosen == [alone] else chosen


def _field(answers: dict, program: ProgramData) -> Score:
    if not answers.get("fields"):
        return NOT_ASKED
    field = program.details.get("quiz_field")
    if field is None:
        return UNKNOWN
    if field == main_field(answers):
        same_area = answers.get("specialization") in program.details.get("specializations", ())
        return 1 if same_area else Fraction(8, 10)
    return Fraction(6, 10) if field in answers["fields"]["options"] else 0


def _courses(answers: dict, program: ProgramData) -> Score:
    ratings = [RATINGS[answers[key]] for id, _ in program.courses if (key := f"{COURSE_PREFIX}{id}") in answers]
    return sum(ratings) / len(ratings) if ratings else NOT_ASKED


def _theory_practice(answers: dict, program: ProgramData) -> Score:
    offered = program.details.get("theory_practice")
    if "theory_practice" in answers:
        return _nearness(answers["theory_practice"], offered, THEORY)
    preference = answers.get("study_preference")
    if preference is None:
        return NOT_ASKED
    if preference == "laboratory":
        return _any(["laboratory"], program.details.get("teaching_formats"))
    return UNKNOWN if offered is None else STUDY_PREFERENCES[preference].get(offered, 0)


def _work_preferences(answers: dict, program: ProgramData) -> Score:
    def one(name: str) -> Optional[list]:
        return [answers[name]] if name in answers else None

    known = program.details
    contact = known.get("patient_contact")
    scores = [
        _any(one("work_type"), known.get("work_types")),
        _any(answers.get("industries"), known.get("industries")),
        _any(one("environment"), known.get("environments")),
        _nearness(answers.get("analytical_creative"), known.get("analytical_creative"), ANALYTICAL),
        _any(one("market"), known.get("markets")),
        NOT_ASKED if answers.get("patient_contact") == "variable"
        else _any(one("patient_contact"), None if contact is None else [contact]),
        _any(one("work_setting"), known.get("work_settings")),
    ]
    points = [score for score in scores if not isinstance(score, str)]
    if points:
        return Fraction(sum(points)) / len(points)
    return UNKNOWN if UNKNOWN in scores else NOT_ASKED


def _work_abroad(answers: dict, program: ProgramData) -> Score:
    if answers.get("study_abroad_work") != "yes_abroad":
        return NOT_ASKED
    return _flag(program.details.get("international_placements"))


def _flag(value: Optional[bool]) -> Score:
    return UNKNOWN if value is None else int(value)


def tuition_fee(answers: dict, program: ProgramData) -> Optional[float]:
    """The yearly fee for the student's citizenship; EU and EEA if not answered."""
    return program.details.get("tuition_eur", {}).get(answers.get("citizenship", "eu_eea"))


def _yearly_cost(answers: dict, program: ProgramData) -> Optional[Fraction]:
    tuition = tuition_fee(answers, program)
    living = program.details.get("living_costs_eur")
    return None if tuition is None or living is None else Fraction(tuition) + Fraction(living)


def _cost(answers: dict, program: ProgramData) -> Score:
    budget = BUDGETS.get(answers.get("budget"))
    if budget is None:
        return NOT_ASKED
    cost = _yearly_cost(answers, program)
    if cost is None:
        return UNKNOWN
    for limit, score in ((Fraction(1), 1), (Fraction(11, 10), Fraction(7, 10)), (Fraction(5, 4), Fraction(4, 10))):
        if cost <= budget * limit:
            return score
    return 0


def _support(answers: dict, program: ProgramData) -> Score:
    needed = _several(answers, "support", "none")
    if not needed:
        return NOT_ASKED
    known = [program.details[kind] for kind in needed if kind in program.details]
    return Fraction(sum(known), len(known)) if known else UNKNOWN


def _country(answers: dict, program: ProgramData) -> Score:
    chosen = _several(answers, "countries", "anywhere")
    if not chosen:
        return NOT_ASKED
    return int(program.country in chosen) if program.country else UNKNOWN


def _city(answers: dict, program: ProgramData) -> Score:
    place = answers.get("place") or {"kind": "no_preference"}
    if place["kind"] == "no_preference":
        return NOT_ASKED
    if place["kind"] == "cities":
        return int(program.city in place["cities"]) if program.city else UNKNOWN
    population = program.details.get("city_population")
    if population is None:
        return UNKNOWN
    kind = ("small_town" if population < SMALL_TOWN_BELOW
            else "medium_city" if population < BIG_CITY_FROM else "big_city")
    return int(kind == place["kind"])


def _grade_steps(answers: dict, program: ProgramData) -> Union[int, str]:
    """How many ranges the student is below the published level: 0 if it is met."""
    grades = answers.get("grades")
    if not grades or "range" not in grades:
        return NOT_ASKED
    published = program.details.get("published_level", {}).get(grades["diploma"])
    if published is None:
        return UNKNOWN
    ranges = GRADE_RANGES[grades["diploma"]]
    return max(0, ranges.index(grades["range"]) - ranges.index(published))


def _grades(answers: dict, program: ProgramData) -> Score:
    steps = _grade_steps(answers, program)
    return steps if isinstance(steps, str) else {0: 1, 1: HALF}.get(steps, Fraction(2, 10))


# In the order of the contract: ID, group, points, rule
PARTS = (
    ("field", "interests", 20, _field),
    ("courses", "interests", 10, _courses),
    ("subjects", "interests", 8, lambda a, p: _share(a.get("subjects"), p.details.get("subjects"))),
    ("activities", "interests", 6, lambda a, p: _share(a.get("activities"), p.details.get("activities"))),
    ("combine_fields", "interests", 4,
     lambda a, p: _share(_several(a, "combine_fields", "no"), p.details.get("combines"))),
    ("theory_practice", "study_style", 5, _theory_practice),
    ("teaching_formats", "study_style", 4,
     lambda a, p: _any(a.get("teaching_formats"), p.details.get("teaching_formats"))),
    ("class_size", "study_style", 3,
     lambda a, p: _nearness(a.get("class_size"), p.details.get("class_size"), CLASS_SIZES)),
    ("career_goal", "career", 4,
     lambda a, p: _any([a["career_goal"]] if "career_goal" in a else None, p.details.get("career_goals"))),
    ("work_preferences", "career", 5, _work_preferences),
    ("work_abroad", "career", 3, _work_abroad),
    ("cost", "cost", 8, _cost),
    ("support", "cost", 4, _support),
    ("country", "location", 4, _country),
    ("city", "location", 4, _city),
    ("grades", "grades", 8, _grades),
)


# --- Filters: each returns whether the program is removed, and a notice if that is unknown ---

FilterResult = Tuple[bool, Optional[str]]
KEEP: FilterResult = (False, None)


def _filter_degree(answers: dict, program: ProgramData) -> FilterResult:
    if "degree" not in answers:
        return KEEP
    return (False, "degree_unknown") if program.degree is None else (program.degree != answers["degree"], None)


def _filter_fields(answers: dict, program: ProgramData) -> FilterResult:
    """The exception: a program without a field is removed too."""
    return "fields" in answers and program.details.get("quiz_field") not in answers["fields"]["options"], None


def _filter_languages(answers: dict, program: ProgramData) -> FilterResult:
    if "languages" not in answers:
        return KEEP
    levels = {entry["language"]: LEVELS.index(entry["level"]) for entry in answers["languages"]}
    own = [levels[language] for language in program.languages if language in levels]
    required = program.details.get("language_level")
    if own and (required is not None or max(own) >= LEVELS.index("C2")):
        if required is None or max(own) >= LEVELS.index(required):
            return KEEP
    elif own:
        return False, "language_level_unknown"
    return (False, "language_unknown") if None in program.languages else (True, None)


def _filter_budget(answers: dict, program: ProgramData) -> FilterResult:
    budget = BUDGETS.get(answers.get("budget"))
    if budget is None:
        return KEEP
    cost = _yearly_cost(answers, program)
    return (False, "cost_unknown") if cost is None else (cost > budget, None)


def _filter_country(answers: dict, program: ProgramData) -> FilterResult:
    score = _country(answers, program)
    return (False, "country_unknown") if score == UNKNOWN else (score == 0, None)


def _filter_flag(name: str, bad: bool):
    def check(_answers: dict, program: ProgramData) -> FilterResult:
        value = program.details.get(name)
        return (False, f"{name}_unknown") if value is None else (value == bad, None)
    return check


# In the order of the contract. A deal-breaker applies only if the student chose it.
FILTERS = {"degree": _filter_degree, "fields": _filter_fields, "languages": _filter_languages}
DEAL_BREAKERS = {
    "over_budget": _filter_budget,
    "other_country": _filter_country,
    "entrance_exam": _filter_flag("entrance_exam", bad=True),
    "no_dorm": _filter_flag("dorm", bad=False),
}


# --- Results ---


class Part(NamedTuple):
    id: str
    group: str
    status: str
    points: Optional[Fraction]
    max_points: Fraction


@dataclass(frozen=True)
class Result:
    """One program for one student."""
    program: ProgramData
    parts: Tuple[Part, ...]
    score: Optional[Fraction]  # from 0 to 100, None without enough information
    known: int
    answered: int
    grades: Optional[str]
    notices: Tuple[str, ...]
    removed_by: Tuple[str, ...]

    @property
    def coverage(self) -> Fraction:
        return Fraction(self.known, self.answered) if self.answered else Fraction(0)

    def order(self, tie: int) -> tuple:
        """Sorts ranked results first, best first. `tie` is the ID that decides between equal ones."""
        return self.score is None, -(self.score or 0), -self.coverage, tie


def score_program(answers: Dict[str, Any], program: ProgramData) -> Result:
    priorities = answers.get("priorities") or ()
    parts, base = [], {"scored": 0, UNKNOWN: 0, NOT_ASKED: 0}  # points without the multiplier
    for id, group, points, rule in PARTS:
        score = rule(answers, program)
        status = score if isinstance(score, str) else "scored"
        base[status] += points
        maximum = points * (PRIORITY if group in priorities else Fraction(1))
        parts.append(Part(id, group, status, maximum * score if status == "scored" else None, maximum))

    scored = [part for part in parts if part.status == "scored"]
    unknown = sum(part.status == UNKNOWN for part in parts)
    enough = bool(scored) and base["scored"] >= base[UNKNOWN]  # at least half of the answered points
    checks = {name: check(answers, program) for name, check in {
        **FILTERS, **{name: DEAL_BREAKERS[name] for name in DEAL_BREAKERS if name in answers.get("deal_breakers", ())},
    }.items()}
    notices = [notice for _, notice in checks.values() if notice]
    if "citizenship" not in answers and any(part.id == "cost" for part in scored):
        notices.append("assumed_eu_fee")
    steps = _grade_steps(answers, program)
    return Result(
        program=program,
        parts=tuple(parts),
        score=100 * sum(part.points for part in scored) / sum(part.max_points for part in scored) if enough else None,
        known=len(scored),
        answered=len(scored) + unknown,
        grades=None if steps == NOT_ASKED else UNKNOWN if steps == UNKNOWN
        else {0: "meets", 1: "slightly_below"}.get(steps, "below"),
        notices=tuple(notices),
        removed_by=tuple(name for name, (removed, _) in checks.items() if removed),
    )


class Ranking(NamedTuple):
    results: List[Result]  # those that no filter removed, in order
    filtered: List[Dict[str, Any]]


def rank_programs(answers: Dict[str, Any], programs: Sequence[ProgramData]) -> Ranking:
    everything = [score_program(answers, program) for program in programs]
    filtered = []
    for name in (*FILTERS, *DEAL_BREAKERS):
        removed = [result for result in everything if name in result.removed_by]
        if removed:
            alone = sum(len(result.removed_by) == 1 for result in removed)
            filtered.append({"filter": name, "removed": len(removed), "only": alone})
    left = [result for result in everything if not result.removed_by]
    return Ranking(sorted(left, key=lambda result: result.order(result.program.id)), filtered)


def rank_universities(results: Sequence[Result]) -> List[Tuple[Result, int]]:
    """Each university's best program and how many programs it has, best university first.

    `results` must be in order, so a university's first one is its best."""
    by_university = defaultdict(list)
    for result in results:
        by_university[result.program.university_id].append(result)
    best = [(own[0], len(own)) for own in by_university.values()]
    return sorted(best, key=lambda entry: entry[0].order(entry[0].program.university_id))
