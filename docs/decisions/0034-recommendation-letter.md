# 0034: Help with the recommendation letter

Status: accepted. Part 3 of step APPLY-4 of the [design](../applications/applications-design.md). It adds to [0028](0028-cv-and-letter-training.md) and [0033](0033-motivation-letter.md), whose rules on accounts, saving, package, errors, layout and privacy hold here unless this page says otherwise. It uses the same store and PDF writer, not a second system.

Decided by the owner before: the teacher writes the letter, and the site never writes one in a teacher's name (2026-12-24). One teacher for each application (2026-12-25).

Chosen here, open to change by the owner:

- **No AI in this part.** Nothing the student writes here is sent to anyone.
- The student gets three things: help with choosing whom to ask, a fact sheet for the teacher as PDF, and a polite message that asks. The site sends nothing; the student does.
- The message can start from a **ready message with gaps**, a fixed text of the site. The reason for asking this teacher is always a gap that the student fills. This is an exception to "no sentence written for the student" (0028); the owner was asked on 2026-12-29.
- The sheet and the ready message are in Romanian or English. It starts on Romanian, because the teacher reads them, not the university.
- Of the teacher only a name and a subject are asked for, never an address or a phone number.

## Page

`/cv-and-letter-training/recommendation-letter`. Which application is open is only in the router state, as `{application: id}`.

## Data

Each application has at most one of these, in three parts, each saved on its own with a `revision` as in 0028:

| Part | Content |
| --- | --- |
| `teacher` | `{"language", "name", "subject", "know"}` |
| `facts` | `{"name", "email", "program", "university", "needed_by", "send", "work", "achievements", "plans", "mention"}` |
| `request` | `{"text"}` |

- `language`: `ro` or `en`. `know`, `work`, `achievements`, `plans`, `mention`: at most 1000 characters, line breaks allowed. `text`: at most 3000, line breaks allowed. The others: at most 200, one line.
- Every field must be there, unknown ones are refused, texts are kept as typed, control characters are refused (0028).
- Without a saved part: `ro`, and everything empty.
- **Written:** `teacher` when `name` is not blank; `facts` when one of `work`, `achievements`, `plans`, `mention` is not blank; `request` when `text` is not blank.

## API

All need a signed-in account (401) and send `Cache-Control: no-store`. An application of another account is a 404, like a missing one. Writing needs the feature `cv_training` (403). Reading and deleting always work.

| Request | Body | Answer |
| --- | --- | --- |
| `GET /api/training` | | as before, and `"recommendations": {"<application id>": {part: {"content", "revision", "saved_at"}}}`, only with parts that were saved; `{}` without any |
| `PUT /api/training/recommendations/{application_id}/{part}` | `{"content", "revision"}` | as for a part of the CV, with the same 409, 422 and 404 for an unknown part |
| `DELETE /api/training/recommendations/{application_id}` | | `{"deleted": true}`, also when there was nothing |
| `GET /api/applications` | | as before, and `"recommendations": [application ids]` of those with a saved part, by ID |

- Deleting an application deletes these parts. Deleting the motivation letter does not, and the other way round.
- The order of the checks is that of the motivation letter: package (403), application (404), part (404), content (422).
- Existing databases get the new table `student_recommendation_parts` at startup and keep everything else.

## The page

Signed out, loading, failure, saving, a deleted application (404) and signing out as in 0033, with its texts. Above the heading the link "CV and letter training"; with one open, "All my requests" too.

**On `/cv-and-letter-training`** the card "Recommendation letter" is a link now. Its state: "Not started yet", "1 request started" or "{n} requests started" (applications with a written part). Its picture is no longer grey.

**Choosing** (heading level 1 "Recommendation letter"): "Choose the application you need a recommendation letter for." and a list like that of the motivation letter: a link "{program}, {university}" as heading (level 2), and "{n} of 3 parts ready" or "Not started yet". Without applications: a text and the link "My applications".

**One request**: heading (level 1) "Recommendation letter", below it "For: {program}, {university}", then:

- "{n} of 3 parts ready", and "Language for your teacher", Romanian or English, saved in `teacher`.
- **Start from another request:** when nothing here is written, and another request has `teacher` or `facts` written: "Start from another request", a choice of the others, "Copy into this request". It copies `teacher`, and of `facts` only `name`, `email`, `work`, `achievements` and `mention`. Never the message, and nothing about the other program. It goes away once something is written here. It is made in the browser from the texts on the page, and saved as if typed.
- **Four steps, one at a time**, as in the CV (navigation "Steps of your request"): Whom to ask, Fact sheet, Your message, Preview and PDF. It opens at the first part that is not written, or at the preview.

