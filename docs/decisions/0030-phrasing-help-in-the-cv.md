# 0030: Phrasing help in the CV

Status: accepted (on 2026-12-26 the owner asked for tips that are less general and for phrasing suggestions, and left the form to us). It adds to [0028](0028-cv-and-letter-training.md) and [0029](0029-cv-for-high-school-students.md), in the same pull request. What is not named here stays as it is. The rule `wish` and rephrasing with AI came with [0031](0031-rephrasing-with-ai-in-the-cv.md).

## What changes

The tips were the same for everyone and never looked at the text. Now, under "Details", the student gets:

1. **Help for what they write about:** questions, ways to say it, and a before and after that fit the topic, such as sport or caring for a brother.
2. **Ideas for their own sentences:** the site quotes their weak words, says why, and gives words to try.

Fixed rules in the browser do this. It costs nothing and sends the text nowhere. It is never called AI.

In this help the student writes every word (the AI of 0031 is a part of its own). Nothing is ever put into a field. The ways to say it have gaps in square brackets, which only the student can fill; a gap left in the text is found by the point "Something is still to fill in" (0029).

## Why there is no AI yet

Rewriting by AI needs a paid service, and sends the texts of students, many under 18, to another company. The owner decides about both (APPLY-5). It can later stand in the same place, for the same sentences.

## Language of the help

The CV may be in another language than the page. What the student could use in the text (ways to say it, before and after, words to try) is in the **language of the entry**. Questions, advice and buttons are in the language of the page.

- Language of the entry: count in its title or name, organisation and details the whole words of each list, case ignored. Romanian also counts one for each word with one of `ăâîșțşţ`. More wins. With a tie, also when empty: the language chosen in "Titles in the PDF".
  - English: the, and, a, my, with, for, of, to, in, was, i, we, at, on, school, club
  - Romanian: și, si, cu, la, de, am, un, o, pentru, în, din, pe, care, ai, mea, meu, școală, scoala, clubul
- Text in the other language than the page has a `lang` attribute.

## Topics

In projects and activities, the topic comes from words in the title; if there is none, in the organisation; if there is none, in the details. Case and Romanian marks are ignored. A stem with `*` may go on with any letters; the others are whole words. The word that stands first in the text wins; at the same place, the higher row.

| Topic | English | Romanian |
| --- | --- | --- |
| `care` | brother*, sister*, sibling*, grandmother*, grandfather*, grandparent*, babysit* | frate*, frati*, sora, surori*, bunic*, nepot* |
| `tutoring` | tutor*, homework, teach, teaching, taught, mentor* | meditatii, meditez, teme, temele, mentor*, predat, invat pe |
| `volunteering` | volunteer*, charit*, shelter, donation* | volunt*, caritabil*, adapost*, donat* |
| `council` | council, "class representative", president | consiliul, "sef de clasa", "sefa clasei", "seful clasei", presedint* |
| `sport` | "physical education", "running club", "running team", cross-country, rugby, hockey, gymnastics, fencing, cycling, paintball, football, basketball, volleyball, handball, swim*, tennis, athletics, judo, karate, chess, sport* | "educatie fizica", alergare, rugby, hochei, gimnastica, scrima, ciclism, fotbal, baschet, volei, handbal, inot*, tenis, atletism, judo, karate, sah, sport* |
| `music` | choir, band, piano, guitar, violin, music*, orchestra, sing, singing, singer | cor, corul, "trupa rock", pian, chitara, vioara, muzic*, orchestra |
| `stage` | theatre, theater, debate*, drama, dance*, dancing | teatru, actorie, dezbater*, debate, dans* |
| `coding` | robot*, programming, programmed, programmer, coding, website, app, software, "video game*", "computer game*" | robot*, programar*, programat, programez, site, "site-ul", aplicati*, software, "joc video", "joc pe calculator", "jocuri video", "jocuri pe calculator" |
| `science` | experiment*, research*, laboratory, sensor*, "weather station", biology, chemistry, physics, astronomy | experiment*, cercetare, cercetarea, cercetari, cercetat, cercetez, cercetator*, laborator*, senzor*, "statie meteo", biologi*, chimi*, fizic*, astronomi* |
| `creative` | photo*, draw*, paint, painted, painter, painting*, writ*, blog, magazine, video*, film* | foto*, desen*, pict*, scris, scrisul, scriu, scriere*, scriitor*, blog, revist*, video*, film* |
| `event` | event, events, festival, fair, trip, fundrais* | eveniment*, festival*, targ, targul, targuri, excursi*, "strangere de fonduri" |
| `job` | job, shop, restaurant, waiter, waitress, summer work, internship | "loc de munca", magazin*, restaurant*, ospatar*, "munca de vara", internship |

