# `organization-ownership-transfer`

Owner: Sunil. Branched from `main` at `69b8eb6` on 2026-12-18. **Pushed with PR #167 open into `main` as of
2026-12-19 UTC; not merged, nothing on production.** Migration 89 was rehearsed on staging that day and rolled back
there. It waits for the owner's approval of the release (the steps are under "Next steps").

## Purpose

A secure change of an organization account's owner (the owner's brief, 2026-12-18), replacing migration 82's
two-person hand-over. Migration 89, `20261223000000_organization_ownership_transfer.sql`.

## What it does

A request is started from the organization account, or by the owner in place from their own account. It takes three
confirmations, in this order, and ownership moves only when the last one is given:

1. **The owner in place approves from their own account with their password typed again.** The apps sign in again
   (`confirmPasswordAgain()`), and the database reads the session's `amr` claim: a password, given in the last ten
   minutes. An owner who starts the request themselves approves by starting it.
2. **The organization account confirms a single-use code emailed to the address it is registered with.** The email
   is Supabase Auth's own reauthentication email (`supabase.auth.reauthenticate()`); the database checks the code
   against Auth's stored hash, only for a code asked for through the request (four a request, a minute apart, good
   for ten minutes), clears it when it is right, counts a wrong one, and ends the request at the fifth.
3. **The person asked accepts from their own account**, and must be a verified student or staff member in good
   standing at that moment (`organization_transfer_may_own()`); otherwise the request ends and nothing changes.

