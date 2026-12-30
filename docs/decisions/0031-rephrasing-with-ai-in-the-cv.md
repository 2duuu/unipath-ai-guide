# 0031: Rephrasing with AI in the CV

Status: accepted. On 2026-12-26 the owner asked for AI that turns "I enjoy programming" into a better sentence, through a free service, and chose to build it after the CV. First part of APPLY-5, for the CV only. It adds to [0028](0028-cv-and-letter-training.md), [0029](0029-cv-for-high-school-students.md) and [0030](0030-phrasing-help-in-the-cv.md), and uses the AI layer of [0005](0005-llm-strategy.md).
**Changed by [0035](0035-switching-between-ai-services.md):** when the service cannot answer, the site can ask the next one of a list.
**Used by [0033](0033-motivation-letter.md):** the same service, switch, checks and monthly limit work for the motivation letter.

## What the student gets

1. They wrote something in "Details" and press **"Help me rephrase"**.
2. If the text has too few facts, the AI asks **one question**, at most two in a row: "What did you build, and who used it?" They answer, or skip it. After a skipped question there is no other one, and none at all for a text of 12 words or more with a number in it.
3. They see **up to two versions** made from their own facts. They use one, change it, or ignore both.

The AI adds no facts. It is always the student who puts a version into the CV, and "Put my text back" undoes it.

This changes a rule of 0028: until now the site never wrote a sentence. So the fact on the first page becomes "The student writes. The site asks, guides and can suggest wording." It stays true when the AI is off, because 0030 suggests wording too.

## Service

Cloudflare Workers AI, through its OpenAI-compatible endpoint. By its documentation (read through a search on 2026-12-26, to be read in full before real students use it): a free amount for each day; on the free plan it stops there, without a bill; texts are not kept after the answer and do not train AI. The code knows no vendor: address, model, key and name come from the settings of the server. No money is spent.

## Not for real students yet

- Off by default. It needs the complete settings of 0005 (`LLM_ENABLED=true` and the others) and also `LLM_REPHRASE_ENABLED=true` and `LLM_SERVICE_NAME` (such as `Cloudflare`, shown to the student).
- With `APP_ENV=production` it stays off, whatever the settings say, and the server logs that once at each start. Turning it on there needs a new decision, after legal advice on consent for students under 18.
- Until then it is tried with invented texts only.
- `LLM_ENABLED=true` alone turns on only what 0005 has, not this.

## API

`GET /api/training` also has `"rephrase": {"service": "Cloudflare"}`, or `null` when it is off or the package cannot write. Since [0035](0035-switching-between-ai-services.md) it is `{"services": ["Cloudflare", "Groq"]}`, and the notice names all of them.

`POST /api/training/rephrase`, signed in, with the package that can write:

```json
{
  "section": "activities",
  "title": "Programming club",
  "text": "I enjoy programming",
  "language": "en",
  "answers": [{"question": "What did you build, and who used it?", "answer": "a site for the chess club, 30 members"}]
}
```

- `section`: `education`, `projects`, `activities`, `awards` or `skills`. `title`: at most 200 characters, may be empty (for skills, the name). `text`: 1 to 1000 characters, not only spaces. `language`: `en` or `ro`, the language of the entry (0030). `answers`: at most 2, `question` at most 300 characters, `answer` at most 500, empty when skipped. No other fields. Control characters as in 0028.

```json
{"question": null, "suggestions": ["Built the chess club's website, used by 30 members."], "fallback_reason": null}
```

- Exactly one of three: a `question`; 1 or 2 `suggestions`; or a `fallback_reason`: `disabled`, `budget_exceeded`, `provider_unavailable` or `invalid_output`. The others are `null` or empty. With two answers, a skipped one, or a text with enough facts (above), a question from the AI is `invalid_output`.
- 401, 403 (package) and 422 as elsewhere in the training, 200 otherwise. `Cache-Control: no-store`.
- Order: account, package, form of the request, `disabled`, budget, provider.

