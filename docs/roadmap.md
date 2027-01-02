# Roadmap: what comes next, in order

Order set by the owner on 2026-12-25. Every session reads this before it proposes or starts new work.
Only the owner changes the order. A step starts when the owner asks for it.

The status below is from 2026-12-25. Check the open pull requests and `main` for what is true now.

## Working order from January 2027

The owner decided on 2026-12-31 to open a small free version first, and to keep 23 June 2027 (the Bac results) for the big launch.
The goal for now is to become known. Making money comes when the final product is done.
The step numbers below stay the same, because other documents use them. This order wins over the order of the tables.

| When | What |
| --- | --- |
| Until the first version, about mid-February (an estimate) | The list "The first version" below |
| After the first version | The results page for parents (see below), reminders by e-mail (step 7), more countries and Romania (step 11), "Book a session" (step 6), the PDF report (step 9), the AI chat (step 10) |
| Before 23 June | Admin and packages (step 12), the rest of launch preparation (step 13). Dates and costs collected early are checked again |

Not placed yet: the rest of step 4 and step 8. The owner also talks to 15 students or parents who applied abroad.

### The first version

Free, for students who want to study in English in the Netherlands or Germany. It needs:

1. The cost calculator (step 5). Done on 2026-12-31, and free for 3 universities since 2027-01-02 ([0040](decisions/0040-two-packages.md)).
2. Real programs in place of the invented ones (part of step 11). Built on 2026-12-31: 92 English bachelor's programs in the Netherlands and Germany, with a source for every fact and gaps shown as unknown; the Romanian universities are hidden until their data is real. Since 2027-01-02 they also have what the recommendations need, such as the theory and practice balance, teaching, housing and courses ([0042](decisions/0042-recommendation-data-of-real-programs.md)). Still to do: the owner reviews our labels and readings, and every deadline and tuition amount is compared with its page again before the opening. [0037](decisions/0037-real-programs-in-the-catalog.md).
3. Hosting and a hosted database (part of step 13). Free plans first; no money is spent without the owner's word. Chosen on 2027-01-01: Cloudflare, Render and Neon. The code is ready ([0038](decisions/0038-hosting-on-free-plans.md)); still to do: the steps in [hosting.md](hosting.md), then a check of the whole journey online.
4. Password reset, a privacy policy and terms (part of step 13). Someone with legal knowledge checks the texts, because some students are under 18.
5. Pages that tell the truth: what does not work yet is hidden or says "coming soon". The new look of the public pages was built on 2027-01-01 and keeps some old texts, listed in [0039](decisions/0039-new-look.md).

Not in it: payments, the admin panel, e-mail reminders, the PDF report, the AI chat and Romania. The AI that works with students' own texts stays off.

### The data to collect

Decided by the owner on 2026-12-31:

- For 23 June: all programs in Romania and 5 universities in each of 5 countries, starting with the Netherlands and Germany. After that, country by country, up to the top 5 to 15 universities of each European country.
- Outside Romania, universities are chosen in the order of the QS ranking, and only programs taught in English. In Germany, universities of applied sciences are added too, because the QS list gives few such programs. The ranking itself is not shown on the website without permission from QS.
- Romania waits for the data that the owner of studiu.ai offered. It is used only after a written permission that also covers paid services.

## Build the features

| # | Step | Status and notes |
| --- | --- | --- |
| 1 | Locked pages for free accounts, then the free and full comparison (SERV-3) | Done. [Services plan](packages/services-plan.md). Since 2027-01-02 there are two packages, and the comparison is free for 2 programs at a time, 5 times ([0040](decisions/0040-two-packages.md)) |
| 2 | Free explanations of the results (SERV-2) | Done. [0028](decisions/0028-free-explanations.md) |
| 3 | "CV and letter training" (APPLY-4): one service where the student picks the CV, the motivation letter or the recommendation letter | Done, in three parts: the page and the CV ([0028](decisions/0028-cv-and-letter-training.md), [0029](decisions/0029-cv-for-high-school-students.md), [0030](decisions/0030-phrasing-help-in-the-cv.md)), the motivation letter ([0033](decisions/0033-motivation-letter.md)) and the recommendation letter ([0034](decisions/0034-recommendation-letter.md)). The name replaces "CV and letters". [Design](applications/applications-design.md) |
| 4 | More synthetic data in the catalog, for testing | Started: the invented costs of 10 "Test Universities" ([0036](decisions/0036-cost-calculator.md)). The rest is not started. See "Synthetic data" below |
| 5 | Cost calculator (COST-1), with the student's own amounts | Built: own costs, the trip to the university, other costs by country, automatic exchange rates, the cost for a month, a semester, a year or the whole degree, a scholarship, the split with a chart, PDF and Excel, and limits by package. [0036](decisions/0036-cost-calculator.md). Free for 3 universities since 2027-01-02 ([0040](decisions/0040-two-packages.md)); paying for one single calculation comes with the payments. COST-2 and COST-3 of the [design](applications/cost-calculator-design.md) come later |
| 6 | "Book a session" and the contact form: a booking system and messages that really arrive | Moved here by the owner, after the other features. Today the page says "Appointment confirmed!" and "sent" but saves and sends nothing; this step ends both (part of SERV-4). Real sessions also need people, see "Later" |
| 7 | Reminder system: notifications that reach students when the site is closed | The bell, the countdown and the Google Calendar link exist ([0022](decisions/0022-reminders-and-google-calendar.md)). By e-mail or as phone notifications, and a number on the profile that disappears once seen; see "Reminder system" below. It can share its sending with step 6 and the password reset. Built and tested without real e-mails, switched on at launch |
| 8 | AI feedback on letters (APPLY-5; done so far: rephrasing in the CV, [0031](decisions/0031-rephrasing-with-ai-in-the-cv.md), an interview in the CV, [0032](decisions/0032-interview-for-a-cv-entry.md), one in the motivation letter, [0033](decisions/0033-motivation-letter.md), the whole letter from its answers, [0041](decisions/0041-the-whole-letter-from-the-answers.md), and the switch between AI services, [0035](decisions/0035-switching-between-ai-services.md)), then the own-words check (APPLY-6) | [Design](applications/applications-design.md) |
| 9 | PDF report of the quiz results | The other part of SERV-4: until it exists, it says "coming soon" |
| 10 | AI chat | Probably before launch; the owner has not decided yet |

