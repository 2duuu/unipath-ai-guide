"""Accepts what the model says about a CV entry only if it adds nothing that can be recognised as invented.

Contract: "Checks of the answer" in docs/decisions/0031-rephrasing-with-ai-in-the-cv.md
"""
import re
import unicodedata
from typing import Annotated, List, Optional, Set, Tuple, Union

from pydantic import BaseModel, ConfigDict, Field, StrictStr, TypeAdapter, ValidationError

from app.llm.personal import fold
from app.llm.validate import InvalidOutput, contains_banned_wording, has_disguised_characters, numbers_in

MAX_SUGGESTION = 600
MAX_QUESTION = 200


class _Output(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class _Question(_Output):
    question: StrictStr


class _Suggestions(_Output):
    suggestions: Annotated[List[StrictStr], Field(min_length=1, max_length=2)]


_OUTPUT = TypeAdapter(Union[_Question, _Suggestions])
_WORD = re.compile(r"[^\W\d_]+")

# --- Numbers ---

_UNITS = {
    "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9,
    "doi": 2, "doua": 2, "trei": 3, "patru": 4, "cinci": 5, "sase": 6, "sapte": 7, "opt": 8,
    # Not the Romanian word for nine: without its marks, and often with them, it means "new".
}
_TEENS = {
    "ten": 10, "eleven": 11, "twelve": 12, "thirteen": 13, "fourteen": 14, "fifteen": 15, "sixteen": 16,
    "seventeen": 17, "eighteen": 18, "nineteen": 19,
    "zece": 10, "unsprezece": 11, "doisprezece": 12, "douasprezece": 12, "treisprezece": 13, "paisprezece": 14,
    "cincisprezece": 15, "saisprezece": 16, "saptesprezece": 17, "optsprezece": 18, "nouasprezece": 19,
}
_TENS = {
    "twenty": 20, "thirty": 30, "forty": 40, "fifty": 50, "sixty": 60, "seventy": 70, "eighty": 80, "ninety": 90,
    "douazeci": 20, "treizeci": 30, "patruzeci": 40, "cincizeci": 50, "saizeci": 60, "saptezeci": 70,
    "optzeci": 80, "nouazeci": 90,
}
_ONE = {"one": 1, "unu": 1, "una": 1, "un": 1, "o": 1, "a": 1}
_HUNDREDS = {"hundred": 100, "suta": 100, "sute": 100, "thousand": 1000, "mie": 1000, "mii": 1000,
             "million": 1_000_000, "milion": 1_000_000, "milioane": 1_000_000}
# How many is not said, so they count as they are.
_MANY = {"dozen", "dozens", "hundreds", "thousands", "millions", "zeci"}


def _numbers(text: str) -> Set[str]:
    """The numbers in a text, in digits or as words. The words for one do not count."""
    found = numbers_in(text)
    words = _WORD.findall(fold(text))
    at = 0
    while at < len(words):
        word = words[at]
        after = words[at + 1] if at + 1 < len(words) else ""
        value = {**_UNITS, **_TEENS, **_TENS}.get(word)
        if word in _TENS:
            skip = 2 if after == "si" else 1
            unit = words[at + skip] if at + skip < len(words) else ""
            one = 1 if unit in ("one", "unu", "una") else 0
            if unit in _UNITS or one:
                value += _UNITS.get(unit, one)
                at += skip
        elif word in _ONE and after in _HUNDREDS:
            value = 1
        if value is None and word in _HUNDREDS:
            value = _HUNDREDS[word] if word not in ("sute", "mii", "milioane") else None
            if value is None:
                found.add(word)
        elif value is not None:
            for _ in range(2):  # "two hundred", also "20 de mii"
                skip = 2 if words[at + 1:at + 2] == ["de"] else 1
                scale = words[at + skip] if at + skip < len(words) else ""
                if scale not in _HUNDREDS:
                    break
                value *= _HUNDREDS[scale]
                at += skip
        if value is not None:
            found.add(str(value))
        elif word in _MANY:
            found.add(word)
        at += 1
    return found


# --- Names ---

_ALWAYS = set((
    "i monday tuesday wednesday thursday friday saturday sunday "
    "january february march april may june july august september october november december "
    "luni marti miercuri joi vineri sambata duminica "
    "ianuarie februarie martie aprilie mai iunie iulie august septembrie octombrie noiembrie decembrie "
    "english romanian french german spanish italian hungarian ukrainian russian portuguese turkish chinese "
    "japanese korean arabic latin polish dutch greek "
    "engleza romana franceza germana spaniola italiana maghiara ucraineana rusa portugheza turca chineza "
    "japoneza coreeana araba latina poloneza olandeza greaca"
).split())
_SENTENCE_START = re.compile(r"(?:^|[.!?:\n])[\s\"'\u201c\u201e\u2018(\u2022\u2013-]*$")


def _has_new_name(text: str, given: Set[str]) -> bool:
    for found in _WORD.finditer(text):
        word = found.group()
        if word == word.lower() or _SENTENCE_START.search(text[:found.start()]):
            continue
        plain = fold(word)
        is_given = plain in given or (len(plain) >= 3 and any(each.startswith(plain[:4]) for each in given))
        if not is_given and plain not in _ALWAYS:
            return True
    return False


# --- Links, markup and characters ---

_MARKUP = re.compile(r"[\[\]`]|\*\*|__|<\s*[a-z/!]", re.IGNORECASE)
_LINK = re.compile(r"://|www\.|@|[^\W_][\w-]*\.[a-z]{2,}(?![\w])", re.IGNORECASE)


def _has_strange_text(text: str, given: str) -> bool:
    if _MARKUP.search(text) or has_disguised_characters(text):
        return True
    known = {each.strip(".,;:!?()\"'").lower() for each in given.split()}
    return any(
        _LINK.search(each) and each.strip(".,;:!?()\"'").lower() not in known for each in text.split()
    )


# --- Admission ---

# Elsewhere in a CV, "secured second place" or "accepted 20 entries" is something the student did.
_ABOUT_ADMISSION = re.compile(r"\b(?:admi[ts]|accept|universit|colleg|facult|guarant|chance|get in)", re.IGNORECASE)
_ADMISSION_RO = (
    r"(?:admis\w*|admiter\w*|acceptat\w*|acceptare\w*"
    r"|intr(?:a|i|am|ati)\s+(?:la|in)\s+(?:\w+\s+)?(?:facultat|universitat)\w*)"
)
_LIKELY_RO = r"(?:sans[ae]\w*|sigur\w*|siguranta|probabil\w*|promi[ts]\w*|voi|vei|va|vom|veti|vor|sa)"
_PREDICTS_RO = re.compile(
    rf"\bgarant\w*|\b{_LIKELY_RO}\b.{{0,60}}\b{_ADMISSION_RO}|\b{_ADMISSION_RO}\b.{{0,60}}\b{_LIKELY_RO}\b", re.DOTALL,
)


def _predicts_admission(text: str) -> bool:
    if contains_banned_wording(text) and _ABOUT_ADMISSION.search(text):
        return True
    return bool(_PREDICTS_RO.search(fold(text)))


# --- Language: the counting of docs/decisions/0030-phrasing-help-in-the-cv.md ---

_COMMON = {
    "en": set("the and a my with for of to in was i we at on school club".split()),
    "ro": set("și si cu la de am un o pentru în din pe care ai mea meu școală scoala clubul".split()),
}
_ROMANIAN_MARK = re.compile("[ăâîșțşţ]")


def _is_other_language(text: str, language: str) -> bool:
    count = {"en": 0, "ro": 0}
    for word in _WORD.findall(text.lower()):
        count["en"] += word in _COMMON["en"]
        count["ro"] += (word in _COMMON["ro"]) + bool(_ROMANIAN_MARK.search(word))
    return count["ro" if language == "en" else "en"] > count[language]


# --- Questions ---

_PRIVATE = re.compile(
    r"\bnames?\b|\bnume(?:le|lui)?\b|\bcum (?:te|il|o|se) (?:cheama|numest)"
    r"|\byour (?:\w+ )?address\b|\bwhere (?:do|does) (?:you|your family) live\b|\badres[ae]\b|\bunde (?:locui|stai)"
    r"|\bphone number|\b(?:your|the) phone\s*\?|\bnumar\w* de telefon|\btelefonul tau"
    r"|\bemail address|\be-mail address|\byour e-?mail\b|\be-?mail(?:ul)? tau|\badresa de e-?mail"
    r"|\b(?:born|birth\w*)\b|\bnascut\w*|\bnaster\w*|\bhow old are you|\byour age\b|\bcati ani ai\s*\?|\bce varsta ai\b|\bvarsta ta\b"
    r"|\byour (?:\w+ )?health\b|\bhealth (?:problem|condition|issue)|\b(?:illness|disease|disabilit|diagnos|medical condition)"
    r"|\bsanatatea ta\b|\bprobleme de sanatate|\b(?:boala|boli|dizabilit|handicap)"
    r"|\breligio\w*|\breligi[ae]\w*|\byour (?:faith|church)|\bconfesiun"
    r"|\bincome\b|\bvenitu\w*|\bvenitul\b|\bce venit\b|\bsalari\w*|\bparents (?:earn|make)|\bcastiga (?:parintii|familia)"
    r"|\b(?:parintii|familia) \w* ?castiga"
)


def _question(raw: str, language: str, given: str, may_ask: bool) -> str:
    question = " ".join(unicodedata.normalize("NFC", raw).split())
    if not may_ask:
        raise InvalidOutput("a question after the last answer")
    if len(question) > MAX_QUESTION or not question.endswith("?") or question.count("?") != 1 or len(question) < 2:
        raise InvalidOutput("not one short question")
    if (
        _has_strange_text(question, given) or _predicts_admission(question)
        or _is_other_language(question, language) or _PRIVATE.search(fold(question))
    ):
        raise InvalidOutput("a question that may not be asked")
    return question


def _same(text: str) -> str:
    return " ".join(text.lower().split()).rstrip(".").rstrip()


def parse_output(
    raw: str, language: str, text: str, given: str, may_ask: bool
) -> Tuple[Optional[str], List[str]]:
    """A question, or the suggestions that pass. `given` is everything that was sent. Raises InvalidOutput."""
    try:
        output = _OUTPUT.validate_json(raw)
    except ValidationError:
        raise InvalidOutput("output does not match the schema") from None
    if isinstance(output, _Question):
        return _question(output.question, language, given, may_ask), []

    words = set(_WORD.findall(fold(given)))
    numbers = _numbers(given)
    seen = {_same(unicodedata.normalize("NFC", text))}
    accepted = []
    for each in output.suggestions:
        suggestion = unicodedata.normalize("NFC", each).strip()
        if (
            not suggestion or len(suggestion) > MAX_SUGGESTION or _same(suggestion) in seen
            or not _numbers(suggestion) <= numbers
            or _has_new_name(suggestion, words)
            or _has_strange_text(suggestion, given)
            or _predicts_admission(suggestion)
            or _is_other_language(suggestion, language)
        ):
            continue
        seen.add(_same(suggestion))
        accepted.append(suggestion)
    if not accepted:
        raise InvalidOutput("no suggestion passed the checks")
    return None, accepted
