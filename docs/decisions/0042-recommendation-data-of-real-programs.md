# 0042: Recommendation data of the real programs

Status: asked for by the owner on 2027-01-02 ("put it on the website"). It extends [0037](0037-real-programs-in-the-catalog.md) and changes its
points 4 and 5 where this document says so. The scoring version and weights do not change.

## Problem

The quiz asks about theory and practice, teaching, group size, career goals, kind of work, study abroad, housing, scholarships, entrance exams and
courses. For the 92 real programs these were unknown, so those answers changed nothing. They were collected from the official pages on 2027-01-02.

## Three kinds of values

| In `real_programs.json` | What it is | Stored as |
| --- | --- | --- |
| `facts` | The page says it. All five keys, as in 0037 | `official`, with its source |
| `readings` (new, optional) | We chose the value from words on a page, which are kept | `editorial`, with its source |
| `tags` | Our reading of the whole page, without one sentence for it | `editorial`, without a source |

- `readings` holds only `theory_practice`, `teaching_formats`, `class_size` and `career_goals`. Each has the same five keys and the same checks as a fact.
- `tags` may also hold `analytical_creative`, `work_settings`, `work_types`, `industries`, `environments`, `markets` and `patient_contact`, in the forms of 0017.
- A name is allowed in one place only. The build refuses it in another one, and names the program and the value.
- **Courses** (new, optional key `courses` of a program): `{"names": ["..."], "source_url", "excerpt", "retrieved_at", "academic_year"}`, with the checks of a
  fact. `names` has 1 to 10 different, non-empty names, without spaces at the ends. They go to the table `courses`, in this order, without a year of study. The ID of
  a course is the program's ID × 100 + its place, from 1: the first course of program 1000 is 100001. So two builds give the same IDs. The quiz asks about the first two.

## How we read a page

- **Theory and practice:** `mostly_theory` if the page describes lectures and seminars and does not stress practice; `balanced` if it names theory and practice
  together, or much fieldwork, lab work or projects; `applied_science` if the program is mainly projects and labs, or has a semester of internship.
- **Class size** is the size of the seminar or exercise groups, not of the lectures: small under 30, medium 30 to 100, large above.
- **Career goals** are sorted from what the page says about jobs.
- **Dorm** is true if rooms are kept for the students of the university, also by a student union. **Scholarship** is true if a bachelor's student from the EU can ask for
  one. Neither says that every student gets it.
- **Entrance exam** is true if a test or an aptitude procedure takes part in deciding who gets a place. A check that is only advice is false, and so is free admission or a
  lottery alone. "Restricted admission" without more is unknown.
- Unknown stays unknown. `state_funded` is unknown for all: the Netherlands and Germany have no such place, and the owner has not decided how the quiz treats that.
- **Working abroad** (`international_placements`) is true if the program offers an exchange, a semester or an internship abroad. A study trip is not enough.
- **Courses** are names of real courses. Themes, specializations and fields of work are left out.
- The academic year of a value is the one that the page names, or else 2026-2027, the year in which it was read.
- English requirements are not stored as `language_level`, because that removes programs and the pages use other scales.

## On the page, in the PDF and in the Excel file

- A fact of the comparison with the basis `editorial` and a complete source has the new status `our_reading`, with `source_url`, `retrieved_at` and `academic_year`.
  With an incomplete source, or none, it stays `not_verified`. Old saved results do not change.
- `our_reading` is shown as "Our reading of the page" / "Interpretarea noastră a paginii", with the link, like a verified fact, but in blue.
  Where one is shown, a note says that we chose the value and the university does not state it in this form.
- When `dorm` or `scholarship` is known and true, the list of facts on the page says under it "Not every student gets one." / "Nu primește fiecare student."

## Not in it

The entry requirements for a Romanian student (diploma, subjects, English tests) are collected, but the site has no place for them yet. `bac_profiles` and `places` are
filled in only where the program's own page is clear: it names the profiles, or requires maths in the Bac, which means `real`. A general list of
diplomas is not enough, and the value stays empty where a separate maths test is another way in. They are for the student profile, a later step.

## Acceptance checks

- The build refuses a reading without a complete source, a wrong value, a name in the wrong place, and wrong courses; an earlier catalog then stays as it was.
- In the website's catalog each of the 92 programs still has a source for every fact and every reading, and at least 85 have `theory_practice`.
- Two students who differ only in theory or practice get a different order of programs.
- The quiz asks about courses of the real programs, and a rated course counts.
- The comparison shows "Our reading of the page" in English and Romanian, on the page, in the PDF and in the Excel file.
