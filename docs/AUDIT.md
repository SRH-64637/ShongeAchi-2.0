# Audit of the reorganisation

Every change made on branch `refactor/organize-codebase`, starting from commit `640a479`, on 29 December 2026. The aim was a codebase a newcomer can read, with no change to how the app behaves. The proof is in [ACCEPTANCE_CRITERIA.md](ACCEPTANCE_CRITERIA.md).

## 1. What changed in the code

| Change | Why |
| --- | --- |
| Server files moved into `api`, `actions`, `services`, `database`, `auth`, `lib`, `cli` and `tests` | The folder now says what a file is for |
| Components grouped into `ui`, `account`, `care` and `office` | The same |
| The companion's screens moved to `src/pages/carer`, one file each | They shared one 945-line file |
| `api.ts` split: one file per group of addresses | One function answered every address |
| `actions.ts` split: one file per subject | 38 actions were in one file |
| `db.ts` split: connection, store, settings and sample data apart | Demo data was mixed with the code real families depend on |
| `Book.tsx` split: the plan cards and the person form have their own files | It was 572 lines |
| `server/lib/env.ts` added | Four files each had their own code to load `.env.local` |
| `server/lib/dates.ts` added | `addDays` was written three times, and Dhaka time three times |
| `sendFile` added to `server/lib/http.ts` | The same file headers were written twice |
| A line at the top of 16 files that had none | So each says what it is for |
| Comments that named moved files corrected | They pointed to files that no longer exist |

Code was moved as it was, not rewritten. The parts written new are the request handling around the routes (`server/api/index.ts`, `request.ts`, `routes/actions.ts`, `routes/demo.ts`, `routes/reads.ts`) and `server/lib/env.ts`.

## 2. What changed around the code

| File | Change |
| --- | --- |
| `.gitignore`, `.dockerignore` | **`LOCAL_USERS.md` is now ignored.** The tool that writes it said it was kept out of git, but nothing did that. It holds working passwords, an administrator's included |
| `.env.example` | Added settings the code already used but the file did not list: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `ALLOW_TEST_ACCOUNTS`, `ALLOW_TEST_ADMIN` |
| `package.json` | Added `typecheck`, `check` and `seed:local-users`. `test` now finds every test file by itself. No dependency was added, removed or updated |
| `.gitattributes` | New: the same line endings on Windows and Linux |
| `README.md` | Links to these documents; mistakes and out-of-date statements corrected, such as saying no `.env` file was needed |
| `docs/` | New: the guide, the criteria, the checklist and this audit. The design document moved here from `FRONTEND_DESIGN.md`, with out-of-date statements corrected |

`npm start`, the Dockerfile, `render.yaml` and the database tables are unchanged, so a deployment needs no new steps.

The command `node server/seedLocalUsers.ts` is now `npm run seed:local-users`.

## 3. Where each file went

