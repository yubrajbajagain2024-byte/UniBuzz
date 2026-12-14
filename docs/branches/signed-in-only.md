# signed-in-only

- **Owner:** Sunil. **As of 2026-12-14:** branched from `main` at `7b73861` (PR #138). Written by an AI session. Kept
  local until 79 and 80 were live on production (2026-12-14); pushed then, PR #146, merged with the owner's approval.
- **Purpose:** UniBuzz becomes signed-in only, like Facebook or Instagram (the owner's request, 2026-12-13): someone who
  is not signed in sees only Log in, Sign up and the public pages (Privacy Policy, Terms of Service, Community
  Guidelines, Help & Support), on the website and in the app; a returning session goes straight to Home; logging out or
  a session that ends goes back to Log in. The database enforces it too, so neither a typed address nor a direct API
  request gets around it. Every password field gets an eye button to show or hide it (hidden by default). Then (the
  owner's request of 2026-12-14): a link opened signed out returns to its screen after logging in, and uploaded photos
  are private, so nobody signed out (or not allowed to see them) opens one by its address.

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

- **Links after logging in** (app): `src/app/+native-intent.tsx` hands every incoming link to `src/lib/link-target.ts`,
  which remembers it while nobody is signed in (for an hour, in memory); after a login the root layout opens it over
  Home. `appPathOfLink()` in `packages/shared/src/auth.ts` turns an Expo Go, `apartmentbook://` or https link into the
  app path and ignores the sign-in screens. The website already did this (`/login?next=`).
- **Private uploads, migrations 80 and 81** (`20261214000000_private_uploads.sql`, `20261215000000_uploads_bucket_private.sql`;
  rollbacks beside them, 81's first):
  - 80, the read rule: a file of the `uploads` bucket is read through the API (which Storage asks before it signs a
    link) by its uploader, by a signed-in person who can see something that shows it (`upload_visible()`, run as the
    reader so each table's row-level security decides: a post's audience, blocks, moderation, a story's expiry, a
    chat's members, a business apartment posted by a teammate), and by staff with their second factor
    (`upload_staff_reader()`); Buzz photos through `upload_buzz_visible()` (published, active threads only). Never
    signed out. Listing a folder follows it. The bucket stays public with 80 alone, so builds that load stored
    addresses keep working.
  - 81 makes the bucket private: a stored address (`…/object/public/uploads/…`, kept in every row) opens nothing.
  - Signed links expire on time. One item about 81 is kept out of this public repository until it is resolved (the owner has it).
  - `packages/shared/src/uploads.ts`: `uploadPathOf()`, `uploadSrc()` (the website's `/api/uploads/<path>`),
    `signUpload()` and `createUploadSigner()` (batches, reuse until five minutes before the hour, nothing kept across a
    sign-out).
  - Website and staff app: `/api/uploads/[...path]` checks the session, signs as the visitor and redirects (kept
    private by the browser for 50 minutes, `Vary: Cookie`); 401 signed out, 404 when refused.
    `apps/web/src/components/ui/image.tsx` wraps next/image (an ESLint rule forbids importing `next/image` elsewhere):
    uploads load through the route **unoptimized** (Next's optimizer caches for everyone, and Next advises it for images
    behind a sign-in), other pictures as before. Plain `<img>` and links to a photo use `uploadSrc()`.
  - App: `src/components/image.tsx` wraps expo-image's `Image` (signed source and placeholder, cached on the device under
    the file's path; `Image.prefetch` signs too); `scripts/check-image-imports.mjs` (in `npm run typecheck`) fails on a
    direct import. `src/lib/upload-links.ts` clears the links and the image caches on signing out or switching account.
  - Videos: posts', reels' and listing tours' play from Mux with public playback IDs, as before; chat videos and Snaps
    are in private buckets. Signed Mux playback needs a signing key and new settings: the owner's decision.

## Tests

- Offline (PGlite): new `supabase/tests/signed-in-only.test.mjs` (both orders: signed-out reads before 79, refused
  after; sign-up's calls still answer; students, the service role and the staff unchanged; new objects closed; a
  re-run; the rollback restoring `anon`'s exact privileges; 79 again). 79 added to the rollout suites' `AHEAD` lists
  (`LATER` in `discover-buzz-rollout`). Older suites that read as a signed-out visitor now expect a refusal, and those
  that replay older migrations (whose grants still name `anon`) run 79 after them: follows, shared-posts,
  private-follow-lists, profile-page, profile-privacy, course-groups, comment-threads, home-feed, business-hours,
  reels-feed-like-counts, discover-audience, discover, moderation-support, launch-checklist, admin-authority,
  business-portal.
- `packages/shared/tests/auth.test.mjs`: `isSignedOutPath()` and `appPathOfLink()`; `uploads.test.mjs`: the upload
  helpers and the signer.
- Offline (PGlite): `supabase/tests/private-uploads.test.mjs` (both orders: each folder's rule, audiences, blocks,
  deletion, replaced photos, story expiry, chats, shared cards, events, a business teammate's photo, Buzz held and
  active, hidden posts and the staff exception with and without the second factor or under a suspension, listing,
  function grants, 80 leaving the bucket public, 81, both rollbacks, both again); 80 and 81 in the rollout suites'
  lists.
- Staging, run 2026-12-14 on `campconnect-staging` (79, 80 and 81 left applied there):
  - `supabase/tests/staging/signed-in-only.mjs`: 14/14.
  - `supabase/tests/staging/private-uploads.mjs [--restore]`: 14/14 (before 80 the addresses open signed out; 80 alone
    keeps them open and lets a stranger sign a Global photo; after 81 nothing opens signed out, Ana reads hers, Cy the
    Global and profile photos only, Bo the Friends-only one too, listing, a replaced photo, uploads, moves and deletes,
    both rollbacks, both again, every row count and the bucket's file count back).
  - `apps/web/e2e/signed-in-only.mjs` (48/48) and `apps/web/e2e/private-uploads.mjs` (9/9) with Chrome
    (`PLAYWRIGHT_CHANNEL=chrome`) against `next dev` pointed at staging.
  - The app in Expo Go on the iOS Simulator against staging, signed in through the login form: Home's card, the post
    screen, Maya's profile and grid, and Leo's Friends-only story draw their private photos; the post's public address
    answers 400. Logged out, a post link opened while the app runs lands on Log in; logging in opens that post. A link
    that cold-starts Expo Go lands on Home after logging in: Expo Go starts a project at its root and drops a cold-start
    link's path (it ignores `dev-login` the same way), so that case needs a development or store build.

Results as of 2026-12-14 ([../testing.md](../testing.md)): `npm run test:shared` 333/333; `npm run db:test` 76 suites,
2860 checks, 0 failures; `npm run check` 9/9.
Earlier, signed out with no real project reachable: the website sent every student page to `/login` and served the
public pages; the app opened on Log in.

## Rollout

Each step below is a production write and waits for the owner's approval, one at a time, with a backup first.

1. 79 and 80 on production, each alone, a backup before each. **79 done 2026-12-14 16:20 UTC** (backup
   `before-migration-79`; checks in [../migrations.md](../migrations.md)); until step 2 the old website's pages open to
   signed-out visitors load empty. **80 done 2026-12-14 16:26 UTC** (backup `before-migration-80`): it changes nothing
   for builds that load stored addresses; every photo a row shows today is covered by its rule.
2. This branch's PR merged (the website and the staff app deploy) and an EAS update for the app (the guard, the link
   return and signed photos).
3. Once the update has reached people: 81 (the bucket private). **Done 2026-12-14 21:24 UTC** (backup
   `before-migration-81`; checks in [../migrations.md](../migrations.md)). Builds without the update show uploaded
   photos blank.
4. Left open: a recheck that old photo addresses stay refused signed out (the owner has the details); signed Mux
   playback for videos; the Help & Support page names no contact address yet. The link that cold-starts the app was
   checked on testers' phones after the update (the owner's report, 2026-12-14).
