# `organization-ownership-transfer`

Owner: Sunil. Branched from `main` at `69b8eb6` on 2026-12-18. **Pushed with PR #PRNUMBER open into `main` as of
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

## Done (as of 2026-12-19 UTC)

- The migration, its rollback (restores 82's nine functions word for word; the suite compares the catalog with a
  database at 88) and the PGlite suite `supabase/tests/organization-ownership-transfer.test.mjs`, in `db:test`.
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
  (append-only audit rows of the runs stay).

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
- In the app, a tap on Approve while the keyboard was up only closed the keyboard: fixed on the organization's page.
  The number pad covers most of "Confirm code" until the screen is scrolled, like the address change's code beside
  it: left as it is.

## Not checked, and why

- **Nothing on production**, its Reauthentication template and Auth settings included.
- A real phone, Android, dark mode. In the app: the owner's own form to start a request, a cancellation, a refusal.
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
- A transfer does not change the organization account's password or sessions; the notice tells it to change the password.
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
