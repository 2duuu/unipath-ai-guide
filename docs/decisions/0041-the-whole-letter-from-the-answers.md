# 0041: The whole letter from the answers

Status: accepted. It changes [0033](0033-motivation-letter.md), which holds for everything that this page does not name.

The owner tested the motivation letter on 2027-01-01, answered the questions and got no draft and no tips. The cause: the AI is off unless the settings of the server turn it on, and then the page asked its own questions without saying that nothing would be written. Decided by the owner:

- When the questions of **all sections** are answered, the AI writes the letter from the answers. The student then rephrases it by hand.

What stays: only facts from the student's answers, unchanged drafts get a reminder and never stop the PDF, and the AI is off in production.

## Step "Your letter"

A letter has **eight steps**: the five sections, **"Your letter"** (`letter`), "Greeting and details", "Preview and PDF". It is no part of the data: nothing new is saved. Its mark in the list of steps never shows as written.

From top to bottom:

1. **Writing with AI**, only while a section has a blank text, and the student can use the AI:
   - A section is **ready** when it has a text that is not blank, an answer that is not empty, or four answers (also all skipped).
   - Not all ready: "Answer the questions of every section first. Then the AI writes your letter here." and "Still to answer:" with a button for each section that is not ready, which opens it. There is no button to write.
   - All ready, and a blank section has an answer that is not empty: what is sent, the note about rules of 0033, and the button **"Write my letter from my answers"**.
   - All ready, but no blank section has such an answer: only the part 3 below.
2. **Without AI** (off, or not for this student) and with a blank section: "Automatic writing is off right now. Write each part in your own words from your answers." Under each blank part, the student's answers of it that are not empty are listed with their questions.
3. **The letter:** the five sections in their order, each with its name as a heading (level 3) and a field with that name as its label, the number of words, where the text came from, and the tips below, which begin with another idea in each part. It is the same text as in the step of the section, saved in the same way. Fields are always there, so a student can also write alone.

### Writing

- One press writes every section whose text is blank and that has an answer that is not empty, one after another in their order, each with the request of 0033 (`write: true`, all answers of the section). So each paragraph has the checks, the second try, the budget and the history of 0033.
- Each paragraph goes **into the text at once**, as an unchanged draft (`text` and `draft` are the paragraph), and is saved. The press is the student's decision, and a text that is not blank is never replaced: not one from before, and not one that the student starts to type while the AI writes. Such a paragraph is then only in the history.
- While it works, "Writing: {section} ({n} of {total})" is announced, and the button cannot be pressed twice. It goes on while the student opens another step of the letter. After leaving the letter, signing out or starting to delete the letter, nothing more is asked or put in, also when the deletion fails.
- At the end, "Your letter is ready. Now make it your own: change every part until it sounds like you." is announced when every section that was asked for is written, and the focus goes to the heading of the first part that was written, unless the student is writing somewhere.
- `invalid_output` or `no_facts` for a section: the others are still written, then an alert "Not written: {sections}. Try again, or write it yourself." Any other reason, or a failed request, stops: the alert is the text of 0032 for it, and what was written stays. The button is still there for what is blank. A section that the student starts to write before its turn is not sent any more. After `disabled` or `budget_exceeded` it is not, until the page is opened again.

## In a section

- With AI, the last question no longer leads to a paragraph by itself. After four answers, or when the AI has nothing left to ask: "That is all for this section. Go on to the next one. When every section is answered, the AI writes your letter in "Your letter"." "Write a paragraph from my answers" stays below it, for a student who wants only this section, and "Write it now" stays during the questions. Both show the draft as in 0033. After four answers no request is made.
- After four skipped answers the same text is shown, without the button.
- The hint before the questions: "Answer up to 4 short questions in each section. Then the AI writes your letter from your answers."
- **Without AI**, after the last question: "Automatic writing is off right now." before "Now write it in your own words. Your answers stay here." So nobody waits for a letter that does not come.
- **Tips for rephrasing** (before: "Make it your own"), with the same ideas, are shown for **every** text that is not blank, also one that the student wrote alone, with and without AI.

## Opening a letter

It opens at the first section without a text, as before. But when every section has a text or an answer that is not empty, and one has no text, it opens at "Your letter". With every text written it opens at the preview.

## API

`POST .../interview` with `write: false` never writes any more. When nothing is left to ask (four answers, or the AI says it is done), all four values are `null`; with four answers the AI is not asked. Nothing is added to the history then. Everything else is as before: `write: true` writes, and a reason is a reason. With four skipped answers and `write: false` the answer is also four times `null`, not `no_facts`.

## Texts

| English | Romanian |
| --- | --- |
| Your letter (the step) | Scrisoarea ta |
| Answer up to 4 short questions in each section. Then the AI writes your letter from your answers. | Răspunde la cel mult 4 întrebări scurte în fiecare secțiune. Apoi AI-ul îți scrie scrisoarea din răspunsurile tale. |
| That is all for this section. Go on to the next one. When every section is answered, the AI writes your letter in "Your letter". | Asta e tot pentru această secțiune. Treci la următoarea. Când ai răspuns la toate secțiunile, AI-ul îți scrie scrisoarea la pasul „Scrisoarea ta”. |
| Automatic writing is off right now. | Scrierea automată este oprită acum. |
| Automatic writing is off right now. Write each part in your own words from your answers. | Scrierea automată este oprită acum. Scrie fiecare parte cu cuvintele tale, din răspunsurile tale. |
| Answer the questions of every section first. Then the AI writes your letter here. | Răspunde mai întâi la întrebările din fiecare secțiune. Apoi AI-ul îți scrie scrisoarea aici. |
| Still to answer: | Mai ai de răspuns: |
| This sends your answers in all sections and the names of the program and university to an AI service. Your name and contact details are left out. Do not write private things about yourself or others. | Se trimit răspunsurile tale din toate secțiunile și numele programului și al universității la un serviciu AI. Numele și datele tale de contact sunt lăsate deoparte. Nu scrie lucruri private despre tine sau despre alții. |
| Write my letter from my answers | Scrie-mi scrisoarea din răspunsurile mele |
| Writing: {section} ({n} of {total}) | Se scrie: {section} ({n} din {total}) |
| Your letter is ready. Now make it your own: change every part until it sounds like you. | Scrisoarea ta este gata. Acum fă-o a ta: schimbă fiecare parte până sună ca tine. |
| Not written: {sections}. Try again, or write it yourself. | Nescris: {sections}. Încearcă din nou sau scrie tu. |
| Tips for rephrasing | Sfaturi pentru reformulare |

They are under `training.letter`: `steps.letter`, `hint`, `sectionDone`, `writingOff`, `own.title` and a new group `whole` (`off`, `first`, `toAnswer`, `notice`, `write`, `writing(section, n, total)`, `ready`, `notWritten(sections)`).

## Turning the AI on for a test at home

The start scripts `backend/start_api.ps1` and `backend/start_api.sh` read `backend/.env` when it is there. Git ignores that file. So the settings are written once, as in `backend/.env.example`. Production does not use these scripts.

## Tried

2027-01-02, two invented students, `@cf/google/gemma-4-26b-a4b-it`: each letter of five paragraphs took 6 to 11 seconds, and all ten paragraphs passed the checks. One was still wrong in meaning ("notițe bune", good notes, became "note bune", good grades), as in 0033. That is why the student is asked to read and change every part.

The whole journey on the site with the real AI, in English on a wide screen and in Romanian on a phone: the letter was there after 4 to 5 seconds, and nothing in it was missing from the answers. The AI left out the last answer, "thank you for reading".