Otherwise, and in the other sections, the help of the section is used.

## The help under "Details"

The question of 0029 becomes one of three views in the same place, as tabs, with one open at a time:

- **"Question"** is open first, and works as in 0029. With a topic, the three questions of the topic come first, then those of the section. A new topic starts again at the first question.
- **"Ways to say it"**: three beginnings with gaps, such as "Train [how often] with [which team]", and the line "Fill the gaps with your own facts. Use only what is true." Below them, the words to try.
- **"Before and after"**: a weak text and a better one, both from an invented student, with one sentence on what changed. Titled "Example from an invented student".

With a topic, a line above says "Help for: Sports". Education, awards and skills have the same three views. Languages has none, as before.

A tab stays open when the topic changes. Tabs work with the arrow keys.

## Ideas for your sentences

Below the help, for the open entry, a part "Ideas for your sentences". It is there when the entry has details, or when a rule below finds something. It may follow the typing with a delay of at most one second.

- One idea at a time: "Idea 1 of 3", the quoted words, the advice, the words to try if there are any, and the buttons "Show it in my text" and, with more than one idea, "Next idea". After the last comes the first.
- "Show it in my text" puts the focus in the field and selects the quoted words. Ideas about the whole text select all of it.
- When an idea is dealt with, it goes away and the next one is shown. Going on in the list is not lost while the student types: the same idea stays open if it is still there.
- Without any idea: "Nothing more to suggest here. Read it aloud once: does it sound like you?" It never says that a text is good enough or perfect.
- At most five, in this order: by place in the text, then those about the whole text in the order of the table. Each rule gives one idea at most, for the first words it finds.
- Nothing is announced while typing. There is no score and no number of mistakes. "Ideas" is the only word for them.

| Rule | Sections | Finds (case ignored, whole words) |
| --- | --- | --- |
| `duty` | projects, activities | "responsible for", "in charge of", "my role was", "my job was", "my task was"; "responsabil de", "responsabil cu", "responsabil pentru", "responsabilă …" the same three, "rolul meu", "sarcina mea", "m-am ocupat de", "m-am ocupat cu" |
| `part` | projects, activities | "helped with", "helped out", "took part in", "participated in", "involved in", "was part of"; "am ajutat la", "am ajutat cu", "am participat la", "implicat în", "implicată în", "am făcut parte din", "am luat parte la" |
| `vague` | all with details | "things", "stuff", "various", "a lot of", "lots of", "etc"; "lucruri", "chestii", "diverse", "tot felul de", "o mulțime de", "etc", "ș.a." (not "S.A." in capitals, a company) |
| `claim` | all with details | "hardworking", "hard-working", "team player", "passionate", "communication skills", "leadership skills", "people skills", "fast learner", "quick learner"; "muncitor", "muncitoare", "pasionat", "pasionată", "motivat", "motivată", "ambițios", "ambițioasă", "abilități de comunicare", "spirit de echipă", "învăț repede". "motivated" only right after "am", "i'm", "is", "a", "very" or "highly", and "motivat" not after "am": otherwise it is something the student did |
| `empty` | all with details | "very", "really", "successfully"; "foarte", "cu succes" |
| `passive` | projects, activities | "was" or "were", then "organised", "organized", "made", "built", "created", "done", "written", "held" or "planned"; "s-a", "s-au", "a fost" or "au fost", then "organizat", "făcut", "realizat", "construit", "creat", "scris" or "ținut", also with the ending "-ă", "-i" or "-e", and with no other ("ținută" is left out, because it is also a costume). Not when "by", "de mine", "de noi" or "de către" comes later in the same sentence: then the reader knows who did it |
| `broad` | skills, in the name, which must be only this | "computer", "computers", "IT", "communication", "office", "microsoft office", "social media", "sport"; "calculator", "calculatoare", "comunicare", "rețele sociale" |
| `team` (whole text) | projects, activities | one of "we", "our", "noastră", "nostru", or "noi" directly before "am", "ne" or "toți" (alone, "noi" also means "new"), and none of "i", "i'm", "i've", "my", "me", "eu", "mea", "meu", "mele", "mei", "myself", "singur", "singură" |
| `long` | all with details | a sentence with more than 25 words; it is quoted by its first five words and "…", and "Show it in my text" selects all of it |
| `number` (whole text) | projects, activities | no digit, and none of: one to twenty, the tens to ninety, hundred, hundreds, thousand, thousands, dozen, dozens, once, twice, daily, weekly, monthly, every, first, second, third, half, the days of the week (also "Fridays"); unu, una, doi, două, trei, patru, cinci, șase, șapte, opt, nouă, zece, 11 to 19 in words, the tens to nouăzeci, zeci, sută, sute, mii, "o dată", zilnic, săptămânal, lunar, "în fiecare", primul, prima, întâi, "al doilea", "a doua", jumătate, the days of the week (also "marțea"); and at least 6 words. "one" does not count after "no" or "this" |