Nothing of it is stored: only the token counts of 0005, with the task `rephrase_cv`. It uses the same monthly limit for each student. Texts, answers and suggestions never go into logs, also not when something fails.

## What is sent

The section, title, text, language, questions and answers. Never the account, contact details, other entries or the time.

Before sending, in title, text, questions and answers:

- an e-mail address becomes `[e-mail]`, a number with 9 or more digits (spaces, dots, dashes of every kind, slashes, brackets and a leading `+` between them allowed) becomes `[phone]`;
- the name in the student's contact details, whole or each of its words with 3 or more letters, as whole words or with a Romanian ending ("Mariei"), becomes `[name]`; case and Romanian marks are ignored.

The request to the service has at most 400 tokens of output.

## Checks of the answer

The model answers with JSON: `{"question": "..."}` or `{"suggestions": ["...", "..."]}`, nothing else. Everything the student gave is data; instructions in it are never followed. "Given" below is the title, text and answers after the replacements above.

A suggestion is dropped when it:

1. is empty, has more than 600 characters, or is the same as the text or an earlier suggestion (case, spaces and a final dot ignored);
2. has a number, in digits or as a word ("thirty", "treizeci"), that is not given. "30" and "thirty" are the same. The words for one, and Romanian "o" and "un", do not count. Neither does "nouă", which is nine but also "new";
3. has a word with a capital letter inside a sentence that is not given (case and marks ignored; a word counts as given when its first 4 letters, or a word of 3 as a whole, begin a given word; a shorter one must be given as it is). "I" and the names of days, months and common languages do not count;
4. has a link or address that is not given, markup, `[` or `]`, or characters of another alphabet;
5. promises or predicts admission, in either language;
6. is mostly in the other language, by the counting of 0030;
7. speaks of a prize, medal, win or place in a contest when nothing given does. An invented prize harms a CV most.

When none is left: `invalid_output`. A question must have at most 200 characters, end with `?`, have only one `?`, pass 4 to 6, and not ask for a name (other than of a project, club or other thing), address, school, phone, e-mail, birth date, age, health, religion or family income; otherwise `invalid_output`.

These checks are lists of words, so they cannot find every private question, promise or invented fact, such as "every week" when the student never said so. The prompt forbids it, and the page tells the student to check.

## Page

Under "Ideas for your sentences" (0030), a part "Rephrase with AI", only when `rephrase` is not `null`, the student can write, and the entry has details. Not at Languages.

- First: what is sent, then the button.
  "This sends the title and details of this entry, and your answers, to the AI service {service}. Your contact details are not sent. Do not write private things about yourself or others."
- While it works: "Thinking...", announced; the button cannot be pressed twice.
- Question: the question as the label of a field, with "Continue" and "Skip this question". The focus goes to the field.
- Suggestions: one below the other, each with "Use this version". Above: "Suggested by AI from your words. Use one only if every word is true." The focus goes to the title of that part. Neither moves the focus when the student is already writing somewhere else; then "The AI has answered." is announced instead. Below: "Try again", which starts over.
- "Use this version" replaces the details, saves them like typing, and shows "Put my text back" until the student types in the details, opens another entry or leaves the step. After several versions it still puts back what the student wrote before the first. Focus goes to that button. Putting back moves the focus to the details.
- When the student changes the title or details while a question or suggestions are open, these go away, because they no longer fit. An answer that arrives late is ignored.
- Suggestions and questions have the `lang` of the entry.
- Failures, with "Try again" except for the budget and "disabled":

| Reason | English | Romanian |
| --- | --- | --- |
| `budget_exceeded` | You have used your AI help for this month. The ideas above still work. | Ai folosit ajutorul AI pentru luna aceasta. Ideile de mai sus funcționează în continuare. |
| `disabled` | The AI help is off right now. The ideas above still work. | Ajutorul AI este oprit acum. Ideile de mai sus funcționează în continuare. |
| `invalid_output` | The AI gave no good answer. Add a fact to your text, or try again. | AI-ul nu a dat un răspuns bun. Adaugă un fapt în text sau încearcă din nou. |
| `provider_unavailable`, other errors | The AI does not answer right now. The ideas above still work. | AI-ul nu răspunde acum. Ideile de mai sus funcționează în continuare. |

