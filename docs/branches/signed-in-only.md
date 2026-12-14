# signed-in-only

- **Owner:** Sunil. **As of 2026-12-14:** branched from `main` at `7b73861` (PR #138). Written by an AI session. Kept
  local and unpushed until staging has passed and the owner has approved migration 79 for production.
- **Purpose:** UniBuzz becomes signed-in only, like Facebook or Instagram (the owner's request, 2026-12-13): someone who
  is not signed in sees only Log in, Sign up and the public pages (Privacy Policy, Terms of Service, Community
  Guidelines, Help & Support), on the website and in the app; a returning session goes straight to Home; logging out or
  a session that ends goes back to Log in. The database enforces it too, so neither a typed address nor a direct API
  request gets around it. Every password field gets an eye button to show or hide it (hidden by default).

## What changes

- **Migration 79** (`supabase/migrations/20261213000000_signed_in_only.sql`; rollback beside it in
  `supabase/rollbacks/`; needs nothing later than 78):
  - Takes every privilege in `public` away from `anon` (the API's signed-out role): tables, views, sequences and
    functions, including what `anon` received through `PUBLIC`. Signed-in students, the service role and the staff
    are unchanged (other roles that could call a function through `PUBLIC` get their own grant back).
  - Keeps for signed-out callers only what sign-up and the business join page need: reading `universities`,
    `allowed_email_domains()`, `university_for_email(text)` and `business_invite_lookup(text)`.
  - Changes the schema's default privileges so a table, sequence or function made later is not granted to `anon`.
    A new function is still executable by `PUBLIC` (Postgres's own default): a migration that adds one must
    `revoke all on function … from public, anon` and grant `authenticated` (supabase/CLAUDE.md).
  - Records `anon`'s privileges as they were in `public._anon_access_before_79` (closed to the API, row-level security
    on), so the rollback restores exactly them and then drops the record.
- **Website** (`apps/web`):
  - `src/proxy.ts`: every page sends someone without a session to `/login` (with `next`), except the public ones
    (`isSignedOutPath()` in `packages/shared/src/auth.ts`: login, sign-up, Forgot password, the reset page, privacy,
    terms, guidelines, support, the auth callbacks, `/api/`, `/.well-known/`, the sitemap, robots and the manifest).
    The business portal's host rules are unchanged.
  - `(app)/layout.tsx` checks the session again on the server (`getSignedInUserId()`), and `SignedOutWatch` sends an
    open tab to `/login` the moment the session ends (logging out in another tab, an expired refresh).
  - New `/support` page (Help & Support); the login and sign-up pages' footer links the four public pages; the sitemap
    lists only them.
  - `PasswordInput` (`src/components/ui/password-input.tsx`, the same file in `apps/admin`): an eye / eye-slash button,
    labelled "Show password" / "Hide password", on login, sign-up, the reset page, the business portal's three forms
    and the staff app's sign-in and password forms. Edge's own reveal button is hidden so there is one.
- **App** (`apps/mobile`):
  - `src/app/_layout.tsx`: `Stack.Protected` groups. Signed out, only `(auth)/login`, `(auth)/signup` and
    `(auth)/forgot-password` open (Log in is the first screen, not a sheet over Home); signed in, everything else.
    `reset-password` (a recovery link) opens either way. The splash stays up until the session is known, so Home never
    flashes for a signed-out person. Logging in or out moves between the groups by itself.
  - `scripts/check-route-guard.mjs`, run by `npm run typecheck`: fails when a screen file is not declared in the
    signed-in group, since Expo Router would add it unguarded.
  - `PasswordField` (`src/components/ui.tsx`) on login, sign-up and Change password; Help & Support, Privacy and Terms
    links under login and sign-up, and Help & Support in Settings → About.
  - Maestro: `e2e/flows/00-signed-out.yaml` (login first, the eye, a deep link landing on login, sign-up, Forgot
    password); `01-signed-in.yaml` logs in from the login screen.

## Tests

- Offline (PGlite): new `supabase/tests/signed-in-only.test.mjs` (both orders: signed-out reads before 79, refused
  after; sign-up's calls still answer; students, the service role and the staff unchanged; new objects closed; a
  re-run; the rollback restoring `anon`'s exact privileges; 79 again). 79 added to the rollout suites' `AHEAD` lists
  (`LATER` in `discover-buzz-rollout`). Older suites that read as a signed-out visitor now expect a refusal, and those
  that replay older migrations (whose grants still name `anon`) run 79 after them: follows, shared-posts,
  private-follow-lists, profile-page, profile-privacy, course-groups, comment-threads, home-feed, business-hours,
  reels-feed-like-counts, discover-audience, discover, moderation-support, launch-checklist, admin-authority,
  business-portal.
- `packages/shared/tests/auth.test.mjs`: `isSignedOutPath()`.
- Staging (not run yet): `supabase/tests/staging/signed-in-only.mjs [--restore]` (Auth settings read first; then 79
  applied, the REST API and GraphQL refused signed out, sign-up's calls, a student's reads and writes, an unconfirmed
  account refused, the rollback, 79 again, the cleanup); `apps/web/e2e/signed-in-only.mjs` in a browser against a site
  pointed at staging; the app's Maestro flows against staging.

Results as of 2026-12-14 ([../testing.md](../testing.md)): `npm run db:test` 75 suites, 2,821 checks, 0 failures;
`npm run test:shared` 324/324; `npm run check` 9/9. Signed out, with no real project reachable (a placeholder Supabase
address): the website's dev server sends `/`, `/messages`, a post, `/profile/me`, Housing, Buzz, Events, search,
Settings and the design page to `/login` (with `next`), answers the eight public pages, the sitemap and robots, and
the business portal's login; the eye button is on login, sign-up and the business login. The app on the iOS Simulator
opens on Log in, sends five signed-in deep links there, opens Sign up and Forgot password, and the eye shows and hides
a typed password. Staging is next.

## Rollout

1. Staging: the script, the browser check and the app, as above.
2. With the owner's approval: a full backup (`before-migration-79`), then 79 alone on production, then this branch's
   PR merged (the website deploys with it). The app's guard reaches installed builds with an EAS update (a production
   write, also on approval); until then an installed app signed out shows its screens empty, since the database
   refuses them.
3. Left open: a deep link opened signed out lands on Log in but does not return to the linked screen after logging
   in; the `uploads` bucket still serves a file to anyone who has its address (migration 60's decision); the Help &
   Support page names no contact address yet (none exists in the repo).
