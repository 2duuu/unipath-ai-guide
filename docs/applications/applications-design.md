# Deadline calendar and application help: design

Status: **approved by the owner on 2026-12-24**, with the answers under "Decisions". Steps APPLY-1 to APPLY-3 are built.

The owner wants these before collecting university data. So everything must be useful with dates and
documents that the student enters, and take official data later without a rebuild.

The packages page already lists these features, and none exists yet: deadline timeline, motivation letter
training, CV training and AI feedback (Application Prep), deadline reminders and document checks (Guided Support).

## What the student gets

One new page, **My applications** (`/applications`), for signed-in students. An application is one program:
from the results, the comparison or the catalog, or typed in, so that any program in Europe works.

### 1. Deadline calendar

- Dates of an application: a name ("Online registration", "Exam", "Documents"), a date, an optional time with its
  time zone, a note, and done or not done. Personal dates without a program are possible too.
- An overview: overdue, the next 7 days, the next 30 days, later. A month view next to it. On phones, the list comes first.
- **Countdown:** the next unfinished date is shown large, with the days, hours and minutes left. Every other date says how long is left.
- **Notifications on the site:** a bell in the header with the number of dates that need attention, and a list of them on every page.
  The student chooses how early: 7, 3 or 1 day before.
- **"Add to Google Calendar"** on each date, because notifications on the site only reach a student who opens it. It costs nothing. Google does not get
  later changes, and the page says so. A connection that keeps Google up to date by itself is possible later.
- **E-mail** is future work, not part of the MVP.
- **Where a date comes from is always visible:** "Added by you" now, "Official" with a source link and academic year once data is
  collected. The site never proposes a date without a source.
- If an official date changes later, the student sees the old and the new one. Their own dates are never overwritten.

### 2. Document checklist

- Per application: the document, its status (to do, in progress, ready, sent) and an optional due date, which appears in the calendar.
- The student can add common documents from a general list, for example diploma, identity document, language certificate, CV,
  motivation letter, recommendation letter. The page says that this list is general and that the university's site decides.
- Once official requirements are collected, they fill the checklist, with their source.
- It tracks documents only. It does not store them.

### 3. CV and letter training

One service with one entry in the menu (owner, 2026-12-25). It opens with three cards: CV, motivation letter, recommendation letter. The page and the CV: [0028](../decisions/0028-cv-and-letter-training.md).

- **CV:** a guided form (education, projects, activities, languages, skills) with tips and a preview, as PDF.
- **Motivation letter, section by section:** opening, why this field, experiences, why this program, what next. In each section the
  student first answers short questions, with their answers beside the text field, and then writes the text. With the AI on, it asks
  the questions and writes one paragraph from the answers, which the student makes their own (owner, 2026-12-29).
  It is a process of self-discovery; the letter is its result. There is a separate letter per application, as PDF. Contract: [0033](../decisions/0033-motivation-letter.md).
- **Recommendation letter,** in two ways (owner, 2026-12-29): the teacher writes it, and the student gets help with choosing whom to ask, a polite
  request, and a fact sheet for the teacher; or the teacher asked the student for a draft, which the student writes in guided parts and the teacher
  reads, changes and signs. The site never writes it. Contract: [0034](../decisions/0034-recommendation-letter.md).
- **Checks that need no AI:** missing parts, too short or too long for a limit that the student enters, placeholders left in,
  the name of another university from their applications, and general sentences.
- **AI guide, optional:** it asks the next useful question ("What did you do when that failed?"), comments on clarity, structure and
  concrete examples, and can suggest a better formulation for a phrase that the student wrote. A suggestion is short, says why
  it is better, and is never inserted by itself. In the motivation letter it also writes one paragraph at a time, only from the
  student's answers. It never writes from nothing, never invents experiences and never predicts admission. Without a provider, fixed questions and the checks still work.

#### Letters that read as the student's own

Passing AI detectors is not a goal of these steps (owner, 2026-12-24). The goal is a letter that the student really wrote:

- The AI writes a paragraph only from the student's own answers. It is a draft, marked as one, and the student is asked to change it: a detail
  only they know, a sentence that could be in anyone's letter, a word they would never use (owner, 2026-12-29; until then the AI never wrote a paragraph).
- The page says that some universities have rules about AI in letters, and that the letter must be true and the student's own. It does not block an unchanged draft.
- A check points to general sentences that could stand in anyone's letter, and asks for a detail that only the student knows.
- The writing history (answers, AI drafts, versions, dates) stays in the account and can be downloaded and deleted. It marks what came from the AI. If somebody doubts the letter, it shows how it was written.

