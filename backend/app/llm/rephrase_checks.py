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
_SMALL = {**_UNITS, **_TEENS, **_TENS}
_ONE = {"one", "unu", "una", "un", "o", "a"}
_SCALES = {"hundred": 100, "suta": 100, "sute": 100, "thousand": 1000, "mie": 1000, "mii": 1000,
           "million": 1_000_000, "milion": 1_000_000, "milioane": 1_000_000}
# Alone, they do not say how many, so they count as they are.
_MANY = {"dozen", "dozens", "hundreds", "thousands", "millions", "zeci", "sute", "mii", "milioane"}
_DIGITS_AND_SCALE = re.compile(r"(\d+)\s+(?:de\s+)?(hundred|sute|thousand|mii|million|milioane)\b")


def _small(words: List[str], at: int) -> Tuple[Optional[int], int]:
    """A number below 100 at this place, and where it ends."""
    word = words[at] if at < len(words) else ""
    value = _SMALL.get(word)
    if word not in _TENS:
        return value, at + (value is not None)
    after = at + (2 if words[at + 1:at + 2] == ["si"] else 1)
    unit = words[after] if after < len(words) else ""
    if unit in _UNITS or unit in ("one", "unu", "una"):
        return value + _UNITS.get(unit, 1), after + 1
    return value, at + 1


def _written_number(words: List[str], at: int) -> Tuple[Optional[int], int]:
    """A number in words at this place, such as "three hundred and twenty", and where it ends."""
    total, group, end = 0, None, at
    while True:
        joined = end + (1 if end > at and words[end:end + 1] in (["and"], ["si"]) else 0)
        value, after = _small(words, joined)
        if value is None and words[joined:joined + 1] and words[joined] in _ONE and words[joined + 1:joined + 2] and words[joined + 1] in _SCALES:
            value, after = 1, joined + 1
        if value is None or (group is not None and (group < 100 or value >= 100)):
            break
        group, end = (group or 0) + value, after
        while True:
            scale_at = end + (1 if words[end:end + 1] == ["de"] else 0)
            scale = _SCALES.get(words[scale_at]) if scale_at < len(words) else None
            if scale is None:
                break
            end = scale_at + 1
            if scale == 100:
                group *= scale
            else:
                total, group = total + group * scale, None
                break
    if end == at:
        return None, at
    return total + (group or 0), end


def _numbers(text: str) -> Set[str]:
    """The numbers in a text, in digits or as words. The words for one do not count."""
    folded = fold(text)
    found = set()
    for scaled in _DIGITS_AND_SCALE.finditer(folded):
        found.add(str(int(scaled[1]) * _SCALES[scaled[2]]))
    folded = _DIGITS_AND_SCALE.sub(" , ", folded)
    found |= numbers_in(folded)
    words = _WORD.findall(folded)
    at = 0
    while at < len(words):
        value, end = _written_number(words, at)
        if value is not None:
            found.add(str(value))
            at = end
            continue
        if words[at] in _MANY:
            found.add(words[at])
        elif words[at] in _SCALES:
            found.add(str(_SCALES[words[at]]))
        at += 1
    return found


# --- Prizes: the invention that harms a CV most ---

# One list for the suggestion and for what the student gave, who may say it in other words.
_RANK_EN = r"(?:first|second|third|1st|2nd|3rd)"
_PRIZE = re.compile(
    r"\b(?:wins?|won|winn\w*|prizes?|award\w*|medal\w*|champion\w*|troph\w*|runners?-up|podium|finalist\w*|victor\w*|gold|silver|bronze"
    rf"|{_RANK_EN} (?:place|prize)|(?:place[ds]?|came|come|comes|finish\w*|rank\w*|was|were|got|took|secured) (?:in )?{_RANK_EN}(?! aid)"
    r"|castig\w*|premi\w*|campio\w*|trofe\w*|victori\w*|mentiun\w*|aur(?:ul)?|argint(?:ul)?|bronz|clasat\w*|(?:primul|al doilea|al treilea) loc"
    r"|locul (?:intai|unu|doi|trei|al doilea|al treilea|\d|i{1,3})"
    r"|(?:iesit|terminat) (?:\w+ )?(?:primul|prima|primii|primele|intai|al doilea|a doua|al treilea|a treia))\b"
)


def _has_new_prize(text: str, given: str) -> bool:
    return bool(_PRIZE.search(fold(text))) and not _PRIZE.search(fold(given))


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

