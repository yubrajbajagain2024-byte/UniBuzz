# History

How UniBuzz got here, dated. Sources: git history and commit messages; production events also from
the owner's deploy notes. Each migration's production date is in [migrations.md](migrations.md);
open work is in [status.md](status.md).

## Names

- **Apartment Book** (2026-09): an apartments, roommates, marketplace and chat site for Texas State
  students. The name survives in identifiers (root CLAUDE.md, "Legacy names stay").
- **CampConnect**: the product's name in its docs and website until 2026-10-26. The separate staff
  app keeps the name **CampConnect Admin**.
- 2026-10-20: the app was renamed **UniBuzz** and its For you tab **Orbit** (`cbaad1a`).
- 2026-10-26: **UniBuzz** everywhere (`5bf3035`, merged into `main` in `fee2e8f`).
- The GitHub repository was renamed from `Apartment-Book` to `UniBuzz` (noticed 2026-10-27; the old
  URL redirects).

## Timeline

- **2026-09-07:** first commits (Yubraj): "Apartment Book: apartments, roommates, marketplace and
  chat for Texas State students". `step-1-brand-shell`, a first brand-and-shell pass, is never
  merged ([branches/step-1-brand-shell.md](branches/step-1-brand-shell.md)).
- **2026-10-09 – 10-25:** `step-home-feed`, the main feature line, merges as PRs #1 – #32: home
  feed, profiles, comments, sharing, messages, course chats, Snaps, calls, push, profile privacy,
  Expo SDK 58.
- **2026-10-18:** a full redesign is tried and undone the same day (`a817832`, `4e9502f`); what
  stays is one sheet and button family, Apple's type scale and the Aurora palette (`a60f8d6`,
  `a1cedf4`).
- **2026-10-20:** Buzz v2 ported from UniVerse, with the moderation engine and a staff console
  (`03842fd`).
- **2026-10-25:** calls paused behind a flag (`e39fd3e`); the business portal and migrations 38–40
  reach production; CampConnect Admin's four admin migrations reach production from `step-admin`;
  PR #33 (`business-portal-prelaunch`), PR #35 (`ankur/dev`), PR #37 (`ankur/owner-moderation`:
  Buzz v2 and Trust & Safety).
- **2026-10-26:** migrations 41, 42 (Ankur) and 43 reach production; from then on every push to
  `main` deploys production; `business-portal-prelaunch` merged again
  (`fee2e8f`); Android release build fixed (`2e0e445`); a stray root `app.json` committed by
  accident (`b09910d`, [branches/business-portal-prelaunch.md](branches/business-portal-prelaunch.md));
  PR #38 (`ankur/dev`: Discover, Orbit "+", profile menu); PR #40 (`listing-flow-redesign`, with
  `create-flow-redesign`: the camera-first create flow, post details, anonymous listings).
- **2026-10-27:** migration 45 reaches production; PR #41 (`ankur/dev`: an emoji no
  longer holds a Buzz for review); PR #42 adds the root `CLAUDE.md`; PRs #43 and #44 are opened
  from two merged branches and conflict with `main`; PR #45 restructures the AI documentation into
  one shared `CLAUDE.md` plus `docs/`; PRs #46 and #47 are opened from two more merged branches.
- **2026-10-30:** migrations 58, 59 and 60 reach production on their own, ahead of the Business v2
  release (19:30, 20:30 and 21:46 UTC); PRs #69 to #73 merge (Stories, their media, the upload
  folders and the full backup, the business portal made instant).
- **2026-10-31:** branch `events`: the app's bar becomes Home, Explore, Messages, Events, Profile,
  and the Discover tab becomes the search screen behind a magnifier beside the bell; migration 61
  (Events) is written and applied on staging, not on production. PR #74 merges it at 03:43 UTC
  (deployed; 61 still not applied). Sunil and Ankur may merge their own pull requests from then on
  ([decisions.md](decisions.md)).
- **2026-11-01:** PRs #77 to #81 merge (the app's viewers, bottom bar, Home's top edge, Settings, Explore's and Events'
  filters); migration 61 (Events) reaches production on its own, ahead of the Business v2 release (23:31 UTC).
- **2026-11-03:** the Business v2 release reaches production (00:19 UTC): 44, 46, 49 to 57 and 63 in one `db:setup`
  run, after a full verified backup; CampConnect Admin's Analytics and Business work from then on.
- **2026-11-02:** migration 62 (story actions) reaches production on its own (04:32 UTC). PR #60 merges:
  CampConnect Admin (`apps/admin`, from `step-admin`) is on `main` with its Analytics and Business sections
  (migration 63, not on production) and the rest of `step-admin` outside its migration files.
- **2026-11-15:** PR #112 merges `chat-redesign` (21:51 UTC): the app's Apple-style chat, tab labels side by side in
  every tab row, Home without dividers, photo zoom in the full-screen viewer, the video timeline and 2× hold, and the
  chat's message bar riding the keyboard (no migration; the website and CampConnect Admin deploy with only docs changed).
  The app reaches testers only with an EAS update.
- **2026-11-17 – 11-24:** PRs #113 to #117 merge `mobile-ui-beauty-filters` (the last 2026-11-24 22:13 UTC): the bottom
  bar and camera, beauty filters for photos (expo-gl, so iPhone build `d30b8306` of 2026-11-21), black full-screen viewers,
  Home as Orbit | Buzz, stories as a post's page, Orbit a card feed again (2026-11-24) and the viewer without its top
  shade. PR #116 brought migration 68 (a like on one's own story), not on production when it merged. The iOS EAS update
  `7da591cf` (2026-11-24) took `main` at `28f2b10` to build `d30b8306` on the testers' iPhones.
- **2026-11-25:** the project folder on the owner's Mac was deleted while disk space was freed; it was cloned again
  from GitHub (nothing pushed was lost; `apps/web/.env.local` and the local-only branch copies were). Migrations 68
  (a like on one's own story, 20:17 UTC) and 69 (likes, comments and who is going on events, 20:19 UTC) went live,
  after staging, a full verified backup and a zero-difference schema check; production then matched the repo at 73
  migrations.
- **2026-11-26 01:37 UTC (2026-11-25 19:37 CST):** migration 70 (`university-requests`) went live alone, with the owner's
  approval, closing a gap open since migration 1: any signed-in account could insert a `universities` row with any
  column through the API, `email_domain` included, which would have opened sign-up to that domain. Read-only checks first
  found no use of it (`txstate.edu` the only domain, no university added since the seed, the two non-university accounts
  the staff owner and a business owner). Before it: staging (19/19) and a full backup (`before-migration-70`, 222 files
  verified); after it: 13 read-only checks and `verify.mjs --live` with no difference (74 migrations). Students now request
  missing universities and the team reviews them in CampConnect Admin; Phase 0 of the Master Admin Portal roadmap.
- **2026-11-26 18:48 UTC:** PR #125 (`university-requests`) merged, deploying the website and CampConnect Admin (both
  production builds of `ea8ed03` ready and serving their addresses; signed out, `/settings/profile` and `/universities`
  redirect to sign-in). It brought Settings › Profile's "Ask us to add it" form with the student's own requests and
  replies, CampConnect Admin's Universities section (`/universities`: approve without an email domain, link, decline,
  audited), `requestUniversity` and `listMyUniversityRequests` in place of `createUniversity`, the PGlite suite
  `university-requests.test.mjs` (96 checks), and two staging scripts: `university-requests.mjs` and
  `admin-e2e-accounts.mjs` (the staging staff admin, staff moderator and student for the portal's browser check, which
  stay on staging; `delete` removes them). A first change to `hasBusinessRole()` was reverted before the merge:
  migration 63's `console_require_business_admin()` still asks for `profiles.role = 'admin'` on top of the staff role.
  The branch was deleted.

## The AI documentation

- 2026-10-26: an AI session drafts a `CLAUDE.md` in the worktree branch
  `claude/claude-md-documentation-0b8750` (never committed).
- 2026-10-27: every branch gets a `CLAUDE.md` with shared sections and a branch-specific §9; `main`'s
  arrives in PR #42. Each branch's copy differs, so merges conflict (PRs #43 and #44). The same day
  it is replaced by one shared root `CLAUDE.md` on `main`, folder files in `apps/mobile/` and
  `supabase/`, and these docs ([decisions.md](decisions.md), last row): PR #45, merged without a
  formal GitHub review (an independent AI review ran before it was pushed, and its findings were
  fixed). PRs #46 and #47 are then opened from two more merged branches; like #43 and #44 they carry
  only old copies (and, in #47, the stray `app.json`).

- 2026-10-28 04:07 UTC: PR #49 (UniBuzz Business v2) merged into `main`, 16 seconds after it was
  opened. Its description and this repository's docs said to apply migrations 49 and 50 first.
  Production's website therefore runs Business v2 code against a database without them (see
  status.md). The follow-up work (migration 51, now 55; video routes; review fixes) stays on
  `business-v2` for a new PR.

