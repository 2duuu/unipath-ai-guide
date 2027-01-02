# 0017: Quiz version 2, questions and scoring

Status: accepted (design approved by the owner on 2026-12-24). Tasks QUIZ-V2-2 (questions, answers
and program data) and QUIZ-V2-3 (scoring). Reasons and weights: [`quiz-v2-design.md`](../quiz/quiz-v2-design.md).
This document is the exact contract. Version 1 does not change in any way.

## Choices made while writing the contract

- **The quick quiz recommends universities and the full quiz programs** (owner's decision,
  2026-12-24). Both use the same scoring: a university is ranked by its best matching program, so
  the two quizzes cannot contradict each other. See "Universities in the quick quiz".
- **"Close to home" is answered with "specific cities".** A distance needs coordinates that the
  catalog does not have.
- **Grades are compared only within the same diploma.** We have no official conversion between
  diplomas, so none is invented.
- **"More than €25,000" and "no limit"** are one answer, because they have the same effect.
- **Comparison page, PDF and Excel**: `docs/decisions/0019-quiz-v2-comparison.md`.

## Question format

Questions have the version 1 keys (`id`, `question`, `type`, `field`, `options`, `labels`,
`descriptions`, `max_selections`), in English and Romanian, and also:

- `optional`: always `true`. Every question can be skipped.
- `exclusive`: options that cannot be combined with others, for example "anywhere".

`type` is `choice`, `multiple_choice`, `text`, or one of the new ones:

| `type` | Extra keys | Answer |
| --- | --- | --- |
| `fields` | `max_selections` | `{"options": ["computing_it", "engineering"], "main": "computing_it"}` |
| `grades` | `ranges`: for each diploma, range IDs from best to lowest, with `range_labels` | `{"diploma": "ro_bac", "range": "9_9.49"}` |
| `languages` | `levels` | `[{"language": "en", "level": "B2"}]` |
| `place` | `cities`: names in the catalog that have programs | `{"kind": "big_city"}` or `{"kind": "cities", "cities": ["Iasi"]}` |

**Not answered** is a missing question, `null`, an empty list, or the option `not_sure`, which every
`choice` and `multiple_choice` question has and which is exclusive.

**Invalid answers.** An unknown question ID, unknown option, too many options, repeated option, an
exclusive option with others, a `main` that is not among `options`, or the wrong shape is a 422 that
names the question ID, never the answer. Nothing is stored. A malformed request, in either
version, gets FastAPI's 422 without the values it sent. With one field, `main` may be missing;
with several it is required. Version 1 keeps ignoring invalid answers.

**Details**

- `not_sure` is the last option. Course ratings have no `not_sure`: a skipped rating is left out.
- `range_labels` is grouped by diploma, then by range ID. A missing `range` is a 422, except for
  `other`, where a given one is.
- A question of the other quiz, or of another main field, is an unknown question ID (422). So is a
  rating of a course that is not in the catalog.
- The same question twice is a 422. So are `cities` with a `kind` other than `cities`.
- Text is trimmed. Empty text, `fields` without options and `cities` without cities are not answered.

## Quick quiz, in this order

