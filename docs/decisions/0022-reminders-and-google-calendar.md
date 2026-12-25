# 0022: Reminders on the site and Google Calendar

Status: accepted. Step APPLY-2 of the [design](../applications/applications-design.md). It builds on [0021](0021-applications-and-deadlines.md),
whose rules on accounts, packages, privacy, errors and time stay as they are,
except for the link to Google below. The owner decided on 2026-12-25 to have that link instead of a calendar file to download.

## How early

The student chooses 7, 3 or 1 days before a date; 7 until they choose. It is kept in the account, so that it is the same on every device and
can serve e-mails later.

- `GET /api/applications` also returns `"reminder_days"`: 7, 3 or 1.
- `PUT /api/application-settings` with `{"reminder_days": 7}` answers with the same object. Only the numbers 7, 3 and 1 (strict integers), and no
  unknown fields: otherwise 422. It needs the feature `deadline_timeline` (403 as in 0021), a signed-in account (401) and sends `no-store`.
- Existing databases get what they need at startup and keep everything else.

## The bell

Since [0025](0025-navbar-order-and-profile-panel.md) the bell is part of the profile button: its place, name and panel's last link are described there.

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
  - the sentence "You see reminders only here on the site. For reminders on your phone, add your dates to Google Calendar on the page My applications."
- At sign-out the bell, the panel and what they showed are gone.

## Add to Google Calendar

On `/applications`, with and without the package, the countdown and every date in the list that is neither done nor over have the link "Add to Google Calendar". Its
accessible name also has the title: "Add to Google Calendar: Exam". It opens a new tab (`target="_blank"`, `rel="noopener noreferrer"`), where Google shows the event
already filled in and the student saves it. The site gets no access to the student's Google account and needs no key.

- The address is `https://calendar.google.com/calendar/render` with these encoded parameters and no others:
  - `action=TEMPLATE`;
  - `text`: the title;
  - `dates`: without a time, the day and the next one, `20270120/20270121`, because the end is not included; with a time, its moment in UTC twice, `20270120T073000Z/20270120T073000Z`,
    because no duration is invented. If the browser does not know the time zone, it is the day as for a date without a time;
  - `details`: the program and university (or "Personal"), in the page's language. If the browser does not know the time zone, the time and the zone as entered,
    such as "09:30 (Synthetic/Nowhere)", are a second line.
- **Privacy:** this is the only place where something that a student wrote is in an address. It goes to Google only when the student follows the link, never before: the site does not
  load, prefetch or log it. The note is not part of it, because it can be private. The page says what is sent before the student follows a link.
- Once above the dates, if there is at least one such link: "Add to Google Calendar opens Google with the title, the date and the program filled in; your note is not sent. You save it there, and Google
  reminds you as set in your calendar. Later changes here do not reach Google."

## Texts

| English | Romanian |
| --- | --- |
| Reminders | Mementouri |
| Reminders: 1 date / 3 dates / none | Mementouri: 1 dată / 3 date / niciunul |
| Nothing needs your attention in the next {n} days. (for 1: in the next day) | Nimic nu necesită atenția ta în următoarele {n} zile. (for 1: în următoarea zi) |
| Remind me | Amintește-mi |
| 7 days before, 3 days before, 1 day before | Cu 7 zile înainte, Cu 3 zile înainte, Cu 1 zi înainte |
| You see reminders only here on the site. For reminders on your phone, add your dates to Google Calendar on the page My applications. | Vezi mementourile doar aici, pe site. Pentru mementouri pe telefon, adaugă datele în Google Calendar din pagina Candidaturile mele. |
| Add to Google Calendar | Adaugă în Google Calendar |
| Add to Google Calendar opens Google with the title, the date and the program filled in; your note is not sent. You save it there, and Google reminds you as set in your calendar. Later changes here do not reach Google. | „Adaugă în Google Calendar” deschide Google cu titlul, data și programul deja completate; nota ta nu este trimisă. Salvezi acolo, iar Google îți amintește conform setărilor calendarului tău. Modificările ulterioare de aici nu ajung la Google. |

## Not now

A connection to the student's Google account that adds and updates all dates by itself (it needs a Google project and Google's review of the site), a calendar file for Apple and
Outlook, e-mail, push notifications, a calendar address to subscribe to (it would put a secret link to the student's dates into other services), and hiding single reminders.
