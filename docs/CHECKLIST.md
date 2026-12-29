# Project checklist

What is done, and what is left, as of 29 December 2026. Tick an item in the same pull request that finishes it.

**In short:** the code is organised, tested and documented, and the main flows work. **It is not ready for real families.** Section 2 comes first: with demo mode off, the app still shows families things that never happened.

Contents: [Done](#1-done) · [Before any real family](#2-before-any-real-family-uses-it) · [Before launch](#3-before-launch) · [After launch](#4-after-launch) · [Decisions for the owner](#5-decisions-for-the-owner) · [Suggested order](#6-suggested-order)

## 1. Done

### This pull request

- [x] Server and components organised into folders by job
- [x] The four largest files and the booking form split by subject
- [x] Repeated helpers put in one place
- [x] Guide for newcomers: [USER_GUIDE.md](USER_GUIDE.md)
- [x] Before and after criteria, with results: [ACCEPTANCE_CRITERIA.md](ACCEPTANCE_CRITERIA.md)
- [x] Every change recorded: [AUDIT.md](AUDIT.md)
- [x] `LOCAL_USERS.md`, which holds working passwords, kept out of git
- [x] Every setting the server reads for mail and test accounts listed in `.env.example`
- [x] Out-of-date statements in the README and design document corrected

### Working in the app

Covered by the 56 server tests unless marked.

- [x] Sign in by password, emailed code or link, with a second step for owners and staff
- [x] Seven roles; each family sees only its own records
- [x] Booking care for one or more people, office approval, choosing a companion
- [x] Applying to be a companion, with interview and checks
- [x] Care items from request to proof, with prices, limits and approval
- [x] Recording visits and expenses, voice notes and receipt photos
- [x] The care lead's approval of visit reports and medicines
- [x] Late care items marked, and the family emailed
- [x] Emergency card codes that can be replaced, with a log of who opened the page
- [x] The parents' own call screen
- [x] An audit log that cannot be edited
- [x] English and Bangla (opened on every screen, not covered by the tests)

## 2. Before any real family uses it

### Invented information shown as fact

Checked by running the app with demo mode off and adding a new family. These were in the app before the reorganisation.

- [ ] **Morning calls.** A family added today is told "Called on 28 of 28 expected mornings". Any past day with no record counts as called. *Show such days as "no record".* `src/pages/family/CheckIn.tsx`
- [ ] **Morning call status.** Outside demo mode nothing can set today's status, so it always says "Our phone service has been down since 6:50". *Add a way for staff to record the call, and a "not started" status.* `src/pages/family/morning.tsx`, `server/actions/morningCall.ts`
- [ ] **Consent.** Every family sees five consents, agreed and "Recorded by Rumana". Nothing was recorded. *Store real consents, and show "not recorded yet" until then.* `CONSENTS` in `src/pages/family/Settings.tsx`
- [ ] **Invoices.** Every family sees the same three paid invoices, and the office sees three invented ones. *Hide them until billing exists.* `src/pages/family/PlanPage.tsx`, `src/pages/staff/Office.tsx`
- [ ] **Emergency card wording.** A new family's card says "daughter, flat 3B, has a key" whoever the owner is, and still says "Sample data". *Use only facts the family gave.* `src/components/care/EmergencyCard.tsx`
- [ ] **Emergency card allergies.** It says "none known" when nobody has asked. *Say "not confirmed yet" until the care manager has checked.* `src/components/care/EmergencyCard.tsx`
- [ ] **Doctor's summary.** "Seen this month" is invented text for anyone with the id `amma` or `abba`. *Take it from visit reports, or remove it.* `src/pages/family/Health.tsx`
- [ ] **Desk.** The queue always holds a call from an unregistered number, and its header always names Imran. `src/pages/staff/Desk.tsx`
- [ ] **"Rumana" in messages** to every family. *Use the family's own care manager.* `CardPage.tsx`, `Health.tsx`, `PlanPage.tsx`, `Settings.tsx` in `src/pages/family/`
- [ ] **Fixed dates.** "December" and "2 January" are written into the text. `Today.tsx`, `PlanPage.tsx`, `CheckIn.tsx` in `src/pages/family/`
- [ ] **"Invitation sent"** appears when a member is invited, but nothing is sent. *Send the email, or say "noted".* `src/pages/family/Settings.tsx`

### Safety and security

- [ ] **The QR code on the emergency card opens a placeholder address**, `shongeachi.example`, so scanning a printed card finds nothing. *Use the site's own address, then print one and scan it.* `src/components/care/EmergencyCard.tsx`
- [ ] **Accounts with ids starting `seed-` skip the emailed code in production**, administrators included. *Refuse them in production.* `skipsCode` in `server/auth/testAccounts.ts`
- [ ] Check the production database for `seed-` and test accounts, and disable them
- [ ] `DEMO_MODE`, `ALLOW_TEST_ACCOUNTS` and `ALLOW_TEST_ADMIN` are unset in production
- [ ] Take the sample family out of the page sent to every visitor. `src/data/seed.ts`

### Staff cannot do their work without

- [ ] A screen to schedule visits after the first one
- [ ] A screen to change a family's hospital, address and emergency plan
- [ ] A way to stop a medicine. A 7-day course stays on the list for good
- [ ] One queue for all families at the desk and for the care lead. They see one family at a time

## 3. Before launch

### Checks nobody has made yet

- [ ] Start this branch on a development Supabase database and sign in as each role
- [ ] Build the Docker image and deploy it to a test site
- [ ] Real email: a sign-in code, a booking confirmation and an overdue notice arrive
- [ ] Prescription and receipt reading on real photos, handwriting and Bangla
- [ ] Real phones, Safari and Firefox
- [ ] The printed card is readable, and a neighbour can find an allergy on it
- [ ] Bangla read by a native speaker

### Running it

- [ ] Run `npm run check` automatically on every pull request (GitHub Actions)
- [ ] Require that check, and one review, before merging to `main`
- [ ] Database backups, and one practice restore. Supabase's free plan has none
- [ ] A hosting plan that stays awake and can send mail
- [ ] A notice when the site is down or the server reports errors
- [ ] A paid Gemini key, so documents are not kept by Google
- [ ] A paid map provider. OpenStreetMap's servers are for light use

### Code

- [ ] Automatic tests of the screens, starting with booking and signing in
- [ ] Lint and formatting rules
- [ ] A lighter page. It is one 1.7 MB file (0.8 MB compressed), too slow for the project's own target on a weak connection
- [ ] `npm run dev` uses the SMTP settings. It sends through Brevo only

## 4. After launch

- [ ] Automatic calls for the morning check, with the keypad (FR-20, FR-21, FR-27)
- [ ] SMS or WhatsApp when an email fails (FR-64)
- [ ] Taking payments, and splitting invoices between family members (FR-43)
- [ ] Care items that repeat by themselves (FR-17)
- [ ] Emergency practice drills (FR-36)
- [ ] The page opens with no connection. Today only visits and expenses wait and send later
- [ ] A phone app, if location must be shared with the screen off
- [ ] Parents who live in two homes

## 5. Decisions for the owner

- [ ] Merge this pull request?
- [ ] Block `seed-` accounts in production? *Recommended: yes*
- [ ] Hide invoices, consents and the morning call until they are real, or build them first? *Recommended: hide them now, then build*
- [ ] Final prices and exchange rate. Prices are marked provisional, and the rate is fixed at 125 taka to the dollar
- [ ] How long health documents and ID photos are kept, and who may delete them
- [ ] Which services to use for calls, SMS and payments

## 6. Suggested order

1. Merge this pull request, after starting it once on a development database.
2. Turn on the automatic check, so later changes are safe.
3. Fix the QR code and the `seed-` accounts. Both are small.
4. Remove or hide the invented information.
5. Build the four missing staff screens.
6. Make the checks in section 3, then try it with two or three families who know it is a trial.
