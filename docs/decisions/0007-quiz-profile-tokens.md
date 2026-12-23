# 0007: A signed token identifies a quiz profile

Status: accepted.

## Problem

The full quiz and feedback identify a quiz profile by a plain number. Anyone can try other
numbers and see questions and matches derived from another student's answers, or leave
feedback for them. Accounts share the same table, so account IDs work too.

## Rules

- `POST /api/submit/initial` also returns `profile_token`: a signed JWT with
  `type: "quiz_profile"`, `profile_id` and a 24-hour expiry. `profile_id` stays in the
  response for display and compatibility only.
- These requests need the token in the `X-Quiz-Profile-Token` header:
  `GET /api/questions/extended`, `POST /api/submit/extended`, `POST /api/feedback`.
- The profile always comes from the token. A `profile_id` in the query or body is ignored
  and no longer required.
- A missing, malformed, expired, wrongly signed or wrong-type token gives 403 with
  `{"detail": "This quiz session is invalid or has expired"}`. All cases look the same and
  nothing is stored. This check comes before other validation of the profile, and an
  invalid body with a valid token is still 422.
- A valid token for a profile that no longer exists, or whose ID now belongs to an account
  (a row with a username), gives 404 `{"detail": "Profile not found"}`, also for feedback.
  This comes before validation of the body.
- Quiz profile tokens never work as access tokens, and access tokens never work here.
- No sign-in is needed, so anonymous students can still take the full quiz.

Successful, 403 and 404 responses to these requests, and the response that returns the
token have `Cache-Control: no-store`. The URL is the same for every student, so a shared
cache could otherwise give one student's questions to another.

The token is a header, not part of the URL, so it does not end up in access logs or browser
history.

## Frontend

- `services/api.ts` takes the token instead of the profile ID:
  `getExtendedQuestions(profileToken)`, `submitExtendedQuiz(data, profileToken)` and
  `submitFeedback(feedback, profileToken)`; requests contain no `profile_id`.
- The quiz page keeps the token in memory only, not in localStorage or a pending quiz.
- When one of these calls returns 403, the page shows a translated message that the quiz
  session has expired and the quick quiz must be taken again. Answers stay on screen
  until the student chooses to restart, with a button next to the message. The same message
  appears if reloading the full quiz in another language returns 403.
