# 0016: Quiz versions

Status: accepted; [0020](0020-quiz-v2-default.md) changed the default to version 2. The owner approved the version 2 design and asked for a way back to the
current quiz. This is task QUIZ-V2-1. Number 0015 is reserved for "Results that stay".

Design: [`quiz-v2-design.md`](../quiz/quiz-v2-design.md).

## Decision

Several quiz versions can exist in the code, each with its own questions and scoring. Today's
quiz is version 1. This task adds the switch only: questions, scores and results stay the same.

## Rules

1. **Setting.** `QUIZ_VERSION` decides which version a new quiz uses. Unset or empty means 1. The
   backend does not start with a value that is not an available version, and the message names the
   available ones. Until version 2 is built, only 1 is available.
2. **Quick quiz questions.** `GET /api/questions/initial` also returns `quiz_version`, an integer.
3. **Submitting the quick quiz.** `POST /api/submit/initial` accepts an optional `quiz_version`.
   Missing means 1, for pages opened before this change. A value that is not an available version
   is a 422 and stores nothing. The answers are read and scored by that version, even if the
   setting has changed since.
4. **Token.** The quiz profile token carries `quiz_version`. A token without it is version 1. The
   full quiz's questions and scoring use the token's version; a version in the query or body is
   ignored. A token whose version is no longer available gives the same 403 as an expired one.
5. **Saved results and attempts.** Both store `quiz_version` and return it from
   `GET /api/quiz/results` and `GET /api/quiz/attempts`. Rows without one are version 1.
   `POST /api/quiz/save-attempt` accepts it, with the same rules as in 3.
6. **Existing databases.** At startup, missing `quiz_version` columns are added without changing
   or removing any row. Starting several workers together, or again later, is safe.
7. **Explanations.** "Explain my results" uses the rules of the result's own version. If a version
   has no explanation, or is no longer available, the request is a 409 with
   `{"detail": "This result cannot be explained"}`, after the ownership checks. No provider is
   called.
8. **Website.** The quiz page sends back the version it received, also after the language changes,
   and keeps it with a quiz saved before signing in. A stored quiz without a version is version 1.
   Nothing visible changes. If the questions fetched for another language are from a different
   version, the questions on screen stay, so the answers keep matching them.

Only a JSON integer is a valid version: `"1"`, `1.5`, `true` and `null` are rejected.

`quiz_version` is not personal data, but it is still not put in URLs.

## Out of scope

Version 2's questions, scoring and catalog fields, and any change to version 1's results.
