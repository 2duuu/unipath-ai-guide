# 0028: CV and letter training: the page and the CV

Status: accepted. Part 1 of step APPLY-4 of the [design](../applications/applications-design.md). It builds on [0021](0021-applications-and-deadlines.md),
[0024](0024-document-checklist.md) and [0026](0026-one-list-of-services.md), whose rules on accounts, packages, errors, text and privacy stay as they are.
The motivation letter (part 2) and the recommendation letter (part 3) get their own contracts and extend this page.
**Changed by [0033](0033-motivation-letter.md):** the card of the motivation letter works, and the first sentence at the top of the page says what the site can suggest.
**Changed by [0034](0034-recommendation-letter.md):** the card of the recommendation letter works too.

Decided by the owner on 2026-12-25:

- One service with one menu entry, "CV and letter training" / "Antrenament pentru CV și scrisori". It opens with three cards.
- It is training: the student writes, the site guides. No AI, no "write it for me", no sentence written for the student.
- The CV is one for all applications. It may ask for a name, an e-mail address and a phone number, all optional. They are not one of the five sections.
- The titles in the PDF are in English or Romanian. The student picks; it starts on English.
- The CV's tips may show a short example of an invented student, marked as one. The letters show no example sentences.
- Later parts: a new motivation letter can start from another one, except its section "why this program"; one teacher for each application.

## The service

In `frontend/src/lib/services.json`, `cv_letters` becomes `available` with the path `/cv-and-letter-training`. Its ID and package stay. Its line on the packages says what works now
and that the two letters are coming soon.

| Page | Address |
| --- | --- |
| The three cards | `/cv-and-letter-training` |
| The CV | `/cv-and-letter-training/cv` |

## Data

A CV has six parts, each saved on its own: `contact`, `education`, `projects`, `activities`, `languages`, `skills`. The last five are the **sections**.

| Part | Content |
| --- | --- |
| `contact` | `{"name", "email", "phone"}` |
| `education`, `projects`, `activities` | a list of `{"title", "place", "start", "end", "details"}` |
| `languages` | a list of `{"language", "level"}`; `level` is `""`, `native`, `A1`, `A2`, `B1`, `B2`, `C1` or `C2` |
| `skills` | a list of `{"name", "details"}` |

- Every value is a text and must be there; empty is allowed, because unfinished work is saved too. At most 200 characters, `details` 1000, `start`, `end` and `phone` 40. At most 20 entries in a list.
- `start` and `end` are free text ("2023", "September 2023", "now").
- Texts are kept exactly as typed, with their spaces; only `\r\n` becomes `\n`. Control characters are refused, except a line break in `details`. The page turns a pasted one into a space.
- Never asked for: birth date, photo, address, identity number. Unknown fields are refused.
- An entry whose values are all blank is not sent. A section is **written** when it has at least one entry that is not blank.

## API

All need a signed-in account (401) and send `Cache-Control: no-store`.

| Request | Body | Answer |
| --- | --- | --- |
| `GET /api/training` | | `{"can_edit", "cv": {part: {"content", "revision", "saved_at"}}}` with only the parts that were saved; `{}` without any |
| `PUT /api/training/cv/{part}` | `{"content", "revision"}` | `{"content", "revision", "saved_at"}` |
| `DELETE /api/training/cv` | | `{"deleted": true}`, also when there was nothing |

- `revision` is a text that the server makes anew at each save. The student's page sends the one that it knows, or null if the part was never saved. If the account has another one, or none any more, the answer is a
  409 and nothing changes. So a second tab never overwrites silently.
- If the content is the same as the saved one, the answer is the saved one, whatever revision was sent: a save whose answer got lost can be sent again.
- `saved_at`: UTC, ends in "Z". An unknown part is a 404. Bad content is a 422. No answer to an error and no log repeats what the student wrote.
- **Package:** saving needs the feature `cv_training` (403): Prepare to Apply and higher. Reading and deleting always work. `can_edit` says whether the package includes it.
- Existing databases get the new table at startup and keep everything else.

