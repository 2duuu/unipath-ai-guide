# 0036: Cost calculator

Status: accepted. Step COST-1 of the [roadmap](../roadmap.md), with the invented test costs it needs from step 4.
Built in two parts: **part 1** is the test data and the calculation, on this page. **Part 2** is saving, the package lock and the page; its contract is added here before it is built.
It adds to the [design](../applications/cost-calculator-design.md) and the [cost data](../applications/cost-data-and-estimates.md); where they differ, this page wins.

Decided by the owner on 2026-12-30:

- Package 1 (Choose Confidently) and higher, with its own page. "Coming soon" until it works.
- It works with the amounts the student enters. For testing it can fill in invented costs, which the student can change.
- An unknown cost is never 0. The total says "at least" and names what is missing. Tuition and a refundable deposit are separate.
- The money before arrival counts the first payment of everything, food and transport too, not only rent and meal plan.
- Up to 20 saved estimates. The student types the exchange rate; totals are in euros; the site never suggests a rate.
- Invented costs belong to separate "Test Universities", never to a university of the catalog.
- The rest of step 4 waits until after the calculator.
- Scores, ranking and filters do not change. No AI.
- There can be **two deposits**, one for housing and one paid to the university, and **special costs of a country** that families do not expect, such as a radio tax. Each has its own name.
- A semester fee can include the ticket for bus and train, which is then not counted twice. Things to buy for the room are **not** a cost of the calculator: they depend on the student, who can add them as an extra.
- Special costs of a country are shown as a list. They never change the total by themselves; the student adds them.

## Differences from the older documents

