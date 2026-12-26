# 0029: A more interactive CV for high-school students

Status: accepted (the owner asked for it on 2026-12-26). It adds to [0028](0028-cv-and-letter-training.md), in the same pull request. What is not named here stays as in 0028. The questions under "Details" got more help in [0030](0030-phrasing-help-in-the-cv.md).

## For whom

The writer is a **high-school student who applies to a university**. The reader is a person at the university who reads applications. This decides every text and check:

- Education comes first. There is no work experience section, job title, career summary, skill bar or photo.
- Nothing is called missing because a student has never worked, won or led anything. A job is one possible activity.
- Ordinary things count: a school project, helping at home, caring for a brother or sister, something learned alone.
- No score, percentage or grade, because it would read as a chance of admission. No promise about readers or about software that reads CVs.
- No AI. The site asks and points; the student writes every word. (Changed by [0031](0031-rephrasing-with-ai-in-the-cv.md): the student may ask an AI for wording.)

Parents look at it too. It must look calm and serious, say plainly who writes and who sees the texts, and never frighten or push.

Compared with jobstep.io and enhancv.com (public pages and the owner's screenshots of the editors, 2026-12-26).

- Taken over: the CV beside the form, grey outlines on the sheet for what can come, points with a tick or a dot, sections that move up and down, designs shown as small sheets, a few accent colours, the number of pages.
- Left out: scores and gauges, text by AI, photos, job titles, links to social networks, references, signature, own sections, sliders for fonts, translation, and sentences such as "too thin to send". They do not fit a student's first CV, or make the screen harder to use.

## Data

Two more parts, with the same rules, limits, revisions and deletion as the others. The table does not change.

| Part | Content |
| --- | --- |
| `awards` | a list of `{"title", "place", "start", "details"}` |
| `layout` | `{"order", "design", "color"}`: `order` has each of `education`, `projects`, `activities`, `awards`, `languages`, `skills` exactly once; `design` is `modern`, `classic` or `compact`; `color` is `blue`, `navy`, `green`, `burgundy` or `graphite` |

- Without a saved `layout`: the order above, `modern` and `blue`. `layout` is no text: it does not make a CV "not empty".
- `awards` is optional. It never counts in "2 of 5 sections written", in the picture, or in "Not written yet". Its step is ticked when it has an entry.

## Steps

Contact details, Education, Projects, Activities, **Awards**, Languages, Skills, Preview and PDF. The CV still opens at the first of the five sections that is not written, or at the preview.

## The CV beside the form

- On the steps before the preview, a region "Your CV so far" shows the CV as in the preview, with the chosen design, order and titles. It changes while the student types, before anything is saved.
- From 1024 px it is beside the form and stays in view. Below that, a button "Show my CV" opens it in a dialog, with "Close"; Escape closes it too, and the focus returns to the button.
- Each entry in it is a button "Edit: {title}", which opens its step and that entry (without a title: "Edit: Entry 2"), with the focus in its first field. Contact details have "Edit: Contact details". In the dialog, this closes the dialog.
- What was changed last is marked for a moment. With reduced motion it is not.
- Sections that are not written stand on the sheet as grey outlines with their title, so the student sees what the CV becomes. They are hidden from screen readers, and are never in the preview step or the PDF. "Awards" has none.
- With nothing written: "Your CV appears here while you write." above the outlines.
- Below the sheet: "1 page", or "{n} pages", as in the PDF. It may follow the typing with a short delay.
- The tips stand above the form, in a part that can be closed ("Tips", `aria-expanded`). It is open while the section is not written when the step opens.

## Questions that help

- Under "Details" of education, projects, activities and awards, and under "Where you used it" of skills: one question at a time, with the button "Another question". After the last one the first comes again.
- The question is a hint only. It is never saved, never in the CV, and nothing is written into the field. Answers go into the field, in the student's words.
- A line below says: "Not every question fits. Skip the ones that don't."

| Section | English | Romanian |
| --- | --- | --- |
| Education | Which subjects do you like most, and why? | Ce materii îți plac cel mai mult și de ce? |
| | What did you learn that has to do with the field you want to study? | Ce ai învățat care are legătură cu domeniul pe care vrei să îl studiezi? |
| | Did you do anything at school beyond the lessons? | Ai făcut ceva la școală în afara orelor? |
| Projects | What did you do yourself? | Ce ai făcut chiar tu? |
| | Why did you choose this topic? | De ce ai ales acest subiect? |
| | What came out of it, or what did you learn? | Ce a ieșit sau ce ai învățat? |
| Activities | What did you do there, and how often? | Ce ai făcut acolo și cât de des? |
| | Who was it useful for? | Cui i-a fost de folos? |
| | What did you learn, or what changed because of you? | Ce ai învățat sau ce s-a schimbat datorită ție? |
| Awards | What was the competition or certificate about? | Despre ce a fost concursul sau certificatul? |
| | Was it at your school, in your county, national or international? | A fost la nivelul școlii, județean, național sau internațional? |
| | What did you prepare or make for it? | Ce ai pregătit sau ai realizat pentru el? |
| Skills | Where did you use it? | Unde ai folosit-o? |
| | What did you make or solve with it? | Ce ai realizat sau ai rezolvat cu ea? |

## Points for each section

At the end of a section, a list "Look at it again" for what is written there. It is made in the browser from fixed rules. It is not shown while the section is not written.

| Rule | Good | To look at |
| --- | --- | --- |
| Every entry has its name (title, language or skill) | Every entry has a name | Give this entry a name |
| Projects, activities: every entry has "From" | Every entry says when | Say when this was |
| Awards: every entry has "Year" | (same) | (same) |
| Projects, activities: every entry has details | Every entry says what you did | Say what you did yourself |
| Skills: every entry says where it was used | Every skill says where you used it | Say where you used it |
| Languages: every entry has a level | Every language has a level | Choose a level |
| Details have at most 400 characters | The texts are short | This text is long. Keep what matters most |
| No three lines or entries' details in the section begin with the same word (whole words, case ignored, at least 3 letters) | The texts begin differently | Three texts begin with "{word}". Try another beginning |
| Nothing left to fill in: `...` alone, `xxx`, `TODO`, `[` text `]`, "lorem ipsum" | (shown only when found) | Something is still to fill in: "{text}" |

- "The texts are short" appears when the section has details, "The texts begin differently" when it has at least two lines of them.
- "{word}" and "{text}" stand as the student typed them; "{word}" as in the third text. `...` also counts as `…`; it is alone when it is a whole field or line. `xxx` is a word of three or more x, case ignored; `TODO` is in capitals.
- A good point has a tick and the word "Good"; the other has another icon and the words "To look at". Never by colour alone.
- Each point to look at is a button that opens the first such entry, with the focus in the field it is about. For a repeated beginning, the third such text.
- When a point becomes good, its tick is drawn once. With reduced motion it is there at once.
- The points are not announced while typing. They never stop the student from going on or from making the PDF, and the page says: "These points are only ideas. You decide."

In every section that is not written yet, and at "Awards", a line "Easy to forget":

| Section | English | Romanian |
| --- | --- | --- |
| Education | an online course, a summer school, a class you chose yourself | un curs online, o școală de vară, un opțional ales de tine |
| Projects | a school project you liked, something you built or wrote at home | un proiect de la școală care ți-a plăcut, ceva construit sau scris acasă |
| Activities | caring for a brother or sister, helping in the family, a team, a choir | grija pentru un frate sau o soră, ajutorul în familie, o echipă, un cor |
| Awards | an olympiad stage, a school competition, a language certificate, a scholarship | o etapă de olimpiadă, un concurs școlar, un certificat de limbă, o bursă |
| Languages | a language you speak at home | o limbă pe care o vorbești acasă |
| Skills | something you taught yourself | ceva ce ai învățat singur sau singură |

At "Awards", while it is not written, also: "No awards? That is fine. Go on to the next step."

## What parents and students see first

- On the page with the cards and for signed-out visitors, three short facts with an icon each: "The student writes. The site asks, guides and can suggest wording." (since 0031), "No photo, address or birth date.", "Download or delete it at any time."
- Signed-out visitors also see an example: a small sheet with the CV of an invented student, called "Example from an invented student", as text that can be read. The page of a package without the feature stays as in 0028, also with a saved CV: no facts and no example.
- Nothing says how well a CV will do.

## Order and design

In the preview, for who can write:

- **"Order of the sections":** the written sections in their order, each with "Move up: {section}" and "Move down: {section}", except at the ends. The focus stays on the button, or goes to the other one of that section at an end. Sections that are not written keep their place.
  "Put what fits your studies best near the top."
- **"Design":** three radio buttons, each with a small sheet that shows the student's own CV in that design (a decoration for screen readers): Modern, Classic, Compact. All have one column, real text in reading order, and the same content and fonts.
  - Modern: as in 0028, titles in the accent colour at the left.
  - Classic: name, contact details and titles centred, dark titles between thin lines in the accent colour.
  - Compact: like Modern with smaller texts and spaces, for a CV that is just too long.
- **"Colour":** five radio buttons with their names: Blue, Navy, Green, Burgundy, Graphite. Each has a contrast of at least 4.5:1 on white. It colours titles and lines only.
- With fewer than two written sections there is no order to change, so that list is not shown.
- All three save by themselves like the texts, count for the preview, the CV beside the form and the PDF, and are kept for a student without the package. If another tab changed them too, the choice between two versions is called "Order and design".
- If the PDF has more than one page: "Your CV has {n} pages. One page is often easier to read." It is a tip, not an error.
- The step "Preview and PDF" shows no second CV beside it.

## Texts

| English | Romanian |
| --- | --- |
| Awards | Premii |
| Awards: Award or certificate, Organiser (optional), Year (optional) | Premii: Premiu sau certificat, Organizator (opțional), Anul (opțional) |
| Awards, tips: School competitions, olympiads, certificates and scholarships all count. / Write the exact name, and who organised it. / Taking part is worth writing too. Just say that you took part. | Premii, sfaturi: Contează concursurile școlare, olimpiadele, certificatele și bursele. / Scrie numele exact și cine a organizat. / Merită să scrii și că ai participat. Spune doar că a fost o participare. |
| Awards, example: Computer science olympiad, county stage, took part, 2025. Solved three of the four problems. | Premii, exemplu: Olimpiada de informatică, etapa județeană, participare, 2025. Am rezolvat trei dintre cele patru probleme. |
| Your CV so far | CV-ul tău până acum |
| Your CV appears here while you write. | CV-ul tău apare aici în timp ce scrii. |
| Show my CV, Close | Arată CV-ul meu, Închide |
| Edit: {title} | Modifică: {title} |
| A question to help you | O întrebare care te ajută |
| Another question | Altă întrebare |
| Not every question fits. Skip the ones that don't. | Nu orice întrebare se potrivește. Sari peste cele care nu se potrivesc. |
| Look at it again | Mai uită-te o dată |
| Good / To look at | Bine / De revăzut |
| These points are only ideas. You decide. | Acestea sunt doar idei. Tu decizi. |
| Every entry has a name / Give this entry a name | Fiecare intrare are un nume / Dă un nume acestei intrări |
| Every entry says when / Say when this was | Fiecare intrare spune când / Spune când a fost |
| Every entry says what you did / Say what you did yourself | Fiecare intrare spune ce ai făcut / Spune ce ai făcut chiar tu |
| Every skill says where you used it / Say where you used it | Fiecare abilitate spune unde ai folosit-o / Spune unde ai folosit-o |
| Every language has a level / Choose a level | Fiecare limbă are un nivel / Alege un nivel |
| The texts are short / This text is long. Keep what matters most | Textele sunt scurte / Acest text este lung. Păstrează ce contează cel mai mult |
| The texts begin differently / Three texts begin with "{word}". Try another beginning | Textele încep diferit / Trei texte încep cu „{word}”. Încearcă alt început |
| Something is still to fill in: "{text}" | Mai este ceva de completat: „{text}” |
| Easy to forget: | Ușor de uitat: |
| No awards? That is fine. Go on to the next step. | Nu ai premii? Nu este nicio problemă. Mergi la pasul următor. |
| Order of the sections | Ordinea secțiunilor |
| Put what fits your studies best near the top. | Pune mai sus ce se potrivește cel mai bine cu studiile tale. |
| Move up: {section}, Move down: {section} | Mută mai sus: {section}, Mută mai jos: {section} |
| Design: Modern, Classic, Compact | Aspect: Modern, Clasic, Compact |
| Colour: Blue, Navy, Green, Burgundy, Graphite | Culoare: Albastru, Bleumarin, Verde, Vișiniu, Grafit |
| Order and design | Ordinea și aspectul |
| 1 page / {n} pages | 1 pagină / {n} pagini |
| The student writes. The site asks, guides and can suggest wording. | Elevul scrie. Site-ul întreabă, îndrumă și poate sugera formulări. |
| No photo, address or birth date. | Fără fotografie, adresă sau dată a nașterii. |
| Download or delete it at any time. | Se poate descărca sau șterge oricând. |
| Your CV has {n} pages. One page is often easier to read. | CV-ul tău are {n} pagini. O singură pagină este adesea mai ușor de citit. |

## Not now

Dragging, other colours and fonts, undo, uploading an old CV, spelling checks, a CV for jobs, and AI feedback (APPLY-5).
