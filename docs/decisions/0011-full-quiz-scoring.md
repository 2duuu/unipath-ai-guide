# 0011: Full quiz scoring

Status: accepted. The owner chose the light weights for learning style and location.

## Chosen fields

The quick quiz lets a student choose several fields of interest. The full quiz used only the
first.

- Programs from every chosen field can match, still limited by the other answers.
- All chosen fields count equally: a program in any of them gets the same field score. The
  order in which they were chosen does not matter for this.
- The specialization questions still follow the first chosen field. Their answers raise the
  score of programs they fit, in any chosen field.
- A "strong fit for ..." reason names the program's field, which is always a chosen one.
- Results are the 10 best programs, whatever their field, so a chosen field with weaker
  matches can be missing from them.
- A chosen field without programs in the catalog adds nothing and does not hide the others.
- Results for one chosen field, and for a skipped field, do not change.
- The course questions use the same matching, so they can come from any chosen field.

## Weights

The full quiz scores programs from 0 to 100. The score is a preference match, not a chance of
admission.

| Part | Before | Now |
| --- | --- | --- |
| Field and specialization | 28 | 25 |
| Grades | 23 | 18 |
| Interest in courses | 18 | 16 |
| Career goal, class size, teaching, theory and practice | 15 | 15 |
| Budget | 6 | 6 |
| Interdisciplinary interests | 5 | 5 |
| International focus | 5 | 5 |
| Learning style | 0 | 6 |
| Location | 0 | 4 |

Only the weights of the first three change, not how each part is calculated. Interest in
courses was corrected later, see below.

## Interest in courses

The quiz asks about at most two courses of a program, so only rated courses count.

- high = 1, medium = 0.6, low = 0.3, none = 0. The part's score is the average over the
  program's rated courses, and unrated courses are ignored.
- A program with no rated courses, or no courses in the catalog, scores 0.5 and gives no
  reason.
- When exactly one course is rated high, the reason names that course, whatever the other
  ratings are. The other reasons do not change.

Correction (COURSE-RATING-1): the sum was divided by all of the program's courses, so two
"high" ratings out of five courses scored 0.4, less than not rating the program at all. The
reason could also name a course the student had not rated high.

## Learning style

The quick quiz answer is compared with the program's stored `theory_practice_balance`:

| Answer | Pure or mostly theory | Balanced | Applied science or industry applications |
| --- | --- | --- | --- |
| Theoretical | 1 | 0.5 | 0 |
| Practical | 0 | 0.5 | 1 |
| Balanced | 0.5 | 1 | 0.5 |
| Laboratory | 0 | 0.5 | 0.75 |

- Laboratory never gets full points, because the catalog does not say whether a program has
  laboratory work.
- A skipped answer, or a program without a stored value, scores 0.5 and gives no reason. The
  value is not guessed from the program's name.
- Reasons, in English and Romanian:
  - 1 for theoretical: "matches your preference for theory" / "se potrivește cu preferința ta
    pentru teorie"
  - 1 for practical: "matches your preference for practical study" / "se potrivește cu
    preferința ta pentru studiul practic"
  - 1 for balanced: "matches your preference for a mix of theory and practice" / "se
    potrivește cu preferința ta pentru un echilibru între teorie și practică"
  - 0: "may not match how you like to study" / "s-ar putea să nu se potrivească cu felul în
    care preferi să studiezi"
- This is a study preference, not a type of learner.

## Location

- The answer is compared with the university's country, by the same rule as in the quick quiz.
- A skipped answer, or a university without a country, scores 0.5 and gives no reason. "No
  preference" always scores 1 and gives no reason.
- A match uses the existing `location_preference` reason, and a mismatch the existing
  `geographic_mismatch` reason, at most once per program.
- Every program in today's catalog is in Romania, so for now this moves all scores together
  and does not change their order.

The learning style and location reasons come after the others, in that order.

The quick quiz does not change. Learning style and location do not affect which course
questions the full quiz asks.
