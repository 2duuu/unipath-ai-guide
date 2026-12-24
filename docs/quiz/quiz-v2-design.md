# Quiz version 2: design

Status: **approved by the owner on 2026-12-24**, including the suggestions under "Decisions".
Implemented, and the default quiz since decision [0020](../decisions/0020-quiz-v2-default.md).

Version 1 is kept, see [`quiz-v1-backup.md`](quiz-v1-backup.md).

## Goals

- Learn more about the student, and make every answer count in the ranking.
- Work for universities across Europe, not only Romania.
- Keep all current topics. Some questions are reworded, merged or scored differently.
- Tell us which data to collect before scraping starts.

The score stays a preference match from 0 to 100. It is never a chance of admission.

## Quick quiz: 11 questions

It recommends **universities**, each ranked by its best matching program. The full quiz recommends
**programs** (owner's decision, 2026-12-24).

Every question has "I'm not sure", which counts as unanswered and never lowers a score.

| # | Question | Romanian | Answers | Change |
| --- | --- | --- | --- | --- |
| 1 | What type of degree do you want? | Ce tip de studii te interesează? | Bachelor, master, doctorate | Kept |
| 2 | Which fields interest you? Mark your main one. | Ce domenii te interesează? Marchează-l pe cel principal. | Up to 3, one marked as main; list below | Changed |
| 3 | Which school subjects would you enjoy studying for years? | Ce materii ți-ar plăcea să studiezi ani la rând? | Up to 3; list below | **New** |
| 4 | Which activities do you enjoy most? | Ce activități îți plac cel mai mult? | Up to 3; list below | **New** |
| 5 | What would you like to do after graduating? | Ce ai vrea să faci după absolvire? | Research, industry, own business, public sector | Kept, scored differently |
| 6 | How do you like to study? | Cum îți place să studiezi? | Mostly theory, a mix, applied projects, laboratory work | Reworded |
| 7 | How are your grades? | Ce note ai? | Diploma type, then a grade range on its own scale | Changed |
| 8 | How much can you spend per year, including living costs? | Cât poți cheltui pe an, inclusiv costul vieții? | Under €5,000; €5,000–10,000; €10,000–15,000; €15,000–25,000; more; no limit | Changed |
| 9 | Which countries would you study in? | În ce țări ai vrea să studiezi? | Several countries, or anywhere in Europe | Changed |
| 10 | Which languages could you study in, and at what level? | În ce limbi ai putea studia și la ce nivel? | Language with B1, B2, C1, C2 or native | Changed |
| 11 | What matters most to you? | Ce contează cel mai mult pentru tine? | Up to 2: field and interests, study style, career, cost, location | **New** |

The budget ranges are a proposal and need checking against real living costs.

**Fields:** computing and IT; natural sciences and mathematics; engineering; architecture and
construction; agriculture and veterinary; health and medicine; business and economics; social
sciences; law; education; humanities and languages; arts and design; other.

**Subjects:** mathematics, physics, chemistry, biology, computer science, native language and
literature, foreign languages, history, geography, economics, philosophy and social studies,
art, music, sport, technology.

**Activities:** building or repairing things; solving abstract problems; running experiments;
working with data; helping or caring for people; teaching or explaining; persuading or leading;
organising and planning; writing; designing or creating art; working outdoors or with nature.

These are preferences. They are never described as a personality or learner type.

## Full quiz

### For everyone

| Question | Answers | Change |
| --- | --- | --- |
| Which teaching formats do you like? | Same as version 1, up to 2 | Kept |
| What class size do you prefer? | Same as version 1 | Kept, real data only |
| Do you want to work abroad after graduating? | Same as version 1 | Kept |
| Would you like to combine different fields? | Same choices, worded for every field | Kept, now for all fields |
| What kind of place would you like to live in? | Big city, medium city, small town, specific cities (for example close to home), no preference | **New** |
| What support would you need? | State-funded place, scholarship, dorm, none | **New** |
| Are any of these deal-breakers? | See "Filters" | **New** |
| Citizenship group | EU/EEA, Swiss, other, prefer not to say | **New**, optional |

"Close to home" is answered by choosing specific cities, because the catalog has no distances (approved
by the owner on 2026-12-24). Citizenship group is used only
to choose the right tuition fee and requirements, never to score the student.

### By main field

The student's marked main field decides these, not the order of clicks.

| Main field | Questions |
| --- | --- |
| Engineering | Area, work type, industry (as in version 1) |
| Computing and IT | Area (from `software_focus` and `stem_focus`), work type, industry |
| Natural sciences and mathematics | Area, theory or practice in detail |
| Business and economics | Area, environment, analytical or creative, business market |
| Health and medicine | Area, patient contact, work setting (**new**) |
| Humanities, arts, social sciences | Area, analytical or creative, work setting (**new**) |
| Law, education, architecture, agriculture | Area as a list instead of free text (**new**), work setting (**new**) |
| Other | Free text, as in version 1 |

Corrections to version 1:

- `software_focus` is meant only for software engineers, but its condition is never applied, so
  every engineering student sees it. Version 2 shows it only when it applies.
- The two international questions for business students write to the same field, so the second
  answer replaces the first. They become two separate answers.
- Science students answer theory or practice twice and both count. Only the detailed answer
  counts if both are given.

### Course ratings

Up to 6, as in version 1, without the university's name, so that students judge the course.

## Scoring

| Group | Part | Points | Score from 0 to 1 |
| --- | --- | --- | --- |
| Field and interests (48) | Field and specialization | 20 | Specialization matches 1; main field 0.8; another chosen field 0.6 |
| | Courses | 10 | Average of the rated courses: high 1, medium 0.6, low 0.3, none 0 |
| | Subjects | 8 | Share of the student's subjects that are important in the program |
| | Activities | 6 | Share of the student's activities that the program is tagged with |
| | Interdisciplinary | 4 | Wanted combination present 1, absent 0 |
| Study style (12) | Theory or practice | 5 | Same 1, one step apart 0.5, further 0 |
| | Teaching format | 4 | Any chosen format used 1, otherwise 0 |
| | Class size | 3 | Same 1, one step apart 0.5, opposite 0 |
| Career (12) | Career goal | 4 | Program tagged with the goal 1, otherwise 0 |
| | Work preferences | 5 | Average over the answers for the main field: industry, work type, environment, analytical or creative, patient contact, work setting, business market |
| | Working abroad | 3 | Wanted: exchanges and international placements offered 1, otherwise 0. Not wanted or undecided: not counted |
| Cost (12) | Yearly cost | 8 | Within budget 1; up to 10% over 0.7; up to 25% over 0.4; more 0 |
| | Support | 4 | Share of the needed support that is available |
| Location (8) | Country | 4 | Chosen country 1, otherwise 0 |
| | City | 4 | Matches 1, otherwise 0 |
| Grades (8) | Grades | 8 | At or above the published level 1; slightly below 0.5; further below 0.2 |

These weights are a starting point, not a tested result. In version 1 all groups had the same
importance for every student; here question 11 changes that.

### Formula

- A part counts only if the student answered it **and** the program has the data.
- The groups chosen in question 11 have their points multiplied by 1.5.
- Score = 100 × (points earned) ÷ (points possible), using only the parts that count.
- Coverage = parts that count ÷ parts the student answered, shown as "Based on 10 of 14 criteria".
- A program with less than half of its points known goes to a separate list, "Not enough
  information yet", with its missing data named. It is not ranked against the others.
- Equal scores: higher coverage first, then the lower program ID.

### Example (invented program)

The student chose cost and location in question 11, rated none of this program's courses and does
not want to combine fields.

| Part | Score | Points |
| --- | --- | --- |
| Field and specialization | 1 | 20 of 20 |
| Subjects | 0.5 | 4 of 8 |
| Activities | 1 | 6 of 6 |
| Theory or practice | 1 | 5 of 5 |
| Career goal | 1 | 4 of 4 |
| Work preferences | 0.5 | 2.5 of 5 |
| Yearly cost, × 1.5 | 1 | 12 of 12 |
| Country, × 1.5 | 1 | 6 of 6 |
| City, × 1.5 | 0 | 0 of 6 |
| Grades, slightly below | 0.5 | 4 of 8 |

Teaching format, class size, working abroad and support are unknown for this program. Result:
63.5 of 80 points, a score of **79**, based on 10 of 14 criteria.

### Filters

Always: degree, and teaching language with the required level. Only if marked as a deal-breaker:

- over the yearly budget
- outside the chosen countries
- needs an entrance exam
- no dorm

A program is hidden only when the data shows that it breaks the rule. If the data is unknown, the
program stays with a notice. If nothing is left, the results name the filter responsible and let
the student choose what to relax.

## Data to collect for each program

Every value needs its source link, a short excerpt, the retrieval date, the academic year and
whom it applies to. Values that are not published stay unknown.

| Data | Used by |
| --- | --- |
| Field, degree, length, teaching language and required level | Filters, field |
| Course list with year and credits | Courses, subjects |
| Required and important school subjects | Subjects |
| Theory and practical hours, teaching formats, class size | Study style |
| Internships, exchanges, international placements | Career |
| Tuition by fee status, scholarships, state-funded places, dorms | Cost, filters |
| City, country, city population, living costs by city (separate source) | Cost, location |
| Rent, deposit, meal plan, fees, transport, local taxes, visa, insurance: full list in [cost data and estimates](../applications/cost-data-and-estimates.md) | Cost calculator; estimates **not in the score** |
| Published grade level by diploma type, entrance exam | Grades, filters |
| Required documents by applicant type, deadlines | Checklist and calendar, **not the score** |

Activities, industries, work types, career goals and similar are **tags set by us**, not facts
from a university. They follow a written guide, are reviewed by a person and are stored
separately from official facts.

## Versions and going back

- Each version has its own question definitions and scoring code. Version 1 is not edited into
  version 2.
- `QUIZ_VERSION` (1 or 2, default 2 since decision 0020) decides which quiz new students get. Returning to version 1
  needs only this setting and a restart.
- The questions response states the version, and the signed quiz profile token carries it, so a
  student who started one version finishes it even if the setting changes.
- Saved results store the version. Results without one are version 1. Each result is explained,
  compared and shown with its own version's rules; scores of different versions are not compared.
- The catalog keeps the version 1 `field` value next to the new one, because the fields are split.
  Without this, version 1 would stop finding programs.
- Version 1 code and tests stay until the owner decides to remove them.

## Privacy

- Every new personal question is optional. Diploma grade, budget and citizenship group are never
  sent to an LLM provider without a separate decision.
- No exact address, birth date, school name, family background, health or personality questions.
- Answers never appear in URLs, logs or analytics.

## Order of work

1. **QUIZ-V2-1:** version setting, version in the token and saved results. Version 1 unchanged.
2. **QUIZ-V2-2:** shared contract, question definitions in both languages, synthetic catalog data
   for the new fields.
3. **QUIZ-V2-3:** scoring, coverage, filters and explanations.
4. **QUIZ-V2-4:** quiz and results pages, in English and Romanian, also on mobile and by keyboard.
5. **QUIZ-V2-5:** comparison page, PDF and Excel for the new parts. Depends on pull request 39,
   which uses the nine parts of version 1.
6. Switch the default to 2 after the owner has tried it.

Each task follows the test-first workflow in `CLAUDE.md`.

## How we will know it is better

- Changing an answer changes the top 5 for at least some synthetic profiles. A question that never
  does needs better data or a different score.
- Contrasting synthetic profiles get the results a school counsellor would expect.
- Completion rate, drop-off question and time, measured without storing answers.
- "Was this helpful?" compared between versions.

## Later services, not part of this design

- Document checklist for each program and applicant type
- Deadline calendar with reminders, using the same scraped deadlines
- CV and motivation letter training, help with asking for recommendation letters, document review

## Decisions

Approved by the owner on 2026-12-24:

1. **Weights:** the table above is the starting point. It still has to be tested.
2. **"Safety, target, reach" labels:** version 2 replaces them with "meets the published level",
   "slightly below" and "unknown", because they can read as admission predictions. Version 1
   keeps them.
3. **Length:** the quick quiz grows from 8 to 11 questions.
4. **Citizenship group:** asked as an optional question, because fees and documents can depend
   on it. It never affects the score directly.
