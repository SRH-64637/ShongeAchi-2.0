# Acceptance criteria: before and after

The code was reorganised on 29 December 2026 without meaning to change how the app behaves. This page records what worked before, what had to be true afterwards, and what was found.

- **Before:** commit `640a479` on `main`
- **After:** branch `refactor/organize-codebase`
- **Checked on:** Windows 11, Node 26.15.1, npm 11.21.3

## 1. Before: what worked

Measured on the original code before anything was changed.

| # | Criterion | Result |
| --- | --- | --- |
| B1 | `npm ci` installs from the lockfile | Pass: no known vulnerabilities reported |
| B2 | Type check has no errors | Pass |
| B3 | The page builds into one file | Pass: 1,738 kB |
| B4 | Server tests pass | Pass: 56 of 56 (50 API, 3 mail, 3 settings) |
| B5 | The API gives the same answers when asked the same things twice | Pass: 1,217 recorded calls, apart from random ids and codes |
| B6 | Every screen opens for every role, in English and Bangla | Pass: no page errors |
| B7 | Booking care, saving a visit and recording an expense work from start to finish | Pass |
| B8 | The server refuses to start without its required settings | Pass |

What a newcomer struggled with:

| # | Problem |
| --- | --- |
| P1 | `server/` held 26 files side by side, entry points, tests and tools mixed together |
| P2 | `src/components/` held 25 files side by side |
| P3 | Four files held many subjects each: `CareApp.tsx` (945 lines), `actions.ts` (872), `db.ts` (826), `api.ts` (753) |
| P4 | One function of about 470 lines answered every API address |
| P5 | The same helper code was repeated in several files |
| P6 | No guide to where things are; 16 files did not say what they were for |

## 2. After: what must be true

**Nothing may break**

| # | Criterion | Result |
| --- | --- | --- |
| A1 | Type check and build pass | Pass: 1,738 kB, as before |
| A2 | The same 56 tests pass, with nothing but import paths changed in them | Pass: 56 of 56 |
| A3 | Every API answer is identical to the original | Pass: 1,217 compared, 0 different |
| A4 | Every screen is identical to the original | Pass: 172 page views compared. See the note below |
| A5 | Booking, visit and expense are identical at every step | Pass: 15 steps compared, 0 different |
| A6 | Every command-line tool prints the same | Pass: 9 commands, 0 different |
| A7 | `npm start` serves the page, and refuses to start without its settings | Pass |
| A8 | The server starts from only the files the Docker image copies | Pass, in production mode. The image itself was not built |

**It must be easier to work on**

| # | Criterion | Result |
| --- | --- | --- |
| A9 | Every server file is in a folder named for its job; only the three entry files are at the top | Pass |
| A10 | Components are grouped by where they are used | Pass |
| A11 | No source file is longer than about 500 lines | Pass: the longest is `booking.ts`, 511. Tests are not counted |
| A12 | Each API address and each action is in a file for its subject | Pass |
| A13 | Repeated helpers are in one place | Pass for dates, settings loading and file sending. Some small ones remain: see [AUDIT.md](AUDIT.md#4-found-but-not-changed) |
| A14 | A newcomer can find any screen or feature from one document | Pass: [USER_GUIDE.md](USER_GUIDE.md) |

**Note on A4.** Five page views were not identical character for character. Four are the QR code on the emergency card, which holds the server's own address and secret, so it differs between any two servers. One is the office's map, caught while still loading and moving; the same screen in Bangla matched exactly.

## 3. How it was checked

The original and the new version ran side by side, each on its own in-memory Postgres with the same sample data.

- **API (A3).** 51 actions, each sent by a visitor and 8 people covering all seven roles, once empty and once filled in, plus the other addresses. Status, content type, cookie settings and body were compared. Random ids and codes were masked.
- **Screens (A4).** Each page was opened for the people who use it, in both languages, with each section of the office. The page's full HTML was compared.
- **Steps (A5).** The forms were filled in and sent in a real browser.
- **Tools (A6).** The real `npm run` commands, with a stand-in for the Postgres connection.

These comparison scripts were temporary and are not in the repository. The lasting check is `npm run check`.

## 4. Not checked

- A real PostgreSQL or Supabase database. There was no `DATABASE_URL` on this computer, so an in-memory Postgres was used throughout.
- Building the Docker image and deploying to Render. Docker is not installed on this computer.
- Real email, Supabase sign-in and Gemini photo reading. Email and Supabase sign-in are covered by tests with stand-ins; photo reading is not.

**Before merging,** start the branch once against your development database and sign in.

## 5. For every change from now on

1. `npm run check` passes.
2. A new action has a test that it works and a test that the wrong role is refused.
3. A new screen has been opened on a phone-sized window, and in Bangla.
4. A new setting is in `.env.example`.
5. A moved or new file is in [USER_GUIDE.md](USER_GUIDE.md).