_MARKUP = re.compile(r"[\[\]`]|\*\*|__|<\s*[a-z/!]|\*\S[^*\n]*\*|(?<!\w)_[^_\n]+_(?!\w)|^\s*#+\s", re.IGNORECASE | re.MULTILINE)
_DOMAIN = re.compile(r"[^\W_][\w.-]*\.[a-z]{2,}(?!\w)", re.IGNORECASE)


def _has_strange_text(text: str, given: str) -> bool:
    if _MARKUP.search(text) or has_disguised_characters(text):
        return True
    known = {each.strip(".,;:!?()\"'").lower() for each in given.split()}
    if any(
        ("://" in each or "@" in each) and each.strip(".,;:!?()\"'").lower() not in known for each in text.split()
    ):
        return True
    domains = {each.lower() for each in _DOMAIN.findall(given)}
    return any(each.lower() not in domains for each in _DOMAIN.findall(text))


# --- Admission ---

# Elsewhere in a CV, "secured second place", "accepted 20 entries" or "a chance to teach" is something the student did.
_ABOUT_ADMISSION = re.compile(r"\b(?:admi[ts]|(?:i|you|student)\b.{0,40}\baccept|acceptance|universit|colleg|facult|guarant|chance|get in)", re.IGNORECASE)
_CHANCE_TO_DO = re.compile(r"\bchances? to (?!get|join|enter|be|study)", re.IGNORECASE)
_SCHOOL = r"(?:universit|colleg|facult)"
_PREDICTS_EN = re.compile(
    rf"\b(?:odds|chances?)\W+(?:\w+\W+){{0,5}}{_SCHOOL}|\b(?:certain|sure|likely|bound) to (?:\w+ )?(?:enter|get|be)\b.{{0,30}}{_SCHOOL}"
)
_FACULTY_RO = r"(?:facultat|universitat)\w*"
_ENTRY_RO = rf"(?:admis\w*|admiter\w*|{_FACULTY_RO})"
_PREDICTS_RO = re.compile("|".join([
    # "I enter, will enter": what the student did is "am intrat".
    rf"\bintr(?:a|u|i|am|ati)\s+(?:\w+\s+)?(?:la|in)\s+(?:\w+\s+){{0,2}}{_FACULTY_RO}",
    r"\b(?:voi|vei|vom|veti|o sa)\s+(?:\w+\s+){0,2}(?:admis|acceptat|primit)\w*",
    rf"\b(?:va|vor|sa)\s+(?:\w+\s+){{0,2}}(?:admis|acceptat|primit)\w*\W+(?:\w+\W+){{0,3}}{_FACULTY_RO}",
    rf"\b(?:voi|vei|vom|veti|o sa)\s+(?:\w+\s+){{0,6}}{_FACULTY_RO}",
    rf"\b(?:asigur|garant|rezerv)\w*\W+(?:\w+\W+){{0,4}}{_ENTRY_RO}",
    rf"\b{_ENTRY_RO}\W+(?:\w+\W+){{0,4}}(?:asigurat|garantat|sigur|probabil)\w*",
    rf"\b(?:sans[ae]\w*|probabil\w*|sigur|siguranta|promi[ts]\w*)\W+(?:\w+\W+){{0,4}}(?:{_ENTRY_RO}|acceptat\w*|acceptare\w*)",
    r"\bgarantat\w*",
]))


def _predicts_admission(text: str) -> bool:
    text = _CHANCE_TO_DO.sub(" ", text)
    if contains_banned_wording(text) and _ABOUT_ADMISSION.search(text):
        return True
    folded = fold(text)
    return bool(_PREDICTS_EN.search(folded) or _PREDICTS_RO.search(folded))


# --- Language: the counting of docs/decisions/0030-phrasing-help-in-the-cv.md ---

_COMMON = {
    "en": set("the and a my with for of to in was i we at on school club".split()),
    "ro": set("și si cu la de am un o pentru în din pe care ai mea meu școală scoala clubul".split()),
}
_ROMANIAN_MARK = re.compile("[ăâîșțşţ]")


# "a V-a" is a class in Romanian, not the English "a".
_CLASS_RO = re.compile(r"\ba [IVX]+-a\b")


def _is_other_language(text: str, language: str) -> bool:
    text = _CLASS_RO.sub(" ", text)
    count = {"en": 0, "ro": 0}
    for word in _WORD.findall(text.lower()):
        count["en"] += word in _COMMON["en"]
        count["ro"] += (word in _COMMON["ro"]) + bool(_ROMANIAN_MARK.search(word))
    return count["ro" if language == "en" else "en"] > count[language]


