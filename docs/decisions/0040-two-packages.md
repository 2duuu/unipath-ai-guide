# 0040: Two packages, and a free comparison and calculator

Status: accepted. Decided by the owner on 2027-01-02. It changes the packages of [0026](0026-one-list-of-services.md), ends the locks of
[0027](0027-free-and-full-comparison.md) and [0028](0028-free-explanations.md), and replaces the limits by package of [0036](0036-cost-calculator.md). Where they differ, this page wins.

Decided by the owner:

- There are two packages instead of three: one for applying, and one for counselling, which includes applying and is supervised by people.
- Everything of the old package "Choose Confidently" is free, and the package is gone.
- Free students compare 2 programs at a time, and 5 times in total. For that they need a free account. The same 2 programs again do not count again. Both packages have no limit.
- The cost calculator is free for at most 3 universities. For more, the student gets the package for applying or, later, pays for one single calculation.

Chosen while building, because the owner left them open. Each is easy to change:

- The names, prices and codes of the two packages stay. Their new prices are not decided.
- A limit is the number of estimates saved at the same time. One estimate is for one university. A deleted estimate makes room again.
- Free students get 3 exports. The limits of the two packages stay as they were.
- The AI chat, which was in the old package, goes to Prepare to Apply. It is still coming soon.
- There are no payments yet, so paying for one single calculation is "Coming soon". No price is shown.

## The packages

| | Free | Prepare to Apply (`application_prep`) | Apply with Support (`guided_support`) |
| --- | --- | --- | --- |
| Quiz, results and explanations | Yes | Yes | Yes |
| Comparison with the points of every part, PDF and Excel: side by side | 2 | 3 | 3 |
| Comparisons of programs in total | 5 | unlimited | unlimited |
| Cost calculator: saved estimates / exports in total | 3 / 3 | 10 / 10 | unlimited |
| AI chat (coming soon) | No | Yes | Yes |
| My applications, Documents, CV and letter training | No | Yes | Yes |
| Counselling (coming soon) | No | No | Yes |

- `services.json`: `cost_calculator` is `free`, `ai_chat` is `application_prep`. The order and everything else stay.
- `PackageTier` has no `decision_clarity` any more, on the server and on the site. `free` gets every feature code that `decision_clarity` had, except `unlimited_ai_chat`, which starts at `application_prep`.
- `costLimits.json` and `COST_LIMITS` have the three tiers above.
- **Accounts that have the old package** count as free everywhere: `GET /api/user/package-info` answers `free` with the features of free. An unknown package counts as free too. Nothing is changed in the database, and nothing is lost:
  the old package had the same 3 estimates and 3 exports. Old invoices keep their name. Claiming `decision_clarity` is a 400, as for any unknown package.
- The AI explanations keep the monthly limit of free students, 10,000 tokens. `LLM_MONTHLY_TOKENS_DECISION_CLARITY` is gone.

## The comparison

- Everyone, signed out included, gets the points and maximum of every part, in the results of both quizzes, `/compare` and the explanations of version 1. The answers have no `access`, `locked` or `fit` any more.
- **Side by side:** 2 programs or 2 universities for free students and signed-out visitors, 3 with either package. `COMPARISON_LIMITS` on the server and
  `frontend/src/lib/comparisonLimits.json` hold the same numbers, `{"free": {"at_once": 2, "in_total": 5}, "application_prep": {"at_once": 3, "in_total": null}, "guided_support": {"at_once": 3, "in_total": null}}` (null: unlimited), and the texts take them from there.
  - The site asks `GET /api/user/package-info` after a sign-in and when the package changes (`packageUpdated`). Until the answer, and without one, the limit is 2.
  - Every number in the texts follows the limit: "Compare programs (1 of 2)", "You can compare up to 2 programs.", "1 of 2 programs selected".
  - With a limit of 2, the comparison page still shows a third place, on both tabs. It cannot be filled: it is a link to the packages.
    "3 at a time with Prepare to Apply" / "3 deodată, cu Prepare to Apply". The message about the limit gets the same link below its text. With a package, neither is there.
  - A third choice from before the package ended, or from before a sign-out is known, is not shown, and comes back when the limit is 3 again. Removing one of the two shows it in the free place.
  - On the card of a third choice that is not shown, the button says "Add to comparison". Choosing it again works as for any other program.
  - A PDF of a free student holds at most 2 programs. With 2 ticked, the other boxes are disabled, and below them stands "The PDF is free for 2 programs." /
    "PDF-ul este gratuit pentru 2 programe." with the link of the third place. The server answers 403 to more (after 401 and 422, before 400 and 404; `no-store`; detail "Your package does not include this many programs").
    With a package the PDF holds as many as before. Excel, which holds the whole list, does not change.
- The files need a signed-in account (401 otherwise), not a package. A signed-out student sees the downloads, and after a click the link to sign in, which comes back to the comparison.
- There is no lock, no box "See the full comparison" and, apart from the third place and the message about the limit, no link to the packages on these pages.
- A comparison that a tab kept from before, with `access` "basic", is dropped: it has no points. Results saved in an account come back from there, complete.

### How many times

Chosen while building: one comparison is one pair of programs, in any order. It counts when the student presses a button, never by itself. Universities are not counted and need no account.

- `student_comparisons` keeps for each account the two program IDs of each counted pair and when it was counted, once per pair. Nothing of the answers or results. Deleting results or taking the quiz again does not give comparisons back.
- `GET /api/comparisons`: `{"limit": 5, "pairs": [[3, 14]]}`, each pair from the lower ID, the newest pair last. `limit` is null with a package. 401 without a sign-in; `no-store`.
- `POST /api/comparisons` with `{"program_ids": [14, 3]}`, exactly 2 different IDs (422 otherwise), counts the pair and gives the same answer as GET. A pair that was counted is always allowed. With a package nothing is counted.
  Without one, and none left: 409 "There are no comparisons left". Two requests at once cannot pass the limit.
