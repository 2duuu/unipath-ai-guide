# Roadmap: what comes next, in order

Order set by the owner on 2026-12-25. Every session reads this before it proposes or starts new work.
Only the owner changes the order. A step starts when the owner asks for it.

The status below is from 2026-12-25. Check the open pull requests and `main` for what is true now.

## Build the features

| # | Step | Status and notes |
| --- | --- | --- |
| 1 | Locked pages for free accounts, then the free and full comparison (SERV-3) | In progress. [Services plan](packages/services-plan.md) |
| 2 | Honest contact form: it must not say "sent" when nothing is sent | Small, its own task. "Book a session" is step 7 |
| 3 | Free explanations of the results (SERV-2) | [Services plan](packages/services-plan.md) |
| 4 | "CV and letter training" (APPLY-4): one service where the student picks the CV, the motivation letter or the recommendation letter | The owner has the prompt. The name replaces "CV and letters". [Design](applications/applications-design.md) |
| 5 | More synthetic data in the catalog, for testing | See "Synthetic data" below |
| 6 | Cost calculator (COST-1), with the student's own amounts | [Design](applications/cost-calculator-design.md) |
| 7 | "Book a session": the booking system | Moved here by the owner, after the other features. Today the page says "Appointment confirmed!" but saves and sends nothing; this step ends that (part of SERV-4). Real sessions also need people, see "Later" |
| 8 | AI feedback on letters (APPLY-5), then the own-words check (APPLY-6) | [Design](applications/applications-design.md) |
| 9 | PDF report of the quiz results | The other part of SERV-4: until it exists, it says "coming soon" |
| 10 | AI chat | Probably before launch; the owner has not decided yet |

## Right before launch

| # | Step | Notes |
| --- | --- | --- |
| 11 | Real university data, after everything above is built: programs, costs, deadlines and required documents, with their sources | Search each university site once and collect [its costs](applications/cost-data-and-estimates.md) too. It replaces all synthetic data |
| 12 | Launch preparation: hosting and the hosted database, password reset by e-mail, privacy policy and terms, payments | No money is spent before launch without the owner's word |

## Later, without a date

- Storing students' documents, with an AI check
- Counselling sessions, once it is known who does them
- E-mail reminders

## Synthetic data

- It is for testing only: enough invented programs, costs, deadlines and requirements to try every feature, including missing values.
- It is marked as invented wherever it is shown, and never carries a source, a date of retrieval or the label "Official".
- It can be removed completely in one step, and none of it is left at launch.
- Earlier decision (2026-12-24, [0017](decisions/0017-quiz-v2-questions-and-scoring.md)): invented program data stays out of the catalog, is off by default and is
  marked in the results. The contract of step 5 says how the new data fits with that.
