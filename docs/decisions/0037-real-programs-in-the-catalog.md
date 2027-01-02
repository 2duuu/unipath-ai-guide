# 0037: Real programs in the catalog

Status: accepted by the owner on 2026-12-31, for the first version in [the roadmap](../roadmap.md). Built on 2026-12-31. The owner's review of the labels is still open.
Extended on 2027-01-02 by [0042](0042-recommendation-data-of-real-programs.md): more tags, our readings with their source, and courses.

## Problem

The catalog holds 89 Romanian universities and 37 programs with invented values. The first version is for students who want to
study in English in the Netherlands or Germany, and may show only facts that a university published.
The trial of 2026-12-31 also showed that the catalog cannot hold some real facts: several deadlines and start dates for one
program, lengths such as 3.5 years, and the Romanian Bac profiles a program accepts.

## Decision

1. **The invented catalog becomes a test catalog.** It moves to the backend's tests, with its IDs and the "Test Monolingual
   University", so existing tests and journeys keep working. The website never loads it. Nothing in it is deleted.
2. **The website's catalog is built from a file that people can review**, `backend/data/real_programs.json`, by a script that
   always gives the same result. `catalog.db` is not edited by hand.
3. **New IDs start at 1000** for universities and programs, so an old saved result or application never points to a different
   program. What a student saved about an invented program stays as it was and opens. The explanation of a saved result already says
   that a university is no longer in the catalog; there is no new text.
4. **Every fact has its source**: value, page, words on the page, date read, academic year and whom it applies to. The build
   stops if one is missing. An unknown fact is left out of the file and shown as unknown.
5. **Our own tags stay separate** (`basis` = `editorial`): the field and the specializations of each program, set from its page and
   reviewed by the owner. The school subjects, the activities and the fields it combines are our reading of the same page, because without them
   most students would get no score (see "Scoring"). They are never shown as facts. Other quiz tags stay unknown until someone reads the course list.
6. **Facts are shown with a link to the official page and the date they were read.** For a deadline the site also says
   "Check the date on the university's page before you apply."

## New facts

They are stored in `program_details`, next to the existing `tuition_eur` (`eu_eea`, `swiss`, `other`) and `language_level`.

| Name | Value | Shown |
| --- | --- | --- |
| `application_deadlines` | A list, see "Details for the build" | Program facts, comparison, and as a suggestion when the student adds an application; the student confirms it |
| `length_semesters` | A whole number | Instead of `duration_years` when it is known |
| `semester_fee_eur` | An amount and what it includes | Costs, apart from tuition |
| `places` | The number of places, or only that they are limited | Program facts |
| `bac_profiles` | The accepted Romanian Bac profiles and the page's words | Program facts. It is never a filter or a chance of admission |
| `extra_language` | Another language that is required, such as German, with its level | Program facts, clearly visible |

A deadline without a year on the page is shown without a year. We never add one.

## Details for the build

**Which catalog is loaded.** The API reads `backend/data/catalog.db`. The setting `CATALOG_FILE` names another file, for tests only: with
`APP_ENV=production` a non-empty value stops the start, and so does a file that is missing or not a catalog. The test catalog is
`backend/tests/data/test_catalog.db`, an exact copy of the catalog before this change. The journeys use it, except one that uses the
website's catalog without invented values.

**The build.** `python -m scripts.build_catalog` (from `backend/`) reads `data/real_programs.json` and writes `data/catalog.db`.
In code: `build_catalog(source: Path, target: Path) -> None`; it raises `ValueError` with the program and the fact in the message,
and leaves an existing target as it was. The file:

```json
{
  "universities": [{"id": 1000, "name": "...", "country": "Netherlands", "city": "...", "website": "https://...", "type": "public"}],
  "programs": [{
    "id": 1000, "university_id": 1000, "name": "...", "degree_level": "bachelor", "field": "stem",
    "facts": {"tuition_eur": {"value": {"eu_eea": 2771}, "source_url": "https://...", "excerpt": "...", "retrieved_at": "2026-12-31", "academic_year": "2027-2028"}},
    "tags": {"quiz_field": "engineering", "specializations": ["aerospace_transport"]}
  }]
}
```

- `type` of a university is optional. `field` is the group of the page `/universities` (`stem`, `business`, ...).
- Every program needs the fact `teaching_language`, whose value also goes to `programs.language`. Every fact needs all five keys with a value,
  an `http(s)` address and a real date. `academic_year` is the year the page names; if it names none, the year in which it was read. A program name may appear once per university. Unknown keys are refused at every level.
- Facts are stored with `basis` = `official`, tags with `editorial`. `duration_years` is stored only if `length_semesters` is even.
- A tag cannot be written as a fact, nor a fact as a tag. Tags are only `quiz_field`, `specializations`, `subjects`, `activities` and `combines`, in
  the forms of 0017; the first two are required.

**The values**, checked by the build and again when they are read, like the others in 0017:

