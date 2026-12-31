# 0037: Real programs in the catalog

Status: accepted by the owner on 2026-12-31, for the first version in [the roadmap](../roadmap.md). Not built yet.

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
   program. What a student saved about an invented program says that the program is no longer available.
4. **Every fact has its source**: value, page, words on the page, date read, academic year and whom it applies to. The build
   stops if one is missing. An unknown fact is left out of the file and shown as unknown.
5. **Our own tags stay separate** (`basis` = `editorial`): the field and the specializations of each program, set from its page and
   reviewed by the owner. Other quiz tags stay unknown until someone reads the course list.
6. **Facts are shown with a link to the official page and the date they were read.** For a deadline the site also says
   "Check the date on the university's page before you apply."

## New facts

They are stored in `program_details`, next to the existing `tuition_eur` (`eu_eea`, `swiss`, `other`) and `language_level`.

| Name | Value | Shown |
| --- | --- | --- |
| `application_deadlines` | A list of: start (`september`, `february`), who (`eu_eea`, `other`, `everyone`), round (`early`, `regular`), date or day and month, and whether the page states the year | Program facts, comparison, and as a suggestion when the student adds an application; the student confirms it |
| `length_semesters` | A whole number | Instead of `duration_years` when it is known |
| `semester_fee_eur` | An amount and what it includes | Costs, apart from tuition |
| `places` | The number of places, or only that they are limited | Program facts |
| `bac_profiles` | The accepted Romanian Bac profiles and the page's words | Program facts. It is never a filter or a chance of admission |
| `extra_language` | Another language that is required, such as German, with its level | Program facts, clearly visible |

A deadline without a year on the page is shown without a year. We never add one.

## What the first version contains

Programs that are taught fully in English, from the list collected on 2026-12-31. A program goes in when its page, teaching
language, tuition for EU students and deadline are known, or when the missing one is clearly shown as unknown.
Before the first version opens, every deadline and tuition amount is compared with its page again. After that, at least before
each application season.

## Scoring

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