| ID | Type | Options |
| --- | --- | --- |
| `degree` | choice | `bachelor`, `master`, `doctorate` |
| `fields` | fields, max 3 | `computing_it`, `natural_sciences_math`, `engineering`, `architecture_construction`, `agriculture_veterinary`, `health_medicine`, `business_economics`, `social_sciences`, `law`, `education`, `humanities_languages`, `arts_design`, `other` |
| `subjects` | multiple_choice, max 3 | `mathematics`, `physics`, `chemistry`, `biology`, `computer_science`, `native_language`, `foreign_languages`, `history`, `geography`, `economics`, `philosophy_social`, `art`, `music`, `sport`, `technology` |
| `activities` | multiple_choice, max 3 | `building_repairing`, `solving_problems`, `experimenting`, `working_with_data`, `helping_caring`, `teaching_explaining`, `persuading_leading`, `organising_planning`, `writing`, `designing_creating`, `outdoors_nature` |
| `career_goal` | choice | `research_academia`, `industry`, `entrepreneurship`, `public_sector` |
| `study_preference` | choice | `mostly_theory`, `mix`, `applied_projects`, `laboratory` |
| `grades` | grades | `ro_bac`: `9.5_10`, `9_9.49`, `8_8.99`, `7_7.99`, `6_6.99`. `de_abitur`: `1.0_1.4`, `1.5_1.9`, `2.0_2.4`, `2.5_2.9`, `3.0_4.0`. `ib`: `40_45`, `35_39`, `30_34`, `24_29`. `uk_a_levels`: `a_star_aa_up`, `aaa_aab`, `abb_bbb`, `bbc_ccc`, `below_ccc`. `other`: no ranges, so `range` is missing |
| `budget` | choice | `up_to_5000`, `up_to_10000`, `up_to_15000`, `up_to_25000`, `no_limit` |
| `countries` | multiple_choice, no maximum | ISO codes of the 27 EU countries, `IS`, `LI`, `NO`, `CH`, `GB`; exclusive: `anywhere` |
| `languages` | languages, max 5 | `en`, `ro`, `de`, `fr`, `hu`, `es`, `it`, `nl`; levels `B1`, `B2`, `C1`, `C2`, `native` |
| `priorities` | multiple_choice, max 2 | `interests`, `study_style`, `career`, `cost`, `location` |

## Full quiz

For everyone, in this order; the questions for the main field come after `study_abroad_work`:

| ID | Type | Options |
| --- | --- | --- |
| `teaching_formats` | multiple_choice, max 2 | the options of version 1's `teaching_format`, and `laboratory` |
| `class_size` | choice | `small`, `medium`, `large`; no preference is `not_sure` |
| `study_abroad_work` | choice | `yes_abroad`, `maybe`, `no_home` |
| `combine_fields` | multiple_choice, max 2 | `with_business`, `with_technology`, `with_sciences`, `with_humanities_social`; exclusive: `no` |
| `place` | place | kinds `big_city`, `medium_city`, `small_town`, `cities`, `no_preference` |
| `support` | multiple_choice | `state_funded`, `scholarship`, `dorm`; exclusive: `none` |
| `deal_breakers` | multiple_choice | `over_budget`, `other_country`, `entrance_exam`, `no_dorm`; exclusive: `none` |
| `citizenship` | choice | `eu_eea`, `swiss`, `other` |

For the main field:

| Main field | Questions |
| --- | --- |
| `computing_it` | `specialization`, `work_type`, `industries` |
| `engineering` | `specialization`, `work_type`, `industries` |
| `natural_sciences_math` | `specialization`, `theory_practice` |
| `business_economics` | `specialization`, `environment`, `analytical_creative`, `market` |
| `health_medicine` | `specialization`, `patient_contact`, `work_setting` |
| `social_sciences`, `humanities_languages`, `arts_design` | `specialization`, `analytical_creative`, `work_setting` |
| `law`, `education`, `architecture_construction`, `agriculture_veterinary` | `specialization`, `work_setting` |
| `other`, or fields not answered | `interest_text` (text, up to 200 characters; stored, never scored) |

| ID | Type | Options |
| --- | --- | --- |
| `specialization` | choice | below, by field |
| `work_type` | choice | version 1's `eng_work_type` options |
| `industries` | multiple_choice, max 2 | version 1's `eng_industry` options without `undecided`, and `finance_insurance`, `public_services` |
| `theory_practice` | choice | version 1's `stem_theory_practice` options |
| `environment` | choice | version 1's `bus_environment` options |
| `analytical_creative` | choice | version 1's `bus_work_style` options |
| `market` | choice | `global`, `regional`, `local` |
| `patient_contact` | choice | `high`, `moderate`, `low`, `variable` |
| `work_setting` | choice | `office`, `laboratory`, `field_outdoors`, `with_people`, `studio_workshop` |

