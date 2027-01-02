# 0028: Free explanations of the quiz results

Status: accepted. Task SERV-2 of the [plan](../packages/services-plan.md), step 2 of the [roadmap](../roadmap.md); started by the owner on 2026-12-26.
Changes [0005](0005-llm-strategy.md) (access), [0016](0016-quiz-versions.md) rule 7 and [0026](0026-one-list-of-services.md) (package lists). The locks are those of [0027](0027-free-and-full-comparison.md).

**Changed by [0040](0040-two-packages.md):** no points are locked any more, so the explanation of version 1 is the same for every package.

## Why more than removing a check

"Explain these results", under each saved quick quiz on the account page, knew only version 1 of the quiz. For version 2, the default, it always ended in an error,
with a package too. So this task also explains version 2.

## Who gets what

- Every signed-in student can explain their own saved results, whatever the package. `POST /api/llm/explain-results` no longer answers 403. The other status codes and their order stay: 401, 422, 404, 409.
- `ranked_recommendations` moves to the features of the free package, so every package has it. No other feature moves.
- The points of locked parts stay in Choose Confidently. "Full" and "basic" are decided as in 0027, at each request.
- The page shows the button for every saved result, and does not wait for the package.

## Version 1

The response is as in `docs/contracts.md` (`schema_version` "1"). In a basic answer:

- `evidence` has no `uni.<id>.score.<component>` except `fields` (the open part) and `total`. Nothing takes their place, and no `evidence_ids` names them.
  A statement whose only evidence would be locked cites its other evidence; today every such statement has some.
- The statements themselves stay: what matches and what does not is free.
- The request to an AI provider holds no locked points either, so its answer cannot tell them.

A full answer is as before.

**AI limit:** the free package gets 10,000 tokens a month by default (`LLM_MONTHLY_TOKENS_FREE` changes it); an unknown or empty package counts as free. The other limits stay.
The provider stays off by default. When the limit is reached, the explanation without AI follows, as today.

## Version 2

Answers of version 2 are never sent to a provider (0017). Its explanations are made by rules only, use no AI tokens, and have nothing that depends on the package.

```json
{
  "schema_version": "2",
  "quiz_result_id": 12,
  "method": "deterministic",
  "universities": [
    {
      "rank": 1,
      "university_id": 3,
      "university_name": "...",
      "status": "explained",
      "program": {"program_id": 14, "program_name": "...", "field": "computing_it"},
      "matches": ["cost", "subjects"],
      "mismatches": ["country"],
      "unknowns": ["career_goal"],
      "grades": "meets",
      "notices": ["assumed_eu_fee"],
      "yearly_cost_eur": 7000,
      "sample_data": true
    }
  ]
}
```

- `universities` are those of the saved result in the saved order, `rank` from 1. An empty result has an empty list.
- The server applies the scoring of version 2 again, with the saved answers and today's catalog. `program` and everything after it are those of the university's best program, as in the quick quiz.
- `matches` and `mismatches` are the lists of `fit` in 0027 (at most three each, same order); `unknowns` are all parts with status `unknown`, in the order of 0017. `grades`, `notices` and `sample_data` are as in the quiz's response.
- `yearly_cost_eur` is tuition for the student's citizenship plus living costs, or `null` if either is unknown or the budget part was not asked.
- `status` is `explained`, `no_longer_matches` (the university is in the catalog, but its programs are now ruled out by the answers, or it has none) or `not_in_catalog` (`university_id` null).
  In the last two, `program`, `grades` and `yearly_cost_eur` are null, the lists are empty and `sample_data` is false.
- No points, maximum, score or answer is in the response, for any package. Nothing in it is text for students: the site has the words, in both languages.
- `explained` includes a university that has no score with today's catalog.
- Saved answers that are missing, or that version 2 no longer accepts: 409, like a version that is no longer available. They are never logged.

## The page

The panel under a saved result, in both languages. For version 1 it stays as it is.

For version 2, after "Explain these results":

- heading "Why these universities", with focus, and "Based on your answers and our catalog, without AI. The catalog may have changed since you took the quiz."
- each university in order, with its rank and name, "Best matching program: {name}", and the tag "Contains invented values" where `sample_data` is true, as on the results page;
- "What matches" and "What does not match": one sentence for each part, below. "What we don't know": the names of the parts. An empty list is not shown;
- the sentence about grades of the results page, once: in the list that has grades, or on its own after the lists; and the notices of the results page;
- `no_longer_matches`: "Its programs no longer fit your answers in our catalog." `not_in_catalog`: "This university is no longer in our catalog."
- no university at all: "This result has no university to explain. You can take the quiz again."
- "These are preference matches, not predictions of admission." stays above it.

| Part | What matches | What does not match |
| --- | --- | --- |
| `field` | It is in the field that interests you most: {field}. | It is not in a field you chose. |
| `subjects` | It uses all the school subjects you chose. | It uses few or none of the school subjects you chose. |
| `activities` | It includes all the activities you chose. | It includes few or none of the activities you chose. |
| `theory_practice` | Its mix of theory and practice fits how you like to study. | Its mix of theory and practice differs from how you like to study. |
| `career_goal` | It is linked to the career goal you chose. | It is not linked to the career goal you chose. |
| `cost` | The yearly cost, about {amount} EUR, is within your budget or at most 10% above it. | The yearly cost, about {amount} EUR, is more than 10% above your budget. |
| `country` | It is in a country you chose. | It is not in a country you chose. |
| `grades` | the results page's sentence | the results page's sentence |

A part without a sentence, or a main field that is "other", shows its name. Amounts are rounded to whole euros on the page. Romanian says the same in natural words. Amounts use the format of the page's language. The cost is tuition plus living costs, and the page says so once if an amount is shown:
"Yearly cost means tuition and living costs. Check it with the university."

A 409 says "This result is from an older quiz that we can no longer explain." instead of asking to try again, gets the focus, and has no "Try again" button.

## The package lists

"Your quiz results explained" / "Explicații pentru rezultatele testului" moves from Choose Confidently to Free, as its last line: "Quiz and results; Compare programs; Your quiz results explained".
Checkout therefore neither offers nor takes it away. The menu does not change.

## Not in this task

Explanations by AI for version 2, saved full quiz results, and translating the server's English text for version 1.
