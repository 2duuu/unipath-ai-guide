# 0036: Cost calculator

Status: accepted. Step COST-1 of the [roadmap](../roadmap.md), with the invented test costs it needs from step 4.
Built in two parts: **part 1** is the test data and the calculation. **Part 2** is saving, the package lock, the page and the list of other costs by country.
It adds to the [design](../applications/cost-calculator-design.md) and the [cost data](../applications/cost-data-and-estimates.md); where they differ, this page wins.

**Changed by [0040](0040-two-packages.md):** the calculator is free for every signed-in student, with new limits by package. There is no locked box, no `can_edit` and no 403.

Decided by the owner on 2026-12-30:

- Package 1 (Choose Confidently) and higher, with its own page. "Coming soon" until it works.
- It works with the amounts the student enters. For testing it can fill in invented costs, which the student can change.
- An unknown cost is never 0. The total has "≥" before it and names what is missing. Tuition and a refundable deposit are separate.
- The money before arrival counts the first payment of everything, food and transport too, not only rent and meal plan.
- Saved estimates and files are limited by package (see "Limits by package, split and export"). The student chooses the currency of the totals, and the site converts with the daily rates of the European Central Bank (see "Currencies"). This replaces the rates that the student typed.
- Invented costs belong to separate "Test Universities", never to a university of the catalog.
- The rest of step 4 waits until after the calculator.
- Scores, ranking and filters do not change. No AI.
- The money before arrival also has **the trip to the university**: the plane ticket or the fuel for the car, and the accommodation on the way for a student who goes by car.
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

A **university**: `{"id": "test-1", "name_en", "name_ro", "city", "country", "study_months", "semesters"}`. IDs are unique, `study_months` is 1 to 12 and `semesters` 1 to 4. The names are "Test University 1" / "Universitatea de test 1" to 10. No name is in the catalog.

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

### The 10 test universities

All have 10 months and 2 semesters. Amounts in EUR unless said. Their rents include utilities and internet. Number 9 is in "Test Country 2", the others are in "Test Country 1", which has no records. Number 10's trip by car is the only one that is not 0. Except for number 7, every item of the table below that is not listed is recorded as `found` with 0, but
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
| 10 | the trip there by car | rent 300, food 200; trip there 220 once; accommodation on the way 90 once | 500 | 810 | 5310 | 5310 |

On campus unless said. Number 9 is with both special costs added; without them it is 700, 2200 and 8000. For number 9, the year is 8690 if the housing deposit is not paid back. For number 8, the year is 5900 to 6620 if the deposit is not paid back.

## The costs of an estimate

| ID | Frequencies, the first is the default | Not counted at home |
| --- | --- | --- |
| `rent` | month | yes |
| `utilities` | month | yes |
| `deposit` (for housing) | once | yes |
| `food` (or meal plan) | month | |
| `transport` | month, semester, year | |
| `arrival_travel` (the trip there: ticket, or fuel and tolls) | once | yes |
| `arrival_stay` (accommodation on the way) | once | yes |
| `travel_home` | trip | yes |
| `tuition` | year, semester | |
| `university_deposit` | once | |
| `entry_fees` (application, enrolment) | once | |
| `service_fees` (student union, services) | semester, year | |
| `materials` | year, semester | |
| `insurance` | month, year | |
| `official_costs` (local tax, visa, permit) | year, month, once | |
| `personal` (phone, own expenses) | month | |