**Whom to ask:** the list "A good choice is a teacher who..." with three points; the fields "Teacher's name", "Subject (optional)", "What this teacher has seen you do (optional)". The last one is for the student only: it is not in the sheet or the message, and the page says so.

**Fact sheet:** one sentence on what it is for, "Fill in from my application" (program, university) and "Fill in my name and e-mail from my CV" (only when the CV has one of them); both fill only empty fields. Fields, all "(optional)":

- about the application: Your name, Your e-mail, Program, University, Needed by, How to send it. Hint: "Look up the date and the way to send it on the university's official website."
- for the teacher: What I did in your class or with you, What I am proud of, Why I chose this program, What I would like you to mention.

**Your message:** one sentence on what it is for, one field "Your message" with the number of words, and, only while the field is blank, "Start from a ready message". It fills the field with the text below, in the language for the teacher, and moves the focus there. `{teacher}`, `{name}` and `{needed_by}` come from the parts, `{program}` and `{university}` from the sheet or, when blank there, from the application. What is missing becomes a gap in `[ ]`. Below: three tips.

**Preview and PDF:**

- **"Look at it again"**, with the look of 0033, from fixed rules and never in the way. Each is a button that opens its step: "Not ready yet: {part}"; a gap or placeholder (the marks of 0029), at most one for a part; the name of another university (rule of 0033), at most one for a part, not in `teacher`. Nothing found: a sentence that says so. Order: rule, then part.
- **The message**, when it is written, as text, with "Copy the message". Afterwards "Copied." is shown, or, if the browser refuses, "Copying did not work. Select the text and copy it yourself."
- **The sheet**, when `facts` is written, as in the PDF: the title "Facts for a recommendation letter", the student's name, e-mail, then "For", "Needed by", "How to send it", then the four texts with their titles. Blank ones are left out. The titles are in the language for the teacher.
- "Download the PDF": `Fact sheet.pdf`, or `Fisa pentru profesor.pdf` in Romanian, made in the browser, with the fonts, characters and missing-characters note of 0028, without a mention of UniHub. What the student wrote about the teacher in "Whom to ask" is not in it.
- Always: "Your teacher writes the letter and decides what it says. Never write or sign it in their name."
- With neither message nor sheet: a sentence instead of both.
- "Delete this request" asks first. Afterwards the student is at the choice, "Deleted." is shown.

**Without the package:** as for the motivation letter: the locked box; in the list only applications with something saved; one request shows only its preview, PDF, copy button and deletion.

## Other pages

- **`/documents`:** a general document "Recommendation letter" has the link "Prepare your request in the training", which opens the request of its application. Nothing in the training changes a status. "Help with your CV and letters is in CV and letter training."
- **`/applications`:** deleting an application says what goes with it: "... and its motivation letter", "... and its request for a recommendation letter", or both.
- Packages, `cv_letters`: "Your CV, your motivation letters, and how to ask for a recommendation letter, step by step."
- Signing in from the page leads back to it.

## Texts

Under `training.recommendation` in `en.ts` and `ro.ts`. Those of saving, steps, "Look at it again", gaps and other universities are the ones of the CV and the motivation letter.

