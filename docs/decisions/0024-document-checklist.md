# 0024: Document checklist

Status: accepted. Step APPLY-3 of the [design](../applications/applications-design.md). It builds on [0021](0021-applications-and-deadlines.md),
[0022](0022-reminders-and-google-calendar.md) and [0023](0023-track-deadline.md), whose rules on accounts, errors, text and privacy stay as they are.
**Changed by [0028](0028-cv-and-letter-training.md):** the sentence that help with the CV and the motivation letter comes later is now a link to the training, and a general document "CV" has a link to it.
It replaces what 0021 says about `/documents`, except for the section "Document review".
**Changed by [0033](0033-motivation-letter.md):** a document "Motivation letter" of an application links to the letter of that application.
**Changed by [0034](0034-recommendation-letter.md):** a document "Recommendation letter" of an application links to the request of that application.

Decided by the owner on 2026-12-25:

- The checklist lives on "Documents", grouped by application. "My applications" has a short progress line and a link.
- It starts empty. "Add documents" offers a general list to tick, with nothing ticked.
- Each application has its own documents. Nothing is shared between applications.

## Data

**Document:** `id`, `application_id`, `kind`, `name`, `status`, `due_date`, `note`, `created_at`, and for official requirements later `source` = "student",
`source_url` = null and `academic_year` = null.

- `kind` is one of the general documents, in this order: `diploma`, `identity`, `language_certificate`, `cv`, `motivation_letter`, `recommendation_letter`. `name` is what the student typed.
  Exactly one of the two is set and the other is null, so that a general document has its name in the page's language.
- `status`: `todo`, `in_progress`, `ready` or `sent`. A new document is `todo`.
- `due_date`: "YYYY-MM-DD" or null, without a time. `note`: text or null. `created_at`: UTC, ends in "Z", set by the server only.
- No file, link or content of a document is stored.

## API

All need a signed-in account (401) and send `Cache-Control: no-store`. An ID of another account is a 404, like a missing one.

| Request | Body | Answer |
| --- | --- | --- |
| `GET /api/applications` | | as before, and `"documents": [...]` of all applications, by ID |
| `POST /api/application-documents` | `{"application_id", "documents": [{"kind"} or {"name"}, ...], "due_date"}` | 201 and `{"documents": [...]}`, the new ones in the order sent |
| `PUT /api/application-documents/{id}` | `{"kind"} or {"name"}`, with `"status"`, `"due_date"`, `"note"` | the document |
| `DELETE /api/application-documents/{id}` | | `{"deleted": true}` |

- Adding saves all or none. It takes 1 to 20 documents. `due_date` applies to each of them and may be left out, which means null.
- A change replaces the whole document. `status` must be there; `due_date` and `note` may be left out, which means null. The application cannot be changed.
- A `kind` can be once in an application: a second one, also within one request, is a 409. Typed names may repeat. Both `kind` and `name`, or neither, is a 422; null counts as left out.
- At most 30 documents per application; a request that would pass that is a 409 and adds nothing.
- Names, notes and dates have the rules of 0021: name 1 to 200 characters, note up to 1000, dates from 2000 to 2100, control characters and unknown fields refused. All are 422, and no answer or log repeats
  what the student wrote.
- **Package:** adding and changing need `deadline_timeline`, like dates (403). That is Application Prep and Guided Support. Reading and deleting always work.
- Deleting an application deletes its documents.
- Existing databases get the new table at startup and keep everything else.

## Page `/documents`

Open to everyone. From top to bottom: the heading "Documents", the introduction, the checklist, and the section "Document review" of 0021 with its button and notice, unchanged. That section now also says that help
with the CV and the motivation letter comes later. The page takes no file.

- **Signed out:** what the checklist is for and the link "Sign in to start", after which the student comes back here.
- **Signed in:** above the heading, the link "My applications".
- **Package without the feature and nothing saved** (no application and no document): only the heading, what it is for, and one box with a lock, the package and the link to the packages.
  Not the checklist, "no applications yet" or the section on document review.
  While a signed-in student's entries load, or if that failed, that section is not there either, so that it does not appear and go away.
- **Package without the feature, with saved entries:** a text with the lock and a link to the packages. Saved documents are shown with their status as text, without add, edit or status control, and can be deleted.
- **No applications, with the package:** a text that explains the first step, with a link to "My applications".
- **Loading and failure:** as on `/applications`.

**One card per application,** in the order of "My applications". Its heading (level 2) is a button (`aria-expanded`) with the program and university, and "3 of 6 ready" beside it. A document that is ready or sent counts as ready; without documents it says
"No documents yet". One card is open at a time: at first the one whose link was followed on "My applications", otherwise the first. Opening another closes it; the button of the open one closes it too.

The open card has:

- **A folder** (`data-testid="document-folder"`, `aria-hidden`; `data-ready` and `data-total` count documents, `data-filled` the filled sheets): a sheet for each document, at most 6, with the ready ones filled and ticked and the others as empty outlines, and a seal when everything is ready.
  With more than 6 documents the share counts; all sheets are filled only when all documents are ready, and at least one as soon as one is. Sheets move to their place when the card opens or a status changes; everything stands
  still after at most 3 seconds, and with reduced motion it is in place at once. It is a decoration: the text beside it says the same.
- **Beside it:** "3 of 6 ready" and, if there is one, the unfinished document with the first due date, also an overdue one: "Next: CV, In 5 days".
- **The documents,** in the order in which they were added, which a change never alters. Each has its name (heading level 3), "Added by you", its due date in the language's format, what is left (in the words of 0021, only when it is not ready or sent), its note, and:
  - its **status**, a select named "Status: CV". A choice applies at once and shows at once. After several quick choices the last one counts. If saving fails, the earlier status comes back and an alert says so. Each status has its own symbol, not
    only its own colour;
  - "Edit" and "Delete", named "Edit: CV" and "Delete: CV".