- The PDF of 2 programs of a free student counts the pair in the same way, after all other checks (409 if none is left). One program never counts.
- **On `/compare`**, programs tab, without a package:
  - One chosen program is shown as before.
  - Two programs whose pair was not counted are not shown. In their place, signed in:

| | English | Romanian |
| --- | --- | --- |
| Some left | This uses 1 of your 5 free comparisons. Left: 3. | Folosești 1 dintre cele 5 comparații gratuite. Rămase: 3. |
| Button | Compare these 2 programs | Compară aceste 2 programe |
| None left | You have used your 5 free comparisons. You can open them again below. | Ai folosit cele 5 comparații gratuite. Le poți deschide din nou mai jos. |
| None left, and none of them is in these results | You have used your 5 free comparisons. | Ai folosit cele 5 comparații gratuite. |
| Link to the packages then | Unlimited comparisons with Prepare to Apply | Comparații nelimitate cu Prepare to Apply |
| Could not count or load | We could not open this comparison. Please try again. (`alert`, with "Try again") | Nu am putut deschide comparația. Încearcă din nou. |

  - Signed out: "To compare 2 programs, sign in or create a free account. You get 5 free comparisons." / "Ca să compari 2 programe, intră în cont sau creează un cont gratuit. Ai 5 comparații gratuite.", with the link "Sign in" of the downloads, which comes back to this page with the same programs chosen.
  - After the button, "Loading your results…" shows until the answer, then both programs are shown and the focus is on them. An error belongs to its pair: another pair gets its own button, and "Try again" after a failed load only loads.
  - Signed in, with pairs counted: a list "Your comparisons (2 of 5)" / "Comparațiile tale (2 din 5)" with a button for each pair whose programs are both in the results, "{program}, {university} + {program}, {university}". It chooses these two, without counting.
  - Near the PDF, when the ticked pair was not counted: "This PDF uses 1 of your 5 free comparisons. Left: 3." / "Acest PDF folosește 1 dintre cele 5 comparații gratuite. Rămase: 3." With none left, the short text "You have used your 5 free comparisons." with the link is there instead, and the PDF button is disabled. The list follows after the download.
  - When another tab used the last one, the 409 loads the list again, and "None left" is there. While the list cannot be loaded, the PDF button stays enabled: the server decides.
- With a package none of this is there, and a failing `GET /api/comparisons` does not stop the comparison.
- Excel does not count: it is the list of results.

## The calculator

- Every signed-in student has it. `GET /api/costs` has no `can_edit` any more, `test_data` no longer depends on the package, and no request answers 403.
- "Estimate the costs" on a program is there for every signed-in student, without asking for the package first.
- Signed out, the page stays as it is: what it does, and "Sign in to start".
- **With as many estimates as the package has room for**, "New estimate" is gone. In its place, for a free student:

| English | Romanian |
| --- | --- |
| The calculator is free for 3 universities. To add another one, delete an estimate or get the package Prepare to Apply, which has room for 10. | Calculatorul este gratuit pentru 3 universități. Ca să adaugi alta, șterge o estimare sau ia pachetul Prepare to Apply, în care încap 10. |
| Pay for one more estimate: coming soon | Plătește pentru încă o estimare: în curând |

  The first line has the link to the packages, as today. The second is plain text, not a button. The numbers come from `costLimits.json`. With a package, the text of 0036 stays and the second line is not there.

## The pages

- **What a package includes** (packages page, details window, account page, checkout), made from the list as in 0026:
  - Free: Quiz and results; Compare programs; Cost calculator; "Your quiz results explained"; the line with the calculator's limits.
  - Prepare to Apply: "Everything in Free"; AI chat (coming soon); My applications; Documents; CV and letter training; the line with the calculator's limits.
  - Apply with Support: "Everything in Prepare to Apply"; Counselling (coming soon); the line with the calculator's limits.
  - "The full comparison: ..." is not a line of its own any more. Compare programs, under Free, says what it does: "2 programs side by side, up to 5 times, with the points of every part, PDF and Excel" /
    "2 programe alăturate, de cel mult 5 ori, cu punctele fiecărei părți, PDF și Excel". Prepare to Apply has the line "Compare programs: 3 side by side, as often as you like" / "Compară programe: 3 alăturate, de câte ori vrei", before the calculator's. Apply with Support does not repeat it.
- **The packages page** has three cards: Free, Prepare to Apply, Apply with Support. The card of Free shows €0. Signed out, its button is "Start the career quiz" and opens the quiz; signed in, it is the same button as on the other cards: "Current package", or "Downgrade" through checkout.
  This replaces "no card for Free" of 0026. No card is marked "Popular", because nothing shows that one is.
- Short descriptions: Free "Take the quiz, compare programs and count the costs" / "Fă testul, compară programe și calculează costurile"; Apply with Support "Everything for applying, with a person who guides you and checks your work" / "Tot ce ai nevoie pentru candidatură, cu un om care te îndrumă și îți verifică munca". Prepare to Apply keeps its own.
- **The PDF report of the results and "AI compatibility"** do not exist yet. They have no lock and no "Premium" any more: every student reads that they are coming soon, as students with a package did.
- **Menus:** the calculator is open for everyone; the AI chat stays "Coming soon".
- **Checkout:** `decision_clarity` in the address is an unknown package, and leads to the packages page. "See the next package" goes through Free, Prepare to Apply and Apply with Support.
- "Choose Confidently" is not shown anywhere, except as the name on an old invoice.

## Not changed

Scores, ranking, prices of the two packages, claiming for free while testing, applications, documents and training with their locks, the estimates and files of the calculator.