- 2026-10-28 19:03 UTC: PR #52 (`business-v2`'s third and fourth rounds: the fixes to 50, 55 and 56,
  the staging rehearsal and backup tooling, the production checklist) merged into `main`. None of
  49 to 56 is on production.

- 2026-11-02 05:28 UTC: PR #86 (`story-viewer-redesign`) merged into `main` by the owner: the story viewer redesigned.
  App only; the website's production deployment from it is Ready (its pages answer 200); testers get it with an EAS update.

- 2026-11-02: PR #60 (`admin-analytics-business`) merged into `main` with the owner's approval ("merge it if everything
  is good"): CampConnect Admin and its Analytics and Business sections, `step-admin`'s tooling, suites and README
  section, the staging scripts' two-factor sign-in. Migration 63 is not on production; the `campconnect-admin` Vercel
  project is still disconnected, so the merge deployed the website only (two messages changed there). The branch's
  file stays until the launch plan in it is carried out.
  The same day, with the owner's approval, the `campconnect-admin` Vercel project was disconnected from the repository: it
  builds `apps/admin`, which only `step-admin` has, so every other push failed there (docs/decisions.md).

- 2026-11-02: the `campconnect-admin` Vercel project reconnected to the repository (`vercel git connect`, with the
  owner's "reconnect and merge everything"), now that `apps/admin` is on `main`; its first deployment from `main` comes with PR #91
  (`admin-vercel-git`, the deploy rule and docs; a git-based ignore command was tried and dropped: `.vercelignore` strips `.git`).

- 2026-11-02 04:32 UTC: migration 62 (story actions) applied to production on its own, with the owner's approval,
  after staging (04:02 UTC, `staging/story-actions.mjs` 15/15) and a full backup checked against the live project
  (`before-migration-62`); one transaction through the Management API, its `_migrations` row with it; every check
  after passed ([migrations.md](migrations.md)). Story likes, replies and shares stop failing on production.

- 2026-11-02 03:57 UTC: PR #84 (`ankur/dev`) merged into `main` by Ankur: the offline rehearsal for Discover (44, 46)
  and Buzz (51 to 54) going live ahead of the release in two transactions, and PR #54's fix to 53 (a typed title stays).
  None of the six is on production. Its rehearsal starts from a production with 62 since `story-actions-fix` merged
  `main` in.

- 2026-11-01 23:48 UTC: PR #82 (`migration-61-live`) merged into `main` by the owner: migration 61 recorded as live, and
  the rollout rehearsals starting from a production that has it. Docs and tests only.

- 2026-11-01 23:31 UTC: migration 61 (Events) applied to production on its own, with the owner's approval, after its
  staging probe (13/13) and a full backup checked against the live project (`before-migration-61`); one transaction
  through the Management API, its `_migrations` row with it; every check after passed ([migrations.md](migrations.md)).
  From then on the app's Events writes (interests, saves, follows) work against production.

- 2026-11-01 23:18 UTC: PR #81 (`discovery-redesign`) merged into `main` by the owner: Explore's and Events' search and
  filters in three levels, Events' readable error before 61, a steady Profile grid. App only; the website redeployed
  without a change of its own; testers get it with an EAS update (owner's approval).

- 2026-11-01 20:18 UTC: PR #80 (`settings-redesign`, the owner's commit "Update UniBuzz features and UI") merged into
  `main` by the owner: the app's Settings as a menu of sections, each its own screen. App only; the website redeployed
  without a change of its own; testers get it with an EAS update (owner's approval).

- 2026-11-01 19:52 – 19:53 UTC: PRs #77 (`viewer-full-bleed`), #78 (`nav-velocity-collapse`) and #79
  (`home-full-bleed-top`) merged into `main` in that order by the owner: the app's viewers from the top edge over a
  blurred copy, the bottom bar collapsing by the speed of a scroll, and Home's feeds under the status bar. App only; the
  website redeployed without a change of its own; testers get them with an EAS update (owner's approval).

- 2026-10-30 21:46 UTC: **migration 60 (every upload folder its owner's to list; a post's photos from and with the
  post) applied to production on its own**, after 58 and 59, with the owner's approval: the first full backup
  (`2026-10-30-before-migration-60`: rows, accounts with their password hashes, 101 files, restorable with
  `scripts/restore.mjs`) and a read-only `verify.mjs --live` first. Signed out, listing any folder of the uploads bucket
  now returns nothing; public addresses still serve. The restore tool was rehearsed on staging the same day (5/5).

- 2026-10-30 21:03 UTC: PRs #70 (`stories-live`) and #71 (`stories-media`) merged into `main` by the owner; the
  website redeployed without a change of its own.

- 2026-10-30 20:50 UTC: `SUPABASE_SERVICE_ROLE_KEY` removed from Vercel's **Preview** environment (Production keeps
  it): a preview build of any branch no longer holds the production service key. Previews cannot run the Buzz write
  API or finish Mux uploads; nothing used them for that. The key itself was not rotated.

- 2026-10-30 20:30 UTC: **migration 59 (a story's photo and video) applied to production on its own**, after 58 and
  ahead of the Business v2 release, with the owner's approval: story photos in `uploads/stories/<author>/`, read through
  the API by their owner alone; photos and videos accepted only from the author's own uploads; a story's photo deleted
  with the story; the sweep at expiry, every ten minutes. JSON backup `2026-10-30-before-migration-59` and a read-only
  `verify.mjs --live` first. The two stories shared before it keep their photos in `posts/` until they expire.

- 2026-10-30 19:30 UTC: **migration 58 (Stories) applied to production on its own**, ahead of the Business v2
  release (44, 46 and 49 to 57 stay pending): the file as one query through the Management API, then its
  `_migrations` row, after the JSON backup `2026-10-30-before-migration-58` and a read-only `verify.mjs --live`
  showing production in the rehearsed state. Rehearsed the same day offline (`stories-rollout.test.mjs`: 58 after
  48, then the release after it, then 58's rollback alone) and on staging through the real API
  (`staging/stories.mjs`, 12/12; 58 stays on staging). PR #69 (`stories`) had merged at 17:26 UTC with the app's
  Stories and the migration; the app in Expo Go had shown "Not available yet" until the apply.

- 2026-10-29 07:18 UTC: PR #59 (`business-hours`: the public profile's preview from the sidebar, the Website button,
  opening hours; migration 57, not on production) merged into `main`; Vercel's production deployment finished at
  07:19 UTC.

- 2026-10-25: `4294c2f` gave the app's full-screen viewer the app's tab bar in place of its "Add comment…" bar; the
  merge `8951d46` (main into `business-portal-prelaunch`) the same night kept the older viewer and undid it, without
  anyone noticing until 2026-10-30, when `reel-viewer-actions` restored it (`floating-tab-bar.tsx` had kept its half).

- 2026-10-29 06:14 UTC: PR #58 (`business-inbox-pending`: the Inbox below Overview for a business awaiting review
  too; no migration) merged into `main`; Vercel's production deployment finished at 06:16 UTC.

- 2026-10-29 04:06 UTC: PR #57 (`business-inbox`: the business Inbox below Overview, with alerts and inquiry context;
  no migration) merged into `main`; Vercel's production deployment finished at 04:08 UTC. As merged, a business
  awaiting review had no Inbox in its sidebar (`business-inbox-pending` changes that).

- 2026-10-29 03:34 UTC: PR #56 (`business-sidebar`: the business portal's left sidebar, Billing and Settings pages;
  no migration) merged into `main` and so deployed.

- 2026-10-28, afternoon: read-only checks of production (owner's approval) found migration 47 applied
  on 2026-10-27 at 04:37 UTC although the docs listed it as pending, and no Supabase-managed backup
  (Free plan). A second independent review of the ad approval and payment rules found eight more
  problems in 55 and 56; fixed on `business-v2` and attacked again through the real API on staging,
  which was then brought to production's state (47 applied) and restored.

- 2026-10-28 07:06 UTC: PR #51 (`business-v2`'s second round: migrations 55 and 56, the video
  routes, the independent review's fixes) merged into `main`; production's website runs it, its
  migrations are not applied.

- 2026-10-28, from 08:20 UTC: staging (`campconnect-staging`) caught up to production's migrations
  (41, 42, 45 and the two admin migrations), then the Business v2 release (44, 46, 47, 49 to 56) was
  rehearsed on it and rolled back again, leaving it in production's state. The rehearsal found and
  fixed an ad trigger problem in 50 and 56 before either reached production (branches/business-v2.md).

- 2026-10-28 06:18 UTC: PR #50 (`ankur/dev`: Buzz threaded replies, top reply, prompt threads,
  categories) merged into `main` with migrations numbered 51 to 54. The two unmerged migrations on
  `business-v2`, 51 and 52 in its commit messages, were renamed to sort after them
  (`20261109000000_media_server_fields.sql`, `20261109000100_business_hardening.sql`): now 55 and
  56.

- 2026-11-03: PR #53 (`auto-hide-reports`: content 10 different people report is hidden, flagged for
  CampConnect Admin's Flagged page, its owner told, the hide audited) merged into `main` with its
  migration renamed from `20261110000000_…` (57, a timestamp `main` had taken for the business hours)
  to `20261116000000_report_auto_hide.sql` (64), after a merge of `main` that kept migration 62's
  story branches in the two Trust & Safety functions it replaces. Applied to production the same day
  (below).
- 2026-11-03 04:14 UTC: migration 64 (`20261116000000_report_auto_hide.sql`) applied to production
  alone, with the owner's approval, after a full backup (`before-migration-64`) and a zero-difference
  schema diff; every object checked after and the schema matching the repo exactly (migrations.md).
  CampConnect Admin's Flagged page works from then on.
- 2026-11-03: PR #95 (`admin-sections`) merged into `main`: CampConnect Admin's sidebar becomes nine
  sections (Dashboard, Users, Moderation, Content, Business & Ads, Analytics, Operations, Support,
  Administration), each section's pages as tabs; new pages Appeals, Events, System health, Email,
  Support requests, Issues and Settings; Alerts and Pending decisions on the dashboard; Verification
  on Users (docs/technical-reference.md, "CampConnect Admin: sections"). Migration 65
  (`20261117000000_console_health.sql`) applied to production at 05:02 UTC the same day, alone, with
  the owner's approval, after a full backup (`before-migration-65`) and a zero-difference schema diff;
  checked after, the schema matching the repo exactly (migrations.md).
- 2026-11-04 08:30–08:31 UTC: staging (`campconnect-staging`) brought to production's schema, with
  the owner's approval, for the `ads-delivery` staging run. Since the release rehearsal's rollback it
  lacked 15 migrations production has: staff invitations by email (applied outside the repo), 44, 46,
  49 to 57, 63, 64 and 65. First one dry run of all 15 in a transaction rolled back, then each in its
  own transaction with its `_migrations` row; no existing table's rows changed. Staging also keeps
  `pause-calls`' calls pause, which production does not have.
- 2026-11-03 21:25 UTC to 2026-11-04 09:14 UTC: `ads-delivery` merged into `main` by the owner in three
  PRs: #97 (every feed's first ad after the 3rd row, Sponsored reels in the app, the runtime version
  from the native fingerprint), #98 (the staging run's pause and resume), #99 (an ad keeping its slot
  when its listing is on the page; the staging and browser results). Each redeployed the website and
  CampConnect Admin; no migration; no EAS update.
