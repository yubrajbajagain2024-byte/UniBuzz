# organization-signup-steps

- **Owner:** Sunil. **As of 2026-12-18 (UTC):** branched from `main` at `d4937fb`. Written by an AI session. Not
  pushed and no PR yet; migration 87 is on no project (not on staging, not on production).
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
  (`organization_owner_eligible()`) on its campus, staff from anywhere; only id, name, username and the photo's
  address; two characters or more, matched from the start of the username or of a word of the name; six people a
  search; thirty searches an hour and a hundred a day (`hint = 'owner_search_limit'`).
- `organization_owner_searches`: what each account's searches counted and showed. Closed to the API.
- `upload_visible()` gets one clause, `organization_owner_photo_visible()`: a photo opens to the account only for the
  people a search handed it in the last day, the owner it named, and the person it asked to take over.
- **What it costs in privacy, plainly:** before 87 a closed organization account could read no student. With it, a
  person who makes an organization account and confirms its address can look up, by the start of a name or username,
  the name, username and profile photo of eligible people at the campus it chose, up to six a search and a hundred
  searches a day. Every signed-in student already reads those three things of the same people; a business account
  and a signed-out visitor still read none.

## Checked (2026-12-18 UTC, on this branch)

- `supabase/tests/organization-owner-search.test.mjs`: passes, 18 checks in the repository's order and 18 in
  production's (who is found and ranked, what is returned, the campus, the limits, whose photo opens and for how long,
  who is refused, the rollback restoring 86's catalog exactly, 87 applied again).
- `packages/shared/tests/organization-signup.test.mjs`: 12 tests (the steps, resuming, the pending screen's words,
  services, the hours helpers). `npm run test:shared`: 408/408.
- `npm run check`: 9/9 tasks and four guards (the account-access guard at 107 rules: its two rules about the old
  one-page form now hold the new screens to the same things).
- `npm run db:test`: 84/84 suites, 3,523 checks, none failing (about 40 minutes). Six older suites learned about 87:
  the five rollout rehearsals leave it out with the other migrations newer than the states they rebuild, and
  `business-hours.test.mjs` rolls it back before 82, whose tables it asks.
- The app in Expo Go on the iOS Simulator (iPhone 16e), **against a stand-in backend** (a temporary development
  screen answered the app's calls; nothing reached a real project): both halves of the flow walked by Maestro and
  read as screenshots, light and dark: step 1's error and its clearing, the draft resumed after a relaunch, the code
  screen and a refused code, the search (no match, matches, the pick), services by suggestion and by a typed list, the
  hours sheet, the review, submit, the pending screen in its three states, the editing forms, the hand-over's picker.

**Not checked:** nothing ran against staging or production (87 is applied nowhere), so the real search, the real
sign-up email and code, resuming on a second device, the photo upload and a real owner's acceptance are untested end
to end; no real phone, no VoiceOver; Android not looked at. On the 6.1-inch iPhone step 1's Continue button starts
below the fold with four kinds listed (the screen scrolls).

## Next steps

1. The owner's word to commit, push and open the PR.
2. A staging rehearsal of 87 and a signed-in walk of the app there (needs a fresh staging token; one sign-up email
   through the mail sandbox).
3. Production, each on the owner's approval: 87 applied alone with a backup, then the PR merged, then the app update
   published. An update published before 87 still works, with the username field in place of the search.
