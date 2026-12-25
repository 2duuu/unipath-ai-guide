# Roadmap: what comes next, in order

Order set by the owner on 2026-12-25. Every session reads this before it proposes or starts new work.
Only the owner changes the order. A step starts when the owner asks for it.

The status below is from 2026-12-25. Check the open pull requests and `main` for what is true now.

## Build the features

| # | Step | Status and notes |
| --- | --- | --- |
| 1 | Locked pages for free accounts, then the free and full comparison (SERV-3) | In progress. [Services plan](packages/services-plan.md) |
| 2 | Honest buttons: "Book a session" and the contact form must not say that something was booked or sent | SERV-4, and its own task for the contact form |
| 3 | Free explanations of the results (SERV-2) | [Services plan](packages/services-plan.md) |
| 4 | "CV and letter training" (APPLY-4): one service where the student picks the CV, the motivation letter or the recommendation letter | The owner has the prompt. The name replaces "CV and letters". [Design](applications/applications-design.md) |
| 5 | More synthetic data in the catalog, for testing | See "Synthetic data" below |
| 6 | Cost calculator (COST-1), with the student's own amounts | [Design](applications/cost-calculator-design.md) |
| 7 | AI feedback on letters (APPLY-5), then the own-words check (APPLY-6) | [Design](applications/applications-design.md) |
| 8 | PDF report of the quiz results | |
| 9 | AI chat | Probably before launch; the owner has not decided yet |

## Right before launch

| # | Step | Notes |
| --- | --- | --- |
| 10 | Real university data, after everything above is built: programs, costs, deadlines and required documents, with their sources | Search each university site once and collect [its costs](applications/cost-data-and-estimates.md) too. It replaces all synthetic data |
| 11 | Launch preparation: hosting and the hosted database, password reset by e-mail, privacy policy and terms, payments | No money is spent before launch without the owner's word |

## Later, without a date

- Storing students' documents, with an AI check
- Counselling, once it is known who does it
- E-mail reminders

## Synthetic data

- It is for testing only: enough invented programs, costs, deadlines and requirements to try every feature, including missing values.
- It is marked as invented wherever it is shown, and never carries a source, a date of retrieval or the label "Official".
- It can be removed completely in one step, and none of it is left at launch.
- Earlier decision (2026-12-24, [0017](decisions/0017-quiz-v2-questions-and-scoring.md)): invented program data stays out of the catalog, is off by default and is
  marked in the results. The contract of step 5 says how the new data fits with that.
