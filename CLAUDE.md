# Reset

Personal, single-user app to cut short-form video and compulsive texting and rebuild attention span.
Two parts: `/web` (Next.js app, installable PWA) and `/extension` (Chrome + Edge MV3 blocker the app controls).
Owner is the only user. Timezone America/New_York; a "day" is the local calendar day.

## Status

| Phase | Scope | State |
|---|---|---|
| 1 | Auth, Today, discipline tracker, score | Done |
| 2 | Focus sessions + ladder, baseline, Focus Span | Done |
| 3 | Extension blocking tied to focus sessions, pairing | Done |
| 4 | Urge button + block page | Done |
| 5 | Reset program, messaging window, slips + debrief | Done |
| 6 | Evening/weekly reviews, charts, PWA install (icons, manifest) | Done |

Deployed on Vercel from `main` (root directory `web`). Apply new migrations to Supabase before pushing code that needs them.
The owner has a real account on the live project: never test against it, use the local stack below.

All six phases of v1 are built. Not in v1: other users, social, AI chat, push notifications, native apps, payments.

Work one phase at a time. After each: run it, unit-test the pure logic, commit, tell the owner how to try it, wait for go-ahead.

## Commands

```bash
cd web && npm run dev          # http://localhost:3000 (needs web/.env.local)
cd web && npm test             # vitest: pure domain logic in web/lib/domain
cd web && npm run typecheck && npm run lint
cd extension && npm test       # node --test: extension/lib/blocking.js
supabase/tests/run.sh          # SQL tests on a throwaway local Postgres 16 with a stub auth schema
POSTGREST=/path/to/postgrest supabase/tests/local/up.sh   # local stand-in for Supabase; header explains use
```

End to end: run `up.sh`, start the app against it, and load a copy of `extension/` whose `config.js` points at
`http://localhost:54321` with Playwright (`launchPersistentContext`, `channel: "chromium"`, `--load-extension`).

In the Claude cloud container, Node needs `NODE_USE_ENV_PROXY=1` to reach Supabase through the egress proxy
(for example `NODE_USE_ENV_PROXY=1 npx next dev`). Not needed on a normal machine.

## Supabase

- Project `reset`, ref `cszssrzdcolpuaakstyo`, us-east-1. Migrations in `supabase/migrations/`, applied in order
  (through the Supabase MCP `apply_migration`, or paste into the SQL editor). Never edit an applied migration; add a new one.
- `web/.env.local`: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. No service-role key is used anywhere.
- Sign-ups: a trigger on `auth.users` refuses any insert once one user exists. Also turn off sign-ups in the dashboard.

## Architecture rules

- **Reads**: server components query tables with the user's session; RLS allows `SELECT` of own rows only.
- **Writes**: only through `SECURITY DEFINER` SQL functions in `public` (called via `supabase.rpc` from server actions in
  `web/app/(app)/actions.ts`). The extension calls `ext_*` functions directly as `anon` with a device token. Tables grant no insert/update/delete to `anon`/`authenticated`. Functions take the time
  from the server clock in the user's timezone, which is what makes "no backfilling" and time windows enforceable.
  Helpers live in schema `private` (not exposed). Raise user-facing messages with `raise exception '...'` (SQLSTATE P0001);
  actions show P0001 messages verbatim and hide everything else.
- **Pure logic** in `web/lib/domain/*` (time, rules, score; later ladder, program, blocking) with tests in `web/tests/`.
  SQL functions mirror the rules that must be enforced; TS mirrors them for display. Keep both in sync and test both.
- **Versioning**: edits to rules and settings write a row with `effective_from = tomorrow` (`rule_versions`,
  `settings_versions`). `versionOn(rows, day)` picks the row in effect. Today never changes after the fact.
- **Score** (`dailyScore`): 40 rules (even split across rules active that day; 40 if none), 30 focus minutes vs target
  (capped), 20 clean day (no slips), 10 evening review. Parts are rounded, total = sum of parts.
- **Rule types**: `time_locked` (checkable only inside the window, end inclusive to the minute, missed after),
  `session` (auto-completed by a clean session with that tag and minimum length; never by hand), `manual`.
  Undo is allowed only for a manual check made today while the rule is still checkable.

- **Sessions**: `private.end_session` is the only place a session ends; it moves the ladder and completes session rules.
  `private.settle` closes sessions whose time ran out; it runs on every page load and extension check-in.
- **Blocking** (`extension/lib/blocking.js`): the most specific list entry governs a URL (longer host, then longer path).
  Redirect rules persist while the service worker sleeps; `webNavigation` events catch in-page URL changes. State is in
  `chrome.storage.local`, refreshed every 30 s and whenever the app pings. Offline: keeps the last state.
