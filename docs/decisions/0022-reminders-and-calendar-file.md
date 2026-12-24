# 0022: Reminders on the site and the calendar file

Status: accepted. Step APPLY-2 of the [design](../applications/applications-design.md). It builds on [0021](0021-applications-and-deadlines.md),
whose rules on accounts, packages, privacy, errors and time stay as they are.

## How early

The student chooses 7, 3 or 1 days before a date; 7 until they choose. It is kept in the account, so that it is the same on every device and
can serve e-mails later.

- `GET /api/applications` also returns `"reminder_days"`: 7, 3 or 1.
- `PUT /api/application-settings` with `{"reminder_days": 7}` answers with the same object. Only the numbers 7, 3 and 1 (strict integers), and no
  unknown fields: otherwise 422. It needs the feature `deadline_timeline` (403 as in 0021), a signed-in account (401) and sends `no-store`.
- Existing databases get what they need at startup and keep everything else.

## The bell

In the header of every page, for signed-in students whose package includes the feature (`can_edit`). It is visible without opening a menu,
on desktop and on phones. While the entries are not loaded, or if loading fails, there is no bell and no message. Once they are loaded, it stays if a later load fails.
  It appears as soon as the student gets such a package, without a reload.

- **A date needs attention** if it is not done and is overdue, or comes within the chosen number of days of the student's calendar ("In 3 days" is within 3).
  Marking it as done or deleting it takes it off.
- The button is named "Reminders: 3 dates" ("Reminders: none" without any) and shows the number, if there is one. It is not announced
  when it changes. It follows changes on the page at once, and time at least every minute.
- After several quick choices of the setting below, the last one counts.
- It opens a panel, by keyboard too; Escape closes it and focus returns to the bell. The panel has:
  - the heading "Reminders";
  - the dates that need attention, first to end first, each with title, program (or "Personal") and what is left, with the words of 0021;
  - without any: "Nothing needs your attention in the next {n} days.";
  - a choice "Remind me" with "7 days before", "3 days before" and "1 day before". It applies at once. If saving fails, the earlier choice
    comes back and an alert says so;
  - a link "My applications" to the page, which closes the panel;
  - the sentence "You see reminders only here on the site. For reminders on your phone, download the calendar file on the page My applications."
- At sign-out the bell, the panel and what they showed are gone.

## The calendar file

On `/applications`, the button "Download calendar file", with and without the package, if there is at least one date that is neither done nor over. Below it: "The file
does not follow later changes: download it again after you change something. Some calendars use their own reminder settings."

- It is made in the browser. Nothing is sent. Its name is `unihub-dates.ics`, without anything the student wrote.
- iCalendar (RFC 5545): `VERSION:2.0`, a `PRODID`, lines ending in CRLF, folded at 75 bytes without splitting a character, and text escaped (`\\`, `\;`, `\,`, `\n`).
- One event per date that is neither done nor over:
  - `UID` `application-date-{id}@unihub`, always the same for a date, so that a calendar can replace the event; `DTSTAMP` in UTC;
  - without a time, or if the browser does not know its time zone: `DTSTART;VALUE=DATE`; with a time: `DTSTART` in UTC. No invented duration;
  - `SUMMARY`: the title; `DESCRIPTION`: the program and university (or "Personal"), the note, and "Added by you", each on its own line, in the page's language.
    If the browser does not know the time zone, the time and the zone as the student entered them, such as "09:30 (Synthetic/Nowhere)", are a line before the note;
  - `TRANSP:TRANSPARENT`, because a deadline does not make anyone busy;
  - a `VALARM` with `ACTION:DISPLAY` and a `DESCRIPTION` for each of 7, 3 and 1 days that is not more than the student's choice. With a time, `TRIGGER:-P3D`; without one, at 9:00
    of that day, `TRIGGER:-PT63H` for 3 days. An alarm whose moment has passed at the download is left out, because some calendars would show it at once.

## Texts

| English | Romanian |
| --- | --- |
| Reminders | Mementouri |
| Reminders: 1 date / 3 dates / none | Mementouri: 1 dată / 3 date / niciunul |
| Nothing needs your attention in the next {n} days. (for 1: in the next day) | Nimic nu necesită atenția ta în următoarele {n} zile. (for 1: în următoarea zi) |
| Remind me | Amintește-mi |
| 7 days before, 3 days before, 1 day before | Cu 7 zile înainte, Cu 3 zile înainte, Cu 1 zi înainte |
| You see reminders only here on the site. For reminders on your phone, download the calendar file on the page My applications. | Vezi mementourile doar aici, pe site. Pentru mementouri pe telefon, descarcă fișierul de calendar din pagina Candidaturile mele. |
| Download calendar file | Descarcă fișierul de calendar |
| The file does not follow later changes: download it again after you change something. Some calendars use their own reminder settings. | Fișierul nu preia modificările ulterioare: descarcă-l din nou după ce schimbi ceva. Unele calendare folosesc propriile setări de mementouri. |

## Not now

E-mail, push notifications, a calendar address to subscribe to (it would put a secret link to the student's dates into other services), and hiding single reminders.
