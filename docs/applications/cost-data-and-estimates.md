# Costs: data to collect and how to estimate the rest

Status: **specification, nothing collected or built yet**. For the [cost calculator](cost-calculator-design.md).
**Use this list when collecting university information**, together with the list in the
[quiz design](../quiz/quiz-v2-design.md#data-to-collect-for-each-program), so that each site is searched only once.

The rule: **take the official amount where one exists, estimate from city data where that is sound, otherwise say "unknown".**

## 1. What to collect

### Per university (or campus, if they differ)

| Item | Also record |
| --- | --- |
| `campus_rent`, one record per room type | Single or shared, months billed, utilities and internet included or not, who can get a place |
| `campus_deposit` | Refundable or not, and when it is due |
| `meal_plan` | Compulsory with campus housing or not, meals per week, months billed |
| `canteen_meal` | Student price of one meal, if there is no meal plan |
| `application_fee`, `enrolment_fee`, `student_union_fee`, `service_fee` | One-time, per semester or per year; compulsory or not; whether a transport ticket is included |
| `living_cost_published` | The university's own estimate of living costs, by item if given. It is also the reference for section 3 |
| Semester dates | Months in each semester and in the academic year |

### Per program

| Item | Also record |
| --- | --- |
| `tuition` | By citizenship group (EU and EEA, Swiss, other), per year or semester, state-funded places |
| `materials`, `compulsory_trips` | Only if the program publishes them |

### Per city

| Item | Also record |
| --- | --- |
| `transport_ticket` | Student price, per month, semester or year; age or other conditions. From the transport company |
| `private_rent` | Room in a shared flat and small flat, with or without utilities; the period and the kind of source |
| `rent_level` | An index or average rent that is measured the same way in several cities |
| `private_deposit` | The usual or legal limit, in months of rent, if a source says it |
| `food` | Monthly amount for a student, if the city, a university or a student service publishes one |
| `local_tax` | Taxes and registration that students pay, and exemptions for students |

### Per country

| Item | Also record |
| --- | --- |
| `visa_fee`, `residence_permit_fee` | By citizenship group; how long it is valid |
| `health_insurance` | Who needs it, student rate, when the home country's insurance is enough |
| `proof_of_funds` | The amount that a visa requires. **Not a cost**; shown separately |
| `price_level` | Per category (food, transport, other), from an official statistics office |
| `inflation` | Consumer price index per category |
| Exchange rate | With its date and source |

### Fields of every record

| Field | Content |
| --- | --- |
| `scope`, `scope_id` | university, campus, program, city or country, and which one |
| `item`, `variant` | from the lists above, and for example the room type |
| `amount_min`, `amount_max`, `currency` | as published; the same number twice if there is only one. Never converted here |
| `frequency`, `months_billed` | once, month, semester, year or trip |
| `applies_to` | citizenship group, degree, other conditions |
| `compulsory`, `refundable`, `includes` | yes, no or not stated |
| `basis` | `official` (the one who charges it), `published_estimate` (someone's estimate) or `statistics` |
| `source_url`, `excerpt`, `retrieved_at`, `academic_year` | always required |
| `status` | `found`, `not_published` (looked for, not there) or `not_searched` |

City and country costs are stored once per city or country and not copied to each program.

## 2. What may be estimated

| Cost | If there is no official amount |
| --- | --- |
| Rent off campus, food, phone, books and personal expenses | Estimated, section 3 |
| **Rent on campus, campus deposit, meal plan** | **Never estimated.** Universities often set these prices apart from the market, so a city average would mislead. Shown as unknown, with the off-campus estimate next to it |
| Tuition, university fees, transport ticket, taxes, visa, insurance | Never estimated: somebody sets the exact price, so it must be looked up |
| Private deposit | Months of rent × estimated rent, only if a source gives the months. Otherwise unknown |
| Travel home | Entered by the student |

## 3. The algorithm

**A city's average living expenses are not used as a student's cost.** They include families, home owners and people with a salary.
City data is used to compare cities, and that ratio adjusts amounts that are known to be for students.

For each cost that may be estimated, in city X, take the first step that works:

1. **Official or published amount for the city:** from this university, otherwise the median of the published student budgets of
   universities or student services in the same city.
2. **Estimate from reference cities:** cities where a student amount for this cost is published. At least **3** are needed, from
   the same country first, then from similar countries.
3. **Unknown.**

**Step 2** gives one estimate per reference city `r`, all for the same kind of housing or basket:

```text
estimate(r) = amount(r) × level(X) ÷ level(r)

result = median of the estimates
range  = lowest to highest estimate
```

- `level` for rent is `rent_level` of the **city**. National price levels hide the difference between a capital and a small city.
- `level` for food and other costs is `price_level` of the country for that category. Within one country the ratio is 1.
- Both levels must come from the same source and year. If one is missing, that reference city is not used.
- **Older amounts** are first brought up to date in their own currency, `amount × inflation index now ÷ index then`, and then
  converted to euros. Amounts older than 3 years are not used.
- Amounts with and without utilities are never mixed.
- The result is rounded to €10 and always shown as a range.

**Totals** add the low ends and the high ends separately. An unknown cost is left out, named, and turns the total into "at least".

### Example with invented numbers

Room in a shared flat in city X, whose rent level is 120:

| Reference city | Published rent | Rent level | Estimate for X |
| --- | --- | --- | --- |
| A | €300 | 100 | 300 × 120 ÷ 100 = €360 |
| B | €400 | 150 | 400 × 120 ÷ 150 = €320 |
| C | €280 | 80 | 280 × 120 ÷ 80 = €420 |

Result: **about €360 per month, between €320 and €420**, labelled "Estimate", with its three sources.

### How we know that it is reliable

It is a method on paper until it is tested on real data. Before students see an estimate:

- **Test:** hide each city that has a published amount, estimate it from the others, and compare.
- **Pass, per cost:** at least 10 cities tested, typical (median) error of at most 20%, and the published amount inside the shown range for at least 8 of 10
  cities. A cost that does not pass stays unknown. These limits are a proposal to confirm with the first real data.
- The method has a version number, and the results of the test are kept in the repository.
- It is repeated for each academic year.

Every estimate shows its label, range, sources and date. A student can always replace it with their own amount.

## 4. Sources

| Source | For | Before use |
| --- | --- | --- |
| University, housing office, student service, city, transport company, immigration authority | Everything in section 1 | |
| [Eurostat price levels](https://ec.europa.eu/eurostat/cache/metadata/en/prc_ppp_ind_esms.htm) (`prc_ppp_ind_1` for recent years) | `price_level`; the surveys cover 36 European countries | Confirm the categories and terms of reuse |
| [Eurostat rents](https://ec.europa.eu/eurostat/cache/metadata/en/prc_colc_rents_esms.htm) | Perhaps `rent_level`; based on yearly surveys of estate agencies | Confirm which cities it has. If mostly capitals, other cities need a national source |
| [EUROSTUDENT 8](https://www.eurostudent.eu/download_files/documents/Eurostudent8_2024_240618_Chapter_B8_bf.pdf) | Check on the result: students away from home spend on average 37% on housing, 23% on food and 7% on transport | Country averages. Romania is missing from some charts |
| National statistics offices (in Romania, INS) | `inflation`, rents by city if published | Confirm what exists by city |
| [Numbeo](https://www.numbeo.com/common/terms_of_use.jsp) | **Not used** | Automated collection needs written permission and commercial use a paid licence |

These notes come from a web search on 2026-12-24. The Eurostat and EUROSTUDENT pages themselves could not be opened from the development environment,
so the "Before use" checks are the first step of collecting. Follow each site's terms.

## 5. What it means for the quiz and comparison

- The quiz's yearly `living_costs_eur` ([0017](../decisions/0017-quiz-v2-questions-and-scoring.md)) accepts only official amounts and is stored per program.
  It should later be derived from the records here. That needs a decision on the contract: which housing it assumes, and whether an estimate may count in the score.
- Until then, **estimates appear only in the calculator** and change no score, ranking or filter. A program is never hidden for being
  over the budget because of an estimate.
- The storage above is a proposal; the exact tables are fixed in the contract for COST-2.
