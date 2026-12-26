"""Takes contact details and the student's name out of a text before it goes to a provider."""
import re
import unicodedata

_EMAIL = re.compile(r"[^\s@<>()\[\],;:]+@[^\s@<>()\[\],;:]+\.[^\s@<>()\[\],;:.]+")
_PHONE = re.compile(r"(?<!\d)[+(]*\d(?:[\s.\-/()]*\d){8,}")
_LETTERS = re.compile(r"[^\W\d_]+")


def fold(text: str) -> str:
    """Lower case without marks, each character at its place."""
    return "".join((unicodedata.normalize("NFD", char)[0].lower() or char)[0] for char in text)


def _replace_words(text: str, pattern: str, replacement: str) -> str:
    """Replaces whole words, found in the folded text."""
    parts, end = [], 0
    for found in re.finditer(rf"(?<![^\W_])(?:{pattern})(?![^\W_])", fold(text)):
        parts += [text[end:found.start()], replacement]
        end = found.end()
    return "".join(parts) + text[end:]


def without_personal_data(text: str, name: str) -> str:
    text = unicodedata.normalize("NFC", text)
    text = _PHONE.sub("[phone]", _EMAIL.sub("[e-mail]", text))
    folded = fold(unicodedata.normalize("NFC", name)).split()
    if folded:
        text = _replace_words(text, r"\s+".join(map(re.escape, folded)), "[name]")
        words = {word for part in folded for word in _LETTERS.findall(part) if len(word) >= 3}
        if words:
            text = _replace_words(text, "|".join(sorted(words, key=len, reverse=True)), "[name]")
    return text
