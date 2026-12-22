"""Accept model output only if it is well-formed, grounded and free of admission claims."""
import re
import unicodedata
from typing import Iterable, List, Set

from pydantic import ValidationError

from app.llm.evidence import EvidencePack
from app.llm.schemas import ModelExplanation, ModelStatement


class InvalidOutput(Exception):
    """The model's answer was rejected. The message never quotes the answer."""


_ADMISSION = r"(?:admi(?:t|ssion)\w*|accept(?:ed|ance)?|get(?:ting)? in(?:to)?)"
_LIKELIHOOD = r"(?:chances?|probabilit\w+|likel(?:y|ihood)|unlikely|odds|certain(?:ly|ty)?|surely|percent|%)"
_BANNED = re.compile(
    "|".join([
        r"\bguarante\w+",
        rf"{_LIKELIHOOD}\W(?:.{{0,60}}\W)?{_ADMISSION}\b",
        rf"\b{_ADMISSION}\W(?:.{{0,60}}\W)?{_LIKELIHOOD}",
        r"\b(?:will|would|should|can expect to) (?:\w+ )?(?:be )?(?:admitted|accepted|get in(?:to)?)\b",
        r"\bacceptance rates?\b",
        r"\b(?:safety|reach|target) (?:school|universit|choice|option)",
    ]),
    re.IGNORECASE | re.DOTALL,
)
_LINK_OR_MARKUP = re.compile(
    r"://|\bwww\.|\]\(|<\s*[a-z/!]|\b[\w-]+\.(?:com|org|net|edu|eu|ro|io|info)\b", re.IGNORECASE
)
_NUMBER = re.compile(r"\d+(?:[.,]\d+)*")


def _numbers(text: str) -> Set[str]:
    """Numbers in a text, with thousands separators and trailing decimal zeros removed."""
    found = set()
    for raw in _NUMBER.findall(text):
        number = re.sub(r"[.,](?=\d{3}(?:\D|$))", "", raw).replace(",", ".")
        found.add(number.rstrip("0").rstrip(".") if "." in number else number)
    return found


def contains_banned_wording(text: str) -> bool:
    text = " ".join(unicodedata.normalize("NFKC", text).split())
    return bool(_BANNED.search(text) or _LINK_OR_MARKUP.search(text))


def _check(
    statement: ModelStatement, allowed: Set[str], names: Iterable[str], values: dict
) -> None:
    if not set(statement.evidence_ids) <= allowed:
        raise InvalidOutput("statement cites evidence it may not use")
    if contains_banned_wording(statement.text):
        raise InvalidOutput("statement contains banned wording, a link or markup")
    # Official names can contain numbers, e.g. "1 Decembrie 1918".
    text = statement.text
    for name in names:
        text = text.replace(name, " ")
    cited = set().union(*(_numbers(values[item]) for item in statement.evidence_ids))
    if not _numbers(text) <= cited:
        raise InvalidOutput("statement contains a number its evidence does not")


def parse_output(text: str, pack: EvidencePack) -> ModelExplanation:
    """Parse and check model output. Raises InvalidOutput."""
    try:
        output = ModelExplanation.model_validate_json(text)
    except ValidationError:
        raise InvalidOutput("output does not match the schema") from None

    universities = pack.known_universities
    if [uni.university_id for uni in output.universities] != [
        uni.university_id for uni in universities
    ]:
        raise InvalidOutput("universities differ from the backend's ranking")

    values = {item.id: item.value for item in pack.evidence}
    _check(output.summary, set(values), [uni.name for uni in universities], values)
    for uni, expected in zip(output.universities, universities):
        own: List[str] = [
            item for item in values
            if item.startswith(("profile.", f"uni.{expected.university_id}."))
        ]
        for statement in uni.reasons + uni.tradeoffs:
            _check(statement, set(own), [expected.name], values)
    return output