## Page `/cv-and-letter-training`

Heading (level 1): the service's name, then what it is for. Signed in, the link "Documents" above the heading.

- **Signed out:** what it is for and "Sign in to start", after which the student comes back here. No cards.
- **Package without the feature and nothing saved:** only the heading, what it is for, and one box with a lock, the package and the link to the packages, as on "Documents". Both addresses show it.
- **Package without the feature, with a saved CV:** the same box, which also says that what was saved can be seen, downloaded and deleted, and then the cards.
- **Loading and failure:** as on "Documents", with "Try again".
- **Three cards** in a list, in this order: CV, Motivation letter, Recommendation letter. Each has a heading (level 2), one sentence, its state in words, and a picture.
  - CV: the heading is the link to the CV. State: "2 of 5 sections written", or "Not started yet" with none.
  - The two letters: "Coming soon", neither a link nor a button.
- **Picture** (`data-testid="training-sheet"`, `aria-hidden`; `data-written` and `data-total` for the CV): a sheet of paper on which one block for each section is filled and ticked, the others are empty outlines, with a pencil.
  The blocks are written when the card appears. Everything stands still after at most 3 seconds; with reduced motion it is in place at once. The text says the same.
- Below: tips are general, and the university's official website decides what is needed.

## Page `/cv-and-letter-training/cv`

Heading (level 1) "CV". Above it, the link "CV and letter training" back to the cards. Going there and back loses nothing.

**Seven steps, one at a time:** Contact details, Education, Projects, Activities, Languages, Skills, Preview and PDF.

- A list of the steps (navigation "Steps of your CV") has one button each. The open one has `aria-current="step"`. A written section is ticked and its button's name says so: "Education, written". The others have only their name.
- It opens at Contact details if nothing is saved, otherwise at the first section that is not written, and at the preview if all are.
- Each step has its heading (level 2), and at the end the buttons "Back" and "Next", except before the first and after the last. No step is required. After a change of step, its heading has focus.

**Contact details:** Full name, E-mail, Phone, all "(optional)". It says what is never asked for. An e-mail address without the usual form gets a note after leaving the field; it is saved all the same.

**A section:**

- "Tips" with two or three short tips and one example, called "Example from an invented student".
- Its entries. One is open at a time, with its fields; each other one is a button with its title (or "Entry 2" without one) and `aria-expanded="false"`, which opens it. Without entries, the fields of the first one are there at once, and are saved only when something is typed.
- "Add another" opens a new entry and closes the others; not while the open one is blank, and not beyond 20.
- The open entry has "Delete this entry", which asks first unless it is blank, and "Move up" unless it is the first. After a deletion the step's heading has focus. After "Move up" the focus stays on that button of the moved entry; when it is the first, the step's heading has focus.

**Saving:**

- Texts save by themselves, at most 2 seconds after the last change, and at once on a change of step or page. There is no button "Save".
- Beside the heading, the state in words: "Saved." or "Saving...". It is not announced to screen readers. Nothing is shown before the first change.
- **If saving fails,** an alert says that it is not saved yet and that the text is still here. The page tries again by itself, at least every 30 seconds and when the connection is back, and has the button "Try again".
  Nothing typed goes away, also when the student visits other pages of the site and comes back. A new save always has the newest text.
- **Sign-in expired (401):** the alert has a link to sign in. The same student then finds the text and it is saved.
- **Package ended (403):** the alert says so; the text stays to be copied. It is not sent again by itself.
- **Closing or reloading the tab** with unsaved text: the browser asks first.
- **Second tab (409):** an alert says that this part was changed in another tab or on another device, shows the other version, and has "Keep my version from here" and "Use the other version". Nothing is lost or saved until the student chooses; typing
  can go on. Other parts keep saving.
