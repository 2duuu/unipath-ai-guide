# Services and packages: plan

Status: **approved by the owner on 2026-12-25**, with the recommended answer to all three decisions. Nothing here is built yet.
The navbar (PR 48) is merged. SERV-1 has its contract: [0026](../decisions/0026-one-list-of-services.md).

**Changed on 2027-01-02 by [0040](../decisions/0040-two-packages.md):** there are two packages, Prepare to Apply and Apply with Support. Everything that this plan puts in package 1 is free, except the AI chat, which is in Prepare to Apply.
Where this page speaks of package 1, or of the free and the paid comparison, it is history.

## Why

The package menu lists 20 benefits. Some are the same thing twice, some are parts of another one, and many do not exist.
The menu, the packages page, the home page, the package details and checkout each have their own list, and the lists differ.

After this plan there are 8 services. Each has one name, one page and one package, and every place on the site shows the same list.

## The services

| Service | Page | From package | Today |
| --- | --- | --- | --- |
| Quiz and results | `/quiz` | Free | Works; the PDF report is not built |
| Compare programs | `/compare` | Free | Works, complete for everyone |
| Cost calculator | `/cost-calculator` | Free for 3 universities; more with a package | Works with the student's own amounts ([0036](../decisions/0036-cost-calculator.md)) |
| AI chat | new | Prepare to Apply | Not built |
| My applications | `/applications` | Prepare to Apply | Works |
| Documents | `/documents` | Prepare to Apply | Checklist works; no review by a person |
| CV and letter training | `/cv-and-letter-training` | Prepare to Apply | The CV ([0028](../decisions/0028-cv-and-letter-training.md)), the motivation letter ([0033](../decisions/0033-motivation-letter.md)) and the recommendation letter ([0034](../decisions/0034-recommendation-letter.md)) work |
| Counselling | new | Apply with Support | Not built; needs people |

Counselling includes the video sessions, a person's review of the CV, letter and document list, and Peer insights.

Each package includes everything in the lower ones.

### Where the 20 old benefits go

| Old benefit | Becomes |
| --- | --- |
| Basic quiz, university recommendations, ranked recommendations, PDF summary | Quiz and results |
| AI comparisons, trade-off analysis, requirements check, comparison export | Compare programs |
| AI guidance chat | AI chat |
| Deadline timeline, deadline tracking, application strategy | My applications |
| Document checks, submission preparation | Documents |
| Motivation letter training, CV training, AI feedback | CV and letter training |
| Video counselling, human guidance, peer insights | Counselling |

"Requirements check" and "application strategy" are not advertised until they exist. The first needs verified university data.

## The menu

Each service is there once, in the order of the table, in one of three states:

- **Available:** opens its page.
- **Locked:** a lock and the name of the package that includes it. It opens the page, which says what the service does and how to get it.
- **Coming soon:** plain text, not a link. The page is made when the service works.

The separate "Compare programs" and "Documents" entries at the top of the menu go away. "See all packages" stays at the end.

## Free and paid comparison

Look: the owner's [mockup](https://claude.ai/artifact/QtjcNH5LVTB6wCJPZMUHmm).

| | Free | Package 1 and higher |
| --- | --- | --- |
| Programs side by side | 2 | 3 |
| Index and place in the results | Yes | Yes |
| All 14 program facts | Yes | Yes |
| Everything we don't know | Yes | Yes |
| Points of each score part | One part as an example | All |
| What matches and what does not | Yes | Yes |
| PDF and Excel | No | Yes |

- One box, "See the full comparison", says what the package adds. There are no pop-ups and no blurred text.
- Missing data and warnings are never locked.
- The Universities tab stays free.
- A signed-out student sees the same as a free student.
- Saved results stay complete on the server. A student who gets the package sees the full comparison without taking the quiz again.
- A free student who had three programs selected sees the first two. The third is kept.

### The lock must be real

Hiding things on the page is not enough. Today a student's browser receives everything:

1. The quiz answer and the saved results contain the points of every part.
2. The signed copy of the results, which the downloads use, can be read by anyone who has it.

For free and signed-out students the server leaves the locked values out of the first, and encrypts the second.

## Decisions

The owner chose the recommended answer to each.

**1. What do the free results show?** The free results page already lists, for every program, what matches, what does not, and the points
of every part. If the comparison locks these and the results do not, students simply look at the results.

- **Recommended:** what matches and what does not is free in both places, because it is the explanation, and explanations are free.
  The points of each part are paid in both places. The mockup changes: its two locked lines under "How it fits you" open.
- Alternative: lock both in both places. The free results then explain very little.
- Alternative: leave the results as they are. The comparison then sells only the third program and the files.

**2. One name for each package.** Each has two names today, for example "Choose Confidently" and "Decision & Clarity".
Recommended: "Choose Confidently", "Prepare to Apply" and "Apply with Support" everywhere.

**3. When to charge for package 1.** Its new services, are the cost calculator, which works ([0036](../decisions/0036-cost-calculator.md)), and the AI chat, which does not exist yet.
Packages stay free to claim, as now.

## Steps

Each step is usable alone and test-first: `qa` writes the failing tests, then the code, then `qa` checks it. Each starts with a contract in `docs/decisions/`.

| Step | Result | Needs |
| --- | --- | --- |
| SERV-1 | One list of services, checked against the server's access rules and used by the menu, the packages page, the home page, the package details and checkout. One name per package. Package 3 and unbuilt services say "coming soon" | PR 48 |
| SERV-2 | Explanations are free. The written-by-AI version keeps its monthly limit for each package, with a limit for free students | SERV-1 |
| SERV-3 | Free and full comparison, and the same rule on the results page, with the server lock | SERV-1 |
| SERV-4 | Honest buttons: "Book a session" and the PDF report say "coming soon" | SERV-1 |
| Later | Cost calculator (done, [0036](../decisions/0036-cost-calculator.md)), CV and letter training (APPLY-4 to 6), PDF report, AI chat, counselling | Their own designs |

SERV-4 matters even while testing: "Book a session" on the Contact page says "Appointment confirmed!", but nothing is sent or saved.
The contact message form on the same page also says "sent" without sending. It is not a package service, so it needs its own task.

## Done when

- The same services, names and states appear everywhere, in English and Romanian, on desktop and phone.
- No service is offered as available unless it works.
- For each package, the server's answers contain only what that package includes. Tests read the answers themselves, not only the page.
- Moving up a package opens the comparison without a new quiz. Moving down keeps the student's data.
- Scores and ranking do not change.
- Nothing says or suggests an admission chance.

## Not part of this plan

Payments, prices and real university data. Consultants employed by the owner will do the counselling; see the [roadmap](../roadmap.md).
