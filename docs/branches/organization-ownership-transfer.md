# `organization-ownership-transfer`

Owner: Sunil. Branched from `main` at `69b8eb6` on 2026-12-18. **Local only as of 2026-12-18: not pushed, no PR,
nothing applied to staging or production** (the owner's brief: no production migration, no merge, no deploy; a push
would also build Vercel previews, so it waits for his word).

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

## Done (as of 2026-12-18)

- The migration, its rollback (restores 82's nine functions word for word; the suite compares the catalog with a
  database at 88) and the PGlite suite `supabase/tests/organization-ownership-transfer.test.mjs`, in `db:test`.
- `packages/shared`: `organization-transfer.ts` (the words and states every screen shows), the queries, the types.
- Website: the organization account's three-step panel with the code, the two people's cards on the organization's
  page, the owner's own form to start one, the sign-in address held meanwhile.
- App: the same three surfaces (`components/organization/organization-account-extras.tsx`, `app/organizations/[id].tsx`).
- Staff: the website's console (Events, Organizations) and the Master Admin Portal (Support) show the step, offer
  the approval only for an owner who cannot approve and only with a reason, and end any request.
- The browser walk `apps/web/e2e/organization-accounts.mjs` follows the new steps; migration 82's staging rehearsal
  skips its two-person checks where 89 is applied. **Neither was run** (both need staging).

Test results: [../testing.md](../testing.md).

## Not checked, and why

- **Nothing ran against real Supabase Auth.** The suite stands in the session's `amr` claim and Auth's
  reauthentication code. The code's stored form (SHA-224 of the address and the code, in
  `auth.users.reauthentication_token`, with `reauthentication_sent_at`) was taken from reading GoTrue's source, not
  from a project. Whether a hosted project lets the migration's functions read and clear that column is unverified
  too; it would fail loudly, not silently.
- **No screen was looked at**: the website, the app and both staff views are typechecked, linted and built, not seen.
  A signed-in look needs staging.
- The reauthentication email's wording is Auth's default template unless the project sets one.

## Judgment calls for the owner

- The code is Auth's reauthentication email, so no new mail secret or server is needed; its text is the project's
  "Reauthentication" template.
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

1. The owner's word to push and open the PR.
2. A staging rehearsal (a fresh staging token; one or two sandbox emails): 89 applied, the three confirmations through
   real Auth, the rollback, and the browser walk. Its script is not written yet.
3. Then production, on the owner's approval: backup, migration 89, merge, the app update.