- When a tab is visible again, it loads the account's version and shows it for the parts without unsaved text.
- **At sign-out** unsaved text is sent once more, and everything is forgotten on the device, also when an answer arrives after it. If a save has failed or two versions wait for a choice, the site asks before signing out.
  If a save is on its way then and there is newer text, the newest text is sent once more after it, also when that save fails, always with the sign-in of the student who wrote it, and never again after that. After a 409 the other version stays.
- **While the CV is being deleted** nothing is saved. A part that the student changes after confirming keeps its text and is saved as a new one when the deletion has succeeded; every other part becomes empty, and no older text is saved after it.
  If the deletion fails, nothing is lost: unsaved text stays and is saved as usual.
  "Delete my CV" stays in place meanwhile but cannot be used again (`aria-disabled="true"`), also after leaving the preview and coming back. The choice between two versions is not offered; if the deletion fails, it is offered again.
- **If the deletion fails,** an alert says so on whichever step or page of the training is open, with a link to sign in after a 401. It goes away when a new deletion starts or when one succeeds.
- **When a button goes away because it was used** ("Try again", also after loading failed, "Keep my version from here", "Use the other version"), the focus moves to a heading in the page's main part, unless the student is already somewhere else.

**Preview and PDF:**

- The CV as it will be in the PDF, with the titles in the chosen language: the name, the contact details in one line, then each written section in the order above. Sections without entries are left out. Blank values are left out.
- "Titles in the PDF": English or Romanian, English at first. It changes only the titles and "Native language", never the student's text.
- "Not written yet: Projects, Skills", with a button for each that opens the step. It is no error.
- "Download the PDF": a file `CV.pdf`, made in the browser and sent nowhere. A4, several pages if needed, text that can be selected, ă â î ș ț and other European letters.
  It has no mention of UniHub, a score, or the date. Characters that the PDF's font does not have are listed on the page before the download.
- With nothing written, contact details included: a sentence instead of the preview and the PDF.
- "Delete my CV" asks first. Afterwards the steps are empty, and "Deleted." is shown.

**Without the package, with a saved CV:** the locked box, then only the preview with its choice of titles, PDF and "Delete my CV". No steps or fields. After deleting, only the locked box is left.

## Page `/documents`

- In the checklist, a general document "CV" has the link "Write your CV in the training" to the CV. The letters get theirs in parts 2 and 3. A document that the student named has none.
- The section "Document review" says "Help with your CV is in CV and letter training. Help with letters is coming soon.", where the name is a link, instead of the sentence that help will come later.
- Nothing in the training changes a document's status.

## Texts