The trip there is one way and is not one of the trips home. Both of its costs are paid once, so they count before arrival and in the year, never in the month.
Most students do not sleep on the way, so `arrival_stay` starts as `not_paid` and is not missing. `arrival_travel` starts as `unknown` like the others.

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
  low: number | null; high: number | null;   // in the chosen currency, not rounded
  missing: string[];                          // unknown costs that belong in this total
  withoutRate: string[];                      // known, but not converted
  unconverted: { currency: Currency; low: number; high: number }[];
  complete: boolean;                          // nothing missing and nothing without a rate
}
interface Result {
  month: Total; start: Total; year: Total; tuition: Total; yearWithTuition: Total;
  deposits: { id: 'deposit' | 'university_deposit'; total: Total }[]; yearIfDepositsLost: Total | null;
}
COST_IDS: CostId[]; emptyCosts(): Costs; calculate(stay, costs, rates, extras: Extra[] = [], currency: Currency = 'EUR'): Result
```

All these types are exported.

| Total | One payment `a` counts as |
| --- | --- |
| `month` | month `a`; semester `a × semesters ÷ studyMonths`; year `a ÷ studyMonths`; trip `a × trips ÷ studyMonths`; once: not in it. Without tuition |
| `start` | `a` once, whatever its frequency. Without tuition and trips |
| `year` | month `a × months`, or `× studyMonths` where `months` is null; semester `a × semesters`; year and once `a`; trip `a × trips`. Without tuition. A deposit only if its `refundable` is false |
| `tuition` | as for the year |
| `yearWithTuition` | `year` plus `tuition` |

- Low and high ends are added separately, in `currency`. An amount that is already in it needs no rate and does not change. Every other one is `a ÷ perEuro of its currency × perEuro of the chosen currency`, where EUR is 1. A rate that is missing or not above 0 is no rate; without one of the two the amount is in `withoutRate` and, in its own currency, in `unconverted`.
- `not_paid` counts nothing and is not missing. A typed 0 is a known amount.
- An `unknown` cost is missing in each total that its frequency would count in. An unknown deposit is missing in `start` and in its own total, and in `year` only if `refundable` is false.
- A cost per trip, `travel_home` or an extra, with an amount above 0 and `trips` null is missing. A price of 0 needs no number of trips. With `trips` 0 it counts 0, is never missing and needs no rate.
- A known 0 needs no rate: it is never in `withoutRate`.
- **Never "at least 0":** `low` and `high` are null when the sum of the high ends is 0 and the total is not complete.
- `deposits` has an entry for each deposit that is unknown or above 0, housing first, whatever its `refundable`. The housing deposit is never there at home.
- `yearIfDepositsLost` is `year` plus every deposit in `deposits` whose `refundable` is not false; null when there is none.
- `missing` and `withoutRate` are in the order of `COST_IDS`, then of the extras, each once; `unconverted` in the order of the currencies above, without zero sums.
- `emptyCosts()`: every cost `unknown`, except `arrival_stay`, which is `not_paid`, with its default frequency, EUR, months and refundable null, no records.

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
| `tuition`, `materials`, `arrival_travel`, `arrival_stay`, `travel_home`, `personal` | the record of that name |
| `insurance` | `health_insurance` |

- **Extras:** one for each `special` record, `found` or not, in the order of the records. The extra's ID is the record's. One that is not `found` is unknown, `year`, EUR.
- If several scopes have an item, a `found` record wins, and among those the university before the city before the country.
- Several variants of an item other than `special` in the chosen scope, `found` or not, make the cost unknown. COST-2 adds the choice, for example of a room type.
- A record whose frequency the cost does not allow makes it unknown, unless its amount is 0. The utilities and the food follow the same rules: a rent or a meal plan that cannot be used says nothing about them, so the utilities are unknown, and so is food with several meal plans of which one is `found`. A fee that includes the ticket pays for it also when the fee itself cannot be used.
- A record that is not there or not `found` makes its cost unknown. A cost made of several needs all of them. Records of 0 are left out of the sum; the others must share currency and frequency, otherwise the cost is unknown.
  If all are 0, the cost is a known 0 with its default frequency in EUR.
- `months` comes from `months_billed` for rent and food, `refundable` from each deposit's record.
- `records` lists every record used, those of 0 too, in the order of the table. What cannot be filled is as in `emptyCosts()`.
- `arrival_stay` without any record stays `not_paid`; with a record that cannot be used it is unknown.
- At home, `rent`, `utilities`, `deposit`, `arrival_travel`, `arrival_stay` and `travel_home` stay as in `emptyCosts()`; they are not counted.
- A copied amount is never labelled "Official". An invented amount shows nothing about real prices or about how reliable city estimates are.

# Part 2

It follows the rules of [0021](0021-applications-and-deadlines.md) and [0028](0028-cv-and-letter-training.md) on accounts, errors, `no-store`, text and privacy unless this page says otherwise.

## The service

- `cost_calculator` in `services.json` becomes `available`, path `/cost-calculator`. Its line on the packages: "What studying really costs: each month, before you arrive and for the year" / "Cât costă de fapt studiile: pe lună, înainte de sosire și pe an".
- New feature code `cost_calculator`, in Choose Confidently and higher.

## API

All need a signed-in account (401). An estimate of another account is a 404.

| Request | Body | Answer |
| --- | --- | --- |
| `GET /api/costs` | | `{"can_edit", "limits": {"estimates", "exports"}, "exports_used", "estimates": [...], "test_data": {"universities", "records"}}`; estimates by ID; `test_data` is empty without the package or with the setting off |
| `POST /api/costs/estimates` | `{"content"}` | 201 and the estimate; a 409 when the package has no room for another one |
| `PUT /api/costs/estimates/{id}` | `{"content", "revision"}` | the estimate; 409 if the account has another revision, unless the content is the same |
| `DELETE /api/costs/estimates/{id}` | | `{"deleted": true}` |
| `DELETE /api/costs/estimates` | | `{"deleted": true}`, also when there was none |
| `GET /api/costs/rates` | | `{"rates": {"RON": {"per_euro", "date"}, ...}}`, see "Currencies"; empty when there are none |
| `POST /api/costs/exports` | `{"format", "key"}` | `{"used", "limit"}`; 409 when none is left |

An estimate is `{"id", "content", "revision", "saved_at"}`. Creating and changing need the feature (403, "Your package does not include this feature"); reading and deleting always work. Table `student_cost_estimates`; an ID is never used again.
Existing databases get it at startup.

**Content.** Every field must be there, unknown ones are refused (422):

| Field | Value |
| --- | --- |
| `university`, `program` | text, 0 to 200 characters, kept as typed, no control characters |
| `test_university` | ID of a test university, up to 40 characters, or null. Not checked against the file, which can be switched off |
| `country` | `DE`, `AT`, `RO`, `NL`, `FR`, `IT`, `DK`, `GB`, `other` or null |
| `housing` | `campus`, `off_campus`, `home` |
| `study_months`, `semesters`, `trips` | 1 to 12; 1 to 4; 0 to 50 or null |
| `homes` | `{"campus", "off_campus", "home"}`, each with exactly `rent`, `utilities`, `deposit`, `food`, `transport`; `home` only `food`, `transport` |
| `costs` | exactly the other 11 of `COST_IDS` |
| `extras` | at most 20 of `{"name", "from", "cost"}`; `name` 0 to 120 characters; `from` a text up to 80 characters or null |
| `currency` | of the totals: one of the 11 currencies |
| `years` | the years of study of the whole degree, 1 to 6 |
| `scholarship` | `{"amount", "currency", "frequency"}`: 0 to 1000000 or null for none; `month`, `semester`, `year` or `once` |

An estimate that was saved before the trip there existed is answered with `arrival_travel` unknown and `arrival_stay` `not_paid`, both once and in EUR; its revision stays. One from before the period and the scholarship is answered with `years` 3 and the empty scholarship (null, EUR, `month`). One from before the choice of the currency is answered with `currency` EUR and without its typed `rates`; its revision stays too.

A saved **cost** is `{"state", "amount", "currency", "frequency", "months", "refundable"}`: `state` is `unknown`, `not_paid`, `amount` or `record`; `amount` is 0 to 1000000 with state `amount` and otherwise null; `frequency` one that the
cost allows (any for an extra); `months` 1 to 12 or null, null except for rent and food; `refundable` null except for the two deposits.

**`record`** means "from the test university". Its amount is never saved: the page takes the cost from `costsFrom` or `extrasFrom` of `test_university`, and if that is not there any more, the cost is as in `emptyCosts()`. So switching the test data off removes every
invented amount. An extra with `record` and no such record is not shown or counted.

## The estimate in the browser

`frontend/src/lib/estimate.ts`, without React or visible text: `emptyContent(): Content`, `inputOf(content, testData, rates, housing = content.housing): {stay, costs, rates, extras, currency, years, scholarship}` for `calculate` and `costFor`, `resultOf(content, testData, rates, housing?): Result`, `withTestUniversity(content, university): Content`.

- An extra's ID in the calculation is `extra-<index>`, its place in `content.extras`.
- `emptyContent`: campus, 10 months, 2 semesters, `trips` null, all costs as in `emptyCosts()`, unknown but for `arrival_stay`, with their default frequency in EUR, `currency` EUR, `years` 3, no scholarship (null, EUR, `month`), the rest empty or null.
- `withTestUniversity` sets the ID, the months and semesters, empties `university`, `program` and `country`, and makes every cost `record`. With null it makes every `record` cost as in `emptyContent()` and drops extras with `record`. Typed extras, the years, the scholarship and the currency of the totals stay.

## Other costs of a country

`frontend/src/lib/countryCosts.json`: a list for each country, of `{"id", "amount", "currency", "frequency", "source_url", "checked"}`. An amount is there only if it is national and was confirmed; otherwise those five are null and the page says whom to ask.
The names and notes are in the dictionaries under `costs.country`. They are real facts: never mixed with invented data.

| Country | Costs, with amount only where given |
| --- | --- |
| `DE` | `housing_deposit`; `broadcasting` 18.36 EUR a month, per flat, [source](https://www.rundfunkbeitrag.de/buergerinnen-und-buerger/informationen/informationen-fuer-studierende); `semester_fee`, often with the ticket |
| `AT` | `housing_deposit`; `student_union` 26.20 EUR a semester, 2026/27, [source](https://www.uibk.ac.at/de/studium/studienstart/studienbeitrag-und-foerderungen/); `broadcasting`; `booking_fees` |
| `RO` | `housing_deposit`; `room_price`: a dormitory can cost more without a state-funded place |
| `NL` | `housing_deposit`; `booking_fees`; `local_waste_tax`; `job_insurance` |
| `FR` | `housing_deposit`; `campus_contribution` (CVEC) 105 EUR a year, 2026/27, [source](https://www.etudiant.gouv.fr/fr/cvec-une-contribution-pour-de-multiples-actions-3077); `home_insurance` |
| `IT` | `housing_deposit`; `regional_tax` |
| `DK` | `housing_deposit`; `rent_ahead` |
| `GB` | `visa`; `health_surcharge` 776 GBP a year, paid for the whole visa when applying, [source](https://www.gov.uk/healthcare-immigration-application/how-much-pay); `housing_deposit`; `tv_licence` |
| `other` | `housing_deposit`; `university_deposit`; `booking_fees` |

Confirmed on 2026-12-30 through search results of these pages; the pages could not be opened from the development environment. Check them again before launch (roadmap step 11).

## Page `/cost-calculator`

Heading (level 1) "Cost calculator". Which estimate is open is only in the router state, `{estimate: id}`. Signed out, loading, failure and the locked box as on `/documents`. No amount or name is in the address, the browser's storage or a log; all is forgotten on the device at sign-out.

- **Signed out:** what it does and "Sign in to start"; afterwards the student comes back here.
- **Without the package:** the locked box; with saved estimates also the sentence that they can be read and deleted, and the list. An open one shows its totals and "Delete this estimate", without fields.
- **List:** "New estimate" (gone at the limit, with a sentence why), "{used} of {limit} estimates saved" when there is a limit, each estimate as a link with its name and its monthly total, and "Delete all my estimates", which asks first. The name is "{program}, {university}", one of them alone, the test university's, or "Estimate {n}" by its place.

**An estimate** has a form and, beside it from 1024 px and below it under that, the region "Your total". On narrow screens a bar at the bottom shows the monthly total and links to that region.

- **The place:** University, Program; with test data "Fill in invented costs for testing", a choice of the test universities or none; Country; "Where will you live?", three radio buttons; "Months of study", "Semesters", "Trips home in the year" (at home only with an extra per trip).
- **The costs** in five groups (level 2): Home (rent, utilities, deposit; not at home), Food, Transport (transport, the trip there, the accommodation on the way, travel home; at home only transport), University (tuition, university deposit, entry fees, service fees, materials), Other (insurance, official costs, personal, and the extras).
  Each cost is a group named after it, with "Amount", "Currency", "How often" (only with a choice), "I don't pay this"; rent and food also "Months you pay" (empty means the months of study); a deposit "Do you get it back?" with "I don't know", "Yes", "No".
  - The trip there has the hint "One way: a plane, train or bus ticket, or fuel and tolls for the car.", the accommodation "For example a hotel, if you go by car.". The accommodation starts with "I don't pay this" chosen.
  - An empty amount is unknown, 0 is 0. A decimal comma or point is accepted. Anything else, a negative or a too high amount has an error next to the field and is not saved; the cost is unknown until it is right.
  - A cost from the test university shows its amount and "Invented, for testing". Changing its amount, currency, frequency or months makes it `amount`; it then says "Added by you". Changing only one end is not possible: a range is shown as text.
  - "Add your own cost" adds an extra with "Name", all frequencies and "Remove".
- **"Expect to pay more than rent and tuition."** With a country chosen: "In {country}, students often also pay:" and its list: the name, the amount with how often, its source link and date, or whom to ask, and a note. It never changes a total by itself.
  An entry with an amount has "Add to my costs", which adds an extra with its name, amount, currency and frequency, `from` its `<country>/<id>`; while that extra is there, it says "Added". The others have no button.
  With a test university, its special records are the list instead, marked "Invented, for testing"; adding one makes an extra with `record` and its ID in `from`.
- **Currency of the totals:** a choice in "Your plan", with the hint "Your costs can be in any currency.". Nothing is typed about rates.
- **"Your total":** "Per month", "Before you arrive", "Academic year, without tuition", each with its amount; then "Tuition for the year", "Academic year, with tuition", each deposit with whether it should be paid back, and "Academic year, if a deposit is not paid back" when there is one.
  - Whole units of the chosen currency, rounded, in the page's number format: "€850", in Romanian "850 €". A range: "€500 to €560". Not complete: "≥ " before it, "≥ €850", and below the totals "≥ means at least: some costs are not in it yet.". Null: "No amounts yet", or only the amounts without a rate.
  - "Still missing: {names}", each a button that moves the focus to its field. "Not converted: {amounts}" for amounts without a rate.
  - "Contains invented amounts" when any counted cost is from the test university.
  - Always: the money before arrival is already part of the year, except a deposit that is paid back; the university may ask for part of the tuition before arrival; it is a plan and not an offer. With more months of rent than of study, a sentence says so.
- **"Compare where you live":** a table with a row for each of the three ways and the columns per month, before you arrive and the year. Nothing is called cheapest.
- **Saving** by itself, at most 2 seconds after the last change and at once when leaving, with "Saving..." and "Saved.". If it fails, an alert, "Try again", and another try at least every 30 seconds; nothing typed is lost while the site is open. 401, 403 and 404 say why. A 409 offers "Keep my version" and "Use the other version".
  Unsaved text makes the browser ask before closing. At sign-out, unsaved text is sent once more; the site asks first when saving had failed (0028).
  A new estimate is saved on the click. If the answer to it gets lost, a second try can make a second one, which the student can delete.
- "Delete this estimate" asks first; afterwards the student is at the list, with "Deleted.".

## Links from other pages

"Estimate the costs" on each program of version 2's full results, each program of `/compare` and each entry of the list of applications, only when the package includes the calculator. It opens a new estimate with the two names and nothing else, once for each click, also after a reload. At the limit the
student is at the list with the sentence why.
No total goes back to those pages.

## Texts

Under `costs` in `en.ts` and `ro.ts`. The others are up to the implementation.

| English | Romanian |
| --- | --- |
| New estimate / Estimate {n} | Estimare nouă / Estimarea {n} |
| Delete this estimate / Delete all my estimates | Șterge această estimare / Șterge toate estimările mele |
| Sign in to start | Conectează-te ca să începi (the text of the applications) |
| The cost calculator is part of the package Choose Confidently and higher. | Calculatorul de costuri face parte din pachetul Choose Confidently și din cele superioare. |
| Your package has room for {n} estimates. Delete one to add another, or choose a higher package. | Pachetul tău permite {n} estimări. Șterge una ca să adaugi alta sau alege un pachet superior. |
| University, Program, Country | Universitate, Program, Țară |
| Fill in invented costs for testing | Completează costuri inventate, pentru testare |
| Where will you live? On campus, Off campus, At home | Unde vei locui? În campus, În afara campusului, Acasă |
| Months of study, Semesters, Trips home in the year | Luni de studiu, Semestre, Drumuri acasă pe an |
| Home, Food, Transport, University, Other | Locuință, Mâncare, Transport, Universitate, Altele |
| Rent, Utilities and internet, Housing deposit, Food or meal plan, Public transport, Trip to the university, Accommodation on the way, Travel home | Chirie, Utilități și internet, Garanție pentru locuință, Mâncare sau abonament la cantină, Transport public, Drumul până la universitate, Cazare pe drum, Drumuri acasă |
| Tuition, Deposit to the university, Application and enrolment fees, Student union and service fees, Books and materials | Taxă de școlarizare, Avans plătit universității, Taxe de înscriere și înmatriculare, Taxe studențești și de servicii, Cărți și materiale |
| Health insurance, Local taxes, visa or permit, Phone and personal expenses | Asigurare de sănătate, Taxe locale, viză sau permis, Telefon și cheltuieli personale |
| Amount, Currency, How often, Months you pay | Sumă, Monedă, Cât de des, Luni plătite |
| once, per month, per semester, per year, per trip | o dată, pe lună, pe semestru, pe an, pe drum |
| One way: a plane, train or bus ticket, or fuel and tolls for the car. | Doar dus: bilet de avion, tren sau autobuz, ori combustibil și taxe de drum pentru mașină. |
| For example a hotel, if you go by car. | De exemplu un hotel, dacă mergi cu mașina. |
| I don't pay this | Nu plătesc asta |
| Do you get it back? I don't know, Yes, No | Primești banii înapoi? Nu știu, Da, Nu |
| Invented, for testing / Added by you | Inventat, pentru testare / Adăugat de tine |
| Contains invented amounts | Conține sume inventate |
| Add your own cost, Name, Remove | Adaugă un cost propriu, Nume, Elimină |
| Expect to pay more than rent and tuition. | Așteaptă-te să plătești mai mult decât chiria și taxa de școlarizare. |
| In {country}, students often also pay: | În {country}, studenții plătesc adesea și: |
| Add to my costs / Added | Adaugă la costurile mele / Adăugat |
| Currency of the totals / Your costs can be in any currency. | Moneda totalurilor / Costurile tale pot fi în orice monedă. |
| Converted with the rates of the European Central Bank of {day}. | Convertit la cursul Băncii Centrale Europene din {day}. |
| Today's exchange rates could not be loaded. Amounts in other currencies are not in the totals. | Cursul de azi nu a putut fi încărcat. Sumele în alte monede nu sunt în totaluri. |
| ≥ means at least: some costs are not in it yet. | ≥ înseamnă cel puțin: unele costuri nu sunt încă incluse. |
| Your total | Totalul tău |
| Per month, Before you arrive, Academic year, without tuition | Pe lună, Înainte de sosire, An universitar, fără taxa de școlarizare |
| Tuition for the year, Academic year, with tuition, Academic year, if a deposit is not paid back | Taxa de școlarizare pe an, An universitar, cu taxa de școlarizare, An universitar, dacă o garanție nu este returnată |
| ≥ {amount} / {low} to {high} / No amounts yet | ≥ {amount} / între {low} și {high} / Încă nicio sumă |
| Still missing: / Not converted: | Încă lipsesc: / Neconvertite: |
| Compare where you live | Compară unde locuiești |
| Estimate the costs | Estimează costurile |

## Currencies

Changed by the owner on 2026-12-30: the student chooses the currency of the totals and types no rate.

- **Source:** the free daily file of the European Central Bank, `https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml`. It needs no key and costs nothing. Only the server asks for it, with nothing about a student in the request. `EXCHANGE_RATES_URL` has another address; empty turns it off, as in the tests.
- `backend/app/costs/rates.py`: `latest_rates(db) -> dict`. It reads the last good answer from the table `exchange_rates` (one row: the rates and when they were fetched). When that is older than 6 hours it asks the source once, for at most 5 seconds, and stores a good answer.
  After a failure it answers with the stored rates, however old, or with none, and does not ask again for 10 minutes. Two requests at once ask the source once.
- A good answer has a day and, for each of the calculator's currencies in it, a number above 0 up to 100000. A currency that is not there has no rate. Anything else (another status, more than 100 KB, no XML, a document type, no day, no known currency) is a failure as a whole. Nothing of the source's text reaches the student or the log.
- `GET /api/costs/rates` needs a signed-in account (401), is `no-store`, and never fails because of the source: then `rates` is the stored ones or `{}`.
- **In the browser:** `getExchangeRates(headers): Promise<Rates>` in `frontend/src/services/costs.ts`, which turns `per_euro` into `perEuro`. The 11 currencies are in the choice as codes, "EUR" first.
- **On the page:** the rates are asked for once when the calculator opens, without holding up the rest. When a counted amount was converted, "Converted with the rates of the European Central Bank of {day}." is in "Your total", with the bank's page as a link.
  When a counted amount has no rate: the sentence that the rates could not be loaded, with "Try again", and the amount is under "Not converted". While they load, only "Not converted" is there. When all amounts are in the chosen currency, neither is shown.
- An estimate always uses the newest rates, so its totals can change from day to day. Files have the rates of their day.

## The period and the scholarship

Added by the owner on 2026-12-30: the student chooses whether the cost is shown for one month, a semester, a year or the whole degree, and can add a scholarship and see the cost after it. Where this section differs from the page and the files as described above and below, it wins.

`frontend/src/lib/costPeriod.ts`, without visible text:

```ts
type Period = 'month' | 'semester' | 'year' | 'degree';   // PERIODS, in this order
interface Scholarship { amount: number | null; currency: Currency; frequency: 'month' | 'semester' | 'year' | 'once' }
interface PeriodInput { stay; costs; rates; extras; currency; years: number; scholarship: Scholarship }   // what inputOf gives
interface PeriodCost {
  living: Total;                    // everything but tuition
  tuition: Total;
  together: Total;                  // both
  scholarship: number | null;       // in the chosen currency; 0 without one; null when it cannot be converted
  toPay: Total | null;              // together less the scholarship; null when that cannot be converted
  ifDepositsLost: Total | null;     // the same with every deposit whose `refundable` is not false; only for year and degree, and only when there is one; without the scholarship when that cannot be converted
}
costFor(period: Period, input: PeriodInput): PeriodCost
```

| Period | One payment `a` counts as |
| --- | --- |
| `month` | month `a`; semester `a × semesters ÷ studyMonths`; year `a ÷ studyMonths`; trip `a × trips ÷ studyMonths`; once: not in it |
| `semester` | month `a × (months or studyMonths) ÷ semesters`; semester `a`; year `a ÷ semesters`; trip `a × trips ÷ semesters`; once: not in it |
| `year` | as in `yearWithTuition` |
| `degree` | the year × `years`, but what is paid once counts once |

- A deposit is in the year and the degree only if its `refundable` is false. What is missing, not converted, or 0 follows the rules of `calculate`. A cost that is not in a period is not missing in it.
- The scholarship counts like a payment, a monthly one for the months of study. One that is paid once is only in the year and the degree. An amount of 0 or null is none, and needs no rate.
- `toPay` takes the scholarship from both ends, never below 0. "≥ 0" is never shown: when the high end is 0 and the total is not complete, `low` and `high` are null.
- **Example:** on campus, 10 months, 2 semesters, 3 years; rent 400 and food 200 a month, tuition 1000 a year, trip there 100 once, the rest not paid; scholarship 150 a month. Month: living 600, tuition 100, scholarship 150, to pay 550. Semester: 3000, 500, 750, 2750. Year: 6100, 1000, 1500, 5600. Degree: 18100, 3000, 4500, 16600.

`splitOf(..., currency = 'EUR', period: Period = 'year', years = 1)` splits `together` of that period.

**On the page**

- "Your plan" also has "Years of study". A last part of the form is "Scholarship": "Amount", "Currency", "How often" (per month, per semester, per year, once), with the hint "It is taken off what you pay. Leave it empty if you have none.". Amounts and errors as for a cost. The group is named "Scholarship".
- **"Your total"** starts with the radio buttons "Show the cost for": "1 month", "Semester", "Year", "Whole degree". One month is chosen at first. The choice is not saved, stays while the student goes from one estimate to another, and changes the total, the bar at the bottom of a phone, "What you pay for" and "Compare where you live".
- Then, as names and amounts:
  1. the name of the period, "Per month", "Per semester", "Academic year" or "Whole degree ({n} years)" ("1 year"), with `toPay`, the largest number of the page. Where `toPay` has no number but `together` has one, "The scholarship covers what is known so far."; also where the low end rounds to 0 and the total is not complete. In the list, the bar, the tables and the files that is "Covered so far". Where `toPay` is null: `together`, and below it "The scholarship could not be converted, so it is not taken off.";
  2. "Living and other costs", "Tuition" and, when there is one, "Scholarship" with a minus before it;
  3. "Before you arrive", which is the same for each period, without tuition and without the scholarship;
  4. each deposit as before, and for the year and the degree "If a deposit is not paid back" when there is one.
  They replace the earlier list of totals. For one month and a semester: "What you pay once is not in it.".
- Everywhere else, "per month" is the same `toPay`: in the list of estimates, in a conflict and in the bar.
- **"What you pay for"** has the name of the period as the name of its amounts and in the ring. With a scholarship, two rows follow "Together": "Scholarship" and "You pay".
- **"Compare where you live"** has the columns name of the period and "Before you arrive".
- What a group of costs costs, beside its name in the form, stays the year.

**In the files**

- The totals are `toPay` for the four periods, then "Before you arrive", "Tuition for the year", the scholarship of the year when there is one, and "Academic year, if a deposit is not paid back". With a scholarship: "The totals are after the scholarship: {amount} {how often}.".
- The split is that of the academic year, with "Scholarship" and "You pay" when there is one. The month of the list of costs has the tuition too, so that it adds up to the month before the scholarship.
- The explanation of the calculation says how the four periods and the scholarship count, and that the whole degree has the same prices and scholarship for each year, though both can change.

| English | Romanian |
| --- | --- |
| Years of study | Ani de studiu |
| Scholarship | Bursă |
| It is taken off what you pay. Leave it empty if you have none. | Se scade din ce plătești. Lasă câmpul gol dacă nu ai. |
| Show the cost for: 1 month, Semester, Year, Whole degree | Arată costul pentru: 1 lună, Semestru, An, Toate studiile |
| Per month, Per semester, Academic year, Whole degree ({n} years) | Pe lună, Pe semestru, An universitar, Toate studiile ({n} ani) |
| Living and other costs / Tuition / You pay | Trai și alte costuri / Taxă de școlarizare / Plătești |
| If a deposit is not paid back | Dacă o garanție nu este returnată |
| Covered so far | Acoperit până acum |
| What you pay once is not in it. | Ce plătești o singură dată nu este inclus. |
| The scholarship covers what is known so far. | Bursa acoperă ce se știe până acum. |
| The scholarship could not be converted, so it is not taken off. | Bursa nu a putut fi convertită, așa că nu este scăzută. |
| The totals are after the scholarship: {amount} {how often}. | Totalurile sunt după bursă: {amount} {how often}. |

## Limits by package, split and export

Added by the owner on 2026-12-30.

### Limits

| Package | Saved estimates | Exports, in total |
| --- | --- | --- |
| Free | locked | locked |
| Choose Confidently | 3 | 3 |
| Prepare to Apply | 10 | 10 |
| Apply with Support | unlimited | unlimited |

- The numbers are in `COST_LIMITS` in `backend/app/core/packages.py` and, for the texts, in `frontend/src/lib/costLimits.json`: `{tier: {"estimates", "exports"}}`, null for unlimited, 0 for free. A test keeps them equal.
- The number of costs inside an estimate is not a way to sell: it is 20 extras for everyone.
- `limits` in `GET /api/costs` are those of the package now. After a change to a lower package every estimate stays and can still be changed; only a new one needs room.
- **One export is one file**, PDF or Excel. Exports are counted for the account, over all packages and also after an estimate was deleted. The table `student_cost_exports` holds the account, the format, the key and the time, nothing of the estimate.
- `POST /api/costs/exports`: `format` is `pdf` or `xlsx`; `key` is a text of 8 to 64 letters, digits and hyphens, new for each click. The same key of the same account counts once, also when nothing is left by then. Needs the feature (403).
- The files are made in the browser, before the request: a file that could not be made costs no export, and nothing is downloaded before the server has agreed. A student could make a file from their own data in another way; that is accepted.
- **Before paying**, the packages say it. The last line that each paid package adds is "Cost calculator: {n} saved estimates and {n} exports to PDF or Excel", for Apply with Support "Cost calculator: unlimited estimates and exports". It does not make a package ready that has no service ready: Apply with Support stays "coming soon".

### The split

`frontend/src/lib/costSplit.ts`: `splitOf(stay, costs, rates, extras = [], currency = 'EUR'): SplitGroup[]`, without visible text.

- `SplitGroup`: `{id, total: Total, share: number | null, costs: {id, total: Total}[]}`. The groups are `home` (not at home), `food`, `transport`, `university`, `other`, in this order, with the costs of the five groups of the page; extras are in `other`, after its costs.
- `total` is the part of `yearWithTuition`, by the same rules; the parts add up to it. A deposit that is paid back, or may be, is not in it and is not listed.
- `share`: whole percentages of what is known and converted, which add up to 100 (largest remainder; the earlier group first when equal). For a range its middle counts. Null when the group has no known and converted amount, and for all groups when everything is 0.

On the page, below the totals and above the table of the three ways to live: the section "What you pay for", a table with the same name and the columns "Part", "In the academic year" and "Share", a row for each group, and a last row "Together" with the year with tuition. The share is a number and a bar. A share of 0 of an amount above 0 is "under 1%"; null is "not known". When the year is not complete: "The shares cover only the amounts that are known." Without any amount there is only "Type an amount to see the split.".

### The chart

Added by the owner on 2026-12-30: a chart of how the costs are split, on the page, in the PDF and in the Excel file.

- **A ring** with a slice for each group that has a share above 0, in the order of the groups, clockwise from the top, each as long as its share, with a small gap between slices. One group alone is a whole ring. Without any known share there is no ring.
- Each group always has the same color, also when others are missing: home `#1d5fa8`, food `#eda100`, transport `#1baf7a`, university `#4a3aa7`, other `#e34948`. They stay apart for color-blind readers. `COST_COLORS` in `frontend/src/lib/costRing.ts`, the only place with the colors and the geometry.
- Color is never the only sign: the table next to the ring names each group with its color, amount and share, and its bar has the same color.
- **Page:** in "What you pay for", the ring is before the table, with the year with tuition in the middle ("In the academic year" and its total). It is an `svg` that is hidden from screen readers (`aria-hidden`), because the table says the same.
- **Elsewhere in the same colors:** the icon of each group in the form, beside what the group costs in the year, and a small ring for each estimate in the list.
- The "Overview" sheet prints upright, so that the ring and the split are on one page.
- **PDF:** the ring beside the bars of the split, with the same total in the middle.
- **Excel:** the ring is a picture next to the split on "Overview", with a description that names each group and its share. The total is in the table beside it. The name of each group has its color at the left edge of its cell. The picture is made without the browser's canvas.
- **The look:** the page and its files use the theme of the rest of the site: light blue, white cards, yellow main buttons, and the yellow line of the home page under the main total. No dark blue areas (decision of the owner, 2026-12-31).

