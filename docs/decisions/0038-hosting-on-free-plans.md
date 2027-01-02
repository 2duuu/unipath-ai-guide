# 0038: Hosting on free plans

Status: accepted. The hosting part of step 13 of the [roadmap](../roadmap.md), for the first version.

Decided by the owner on 2027-01-01: the API runs on **Render**, with the website on **Cloudflare** and a PostgreSQL database on **Neon**. All three are free and need no bank card.
The owner creates the accounts. Nothing goes online before the owner says so.

SQLite stays the database for development and for the tests. On Render's free plan a file is erased at every restart, so production needs the hosted one.

## Settings of the backend

| Variable | Rule |
| --- | --- |
| `DATABASE_URL` | `postgres://` and `postgresql://` addresses, as Neon shows them, use the psycopg 3 driver; an address that names a driver is unchanged. Not set or blank: the local `data/app.db`, but with `APP_ENV=production` the backend refuses to start, because students' data would be lost. An explicit SQLite address is allowed everywhere |
| `ALLOWED_ORIGINS` | Website addresses that may call the API, separated by commas; spaces and a final `/` are ignored. Not set or blank: the localhost addresses of today, or none in production. Set: only those. Each must be `http(s)://host[:port]` and nothing more; anything else, `*` included, stops the start |
| `CLIENT_ADDRESS_HEADER` | The header in which the host writes the visitor's address, for the limit of 50 failed sign-ins ([0009](0009-login-limits-and-errors.md)). On Render it is `CF-Connecting-IP`. Not set or blank: the address of the connection, and no header is read. If it is set but the header is missing or is not one IP address, the address of the connection counts |

`APP_ENV` is read as in [0008](0008-private-signing-key.md). Errors name the variable and never contain its value, because a database address holds a password.
`X-Forwarded-For` is never read: a visitor can write the first address in it. Render starts the server with `--no-proxy-headers`.

## The database

- Every endpoint behaves the same on SQLite and PostgreSQL. This includes the language question of quiz version 1, text with a NUL character, and numbers too large for a column: what SQLite answers with 2xx or 4xx is never a 500 on PostgreSQL.
- Neon closes unused connections. The first request after that works: a connection is checked before use.
- Starting several times, or several processes together, gives one correct catalog, as in [0010](0010-separate-student-data.md).
- `GET /api/health` and `GET /` do not touch the database, so checks by Render do not keep it awake.
- CI runs the backend tests that use the database on PostgreSQL too. `TEST_POSTGRES_URL` names an empty server for them; without it everything runs on SQLite as today.

## Backup

`python -m scripts.copy_database`, from `backend/`, copies every table from `COPY_FROM` to `COPY_TO` (database addresses, by the rules of `DATABASE_URL`, both required).
It works in both directions between SQLite and PostgreSQL. It creates the tables in the target, and refuses a target that already has a row in any table. All rows or none are copied; the source is only read.
After a copy to PostgreSQL, new rows get new IDs. It prints the number of rows for each table, and never an address or any content.
A copy holds students' data: keep it private, never in the repository or in a CI artifact.

## The website

- All API clients, the universities page included, use `VITE_API_BASE_URL`.
- Requests wait up to 90 seconds instead of 30, because Render needs about a minute to wake. The AI interviews keep their own limit of 60 (0032).
- `ServerStatus` (`frontend/src/components/layout/ServerStatus.tsx`), on every page, only when `VITE_API_BASE_URL` is set:
  - It asks `GET /api/health` when the site opens. It asks again when the page changes or the tab becomes visible, if the last good answer is 10 minutes old or more. One check runs at a time.
  - No good answer after 3 seconds: a message (`role="status"`, no focus change) says that the server is starting, that it can take about a minute, and that the student can keep reading. It disappears at the first good answer.
  - A failed attempt (network error or not 2xx) is repeated after 3 seconds. 90 seconds after the check began, it stops and says that the server cannot be reached, with a "Try again" button that starts a new check.
  - The request carries no sign-in, answers or other personal data. The texts are `serverStatus.starting` and `serverStatus.unavailable`, and `common.tryAgain`, in both languages.

## Files for the hosts

- `render.yaml`: one free web service in Frankfurt, from `backend/`, with `/api/health` as its check. It deploys every change of `main` at once, so that the API and the website change together (the owner, 2027-01-02). Nothing else checks the tests then, so a change is merged only after CI passes. Render creates `JWT_SECRET_KEY`; the owner enters `DATABASE_URL` and `ALLOWED_ORIGINS`. The AI settings are not in it, so AI stays off.
- `frontend/wrangler.jsonc`: the built website as static files. Unknown paths give `index.html`, so that links to a page work. Its `name` is the app's name in Cloudflare, and the empty `previews` lets Cloudflare build a preview of each pull request.
- The steps for the owner are in [docs/hosting.md](../hosting.md).

## Known limits

- The API sleeps after 15 minutes without visits. The limits of each plan were read in search results on 2026-12-31 and are checked again when the accounts are created.
- Neon keeps 6 hours of history. Older mistakes need a copy made with the script.
- Password reset needs an e-mail service with a web API, because Render's free plan blocks SMTP. That is a separate step.
