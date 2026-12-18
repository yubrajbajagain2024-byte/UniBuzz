# organization-signup-steps

- **Owner:** Sunil. **As of 2026-12-18 (UTC):** branched from `main` at `d4937fb`. Written by an AI session. Pushed
  on the owner's word; **PR #162** is open, not merged. Migrations 87 and 88 are **not on production**. Both were
  rehearsed on staging on 2026-12-18, with the app's whole sign-up walked there, and rolled back: staging is as it was.
- **Purpose:** the owner's request of 2026-12-18: an organization's sign-up **in the app** as a stepped flow like the
  student onboarding ("Step 4 of 6") instead of one long form, with three fixes (the owner found by a live search, the
  hours editor in the app, services as chips) and the pending status on a screen of its own.
- **Not touched:** the website's organization sign-up (`/signup?as=organization`) and `/organization` are the one-page
  forms they were, and still work with the same database. The request was read as being about the app; say so if the
  website should follow.

## What it changes

**The steps** (`ORGANIZATION_STEPS` in `packages/shared/src/organization-signup.ts`), one idea a screen, each in the
same frame (`components/organization/signup/step-frame.tsx`: Back, "Step 3 of 6", a progress line that glides, the
content sliding in from the side it comes from, nothing moving under Reduce Motion):

| # | Step | Where | What is kept when it is left |
| --- | --- | --- | --- |
| 1 | Organization name and kind (and the campus, when there are several) | signed out (`signup/start.tsx`) | the device's draft |
| 2 | Sign-in email and password, then the emailed code | signed out | the account is made here (`signUpOrganization`), with the name, kind and campus as its metadata and **no owner** |
| 3 | Account owner: a live search | signed in (`signup/flow.tsx`) | the pick, in the account's own Auth metadata (`organization_owner`) |
| 4 | Profile details: about, services, website, contact email, phone, location | signed in | the organization's row (`organization_account_save`) |
| 5 | Photo and hours | signed in | the organization's row |
| 6 | Review and submit | signed in | submitting names the owner (`organization_account_set_owner`), which is what asks them |

- **Saved and resumed.** Signed out, the name, kind, campus, address and "a code was sent" are kept on the device
  (`src/lib/organization-signup-draft.ts`; never the password), so closing the app returns to the same step. Signed
  in, the step reached is kept in the account's Auth metadata (`organization_step`) beside the pick, so the flow
  resumes on any device (`organizationResumeStep`). The signed-in steps stand in place of the tabs
  (`organization-closed.tsx`), as the old one-page form did.
- **Submitted means the owner is named.** There is no new column: `organizationSubmitted(state)` is
  `owner_status` in invited, accepted or declined. Before that nothing is sent to anyone.
- **After submission: the pending screen alone** (`organization-pending.tsx`): what the account waits for as three
  rows (Submitted, Your owner accepts, UniBuzz staff approve), the owner's card, Check again, Edit details (which
  pushes `/organization`, the editing forms), Log out; "Choose another owner" after a decline. The editing forms
  (`organization-account-panel.tsx`) no longer carry the status.
- **The owner is found by a live search** (`owner-picker.tsx`, migration 87 below): name, @username and photo before
  confirming, a pause of 350 ms between keystrokes and the request, each answer kept for the session. The same picker
  names another owner and starts a hand-over. While 87 is missing from a project the picker says so and takes the
  exact username instead, as before.
- **Hours are edited in the app** (`hours-editor.tsx`, a page sheet): each weekday open or closed, several ranges a
  day, open 24 hours, "Copy Monday to weekdays", the time zone, special dates. The helpers are in
  `packages/shared/src/business-hours.ts` (`addHoursRange`, `copyHoursDay`, `hoursSummary`, …); the format is the one
  the website already writes.
- **Services are chips** (`services-field.tsx`): suggestions to tap, a field that takes one or several separated by
  commas, a count out of 20, a tap to remove.
- **Look:** one accent colour; the flow's buttons are solid (`Button`'s new `plain`), without the aurora gradient.

## Migration 87 (`20261221000000_organization_owner_search.sql`, rollback beside it)

Needs 82 and 80. An organization account that is not open reads no profile and no student's photo, and anyone can
make one with any confirmed address, so the search is a function of its own that hands out as little as the task needs:

