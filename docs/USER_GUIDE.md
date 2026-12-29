# Codebase guide

For someone opening this project for the first time. It says what the app is, how to run it, where everything is, and which file to open for each task.

**Contents:** [What it is](#1-what-it-is) · [Run it](#2-run-it) · [The folders](#3-the-folders) · [How a request travels](#4-how-a-request-travels) · [Find a screen](#5-find-a-screen) · [Find a feature on the server](#6-find-a-feature-on-the-server) · [Shared pieces](#7-shared-pieces) · [Common tasks](#8-common-tasks) · [Words used in the code](#9-words-used-in-the-code) · [When something goes wrong](#10-when-something-goes-wrong)

## 1. What it is

Shongeachi coordinates care in Dhaka for parents whose children live away. One Node server serves a React page and an API, and keeps everything in one PostgreSQL database.

| Who | Role in the code | Opens |
| --- | --- | --- |
| Family owner, member, viewer | `owner`, `member`, `viewer` | `#/family` |
| Companion, also called care manager | `carer` | `#/care` |
| Desk operator | `desk` | `#/desk` |
| Care lead (a nurse) | `lead` | `#/office` |
| Administrator | `admin` | `#/office` |
| The parents themselves | none: a 6-digit family code | `#/parents` |
| Anyone | none | `#/`, `#/book`, `#/apply`, `#/signin` |

## 2. Run it

You need Node.js 24 or newer and a PostgreSQL database, such as a free Supabase project.

1. Copy `.env.example` to `.env.local` and set `DATABASE_URL`. Use a database kept for development: a local start adds sample data to an empty one.
2. Run `npm run setup` once. It installs, builds and adds the sample data.
3. Run `npm run dev` and open http://localhost:5173.

Locally the app is in demo mode: the **Demo** button (bottom right) signs you in as any sample person.

| Command | What it does | Needs a database |
| --- | --- | --- |
| `npm run dev` | Development server; the page reloads as you edit | Yes |
| `npm run dev:phone` | The same, reachable from a phone on your Wi-Fi | Yes |
| `npm run build` | Checks types, then builds the page into `dist/index.html` | No |
| `npm start` | Serves the built page and the API, as in production | Yes |
| `npm test` | Runs the server tests on an in-memory Postgres | No |
| `npm run typecheck` | Checks types only | No |
| `npm run check` | Build and tests. **Run this before every commit** | No |
| `npm run migrate` | Brings the database tables up to date | Yes |
| `npm run seed` | Also adds the sample families and accounts | Yes |
| `npm run seed:local-users` | Adds accounts for every role; writes their passwords to `LOCAL_USERS.md`, which git ignores | Yes |
| `npm run user -- list` | Manages accounts. All its commands are at the top of `server/cli/users.ts` | Yes |

After changing server code under `npm run dev`, restart it if the change does not show.

## 3. The folders

```
ShongeAchi-2.0/
  server/               THE BACKEND
    index.ts              npm start: serves the page and the API
    plugin.ts             puts the same API inside Vite, for npm run dev
    config.ts             settings from the environment, checked on start
    api/                  HTTP: addresses, sessions, sign-in
      index.ts              lists every address; sends each request to its route
      app.ts                what routes share: sessions, codes, cookies
      request.ts            who is asking and which family they have open
      routes/               the addresses, grouped by subject
    actions/              every change a person can make, and who may make it
    services/             one file per subject: booking, mail, reports...
    database/             connection, tables, queries, sample data
    auth/                 passwords, Supabase sign-in, test accounts
    lib/                  small helpers: errors, input checks, dates, HTTP
    cli/                  the command-line tools
    tests/                what npm test runs
  src/                  THE PAGE
    main.tsx              starts the page
    App.tsx               every screen's address
    styles.css            colours, type sizes, base and print rules
    pages/                one folder per audience, one file per screen
    layouts/              the frame around each group of screens
    components/           pieces used by screens
      ui/                   buttons, fields, panels, dialog
      account/              sign-in gate, sign out, demo panel
      care/                 care items, day line, emergency card
      office/               the office's sections
    state/store.tsx       talks to the API; what the screens know
    data/                 types, rules and prices, SHARED WITH THE SERVER
    lib/                  formatting, photos, recording
    i18n/                 Bangla
  samples/              two invented documents, to try photo reading
  docs/                 what you are reading
  Dockerfile, render.yaml   deployment
```

Two rules keep this tidy:

- **The server decides, the screens ask.** A rule belongs in `server/`. A screen may explain it but never enforces it alone.
- **`src/data` and `src/lib/format.ts` run on both sides.** They must not use React or anything only a browser has. The Docker image copies only `src/data`, `src/lib` and `src/i18n/lang.ts` from `src/`, so the server cannot import anything else from there.

Most files start with a comment saying what they are for. Codes such as `FR-14` or `NFR-15` refer to the project's requirements; [DESIGN.md](DESIGN.md#13-requirements-traceability) lists many of them.

## 4. How a request travels

Example: a daughter presses **Approve** on a care item.

1. [`src/pages/family/Care.tsx`](../src/pages/family/Care.tsx) calls `act("item.approve", { id })`.
2. [`src/state/store.tsx`](../src/state/store.tsx) sends `POST /api/actions/item.approve`.
3. [`server/api/index.ts`](../server/api/index.ts) refuses requests from other sites and finds the route.
4. [`server/api/request.ts`](../server/api/request.ts) works out who is asking and which family is open.
5. [`server/api/routes/actions.ts`](../server/api/routes/actions.ts) checks their role and starts a transaction.
6. [`server/actions/careItems.ts`](../server/actions/careItems.ts) checks the rules, saves, and writes the history and audit log.
7. [`server/services/state.ts`](../server/services/state.ts) reads what this person may now see, and the answer updates the screen.

If a rule is broken, the code throws `Failure(status, message)` from [`server/lib/errors.ts`](../server/lib/errors.ts). Nothing is saved and the person sees the message.

## 5. Find a screen

Every address is in [`src/App.tsx`](../src/App.tsx).

### Public: [`src/pages/public/`](../src/pages/public/)

| Address | File |
| --- | --- |
| `#/` | `Landing.tsx` |
| `#/book` | `Book.tsx`, with `BookPlanCards.tsx` (step 1), `BookPersonFields.tsx` (step 3) and `bookingPerson.ts` |
| `#/apply` | `Apply.tsx` |
| `#/signin` | `SignIn.tsx` |
| `#/e/<code>` | `EmergencyPage.tsx`, opened from the card's QR code |
| `#/parents` | [`src/pages/parents/ParentsPage.tsx`](../src/pages/parents/ParentsPage.tsx) |

### Family: [`src/pages/family/`](../src/pages/family/)

| Address | File |
| --- | --- |
| `#/family` | `Today.tsx`, or `BookingStatus.tsx` before there is a family |
| `#/family/care`, `/care/<id>` | `Care.tsx` |
| `#/family/visits`, `/visits/<id>` | `Visits.tsx` |
| `#/family/money` | `Money.tsx` |
| `#/family/health` | `Health.tsx` |
| `#/family/checkin` | `CheckIn.tsx`. The morning call's status is in `morning.tsx`, also used by Today and the desk |
| `#/family/card` | `CardPage.tsx` |
| `#/family/plan` | `PlanPage.tsx` |
| `#/family/settings` | `Settings.tsx` |
| `#/family/profile` | `Profile.tsx` |
| `#/family/more` | `More.tsx` |
| `#/family/account` | [`src/pages/shared/Account.tsx`](../src/pages/shared/Account.tsx) |

### Companion: [`src/pages/carer/`](../src/pages/carer/)

| Address | File |
| --- | --- |
| the frame around them all | `CareLayout.tsx` |
| `#/care` | `CareToday.tsx`. Location sharing is in `useDuty.ts` |
| `#/care/visit` | `CareVisit.tsx` |
| `#/care/items` | `CareItems.tsx` |
| `#/care/expense` | `CareExpense.tsx` |
| `#/care/sync` | `CareSync.tsx` |
| `#/care/profile` | `CareProfile.tsx` |

Their words, in both languages, are in `strings.ts`. What they share is in `common.tsx`.

### Desk and office: [`src/pages/staff/`](../src/pages/staff/)

`#/desk` is `Desk.tsx`. `#/office` is `Office.tsx`, which shows one section at a time from [`src/components/office/`](../src/components/office/):

| Section | File |
| --- | --- |
| Overview, invoices | in `Office.tsx` itself |
| Accounts | `FamilyAccounts.tsx` |
| Bookings | `BookingAdmin.tsx` |
| Companions | `CompanionAdmin.tsx`, `CompanionMap.tsx`, `CompanionRecord.tsx` |
| Voice notes | `RecordsAdmin.tsx` |
| Plans | `PlanUsage.tsx` |
| Medicine drafts (care lead) | `DraftCheck.tsx` |
| Visit reports (care lead) | `ReportCheck.tsx` |
| Audit log | `AuditLog.tsx` |

## 6. Find a feature on the server

An action's name is the last part of its address: `item.approve` is `POST /api/actions/item.approve`.

| Subject | File | Actions |
| --- | --- | --- |
| Care items, expenses, visits, limits | `server/actions/careItems.ts` | `item.*`, `expense.add`, `visit.save`, `limits.set` |
| Health record, prescriptions | `server/actions/health.ts` | `question.add`, `document.add`, `draft.*` |
| Morning call, emergency card | `server/actions/morningCall.ts` | `checkin.save`, `pause.*`, `card.replace` |
| Plan | `server/actions/plan.ts` | `plan.*` |
| Members, complaints, profile | `server/actions/family.ts` | `member.invite`, `complaint.add`, `channels.set`, `parentCode.renew`, `profile.update`, `request.note` |
| Desk cases | `server/actions/desk.ts` | `desk.*` |
| Adding families, linking companions | `server/actions/office.ts` | `family.create`, `carer.*`, `emergency.confirm` |
| Booking care | `server/services/booking.ts` | `booking.*` |
| Applying to be a companion | `server/services/recruitment.ts` | `application.*` |
| Visit report approval | `server/services/reports.ts` | `report.approve` |
| Companion's phone and record | `server/services/requests.ts` | `phone.*`, `carer.update` |

The other addresses are in `server/api/routes/`: `auth.ts` (signing in), `account.ts` (your account, location), `public.ts` (booking, applying), `parents.ts`, `reads.ts` (every GET, files included) and `demo.ts`.

The other services:

| File in `server/services/` | What it does |
| --- | --- |
| `state.ts` | What each role may see. **The place to look when someone sees too much or too little** |
| `mail.ts` | Sends email, over SMTP or Brevo |
| `documents.ts` | Reads prescription and receipt photos with Gemini |
| `media.ts`, `idPhotos.ts` | Voice notes and receipt photos; ID card photos |
| `overdue.ts` | Marks late care items |
| `locations.ts` | Where companions on duty are |
| `parents.ts` | The parents' screen and its code |
| `audit.ts` | The audit log as the office reads it |

The database, in `server/database/`:

| File | What it does |
| --- | --- |
| `index.ts` | What the rest of the server imports |
| `store.ts` | `Store`: queries, transactions and shared records |
| `migrations.ts`, `migrate.ts` | The tables as numbered steps, and what applies them |
| `settings.ts` | What a new family starts with |
| `postgres.ts` | The connection |
| `sampleAccounts.ts`, `seedSample.ts` | Demo people and records |

## 7. Shared pieces

| Need | Use |
| --- | --- |
| Button, panel, field, dialog, status | `src/components/ui/index.tsx` |
| Form inputs for long forms | `src/components/ui/forms.tsx` |
| A phone number that can be tapped | `src/components/ui/Tel.tsx` |
| Dates, times, taka and dollars on screen | `src/lib/format.ts` |
| Date arithmetic on the server | `server/lib/dates.ts` |
| Checking what the browser sent | `server/lib/input.ts` |
| Plans and prices | `src/data/plans.ts` |
| Roles and the care item stages | `src/data/rules.ts` |
| The shape of the data | `src/data/types.ts` |

## 8. Common tasks

**Change a price or what a plan includes.** Edit `src/data/plans.ts`.

**Change who may do something.** Find the action in section 6 and edit its `roles`. If the screen hides the button by role, change that too.

**Add something a person can do.**
1. Add an entry to the right file in `server/actions/`, with its `roles` and `run`. It is found by name, with nothing else to register.
2. Call `act("your.action", { ... })` from the screen.
3. Add a test in `server/tests/api.test.ts`: one that works, and one refused for the wrong role.

**Add a screen.** Add the file under `src/pages/`, then its address and its title in `src/App.tsx`.

**Change the database.** Add a new step at the end of `server/database/migrations.ts`. Never edit a step already deployed. A new table holding family records also goes in `DATA_TABLES` in `store.ts`, so that Reset demo empties it.

**Add or correct Bangla.** Add the English text and its translation to the `src/i18n/bn-*.ts` file for that part of the app. Text without a translation shows in English. The companion screens use `src/pages/carer/strings.ts` instead.

**Add a setting.** Read it in `server/config.ts` and describe it in `.env.example`. If `npm run dev` needs it too, also pass it in `vite.config.ts`.

## 9. Words used in the code

| Word | Meaning |
| --- | --- |
| elder | A parent or other person being looked after. `amma` and `abba` are the ids in older families |
| carer, companion, care manager | The same person |
| lead | The care lead, a nurse. `leads` in the database are something else: people asking to be called |
| item | A care item: something to arrange, from asked for to checked |
| draft | A prescription read by software, waiting for the care lead |
| ledger | Money spent for a family |
| store | On the server, the database. On the page, what the screens know |
| Khobor, Pashe, Ashroy | The three plans |

## 10. When something goes wrong

| What you see | Why |
| --- | --- |
| `Missing settings: DATABASE_URL` | No `.env.local`, or it has no `DATABASE_URL` |
| `Build the page first` | `npm start` needs `npm run build` before it |
| "The server could not reach the database" | The database is asleep or the address is wrong. With Supabase use the *Session pooler* address, and write `@` in a password as `%40` |
| No email arrives | Without a mail service, codes are printed in the server's terminal. `npm run dev` sends through Brevo only |
| "Not allowed." for every request | The page was opened from an address other than `PUBLIC_URL`, this computer or your home network |
| "Too many tries" | Sign-in is limited per minute. Wait a minute |
| The date is always 4 December 2026 | Demo mode fixes the day so the sample data makes sense |

For deployment, see [README.md](../README.md#deploy-it). For what is done and what is left, see [CHECKLIST.md](CHECKLIST.md).
