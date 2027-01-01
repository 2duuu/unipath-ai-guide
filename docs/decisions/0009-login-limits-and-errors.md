# 0009: Limit password attempts and hide internal errors

Status: accepted.

## Password attempts

`POST /api/auth/login` allows unlimited guesses today.

- After 5 failed attempts for one account within 15 minutes, further attempts for it get
  429. Attempts with the username and with the email count together.
- An unknown username or email is limited in the same way, by the submitted text (ignoring
  case and surrounding whitespace), so the response never shows whether an account exists.
- After 50 failed attempts from one client address within 15 minutes, every attempt from it
  gets 429. The limit is high because a whole school can share one address. The address is
  the one the server reports for the connection; the app does not read `X-Forwarded-For`.
  A host can name its own header for the address ([0038](0038-hosting-on-free-plans.md)).
- The 429 body is `{"detail": "Too many sign-in attempts. Please try again later."}` for both
  limits, with a `Retry-After` header: whole seconds, at least 1, until an attempt is allowed.
- While limited, the password is not checked, so a correct one also gets 429. Limited
  attempts are not counted and do not extend the wait.
- A successful sign-in clears the account's failures, not the address's.
- Failures are stored in the database, so the limits hold across restarts and workers. A
  record holds only a keyed hash of the account, text or address, and a time. Records older
  than 15 minutes are deleted at the next sign-in attempt.
- No database lock is held while a password is checked, so parallel sign-ins on several
  workers do not make each other fail.
- A name or password that cannot be a real one, such as an unpaired surrogate or a password
  too long to hash, is an ordinary failed attempt: 401, counted, the same for known and
  unknown accounts.
- With a random development key (0008), the hashes change at restart, so the limits reset.

Known cost: someone can lock another person out for up to 15 minutes by guessing. People who
are already signed in are not affected.

## Internal errors

Unexpected errors return their internal text today, which can include SQL and quiz answers.

- Every unexpected error gives 500 with
  `{"detail": "Something went wrong. Please try again."}`, on every endpoint, with the usual
  CORS headers. Intended errors (4xx) keep their status and text.
- Each one is logged once at error level: the exception type, the method, the route template
  (not the actual URL) and the code location. The log never holds the exception text, request
  data, SQL parameters, tokens or IDs, and nothing else logs a traceback for it.
- A failed request leaves no partial data and releases its database connection.
- A full-quiz answer with a malformed course ID is ignored, like any unknown question.

## Frontend

- Signing in with 429 shows a translated message with the wait in whole minutes, rounded up,
  or without a time if the header is missing. The backend exposes `Retry-After` through CORS.
- For any 5xx response, the API clients report the translated generic error instead of the
  server's text. 4xx messages are unchanged.

## Accepted limits

- Failures count for the submitted text and for the account it belongs to, so other
  spellings of a known name look the same as for an unknown one. Accounts whose names differ
  only by letter case share a wait.
- Someone who tries both a username and an email can learn that they belong together, and an
  unknown name is answered slightly faster. Registration already shows whether a name exists.
- Guesses sent at the same moment to several workers can pass the check together.
- Behind a proxy, configure uvicorn's `--forwarded-allow-ips` for that proxy only. Otherwise
  every visitor shares one address. Uvicorn trusts `X-Forwarded-For` from 127.0.0.1 by
  default, so a proxy on the same machine must replace that header, not pass it through.
- Someone with an IPv6 range can change address freely. The account limit still applies.
- Uvicorn's access log still contains URLs, including the university search text.