# --- Questions ---

# Most questions are too short for the common words above. Without marks, and without words of both languages (are, care).
_IN_QUESTIONS = {
    "en": set("what who whom whose which how when where why did do does is was were you your it the of to with many often".split()),
    "ro": set("ce cine cum cand cat cata cati cate cui unde ai ati fost este sunt tu tau ta iti ti te s-a i-a si cu la de din pentru".split()),
}


def _is_question_in_other_language(question: str, language: str) -> bool:
    words = re.findall(r"[^\W\d_]+(?:-[^\W\d_]+)*", _CLASS_RO.sub(" ", question))
    marks = sum(bool(_ROMANIAN_MARK.search(word.lower())) for word in words)
    count = {each: sum(fold(word) in common for word in words) for each, common in _IN_QUESTIONS.items()}
    count["ro"] += marks
    return count["ro" if language == "en" else "en"] > count[language]


_THING_EN = r"(?:project|club|team|app|website|site|magazine|band|group|event|competition|book|game|robot|song|play|film|course)"
_PERSON_EN = (
    r"(?:person|people|members?|leader|brothers?|sisters?|siblings?|teachers?|friends?|child|children|kids?|pupils?|students?|coach|trainer"
    r"|parents?|mother|father|grand\w+|colleagues?|classmates?|neighbou?rs?|school|doctor)"
)
_PERSON_RO = (
    r"(?:fratele|fratelui|sora|surorii|fratilor|prieten\w*|profesor\w*|coleg\w*|copi\w*|membr\w*|parint\w*|mama|mamei|tata|tatalui|bunic\w*"
    r"|antrenor\w*|elev\w*|vecin\w*|persoan\w*|oameni\w*|lider\w*|sef\w*|scoala|scolii|liceu\w*)"
)
_PARENT_EN = r"(?:family|families|parents?|mother|father|mom|mum|dad)"
_PARENT_RO = r"(?:familia|parintii|mama|tata|tatal)"
# The name of a thing may be asked for.
_NAME_OF_THING = re.compile(rf"\b{_THING_EN}(?:'s|s')? names?\b|\bnames? of (?!(?:\w+ ){{0,3}}{_PERSON_EN}\b)")
_PRIVATE = re.compile("|".join([
    # Names of people
    r"\bnames?\b|\b(?:surname|forename|prenume\w*)\b",
    rf"\bnumele(?:\s*\?| (?:\w+ )?(?:tau|vostru|sau|lor|lui|ei|de familie|complet|intreg|{_PERSON_RO}))|\bce nume (?:ai|aveti|(?:are|au) {_PERSON_RO})",
    rf"\bcum (?:te|va|il|o|ii|le) (?:cheama|numest\w*|numit\w*|numesc)|\bcum se (?:cheama|numest\w*|numesc) {_PERSON_RO}",
    # Where they live and how to reach them
    r"\byour (?:\w+ )?address\b|\b(?:do|does) (?:you|your family) live\b|\b(?:what|which) street\b",
    r"\badres[ae]\b|\bunde (?:locui|stai)|\bce strada\b|\blocuiesti\b|\b(?:din|in) ce (?:oras|sat|localitate) (?:esti|stai|locui\w*|vii)\b|\bde unde (?:esti|vii)\b",
    r"\b(?:what|which) (?:\w+ )?school (?:do|did|are) you\b|\b(?:what|which) (?:is|was) your (?:\w+ )?(?:school|city|town|village)\b"
    r"|\b(?:what|which) (?:city|town|village) (?:are|do|did) you\b|\bwhere are you from\b|\bwhere do you go to school\b"
    r"|\b(?:la|din) ce (?:liceu|scoala|colegiu) (?:esti|inveti|mergi|studiezi|ai invatat|vii)\b|\bce (?:liceu|scoala) (?:faci|urmezi)\b|\byour number\b|\bnumarul tau\b|\bce numar ai\b",
    r"\b(?:your|you on) (?:instagram|facebook|tiktok|whatsapp|snapchat)|\b(?:instagramul|facebookul|tiktokul|whatsappul|contul) tau",
    r"\b(?:reach|contact|call) you\b|\b(?:sa te|te pot|te putem) (?:sun\w*|contact\w*)|\bce telefon ai\b",
    r"\b(?:phone|mobile|telephone) (?:\w+ )?number|\b(?:your|the) (?:phone|mobile)\s*\?|\bnumar\w* (?:\w+ )?de telefon|\btelefonul tau",
    r"\be-?mail address|\byour e-?mail\b|\be-?mail(?:ul)? tau",
    # Age
    r"\b(?:you|your|were|when) (?:\w+ )?born\b|\bbirth\w*\b|\bhow old (?:are|were) you|\byour age\b|\b(?:at )?(?:what|which) age (?:did|do|were|are) you",
    r"\bnaster(?:ii|e)\b|\b(?:te-ai|ai fost|esti|v-ati) nascut|\bcati ani (?:ai|aveai|ai avut)\s*(?:\?|cand|acum|atunci|la inceput)|\bce varsta (?:ai|aveai)|\bvarsta ta\b|\bla cati ani (?:ai|te-ai|cant)|\b(?:de )?la ce varsta\b",
    # Health
    r"\byour (?:\w+ )?health\b|\bhealth (?:problem|condition|issue)|\b(?:illness|disease|disabilit|diagnos|medical condition)",
    r"\b(?:are|were) you (?:ill|sick)\b|\btake (?:any )?medic|\bsanatatea (?:ta|voastra)\b|\bcum (?:stai|esti) cu sanatatea|\bprobleme de sanatate",
    r"\b(?:boala|boli|bolnav\w*|dizabilit\w*|handicap\w*)\b|\biei (?:\w+ )?medicament",
    # Religion
    r"\breligio\w*|\breligi[ae]\w*|\b(?:are you|esti) (?:an? )?(?:orthodox|catholic|muslim|christian|jewish|ortodox|catolic|musulman|crestin)\w*|\b(?:your|which|what) (?:faith|church)|\bbelieve in god|\bconfesiun|\bcrezi in dumnezeu|\bce biserica|\bmergi la biserica",
    # Money of the family
    rf"\bincome\b|\b{_PARENT_EN} (?:earn|make)\b|\bhow much money (?:do|does) your",
    rf"\bvenitu\w*|\bvenitul\b|\bce venit\b|\bsalari\w*|\bcastiga {_PARENT_RO}|\b{_PARENT_RO} (?:\w+ )?castiga|\bcati bani (?:are|au|castiga) {_PARENT_RO}",
]))


