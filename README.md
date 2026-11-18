# Reset

A personal app for cutting short-form video and compulsive texting, and for rebuilding attention span.

- `web/`: Next.js app (Today, rules, score; later focus sessions, urges, program, reviews). Installable on a phone.
- `extension/`: Chrome and Edge blocker controlled by the app (arrives in phase 3).
- `supabase/`: database migrations and SQL tests.

## Run the web app locally

1. Install Node 20 or newer.
2. Install dependencies:
   ```bash
   cd web
   npm install
   ```
3. Create `web/.env.local` from `web/.env.example`. Both values are in the Supabase dashboard under
   Project Settings > API Keys (project URL and the publishable key). Neither is a secret.
4. Start it:
   ```bash
   npm run dev
   ```
5. Open http://localhost:3000.

## First run: create the account

The first sign-up creates the only account. After that the database refuses every new sign-up.

1. In the Supabase dashboard, Authentication > Sign In / Providers > Email: turn off **Confirm email** (simplest), or leave it on
   and add `http://localhost:3000/auth/callback` and your Vercel URL + `/auth/callback` under Authentication > URL Configuration > Redirect URLs.
2. Open the app, create the account with your email and a password of 10+ characters.
3. In Authentication > Sign In / Providers, turn off **Allow new users to sign up**. (The database trigger already blocks them; this is a second lock.)

## Tests

```bash
cd web && npm test            # unit tests for score, time windows, day boundaries, rule versions
supabase/tests/run.sh         # SQL tests (needs Postgres 16 installed locally; does not touch Supabase)
```

## Load the extension unpacked (from phase 3)

The extension is one folder that works in both browsers. No build step.

### Chrome

1. Get the code on your laptop: `git clone https://github.com/evsvgaming-commits/reset.git` (or `git pull` if you have it).
2. Open `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and pick the `reset/extension` folder.
5. Click **Details** on Reset and turn on **Allow in Incognito**.
6. Pin it: puzzle-piece icon > pin Reset.
7. Open the Reset web app > Settings > Paired browsers > **Pair a browser**. Type the 8-character code into the extension popup within 10 minutes.

### Edge

1. Same code folder as above.
2. Open `edge://extensions`.
3. Turn on **Developer mode** (left sidebar).
4. Click **Load unpacked** and pick the `reset/extension` folder.
5. Click **Details** on Reset and turn on **Allow in InPrivate**.
6. Pair it the same way as in Chrome (each browser gets its own code).

### Updating the extension

After `git pull`, go to `chrome://extensions` or `edge://extensions` and click the reload arrow on Reset.
Pairing survives reloads.
