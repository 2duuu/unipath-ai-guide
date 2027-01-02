# 0026: One list of services

Status: accepted. Task SERV-1 of the [plan](../packages/services-plan.md), approved by the owner on 2026-12-25.
**Changed by [0028](0028-cv-and-letter-training.md):** `cv_letters` is called "CV and letter training" / "Antrenament pentru CV și scrisori", and is `available` at `/cv-and-letter-training`.
**Changed by [0040](0040-two-packages.md):** Choose Confidently is gone and its services are free, the packages page has a card for Free, and the AI chat is in Prepare to Apply.
It replaces the "Package menu" section of `docs/contracts.md`, and in [0025](0025-navbar-order-and-profile-panel.md) only the entries
"Compare programs" and "Documents" of the mobile menu.

## The list

`frontend/src/lib/services.json` is the only list, in this order. A test in the backend checks it against the server's access rules.

| `id` | `package` | `status` | Page |
| --- | --- | --- | --- |
| `quiz` | `free` | `available` | `/quiz` |
| `compare` | `free` | `available` | `/compare` |
| `cost_calculator` | `decision_clarity` | `available` since [0036](0036-cost-calculator.md) | `/cost-calculator` |
| `ai_chat` | `decision_clarity` | `coming_soon` | none |
| `applications` | `application_prep` | `available` | `/applications` |
| `documents` | `application_prep` | `available` | `/documents` |
| `cv_letters` | `application_prep` | `available` | `/cv-and-letter-training` |
| `counselling` | `guided_support` | `coming_soon` | none |

A record is `{"id", "package", "status", "path"}`; `path` is null while the service is coming soon. A package includes the services of the lower ones.

**What the server allows does not change in this step**: no code of `PackageFeature`, no answer of the API and no lock. `applications` and
`documents` need the same package as `deadline_timeline`. The comparison stays as open as it is until SERV-3.

## Names

| Service | English | Romanian |
| --- | --- | --- |
| `quiz` | Quiz and results | Test și rezultate |
| `compare` | Compare programs | Compară programe |
| `cost_calculator` | Cost calculator | Calculator de costuri |
| `ai_chat` | AI chat | Chat cu AI |
| `applications` | My applications | the title of `/applications` |
| `documents` | Documents | the title of `/documents` |
| `cv_letters` | CV and letter training | Antrenament pentru CV și scrisori |
| `counselling` | Counselling | Consiliere |

"Coming soon" is "În curând". Each package has one name, in both languages: **Choose Confidently**, **Prepare to Apply**, **Apply with Support**.
The free one is "Free" / "Gratuit". "Decision & Clarity", "Application Preparation", "Application Prep", "Guided Application Support", "Guided Support"
and "Academic Orientation" are not shown anywhere on the site. New invoices have the new names; existing ones keep theirs. The tiers' codes stay.

## The menu

The package button and its look stay. Its menu has, in this order: the heading, the 8 services, and the link to the packages page as today.
The separate entries "Compare programs" and "Documents" are gone. Each service is there once, in one of three states:

- **Available** (the student's package is at least the service's): a link to its page.
- **Locked** (available, but in a higher package): a link to its page, with a lock and the package's name. The accessible name is "{service}. Included in {package}" / "{service}. Inclus în {package}".
  The page already explains the service and links to the packages.
- **Coming soon**, whatever the package: the name and "Coming soon". Not a link or a button, and not clickable. A screen reader hears both texts.

All entries fit without scrolling inside the menu when the window is at least 720 px high.

**Mobile menu:** the package link of 0025 stays. Under it come the same 8 services in the same states, instead of "Compare programs" and "Documents". Each link closes the menu.
On a tall phone (412 × 839) all links show without scrolling; what is coming soon after them may need it.
If the package cannot be loaded, both menus treat it as free, as today.

## What a package includes

The packages page, the home page's package cards and their windows, the details window, the account page and checkout show the same content for a package, made from the list:

- **Free:** Quiz and results; Compare programs; "Your quiz results explained" (since [0028](0028-free-explanations.md)).
- **Choose Confidently:** "Everything in Free"; "The full comparison: points of every part, 3 programs, PDF and Excel" (since [0027](0027-free-and-full-comparison.md)); Cost calculator (works since [0036](0036-cost-calculator.md), which also adds a last line with its limits to each paid package); AI chat (coming soon).
- **Prepare to Apply:** "Everything in Choose Confidently"; My applications; Documents; CV and letter training.
- **Apply with Support:** "Everything in Prepare to Apply"; Counselling (coming soon).

| English | Romanian |
| --- | --- |
| Everything in {package} | Tot ce include pachetul {package} |
| Your quiz results explained | Explicații pentru rezultatele testului |
| The full comparison: points of every part, 3 programs, PDF and Excel | Comparația completă: punctele fiecărei părți, 3 programe, PDF și Excel |

- One line after some services says what it does. The words are up to the implementation, in both languages, and they promise only what works:
  My applications: programs, deadlines and reminders. Documents: a checklist for each application. CV and letter training: the CV step by step, and that the letters are coming soon. Counselling: video sessions, a review by a person, and Peer insights.
- What is coming soon has no check mark, and says so in text, not only by colour.
- The note that students write their own application materials stays with Prepare to Apply. The note that UniHub never predicts admission stays with Choose Confidently.
- Nothing else is listed: no requirements check, trade-off analysis, strategy, submission preparation or PDF report of the results.
- In checkout, "New features you will get" and "Features you will lose" are the lines of the packages in between, without the "Everything in" lines.
- Short package descriptions promise nothing that is not on the list.

- The window on the account page that asks before going back to Free lists the same lost lines as checkout.
- The packages page and the home page have no card for Free, as before. The home card of a package has only "View details"; its window has the choice.
- An invoice for Free is named "Free".

**Apply with Support cannot be chosen** while its only service is coming soon: its card and windows show the price and a disabled button "Coming soon", and
checkout for it, also from a typed address, says so and has no way to confirm. A student who already has it keeps it, sees it as their package ("Current package" instead of "Coming soon", also in the windows), and can move down.
The API still accepts it, because packages are free to claim while testing.

## Unchanged

Prices, the order of the header, "Popular", claiming, invoices, notes about the testing period, access rules, saved data and the profile panel.
"Book a session" and the PDF report's button are SERV-4.