- Invented records have the basis `invented`, and no source, excerpt, date or academic year (the roadmap's rule).
- The student gives the number of **semesters** in the year, not the months in one: the months follow from it.
- Trips home count in the month and the year, not before arrival.

## Invented costs

`backend/data/sample_costs.json`, read by `backend/app/costs/records.py`. Never in the catalog file or a database.

- `sample_costs()` returns `{"universities": [...], "records": [...]}`, both empty when it is off.
- On only with `COST_SAMPLE_DATA=true`, with the rules of `QUIZ_SAMPLE_DATA` ([0017](0017-quiz-v2-questions-and-scoring.md)): case and surrounding spaces are ignored; empty and `false` are off; any other
  value, a missing or invalid file, and `APP_ENV=production` with it on stop the start with a `RuntimeError` that names the setting. The two settings do not affect each other.
- Removing it: the setting off, or the file deleted. Nothing else holds an invented amount.

A **university**: `{"id": "test-1", "name_en", "name_ro", "city", "country", "study_months", "semesters"}`. IDs are unique, `study_months` is 1 to 12 and `semesters` 1 to 4. The names are "Test University 1" / "Universitatea de test 1" to 9. No name is in the catalog.

A **record** has exactly these fields:

| Field | Value |
| --- | --- |
| `id` | unique: `<scope_id>/<item>`, and `/<variant>` after it when there is a variant |
| `scope`, `scope_id` | `university` and its ID, or `city` or `country` and the name of a university's city or country |
| `item` | see "From records to costs" |
| `variant` | text or null; always given for `special`, where it says which cost it is |
| `label_en`, `label_ro` | the name to show, not blank, for `special`; null for every other item |
| `amount_min`, `amount_max` | numbers from 0, min at most max; both null unless `found` |
| `currency` | `EUR`, `RON`, `GBP`, `CHF`, `SEK`, `DKK`, `NOK`, `PLN`, `CZK`, `HUF`, `ISK`; null unless `found` |
| `frequency` | `once`, `month`, `semester`, `year`, `trip`; null unless `found` |
| `months_billed` | 1 to 12, or null |
| `applies_to` | text or null |
| `compulsory`, `refundable` | true, false, or null for "not stated" |
| `includes` | list of `utilities`, `internet`, `transport_ticket`; null for "not stated" |
| `basis` | `invented`, and nothing else in this file |
| `source_url`, `excerpt`, `retrieved_at`, `academic_year` | null in this file |
| `status` | `found`, `not_published`, `not_searched` |

One record per scope, item and variant. An unknown field, item or scope ID makes the file invalid.

### The 9 test universities

All have 10 months and 2 semesters. Amounts in EUR unless said. Their rents include utilities and internet. Number 9 is in "Test Country 2", the others are in "Test Country 1", which has no records. Except for number 7, every item of the table below that is not listed is recorded as `found` with 0, but
`private_rent` and `private_deposit` have records only for number 6, and `special` only for number 9's country. Numbers 1 and 2 are in the same city, which holds their food and transport.

| # | Tests | Costs | Month | Before arrival | Year | With tuition |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | all known | rent 300, food 200, transport 20 a month; deposit 300, refundable; enrolment 100 once; student union 30 a semester; insurance 60 and materials 100 a year; tuition 2000 a year | 542 | 1110 | 5520 | 7520 |
| 2 | rent missing (`not_published`) | food 200, transport 20; deposit 200, refundable | at least 220 | at least 420 | at least 2200 | at least 2200 |
| 3 | deposit not refundable | rent 400, food 200; deposit 500 | 600 | 1100 | 6500 | 6500 |
| 4 | ticket per semester | rent 300, food 200; ticket 75 a semester | 515 | 575 | 5150 | 5150 |
| 5 | other currency | rent 4000 SEK, food 2000 SEK; enrolment 50 EUR | no euro total; 6000 SEK | at least 50, and 6000 SEK | at least 50, and 60000 SEK | as the year |
| 5 | with 10 SEK for 1 EUR, a number for the test | | 600 | 650 | 6050 | 6050 |
| 6 | compulsory meal plan, on campus | rent 350, meal plan 180 | 530 | 530 | 5300 | 5300 |
| 6 | off campus | rent 400, food 220 | 620 | 620 | 6200 | 6200 |
| 7 | no costs | no records | none | none | none | none |
| 8 | 12 rents, a range, `refundable` not stated | rent 300 to 360 for 12 months, food 200; deposit 300 | 500 to 560 | 800 to 860 | 5600 to 6320 | as the year |
| 9 | two deposits and special costs of a country | rent 500, food 200 a month; housing deposit 500, refundable; university deposit 1000, not refundable; "Test household fee" / "Taxă de test pe locuință" 15 a month; "Test registration" / "Înregistrare de test" 40 once | 715 | 2255 | 8190 | 8190 |

On campus unless said. Number 9 is with both special costs added; without them it is 700, 2200 and 8000. For number 9, the year is 8690 if the housing deposit is not paid back. For number 8, the year is 5900 to 6620 if the deposit is not paid back.

## The costs of an estimate

| ID | Frequencies, the first is the default | Not counted at home |
| --- | --- | --- |
| `rent` | month | yes |
| `utilities` | month | yes |
| `deposit` (for housing) | once | yes |
| `food` (or meal plan) | month | |
| `transport` | month, semester, year | |
| `travel_home` | trip | yes |
| `tuition` | year, semester | |
| `university_deposit` | once | |
| `entry_fees` (application, enrolment) | once | |
| `service_fees` (student union, services) | semester, year | |
| `materials` | year, semester | |
| `insurance` | month, year | |
| `official_costs` (local tax, visa, permit) | year, month, once | |
| `personal` (phone, own expenses) | month | |

**Extras** are further costs with a name of their own: the special costs of a country, or one that the student adds. Any frequency is allowed. They count at home too.

## The calculation

`frontend/src/lib/costs.ts`, the only place that calculates. No React and no visible text.

```ts
type Housing = 'campus' | 'off_campus' | 'home';
interface Stay { housing: Housing; studyMonths: number; semesters: number; trips: number | null }
interface Cost {
  state: 'unknown' | 'not_paid' | 'amount';
  low: number; high: number;       // 0 unless state is 'amount'
  currency: Currency; frequency: Frequency;
  months: number | null;           // rent and food: months billed; null means the months of study
  refundable: boolean | null;      // the two deposits only
  records: string[];               // IDs of the records it was filled from; [] when typed by the student
}
type Costs = Record<CostId, Cost>;
interface Extra { id: string; cost: Cost }   // the ID is never one of COST_IDS; names stay outside the calculation
type Rates = Partial<Record<Currency, { perEuro: number; date: string }>>;
interface Total {
  low: number | null; high: number | null;   // euros, not rounded
  missing: string[];                          // unknown costs that belong in this total
  withoutRate: string[];                      // known, but not converted
  unconverted: { currency: Currency; low: number; high: number }[];
  complete: boolean;                          // nothing missing and nothing without a rate
}
interface Result {
  month: Total; start: Total; year: Total; tuition: Total; yearWithTuition: Total;
  deposits: { id: 'deposit' | 'university_deposit'; total: Total }[]; yearIfDepositsLost: Total | null;
}
COST_IDS: CostId[]; emptyCosts(): Costs; calculate(stay, costs, rates, extras: Extra[] = []): Result
```

All these types are exported.

| Total | One payment `a` counts as |
| --- | --- |
| `month` | month `a`; semester `a × semesters ÷ studyMonths`; year `a ÷ studyMonths`; trip `a × trips ÷ studyMonths`; once: not in it. Without tuition |
| `start` | `a` once, whatever its frequency. Without tuition and trips |
| `year` | month `a × months`, or `× studyMonths` where `months` is null; semester `a × semesters`; year and once `a`; trip `a × trips`. Without tuition. A deposit only if its `refundable` is false |
| `tuition` | as for the year |
| `yearWithTuition` | `year` plus `tuition` |

- Low and high ends are added separately. EUR needs no rate; others are `a ÷ perEuro`. A rate that is missing or not above 0 is no rate.
- `not_paid` counts nothing and is not missing. A typed 0 is a known amount.
- An `unknown` cost is missing in each total that its frequency would count in. An unknown deposit is missing in `start` and in its own total, and in `year` only if `refundable` is false.
- A cost per trip, `travel_home` or an extra, with an amount above 0 and `trips` null is missing. A price of 0 needs no number of trips. With `trips` 0 it counts 0, is never missing and needs no rate.
- A known 0 needs no rate: it is never in `withoutRate`.
- **Never "at least 0":** `low` and `high` are null when the euro sum of the high ends is 0 and the total is not complete.
- `deposits` has an entry for each deposit that is unknown or above 0, housing first, whatever its `refundable`. The housing deposit is never there at home.
- `yearIfDepositsLost` is `year` plus every deposit in `deposits` whose `refundable` is not false; null when there is none.
- `missing` and `withoutRate` are in the order of `COST_IDS`, then of the extras, each once; `unconverted` in the order of the currencies above, without zero sums.
- `emptyCosts()`: every cost `unknown` with its default frequency, EUR, months and refundable null, no records.

**The owner's example:** on campus, 10 months, 2 semesters. Deposit 1000 (not stated), rent 650, food 200, transport unknown per semester, tuition unknown, the rest not paid. Month at least 850, start at least 1850, year at least
8500, housing deposit 1000, year if the deposit is lost at least 9500; missing: transport, and tuition in `tuition` and `yearWithTuition`. With a ticket of 50 per semester: 860, 1900 and 8600, all complete.

## From records to costs

`frontend/src/lib/costRecords.ts`: `costsFrom(university, records, housing): Costs`, and `extrasFrom(university, records): Extra[]`. They use the university's own records and those of its city and country, with the fields as in the file.

| Cost | Records |
| --- | --- |
| `rent`, `deposit` | on campus `campus_rent`, `campus_deposit`; off campus `private_rent`, `private_deposit` |
| `utilities` | none of its own: `not_paid`, with the rent's record, when that rent is `found` and its `includes` has `utilities`; otherwise unknown |
| `food` | on campus `meal_plan` if it is `found`, above 0 and compulsory; otherwise `food`. At home always unknown: only the student knows it |
| `transport` | `not_paid`, with the fee's record, when `student_union_fee` or else `service_fee` is `found`, is the only record of its item, and its `includes` has `transport_ticket`; otherwise `transport_ticket` |
| `university_deposit` | the record of that name |
| `entry_fees` | `application_fee` and `enrolment_fee` |
| `service_fees` | `student_union_fee` and `service_fee` |
| `official_costs` | `local_tax`, `visa_fee` and `residence_permit_fee` |
| `tuition`, `materials`, `travel_home`, `personal` | the record of that name |
| `insurance` | `health_insurance` |

- **Extras:** one for each `special` record, `found` or not, in the order of the records. The extra's ID is the record's. One that is not `found` is unknown, `year`, EUR.
- If several scopes have an item, a `found` record wins, and among those the university before the city before the country.
- Several variants of an item other than `special` in the chosen scope, `found` or not, make the cost unknown. COST-2 adds the choice, for example of a room type.
- A record whose frequency the cost does not allow makes it unknown, unless its amount is 0. The utilities and the food follow the same rules: a rent or a meal plan that cannot be used says nothing about them, so the utilities are unknown, and so is food with several meal plans of which one is `found`. A fee that includes the ticket pays for it also when the fee itself cannot be used.
- A record that is not there or not `found` makes its cost unknown. A cost made of several needs all of them. Records of 0 are left out of the sum; the others must share currency and frequency, otherwise the cost is unknown.
  If all are 0, the cost is a known 0 with its default frequency in EUR.
- `months` comes from `months_billed` for rent and food, `refundable` from each deposit's record.
- `records` lists every record used, those of 0 too, in the order of the table. What cannot be filled is as in `emptyCosts()`.
- At home, `rent`, `utilities`, `deposit` and `travel_home` stay as in `emptyCosts()`; they are not counted.
- A copied amount is never labelled "Official". An invented amount shows nothing about real prices or about how reliable city estimates are.

## Left for later

- **COST-2:** a choice between variants; the months of a special cost that is billed for the whole year; the ID of a city and a country with the same name.
- **Not decided by the owner:** rent paid ahead that is part of the year's rent, such as the last month, and a cost that a flat shares. Until then the student types their own share.
  A one-time housing fee, home insurance or a further cost fits in an extra.
