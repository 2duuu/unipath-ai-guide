# 0039: The new look of the public pages

Status: accepted. The owner approved the preview on 2027-01-01 ("now i am satisfied with the new landing page") and then asked to build it into the site.
The preview is the design to follow: https://claude.ai/artifact/EBnxeLSQY4PrjKMLNcVpNV (only the owner can open it).

## Problem

The homepage was less calm to scroll than similar sites. Its two pictures were 3.5 MB together, its animations ignored the setting
for less movement, "Book now" and "Contact us" did nothing, and it showed invented student reviews.

## Decision

Only the look changes. The pages, their addresses, their texts and what they do stay, except for what is listed here.
The logo is not redrawn, here or in the exports.

### Header and footer

- The order, the names and the widths of [0025](0025-navbar-order-and-profile-panel.md) stay. New: the link to the open page is marked
  (`aria-current="page"`, and a pale blue background), in the wide header and in the mobile menu, and "Start quiz" is yellow.
- The footer stays as it is.

### Homepage, from top to bottom

1. Title with the old texts, the label "AI-powered guidance" (a link to part 3), the quiz button with its old behaviour (start, or restart after
   a started quiz), "See an example result" (a link to part 5), three numbers, and the robot with a few floating things.
2. "What do we do for you?": eight services, without links. The AI chat and 1:1 counselling say "Coming soon", and a service says so
   exactly when `services.json` does.
3. "Our AI gets to know you better than you think", with the old texts and a link to `/how-it-works`. In the picture only the robot's eyes move.
4. The path: five steps, with a student who walks as far as the page is scrolled.
5. "See what a result looks like": three questions, each with one choice (field, country, budget for a year), and a result that follows them.
   It plays once by itself, and stops for good as soon as the visitor chooses something.
6. "Parents can check every number".
7. A last invitation to the quiz.
8. "Book a free session". "Book now" opens `/contact#session`, "Contact us" opens `/contact`.

Packages are no longer on the homepage, only in the menu. The two notes of their window there ("UniHub never predicts admission chances." and
"All application materials are written by the student.") move to the details window on the packages page. The invented student reviews are gone; real ones can come later.

### "How does our AI work?"

The old title, subtitle and five steps, and a picture of a sphere of points and lines that shows the step that is on.

- The steps are numbered "Step 1" and "Pasul 1", as in the preview, instead of "Step 01".
- The steps play by themselves, 6 seconds each, again and again, while the picture is on the screen.
- The icon of each step is a button, named by the step's title. It turns blue under the mouse. The title and the text are not clickable (the owner, 2027-01-01, 22:34). Pressing it shows that step, and playing goes on from there. The step that is on has `aria-current="step"`.
- The picture is hidden from screen readers, because the steps say the same.
- Last: "Ready to try it?" and a link to the quiz.

### Universities, Packages and Contact

New colours, cards and spacing. Nothing else changes: search, filters, comparison, details, "Track deadline", claiming a package, and the forms work as before.
`/contact#session` goes to the form for a session, below the header.

### Movement

With the setting "reduce motion", nothing moves: the robot and the floating things stand still, the path is complete, the example shows its
last state, and "How does our AI work?" stays on the last step until a button is pressed.
What is off the screen does not move. Without `IntersectionObserver` or a canvas, every text is still there. What has appeared stays visible after a change of language.

### Invented numbers

The example and the bill for parents use "Example University" and invented amounts, and say so in words: "An example with invented numbers."

## The example (part 5)

Every choice is a radio button. Start: Business, Germany, up to €9,000. It plays to Computer science, Netherlands, up to €12,000. With "reduce motion" it starts there.

| | Cost of a year |
| --- | --- |
| Netherlands | €11,900 |
| Germany | €8,900 |

Limits: €9,000, €12,000, €15,000. The result lists the field, the country, "Taught in English", and "Within your budget" or "€2,900 over your limit".
Amounts are written as the language writes them: €11,900 and 11.900 €.

## Texts

In `en.ts` and `ro.ts`. The old texts of the title, part 3, part 8, the footer and "How does our AI work?" do not change. New:

| Part | English | Romanian |
| --- | --- | --- |
| Title | See an example result | Vezi un exemplu de rezultat |
| Title | Free. 11 questions. No account needed. | Gratuit. 11 întrebări. Nu ai nevoie de cont. |
| Services | Tools for choosing a program and applying, in one place. | Instrumente pentru alegerea programului și pentru înscriere, într-un singur loc. |
| | Find your matches / Compare programs / Count the real cost / Keep every deadline / Tick off your documents / Write your CV and letters / Ask the AI chat / 1:1 counselling | Găsești ce ți se potrivește / Compari programe / Calculezi costul real / Ții evidența termenelor / Bifezi documentele / Îți scrii CV-ul și scrisorile / Întrebi chatul AI / Consiliere 1:1 |
| AI | See how the AI works | Vezi cum funcționează AI-ul |
| Path | One path, from the first question to the last document | Un singur drum, de la prima întrebare la ultimul document |
| | Quiz / Compare / Costs / CV and letters / Apply | Test / Comparație / Costuri / CV și scrisori / Înscriere |
| Example | See what a result looks like | Vezi cum arată un rezultat |
| | What would you like to study? / Where? / How much can you spend in a year? | Ce ai vrea să studiezi? / Unde? / Cât poți cheltui într-un an? |
| | Computer science / Business / Psychology | Informatică / Afaceri / Psihologie |
| | Netherlands / Germany | Țările de Jos / Germania |
| | Up to €9,000 | Până la 9.000 € |
| | Within your budget / €2,900 over your limit | În bugetul tău / 2.900 € peste limita ta |
| | Taught in English | Predare în engleză |
| | An example with invented numbers. | Un exemplu cu numere inventate. |
| Parents | Parents can check every number | Părinții pot verifica fiecare sumă |
| Last | Start with the first question | Începe cu prima întrebare |
| How it works | Ready to try it? | Vrei să încerci? |

"Coming soon" uses the text of the services (0026).

## Before the site opens to real students

The owner keeps several old texts for now, knowing that they are not true yet: 5000+ students, 150+ faculties, 95% satisfaction, a model trained on thousands of students, a psychometric profile,
"GDPR compliant", replies within 24 hours, free sessions with counsellors, and the contact details and dead links in the footer.
On 2027-01-02 the owner decided that the claims on the homepage are not changed, so that is no step of the roadmap any more.
What does not work yet, such as the sessions and the dead links, stays in point 5 of "The first version" in [the roadmap](../roadmap.md).