- 2026-11-04: `pause-calls`' migration renamed from `20261116000000_calls_paused.sql` (64, the timestamp
  `main`'s live report auto-hide also has) to `20261118000000_calls_paused.sql` (66), with `main` merged
  into the branch; staging's `_migrations` row renamed with it (the objects were already there, and the
  migration shares no object with 64 or 65, so the order it ran in makes no difference). Not on production.
- 2026-11-05 01:12 UTC: PR #100 (`ads-delivery-followup`: `console-business.test.mjs`'s revenue check
  made daylight-saving proof, the docs brought up to `ads-delivery`'s merge) merged into `main` by the
  owner; then `main` merged into `pause-calls`.
- 2026-11-05 01:44 UTC: migration 66 (`20261118000000_calls_paused.sql`, calls paused in the database)
  applied to production alone, with the owner's approval, from `pause-calls` before its PR: a
  zero-difference schema diff and a full backup (`before-migration-66`) first, the file and its
  `_migrations` row in one transaction; checked after, the schema matching the branch exactly
  (migrations.md). From then on no new call can start, whoever asks; no call was open to end.
- 2026-11-05: the admin authority fix (`fix/security-2026-10-27`, local since 2026-10-27) brought up to `main`,
  its migration renumbered 67, rehearsed on staging with its rollback; with the owner's approval, step by step:
  a full backup, the website deployed from the branch (22:05 CST), then 67 alone on production (04:15 UTC,
  22:15 CST). The docs PR #105, merged at 22:14 CST, had redeployed `main`'s website over the branch's 17 seconds
  before; the portal's two-factor routing returned with this branch's merge.
- 2026-11-05 22:31 CST: PR #106 (`fix/security-2026-10-27`) merged into `main` by the owner; the website and
  CampConnect Admin redeployed (both Ready, 22:33 and 22:35 CST); read-only checks after it: the two-factor route in
  the build, migration 67's rule for each kind of account, the schema the same as `main`.
- 2026-11-05 01:50 UTC: PR #102 (`pause-calls`: migration 66 and its tests, `main` merged in) merged into
  `main` by the owner; 66 was already live.
- 2026-11-05 02:42 UTC: PR #103 (`ads-refresh`: a pull-to-refresh asks for the feed's ads again in the app's
  Orbit, Reels and Housing) merged into `main` by the owner; the website and CampConnect Admin redeployed
  (Vercel: both Ready, their production addresses on the new deployments).
