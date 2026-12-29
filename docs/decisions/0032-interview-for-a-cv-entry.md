# 0032: An interview for a CV entry

Status: accepted by the owner on 2026-12-26, in the same pull request as [0031](0031-rephrasing-with-ai-in-the-cv.md). Everything of 0031 that is not named here holds here too: service, switches, never in production, what is taken out before sending, checks, budget, no logs, nothing stored.
**Extended by [0033](0033-motivation-letter.md):** the same interview, with its own topics and prompt, writes a paragraph of the motivation letter.

## Why

"Help me rephrase" needs a text, and stops at the first fact. A student who has only "Programming club" does not know what a university wants to read. The interview asks for it, one short question at a time, and then suggests versions from the answers.

## What it asks

Four things, each at most once, in this order. What the title, text or answers already say is left out.

| `about` | What the AI asks about | The site's own question, English | Romanian |
| --- | --- | --- | --- |
| `part` | what exactly the student did, made or practised | What exactly did you do yourself? | Ce ai făcut exact tu? |
| `amount` | how many, how often or since when | How often, how many or since when? | Cât de des, câți oameni sau de când? |
| `change` | what came out of it, and for whom | What came out of it, and for whom? | Ce a ieșit din asta și pentru cine? |
| `learned` | what was hard and how they solved it, or what they learned | What was hard, and what did you do about it? | Ce a fost greu și cum ai rezolvat? |

The AI words the question for this activity. When its question does not pass the checks, the site asks its own, so an interview never stops because of a bad question.

## API

`POST /api/training/interview`, signed in, with the package that can write:

```json
{
  "section": "activities",
  "title": "Programming club",
  "text": "",
  "language": "en",
  "ask_in": "ro",
  "answers": [{"about": "part", "question": "Ce ai construit în club?", "answer": "a site for the chess club"}],
  "write": false
}
```

Fields as in 0031, except: `text` may be blank, but not together with `title`; at most 4 `answers`, each with its `about`, none twice; `ask_in`, `en` or `ro`, the language of the page, in which the AI asks, while `language` is the one of the entry, in which the versions are written (a student with a CV in English may think in Romanian); `write`, true when the student wants the versions now. All fields are required.

```json
{"question": "Câți oameni folosesc site-ul?", "about": "amount", "suggestions": [], "fallback_reason": null}
```

- A question: `about` says what it is about. `question` is `null` when the site must ask its own question about it.
- Versions: `suggestions` has 1 or 2, `question` and `about` are `null`.
- `fallback_reason`, the others `null` or empty: those of 0031, or `no_facts`: the versions are due, but the text is blank and every answer is empty. Then no provider is asked. `disabled` comes before `no_facts`.
- Status codes, order and `Cache-Control` as in 0031.

## Two kinds of request to the provider

**Ask**, while something of the four was not asked and `write` is false. The model answers `{"about": "...", "question": "..."}`, or `{"done": true}` when everything that is left was already said. `done` counts only when there is a text or an answer that is not empty; before that, it is treated like a bad question. The request names only what is left, and as language only `ask_in`; the question is checked for that language. Accepted when `about` is one of what is left, and the question passes the checks of 0031 and is not one that was already asked. Otherwise the answer is the first of what is left, with `question` `null`.

**Write**, when `write` is true, all four were asked, or the model said `done`; then in the same request of the page. The model answers with `suggestions` as in 0031, checked as in 0031. The instructions ask for at most three sentences; the length limit of 0031 is what is checked.

Each request to the provider counts for the budget, with the task `interview_cv`, and has at most 400 tokens of output. A failure of the provider (`provider_unavailable`, `budget_exceeded`) ends the request with that reason; no questions of the site replace it, because nothing could write the versions.

## Page

The part "Rephrase with AI" of 0031 is now there when the entry has a title (or name) or details. It is called **"Write it with AI"**. Before the start, after what is sent:

- "Not sure what to write? Answer up to 4 short questions. The AI then suggests versions from your answers."
- **"Ask me questions"**, and "Help me rephrase" beside it, only when there are details.

In the interview:

- "Question 2 of up to 4", the question as the label of a field of two lines, "Continue" (Enter too; Shift and Enter makes a new line), "Skip this question", and "Write it now" as soon as there are details or an answer that is not empty. A skipped question is followed by the next one.
- "Write it now" also uses what is typed in the open field.
- Changing the entry does not end an open interview; the next request sends the entry as it is then. Once versions are shown, a change closes them, as in 0031.
- "Write it now" counts what is typed in the open field as an answer. Versions that come after a change of the entry are still shown, because the answers are in them; "Put my text back" gives the newest text back. An entry with neither title nor details ends the interview.
- Versions: as in 0031. "Try again" asks for new versions from the same answers.
- After a failure, "Try again" sends the same again, so no answer is lost. After `no_facts` it starts the interview over.
- When the AI is off or the budget is used up in the middle of an interview, the page lists the answers given so far, so that the student can use them. A change of the entry then starts over.
- The number of the question is read out with its field. The page waits up to 60 seconds, because one request can mean two to the provider.
- "Use this version" in an entry without details fills them in; "Put my text back" empties them again.
- Questions are in the language of the page, so they need no `lang`. The versions have it, as in 0031.
- Focus, announcements, late answers and "The AI has answered." as in 0031. An answer that comes after the student opened another entry or left the step is ignored, and the interview is forgotten.

| English | Romanian |
| --- | --- |
| Write it with AI | Scrie cu ajutorul AI |
| Not sure what to write? Answer up to 4 short questions. The AI then suggests versions from your answers. | Nu știi ce să scrii? Răspunde la cel mult 4 întrebări scurte. AI-ul îți sugerează apoi variante din răspunsurile tale. |
| Ask me questions | Pune-mi întrebări |
| Question 2 of up to 4 | Întrebarea 2 din cel mult 4 |
| Write it now | Scrie acum |
| Your answers, so that you can use them yourself: | Răspunsurile tale, ca să le poți folosi tu: |
| Answer at least one question, so that there is something to write. | Răspunde la cel puțin o întrebare, ca să fie ceva de scris. |

Texts: `training.cv.rephrase.title` changes; new are `rephrase.interview`: `hint`, `start`, `progress(n)`, `write`, `questions.{about}`, and `rephrase.failures.no_facts`.

The field of two lines is used for the question of "Help me rephrase" too.

## Tests and trying it out

As in 0031: automatic tests never call a real service. `backend/scripts/try_rephrase.py --interview` runs invented entries. Results are written here.

Results of 2026-12-26 with the model of 0031: 25 of 30 invented interviews in both languages came to an end, each with two accepted versions; the other 5 met a time limit of the service, which the script does not try again and the page does once. In the first run 2 of 40 questions were refused and the site asked its own. The answers were short notes with mistakes; the versions kept nearly all facts and added no fact that we saw, though one bent the meaning (asked what the class wants became "their opinions about the music"). Romanian has rare slips ("îi ajut fratelui"). About 5 requests for a full interview, some 40 neurons by the price list, so roughly 250 a day for free.

## Not now

After "use the other version" of two tabs, an open interview stays, even if another entry is now in its place (rare).

An interview for the whole CV, saving an interview, and the letters.