#### Own-words check (APPLY-6)

The owner's idea of 2026-12-24: when a letter is done, check it for AI-like text, show a percentage, and help the student to
rephrase those sentences step by step, with guidance but not with the AI's words.

1. The student starts the check. It marks sentences that read as general or AI-like, and says why.
2. For each one the site asks a question ("Which moment made you think this?"). The student writes the new sentence. The site does
   not offer a finished one.
3. The student can check again. The result is about the letter being their own, not about reaching a number.

What it shows:

- **The detector's estimate**, if one is connected: a percentage with the sentence "This is an estimate and can be wrong, also for
  text that you wrote yourself." It is never called proof, a pass or a guarantee, and never blocks the student or is shown to others.

The site does not count what was typed and what was pasted: the owner found it not relevant (2026-12-25).

**First choice: a free open-source model on our own server.** Letters then never leave the site, and nothing has to be bought. Such models
are usually less accurate than paid services and need more memory. Steps: check the licences and pick two or three, measure them on
English letters that Romanian students wrote and on AI-written ones, connect the best one behind the student's consent, and
look at paid services only if none is good enough.

An outside service would need: the owner's choice after a test with English texts that
Romanian students wrote, because detectors wrongly flag people who write in a second language more often; the student's consent before
each check, with name and contact details left out; a provider that does not keep the texts; and a budget. Until then, steps 1 to 3 work
with the site's own checks and the AI guide, without a percentage.

There are no tricks to mislead detectors, such as rewording generated text until it passes, and the site never promises that a letter passes.

#### Language of the letters

Almost all letters will be in English (owner, 2026-12-24). The checks, the AI guide's feedback on texts and the own-words check support
English first. A letter in another language can still be written and saved as PDF; the page says which checks do not cover it. The
page itself, with its questions and explanations, is in English and Romanian like the rest of the site.

### 4. Document review

- First: the CV and letters written on the site, with the checks and feedback above.
- Uploading files comes later and needs its own decision, because diplomas and identity documents are sensitive and need safe
  storage. The page already has a place for it, which says that it is not available yet and takes no files.

## Privacy

- Only the student's account can open its applications, dates and texts. All can be deleted.
- The form for a CV does not ask for a birth date, a photo, an address or an identity number.
- Texts go to an AI provider only when the student presses the button, after a notice about what is sent. Name and contact details
  are left out. Texts are not kept in logs, and usage counts are stored without content.
- No titles, notes or texts in URLs, analytics or logs.

## Steps

Each one is usable alone and follows the test-first workflow.

| Step | Result |
| --- | --- |
| APPLY-1 | Applications and own deadlines, the page with countdown, list and month view, "Add to my applications" on results and comparison, and the page "Documents" as the place for document review. Contract: [0021](../decisions/0021-applications-and-deadlines.md) |
| APPLY-2 | Notifications on the site and "Add to Google Calendar". Contract: [0022](../decisions/0022-reminders-and-google-calendar.md) |
| APPLY-3 | Document checklist. Contract: [0024](../decisions/0024-document-checklist.md) |
| APPLY-4 | "CV and letter training", in three parts: 1. the page with three cards and the CV ([0028](../decisions/0028-cv-and-letter-training.md)); 2. the motivation letter section by section, the checks, PDF, writing history ([0033](../decisions/0033-motivation-letter.md)); 3. help with recommendation letters ([0034](../decisions/0034-recommendation-letter.md)) |
| APPLY-5 | Optional AI guide: questions, feedback and formulations |
| APPLY-6 | Own-words check; the percentage once a detector is chosen |
| Later | Collected official deadlines and documents, e-mail reminders, uploads |

## Decisions (owner, 2026-12-24)

1. **Package:** Application Prep and higher, as the packages page says.
2. **Reminders:** a countdown and notifications on the site now, and a link to Google Calendar instead of a file to download (2026-12-25); e-mail in the future.
3. **AI and texts:** the AI asks the right questions, guides section by section, suggests better formulations and gives feedback. Since 2026-12-29 it
   also writes a paragraph of the motivation letter from the student's answers. It never writes a letter by itself.
   Passing AI detectors is not a goal of the first steps. Later the site checks a finished letter and helps the student to put
   AI-like sentences into their own words; see "Own-words check".
4. **Uploads:** not now. Their place is a page of its own, "Documents", away from the deadlines. It says that they are not available yet, and
   the CV and motivation letter have their own page, "CV and letter training" (2026-12-25), and "Documents" links to it.
