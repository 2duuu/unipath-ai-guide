"""Accepts a paragraph of a letter only if it adds nothing that can be recognised as invented.

Contract: "Checks of the paragraph" in docs/decisions/0033-motivation-letter.md
"""
import re
import unicodedata

from pydantic import BaseModel, ConfigDict, StrictStr, ValidationError

from app.api.training_schemas import MAX_PARAGRAPH
from app.llm.personal import fold
from app.llm.rephrase_checks import adds_nothing
from app.llm.validate import InvalidOutput


class _Output(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    paragraph: StrictStr


# Each line is one thing to say, in both languages, without marks and with a space for a hyphen. It counts as given when the student said it in any of its words.
_FEELINGS = (
    r"passion\w*|pasion\w*|pasiun\w*",
    r"dream\w*|vis(?:ul|ez|am|at|ezi|eaza|e|ele|uri\w*)?",
    r"lov(?:e|ed|es|ing)|iub(?:esc|eam|it|ire\w*)|dragoste\w*|indragostit\w*|ador|adoram",
    r"fascin\w*|captivat\w*|intrig\w*|mesmeri\w*",
    r"excit(?:ed|ing|ement)|thrill\w*|enthusias\w*|entuzias\w*|eager\w*|nerabd\w*",
    r"inspir\w*",
    r"always|dintotdeauna|(?:since|from) (?:\w+ )?(?:childhood|early age|young age)|since i was|ever since i can|lifelong"
    r"|din copilarie|de mic(?:a|ut|uta)?|de cand (?:ma stiu|eram (?:copil\w*|mic\w*|tanar\w*))|mereu|intotdeauna",
    r"determined|determination|perseve\w*|hotarat[ai]?",
    r"dedicat\w*|devot\w*|committed|commitment",
    r"hard ?working|hard worker|muncitor|muncitoare|harnic\w*|motivated|motivat[ai]?|ambiti\w*",
    r"talent\w*|gifted|inzestrat\w*",
    r"proud\w*|pride|mandr\w*",
    r"curio\w*",
)
_PRAISE = (
    r"prestig\w*|renown\w*|renumit\w*|reput\w*|famous|faimo\w*|well ?known|bine ?cunoscut\w*",
    r"leading|top|best|cel mai bun|cea mai buna|cele mai bune|cei mai buni|de varf|de top",
    r"excellen\w*|excelen\w*|outstanding|exceptional\w*|exceptional[ae]?|remarkable|remarcabil\w*",
    r"uniqu\w*|unic[ai]?|unice",
    r"world ?class|clasa mondiala|nivel mondial",
    r"modern\w*|state of the art|cutting ?edge|ultima generatie|innovat\w*|inovat\w*|inovator\w*",
    r"laborato\w*|labs?",
    r"profes\w*|lecturers?|teach\w*",
    r"research\w*|cercet\w*",
    r"internships?|stagi\w*",
    r"rank(?:s|ed|ing|ings)|clasament\w*|locul \w+ in tara",
    r"facilities|dotar\w*|dotat\w*",
    r"opportunit\w*|oportunit\w*",
)
_CLAIMS = [re.compile(rf"(?<![^\W_])(?:{words})(?![^\W_])") for words in _FEELINGS + _PRAISE]

_HYPHENS = re.compile(r"[-\u00ad\u2010-\u2015\u2212]")


def _claimed(text: str) -> set[int]:
    words = " ".join(_HYPHENS.sub(" ", fold(text)).split())
    return {index for index, claim in enumerate(_CLAIMS) if claim.search(words)}


def parse_paragraph(raw: str, language: str, given: str) -> str:
    """The paragraph if it passes. `given` is what the student said and the names of the application. Raises InvalidOutput."""
    try:
        output = _Output.model_validate_json(raw)
    except ValidationError:
        raise InvalidOutput("output does not match the schema") from None
    text = " ".join(unicodedata.normalize("NFC", output.paragraph).split())
    if not text or len(text) > MAX_PARAGRAPH:
        raise InvalidOutput("not one paragraph")
    if not adds_nothing(text, language, given):
        raise InvalidOutput("a paragraph that adds something")
    if _claimed(text) - _claimed(unicodedata.normalize("NFC", given)):
        raise InvalidOutput("a paragraph with a feeling or praise that nobody gave")
    return text
