# Cost calculator: design

Status: **COST-1 is built**, see [0036](../decisions/0036-cost-calculator.md), which wins where the two differ. COST-2 and COST-3 are planned. Requested by the owner on 2026-12-24.
**Free for 3 universities since 2027-01-02 ([0040](../decisions/0040-two-packages.md)).** Before: **Package 1 and higher**, decided by the owner on 2026-12-25, because it helps with choosing a program (before: Package 2).
It belongs with the deadline calendar and application help (`applications-design.md` in this folder, being
written on branch `claude/brave-clarke-6w8mov`).

It answers one question: **what will studying at this university really cost me, per month and before I arrive?**
Tuition alone hides much of it: the deposit, rent, food, transport and fees of living on campus or in another country.

## What the student gets

For one university or program, with a choice of living **on campus**, **off campus** or **at home**:

- **Cost per month**, item by item.
- **Money needed at the start:** the deposit, the first month and the one-time fees. This is often the surprise.
- **Total for the academic year**, with tuition shown separately.
- **What is still unknown**, listed by name next to every total.
- Later: the same totals side by side for several universities.

## What it counts

| Cost | How often it is paid | Notes |
| --- | --- | --- |
| Tuition | Year or semester | Depends on the student's fee status, for example a state-funded place |
| Accommodation deposit | Once | Says whether it is refundable; unknown if the source does not say |
| Rent, campus or private | Month | Says whether utilities and internet are included, and for how many months the contract runs |
| Meal plan or food | Month | Says whether the meal plan is compulsory with campus accommodation |
| Public transport | Month, semester or year | Student price where there is one |
| University fees | Once, semester or year | Application, enrolment, student union, services |
| Local taxes and official costs | Once, month or year | Only where they apply: local taxes, residence registration, visa or permit |
| Health insurance | Month or year | Depends on the country and the student's situation |
| Books and materials | Semester or year | |
| Travel home | Per trip | The student enters the number of trips |
| Phone, personal expenses | Month | The student's own estimate |

## How it calculates

- Each cost keeps its original amount, currency and frequency. Conversion happens only for the totals.
- **Per month** = monthly costs + semester costs ÷ months in the semester + yearly costs ÷ months of study in the year.
  One-time costs and tuition are not mixed into it; they have their own lines.
- **At the start** = deposit + first month's rent and meal plan + one-time fees + anything due in advance, such as a semester ticket.
- **Year** = everything paid during the academic year, using the length of the rental contract for rent. A refundable deposit
  is shown separately, because the student needs the money but should get it back.
- The student can change the number of months and replace any amount with their own.
- Other currencies are converted to euros with a stated exchange rate and its date.
- **An unknown cost is never 0.** The total then reads "at least", and names what is missing.

### Example

The owner's example, **an illustration and not data about a real university**: a €1,000 deposit, €650 rent per month on campus,
a €200 meal plan per month, a bus ticket per semester and other taxes, for a 10-month stay.

| | Known amount | Still missing |
| --- | --- | --- |
| Per month | at least €850 (650 + 200) | Bus ticket, other taxes |
| At the start | at least €1,850 (1,000 + 650 + 200) | Bus ticket, other taxes |
| Academic year, without the deposit | at least €8,500 (10 × 850) | Bus ticket, other taxes, tuition |
| Deposit | €1,000 | Whether it is refundable |

## Where the amounts come from

Every amount shows which kind it is:

| Label | Meaning |
| --- | --- |
| Official | Published by the university, city, transport company or authority, with source link, retrieval date and academic year |
| Estimate | Published by a named source, or calculated from city data by the documented method; with sources, date and, when calculated, a range |
| Added by you | Entered by the student |

- What to collect, and how missing amounts are estimated: [cost data and estimates](cost-data-and-estimates.md).
- The site never fills in an amount without a source. Amounts from an older academic year say so.
- The current catalog data is fictional, so it is never shown here as a real cost. `accommodation_monthly_eur` stays "unknown"
  in the comparison until it has a source.
- Until official costs are collected, the calculator works with the amounts that the student enters.
- Quiz, comparison and calculator must use the same collected official amounts. Estimates stay in the calculator, which does not
  change scores or ranking.

## Limits and privacy

- It is an estimate for planning, not an offer or a guarantee. It gives no financial, visa or tax advice, and links to the official source.
- The student's amounts belong to their account and can be deleted. They never appear in URLs, logs or analytics.
- It does not ask for family income or bank details.
- No AI is needed: the totals are plain arithmetic.
- All text is in English and Romanian.

## Steps

Each step needs a contract and tests first. The order relative to the deadline calendar and application help is not decided.

| Step | Result |
| --- | --- |
| COST-1 (done) | Calculator with the student's own amounts: per month, at the start, per year |
| COST-2 | Collected official costs, and city estimates once they pass their test, with sources |
| COST-3 | Costs of several universities side by side |

The packages page lists the service only once it can be used, or marks it "coming soon".