- Romanian marks may be left out, or be the old `ş` and `ţ`, in every rule. The quote stands as the student typed it. Straight and curved apostrophes are the same.
- A sentence ends with `.`, `!`, `?` or a new line. A `.` with a letter or digit right after it ends none ("3.5"). "etc." and "ș.a." do not end one when a small letter follows.
- Words to try, in the ideas only for `duty`, `part` and `passive`: six verbs in the language of the entry, those of the topic or else of the section.
- `part` never says that helping counts less. Its advice: say which part was the student's.

## Texts

Under `training.cv.phrasing` in `en.ts` and `ro.ts`. The wording may be improved without a new decision; the shape may not change.

- `tabs`: `question`, `ways`, `example`; `label` (name of the tabs); `topic(name)`; `topics.{topic}` (names); `waysHint`; `before`; `after`
- `questions.{topic}`: 3
- `help.{topic or section}`: `ways` (3, each with at least one gap `[...]`), `before`, `after`, `verbs` (6)
- `why.{topic or section}`: what changed between before and after
- `ideas`: `title`; `count(n, total)`; `show`; `next`; `none`; `words`; `advice.{rule}`

"Before" has something that a rule above finds, or no number; "after" has nothing that they find. In both languages. `why` is in the language of the page.

| English | Romanian |
| --- | --- |
| Question / Ways to say it / Before and after | Întrebare / Moduri de a spune / Înainte și după |
| Help for: {topic} | Ajutor pentru: {topic} |
| Fill the gaps with your own facts. Use only what is true. | Completează golurile cu faptele tale. Folosește doar ce este adevărat. |
| Before / After | Înainte / După |
| Ideas for your sentences | Idei pentru propozițiile tale |
| Idea {n} of {total} | Ideea {n} din {total} |
| Show it in my text / Next idea | Arată în textul meu / Ideea următoare |
| Words to try: | Cuvinte de încercat: |
| Nothing more to suggest here. Read it aloud once: does it sound like you? | Nu mai avem idei aici. Citește o dată cu voce tare: sună ca tine? |

## Rules in one place

`frontend/src/lib/cvPhrasing.ts`, without React and without visible text. The words it looks for are in `phrasing.find` of each dictionary, because each language belongs in its own file; both lists are always used:

- `languageOf(section, entry, fallback): Language`
- `topicOf(section, entry): Topic | null`; always `null` outside projects and activities
- `ideasOf(section, entry): Idea[]`, with `Idea = { rule, field, start, end, quote }`. `start` and `end` are places in the text of `field` as typed, and `quote` is what the page shows between quotation marks (for `team` and `number`, an empty string: the page then shows no quote)
- `TOPICS` and `RULES`: the ids in the order of the tables

## Privacy

As in 0028: the texts stay in memory and in the account. Rules run in the browser. Nothing about ideas or topics is saved, sent or logged.

## Not now

Rewriting by AI (APPLY-5), putting words into the text with a click, spelling and grammar, other languages.
