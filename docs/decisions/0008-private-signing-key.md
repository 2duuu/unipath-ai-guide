# 0008: The token signing key is never public

Status: accepted.

## Problem

When `JWT_SECRET_KEY` is not set, tokens are signed with a value that is in the public
source code. Anyone who knows it can create a valid token for any account.

## Rules

- There is no built-in key. The old placeholder is never used to sign or accept tokens.
- `JWT_SECRET_KEY` set: it is used, after trimming surrounding whitespace, if it has at
  least 32 characters and is not a known placeholder. Otherwise the backend refuses to
  start, in every environment.
- Not set, or blank, and `APP_ENV` is `production` (any letter case, surrounding whitespace
  ignored): the backend refuses to start.
- Not set, or blank, otherwise: the backend creates a random key for this process and logs
  one warning. Sign-ins then end when the backend restarts, and several worker processes
  would not accept each other's tokens. This keeps local development and tests free of
  setup, and stays safe if someone forgets to set `APP_ENV`.
- Error and log messages name the variable and say how to create a key. They never contain
  the key or the rejected value.

Known placeholders: `your-secret-key-change-in-production`,
`your-secret-key-here-change-in-production` (an example from this repository's history) and
the example value in `backend/.env.example`. They are recognised in any letter case and
inside single or double quotes, which some environment-file tools leave in the value.

Only the word `production` counts; `prod` gets a random key and the warning. The backend does
not load `.env` files, so both variables must be exported.

Create a key with `python -c "import secrets; print(secrets.token_urlsafe(48))"`.

## Consequence

Setting or changing the key signs everyone out once.