- **"Add documents",** or without documents a text that explains the first step and the same button.

**Add documents** opens a form in the card: a check box for each general document that this application does not have yet, none ticked; the text field "Another document"; and "Due date for all of them (optional)". It says that the list is general and
that the university's official website decides. With nothing chosen or typed there is an error at the text field; a wrong or incomplete date has one too.

**Edit** opens a form in the place of the document: name, status, due date and note. A general document has its name filled in; it stays general unless the student changes the name.

Both forms follow 0021: errors next to their field, focus on the first one, nothing typed is lost after a failed request, and a second click sends nothing. While a form is open, the other forms and cards cannot be opened, and its own card cannot be closed. After saving or cancelling, focus goes to the button that opened the form.
Deleting asks first; afterwards focus goes to the page's heading.

- Never: a document that the student did not choose, or a statement that a university requires one.

## Due dates elsewhere

A document with a due date is one more date without a time wherever dates are shown, under the title "Document: CV". It is not saved as a date, so the student enters it once. Ready and sent mean done.

- **`/applications`:** the countdown, the list and the month view include it. The stopwatch's ring starts when the document was added. In the list it has "Open the documents" instead of done, edit and delete.
- **The bell:** it counts and lists documents like dates. Ready, sent, deleted or without a due date, they are not there.
- **No link to Google Calendar:** the names of documents never go into an address. If the list has a document that is to come, the page says so. The general text about Google is there only if there is at least one such link.
- **Applications on `/applications`:** each has "Documents: 3 of 6 ready" or "Documents: none yet", and the link "Open the documents: {program}, {university}" to `/documents`, where its card is open and the page's heading has focus. The address contains no ID; the router state holds only the ID of the application.
- **Deleting an application** says how many dates and documents go with it, and leaves out what there is none of.

## Texts

| English | Romanian |
| --- | --- |
| See what each application needs, what is ready and what is due next. | Vezi de ce ai nevoie pentru fiecare candidatură, ce este gata și ce urmează. |
| Your checklist is saved in your account, and only you can see it. It keeps names and dates, never the documents themselves. | Lista ta se salvează în cont și doar tu o poți vedea. Păstrează nume și date, niciodată documentele. |
| Adding and changing documents is part of the package Prepare to Apply and higher. | Adăugarea și modificarea documentelor fac parte din pachetul Prepare to Apply și din cele superioare. |
| Your checklist starts with an application. Add a program you want to apply to, then come back here for its documents. | Lista ta începe cu o candidatură. Adaugă un program la care vrei să candidezi, apoi revino aici pentru documentele lui. |
| {n} of {total} ready | {n} din {total} gata |
| No documents yet | Niciun document încă |
| Next: {document}, {what is left} | Urmează: {document}, {what is left} |
| Start by choosing the documents you need. You can add your own too. | Începe prin a alege documentele de care ai nevoie. Le poți adăuga și pe ale tale. |
| Add documents | Adaugă documente |
| Choose from the general list | Alege din lista generală |
| This list is general, and we do not know what this university asks for. Its official website decides. | Lista este generală, iar noi nu știm ce cere această universitate. Site-ul ei oficial decide. |
| Diploma, Identity document, Language certificate, CV, Motivation letter, Recommendation letter | Diplomă, Act de identitate, Certificat de limbă, CV, Scrisoare de motivație, Scrisoare de recomandare |
| Another document (optional) | Alt document (opțional) |
| Due date for all of them (optional) | Termen pentru toate (opțional) |
| Choose a document, or type your own. | Alege un document sau scrie unul. |
| Change the document | Modifică documentul |
| Name, Status, Due date (optional), Note (optional) | Nume, Stare, Termen (opțional), Notă (opțional) |
| Enter a name. | Completează numele. |
| To do, In progress, Ready, Sent | De făcut, În lucru, Gata, Trimis |
| Due {date} | Termen: {date} |
| This could not be saved: the document is already in this list, or the list is full. | Nu am putut salva: documentul este deja în această listă sau lista este plină. |
| Help with your CV and your motivation letter will come here in a later version. | Ajutorul pentru CV și scrisoarea de motivație va veni aici într-o versiune viitoare. |
| Document: {name} | Document: {name} |
| Documents: {n} of {total} ready / Documents: none yet | Documente: {n} din {total} gata / Documente: niciunul încă |
| Open the documents | Deschide documentele |
| Documents have no link to Google Calendar, because their names are not sent to Google. | Documentele nu au link către Google Calendar, pentru că numele lor nu sunt trimise la Google. |
| 2 dates and 3 documents are deleted with it. | Odată cu ea se șterg 2 date și 3 documente. |
| 1 document is deleted with it. | Odată cu ea se șterge 1 document. |

"Added by you", "Sign in to start", "See the packages", "Edit", "Delete", "Save", "Cancel", "Saved.", "Deleted.", the question before deleting an entry and the date error are those of 0021.

## Privacy

Names, notes and statuses of documents never appear in URLs, browser storage, router state, logs or analytics. The page keeps them in memory and forgets them at sign-out, also when an answer arrives after it.

## Pop-up windows

The grey description in the shared dialog has a contrast of at least 4.5:1 on its background, in the light and the dark colours.

## Not now

Uploads, official requirements with source and academic year (the fields are there), a due time, documents shared between applications, help with writing, e-mail reminders.
