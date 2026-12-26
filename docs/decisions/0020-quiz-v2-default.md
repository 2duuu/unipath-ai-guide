# 0020: Version 2 is the default quiz

Status: accepted. The owner asked to make the new quiz the default once its comparison is finished
(task QUIZ-V2-6). It changes rule 1 of [0016](0016-quiz-versions.md); every other rule there stays.

## Rules

1. **Setting.** `QUIZ_VERSION` unset, empty or only white space means **2**. `QUIZ_VERSION=1` brings back
   the first quiz for new students, with its questions, scores, results and comparison unchanged.
2. **Requests without a version still mean version 1**: submitted answers, saved attempts, profile tokens
   and saved rows without `quiz_version`. They come from pages and data older than the versions. A student
   who is in the middle of version 1 when the default changes finishes version 1.
3. **Invented program data stays off** unless `QUIZ_SAMPLE_DATA=true`, and is still refused in production.
4. **End-to-end tests** run version 1's journeys with `QUIZ_VERSION=1` and version 2's with the default.

## Consequences

- Without collected program data, version 2 knows few of the facts that it scores, so many programs have no
  score. The pages show those as "No score", never as a bad match.
- "Explain my results" did not know version 2 and answered with a 409, as 0016 says. Since [0028](0028-free-explanations.md) it explains version 2 too.