def checked_question(raw: str, language: str, given: str) -> str:
    """The question if it may be shown. Raises InvalidOutput."""
    question = " ".join(unicodedata.normalize("NFC", raw).split())
    if len(question) > MAX_QUESTION or not question.endswith("?") or question.count("?") != 1 or len(question) < 2:
        raise InvalidOutput("not one short question")
    if (
        _has_strange_text(question, given) or _predicts_admission(question)
        or _is_question_in_other_language(question, language) or _PRIVATE.search(_NAME_OF_THING.sub(" ", fold(question)))
    ):
        raise InvalidOutput("a question that may not be asked")
    return question


def has_enough_facts(text: str) -> bool:
    """A longer text with a number in it needs no question first."""
    return len(re.findall(r"\w+", text)) >= 12 and bool(_numbers(text))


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
        if not may_ask:
            raise InvalidOutput("a question after the last answer")
        return checked_question(output.question, language, given), []
    return None, _checked(output.suggestions, language, text, given)


def parse_suggestions(raw: str, language: str, text: str, given: str) -> List[str]:
    """The suggestions that pass. Raises InvalidOutput, also for a question."""
    return parse_output(raw, language, text, given, False)[1]


def adds_nothing(text: str, language: str, given: str) -> bool:
    """Whether a text of the model passes the checks 2 to 7."""
    return not (
        not _numbers(text) <= _numbers(given)
        or _has_new_prize(text, given)
        or _has_new_name(text, set(_WORD.findall(fold(given))))
        or _has_strange_text(text, given)
        or _predicts_admission(text)
        or _is_other_language(text, language)
    )


def _checked(suggestions: List[str], language: str, text: str, given: str) -> List[str]:
    seen = {_same(unicodedata.normalize("NFC", text))}
    accepted = []
    for each in suggestions:
        suggestion = unicodedata.normalize("NFC", each).replace("\t", " ").strip()
        if (
            not suggestion or len(suggestion) > MAX_SUGGESTION or _same(suggestion) in seen
            or not adds_nothing(suggestion, language, given)
        ):
            continue
        seen.add(_same(suggestion))
        accepted.append(suggestion)
    if not accepted:
        raise InvalidOutput("no suggestion passed the checks")
    return accepted