- `organization_owner_search(text)`: only for a confirmed organization account; only people who could be named
  (`organization_owner_eligible()`) on the organization's own campus; only id, name, username and the photo's
  address; two characters or more, matched from the start of the username or of a word of the name; six people a
  search; thirty searches an hour and a hundred a day (`hint = 'owner_search_limit'`).
- **Tightened on 2026-12-18, before any project had it** (the owner's word with the staging approval: pending
  organizations must not get round the campus rule): an account without its organization searches nobody (its
  campus could still be chosen once, so it was not one to search by; it is told to finish its details first), and a
  member of staff of another campus is found only by their whole username, never by the start of a name.
- `organization_owner_searches`: what each account's searches counted and showed. Closed to the API.
- `upload_visible()` gets one clause, `organization_owner_photo_visible()`: a photo opens to the account only for the
  people a search handed it in the last day, the owner it named, and the person it asked to take over.
- **What it costs in privacy, plainly:** before 87 a closed organization account could read no student. With it, a
  person who makes an organization account and confirms its address can look up, by the start of a name or username,
  the name, username and profile photo of eligible people at the campus it chose, up to six a search and a hundred
  searches a day. Every signed-in student already reads those three things of the same people; a business account
  and a signed-out visitor still read none.

## Migration 88 (`20261222000000_organization_photo_upload.sql`, rollback beside it)

Needs 82 and the Business portal's upload rule; not 87. **Found by the staging walk:** the photo step could not work.
Every upload of an organization account that is not open yet was refused ("new row violates row-level security
policy"), because the one rule every upload passes asked `business_uploads_ok()` alone (a student-side account, or a
business in standing). The released forms have the same refusal for a pending organization; no earlier check uploaded
as the account itself (the PGlite suites put the file in without the policies).

- `organization_upload_ok(bucket, name)`, a second clause of the restrictive insert policy
  `objects_business_uploads_insert`: a confirmed organization account adds files under
  `uploads/organizations/<its own id>/` and nowhere else, at most twenty while it is closed.
- Nothing to read opens: the file is its uploader's until a row shows it, and a closed organization's rows show to
  nobody else. An open organization uploads as before.

## Checked (2026-12-18 UTC, on this branch)

**On staging** (the owner's approval of 2026-12-18; production's state rebuilt there first: 83, 82, 84 to 86):

- `supabase/tests/staging/organization-owner-search.mjs`: **19 passed, 0 failed**. Through the real Auth, API and
  Storage and the apps' own queries: without 87 the apps see "no search" and a closed account reads no student or
  photo; 87 applied alone (1.6 s) and recorded; an exact username first; a match carries exactly id, name, username
  and photo address, no email; a photo opens only for people shown, for a day; profiles, classes, posts, hometown and
  people-to-follow stay closed; nobody outside the campus by name; the campus cannot be moved; thirty searches
  really made, then refused in the words the app reads, a hundred a day; the pick and the step kept in the account's
  metadata ask nobody; naming by the search's username invites once; rollback to the same schema object by object;
  87 again; every row removed.
- `supabase/tests/staging/organization-photo-upload.mjs`: **11 passed, 0 failed**: refused without 88, as production
  is; with it the picture goes up through the apps' upload code, the details take it, the account reads it back by a
  signed link; no other folder, account, depth or bucket; no student, other organization or signed-out visitor reads
  it; rollback to the same public schema and the same policy text; 88 again.
- **The app's whole sign-up, in Expo Go on the iOS Simulator with Metro pointed at staging** (flows 14 to 17 and
  `e2e/organization-signup-account.mjs`, two runs, one sandboxed email each): "Register an organization", step 1
  (the error for a missing name, a kind, Back keeping the answers), step 2 and the request for the code, the emailed
  code, **straight to step 3**; the live search (nobody for letters no one has; the two seeded people with name,
  @username and the first one's private photo; the pick on its card); step 4 (about, services by suggestion and by a
  typed list, the website given `https://`); **the app relaunched and opening on step 5**, Back showing step 4's
  answers; the hours sheet; the review with Edit and back; Submit; the pending screen alone ("Waiting for …"); the
  owner declining → "… declined" → Choose another owner → the editing forms' search → "Ask …" → "Waiting for …";
  accepting → "With staff for review"; a staff member with a second factor verifying → the tabs open, the profile
  showing the owner, services, hours and picture. With 88: a library photo picked in step 5 and in the editing form,
  uploaded and saved. Logging out from a step and in again resumed on the review. The database was read after each
  part: nothing is sent to anyone before Submit (no owner, no notification), one invitation per person named.
