# 0021: Applications and own deadlines

Status: accepted. Step APPLY-1 of the [design](../applications/applications-design.md), which the owner approved.
**Changed by [0033](0033-motivation-letter.md):** deleting an application also deletes its motivation letter, and says so. The answers list the applications that have a letter.
**Changed by [0034](0034-recommendation-letter.md):** deleting an application also deletes its request for a recommendation letter, and says so.

## Data

- **Application:** `id`, `program_id` (number or null), `program_name`, `university_name`, `created_at`. The names are stored too, because
  the catalog can change and because a program can be typed in.
- **Date:** `id`, `application_id` (null for a personal date), `title`, `date` ("YYYY-MM-DD"), `time` ("HH:MM", 24 hours, or null),
  `time_zone` (an IANA name, or null), `note` (or null), `done`, and `source` = "student", `source_url` = null and `academic_year` = null,
  which are for official dates later. `created_at` is when the student added it; no request can set or change it, and it is null only in a database from an
  earlier version of this step.
- A time and its time zone come together or not at all.

## API

All need a signed-in account (401) and send `Cache-Control: no-store`. An ID of another account is a 404, like a missing one.

| Request | Body | Answer |
| --- | --- | --- |
| `GET /api/applications` | | `{"can_edit", "applications": [...], "dates": [...]}`; applications by creation, dates by date, then those without a time, then by time, then ID |
| `POST /api/applications` | `{"program_id"}` or `{"program_name", "university_name"}` | 201 and the application |
| `PUT /api/applications/{id}` | `{"program_name", "university_name"}` | the application; only for typed ones, otherwise 409 |
| `DELETE /api/applications/{id}` | | `{"deleted": true}`; its dates go too |
| `POST /api/application-dates` | `{"application_id", "title", "date", "time", "time_zone", "note"}` | 201 and the date, not done |
| `PUT /api/application-dates/{id}` | the same and `"done"` | the date |
| `DELETE /api/application-dates/{id}` | | `{"deleted": true}` |

- `application_id`, `time`, `time_zone` and `note` may be left out, which means null. A change replaces the whole date and must have
  `done`, so that it never reopens a date by accident; a new date cannot have it.
- Dates on one day are ordered by the written time, also when their time zones differ. `created_at` is UTC and ends in "Z".
- **Package:** creating and changing need the feature `deadline_timeline` (403 "Your package does not include this feature"). Reading and
  deleting always work, because the data is the student's. `can_edit` says whether the package includes it.
- With `program_id` the server takes the names from the catalog (`name`, the one that results show); an unknown one is a 404. The same `program_id` twice in one
  account is a 409; typed names may repeat. Both kinds of body at once, or neither, is a 422.
- Text is trimmed. Names and titles: 1 to 200 characters. Note: up to 1000; empty becomes null. Control characters other than a line
  break in the note are refused, tabs too; `\r\n` becomes `\n`. Dates from 2000-01-01 to 2100-12-31 that exist. Unknown fields are refused. All are 422 and, as in
  the quiz, no answer or log repeats what the student wrote.
- At most 50 applications and 500 dates per account; one more is a 409.
- Existing databases get the new tables at startup and keep everything else.

## Page `/applications`

"My applications" / "Candidaturile mele". It belongs to the student's profile (owner, 2026-12-25): the list at the side of
`/account` has the link "My applications" directly after "My profile", with every package. The header and its mobile menu have no link of their own to it; the header's list of
package features and the bell's panel still lead there. Above its heading, a signed-in student has the link "My account" back to `/account`.

- **Signed out:** what the page is for and a link to sign in, after which the student comes back here.
- **Package without the feature and nothing saved** (owner, 2026-12-25: the tracker is not for the free package): only the heading, what it is for, and one box with a lock, the package it is in and
  the link to the packages. A status that the last entry was deleted may stay, and so does an open form, with what was typed. No list, calendar, countdown or "no applications yet".
- **Package without the feature, with saved entries:** the same box, whose text also says that they stay, and then the page. Existing entries are shown, without add, edit or done, but can be deleted.
- **Countdown:** the first unfinished date that is not over, large, with title, program, date and what is left. With nothing left to
  come it is not shown. With no dates at all, an empty state explains how to start.
- **Path in the countdown** (owner, 2026-12-25: a visual with some animation): beside the text, below it on phones, a graduation cap goes up a hill to a flag, which stands for the date.
  - The way has marks for 30, 7, 3 and 1 days, evenly spaced, and in between the place follows the time that is left: at the start with 30 days or more, at the flag when it is
    time. For a date without a time, whole calendar days count, and its own day is at the flag.
  - When it appears, or when another date comes next, the cap moves to its place and the flag waves; everything stands still after at most 5 seconds. Later it moves only as the time passes.
    With reduced motion, everything is in its place at once.
  - It is a decoration (`aria-hidden`): the text says everything that it shows. It never claims how well the student is prepared.
