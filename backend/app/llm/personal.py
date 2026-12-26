"""Takes contact details and the student's name out of a text before it goes to a provider."""
import re
import unicodedata

_EMAIL = re.compile(r"[^\s@<>()\[\],;:]+@[^\s@<>()\[\],;:]+\.[^\s@<>()\[\],;:.]+")
_PHONE = re.compile(r"(?<!\d)[+(]*\d(?:[\s.\-/()\u2010-\u2015\u2212]*\d){8,}")
_LETTERS = re.compile(r"[^\W\d_]+")


def fold(text: str) -> str:
    """Lower case without marks, each character at its place."""
    return "".join((unicodedata.normalize("NFD", char)[0].lower() or char)[0] for char in text)


def _forms(word: str) -> str:
    """The word and its Romanian endings: Maria, Mariei; Popescu, Popescului; Ion, Ionului."""
    if word.endswith("eana"):
        return f"{re.escape(word[:-4])}(?:eana|enei)"  # Ileana, Ilenei
    if word.endswith("a"):
        endings = "a|i|ei" if word[-2] == "e" else "a|ei|ai|ii" if word[-2] in "cg" else "a|ei|ai"  # Andreei, Monicăi, Mariei
        return f"{re.escape(word[:-1])}(?:{endings})"
    if word.endswith("u"):
        return f"{re.escape(word)}(?:l|lui)?"
    if word[-1] in "eio":
        return f"{re.escape(word)}(?:i|lui)?"
    return f"{re.escape(word)}(?:ul|ului|lui)?"


def _replace_words(text: str, pattern: str, replacement: str) -> str:
    """Replaces whole words, found in the folded text."""
    parts, end = [], 0
    for found in re.finditer(rf"(?<![^\W_])(?:{pattern})(?![^\W_])", fold(text)):
        parts += [text[end:found.start()], replacement]
        end = found.end()
    return "".join(parts) + text[end:]


def without_personal_data(text: str, name: str) -> str:
    # Without invisible characters, which could split a number or a name.
    text = "".join(char for char in unicodedata.normalize("NFC", text) if unicodedata.category(char) != "Cf")
    text = _PHONE.sub("[phone]", _EMAIL.sub("[e-mail]", text))
    folded = fold(unicodedata.normalize("NFC", name)).split()
    if folded:
        text = _replace_words(text, r"\s+".join(map(re.escape, folded)), "[name]")
        words = {word for part in folded for word in _LETTERS.findall(part) if len(word) >= 3}
        if words:
            text = _replace_words(text, "|".join(_forms(word) for word in sorted(words, key=len, reverse=True)), "[name]")
    return text