- **What the walk found, each fixed here:** (1) the photo upload refused for every account not open yet: migration
  88; (2) step 1 could send a campus it did not show (a campus kept in the device's draft that is no longer open for
  sign-ups; the account was then made without its organization and asked for its name again, which also works and
  was walked): the screen now sends only a campus it shows; (3) steps 2 and 6 said the sign-in address is "never
  shown on your profile" while the database starts the public contact email as that address (migration 82): they
  now say what the profile shows (`contactEmailLine()`), and step 4 changes it.
- **Staging afterwards:** every account, organization and file of the rehearsal deleted; the "Confirm signup" email's
  text put back; 88, 87, 86, 85, 84, 82, 83 rolled back; compared with the snapshot taken before: no migration added
  or gone, 12 accounts as before, the schema identical object by object, the email's text as before. What stays:
  four rows in the append-only audit logs. The mail sandbox has taken 23 of its 50 emails this month (2 by this walk).

**Offline:**

- `supabase/tests/organization-owner-search.test.mjs`: passes, 20 checks in the repository's order and 20 in
  production's (who is found and ranked, what is returned, the campus and nobody outside it by name, no search before
  the organization exists, the limits, whose photo opens and for how long, who is refused, the rollback restoring
  86's catalog exactly, 87 applied again).
- `supabase/tests/organization-photo-upload.test.mjs`: passes, 10 checks in each order (refused before 88; the
  picture and the details taking it; no other folder, account, depth or bucket; not unconfirmed; twenty files while
  closed; an open account as before; the rollback restoring the catalog and the policy's text; 88 again).
- `packages/shared/tests/organization-signup.test.mjs`: 12 tests (the steps, resuming, the pending screen's words,
  services, the hours helpers). `npm run test:shared`: 408/408, again after the rehearsal's fixes.
- `npm run check`: 9/9 tasks and four guards, again after the rehearsal's fixes (the account-access guard at 107
  rules: its two rules about the old one-page form now hold the new screens to the same things; the test-mail guard
  knows the organization sign-up's button, so flow 14 is the third app flow it holds to the sandbox).
- `npm run db:test`, after the rehearsal's fixes: 85/85 suites, 3,547 checks, none failing (about 45 minutes; 84/84
  and 3,523 before 88 and the tightening). Six older suites learned about 87 and 88: the five rollout rehearsals
  leave them out with the other migrations newer than the states they rebuild, and `business-hours.test.mjs` rolls
  88 back first and 87 before 82, whose tables it asks.
- The app in Expo Go on the iOS Simulator (iPhone 16e), **against a stand-in backend** (a temporary development
  screen answered the app's calls; nothing reached a real project): both halves of the flow walked by Maestro and
  read as screenshots, light and dark: step 1's error and its clearing, the draft resumed after a relaunch, the code
  screen and a refused code, the search (no match, matches, the pick), services by suggestion and by a typed list, the
  hours sheet, the review, submit, the pending screen in its three states, the editing forms, the hand-over's picker.

**Not checked:** nothing ran against production (87 and 88 are not there). No real phone, no VoiceOver, Android not
looked at; the emailed code was read from the sandbox, not from a real mailbox. The hand-over between two owners of
an open organization was not walked in the app again (its picker is the same component; migration 82's own checks
cover the database side). In the Simulator the system photo picker took a tap by position only, so no committed flow
picks a photo: that part was walked with temporary flows. The website's organization forms were not re-walked; with
88 a pending organization's picture uploads there too (the same policy), which was not looked at in a browser. On
the 6.1-inch iPhone step 1's Continue button starts below the fold with four kinds listed (the screen scrolls).

## Next steps

Production, on the owner's approval, in this order: a full backup; 87 applied alone, then 88 applied alone (neither
needs the other; each checked after it runs); PR #162 merged (deploys both sites; the website does not call the
search); the app update published to `preview` once the fingerprint matches the testers' build; then the record
(migrations, history, status) as a docs-only PR and this file retired. An app update published before 87 would
still work, with the username field in place of the search; before 88, the photo step is refused as it is today.
