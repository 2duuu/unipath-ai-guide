# 0006: Quiz results belong to the signed-in user

Status: accepted. (0005 is the LLM strategy, on its own branch.)

## Problem

`POST /api/quiz/save-attempt` and `POST /api/submit/initial` trusted a `user_id` in the
request body, so anyone could write to any account's quiz history without signing in.

## Rules

The owner always comes from the access token, never from the request body.

| Request | No `Authorization` header | Valid access token | Invalid or expired token |
| --- | --- | --- | --- |
| `POST /api/quiz/save-attempt` | 401, nothing stored | Saved for the token's user | 401, nothing stored |
| `POST /api/submit/initial` | 200 with matches; no quiz result stored for an account | 200 with matches; quiz result stored for the token's user | 401, nothing stored |

- 401 responses use `{"detail": "Could not validate credentials"}` or FastAPI's standard
  `{"detail": "Not authenticated"}` when the header is missing, with
  `WWW-Authenticate: Bearer`.
- A token for an account that no longer exists counts as invalid. Anonymous quiz profiles
  share the accounts table and can reuse a deleted ID, so only rows with a username count.
- An `Authorization` header that is not `Bearer` counts as no token.
- A `user_id` in the body has no effect. It is ignored, not rejected, so an older frontend
  still works for anonymous quizzes.
- Anonymous quizzes keep working and need no account.

## Frontend

- `submitInitialQuiz` and `saveQuizAttempt` (`services/api.ts`) send the saved access token
  as a Bearer header, and never send a `user_id`.
- Access tokens last 30 minutes, so one can expire during a quiz. If `submitInitialQuiz`
  sends a token and gets 401, it retries once without it: the student still sees matches.
  Without a saved token it sends no `Authorization` header.
- If saving gets 401, the quiz page keeps the quiz as pending and goes to
  `ROUTES.login` with `?redirect=quiz-save`, the same path as for a visitor who is not
  signed in. The quiz is saved after sign-in.
- Other errors behave as before.

## Not covered here

The extended quiz and feedback identify a quiz profile by a plain number. That is the next
security task.
