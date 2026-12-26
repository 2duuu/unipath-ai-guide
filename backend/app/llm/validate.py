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
_PLACE = r"(?:admission|acceptance|place|spot|seat)"
_ASSURED = r"(?:assured|secured?|reserved|confirmed|certain)"
_FUTURE = r"(?:\b(?:will|would|should|can|going to|sure to|bound to|expect to)|'ll)"
_BANNED = re.compile(
    "|".join([
        r"\bguarante\w+",
        r"\bpromise[sd]?\b",
        rf"{_LIKELIHOOD}\W(?:.{{0,60}}\W)?{_ADMISSION}\b",
        rf"\b{_ADMISSION}\W(?:.{{0,60}}\W)?{_LIKELIHOOD}",
        rf"\b{_PLACE}\W+(?:\w+\W+){{0,3}}{_ASSURED}\b",
        rf"\b{_ASSURED}\W+(?:\w+\W+){{0,3}}{_PLACE}\b",
        rf"{_FUTURE} (?:\w+ ){{0,3}}(?:admitted|accepted|get in(?:to)?|gain admission)\b",
        r"\bacceptance rates?\b",
        r"\b(?:safety|reach|target) (?:school|universit|choice|option)",
    ]),
    re.IGNORECASE,
)
_LINK_OR_MARKUP = re.compile(
    r"://|\bwww\.|\]\(|<\s*[a-z/!]|@|\b[\w-]+\.[a-z]{2,}\b", re.IGNORECASE
)
# "one" to "ten" are common in normal sentences, so they are allowed.
_NUMBER_WORD = re.compile(
    r"\b(?:eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen"
    r"|(?:twen|thir|for|fif|six|seven|eigh|nine)ty"
    r"|dozens?|hundreds?|thousands?|millions?|billions?)\b",
    re.IGNORECASE,
)
_NUMBER = re.compile(r"\d+(?:[.,]\d+)*")


def numbers_in(text: str) -> Set[str]:
    """Numbers in a text, with thousands separators and trailing decimal zeros removed."""
    found = set()
    for raw in _NUMBER.findall(text):
        number = re.sub(r"[.,](?=\d{3}(?:\D|$))", "", raw).replace(",", ".")
        found.add(number.rstrip("0").rstrip(".") if "." in number else number)
    return found


def has_disguised_characters(text: str) -> bool:
    """Invisible characters, stray combining marks or letters from another alphabet."""
    return any(
        (unicodedata.category(char)[0] in "CM" and char not in "\n\t")
        or (char.isalpha() and "LATIN" not in unicodedata.name(char, ""))
        for char in text
    )


def contains_banned_wording(text: str) -> bool:
    """Admission predictions or guarantees, ignoring diacritics and apostrophe style."""
    decomposed = unicodedata.normalize("NFKD", text).replace("\u2019", "'").replace("\u0131", "i")
    plain = "".join(char for char in decomposed if not unicodedata.combining(char))
    return bool(_BANNED.search(" ".join(plain.split())))


def _check(
    statement: ModelStatement, allowed: Set[str], names: Iterable[str], values: dict
) -> None:
    if not set(statement.evidence_ids) <= allowed:
        raise InvalidOutput("statement cites evidence it may not use")
    if contains_banned_wording(statement.text):
        raise InvalidOutput("statement contains admission wording")
    # Official names can contain numbers or dots, e.g. "1 Decembrie 1918" or "Al.I.Cuza".
    text = unicodedata.normalize("NFKC", statement.text)
    for name in names:
        text = text.replace(unicodedata.normalize("NFKC", name), " ")
    if has_disguised_characters(text):
        raise InvalidOutput("statement contains disguised characters")
    if _LINK_OR_MARKUP.search(text):
        raise InvalidOutput("statement contains a link or markup")
    if _NUMBER_WORD.search(text):
        raise InvalidOutput("statement contains a number written as a word")
    cited = set().union(*(numbers_in(values[item]) for item in statement.evidence_ids))
    if not numbers_in(text) <= cited:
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
