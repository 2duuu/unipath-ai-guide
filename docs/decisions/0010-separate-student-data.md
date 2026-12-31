# 0010: Student data stays out of the repository

Status: accepted.

## Problem

`backend/data/unihub.db` is tracked in a public repository and is also the app's working
database. Accounts, password hashes, quiz profiles, feedback and invoices are written to the
same file as the university catalog, so one commit can publish them.

## Decision

- **Catalog file:** `backend/data/catalog.db` is tracked and holds only the catalog tables:
  `universities`, `programs`, `courses`, `admission_criteria`. The app only reads it. The
  rows, IDs and values are the same as in `unihub.db` today.
- **Working database:** the one in `DATABASE_URL`, by default `backend/data/app.db`. It holds
  every table, is created at first start and is never tracked. `.gitignore` ignores every
  database file in `backend/data/` except `catalog.db`.
- `backend/data/unihub.db` is removed from the repository.

One working database, rather than two, keeps a hosted database simple and lets later features
link student data to universities.

## Copying the catalog

At startup, after creating missing tables:

- The app compares the catalog file's SHA-256 with the one stored in the working database
  (table `catalog_state`, one row).
- If they differ, or none is stored, the four catalog tables are replaced with the file's
  content, keeping its IDs, and the new hash is stored, all in one transaction. A failure
  leaves the previous catalog in place and stops the start with a clear error.
- If they match, nothing is written.
- Student tables are never read or changed by this. They have no foreign keys to the catalog.
- Several workers starting at once all start, and the catalog is copied correctly once.
- Creating missing tables also works when several workers do it together.
- A missing or unreadable catalog file stops the start with a clear error.
- The copy uses SQLAlchemy, with no SQLite-only statements for the working database, so a
  hosted PostgreSQL can be used later. Only SQLite is tested for now.

Changing the catalog means editing `backend/data/real_programs.json`, running `python -m scripts.build_catalog` and committing both
(since [0037](0037-real-programs-in-the-catalog.md)). Edits made directly in a
working database are replaced the next time the file changes.

## Protection

A test fails if a tracked database file holds any table other than the four catalog tables.

## Local databases

To keep local accounts, stop the backend and copy `backend/data/unihub.db` to
`backend/data/app.db` before updating. Then restore `unihub.db` with `git checkout`, because
Git refuses to update while it has local changes (steps in the README). The first start
refreshes the catalog in `app.db` and keeps the accounts.

Branches from before this change do not ignore `app.db`, so do not use `git add .` on them.

## Not covered

Earlier versions of `unihub.db` stay in the Git history. The owner confirmed that its accounts
are their own test accounts with throwaway passwords, and decided not to rewrite the history.