Specializations: `computing_it` `software`, `ai_data`, `cybersecurity`, `networks_cloud_iot`,
`information_systems`; `engineering` `mechanical`, `electrical_electronics`, `chemical_materials`,
`aerospace_transport`, `industrial`, `energy_environment`; `natural_sciences_math`
`mathematics_statistics`, `physics`, `chemistry`, `biology`, `earth_environment`;
`business_economics` `finance_banking`, `marketing`, `management`, `entrepreneurship`,
`international_business`, `tourism_hospitality`, `economics`; `health_medicine` `medicine`,
`dental_medicine`, `pharmacy`, `nursing_care`, `biomedical_research`, `public_health`;
`social_sciences` `psychology`, `sociology`, `political_science`, `anthropology`,
`international_relations`; `humanities_languages` `literature_languages`, `history_philosophy`,
`cultural_studies`, `communication_media`; `arts_design` `visual_arts`, `design`, `music`,
`theatre_film_dance`; `law` `general_law`, `european_international_law`, `public_administration`;
`education` `primary_preschool`, `subject_teaching`, `special_education`; `architecture_construction`
`architecture`, `urban_planning`, `civil_engineering`, `interior_design`; `agriculture_veterinary`
`agriculture`, `veterinary_medicine`, `food_science`, `forestry`.

**Course ratings** come last: up to 6, two from each of the 3 best programs so far, with version 1's
IDs, options and rules, but the question names only the course and not the program or university. A course with the name of
one already asked is replaced by the program's next one, because it would look like a repetition.

## Program data

A new catalog table `program_details` holds one value per row: `program_id`, `name`, `value` (JSON),
`basis` (`official` or `editorial`; a row with any other basis is ignored), `source_url`, `excerpt`, `retrieved_at`,
`academic_year`. One row per program and name. **No row means unknown.** Existing tables stay as they
are, so version 1 keeps working. `python -m scripts.build_catalog` writes them
from the reviewed file ([0037](0037-real-programs-in-the-catalog.md), which also adds more names).

| `name` | `value` | `basis` when real |
| --- | --- | --- |
| `quiz_field` | one `fields` option | editorial |
| `specializations`, `activities`, `career_goals`, `combines`, `industries`, `work_types`, `environments`, `markets`, `work_settings` | list of option IDs | editorial |
| `analytical_creative`, `patient_contact` | one option ID | editorial |
| `subjects` | list of `subjects` options | official, or editorial since 0037 |
| `theory_practice` | one `theory_practice` option | official, or editorial since 0042 |
| `teaching_formats` | list of `teaching_formats` options | official, or editorial since 0042 |
| `class_size` | `small`, `medium`, `large` | official, or editorial since 0042 |
| `international_placements`, `entrance_exam`, `state_funded`, `scholarship`, `dorm` | true or false | official |
| `tuition_eur` | `{"eu_eea": 1000, "swiss": 2000, "other": 3000}`, any may be missing | official |
| `living_costs_eur` | yearly amount | official |
| `city_population` | number | official |
| `language_level` | `B1` to `C2` | official |
| `published_level` | `{"ro_bac": "8_8.99"}`: the range that holds the published level | official |

A value of the wrong form counts as unknown as a whole, also a list with one unknown option, and is
logged by program ID and name. A sample value does not replace it. An empty list is a known "none".

From the existing tables: `programs.language` may name several languages, separated by commas.
Country and language names are translated to codes with a fixed list, and a name that is not in it is
unknown. Degrees are compared without letter case, and `phd` is `doctorate`.

- **Editorial tags** are classified by us and are in the tracked catalog. Those of the 37 invented programs are in the test
  catalog; those of the real programs are in `backend/data/real_programs.json` (0037).
- **Sample data** for everything else is invented, for trying the quiz before scraping. It is in
  `backend/data/sample_program_details.json`, is never in the catalog file, and is used only with
  `QUIZ_SAMPLE_DATA=true`. The backend does not start with that setting when `APP_ENV=production`.
  A real value always wins over a sample one. Every program that has a sample value has `sample_data: true`.
  `true` is read without letter case and surrounding spaces; empty and `false` mean off, and any other
  value, or a missing file, stops the start.
