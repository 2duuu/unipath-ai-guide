# Putting UniHub online

The steps for the owner. What was decided and why: [0038](decisions/0038-hosting-on-free-plans.md).
All three services are free. If one asks for a bank card, stop. Never paste a password or a database address in a chat, an issue or a file of the repository.

These steps work only after the code is merged into `main`. The names of the buttons come from search results on 2027-01-01 and may be a little different.

Anyone who has the links can open the website and the API. Put them online only when that is fine, with "pages that tell the truth", the privacy policy and the terms of the [roadmap](roadmap.md) in mind.

## 1. The database: Neon

The project "UniHub" exists, in Frankfurt. Its main branch is called `production`.

1. Open the project in Neon and press **Connect**.
2. Keep the database `neondb` and switch **Connection pooling** off.
3. Copy the address. It starts with `postgresql://` and contains the password. You need it in the next part.

The tables are made when the API starts for the first time.

## 2. The API: Render

1. In Render, open **Blueprints**, press **New Blueprint Instance** and choose the repository. Render reads `render.yaml`.
2. Render asks for two values:
   - `DATABASE_URL`: the address from Neon.
   - `ALLOWED_ORIGINS`: the website's address. You do not know it yet, so enter `https://example.com` for now.
3. Check that the plan says **Free** and the region says **Frankfurt**. Then start it.
4. When it is ready, open its address with `/api/health` at the end. It must show `"status":"ok"`.

Render makes the key for sign-ins by itself. Changing that key signs everyone out once.

## 3. The website: Cloudflare

1. In Cloudflare, open **Workers & Pages** and make a new application from the GitHub repository.
2. Settings of the build:

   | Setting | Value |
   | --- | --- |
   | Root directory | `frontend` |
   | Build command | `npm run build` |
   | Deploy command | `npx wrangler deploy` |
   | Build variable `VITE_API_BASE_URL` | the API's address from Render, without `/` at the end |

3. When it is ready, copy the website's address. In Render, put it in `ALLOWED_ORIGINS` in place of `https://example.com`, and let Render restart the API.

Changing `VITE_API_BASE_URL` later needs a new build.

## 4. Check it

Do this in English and in Romanian, on a computer and on a phone, with an invented account:

1. Take the quiz, see the results, compare two programs and reset.
2. Make an account, save something, sign out and sign in again.
3. In Render, restart the API. What you saved must still be there.
4. Wait 20 minutes and open the website. It must say that the server is starting, and then work.
5. Check that the limit on wrong passwords counts each visitor alone: in Neon, the table `login_failures` must get a different `key` for the address when someone tries from another network. Ask Claude to help with this one.

## Backup

Neon can go back 6 hours. For anything older, make a copy, for example every week and before a big change. It runs on your own computer, in `backend/`, with the
Python packages installed (see the README). The address is typed in, so that it does not stay in the list of old commands.

Windows PowerShell:

```powershell
$env:COPY_FROM = Read-Host "Neon address"
$env:COPY_TO = "sqlite:///unihub-backup.db"
python -m scripts.copy_database
Remove-Item Env:COPY_FROM
```

macOS or Linux:

```bash
read -rs COPY_FROM && export COPY_FROM
COPY_TO="sqlite:///unihub-backup.db" python -m scripts.copy_database
unset COPY_FROM
```

Then move `unihub-backup.db` out of the repository's folder. The file holds students' data. Keep it where only you can open it, and delete old copies.
To put a copy back, make a new, empty database in Neon, swap the two addresses, and then change `DATABASE_URL` in Render to the new database.

## If something is wrong

- **The API does not start:** its log in Render names the setting that is wrong, without its value.
- **The website opens but nothing loads:** check `ALLOWED_ORIGINS` in Render and `VITE_API_BASE_URL` in Cloudflare.
- **A new version is broken:** both Render and Cloudflare can return to the previous version from their list of deployments.