Around it: either person, or the organization account, cancels until it happens; a request ends by itself after 48
hours (checked on every step, and swept by pg_cron every ten minutes); one request at a time and one an hour for an
organization; the organization's sign-in address cannot change while a request waits; no request for an organization
that is not open (awaiting staff approval, unverified, hidden). Both people are told when it is asked, approved,
confirmed, done, cancelled, run out or ended. Every step is in the Trust & Safety audit log (`ts_audit`, which the
Master Admin Portal's audit view reads) as `organization.transfer_*`.

**An owner who cannot approve** (the account deleted, deactivated, or no longer verified): staff who may verify that
organization (the platform's staff, or a campus admin for their campus) approve step 1 in their place, with a reason
of ten characters or more kept on the request and in the audit log. The database refuses it for an owner who can
approve, and for a request that names the member of staff. Steps 2 and 3 still follow.

On completion, in one transaction: the organization's owner changes, the previous owner's membership (and so every
right over its page and events) is removed, the new owner is its owner member, and its content, followers, events
and editors are untouched.

**The organization's account is closed by the change, in the same transaction** (the owner's instruction of
2026-12-18, before the release: the previous owner must not get into the account with the password they know or a
session they left signed in). Its password is removed, Auth's sessions and second factors for it are deleted, its
phones' push tokens are forgotten. It opens again only this way:

1. The new owner sets a new password for the account (Forgot password, with the account's sign-in address).
2. The account, signed in with that password, shows a code (eight digits, ten minutes).
3. The owner types the code on the organization's page in their own account, with their own password typed again.
4. The account's password is typed once more, and the session is the account.

From then on, for that account, only a session that typed the approved password counts, and every later change of
the password closes it again until the owner approves the new one. So the password the previous owner knew, a
phone or browser they left signed in (a token outlives its deleted session by up to an hour, which is why the
database judges every request itself), and a reset through the organization's mailbox open nothing. A closed
session reads none of the account's notices, messages or the student side, changes nothing of the organization,
asks for no change of owner, registers no phone and cannot delete the account; the organization itself stays public
and untouched. An organization that never changed its owner is as before.

## Done (as of 2026-12-19 UTC)

- The migration, its rollback (restores 82's nine functions word for word, and the four of 82 and 88 that ask about a
  closed session; the suite compares the catalog with a database at 88) and the PGlite suite
  `supabase/tests/organization-ownership-transfer.test.mjs`, in `db:test`.
- **The account closed by the change** (added 2026-12-18 to 19, before the release): the migration's section 6, the
  closed panel and the owner's card on the website and in the app, the shared words and queries, and `/auth/ended`
  on the website, which forgets a session Auth has ended and shows the login page (without it such a browser was
  sent back and forth between a page and the login page until its token ran out).
- `packages/shared`: `organization-transfer.ts` (the words and states every screen shows), the queries, the types.
- Website: the organization account's three-step panel with the code, the two people's cards on the organization's
  page, the owner's own form to start one, the sign-in address held meanwhile.
- App: the same three surfaces (`components/organization/organization-account-extras.tsx`, `app/organizations/[id].tsx`).
- Staff: the website's console (Events, Organizations) and the Master Admin Portal (Support) show the step, offer
  the approval only for an owner who cannot approve and only with a reason, and end any request.
- **Staging, 2026-12-19 UTC** (results and counts: [../testing.md](../testing.md)): 83, 82 and 84 to 89 applied in
  production's order; the rehearsal `supabase/tests/staging/organization-ownership-transfer.mjs` through real sessions
  and Auth's own email; the browser walk `apps/web/e2e/organization-accounts.mjs` with the three confirmations on
  the real pages; the whole change once through the app on the iOS Simulator. Then the walk's accounts were deleted
  and all eight migrations rolled back, newest first: staging's schema, accounts, jobs and migrations are as before
  (append-only audit rows of the runs stay). **Done a second time with the account's lock, the same day:** the
  rehearsal (21 passed), the walk (30 passed, 1 failed: below), the two new screens in the app, and the same
  restore, compared with a snapshot taken before.

## What staging showed

- **Auth's `amr` claim is as the migration reads it.** A session from a one-time link has no password entry and
  approves nothing; the same person approves once the password is typed again.
- **Auth keeps the reauthentication code as SHA-224 of the address and the code** (`auth.users.reauthentication_token`,
  with `reauthentication_sent_at`): the code of a caught email matched, and the migration's function may read and
  clear the column on a hosted project. The code's length is the project's setting (8 digits on staging). If a later
  Auth version stored it differently, every code would read as wrong, never as right.
- **Auth sends an address change's emails before it writes the row.** The database refuses the change while a
  request waits, but after the emails have gone; nothing changes, and the apps hide the form meanwhile.
- Auth sends one reauthentication email a minute to an address, which is also the request's own spacing.
- Staging's "Reauthentication" email prints the code (`{{ .Token }}`). **Production's template is unread** (it needs a
  production token): it must print the code, or step 2 cannot be done there.
- **The lock through Auth itself.** The migration's function removes the account's password and deletes Auth's
  sessions for it inside the change of owner's transaction. Auth then refuses the password the account had and the
  renewal of its session; the token that session still holds answers nothing of the account's and changes nothing;
  the trigger on `auth.users` fires under Auth's own role; a session from a "Forgot password" link, and a login with
  the password it set, get the closed panel and a code, never the account; only the owner's approval, with the code
  and their own password, opens it, and a later reset closes it again.
- **The owner's "Approved" line vanished with the card on the website** (the walk's one failure): the page was
  refreshed in the same moment the answer arrived, so the line showed for an instant or not at all, though the
  approval was kept. Fixed: the line stays in the card's place until the page is opened again. The app always kept it.
- In the app the number pad covers "Your password" and the button on the owner's card until the page is scrolled or
  the keyboard closed, as on the code's other screens: left as it is.
- In the app, a tap on Approve while the keyboard was up only closed the keyboard: fixed on the organization's page.
  The number pad covers most of "Confirm code" until the screen is scrolled, like the address change's code beside
  it: left as it is.

## Not checked, and why

- **Nothing on production**, its Reauthentication template and Auth settings included.
- A real phone, Android, dark mode. In the app: the owner's own form to start a request, a cancellation, a refusal;
  the account closed by a change of owner itself (the app's look at the closed screen started from a changed
  password) and a wrong code on the owner's card.
- **The walk's hand-back check as one check with the lock**: its hand-back passed and its reopening failed on the
  vanished line; after the fix the reopening passed alone, and the whole walk was not run again.
- **The Master Admin Portal's Support card in a browser** (typechecked, linted and built only), and **staff approving
  in the place of an owner who cannot through a browser** (the database suite and the staging rehearsal hold the
  rule; the walk checks that the approval is not offered for an owner who can).
- Auth's own answer to an address change while a request waits: it sends two emails at once, which the sandbox's
  plan does not take. The guard is checked on `auth.users` directly.

## Judgment calls for the owner

- The code is Auth's reauthentication email, so no new mail secret or server is needed; its text is the project's
  "Reauthentication" template, which says nothing about a change of owner (the screen that asks for the code does).
- "Reauthentication" is the password typed again within ten minutes. Limits chosen: four codes a request, a minute
  apart, ten minutes each, five wrong tries.
- Only the organization account's address is held during a request, not the two people's own.
- An owner who cannot approve cannot cancel either; staff end the request.
- While an organization is unverified, an owner who accepted and can still answer is no longer replaced by the
  account naming someone else.
- Requests waiting under the old rule end when the migration runs (production had none in the backup of 2026-12-18).
- Organizations without an account (made by a student) are outside this: no account to start from, no address.
  `created_by` is empty by design on account organizations; the recovery path reads `owner_id`.
- **The account's lock** (2026-12-18): it applies to an organization from its first change of owner under this
  migration, for good. A hand-over made before the migration closed nothing: such an account keeps the password it
  had (production's count of them is read at the release). Every new password needs the owner's approval, which
  costs the owner one code each time the password changes; a forgotten password is therefore reset and approved
  again, never just reset.
- **What reading the organization's mailbox still allows:** asking Auth to reset the password (which closes the
  account for everyone until its owner approves a password), to move the sign-in address, or to add a second factor.
  None of it opens the account to that person, but it can lock the owner out until staff put it right by hand. The
  owner's card says to change the mailbox's password first. No screen and no staff function opens a stuck account.
- A closed session still reads what any signed-in account reads (the campuses, public events, who runs an
  organization) and its own organization's public row, and may search for owner-eligible people as any organization
  account may (migration 87's limits).
- The approval compares a session's record of when the password was typed (Auth's clock, whole seconds) with the
  database's clock: a password typed within the same second as it was set or approved is asked for once more.
- Between applying 89 and deploying this code, the old screens cannot approve a request: release them together.
- Typing the password signs the owner in again, which starts a session without a second factor: a member of staff
  who approves as an owner passes two-factor again before their next staff action.
- An account without a password (Google sign-in, off on production as of status.md's note) cannot approve until it
  sets one through Forgot password; the screens do not say so.

## Next steps

Each production step waits for the owner's approval; migration and code go out together.

1. A fresh production token and a full backup (`scripts/backup.mjs before-migration-89 --full`).
2. Read production's Auth settings: the "Reauthentication" template must print `{{ .Token }}` (set it only if it
   does not, which is a production write of its own), and look for a hand-over waiting under the old rule.
3. Apply migration 89 alone, check its objects, then merge the PR (which deploys the website and the Master Admin
   Portal) and publish the app's update to `preview`.
4. A docs-only PR with the record; this file's summary moves to [../history.md](../history.md) when the branch is
   deleted.