- `theory_practice` falls back to the catalog's `theory_practice_balance`. No other old column is used,
  because nothing says where their values come from.

## Scoring (`scoring_version` "quiz-v2-1")

Every part gives a score from 0 to 1, or does not count, because the student did not answer or the
answer makes it irrelevant (**not asked**), or because the program has no data (**unknown**).

| Part (points), group | Score |
| --- | --- |
| `field` (20), interests | 1 if in the main field and its `specializations` hold the student's; otherwise 0.8 in the main field, 0.6 in another chosen one |
| `courses` (10), interests | version 1's rule for rated courses. Programs without a rated course: not asked |
| `subjects` (8), interests | share of the student's subjects that the program lists |
| `activities` (6), interests | share of the student's activities that the program is tagged with |
| `combine_fields` (4), interests | share of the wanted combinations; `no`: not asked |
| `theory_practice` (5), study_style | the detailed answer if given: same 1, one step apart 0.5, further 0. Otherwise `study_preference`, below |
| `teaching_formats` (4), study_style | 1 if any chosen format is used, otherwise 0 |
| `class_size` (3), study_style | same 1, one step apart 0.5, opposite 0 |
| `career_goal` (4), career | 1 if tagged, otherwise 0 |
| `work_preferences` (5), career | average over the answered questions for the main field that the program has data for: lists 1 if any option is shared, otherwise 0; `analytical_creative` same 1, one step 0.5, further 0; `patient_contact` same 1, otherwise 0; the answer `variable`: not asked |
| `work_abroad` (3), career | `yes_abroad`: 1 with international placements, otherwise 0. Other answers: not asked |
| `cost` (8), cost | tuition plus living costs: within the budget 1, up to 10% over 0.7, up to 25% over 0.4, more 0. `no_limit`: not asked. Unknown unless both amounts are known |
| `support` (4), cost | share of the needed support that is available, among the kinds with data; `none`: not asked |
| `country` (4), location | 1 in a chosen country, otherwise 0; `anywhere`: not asked |
| `city` (4), location | `cities`: 1 in one of them, otherwise 0. Other kinds: 1 if the population fits (small town under 100,000, big city from 500,000), otherwise 0; `no_preference`: not asked |
| `grades` (8), grades | same diploma only: the published range or a better one 1, one range lower 0.5, further 0.2. Diploma `other`: not asked |

`study_preference`: `mostly_theory` 1 for pure or mostly theory, 0.5 for balanced, otherwise 0; `mix`
1 for balanced, 0.5 for mostly theory or applied science, otherwise 0; `applied_projects` 1 for
applied science or industry applications, 0.5 for balanced, otherwise 0; `laboratory` 1 if
`teaching_formats` holds `laboratory`, otherwise 0, and unknown without that data.

Tuition is the student's citizenship group's; without an answer, the EU/EEA amount, with the notice
`assumed_eu_fee`.

For course questions, the best programs so far are the ranked ones, then the unranked ones.

**Total.** The groups in `priorities` have their points multiplied by 1.5. The score is
100 × points earned ÷ points possible over the parts that count, not rounded.

**Coverage** is `known` (parts that count) and `answered` (those plus the unknown ones). A program
where the parts that count have less than half of the answered parts' points, without the multiplier,
is not ranked. If nothing was answered, no program is ranked.

**Order.** Score, then `known` divided by `answered`, then the lower program ID.

## Universities in the quick quiz

- All programs are filtered and scored as above, with the quick quiz's answers.
- A university's score, coverage, components, grades and notices are those of its best program: the
  first of its ranked programs in the order above. Universities are ordered like programs, with the
  university ID as the last criterion.
- A better best program is all that counts. The number of matching programs is shown, but does not
  change the score, so a large university has no advantage.
- A university whose remaining programs are all unranked is unranked, represented by the first of them.
- A university whose programs were all filtered out is not listed.
- A university without any program in the catalog cannot be compared. It is never listed as a bad
  match; the response only counts these universities.

