# 0027: Free and full comparison

Status: accepted. Task SERV-3 of the [plan](../packages/services-plan.md), approved by the owner on 2026-12-25; the owner put it before SERV-2 on 2026-12-25.
Look: the owner's [mockup](https://claude.ai/artifact/QtjcNH5LVTB6wCJPZMUHmm), except that "What matches" and "What does not match" are open (decision 1 of the plan).

**Changed by [0040](0040-two-packages.md):** the comparison is complete for everyone. The locks, the box, the limit of two programs and `access`, `locked` and `fit` are gone. Only the encrypted snapshot of this page is still true.

## Who gets what

"Full" is a signed-in account whose package includes `tradeoff_analysis` (Choose Confidently and higher). Everyone else, signed out included, gets "basic".
No feature code is added. Scores, ranking, order and saved data do not change.

| | Basic | Full |
| --- | --- | --- |
| Index, place, coverage, what matches, what does not, what we don't know, good to know, all facts | Yes | Yes |
| Points and maximum of the part `field` | Yes | Yes |
| Points and maximum of every other part | No | Yes |
| Programs side by side | 2 | 3 |
| PDF and Excel | No | Yes, as today |

This holds on the results pages of both quizzes and on `/compare`, for both quiz versions. Universities side by side stay 3, free.

## The server

- `POST /api/submit/initial`, `POST /api/submit/extended` and `/api/quiz/latest-results` decide by the account's package at that moment.
  `submit/extended` now reads the sign-in. A sign-in that is missing or has ended counts as signed out there: it is never a reason to refuse a finished quiz.
- Version 2's results and the `comparison` of both versions have `"access": "basic" | "full"`. The export's body does not.
- **In a basic answer**, in every program or university of `matches`, `unranked` and `comparison.programs`:
  - each component except `field` has `points` null, `max_points` null and `"locked": true`. Its `id`, `group`, `status` and `note` stay.
    A component that is `unknown` or `not_asked` has `max_points` null, but is not `locked`: missing data is never sold;
  - version 2's entries have `"fit": {"matches": [ids], "mismatches": [ids]}`, by the rule and in the order of 0018 (at least 70% and at most 40% of a part's points, the
    three most important of each). Version 1 has its strong and weak points already.
- A full answer has neither `locked` nor `fit`, and is otherwise as before.
- `PUT /api/quiz/latest-results` also returns `comparison`, as `GET` does. The account always keeps the complete results.
- **The snapshot is encrypted**, for everyone, with an authenticated cipher (`cryptography`, Fernet) and a key derived from the server's secret for this use only.
  It keeps its 24 hours, its size limit and its errors. Nothing in it can be read without the key. Snapshots signed the old way are refused like expired ones; results in accounts are not affected.
- Exports keep their checks and their order.

**What the limit of two programs is:** a rule of the page. Everything a basic answer holds is free for each program, so there is nothing to hide between the second and the third.
The points and the files are what the server protects.

## The pages

- **Results, "All criteria":** the open part has its points; a locked one has a lock and "In Choose Confidently" instead. Below the table is a link to the packages. With full access nothing changes.
- **`/compare`, the parts of the index:** first `field` with its bar, then one grey box with the other parts: name and lock, or "Unknown" where it is unknown. A screen reader hears "Included in Choose Confidently" for a lock.
  If `field` was not asked, only the box.
- **`/compare`, the box "See the full comparison":** once, beside the programs on wide screens and below them on narrow ones. It lists the points of every part, a third program, and PDF and Excel files,
  with a link "See what's included" to the packages page, "Part of the package Choose Confidently", and "Your programs stay selected". Signed out it also has a link to sign in, which comes back here.
  It takes the place of the downloads. No pop-up, no blurred text. It is not there with full access or without results.
- **Slots:** the third is a link to that box, with a lock and "Third program in the full comparison".
- **Adding a third program:** the limit message says "You can compare up to 2 programs.", offers to replace one as today, and says that a third is part of Choose Confidently, with a link to the packages.
  Every text with the number of programs says 2.
- **Three selected, then basic:** the first two show; the third is kept and is back with full access. Removing one of the two moves the third up.
- **When the package changes** in checkout or on the account page, the comparison follows without a new quiz or a reload: unsaved results are saved first, never replaced by older ones.
- **The results of the full quiz in the tab** take the points from the comparison by program. Those of the quick quiz are not kept on the server: a student who gets the package reads
  "Your package includes the points. Take the quiz again to see them." instead of the locks.
- The package lists of 0026: Choose Confidently has "The full comparison: points of every part, 3 programs, PDF and Excel" / "Comparația completă: punctele fiecărei părți, 3 programe, PDF și Excel"
  instead of "PDF and Excel files of your comparison".
- English and Romanian. Nothing says or suggests an admission chance, and the index is explained as today.

## Details settled while building

- Version 1's parts that are `neutral` or `not_scored` are locked too: they are not among the exceptions above, and their notes stay readable.
- A part is locked or "Unknown" for each program on its own. One that is unknown for one program and has points for another is "Unknown" only in the first.
- With only a few known parts, a student can sometimes work out a locked part's points from the index. That is accepted: the index is free.
- Results that a tab kept from before this decision have no `access`, and the server refuses their snapshot. The site drops them; results saved in an account come back from there.
- A student who goes back to the free package keeps the points in quick quiz results that are already open, until a new quiz. They had the package when they got them.
- **For SERV-2:** `app/llm/evidence.py` holds points and maximums. Free explanations must not say a locked part's points.
