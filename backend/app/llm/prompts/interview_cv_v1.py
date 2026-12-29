"""Prompts for the interview about one entry of a student's CV, version 1."""
import json
from typing import Dict, List

from app.llm.prompts.rephrase_cv_v1 import INTRO, LANGUAGES, MAX_OUTPUT_TOKENS, VERSIONS
from app.llm.provider import LLMRequest

# In the order of the interview.
TOPICS = {
    "part": "what exactly the student did, made or practised",
    "amount": "how many, how often, or since when",
    "change": "what came out of it, and for whom",
    "learned": "what was hard and how they solved it, or what they learned",
}

_ASK = """\
You interview the student, so that the CV can say what a university wants to read. Ask the next
question. "left" lists what you may still ask about; take the first one that the title, text and
answers do not say yet.
Return only {"about": "<its name in left>", "question": "..."}
If they already say everything in "left", return only {"done": true}

The question:
- Is one short sentence of at most 18 words that a 17-year-old can answer in a few words.
- Asks for one thing, never "or", and uses what the student already said: about their website, not about "the
  activity". If they skipped a question (empty answer), do not ask for the same in other words.
- Never suggests an answer or says that something happened which the student did not say.
- Is concrete, the way a friend would ask: "Who uses the site now?", not "What was the result of your
  participation?".
- "about" must be a name in "left".
- Not about tools or programming languages.
- Never asks for names, contact details, which school, places where someone lives, age, health,
  religion or money.
- Speaks to the student: "you", in Romanian "tu". Plain text only.

Write the question in the language that "language" names, also when the entry is in another one.

Examples:
"""

# Only those about what is left, because a model that reads of the others asks about them too.
_QUESTIONS = {
    "part": """\
{"language": "English", "title": "Garden club", "text": "", "answers": []}
{"about": "part", "question": "What do you do yourself in the garden club?"}
""",
    "amount": """\
{"language": "Romanian", "title": "Clubul de grădinărit", "text": "", "answers": [{"answer": "ud plantele"}]}
{"about": "amount", "question": "Câte plante uzi?"}
""",
    "change": """\
{"language": "English", "title": "Garden club", "text": "Water 20 plants every week", "answers": []}
{"about": "change", "question": "Who are the plants for?"}
""",
    "learned": """\
{"language": "Romanian", "title": "Garden club", "text": "Water 20 plants every week", "answers": [{"answer": ""}]}
{"about": "learned", "question": "Ce a fost greu la îngrijirea plantelor?"}
""",
}

_WRITE = """\
The answers come from an interview about this entry. Write one or two versions of what the CV
says about it, from the text and the answers, also when there is little.
Return only {"suggestions": ["...", "..."]}

"""

_EXAMPLES = """\
Examples:
{"language": "English", "title": "Garden club", "text": "", "answers": [{"about": "part", "answer": "water the plants"}, {"about": "amount", "answer": "20 pots, since september"}, {"about": "change", "answer": ""}, {"about": "learned", "answer": "some died in winter so i moved them from the window"}]}
{"suggestions": ["Look after 20 potted plants in the garden club, since September. Moved them away from the window after some died in winter.", "Water 20 potted plants, and found a better place for them in winter."]}
{"language": "Romanian", "title": "Clubul de grădinărit", "text": "", "answers": [{"about": "part", "answer": "ud plantele"}, {"about": "amount", "answer": "20 de ghivece, din septembrie"}]}
{"suggestions": ["Ud cele 20 de ghivece cu plante ale clubului de grădinărit, din septembrie.", "Am grijă de 20 de ghivece cu plante în clubul de grădinărit."]}
"""


def _request(system: str, data: Dict, max_output_tokens: int) -> LLMRequest:
    return LLMRequest(
        system=system,
        user=json.dumps(data, ensure_ascii=False),
        max_output_tokens=min(MAX_OUTPUT_TOKENS, max_output_tokens),
        temperature=0.4,  # so that "Try again" can give something else
    )


def _data(section: str, title: str, text: str, language: str, answers: List[Dict[str, str]]) -> Dict:
    return {"language": LANGUAGES[language], "section": section, "title": title, "text": text, "answers": answers}


def build_question_request(
    section: str, title: str, text: str, language: str, answers: List[Dict[str, str]],
    left: List[str], max_output_tokens: int,
) -> LLMRequest:
    data = {**_data(section, title, text, language, answers), "left": {about: TOPICS[about] for about in left}}
    return _request(INTRO + _ASK + "".join(_QUESTIONS[about] for about in left), data, max_output_tokens)


def build_versions_request(
    section: str, title: str, text: str, language: str, answers: List[Dict[str, str]], max_output_tokens: int,
) -> LLMRequest:
    # An interview gives more facts than the one question of "Help me rephrase".
    versions = VERSIONS.replace("At most two sentences and 40 words", "At most three sentences and 55 words")
    return _request(INTRO + _WRITE + versions + _EXAMPLES, _data(section, title, text, language, answers), max_output_tokens)
