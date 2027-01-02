# 0019: Comparison, PDF and Excel for quiz version 2

Status: accepted on 2026-12-24 (QUIZ-V2-5). The owner asked for the comparison to work with the new quiz.
Builds on 0013 to 0015 (comparison), 0017 (scoring) and 0018 (pages). Version 1 stays exactly as it is.

## Decisions

1. **Same page, same files, second schema.** The full quiz of version 2 returns comparison data with
   `schema_version` "2". The page, the PDF and the Excel file read the schema and show either.
   Saving in the account, the open tab, sign-in, packages and downloads (0013 to 0015) work unchanged for both.
2. **Programs without a score can be compared too.** Until the catalog has more real data most programs have
   none. They show "No score", never 0, have no rank, and are never the "best match".
3. **The parts come from the score itself.** What matches and what does not follow from the same rule as on
   the results page (0018), so the two cannot disagree.
4. **Facts come from the same data as the score** and say where they come from: verified, not verified, or
   invented for trying the quiz. Invented values are marked on the page and in both files.
5. **The quick quiz recommends universities, so these can be compared** with the universities tab that
   exists. It has no score for a university: the score on the quick results belongs to one of its programs.

## Response of the full quiz

`POST /api/submit/extended` with version 2 keeps its keys. `comparison` and `snapshot` are no longer `null`.
The quick quiz still returns `null` for both.

```json
{
  "schema_version": "2",
  "scoring_version": "quiz-v2-1",
  "total": 21,
  "total_unranked": 16,
  "in_file": { "ranked": 21, "unranked": 10 },
  "programs": ["one entry per program in matches, then one per program in unranked, same order"]
}
```

- `total` and `total_unranked` equal `total.ranked` and `total.unranked` of the response.
- `in_file` says how many programs the snapshot, and so the Excel file, holds: the first 100 ranked ones and
  the unranked ones that the response shows (at most 10).
- Without any program: `total` 0, `programs` `[]`, and `snapshot` still present.
- `snapshot` is signed as in version 1 and holds the same keys, with all programs of `in_file`. It has no
  answers, profile ID or account ID.

**Each program**

```json
{
  "rank": 2, "program_id": 14, "program_name": "Computer Science",
  "university_id": 30, "university_name": "...", "field": "computing_it",
  "match_score": 71.4, "coverage": { "known": 9, "answered": 12 },
  "components": ["all 16 parts, equal to those of the same program in matches or unranked"],
  "grades": "meets", "notices": ["assumed_eu_fee"], "sample_data": false,
  "facts": { "city": { "value": "Iasi", "status": "not_verified", "source_url": null, "retrieved_at": null, "academic_year": null } },
  "official_url": "https://..."
}
```

`rank`, `match_score`, `field`, `coverage`, `components`, `grades`, `notices` and `sample_data` equal those in the
results. `rank` and `match_score` are `null` without a score. `official_url` is as in version 1.
There are no `strengths` and `weaknesses`.

**Facts**, always all 14 keys, in this order, each with the five keys above:

| Key | Value |
| --- | --- |
| `city`, `degree_level`, `duration_years`, `teaching_language`, `ownership` (last) | as in version 1 |
| `language_level` | `B1` to `C2` |
| `tuition_annual_eur` | the `tuition_eur` amount for the student's citizenship, as in the score; EU and EEA if not answered |
| `living_costs_annual_eur` | `living_costs_eur` |
| `entrance_exam`, `state_funded`, `scholarship`, `dorm` | `true` or `false` |
| `theory_practice`, `class_size` | option ID |

The order is: `city`, `degree_level`, `duration_years`, `teaching_language`, `language_level`,
`tuition_annual_eur`, `living_costs_annual_eur`, `entrance_exam`, `state_funded`, `scholarship`, `dorm`,
`theory_practice`, `class_size`, `ownership`.

| `status` | When |
| --- | --- |
| `unknown` | no valid value; `value` is `null` |
| `verified` | from a `program_details` row with basis `official` that has an `http(s)` source URL, a retrieval date and an academic year. Only then, and for `our_reading`, are `source_url`, `retrieved_at` and `academic_year` filled |
| `our_reading` | since [0042](0042-recommendation-data-of-real-programs.md): the same with basis `editorial`. The source fields are filled too |
| `not_verified` | any other catalog value, also the fallback for `theory_practice` |
| `sample` | an invented value (`QUIZ_SAMPLE_DATA`) |

From `program_details`, `0` and `false` are values: a fee of 0 is known. For the five version 1 facts, blank
and 0 are unknown, as before.

**Export** (`POST /api/exports/comparison`): the request, statuses and headers do not change. For a version 2
snapshot the 200 body is `schema_version`, `scoring_version`, `format`, `total`, `total_unranked`,
`in_file` and `programs`. `pdf` accepts unranked programs too.

**Latest results** (`/api/quiz/latest-results`): snapshots of both schemas are saved and loaded. `comparison` is
again what the full quiz returned. Any other `schema_version` still loads as nothing.

## Pages