## Right before launch

| # | Step | Notes |
| --- | --- | --- |
| 11 | Real university data, started on 2026-12-31 (see the working order above): programs, costs, deadlines and required documents, with their sources | Search each university site once and collect [its costs](applications/cost-data-and-estimates.md) too. It replaces all synthetic data. Also open the sources of the country costs in the cost calculator and check their amounts, which were confirmed only through search results ([0036](decisions/0036-cost-calculator.md)) |
| 12 | Admin panel, part 1: admin and packages | Added by the owner on 2026-12-30. Needed once packages can no longer be claimed for free. See "Admin panel and consultants" below |
| 13 | Launch preparation, partly needed for the first version: hosting and the hosted database, password reset by e-mail, privacy policy and terms, payments. With the payments come the new prices of the two packages and of one single cost calculation (the owner's first idea: about 5 euros) | No money is spent before launch without the owner's word |

## Later, without a date

- Storing students' documents, with an AI check
- Admin panel, parts 2 and 3: consultants with their students, then meetings. When the owner is close to hiring the first consultant; see "Admin panel and consultants" below
- Counselling sessions: consultants employed by the owner will do them. "Apply with Support" stays "coming soon" until then

## Admin panel and consultants

The owner's plan of 2026-12-30. Its main purpose: later, employees who are human consultants help students with their applications.
Nothing is built until the owner asks. Each part starts with its own contract in `docs/decisions/`.

| Part | What it does | When |
| --- | --- | --- |
| 1. Admin and packages | The admin finds users, gives or removes packages without payment, and sees a log of who changed what | Step 12, just before launch |
| 2. Consultants and their students | The admin adds or removes consultants and chooses their students. Consultants work on their students' applications, deadlines and documents | Close to hiring the first consultant |
| 3. Meetings | A consultant saves a meeting and keeps notes after it. The student sees the next meeting | After part 2 |

Decided by the owner on 2026-12-30:

- There are two roles. The admin is the owner. A consultant sees only their own students.
- The owner chooses the consultant for each student.
- Consultants change deadlines and documents directly. The student gets a notification on the site that says what changed.
- Consultants can read their students' CVs and letters without a separate permission. Students give their consent in a form when they get a package.
- Students who get a package for free from the admin see the same form the first time they open it.
- A meeting is a date, a time and a video call link. There is no booking calendar at first.

For later, after the three parts: custom notifications from consultants to students, and group meetings with several students.

To settle in the contracts: the text of the consent form, and how meetings fit with "Book a session" (step 6).

## Reminder system

The owner's idea of 2026-12-25:

- Reminders also reach the student by e-mail or as phone notifications.
- Opening the profile panel in the navbar shows the reminders, and the number on the profile disappears.
- The student can set a reminder again. The number then comes back, and disappears only when they open the panel again.

This changes the number of [0022](decisions/0022-reminders-and-google-calendar.md) and [0025](decisions/0025-navbar-order-and-profile-panel.md), so the step starts with a new contract.

Decided by the owner on 2026-12-25:

- Seen is not done: the date stays in the panel and in My applications until the student marks it as done.
- Seen is saved in the account, so the number disappears on the phone and on the computer.
- "Remind me again" offers a few simple choices: tomorrow, 3 days before and 1 day before.
- The number also comes back by itself once, on the last day, even if no reminder was set, so that nobody misses the date.
- E-mail comes first, phone notifications second. On an iPhone, a website can notify only after the student adds it to the home screen.
- E-mails and phone notifications are off until the student turns them on, and show no notes.

## Results page for parents

The owner's wish of 2027-01-02, to build soon after the first version opens. It has no step number yet.

- The student sends a link. The parent sees the ranked programs with the reasons, tuition, yearly living costs and sources, without an account.
- Nothing is shared until the student chooses to.
- The contract decides what the page shows, how long the link works and how the student stops it.

## Synthetic data

- It is for testing only: enough invented programs, costs, deadlines and requirements to try every feature, including missing values.
- It is marked as invented wherever it is shown, and never carries a source, a date of retrieval or the label "Official".
- It can be removed completely in one step, and none of it is left at launch.
- Earlier decision (2026-12-24, [0017](decisions/0017-quiz-v2-questions-and-scoring.md)): invented program data stays out of the catalog, is off by default and is
  marked in the results. The contract of the step "More synthetic data" says how the new data fits with that.