- **App to extension**: the page posts `{resetApp: "ping"}`; `content/app-bridge.js` answers only on `*.vercel.app` and
  localhost pages with `<meta name="reset-app">`. A custom domain must be added to `manifest.json` and `background.js`.
- **Program**: `private.settle_program` finishes or ends it; it runs inside `private.settle`. Banked days are computed from
  `slips`, never stored. TS mirror: `web/lib/domain/program.ts`.
- **Lock**: every function that can loosen something checks `private.in_program` and calls `private.refuse_loosening()`.
  A new setting that affects blocking or scoring needs the same check. The UI only hides buttons; SQL decides.
- **Debrief gate**: `loadBase()` redirects to `/debrief` while any slip has no debrief. Only `/debrief` and a running timer
  use `gate: false`.
- `start_program` requires extension 1.1.0 or newer. If a later version changes how blocking works, raise that check.
- **Reviews**: `web/lib/domain/reviews.ts` and `private.reviewable_week` decide which week is open. `loadScores` recomputes
  scores for a range with the same `dailyScore` as the day pages; nothing about scores is stored.
- **Charts** (`web/components/charts`): fills use `--color-chart`, the accent darkened to pass the contrast and lightness
  checks on black. The score grid uses the `--color-heat-*` ramp. After changing `@theme` tokens, delete `web/.next` if the
  dev server keeps the old ones.
- Icons: `web/app/icon.svg` is the source for `web/public/icons`, `web/app/apple-icon.png` and `extension/icons`. There is no
  service worker, so the app needs a connection.
- The urge flow exists twice, in `web/components/urge-flow.tsx` and `extension/block/block.js`. Keep them in step.

## Decisions made with the owner (keep)

- Sessions on a computer cannot start unless the paired blocker answers. Phones run a plain timer (by user agent).
- A failed session longer than the rung still counts as a fail at the rung. The baseline cannot fail; it is capped at 3 h.
- Evening review is for today only and editable until midnight. A weekly review stays open until the next one opens.
  Its change shows on Today; last night's first block shows on Today and is preselected on the focus screen.
- Day 1 is the day the program starts, and blocking starts at once. A slip counts at any time, also outside a program;
  blocker slips only happen during one. One debrief covers all open slips.
- Ending early can be taken back before midnight; the slip stays.
- "Blocker is off" is only held against a browser where the extension answered before (`localStorage` `reset-device`), so a
  school or borrowed computer is not a slip. It costs one slip a day per browser. With no paired browser left, every day is
  a slip, also days the app was not opened.
- During a program a rule keeps its name and type; days can be added, windows narrowed, minimums raised. New rules and sites
  can be added. A change made during the program can be dropped before it starts.
- Three lists: scroll, messaging, and "sessions only" (all of YouTube). Lists change immediately, not from tomorrow, but
  nothing can be removed and no browser unpaired while a session is blocking.
- Tabs already open when a session starts are replaced and not counted. Reloading the block page is not an attempt.

- Ladder rung is a floor: start any ladder length at or above the rung; a longer clean session counts as a clean rep at the
  rung. SAT block needs the configured minimum (45) regardless of rung.
- Ending a program early is possible but logs a slip, forfeits banked days, takes effect at midnight.
- During a program, these are locked (tighten only): block lists, messaging window length, daily focus target, non-negotiables.
- Session failure: 3rd blocked hit fails immediately; blocking holds until the planned end even after a fail or early stop.
  Closed tab or sleeping laptop does not fail a session (server keeps time).
- Only clean-session minutes (plus the baseline) count toward focus points. Phone sessions count the same.
- Clean day = zero slips; today is banked when it ends. Blocked attempts are urges with no result unless the flow is finished;
  repeat hits on the same site within 20 s count once.
- Tamper check only in desktop Chrome/Edge. Extension must be allowed in Incognito/InPrivate before a program starts;
  turning that off is a slip.
- Pairing: one-time 8-character code, valid 10 minutes; extension never holds the password.
- Evening review opens 18:00. Weeks run Mon-Sun; weekly review opens Sunday 18:00.
- If "Homework before screens" isn't active that day, the messaging window has no gate.
- Extension: plain JavaScript, no build step.

## Tone and design

Strict, short sentences, facts and numbers. No emojis, no exclamation marks, no praise beyond stating the result,
no brain-chemistry or medical claims. Example: "Session failed at 11:04. Three tries at Instagram. Run it back."
Dark, high contrast, one accent (`--color-accent` #ffb000), large type, no decoration, no gamification.
Tokens in `web/app/globals.css`. Mobile-first, `max-w-md` column.

## Next.js 16 notes

This Next.js version differs from older training data: read `web/node_modules/next/dist/docs/` before using an API.
`middleware` is now `proxy.ts`. Cache Components is deliberately off (every page is per-user and request-time).
Route types: `PageProps<"/day/[date]">`, `LayoutProps<"/">` are global; run `npx next typegen` if they go stale.