| English | Romanian |
| --- | --- |
| CV and letter training | Antrenament pentru CV și scrisori |
| Learn to write your CV and your letters yourself, one step at a time. | Învață să îți scrii CV-ul și scrisorile pe cont propriu, pas cu pas. |
| What you write is saved in your account, and only you can see it. | Ce scrii se salvează în contul tău și doar tu poți vedea. |
| Writing and changing your documents here is part of the package Prepare to Apply and higher. | Scrierea și modificarea documentelor aici fac parte din pachetul Prepare to Apply și din cele superioare. |
| What you saved before stays here. You can see it, download it and delete it. | Ce ai salvat înainte rămâne aici. Poți vedea, descărca și șterge. |
| CV, Motivation letter, Recommendation letter | CV, Scrisoare de motivație, Scrisoare de recomandare |
| {n} of {total} sections written | {n} din {total} secțiuni scrise |
| Not started yet | Încă nu ai început |
| Coming soon | În curând |
| The tips here are general. The university's official website decides what you need. | Sfaturile de aici sunt generale. Site-ul oficial al universității decide de ce ai nevoie. |
| Steps of your CV | Pașii CV-ului tău |
| Contact details, Education, Projects, Activities, Languages, Skills, Preview and PDF | Date de contact, Educație, Proiecte, Activități, Limbi, Abilități, Previzualizare și PDF |
| {step}, written | {step}, scris |
| Back, Next | Înapoi, Înainte |
| Full name (optional), E-mail (optional), Phone (optional) | Nume complet (opțional), E-mail (opțional), Telefon (opțional) |
| We never ask for your birth date, photo, address or identity number. | Nu îți cerem niciodată data nașterii, fotografia, adresa sau codul numeric personal. |
| This does not look like an e-mail address. Please check it. | Aceasta nu pare o adresă de e-mail. Te rugăm să o verifici. |
| Tips / Example from an invented student | Sfaturi / Exemplu al unui elev inventat |
| Education: What you study, School or organiser | Educație: Ce studiezi, Școala sau organizatorul |
| Projects: Project, With whom or for what (optional) | Proiecte: Proiect, Cu cine sau pentru ce (opțional) |
| Activities: Activity and your role, Organisation (optional) | Activități: Activitatea și rolul tău, Organizația (opțional) |
| From (optional), Until (optional), Details (optional) | De la (opțional), Până la (opțional), Detalii (opțional) |
| Languages: Language, Level | Limbi: Limba, Nivel |
| Not chosen, Native language | Neales, Limbă maternă |
| Skills: Skill, Where you used it (optional) | Abilități: Abilitate, Unde ai folosit-o (opțional) |
| Entry {n} | Intrarea {n} |
| Add another, Delete this entry, Move up | Adaugă încă una, Șterge această intrare, Mută mai sus |
| Delete this entry? You cannot undo this. | Ștergi această intrare? Nu poți anula. |
| Saved. / Saving... | Salvat. / Se salvează... |
| Not saved yet. What you typed is still here, and we keep trying. | Încă nu s-a salvat. Ce ai scris este tot aici, iar noi încercăm în continuare. |
| Not saved: your sign-in has expired. What you typed is still here. Sign in again to save it. | Nu s-a salvat: autentificarea ta a expirat. Ce ai scris este tot aici. Autentifică-te din nou ca să salvezi. |
| Not saved: your package no longer includes this. Copy your text if you want to keep it. | Nu s-a salvat: pachetul tău nu mai include acest lucru. Copiază textul dacă vrei să îl păstrezi. |
| This part was changed in another tab or on another device. Choose which version to keep. | Această parte a fost modificată în altă filă sau pe alt dispozitiv. Alege ce versiune păstrezi. |
| The other version / It is empty. | Cealaltă versiune / Este goală. |
| Keep my version from here, Use the other version | Păstrează versiunea mea de aici, Folosește cealaltă versiune |
| Some of your text is not saved. Sign out anyway? | O parte din textul tău nu este salvată. Te deconectezi oricum? |
| Titles in the PDF: English, Romanian | Titlurile din PDF: Engleză, Română |
| Not written yet: | Încă nescrise: |
| Download the PDF | Descarcă PDF-ul |
| The PDF cannot show these characters: {characters} | PDF-ul nu poate afișa aceste caractere: {characters} |
| Your CV is empty. Write something first, and you will see it here. | CV-ul tău este gol. Scrie mai întâi ceva și îl vei vedea aici. |
| Delete my CV | Șterge CV-ul meu |
| Delete your whole CV? You cannot undo this. | Ștergi tot CV-ul? Nu poți anula. |
| Write your CV in the training | Scrie-ți CV-ul în antrenament |
| Help with your CV is in CV and letter training. Help with letters is coming soon. | Ajutorul pentru CV este în Antrenament pentru CV și scrisori. Ajutorul pentru scrisori vine în curând. |

"Sign in to start", "See the packages", "Try again" and "Deleted." are those of 0021. The titles in the PDF are the names of the sections in that language.
The site never says that a university requires something, never promises or predicts admission, and says nothing about AI detectors.

## Privacy

Texts never appear in URLs, browser storage, router state, logs, analytics or the page's title. They are in the student's account, and in the page's memory until sign-out.
A deletion that the student confirmed is carried out even if they sign out before it was sent, with their own sign-in, and older text does not come back after it. What they typed after confirming is saved once the deletion has finished, also with their own sign-in.

## Not now

The letters, AI, uploads, other CV designs, a second CV, the CV in the checklist's status, and a person's review.