**One name per city:** the catalog spells Bucharest in two ways ("Bucharest" and "Bucuresti"). Version 2
uses "Bucharest" for both, in the question's `cities` and in the scoring. `university_location` is
shown as stored.

## Filters

Only a known value removes a program; unknown ones stay, with a notice. The one exception is `fields`:
a program that we have not classified cannot be offered for a chosen field.

| Filter | Removes | Notice if unknown |
| --- | --- | --- |
| `degree` | another degree | `degree_unknown` |
| `fields` | a program whose `quiz_field` is not chosen, or that has none | |
| `languages` | a teaching language the student did not choose, or a required level above theirs | `language_level_unknown`, `language_unknown` |
| `over_budget` | a yearly cost above the budget | `cost_unknown` |
| `other_country` | a country that was not chosen | `country_unknown` |
| `entrance_exam` | a program with an entrance exam | `entrance_exam_unknown` |
| `no_dorm` | a program without a dorm | `dorm_unknown` |

The first three apply when answered, the others when chosen in `deal_breakers`; `over_budget` and
`other_country` do nothing, and give no notice, without a budget or countries, or with `no_limit` or
`anywhere`. `language_level_unknown` is not given to a student with C2 or native, nor with
`language_unknown`. A program taught in several languages stays
if one of them fits. If none fits but one is unknown, it stays with `language_unknown`.

## Responses

Both responses have `profile_id` and these keys. The quick quiz also returns `profile_token`.

```json
{
  "match_type": "university",
  "scoring_version": "quiz-v2-1",
  "matches": ["the best ranked universities (at most 5) or programs (at most 10)"],
  "unranked": ["up to 10 without enough information, by coverage, then ID"],
  "total": { "ranked": 12, "unranked": 3 },
  "without_programs": 80,
  "filtered": [{ "filter": "languages", "removed": 4, "only": 2 }],
  "comparison": null,
  "snapshot": null
}
```

The full quiz fills `comparison` and `snapshot`: `docs/decisions/0019-quiz-v2-comparison.md`.

`match_type` is `university` for `POST /api/submit/initial` and `program` for
`POST /api/submit/extended`. `total` counts universities or programs accordingly.
`without_programs` is the number of universities without any program in the catalog; the full quiz
does not return it. `filtered` counts programs in both.

`filtered` lists filters that removed something, in the table's order. `removed` counts every program
the filter would remove, and `only` those that no other filter removes, so the page can say what
relaxing one would bring back.

**Each university** (quick quiz): `university_id`, `university_name`, `university_location`,
`matching_programs` (how many of its programs passed the filters), `best_program` (`program_id`,
`program_name`, `degree_level`, `field`), and from that program `rank`, `match_score`, `coverage`,
`components`, `grades`, `notices` and `sample_data`, as described below. `rank` is the university's.

**Each program** (full quiz): `program_id`, `program_name`, `university_name`, `university_location`, `degree_level`,
`duration_years`, `language` (as stored), `field` (the `quiz_field`), `rank` and `match_score` (both `null` when
unranked), `coverage`, `components` (all 16 parts in the table's order: `id`, `group`, `points`,
`max_points` including the multiplier, `status` `scored`, `unknown` or `not_asked`; `points` is `null`
unless scored), `grades` (`meets`, `slightly_below`, `below` or `unknown`; `null` if not asked),
`notices`, and `sample_data`. No tuition, acceptance rate or "safety, target, reach" label.

The components add up to the score: 100 × sum of `points` ÷ sum of `max_points` of the scored ones.

## Storage

The quiz profile keeps the validated answers in a new `quiz_answers` column of `student_profiles`,
added to existing databases as in 0016 rule 6. Version 1 does not use it. It is stored as `{question ID: answer}`,
without unanswered questions. The full quiz keeps the quick quiz's answers. Sent again, it replaces
its own earlier answers, so a cleared answer no longer counts. A signed-in student's quick quiz result is saved as in
version 1, with version 2 and without a `description`. Saved results are explained without AI ([0028](0028-free-explanations.md)).

Answers, including citizenship, grades and the free text, are never logged or sent to a provider.