### The files

The section "Download your estimate" of an open estimate, only with the package: "Download PDF", "Download Excel" and "{left} of {limit} exports left. Each file is one export." or "Unlimited exports".

- Without exports left both buttons are disabled, with "You have used all exports of your package." and a link to the packages, except in the highest package.
- While it works: "Preparing your file..."; then "Your file is ready."; a failure is an alert, and "Try again" uses the same key.
- The file has what is on the page now, in the interface language. Names: `cost-estimate-<YYYY-MM-DD>.pdf` and `.xlsx`, `estimare-costuri-<YYYY-MM-DD>` in Romanian. No name of a program or student is in the file's name.
- **Both have**, in this order: the title "What studying would cost"; the estimate's name, the day, where the student will live, the months of study; "Contains invented amounts" if so; the totals of the page; the split; every cost with its group, its amount as typed with how often, and its part of the month, of the money before arrival and of the year with tuition; "Still missing"; "Not converted"; each rate that was used, as "1 EUR = {rate} {currency}, European Central Bank, {day}"; how the totals are calculated; and that it is a plan and not an offer.
- A cost that is unknown says "Not known yet", and one that is not paid says "Not paid": never 0 or blank. An invented cost says "Invented, for testing". A deposit says whether it is paid back.
- **PDF:** A4, with the split as bars. **Excel:** the sheets "Overview" and "Costs". Single amounts in the chosen currency and shares are numbers, not text; a range or "≥" is text. Both files explain "≥" when it is used. No formulas, and a name that starts with "=" stays text.