| Name | Form |
| --- | --- |
| `teaching_language` | A language name that the quiz knows, such as `English` |
| `program_page` | The address of the program's page. It replaces the university's website as the official link in a comparison |
| `city` | The city where the program is taught, if it is not the university's. The quiz, the results and the comparison use it |
| `application_deadlines` | 1 to 6 entries: `start` (`september`, `february`), `who` (`eu_eea`, `other`, `everyone`), `round` (`early`, `regular`), and either `date` (`2027-05-01`, only if the page states the year) or `month_day` (`05-01`). Optional: `opens`, in the same form as the entry's date, and `if` = `housing`, for a date only for students who want housing from the university |
| `length_semesters` | 1 to 14 |
| `semester_fee_eur` | `{"amount": 365.10, "includes_ticket": true}`; `includes_ticket` is optional and means public transport |
| `places` | `{"count": 500, "selection": true}`; both optional, `{}` means only that places are limited |
| `bac_profiles` | `{"accepted": ["real", "uman"], "theoretical_only": true}`; the second is optional |
| `extra_language` | `{"language": "de", "level": "A2"}`; `level` is optional |

**In the API.** The facts of version 2's comparison get `application_deadlines`, `semester_fee_eur`, `places`, `bac_profiles` and `extra_language`
with these values, in the form of the other facts. `duration_years` is `length_semesters` / 2 with its source when it is known, so it
can be 3.5, also in the results. Each program in the results and in `GET /api/universities` gets `application_deadlines` (the list,
or `null`), and in the comparison it is a fact.

**On the page, in the PDF and in the Excel file** the five facts are in the list of facts, after the tuition. An unknown one says "Unknown".

| Value | English | Romanian |
| --- | --- | --- |
| Deadline with a year | 1 May 2027 (EU and EEA students) | 1 mai 2027 (studenți din UE și SEE) |
| Without a year | 1 May, year not stated (EU and EEA students) | 1 mai, anul nu este precizat (studenți din UE și SEE) |
| Start in February | February start: 1 November, ... | Început în februarie: 1 noiembrie, ... |
| For housing | If you want university housing: 1 April 2027 ... | Dacă vrei cazare de la universitate: 1 aprilie 2027 ... |
| Early round | Early round: ... | Runda timpurie: ... |
| With an opening day | 15 May to 15 July, ... | 15 mai - 15 iulie, ... |

Several deadlines are separated by "; ". The list of facts also says "Check the date on the university's page before you apply." /
"Verifică data pe pagina universității înainte să aplici." when a deadline is known.

**Countries** are shown in the page's language wherever the site shows a program's or university's place ("Țările de Jos", "Germania", "România").
A result saved before this change has none of the new facts; they count as unknown. A saved snapshot may have up to 1,500,000 characters.

**"Track deadline"** ([0023](0023-track-deadline.md)) lists the known deadlines in its dialog, with that sentence, instead of the sentence that we have none.
The date field is filled in only if exactly one deadline of the regular round, for the September start, for EU and EEA students or
everyone and without `if`, has a year, and the date is not over. The student can change or empty it. Without known deadlines the dialog stays as it was.

## What the first version contains

Programs that are taught fully in English, from the list collected on 2026-12-31. A program goes in when its page, teaching
language, tuition for EU students and deadline are known, or when the missing one is clearly shown as unknown.

The file has 92 programs at 8 universities, with teaching language and yearly living costs for all of them. Unknown and shown so: the
deadline of 6 programs, the EU tuition of 3, the length of 4, and the tuition for students from outside the EU for most programs in Amsterdam and Munich.
Deadlines are those for EU and EEA students. A program whose page has a different deadline for each part (the dual degree in Rotterdam) has an unknown one.
`selection` is given only when the page speaks of a selection, not for a lottery. The list had one program that no longer takes new students (Management and Technology in
Heilbronn); its successor, Management and Data Science, is in the catalog instead.

Before the first version opens, every deadline and tuition amount is compared with its page again. After that, at least before
each application season.

## Scoring

A program gets a score only if we know at least half of the points a student's answers ask for (0017). With only the field and the country,
a student who answers the whole quick quiz gets no score at all. So each program also needs `living_costs_eur`, from an official page of its
university or city, and our tags for subjects, activities and combined fields. `living_costs_eur` is the middle of the range when the page gives
one, for 12 months; the excerpt shows the page's own words. `city_population` is added when an official source is readable.

Acceptance: in the website's catalog, a student who answers every question of the quick quiz gets a score for every program that has
these facts, and so does one who answers the full quiz with a budget.


The scoring version and weights do not change. Programs with few known facts are not pushed down for it, as in
[0017](0017-quiz-v2-questions-and-scoring.md). With only two countries, questions about Romania or a home country can leave no
match; the existing "no results" explanation must name that reason.

## Acceptance checks

- The build refuses a fact without a source, an unknown field name, a duplicate ID and an ID under 1000.
- Two builds from the same file give the same catalog.
- The website's catalog has no program or university of the test catalog.
- A deadline without a year, a program with two start dates, a length of 7 semesters and unknown tuition are each shown correctly,
  in English and in Romanian, on the page, in the PDF and in the Excel file.
- A result saved with an invented program opens without an error.
- The full journeys pass with the website's real catalog as well.

## Decided by the owner

On 2026-12-31: the Romanian universities disappear from the website until Romania has real data. They have invented numbers next
to real names, so they cannot stay as they are. The real programs collected for the Netherlands and Germany take their place.