| Before | After |
| --- | --- |
| `FRONTEND_DESIGN.md` | `docs/DESIGN.md` |
| `server/actions.ts` | Split into `server/actions/`: `careItems.ts`, `health.ts`, `morningCall.ts`, `plan.ts`, `family.ts`, `desk.ts`, `office.ts`, `helpers.ts`, `types.ts`, `index.ts` |
| `server/api.test.ts` | `server/tests/api.test.ts` |
| `server/api.ts` | Split into `server/api/`: `index.ts`, `app.ts`, `request.ts` and `routes/` (`auth.ts`, `account.ts`, `public.ts`, `parents.ts`, `reads.ts`, `demo.ts`, `actions.ts`) |
| `server/audit.ts` | `server/services/audit.ts` |
| `server/booking.ts` | `server/services/booking.ts` |
| `server/config.test.ts` | `server/tests/config.test.ts` |
| `server/db.ts` | Split into `server/database/`: `store.ts`, `postgres.ts`, `migrate.ts`, `settings.ts`, `sampleAccounts.ts`, `seedSample.ts`, `index.ts` |
| `server/documents.ts` | `server/services/documents.ts` |
| `server/http.ts` | Split into `server/lib/`: `http.ts`, `input.ts`, `errors.ts` |
| `server/idphotos.ts` | `server/services/idPhotos.ts` |
| `server/locations.ts` | `server/services/locations.ts` |
| `server/mail.test.ts` | `server/tests/mail.test.ts` |
| `server/mail.ts` | `server/services/mail.ts` |
| `server/media.ts` | `server/services/media.ts` |
| `server/migrations.ts` | `server/database/migrations.ts` |
| `server/overdue.ts` | `server/services/overdue.ts` |
| `server/parents.ts` | `server/services/parents.ts` |
| `server/passwords.ts` | `server/auth/passwords.ts` |
| `server/recruitment.ts` | `server/services/recruitment.ts` |
| `server/reports.ts` | `server/services/reports.ts` |
| `server/requests.ts` | `server/services/requests.ts` |
| `server/seed.ts` | `server/cli/seed.ts` |
| `server/seedLocalUsers.ts` | `server/cli/seedLocalUsers.ts` |
| `server/state.ts` | `server/services/state.ts` |
| `server/supabase-ca.pem` | `server/database/supabase-ca.pem` |
| `server/supabaseAuth.ts` | `server/auth/supabaseAuth.ts` |
| `server/testAccounts.ts` | `server/auth/testAccounts.ts` |
| `server/users.ts` | `server/cli/users.ts` |
| `src/components/AccountPanel.tsx` | `src/components/account/AccountPanel.tsx` |
| `src/components/AuditLog.tsx` | `src/components/office/AuditLog.tsx` |
| `src/components/BookingAdmin.tsx` | `src/components/office/BookingAdmin.tsx` |
| `src/components/CompanionAdmin.tsx` | `src/components/office/CompanionAdmin.tsx` |
| `src/components/CompanionMap.tsx` | `src/components/office/CompanionMap.tsx` |
| `src/components/CompanionRecord.tsx` | `src/components/office/CompanionRecord.tsx` |
| `src/components/DayLine.tsx` | `src/components/care/DayLine.tsx` |
| `src/components/DemoPanel.tsx` | `src/components/account/DemoPanel.tsx` |
| `src/components/DraftCheck.tsx` | `src/components/office/DraftCheck.tsx` |
| `src/components/EmergencyCard.tsx` | `src/components/care/EmergencyCard.tsx` |
| `src/components/FamilyAccounts.tsx` | `src/components/office/FamilyAccounts.tsx` |
| `src/components/FamilyDetails.tsx` | `src/components/care/FamilyDetails.tsx` |
| `src/components/FamilySwitcher.tsx` | `src/components/account/FamilySwitcher.tsx` |
| `src/components/IdPhotoField.tsx` | `src/components/ui/IdPhotoField.tsx` |
| `src/components/IdPhotoLink.tsx` | `src/components/office/IdPhotoLink.tsx` |
| `src/components/Logo.tsx` | `src/components/ui/Logo.tsx` |
| `src/components/MarbleBackground.tsx` | `src/components/ui/MarbleBackground.tsx` |
| `src/components/PlanUsage.tsx` | `src/components/office/PlanUsage.tsx` |
| `src/components/PrescriptionReader.tsx` | `src/components/care/PrescriptionReader.tsx` |
| `src/components/RecordsAdmin.tsx` | `src/components/office/RecordsAdmin.tsx` |
| `src/components/ReportCheck.tsx` | `src/components/office/ReportCheck.tsx` |
| `src/components/SignInGate.tsx` | `src/components/account/SignInGate.tsx` |
| `src/components/SignOutButton.tsx` | `src/components/account/SignOutButton.tsx` |
| `src/components/Tel.tsx` | `src/components/ui/Tel.tsx` |
| `src/components/care.tsx` | `src/components/care/CareItem.tsx` |
| `src/components/forms.tsx` | `src/components/ui/forms.tsx` |
| `src/components/ui.tsx` | `src/components/ui/index.tsx` |
| `src/pages/staff/CareApp.tsx` | Split into `src/pages/carer/`: `CareLayout.tsx`, `CareToday.tsx`, `CareVisit.tsx`, `CareItems.tsx`, `CareExpense.tsx`, `CareSync.tsx`, `common.tsx`, `useDuty.ts` |
| `src/pages/staff/CareProfile.tsx` | `src/pages/carer/CareProfile.tsx` |
| `src/pages/staff/strings.ts` | `src/pages/carer/strings.ts` |

`src/pages/public/Book.tsx` stayed, with parts moved to `BookPlanCards.tsx`, `BookPersonFields.tsx` and `bookingPerson.ts` beside it.

## 4. Found but not changed

These are about the code. What is missing from the app itself, invented information shown to real families included, is in [CHECKLIST.md](CHECKLIST.md#2-before-any-real-family-uses-it).

These would change how the app behaves, or are separate work, so they were left for the team to decide.

| # | Finding | Where | Suggestion |
| --- | --- | --- | --- |
| 1 | **Security.** Accounts whose id starts with `seed-` sign in without the emailed code, in production too, and no setting turns this off. They include administrators | `skipsCode` in `server/auth/testAccounts.ts` | Never run `npm run seed:local-users` on a production database. Better: refuse them when `NODE_ENV=production`, as the other test accounts are |
| 2 | **Security.** The sample accounts' password is written in the source. They are added only in demo mode | `server/database/sampleAccounts.ts` | Never set `DEMO_MODE=1` where real families sign in |
| 3 | `npm run dev` ignores the SMTP settings and sends mail through Brevo only | `vite.config.ts` | Pass the SMTP settings there, as `server/config.ts` does |
| 4 | Nothing runs the checks automatically when code is pushed | | Run `npm run check` in GitHub Actions |
| 5 | There are no automatic tests of the screens, and no lint or formatting rules | | Start with booking and signing in |
| 6 | The checks for phone numbers and lists are still written separately in two services, because they differ slightly | `booking.ts`, `recruitment.ts` | Combine them if the difference is not wanted |
| 7 | Large files remain where one subject is long | `booking.ts` (511 lines), `types.ts`, `Landing.tsx` | Split only when next working on them |