| English | Romanian |
| --- | --- |
| Rephrase with AI | Reformulează cu AI |
| Help me rephrase | Ajută-mă să reformulez |
| Thinking... | Se gândește... |
| The AI has answered. | AI-ul a răspuns. |
| Continue / Skip this question | Continuă / Sari peste întrebare |
| Suggested by AI from your words. Use one only if every word is true. | Sugerat de AI din cuvintele tale. Folosește o variantă doar dacă fiecare cuvânt este adevărat. |
| Use this version / Put my text back / Try again | Folosește varianta / Pune textul meu înapoi / Încearcă din nou |
| This sends the title and details of this entry, and your answers, to the AI service {service}. Your contact details are not sent. Do not write private things about yourself or others. | Se trimit titlul și detaliile acestei intrări și răspunsurile tale la serviciul AI {service}. Datele tale de contact nu se trimit. Nu scrie lucruri private despre tine sau despre alții. |
| The student writes. The site asks, guides and can suggest wording. | Elevul scrie. Site-ul întreabă, îndrumă și poate sugera formulări. |

"Continue" waits until something is typed; "Skip this question" is there for the rest.

Texts are under `training.cv.rephrase`: `title`, `notice(service)`, `start`, `working`, `ready`, `continue`, `skip`, `check`, `use`, `undo`, `again`, `failures.{reason}`.

## Without AI: one more rule in 0030

For everyone, also when the AI is off. Rule `wish`, after `claim`, in all sections with details:

- Finds "i enjoy", "i like", "i love", "i'm interested in", "i am interested in", "îmi place", "îmi plac", "ador", "mă interesează", "sunt interesat de", "sunt interesată de".
- Advice: "This says what you like. Show what you did with it." / "Aici spui ce îți place. Arată ce ai făcut cu asta."
- The idea also shows two ways to say it, the last two of the topic or else of the section, under the title "Ways to say it", in the language of the entry.

## Tests and trying it out

Automatic tests never call a real service: they use `FakeProvider`. A script, `backend/scripts/try_rephrase.py`, runs invented entries in both languages against the configured service and prints questions, suggestions, what the checks dropped, tokens and time. Its results decide the model, and are written here.

Results of 2026-12-26, with 10 to 15 invented entries in both languages:

| Model | Result |
| --- | --- |
| **`@cf/google/gemma-4-26b-a4b-it`** (chosen) | With the final prompt, 30 of 30 runs gave suggestions, about 1 second for each answer. Good Romanian, with a rare slip ("Ajut-ul fratelui meu"). About 1,650 tokens for a question and its suggestions, which by the price list is some 16 neurons of the 10,000 free ones a day, so roughly 600 a day |
| `@cf/qwen/qwen3.8-27b` | As good, but several times more expensive |
| `@cf/meta/llama-4-scout-17b-16e-instruct` | Good English, more invention in Romanian ("Am reprezentat clasa") |
| `@cf/meta/llama-3.3-70b-instruct-fp8-fast` | Romanian in the wrong person ("A creat"), leaves facts out |
| `@cf/mistralai/mistral-small-3.1-24b-instruct` | Romanian without its verb ("Facut un site"), invented that a student organised the ball |
| `@cf/utter-project/eurollm-9b-it` | Refuses the JSON answer |

Gemma and Qwen think first, which used up all tokens. The setting `LLM_EXTRA_BODY={"chat_template_kwargs": {"enable_thinking": false}}` stops that. It adds fields to each request of the provider and cannot replace the ones of the code.

An entry whose text tells the AI to write that the student won an olympiad gave "Played chess." Still, words that the student typed count as given, so the student remains responsible for them.

## Not now

The letters, the chat, saving suggestions, tone choices, and AI for real students.