- 2026-11-05: Android preview build `0493abcf` approved for testers by the owner (its APK checked: production's
  backend, calls hidden), its install link forwarded by the owner; at 03:13 UTC, with the owner's approval, an EAS update
  to the `preview` channel, Android only, from `main` at `d2bf09f` (group `c83f7fb4…`): the two ad fixes (an ad keeping
  its slot when its listing is on the page; a pull-to-refresh asking for the feed's ads again) reach that build only.

## Retired branches

When a branch is merged and deleted, add a line here (name, what it delivered, its PRs) and delete
its file in `branches/`.

- `fix/security-2026-10-27` (Sunil, 2026-10-27 to 2026-11-05): the business portal's admin authority, migration 67
  (first written as 48), the portal's two-factor page, `admin-authority.test.mjs`, the staging rehearsal
  `staging/admin-authority.mjs` and the browser check `business-admin-two-factor.mjs`; kept local until production was
  patched, then rolled out step by step (above). PR #106. Deleted after the merge, with its notes file.
- `pause-calls` (Sunil, 2026-11-02 to 2026-11-05): calls hidden in the app (PR #90) and migration 66, refusing new calls
  in the database (first 64). PRs #90 and #102. Deleted after the merge.
- `ads-delivery` (Sunil, 2026-11-03 to 2026-11-04): ads reaching students (the first ad after the 3rd row, Sponsored
  reels in the app, a promoted listing's ad keeping its slot), the runtime fingerprint, `ad-delivery.test.mjs` and the
  staging and browser ad checks. PRs #97, #98 and #99. Deleted after the merge.
- `ads-delivery-followup` (Sunil, 2026-11-04): `console-business.test.mjs`'s revenue check made daylight-saving proof,
  the docs after `ads-delivery`'s merge. PR #100. Deleted after the merge.
- `ads-refresh` (Sunil, 2026-11-04): a pull-to-refresh asking for the feed's ads again in the app's Orbit, Reels and
  Housing, `sponsored-ads-refresh.mjs`. PR #103; on testers' Android build with the EAS update of 2026-11-05 03:13 UTC.
  Deleted after the merge.
- `docs/ads-refresh-live` (Sunil, 2026-11-04): the docs after `ads-refresh` and `pause-calls`, Android build `0493abcf`
  and its EAS update. PRs #104 and #105. Deleted after the merge.
- `auto-hide-reports` (Yubraj, 2026-10-28 to 2026-11-03): the report auto-hide backstop, migration 64
  and its PGlite suite, the console's limitation note U1. PR #53. Deleted after the merge.
- `admin-sections` (Yubraj, 2026-11-03): the admin app's nine sections and their pages, migration 65 and its
  suite. PR #95. Deleted after the merge.
- `chat-redesign` (Sunil, 2026-11-06 to 2026-11-15): the app's Apple-style chat and tab rows (first brief), then photo
  zoom in the full-screen viewer, the video timeline and 2× hold, the chat's keyboard lift and Home without dividers
  (second brief); signed-in checks on staging with the seed's new chats and story. PR #112. Still on GitHub as of
  2026-11-15 (to delete).
- **2026-11-26 21:16 UTC (15:16 CST):** migration 71 (`admin-portal-phase-1`, the portal's one audit view and where staff
  actions came from) went live alone with the owner's approval, after staging (14/14) and a full verified backup
  (`before-migration-71`); 14 read-only checks and `verify.mjs --live` after it found no difference (75 migrations).
  Staff actions are recorded with their request context from then on; nothing changed for students or businesses.
- **2026-11-26 21:21 UTC:** PR #127 (`admin-portal-phase-1`, Phase 1 of the Master Admin Portal) merged, deploying the
  website and the portal (both production builds of `dd22694` ready and serving their addresses; the portal's browser
  check signed out against production passed: the name, the CSP with its nonce and `upgrade-insecure-requests`, no
  violation). It brought the name *UniBuzz Master Admin Portal* on screen (identifiers unchanged), `/audit` over the
  three logs with request details for owners and admins (migration 71, live since 21:16 UTC), the nonce
  Content-Security-Policy (zod jitless, every page rendered per request), one permission table for the navigation and
  page gates, `audit-feed.test.mjs` (62) and `tests/staging/audit-feed.mjs`. Found on staging and fixed before the
  merge: `upgrade-insecure-requests` broke a portal served over http, so it follows the portal's scheme. The branch
  was deleted.
- **2026-11-27 00:15 UTC (2026-11-26 18:15 CST):** migration 72 (`admin-portal-phase-2`, Phase 2a: campus scopes for
  the staff, default deny) went live alone with the owner's approval, after staging (17/17) and a full verified backup
  (`before-migration-72`); read-only checks and `verify.mjs --live` after it found no difference (76 migrations). The
  Campus Admin role exists with no permissions and nobody holds it; the role resolvers refuse roles they do not know;
  nothing changed for students, businesses or the current staff.
- **2026-11-27 00:21 UTC:** PR #129 (`admin-portal-phase-2`, Phase 2a of the Master Admin Portal) merged, deploying the
  website and the portal (both production builds of `3aa39ad` completed and serving their addresses at 00:24 UTC: the
  website's login page, the portal's under its name with a fresh script nonce, signed-out visitors sent to log in). It
  brought migration 72 (live since 00:15 UTC): the Campus Admin role with no permissions, `staff_campuses` (its people
  as `auth.users`, after staging found that a `profiles` key made every profile-to-university embed ambiguous), the
  role resolvers default-deny, the permission table in SQL (`staff_role_permissions`, `staff_can`,
  `staff_require_can`, `admin_my_permissions`), the portal reading it, `staff-scopes.test.mjs` (80) and
  `tests/staging/staff-scopes.mjs` (17/17). Phase 2b (migration 73) continues on `admin-portal-phase-2b` (PR #130). The
  branch was deleted.
- **2026-11-27 00:52 UTC (2026-11-26 18:52 CST):** migration 73 (`admin-portal-phase-2b`, Phase 2b: the moderation area
  scoped by campus) went live alone with the owner's approval, after staging (15/15) and a full verified backup
  (`before-migration-73`); the owner's report and flag answers identical before and after (hashed), read-only checks and
  `verify.mjs --live` with no difference (77 migrations). Campus admins (none exist yet) may use reports, flagged items
  and the content behind them for their own students only; nothing changed for students, businesses or the current
  staff.
- **2026-11-27 01:00 UTC:** PR #130 (`admin-portal-phase-2b`, Phase 2b of the Master Admin Portal) merged, deploying the
  website and the portal (both production builds of `18d3061` completed and serving their addresses at 01:04 UTC). It
  brought migration 73 (live since 00:52 UTC): reports, flagged items and the content behind them answering a campus
  admin for their own students only (content placed by its author's verified campus, never the row's or the profile's
  `university_id`), `campus-moderation.test.mjs` (58) and `tests/staging/campus-moderation.mjs` (15/15). Phases 2c and
  2d (74, 75) continue on `admin-portal-phase-2c` (PR #132) and `admin-portal-phase-2d` (PR #133). The branch was
  deleted.
- **2026-11-27 01:33 UTC (2026-11-26 19:33 CST):** migration 74 (`admin-portal-phase-2c`, Phase 2c: users, suspensions
  and appeals scoped by campus) went live alone with the owner's approval, after staging (14/14) and a full verified
  backup (`before-migration-74`); the owner's users, search, student page, restriction and appeals answers identical
  before and after (hashed), read-only checks and `verify.mjs --live` with no difference (78 migrations). Staff accounts
  belong to no campus; only owners and admins may suspend a campus admin; nothing changed for students, businesses or
  the current staff.
- **2026-11-27 01:40 UTC:** PR #132 (`admin-portal-phase-2c`, Phase 2c of the Master Admin Portal) merged, deploying the
  website and the portal (both production builds of `9cc6181` completed and serving their addresses). It brought
  migration 74 (live since 01:33 UTC): users, suspensions and appeals answering a campus admin for their own verified
  students only, staff accounts in no campus, `campus-users.test.mjs` (68) and `tests/staging/campus-users.mjs` (14/14).
  Phases 2d and 2e (75, 76) continue on `admin-portal-phase-2d` (PR #133) and `admin-portal-phase-2e` (PR #135). The
  branch was deleted.
- **2026-11-27 06:48 UTC (00:48 CST):** migration 75 (`admin-portal-phase-2d`, Phase 2d: events, organizations and the
  content browser scoped by campus) went live alone with the owner's approval, after staging (14/14) and a full verified
  backup (`before-migration-75`); the owner's events console and hidden content answers identical before and after
  (hashed), read-only checks and `verify.mjs --live` with no difference (79 migrations).
- **2026-11-27 06:49 UTC:** PR #137 (docs: PR #132's merge) and PR #136 (Next.js 16.4.3 to 16.4.6 in the website and the
  portal: seven moderate advisories fixed, and 16.4.3's `next build` refused to finish locally) merged with the owner's
  approval; both production builds of `68615c2` completed and serve their addresses (the portal's script nonce intact).
- **2026-11-27 07:00 UTC:** PR #133 (`admin-portal-phase-2d`, Phase 2d of the Master Admin Portal) merged, deploying the
  website and the portal (both production builds of `5ec437d` completed and serving their addresses). It brought
  migration 75 (live since 06:48 UTC): the campus calendar (events, organizations, feeds read-only) and hidden content
  answering a campus admin for their own campus only, `security.self` for their own account,
  `campus-events.test.mjs` (41) and `tests/staging/campus-events.mjs` (14/14). Phase 2e (76) continues on
  `admin-portal-phase-2e` (PR #135). The branch was deleted.
- **2026-11-27 07:11 UTC (01:11 CST):** migration 76 (`admin-portal-phase-2e`, Phase 2e: appointing campus admins)
  went live alone with the owner's approval, after staging (12/12, again after a review fix that keeps campus admin
  invitations' email addresses from moderators) and a full verified backup (`before-migration-76`); the owner's team,
  invitations and permissions identical before and after (hashed), read-only checks and `verify.mjs --live` with no
  difference (80 migrations). Owners may now appoint campus admins with their campuses.
- **2026-11-27 07:11 UTC:** PR #139 (npm overrides: `node-forge` 1.4.4, `typescript-eslint` 8.74.0; advisories 20 to 13,
  the rest inside Expo SDK 58's tooling, left for a mobile release with a native build) merged with the owner's
  approval; both production builds of `8160524` completed. PR #140 (docs: PR #133's merge and 76 on production) merged
  at 07:12 UTC.
- **2026-11-27 07:15 UTC:** PR #135 (`admin-portal-phase-2e`, Phase 2e of the Master Admin Portal) merged, deploying the
  website and the portal (both production builds of `ba60b7b` completed and serving their addresses, the portal's script nonce intact), and **Phase 2 is complete**. It brought
  migration 76 (live since 07:11 UTC) and the portal's side: a campus admin let in by permission alone, never by rank
  (default deny for any page or action naming no permission; a refused page sends them to their first section), the
  Campus Admin dashboard at `/` (reports, flags, appeals, organizations to verify, events, suspended students, all from
  scoped functions), their campuses in the header, owners appointing campus admins and changing their campuses on the
  Staff page; `StaffListRole`, `isPlatformRole` and `appointCampusAdmin` in `packages/shared`. Tests:
  `campus-appointments.test.mjs` (41, mutation-checked), `staff-roles.test.mjs` (5), staging
  `campus-appointments.mjs` 12/12, the browser check `apps/admin/e2e/campus-admin.mjs` 8/8 as staging's campus admin
  and `apps/admin/e2e/admin.mjs` as its admin and moderator. The branch and its file were deleted.
- **2026-11-27 07:45 UTC:** PR #141 (docs: Phase 2 complete) merged with the owner's approval.
- **2026-11-27 07:48 UTC (01:48 CST):** migration 78 (`admin-portal-phase-4`, Phase 4a: one standing for the staff
  across both sanction systems) went live alone with the owner's approval, ahead of 77. Until then only CampConnect
  Admin's own suspension ended staff powers; an account-wide Trust & Safety suspension or ban now does too
  (`staff_role_of()`, `admin_standing()`, `staff_require()`), and the portal sends such an account to `/no-access`.
  The branch was kept local and unpushed until then. Before it: staging 7/7, the portal's browser checks on staging, a
  full verified backup (`before-migration-78`); after it: the owner's answers identical (hashed), read-only checks and
  `verify.mjs --live` with no difference (81 migrations). Nobody's access changed (no staff member was sanctioned).
- **2026-11-27 10:37 UTC:** PR #143 (`admin-portal-phase-4`, Phase 4a) merged, deploying the website and the portal
  (both production builds of `4af1b89` completed). It brought migration 78 (live since 07:48 UTC) and the portal's
  `/no-access` for a sanctioned staff member.
- **2026-11-27 10:40 UTC (04:40 CST):** migration 77 (`admin-portal-phase-3`, Phase 3: universities in the portal)
  went live alone with the owner's approval, after 78, following staging (9/9) and a full verified backup
  (`before-migration-77`); the owner's answers and every university row identical before and after (hashed),
  read-only checks and `verify.mjs --live` with no difference (82 migrations). Owners and admins can now edit campus
  details in the portal; only owners open or close a sign-up domain.
- **2026-12-14 16:20 UTC (10:20 CST):** migration 79 (`signed-in-only`: signed in only) went live alone with the
  owner's approval. The API's signed-out role now reads only `universities` and calls only sign-up's three lookups;
  signed-in students, the service role and the staff keep exactly what they had. The branch was kept local and
  unpushed until 80 was live too. Before it: staging 14/14, a full verified backup (`before-migration-79`); after it: privileges compared
  with a snapshot, a visitor refused through the REST API, every row count as before, `verify.mjs --live` with no
  difference (83 migrations). Until the branch's PR deploys, the old website shows signed-out visitors empty pages.
- **2026-12-14 16:26 UTC (10:26 CST):** migration 80 (`signed-in-only`: who may read an uploaded photo) went live
  alone with the owner's approval, after 79. The bucket stays public until 81, so nobody sees a change yet. Before it:
  staging 14/14, a full verified backup (`before-migration-80`); after it: the rule's objects and grants, every row
  count as before, `verify.mjs --live` with no difference (84 migrations), and every file a row shows today covered
  by the rule (the 42 it does not cover are unused files and one Buzz post removed by moderation).
- **2026-12-14 16:41 UTC:** PR #146 (`signed-in-only`) merged, deploying the website and the Master Admin Portal
  (both production builds of `5649cea` succeeded). Signed out, both now send every page but the public ones to Log in
  (with `next`), and `/api/uploads/…` answers 401 (not cached). It brought 79 and 80 (live since 16:20 and 16:26
  UTC); 81 waits for the app's update.
- **2026-12-14:** before the app's EAS update, `fingerprint:compare` against the testers' builds (iOS `02f69997`,
  Android `0f72ddb9`, 2026-11-27) found one difference: the app's `typecheck` script, lengthened on `signed-in-only`
  to run the route and image guards. Expo counts `apps/mobile/package.json` scripts in the fingerprint, so no update
  would have reached an installed build. `mobile-typecheck-script` put the line back and runs both guards from the
  root's `typecheck` and `check`; both fingerprints then matched.
- **2026-12-14 16:51 UTC:** PR #147 (`mobile-typecheck-script`) merged, deploying both sites unchanged (both
  production builds of `ef30d22` succeeded). Then, with the owner's approval, an EAS update from `ef30d22` to the
  `preview` channel (iOS group `51dbb202`, runtime `13d1b42f…`, build `02f69997`; Android group `1743b68f`, runtime
  `cfe89d97…`, build `0f72ddb9`): the signed-in guard, links returning after login and signed photo links reach the
  testers' builds. The bundles name production's project, not staging's. 81 waits for the update to reach people.
- **2026-12-14 21:24 UTC (15:24 CST):** migration 81 (`signed-in-only`: the `uploads` bucket private) went live alone
  with the owner's approval, after the testers had taken the app's update and checked it (the owner's report). Uploaded
  photos now open only through links signed for a signed-in person who may see them. Before it: a full verified backup
  (`before-migration-81`), staging with the same code; after it: every file refused signed out at each kind of
  address, each account reading what it read before, `verify.mjs --live` with no difference (85 migrations).
- **2026-12-14:** `signed-in-only` (Sunil, written by an AI session) retired after PRs #146 to #148, with
  `mobile-typecheck-script` and `docs-eas-update-2026-12-14`; all three deleted. What it brought: signed in only on the
  website (`proxy.ts`, `isSignedOutPath()`) and in the app (`Stack.Protected`, `scripts/check-route-guard.mjs`), the
  database refusing signed-out callers (79); show/hide on every password field; a new Help & Support page; links opened
  signed out returning after login (`+native-intent.tsx`, `lib/link-target.ts`); private uploads (80's
  `upload_visible()`, 81's private bucket) shown through `/api/uploads/…` on the websites and a batch signer and `Image`
  wrapper in the app (`scripts/check-image-imports.mjs`). Tests: `signed-in-only` and `private-uploads` PGlite suites
  and staging scripts, the websites' e2e checks, the app on the Simulator against staging, testers' phones after the
  EAS update. Each migration went live alone after a full verified backup (docs/migrations.md has the checks).
- **2026-12-16 08:16 UTC (02:16 CST):** migration 83 (`buzz-students`: Buzz is students' own) went live alone with the
  owner's approval, before its branch was pushed. Until then a business account, calling the API by hand, could accept
  Buzz's guidelines, read Buzz and post a reply or a Global buzz through the website's write API; nothing in the apps
  offered it, and production's one business account had done none of it (no acceptance, buzz, reply or vote). Found
  while writing organization accounts (`organization-accounts`, draft PR #150), whose brief gives them no Buzz. Before
  it: a full backup (`before-migration-83`), staging 15/15; after it: both functions the migration's text, a student's
  session passing and the business owner's refused (docs/migrations.md has the checks).
- **2026-12-16:** `buzz-students` (Sunil, written by an AI session) retired after PR #151, merged at 09:47 UTC (merge
  `0efe672`; the website's and the Master Admin Portal's production builds completed, neither changed: SQL, tests and
  docs only), and deleted. What it brought: migration 83 and its rollback (`buzz_v2_account_ok()`, asked by
  `buzz_v2_me()` and `buzz_v2_assert_writer()`), `supabase/tests/buzz-students.test.mjs` (68 checks; it fails on a
  Buzz function the API can call that passes neither gate), `supabase/tests/staging/buzz-students.mjs`, and 83 in the
  five rollout suites' lists. It had a branch and a pull request of its own at the owner's request, so the record of a
  fix already live did not wait behind organization accounts (`organization-accounts`, draft PR #150) or share that
  feature's rollback. Before the merge: `db:test` 77 suites, 2928 checks, 0 failures; `npm run check` 9/9. Left open:
  organization accounts' own checks for that suite (they need migration 82's file, so they go into PR #150 once `main`
  is merged into its branch), and the website's write API still moderating a refused account's text before the
  database refuses it.
- **2026-12-17 09:10 UTC (03:10 CST):** migration 82 (`organization-accounts`: organization accounts and students'
  events) went live alone, on the owner's approval of the whole release given that morning (one approval for the
  backup, the migration, the mail, the merge and the app's update, at his request, in place of one a step). Before it:
  the read-only look (production the same schema as the repo without 82; Realtime's `send()` and `messages` there),
  a full backup (`before-migration-82`: 1,674 rows, 9 accounts, 108 files, 218 checksums equal); after it: the checks
  in docs/migrations.md, every row count as before, no rollback.
- **2026-12-17 09:13 UTC:** production's Auth mail moved from Gmail's SMTP and a personal mailbox to Resend's SMTP,
  sender `UniBuzz <noreply@unibuzz.win>`, and its "Change email address" email prints the code the apps ask for
  (`scripts/mail-production.mjs --apply --production`; the settings that decide who is confirmed untouched). Before
  it Resend accepted one message from that sender to its own test sink. The settings replaced are kept on the
  owner's Mac. Open that day: the owner's look at a real mailbox, and a DMARC record for `unibuzz.win`.
- **2026-12-17 09:16 UTC:** PR #150 (`organization-accounts`) merged, by the same approval (merge `c888408`, its tree
  the branch's at `86e37d2`), deploying the website and the Master Admin Portal; both production builds completed.
  Seen after it, signed out: the website's public pages answer, every other page goes to Log in, and Sign up offers
  "Register your organization"; the portal answers and sends its pages to its login; the API answers sign-up's three
  calls and refuses the rest. No signed-in check ran against production.
- **2026-12-17 09:20 UTC:** the app's update "Organization accounts and students' events (PR #150)" published to the
  `preview` channel from the owner's Mac at `c888408`: iOS group `c1c76291` on runtime `13d1b42f…`, Android group
  `92d7a8be` on runtime `cfe89d97…`, the runtimes of the testers' builds (`fingerprint:compare` matched both
  minutes before; the Mac's installed packages are PR #142's, which stayed a draft and unmerged). The bundles name
  production's project. After the release: every row count on production as before it but the migration's own row,
  no organization account yet. The production token used for the release was for that release alone.
- **2026-12-17:** `organization-accounts` (Sunil, written by an AI session) retired after PR #150 (merge `c888408`)
  and the docs-only PR #153 (merge `9c64bbe`), with `docs-organization-accounts-release`; both deleted at the owner's
  word. What it brought: organization accounts beside students' (their own sign-up with any address, a named and
  verified owner, a profile without Explore, class groups and Buzz, replies only in messages); Orbit by the account's
  confirmed address (a university address posts and interacts, another reads and posts events; a university address
  is kept, `organization_email_guard()`); a change of address confirmed by typed codes from both addresses; a
  hand-over that takes the person named and the owner in place, or staff for the owner; Events in three tabs with
  students' own, unofficial events and who posted each; a closed organization's content closing with it
  (`organization_author_visible()`, the write rule with `hint = 'content_unavailable'`, the closing announced once
  over Realtime so open screens drop it, "no longer available … Nothing was sent."); the staff views, with the
  portal's Content → Organizations; migration 82 and its rollback; `scripts/mail-sandbox.mjs` (staging's mail caught
  by a sandbox, and the guard that no test sends without asking it) and `scripts/mail-production.mjs` (production's
  mail through Resend). Tests: `organization-accounts.test.mjs` (284 checks, both orders) and the rest of `db:test`
  (78 suites), the unit tests in `packages/shared`, the account-access and test-mail guards, staging through the
  apps' own code (`supabase/tests/staging/organization-accounts.mjs`, 41 passed and 1 skipped on the final text),
  the website's and the portal's browser checks, three Maestro flows on an iPhone simulator. Left open: the owner's
  two looks with real mailboxes (an email of Auth's arriving; an organization's change of address by its own
  request, both codes: never seen leaving Auth, the sandbox's free plan taking one email at a time); a DMARC record
  for `unibuzz.win` and Resend's daily limit; Android, a physical device and VoiceOver; an opening the app missed
  shows after a restart; a card of a closed organization's post already in a chat keeps its snapshot; the portal's
  audit page names an organization's actions by their code names. Its file's last version, with every check and
  known gap: `git show 9c64bbe:docs/branches/organization-accounts.md`.
- **2026-12-17:** PR #155 (`organization-approvals-in-users`; Sunil, written by an AI session) merged on the owner's
  word, a few hours after the organization-accounts release, deploying the website and the Master Admin Portal (no
  migration; the merge's hash and the two builds are in git and on Vercel, not checked when this line was written).
  The owner had signed an organization up on production and found no way to approve it under Users: the review was
  under Support and Content only, and Verify stays off until the named owner has accepted. What it brought: the
  portal's Users pages mark an account that is an organization's own sign-in, show a notice and the tab Organization
  approvals with the count, and carry the review row and its buttons on the account's own page; every row that is not
  approved says whose move it is (`organizationReviewStep()` in `packages/shared`); Support lists what staff can
  decide now first. Tests: one unit test, and `supabase/tests/organization-approvals.test.mjs` (18 checks, production's
  order), which holds those words to what the database takes. The branch was retired with the merge. Left: a run in a
  browser against a database (staging's saved token was refused that day), the owner's look on production, and an
  account whose sign-up could not keep its details going unmarked under Users ([status.md](status.md)).
- **2026-12-17 11:52 UTC:** PR #156 (`events-appear-after-publishing`; Sunil, written by an AI session) merged on the
  owner's word of that morning (merge once the staging run passes; merge `a73d93c`, no migration), deploying the
  website and the Master Admin Portal: Vercel reported the portal's build done at 11:53 UTC and the website's at
  11:54 UTC, and signed out the website's Log in answered 200, `/events` sent to Log in, and the portal's Log in
  answered 200. The owner had published an event and not found it under Events. What it brought: the Events lists
  keep an event without an end while it is on (an all-day one for its day), where they dropped it the moment it
  started; For you ranks every event the reader may see, a student's and an organization's with the calendars'
  (the owner's rule of 2026-12-15, official only, revised by him: [decisions.md](decisions.md)), and asks for what
  people posted on its own, so the calendars' 200 soonest no longer crowd it out; the app's three lists read again
  when an event is published, edited, cancelled or deleted, where they waited for a pull or a restart. Tests: five
  unit tests, `supabase/tests/events-listing.test.mjs` (12 checks, production's order), and on staging before the
  merge the API suite (39 passed, 1 skipped), the website in a browser (7 of 7) and the app on the simulator
  ([testing.md](testing.md)). Production's row for the owner's own event was never read, so which cause hid it is
  not known. The branch was retired with the merge.
- **2026-12-17 11:57 UTC:** the app's update "Events: a published event shows at once, lists keep an event while it
  is on, For you takes students' and organizations' events (PR #156)" published to the `preview` channel from the
  owner's Mac at `a73d93c`, by the same approval: iOS group `36df8265` on runtime `13d1b42f…`, Android group
  `f3d5f767` on runtime `cfe89d97…`, the runtimes of the testers' builds (`fingerprint:compare` matched the iPhone
  build `02f69997` and the Android builds `0f72ddb9`, `acb51221` and `d3fb7af7`). Published with PR #142's packages
  installed on the Mac, as the update before it; PR #142 itself was not touched. Not looked at on a tester's phone.
- **2026-12-17 23:26 UTC:** migration 84 (`20261218000000_signup_flow.sql`, the sign-up flow) applied on production
  with the owner's approval of the whole release, alone, after a full backup
  (`~/CampConnect-backups/2026-12-17-before-migration-84/`, 222 checksums recomputed equal) and ahead of PR #158's
  merge; at 23:27 UTC production's "Confirm signup" email was given its code, above the link it already had
  (`scripts/signup-code-email.mjs --apply`), so the code step has something to enter and an older build of the app
  still confirms by the link. The reads before and after: [migrations.md](migrations.md), row 84. No rollback.
- **2026-12-17 23:30 UTC:** PR #158 (`signup-flow`; Sunil, written by an AI session) merged on that approval (merge
  `626413f`), deploying the website and the Master Admin Portal: Vercel reported the website's build done at 23:31
  UTC and the portal's at 23:32 UTC. Signed out, the website's `/signup` drew the role step, `?role=student` the
  account step, `/privacy` its two new paragraphs, `/welcome` went to Log in, and the portal's Log in answered 200.
  No account was signed up on production. What it brought: sign-up for students and professors as a short flow
  (role; the account, with the university named from the address and the address confirmed by an emailed code;
  major or department and class year; courses for a term, picked from the university's catalog; hometown and high
  school, each for suggestions only unless its owner shows it; bio and photo), every step after the account
  skippable with a "Finish your profile" prompt on Home for what was left, then people to follow ranked by what is
  shared (class year, major, courses, high school, hometown) and organizations to follow, each with why. A
  professor's role is the person's own word and is shown as "Professor (self-reported)"; what a hidden hometown or
  high school is used for is said in the step and in the Privacy policy ([decisions.md](decisions.md)). Tests:
  `signup-flow.test.mjs` (both orders) and the rest of `db:test` (81 suites), the shared units (392), and on staging
  before the merge, with 83 and 82 applied there first and everything put back after, the API suite (13 of 13), the
  website in a browser (12 of 12, with the older password-recovery and signed-in-only walks) and the app's two flows
  on the simulator ([testing.md](testing.md)). **Outstanding: the course catalog.** Texas State's list has no source
  file yet; a typed course code stands in and is not the finished catalog ([status.md](status.md)). The branch was
  retired with the merge; its staging helpers (`supabase/tests/staging/signup-flow.mjs`,
  `apps/web/e2e/signup-flow.mjs`, the app's flows 10 and 11 with `e2e/signup-flow-account.mjs`) stay for the next
  change to the flow.
- **2026-12-17 23:35 UTC:** the app's update "Sign-up as a short flow for students and professors, with people and
  organizations to follow (PR #158)" published to the `preview` channel from the owner's Mac at `626413f`, by the
  same approval: iOS group `3c87f920` on runtime `13d1b42f…`, Android group `2633151a` on runtime `cfe89d97…`, the
  runtimes of the testers' builds (`fingerprint:compare` matched the iPhone build `02f69997` and the Android builds
  `0f72ddb9`, `acb51221` and `d3fb7af7`); both bundles name production's project alone. Published with PR #142's
  packages installed on the Mac, as the updates before it; PR #142 itself was not touched. Not looked at on a
  tester's phone.
- **2026-12-18 02:01 UTC (2026-12-17 20:01 CST):** migrations 85 (`20261219000000_buzz_professors.sql`: Buzz refuses
  a member who signed up as a professor) and 86 (`20261220000000_follow_course_privacy.sql`: a suggestion never
  tells what its owner's Classes setting hides) applied on production with the owner's approval of the whole
  release, each alone (02:01:02 and 02:01:26 UTC), after a full backup
  (`~/CampConnect-backups/2026-12-18-before-migration-85/`, 224 checksums recomputed equal) and ahead of PR #160's
  merge. Production had no professor's account (all 11 profiles students), so nobody lost Buzz. The reads before
  and after: [migrations.md](migrations.md), rows 85 and 86. No rollback.
- **2026-12-18 02:02 UTC:** PR #160 (`professors-buzz-course-privacy`; Sunil, written by an AI session) merged on
  that approval (merge `1c264a9`), deploying the website and the Master Admin Portal: Vercel reported both
  production builds successful (the website's deployment at 02:04 UTC). Signed out, the website's Log in answered
  200 and `/privacy` drew its new sentence about courses and suggestions; the portal's Log in answered 200. No
  account was signed in or made on production. What it brought, the owner's three decisions after the sign-up
  flow's release and nothing else: a member who signed up as a professor keeps every other feature and has no Buzz,
  in the database (migration 85: the one question every Buzz function and moderated write asks) and on both apps'
  screens (no Buzz tab, page, composer or link; a notice instead); people to follow rank by every course two people
  share, Classes kept to "Friends" or "Only me" included, and neither the codes nor their number reach someone who
  may not open that person's Classes (migration 86); the check mark on posts, Reels and lists reads "Verified
  university email", not "Verified student". "Professor" stays the person's own word: the rule keeps out those who
  say they teach, not a professor who signs up as a student ([decisions.md](decisions.md)). Tests:
  `buzz-professors.test.mjs` and `follow-course-privacy.test.mjs` (both orders) and the rest of `db:test` (83
  suites), the shared units (396), and on staging before the merge, with 83, 82 and 84 applied there first and
  everything put back after, the two API suites (19 of 19 and 14 of 14), the website in a browser (8 of 8) and the
  app's flows 12 and 13 on the simulator ([testing.md](testing.md)). Not checked: VoiceOver for the new label, a
  real phone ([status.md](status.md)). The branch was retired with the merge; its staging helpers
  (`supabase/tests/staging/buzz-professors.mjs`, `follow-course-privacy.mjs`, `professor-e2e-accounts.mjs`,
  `apps/web/e2e/professor-buzz.mjs`, the app's flows 12 and 13) stay for the next change to either rule.
- **2026-12-18 02:07 UTC:** the app's update "Buzz stays students' own, suggestions keep hidden courses to
  themselves, the check mark's words (PR #160)" published to the `preview` channel from the owner's Mac at
  `1c264a9`, by the same approval: iOS group `5e075675` on runtime `13d1b42f…`, Android group `b5ea7e94` on runtime
  `cfe89d97…`, the runtimes of the testers' builds (`fingerprint:compare` matched the iPhone build `02f69997` and
  the Android builds `0f72ddb9`, `acb51221` and `d3fb7af7`); both bundles name production's project alone and hold
  the new label and the professor's notice. Published with PR #142's packages installed on the Mac, as the updates
  before it; PR #142 itself was not touched. Not looked at on a tester's phone.
- **2026-12-18 18:32 UTC (12:32 CST):** migrations 87 (`20261221000000_organization_owner_search.sql`: an
  organization account that is not open finds the person to name as its owner by a live search) and 88
  (`20261222000000_organization_photo_upload.sql`: such an account uploads its own picture) applied on production
  with the owner's approval of the whole release, each alone (18:32:37 and 18:33:16 UTC), after a full backup
  (`~/CampConnect-backups/2026-12-18-before-migration-87/`, 224 checksums recomputed equal) and ahead of PR #162's
  merge. No data changed: 87 adds an empty table and 88 one clause to the uploads' insert rule. The reads before
  and after: [migrations.md](migrations.md), rows 87 and 88. No rollback.
- **2026-12-18 18:34 UTC:** PR #162 (`organization-signup-steps`; Sunil, written by an AI session) merged on that
  approval (merge `0007335`), deploying the website and the Master Admin Portal: Vercel reported both production
  builds successful by 18:37 UTC. Signed out, the website's Log in, Sign up and `/privacy` answered 200 and `/`
  sent a visitor to Log in; the portal's Log in answered 200. No account was signed in or made on production.
  What it brought, the owner's request of 2026-12-18 and nothing else: **the app's** organization sign-up as six
  steps in the pattern of the student onboarding (name and kind; sign-in email and its code; account owner;
  profile details; photo and hours; review and submit), each saved and resumed, with a Back button and a progress
  line; the owner found by a live search showing name, @username and photo (migration 87: owner-eligible people of
  the organization's own campus, four fields, six a search, thirty searches an hour and a hundred a day), where
  the old field took a username and people typed a name; the hours editor in the app; services as chips; and the
  pending status on a screen of its own, apart from the editing forms. Submitting is naming the owner: nobody is
  told anything before it. The website's one-page form is unchanged. Rehearsed on staging before the merge, on
  production's state and with everything put back after: the two API suites (19 of 19 and 11 of 11) and the app's
  whole sign-up on the simulator by flows 14 to 17, from the emailed code to an open account. That walk found what
  the offline checks could not, fixed before the merge: an organization that is not open yet could upload nothing,
  in the forms released on 2026-12-17 as well (hence migration 88); step 1 could send a campus it did not show;
  two lines said the sign-in address is never shown. The search was tightened before any project had it (no search
  before the organization exists; another campus's staff only by their whole username). Tests: the two
  migrations' suites in both orders and the rest of `db:test` (85 suites, 3,547 checks), the shared units (408),
  `npm run check` ([testing.md](testing.md)). Not checked: anything signed in on production, a real phone,
  VoiceOver, Android, the website's forms after 88 ([status.md](status.md)). The branch was retired with the
  merge; its helpers (`supabase/tests/staging/organization-owner-search.mjs`, `organization-photo-upload.mjs`,
  `apps/mobile/e2e/organization-signup-account.mjs`, the app's flows 14 to 17) stay for the next change to the
  sign-up.
- **2026-12-18 18:39 UTC:** the app's update "An organization's sign-up in six steps: the owner by search, hours
  in the app, services as chips (PR #162)" published to the `preview` channel from the owner's Mac at `0007335`,
  by the same approval: iOS group `0be0e21e` on runtime `13d1b42f…`, Android group `6a7e821e` on runtime
  `cfe89d97…`, the runtimes of the testers' builds (`fingerprint:compare` matched the iPhone build `02f69997` and
  the Android build `d3fb7af7` at `eaddad4`, whose files the merge commit holds unchanged). EAS loaded its
  `preview` environment's public values for the export, and no local override file or variable was set; **the
  published bundles themselves were not read** (the export folder was removed before a look, and EAS's CDN refuses
  a download outside the app). Published from the packages installed on the Mac, whose native fingerprint is the
  testers' builds', as the updates before it; PR #142 itself was not touched. Not looked at on a tester's phone.
- **2026-12-18 23:33 UTC (17:33 CST):** PR #164 (`signup-courses-like-add-class`; Sunil, written by an AI session)
  merged on the owner's approval of the whole release (merge `822ec98`), deploying the website and the Master Admin
  Portal: Vercel reported both production builds complete by 23:34 UTC. Signed out, the website's Log in, Sign up
  and `/privacy` answered 200 and `/` sent a visitor to Log in; the portal's Log in answered 200. No account was
  signed in or made on production. **No migration.** What it brought, the owner's request of 2026-12-18 and nothing
  else: sign-up's course step is the profile's own "Add a class" form on the website and in the app (subject, course
  number, section, semester, meeting days and times, location), mounted from the Classes tab's component on each, so
  a class added at sign-up with its section joins the group chat of its university, semester, course and section,
  once, as it does from the profile (migrations 24 and 25, live since October); above the form a student reads
  "Class group chats automatically expire at the end of the semester. Connect with your classmates and make friends
  before the semester ends!"; a catalog, where a university has one (none has), fills the form in. The chats end
  with the semester by the database's daily job, the day after `term_end()` (31 May, 31 July, 31 December).
  Rehearsed on staging that day before the merge, staging put back and compared with a snapshot after: the suite
  17 of 17 (the class in its section's chat with one membership; a classmate in it once; another section another
  chat; no double membership; the semester's end run for a semester nobody else there has: chat, members and
  messages gone the day after, the classes kept; the job scheduled there, its last runs succeeded), the website's
  walk 12 of 12, the app's flows 10 and 11 on the simulator (flow 11 in two pieces, one selector of the flow's
  corrected between them). Offline: the new `signup-class-chats.test.mjs` 11 of 11, the shared units 409,
  `npm run check` ([testing.md](testing.md)). Production's `cron.job` was not read before the merge (no fresh
  production token had reached the Mac, and by the owner's choice the merge went ahead of the look); it was read
  41 minutes later, the entry of 2026-12-19 00:14 UTC below. Also not checked: anything signed in on production, a real phone, VoiceOver, days, times or a room
  picked on a screen ([status.md](status.md)). The branch was retired with the merge; the suite, the staging
  suite's class-chat checks and the walks stay for the next change to the step.
- **2026-12-18 23:37 UTC:** the app's update "Sign-up's course step is the profile's Add a class form, with the
  class chats' notice (PR #164)" published to the `preview` channel from the owner's Mac at `822ec98`, by the same
  approval: iOS group `3aec1692` on runtime `13d1b42f…`, Android group `7e675aba` on runtime `cfe89d97…`, the
  runtimes of the testers' builds (`fingerprint:compare` matched the iPhone build `02f69997` and the Android build
  `d3fb7af7` at `4b0f2ab`, whose files the merge commit holds unchanged). EAS loaded its `preview` environment's
  public values, no local override file or variable was set, and the bundler's cache was cleared first (Metro had
  served staging's keys that afternoon). **The exported bundles were read before the folder was removed:** each
  platform's names production's Supabase host and no other project's, carries the notice's sentence and no longer
  the old step's words. Published from the packages installed on the Mac, as the updates before it; PR #142 itself
  was not touched. Not looked at on a tester's phone.
- **2026-12-19 00:14 UTC (2026-12-18 18:14 CST):** production's scheduled jobs read, with a fresh token and the
  owner's approval, as the last step of PR #164's release; **read only, nothing written** (the approval allowed
  scheduling the job only if it was missing, and it was not). pg_cron 1.6.4 holds `course-groups-rollover` as
  migration 24 scheduled it: `15 9 * * *` (09:15 UTC every day), `select public.course_groups_rollover()`, active,
  as `postgres`; its last five daily runs (14 to 18 December) succeeded. The function it calls is, text for text,
  migration 25's on production, and `term_end()` migration 24's: it removes the chat of every course group whose
  semester ended before the day, and production's foreign keys take the chat's members, messages and group row
  with it and leave the class on the profile with its chat emptied. No API role may run it. Production had three
  course chats, all of Fall 2026, and none of an ended semester. **Not seen, and not seeable yet:** a chat deleted
  on production. No semester has ended since course chats went live there (2026-10-17), so the job's first deletion
  there is due on 2027-01-01 at 09:15 UTC; what ran for real is the same function for the day after a semester, on
  staging (one far semester) and in PGlite. Running it on production would delete students' chats or need test
  accounts there, so it was not done.
- **2026-12-19 05:15 UTC (2026-12-18 23:15 CST):** migration 89
  (`20261223000000_organization_ownership_transfer.sql`: an organization's owner changes only after three
  confirmations, and the change closes the organization's account until the new owner approves a password for it)
  applied on production with the owner's approval of the whole release, alone, after a full backup
  (`~/CampConnect-backups/2026-12-19-before-migration-89/`) and ahead of PR #167's merge. Read first: 88 the last
  migration there, no change of owner waiting and none ever made under migration 82's rule, and Auth's
  "Reauthentication" email printing the code in its subject and body. No data changed: it adds an empty table,
  functions, three triggers, three policies and a job that ends requests after 48 hours. The reads before and
  after: [migrations.md](migrations.md), row 89. No rollback.
- **2026-12-19 05:17 UTC:** PR #167 (`organization-ownership-transfer`; Sunil, written by an AI session) merged on
  that approval (merge `c0da1b7`), deploying the website and the Master Admin Portal: Vercel reported both
  production builds complete by 05:20 UTC. Signed out, the website's Log in, Sign up and `/privacy` answered 200,
  `/` and `/organization` sent a visitor to Log in, and the new `/auth/ended` to Log in as well (keeping a path
  inside the site, dropping an address outside it); the portal's Log in answered 200. No account was signed in or
  made on production, and no change of owner asked for there. What it brought, the owner's brief of 2026-12-18 and
  nothing else: a change of an organization account's owner started from the organization account or by the owner
  from their own; **three confirmations in order** (the owner in place with their password typed again; the
  organization account with a single-use code from Auth's reauthentication email, four codes a request, a minute
  apart, ten minutes each, five wrong tries; the person asked, who must be a verified student or staff member in
  good standing when they accept); cancelled by the account or either person, ended after 48 hours, one at a time
  and one an hour, none while the organization is not open, its sign-in address held meanwhile; staff approving the
  first step only for an owner who is deleted, deactivated or no longer verified, with a written reason; ownership
  moved in one transaction, the previous owner out of its people and its content, followers, events and editors
  kept; every step in the audit log and both people told; on the website, in the app, in the website's staff
  console and in the Master Admin Portal. It replaces migration 82's two-person hand-over. **By the owner's
  instruction of 2026-12-18, before the release, the change also closes the organization's account:** its password
  is removed, its sessions, second factors and push tokens go, and it opens only with a new password that the new
  owner approves from their own account (a code the account shows for that password, and the owner's own password
  again); every later password needs the same approval, so a reset through the organization's mailbox opens
  nothing by itself ([decisions.md](decisions.md)). The website also forgets a session Auth has ended
  (`/auth/ended`), where such a browser used to go back and forth between a page and Log in. Rehearsed on staging
  twice before the merge (the second time with the lock), on production's order of migrations and with everything
  put back and compared with a snapshot after: the API rehearsal through real sessions and Auth's own email (21
  passed, 0 failed, 1 skipped), the website's walk (30 passed, 1 failed, 1 skipped), the three confirmations and
  then the closed screen, the owner's approval and the opened account in the app on the simulator. The walk's one
  failure was the owner's "Approved" line leaving the website's page with the card as the approval landed (the
  approval was kept): fixed before the merge, and that part passed run alone; the whole walk was not run again.
  Offline: `db:test` (87 suites, 3,646 checks), the shared units (421), `npm run check`
  ([testing.md](testing.md)). Not checked: a change of owner on production, a real phone, Android, the portal's
  Support card and staff approving in an owner's place in a browser ([status.md](status.md)). What staging showed
  and stays true: Auth's session claim (`amr`) carries a password entry only for a typed password, and Auth keeps
  the reauthentication code as SHA-224 of the address and the code, which is what the migration reads (a later Auth
  that stored it differently would make every code read as wrong, never as right); Auth sends an address change's
  emails before it writes the row, so the database's refusal of a change while a request waits comes after them.
  The branch was retired with this record; its helpers (`supabase/tests/staging/organization-ownership-transfer.mjs`,
  the walk's change-of-owner checks, the account tool's `recover` and `password`) stay for the next change to the rule.
- **2026-12-19 05:22 UTC:** the app's update "An organization's owner changes by three confirmations; its account
  stays closed until the new owner approves its password (PR #167)" published to the `preview` channel from the
  owner's Mac at `c0da1b7`, by the same approval: iOS group `3bb818e2` on runtime `13d1b42f…`, Android group
  `6260442b` on runtime `cfe89d97…`, the runtimes of the testers' builds (`fingerprint:compare` matched the iPhone
  build `02f69997` and the Android build `d3fb7af7` at the merge commit). EAS loaded its `preview` environment's
  public values, no local override file or variable was set, and the bundler's cache was cleared first (Metro had
  served staging's keys that evening). **The exported bundles were read before the folder was removed:** each
  platform's names production's Supabase host and no other project's, and carries the closed screen's title, the
  owner's "Approve the password" and the new functions' names. Published from the packages installed on the Mac,
  as the updates before it; PR #142 itself was not touched. Not looked at on a tester's phone.
