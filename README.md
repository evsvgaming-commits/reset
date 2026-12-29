# Reset

A personal app for cutting short-form video and compulsive texting, and for rebuilding attention span.

- `web/`: Next.js app (Today, rules, score; focus sessions, urges, program, reviews, stats). Installable on a phone.
- `extension/`: Chrome and Edge blocker controlled by the app.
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

## Put it on your phone

Open the Vercel address and sign in, then:

- **iPhone (Safari):** Share > **Add to Home Screen**.
- **Android (Chrome):** menu > **Add to Home screen** > **Install**.

It opens full screen. It needs a connection.

## Tests

```bash
cd web && npm test            # unit tests for score, time windows, day boundaries, rule versions
supabase/tests/run.sh         # SQL tests (needs Postgres 16 installed locally; does not touch Supabase)
```

## Load the extension

One folder, no build step. It works in Chrome and Edge. Set up every browser you use on the laptop.

### Get the folder

On GitHub, open https://github.com/evsvgaming-commits/reset, click **Code > Download ZIP**, and unzip it somewhere permanent
(for example `Documents\reset`). The browser loads the extension from that folder every time, so do not move or delete it.
Or use git: `git clone https://github.com/evsvgaming-commits/reset.git`.

### Chrome

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the `extension` folder inside the one you unzipped.
4. Click **Details** on Reset Blocker and turn on **Allow in Incognito**.
5. Click the puzzle-piece icon in the toolbar and pin Reset Blocker.

### Edge

1. Open `edge://extensions`.
2. Turn on **Developer mode** (left side).
3. Click **Load unpacked** and pick the same `extension` folder.
4. Click **Details** on Reset Blocker and turn on **Allow in InPrivate**.
5. Click the puzzle-piece icon and pin Reset Blocker.

### Pair

1. In that same browser, open the Reset web app, go to **Settings > Paired browsers** and click **Pair a browser**.
2. Click the Reset Blocker icon, type the 8-character code, and click **Pair**. It says "Paired. Nothing blocked."
3. Each browser needs its own code. A code works once and lasts 10 minutes.

### Update

Replace the files in the same folder (or `git pull`), then click the reload arrow on Reset Blocker in
`chrome://extensions` or `edge://extensions`. It stays paired. Reload any open Reset tab.

Do not click **Remove** to update it. Removing it unpairs the browser, and during a program it logs a slip.

### Not covered

Firefox and other browsers, other Chrome or Edge profiles, and the Discord and WhatsApp desktop apps.