The page has the same explanation of the calculation under "How is this calculated?".

| English | Romanian |
| --- | --- |
| {used} of {limit} estimates saved | {used} din {limit} estimări salvate |
| Cost calculator: {n} saved estimates and {n} exports to PDF or Excel | Calculator de costuri: {n} estimări salvate și {n} exporturi în PDF sau Excel |
| Cost calculator: unlimited estimates and exports | Calculator de costuri: estimări și exporturi nelimitate |
| What you pay for / Part, In the academic year, Share, Together | Pentru ce plătești / Parte, În anul universitar, Pondere, Împreună |
| under 1% / not known | sub 1% / necunoscut |
| The shares cover only the amounts that are known. | Ponderile includ doar sumele cunoscute. |
| Type an amount to see the split. | Scrie o sumă ca să vezi împărțirea. |
| Download your estimate | Descarcă estimarea ta |
| Download PDF / Download Excel | Descarcă PDF / Descarcă Excel |
| {left} of {limit} exports left. Each file is one export. / Unlimited exports | {left} din {limit} exporturi rămase. Fiecare fișier este un export. / Exporturi nelimitate |
| You have used all exports of your package. | Ai folosit toate exporturile pachetului tău. |
| Preparing your file... / Your file is ready. | Se pregătește fișierul... / Fișierul tău este gata. |
| What studying would cost | Cât ar costa studiile |
| Not known yet / Not paid | Necunoscut încă / Nu se plătește |
| Overview, Costs | Prezentare, Costuri |
| How is this calculated? | Cum se calculează? |

## Left for later

- **COST-2:** a choice between variants; the months of a special cost that is billed for the whole year; the ID of a city and a country with the same name.
- **Not decided by the owner:** rent paid ahead that is part of the year's rent, such as the last month, and a cost that a flat shares. Until then the student types their own share.
  A one-time housing fee, home insurance or a further cost fits in an extra.
