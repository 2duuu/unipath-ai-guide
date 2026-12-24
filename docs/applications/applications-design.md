# Deadline calendar and application help: design

Status: **proposed**. Waiting for the owner's approval of the decisions at the end. Nothing here is implemented.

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
- **Reminders without e-mail:** upcoming dates are shown on the page and in the account, and a calendar file (`.ics`) with
  reminders can be added to Google, Apple or Outlook calendars. It needs no service and costs nothing. A downloaded
  file does not follow later changes, and the page says so.
- **Where a date comes from is always visible:** "Added by you" now, "Official" with a source link and academic year once data is
  collected. The site never proposes a date without a source.
- If an official date changes later, the student sees the old and the new one. Their own dates are never overwritten.

### 2. Document checklist

- Per application: the document, its status (to do, in progress, ready, sent) and an optional due date, which appears in the calendar.
- The student can add common documents from a general list, for example diploma, identity document, language certificate, CV,
  motivation letter, recommendation letter. The page says that this list is general and that the university's site decides.
- Once official requirements are collected, they fill the checklist, with their source.
- It tracks documents only. It does not store them.

### 3. CV and letters

- **CV:** a guided form (education, projects, activities, languages, skills) with tips and a preview, as PDF.
- **Motivation letter:** guiding questions first (why this program, which experience shows it, what next), then an editor with a
  separate version per application, as PDF.
- **Recommendation letter:** the teacher writes it. The student gets help with choosing whom to ask, a polite request, and a
  fact sheet for the teacher. The site never writes a letter in a teacher's name.
- **Checks that need no AI:** missing parts, too short or too long for a limit that the student enters, placeholders left in,
  and the name of another university from their applications.
- **AI feedback, optional:** comments on clarity, structure, concrete examples and link to the program. It asks questions and points to
  sentences. It does not write the letter, invent experiences or predict admission. Without a provider the rest still works.

### 4. Document review

- First: the CV and letters written on the site, with the checks and feedback above.
- Uploading files comes later and needs its own decision, because diplomas and identity documents are sensitive and need safe
  storage. Until then the site does not ask for them.

## Privacy

- Only the student's account can open its applications, dates and texts. All can be deleted, one by one and with the account.
- The form for a CV does not ask for a birth date, a photo, an address or an identity number.
- Texts go to an AI provider only when the student presses the button, after a notice about what is sent. Name and contact details
  are left out. Texts are not kept in logs, and usage counts are stored without content.
- No titles, notes or texts in URLs, analytics or logs.

## Steps

Each one is usable alone and follows the test-first workflow.

| Step | Result |
| --- | --- |
| APPLY-1 | Applications and own deadlines, the page with list and month view, "Add to my applications" on results and comparison |
| APPLY-2 | Calendar file with reminders, upcoming dates in the account |
| APPLY-3 | Document checklist |
| APPLY-4 | CV and motivation letter with the checks and PDF, help with recommendation letters |
| APPLY-5 | Optional AI feedback |
| Later | Collected official deadlines and documents, e-mail reminders, uploads |

## Decisions for the owner

1. **Which package?** Proposed: the calendar, checklist, CV and letters in Application Prep, as the packages page says.
   Packages can be claimed for free while testing. The alternative is own deadlines free for everyone.
2. **Reminders.** Proposed: the page and the calendar file now; e-mail once the site is hosted, because it needs an e-mail
   service and a server that is always on.
3. **AI and texts.** Proposed: feedback only; the student writes the text.
4. **Uploads.** Proposed: none for now.