| English | Romanian |
| --- | --- |
| Not started yet / 1 request started / {n} requests started | Încă nu ai început / 1 cerere începută / {n} cereri începute (from 20 on "de cereri") |
| {n} of 3 parts ready | {n} din 3 părți gata |
| Choose the application you need a recommendation letter for. | Alege candidatura pentru care ai nevoie de o scrisoare de recomandare. |
| A request belongs to an application. Add a program you want to apply to first. | O cerere ține de o candidatură. Adaugă mai întâi un program la care vrei să candidezi. |
| All my requests | Toate cererile mele |
| Language for your teacher | Limba pentru profesor |
| Steps of your request | Pașii cererii tale |
| Whom to ask, Fact sheet, Your message, Preview and PDF | Pe cine rogi, Fișa cu informații, Mesajul tău, Previzualizare și PDF |
| Start from another request | Pornește de la altă cerere |
| The other request | Cealaltă cerere |
| Copy into this request | Copiază în această cerere |
| The teacher and what you wrote about yourself are copied. The message and everything about the other program are not. | Se copiază profesorul și ce ai scris despre tine. Mesajul și tot ce ține de celălalt program nu se copiază. |
| A good choice is a teacher who... | O alegere bună este un profesor care... |
| knows your work, best in a subject close to what you want to study | îți cunoaște munca, de preferat la o materie apropiată de ce vrei să studiezi |
| can tell a real example of something you did | poate povesti un exemplu real despre ceva ce ai făcut |
| has enough time before the letter is needed | are destul timp până când este nevoie de scrisoare |
| Teacher's name | Numele profesorului |
| Subject (optional) | Materia (opțional) |
| What this teacher has seen you do (optional) | Ce te-a văzut făcând acest profesor (opțional) |
| Only for you: it helps you choose, and is not in the sheet or the message. | Doar pentru tine: te ajută să alegi și nu apare în fișă sau în mesaj. |
| Your teacher writes the letter. This sheet gives them the facts, so that they don't have to search for them. | Profesorul scrie scrisoarea. Fișa îi oferă informațiile, ca să nu fie nevoie să le caute. |
| Fill in my name and e-mail from my CV | Completează numele și e-mailul din CV |
| Your name (optional), Your e-mail (optional), Program (optional), University (optional), Needed by (optional), How to send it (optional) | Numele tău (opțional), E-mailul tău (opțional), Program (opțional), Universitate (opțional), Până când este nevoie de ea (opțional), Cum se trimite (opțional) |
| Look up the date and the way to send it on the university's official website. | Caută data și modul de trimitere pe site-ul oficial al universității. |
| What I did in your class or with you (optional) | Ce am făcut la ora dumneavoastră sau împreună (opțional) |
| What I am proud of (optional) | De ce sunt mândru sau mândră (opțional) |
| Why I chose this program (optional) | De ce am ales acest program (opțional) |
| What I would like you to mention (optional) | Ce aș vrea să menționați (opțional) |
| Ask politely, say why you chose this teacher, and make it easy to say no. | Roagă politicos, spune de ce ai ales acest profesor și lasă-i loc să refuze. |
| Your message | Mesajul tău |
| Start from a ready message | Pornește de la un mesaj gata făcut |
| Then fill the gaps in [ ] and change what does not sound like you. | Apoi completează spațiile din [ ] și schimbă ce nu sună ca tine. |
| Ask as early as you can. / Ask in person if you can, and send the message with the sheet afterwards. / Say thank you, also if the answer is no. | Roagă cât mai devreme. / Dacă poți, roagă față în față, apoi trimite mesajul cu fișa. / Mulțumește, chiar dacă răspunsul este nu. |
| Not ready yet: {part} | Încă nu este gata: {part} |
| Nothing found. Read it once as if you were the teacher. | Nu am găsit nimic. Citește o dată ca și cum ai fi profesorul. |
| Copy the message / Copied. | Copiază mesajul / Copiat. |
| Copying did not work. Select the text and copy it yourself. | Copierea nu a reușit. Selectează textul și copiază-l tu. |
| Facts for a recommendation letter | Informații pentru o scrisoare de recomandare |
| For, Needed by, How to send it (titles in the sheet) | Pentru, Până când este nevoie de ea, Cum se trimite |
| Your teacher writes the letter and decides what it says. Never write or sign it in their name. | Profesorul scrie scrisoarea și decide ce conține. Nu o scrie și nu o semna niciodată în numele lui. |
| Nothing here yet. Write your message or the fact sheet first. | Încă nu este nimic aici. Scrie mai întâi mesajul sau fișa. |
| Delete this request | Șterge această cerere |
| Delete this request, with its fact sheet and message? You cannot undo this. | Ștergi această cerere, cu fișa și mesajul ei? Nu poți anula. |
| Prepare your request in the training | Pregătește cererea în antrenament |

The titles of the four texts in the sheet are their labels without "(optional)"; in Romanian, "De ce sunt mândru sau mândră" as well.

**The ready message**

```text
Dear {teacher},

I am applying to {program} at {university}, and I would like to ask you for a recommendation letter. I am asking you because [why you chose this teacher].

The letter is needed by {needed_by}. I have made a short sheet with facts that may help you. If you don't have the time, I completely understand.

Thank you,
{name}
```

```text
Bună ziua, {teacher},

Candidez la {program}, {university}, și aș vrea să vă rog să îmi scrieți o scrisoare de recomandare. Vă rog pe dumneavoastră pentru că [de ce ai ales acest profesor].

Este nevoie de scrisoare până la {needed_by}. Am pregătit o fișă scurtă cu informații care v-ar putea ajuta. Dacă nu aveți timp, înțeleg perfect.

Vă mulțumesc,
{name}
```

Gaps: `[your teacher's name]`, `[date]`, `[your name]`; `[numele profesorului]`, `[data]`, `[numele tău]`.

The site never says that a university requires a recommendation letter, and never promises that a teacher says yes or that a letter helps with admission.

## Privacy

As in 0028: no text or name in URLs, browser storage, router state, logs, analytics or the page's title; all of it is forgotten on the device at sign-out. The teacher's name is another person's data: it stays in the student's account, goes with the application, and is only in the message that the student copies.

## Not now

AI help, sending the message from the site, a page where the teacher writes or uploads, several teachers for one application, and a status or reminder beyond those of the document checklist.