**Quick quiz results:** each university, ranked or not, has the button "Add to comparison: {university}", as on
the universities list, with the same limit message and status, and below the results the link "Compare
universities ({n} of 3)" to `/compare?tab=universities`. "Start over" on version 2's results also clears the chosen
universities, because the results offered them.

**Full quiz results:** each program, ranked or not, has "Add to comparison: {program}, {university}" and the page
has the link "Compare programs ({n} of 3)", the limit message and the status, as in version 1.

**`/compare`, programs tab**, with a version 2 comparison. Everything not listed is as in version 1.

| Element | English | Romanian |
| --- | --- | --- |
| Meaning of the index | The index (0 to 100) shows how well a program matches your answers. It counts only what we know about the program. | Indicele (de la 0 la 100) arată cât de bine se potrivește un program cu răspunsurile tale. Ia în calcul doar ce știm despre program. |
| Index without a score | No score | Fără scor |
| Place without a score | Not ranked | Neclasat |
| Instead of the closeness then | We know too little about this program to give it a score. This says nothing about how good it is. | Știm prea puține despre acest program ca să îi dăm un scor. Asta nu spune nimic despre cât de bun este. |
| Part without data | Unknown | Necunoscut |
| Part that was not asked for this program | Not asked | Neîntrebat |
| Status of an invented fact | Invented value | Valoare inventată |
| Yes, no | Yes, No | Da, Nu |

- "Based on {known} of {answered} criteria" is shown under the index (text of 0018), or 0018's text for no answers.
  With no answers, the sentence "We know too little about this program..." is left out, because the program's data is not the reason.
- **Breakdown:** each part that was asked for at least one program in the comparison data, in the contract's order, with the
  names of 0018 and "{points} / {maximum}", both with at most one decimal, for example "5.6 / 8", "10 / 12". An unknown part
  has an empty bar and never shows 0. Parts asked for no program are left out.
- **"What matches", "What does not match" and "What we don't know"** replace strong and weak points, with the
  rule and names of 0018. An empty list says "None".
- **"Good to know" / "Bine de știut"** lists the grades sentence and the notices with the texts of 0018. It is left out if there are none.
- **Facts:** all 14 with their status. A verified one also names its academic year and links to its source:
  "Source" / "Sursă", opening in a new tab.
- The note under the facts also says: "The tuition is the fee for the citizenship you gave, or for EU and EEA citizens if you gave none." /
  "Taxa este cea pentru cetățenia pe care ai indicat-o sau, dacă nu ai indicat niciuna, cea pentru cetățenii UE și SEE." The PDF's
  first page and Excel's "About this file" say it too.
- With an invented value in any listed program, 0018's notice ("Some values on this page are invented...") is above the
  slots, and each such program has the tag "Contains invented values".
- Under the downloads: "The Excel file has {n} programs from your results." / "Fișierul Excel conține {n} programe din
  rezultatele tale." with n = both counts of `in_file` added. The noun follows the number ("1 program", "31 de programe").
- The picker lists ranked programs by rank, then the others.

**`/compare`, universities tab**, "Your matches" with a version 2 comparison: counts ranked and unranked programs. The
best match is the best ranked one. If none is ranked: "None of them has a score yet." / "Niciunul nu are încă un scor."
Fields use the quiz's own names; an unknown field is left out.

## Files

Order, language, layout, file names and the first page are as in version 1 (COMPARE-4 to 7), with these differences:

- **Both:** programs without a score say "No score" and "Not ranked" (the PDF's first page may use "–" for the
  index). They come after ranked ones: a university with only such programs is last. No 0 stands for
  something unknown, and no text speaks of middle values. If a program in the file has an invented value, the file says so
  ("Some values in this file are invented, so that the quiz can be tried out. Do not use it for a real decision." /
  "Unele valori din acest fișier sunt inventate, ca testul să poată fi încercat. Nu îl folosi pentru o decizie reală.") on the
  PDF's first page and in Excel's "About this file", and each such program has the tag.
- **PDF:** each program's page has the coverage, breakdown, three lists, "Good to know" and all 14 facts as on `/compare`.
- **Excel, "Programs":** rank, program, index, university, "Known criteria" / "Criterii cunoscute" ("9 of 12"), the 14 facts, one column
  per part shown (with its maximum), the three lists, "Good to know" and the website. The index and points are numbers, a missing one
  is text. Yes and no are words.
- **Excel, best match:** among the compared programs if at least two of them are ranked, otherwise the best ranked one in
  the file. Without a ranked program nothing is marked.
- **Excel, "Facts and sources":** one row per program and fact, with its status, year, date and source.

## Privacy

The comparison holds no answers, but like a version 1 comparison it says something about the student: the grades
sentence, and the fee for their citizenship. It is treated as in 0015: never logged, never in URLs, deleted with
one button.

## Limitations

- Without `QUIZ_SAMPLE_DATA` and before scraping, most facts are unknown and few programs have a score.
- A verified fact can be from a past academic year. The year is always next to it.
- A program that is neither shown nor among the first 100 is not in the files.