- **Stopwatch in the countdown** (owner, 2026-12-25): what is left is shown on the dial of a stopwatch instead of as plain large text.
  - The dial shows one number above its unit, never two (owner, 2026-12-25): whole days from 24 hours on ("2 days" with 2 days and 5 hours left), below that whole hours ("5 hours"),
    and in the last hour minutes ("12 minutes"). A date without a time has its days, or the words "Today" and "Tomorrow".
  - The yellow ring is the share of the time that has passed between the moment when the student added the date and its end (owner, 2026-12-25): added now for tomorrow at this time, it is
    empty now, half full after 12 hours and full when it is time. The end is the date's time, or the end of its day without one. A later change of the date moves the end, never the start.
    If it is not known when the date was added, the ring is empty. The hand points to the end of the yellow part.
  - The hand turns to its place when the stopwatch appears, and everything stands still after at most 5 seconds; later it moves only as the time passes. With reduced motion, it is in its place at once.
  - The stopwatch is `aria-hidden`; the same words as before ("In 2 days and 5 hours") are there for assistive technology.
- **What is left:** a date without a time lasts until the end of that day where the student is: "Today", "Tomorrow", "In {n} days"; afterwards
  "Yesterday" or "{n} days ago". With a time, the moment is exact in its time zone: from 24 hours on "In {d} days and {h} hours", below
  that "In {h} hours and {m} minutes", below an hour "In {m} minutes". It is updated at least every minute without announcing each change
  to screen readers. A time in another zone than the student's shows both.
- **List:** groups "Overdue", "Next 7 days", "Next 30 days", "Later" and "Done"; empty ones are left out. Each date has its title, program,
  date in the language's format, what is left (not when done), note, and the label "Added by you".
- **Month view:** a month with previous, next and "Today"; days with dates are marked not by colour alone, and choosing a day lists its dates. On
  phones it comes after the list.
- **Forms:** add an application (program and university), add and edit a date (application or "Personal", title, date, optional time with time
  zone, preset to the student's own, note). Errors are next to their field, focus goes to the first one, and a failed request keeps
  what was typed. Deleting an application asks first and says how many dates go with it.
- **"Add to my applications: {program}, {university}"** (now "Track deadline" with a confirmation, see 0023) on every program of version 2's full results and of the comparison, only when the
  account may edit. Afterwards it says that the program is there and links to the page.
- **Details:** "Next 7 days" is up to day 7 of the student's calendar, "Next 30 days" up to day 30. Started minutes count as whole ones, so
  the last minute is "In 1 minute". A date with a time that ended on the same day says "Earlier today". An hour that the clocks repeat counts
  from its first time. While a form is open, the other forms cannot be opened, so that nothing typed is lost. Applications have their own list. A typed
  application cannot be renamed on the page yet, only through the API. Signed in, the header is a menu below 1280 px.
- Never: a proposed date, a required document or a statement about the university that the student did not enter.

## Page `/documents`

**Changed by [0024](0024-document-checklist.md) and [0028](0028-cv-and-letter-training.md):** the page now has the document checklist, and help with writing is in "CV and letter training". Only the section "Document review" stays as described here.

"Documents" / "Documente". The owner decided that documents do not belong next to the deadlines. The CV and the motivation letter come here
later (APPLY-4), so for now the page says that this is their place. It is open to everyone, also signed out, and shows nothing about packages.

- A section "Document review" with the button "Upload a document". It opens no file dialog, sends nothing and says: "Not available yet. Document
  review will come in a later version. Please do not send us documents for now."
- Links to it, only for signed-in students like "Compare programs": in the header's package menu and in the mobile menu.
- `/applications` has no document section, upload button or notice.

## Texts

| English | Romanian |
| --- | --- |
| My applications | Candidaturile mele |
| Add an application | Adaugă o candidatură |
| Add a date | Adaugă o dată |
| Today, Tomorrow, Yesterday | Astăzi, Mâine, Ieri |
| In {n} days / {n} days ago | Peste {n} zile / Acum {n} zile |
| Overdue, Next 7 days, Next 30 days, Later, Done | Depășite, Următoarele 7 zile, Următoarele 30 de zile, Mai târziu, Finalizate |
| Personal | Personal |
| Added by you | Adăugat de tine |
| Documents | Documente |
| Document review | Verificarea documentelor |
| Upload a document | Încarcă un document |
| Not available yet. Document review will come in a later version. Please do not send us documents for now. | Încă nu este disponibilă. Verificarea documentelor va veni într-o versiune viitoare. Te rugăm să nu ne trimiți documente deocamdată. |
| Add to my applications | Adaugă la candidaturile mele |

Numbers use the right plural in both languages ("In 1 hour and 5 minutes", "Peste 21 de zile").

## Privacy

Titles, notes and names never appear in URLs, browser storage, logs or analytics. The page keeps them in memory and forgets them at sign-out,
also when an answer arrives after it.
