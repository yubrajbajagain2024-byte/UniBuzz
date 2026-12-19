# supabase/ — database instructions

How to change and ship the database. The root [CLAUDE.md](../CLAUDE.md) has the shared rules; each
migration's production status is in [docs/migrations.md](../docs/migrations.md).

## Access rules

- **Signed in only (migration 79).** The API's signed-out role, `anon`, has nothing in `public` except reading
  `universities` and calling `allowed_email_domains()`, `university_for_email(text)` and `business_invite_lookup(text)`
  (sign-up and the business join page). Grant new tables, views, columns and functions to `authenticated`, never
  `anon`; a new function is executable by `PUBLIC` until you `revoke all on function … from public, anon` (Postgres's
  default, which a schema default cannot change without breaking extensions). `tests/signed-in-only.test.mjs` fails on
  anything `anon` can reach beyond that list. A replayed older migration in a test re-grants `anon`: run 79 after it.
- **Organization accounts (migration 82)** are `profiles.role = 'organization'`. Until staff verified the organization
  and the owner it named accepted, the account is as closed as a business on the student side: `student_side_ok()` is
  false for it and `block_business_social_writes()` refuses it. Open, it is a student-side account without the
  listings and classes: `explore_side_ok()` in a restrictive read policy and a `*_block_organization` trigger on each
  of those tables. A new student-side table asks `student_side_ok()` in its policies (or takes the trigger); a new
  Explore table also takes the `explore_side_ok()` policy and the trigger; a table that mixes kinds is split by kind,
  as `saved_listings` is (saved posts stay). An organization's profile fields are its organization's
  (`organizations_sync_profile()`), and an account's organization shows only once it is open (`organizations_account_scope`).
  **What it posted shows with its profile:** `feed_posts`, `post_comments` and `stories` each carry a restrictive read
  policy asking `organization_author_visible(<author column>)`, so a closed account's content is hidden from students and
  returns when it opens again. A new table whose rows students read under their author's name takes the same policy, or
  a closed organization's row reaches a screen without its author; a function that hands out a name with the definer's
  rights asks it too (`can_view_profile_section()` does, for "Liked by").
  **Hidden, it takes nothing new:** a like, comment, reply, vote, save, view, report, card in a chat or follow aimed at
  it by a person who may not read it is refused by a `<table>_block_hidden_organization` trigger
  (`block_hidden_organization_writes()`, which asks `organization_target_visible()`); its owner and staff pass, and
  taking something back is never refused. A new table that holds an interaction with a post, a comment, a Story or an
  account takes the trigger: the older checks (`can_see_feed_post()`, `target_visible()`) do not know this rule.
  Its refusal carries `hint = 'content_unavailable'`, which is what the apps read to say "no longer available" and take
  the post off the screen (`isContentUnavailable()` in `packages/shared`; never the sentence or the code, which other
  rules share): keep the hint on any new refusal of this kind, and give it for a closed organization's content alone
  (a first chat with a closed account, `conversation_members_skip_organization()`, carries it too).
  **A closing is announced once:** `organizations_announce_visibility()` sends the account, its owner and whether it is
  open on Realtime's private topic `organizations:visibility` whenever the three conditions' answer changes, so screens
  left open drop its content without a query. Only the database speaks there: who may listen is the select policy
  `organization_visibility_select` on `realtime.messages` (`organization_visibility_listener()`: student-side accounts
  that are not staff), and the topic must never get an insert policy. A new way for an account to close must change
  that trigger's condition with `organization_author_visible()`. `realtime` is not in PGlite: the migration asks for
  it with `to_regprocedure` / `to_regclass`, and the suite stands one in.
  **Orbit by address:** an organization posts and interacts on Orbit only while its account's confirmed address is at
  its own campus's domain (`organization_orbit_ok()`); otherwise it reads. A new table that holds an Orbit post or
  interaction takes the `*_block_organization_orbit` trigger (`block_organization_orbit_writes()`; events' likes and
  comments pass). A change of owner that is waiting lives in `organization_handovers`, closed to the API; its one
  request an hour is counted in `organization_handover_asks`, closed too, and never in `owner_invited_at` (the
  owner's first invitation). **It takes three confirmations in order (migration 89):** the owner in place with a
  password given in the last ten minutes (`organization_recent_password()`, from the session's `amr` claim), the
  organization account with the code of Auth's reauthentication email (checked against
  `auth.users.reauthentication_token`, only for a code the request counted), and the person asked, who must pass
  `organization_transfer_may_own()` when they accept. Ownership moves in `organization_transfer_accept()` alone: a
  new way to change `organizations.owner_id` of an open organization must not go around the three, and staff approve
  the first only where `organization_owner_cannot_approve()` says the owner cannot, with a reason. A step that ends a
  request answers with a status instead of raising, so the ending is kept. PGlite has neither the claim nor Auth's
  code: the suite stands both in (`as(uid, fn, { amr })`, a hash written to `auth.users`).
  **The change closes the account (migration 89):** `organization_account_shut()` removes its password, deletes
  Auth's sessions and second factors for it and its push tokens, and keeps a row in `organization_account_access`
  (closed to the API). For such an account a session counts only while `organization_session_shut()` is false: the
  owner approved a password from their own account (`organization_account_approve()`, with their own password again
  and the code `organization_account_code()` gave a session that typed that password), the password is still that
  one (a fingerprint of Auth's hash), and the session typed it after the approval. `student_side_ok()` asks it, so a
  table that asks `student_side_ok()` is covered; **a new function or policy that lets an organization account read
  or change something of its own outside that (its organization, its notices, its files, a change of owner) must ask
  `organization_session_shut()` too**, and nothing but the owner's approval may write `approved_password`. Sessions
  and the password live in Auth's tables, which the definer functions reach; a trigger on `auth.users` keeps when the
  password last changed (it swallows its own errors: Auth must never fail on it) and another refuses a closed
  session deleting the account. PGlite has neither `encrypted_password` nor `auth.sessions`: the suite adds both. An
  organization's university address never moves to another kind (`organization_email_guard()` on `auth.users`): to
  change one by hand, set `app.organization_email` to `on` in the same transaction.
  **A closed account finds its owner through one function (migration 87):** `organization_owner_search(text)` is the
  only way an organization account that is not open reads another person, and anyone can make such an account. It
  hands out owner-eligible people of the organization's own campus (a member of staff from elsewhere only for their
  whole username), their id, name, username and photo address and nothing else, only once the account has its
  organization (whose campus it cannot change afterwards), for two characters or more, six a search, thirty searches
  an hour and a hundred a day (counted in `organization_owner_searches`, closed to the API). Their photos open to it
  through `organization_owner_photo_visible()` in `upload_visible()`: the people a search handed that account in the
  last day, the owner it named, the person it asked to take over. Do not widen what it returns or loosen a limit
  without working out what a made-up organization account could then list.
  **A closed account uploads one thing (migration 88):** its own picture, as files under
  `uploads/organizations/<its id>/`, at most twenty while it is closed (`organization_upload_ok()`, the second clause
  of the restrictive insert policy `objects_business_uploads_insert`, beside `business_uploads_ok()`). Every other
  folder and bucket stays refused until the account opens. Test an upload as the account itself (a row put into
  `storage.objects` inside `as(<the account>, …)`): one inserted without it skips the storage policies and proves
  nothing about them.
- Closed to the API entirely, read only through `security definer` functions: `user_activity`, the
  `buzz_*` tables, `snaps`, `staff*`, `account_restrictions`, `media_jobs`, `event_feeds` (staff
  read and write them through `events_console_*`; the website's sync uses the service role),
  `university_requests` (students through `request_university()` / `my_university_requests()`, staff through
  `console_*university_request*`), `audit_request_context` (where staff actions came from: written by the audit logs'
  triggers, read only by `console_audit_feed()` for owners and admins), `staff_campuses` (a campus admin's universities,
  migration 72: read by `staff_can()`, `admin_my_permissions()`). `universities` is read by everyone and written by no API role (migration 70):
  its `email_domain` decides who may sign up, so only the owner, the service role and staff functions write it.
  `event_engagement` is written by `record_event_click()` alone and read by its own student.
  `anonymous_listing_owners` is readable by the poster alone. The `uploads` bucket is private (migration 81): a file
  is read, listed and signed for its uploader (migration 60) and for a signed-in person who can see a row that shows it
  (`upload_visible()`, migration 80, run as the reader; staff with their second factor see all). A new table or column
  that holds an upload's address must be added to `upload_visible()`, or its photo is blank for everyone but the
  uploader. A post's and a story's photos must be their author's own uploads. Buzz anonymity depends on only the
  `buzz_v2_*` functions deciding what leaves the database. **Buzz is students' own (migration 83):** a new Buzz function
  the API can call starts with `buzz_v2_me()` or `buzz_v2_viewer()`, and a new server write with
  `buzz_v2_assert_writer()`; they refuse accounts that are not students' (`buzz_v2_account_ok()`: a business's, an
  organization's, and since migration 85 a member whose `academic_role` is professor), and
  `tests/buzz-students.test.mjs` fails on a Buzz function that asks neither.
- **Hometown and high school are personal (migration 84).** They live in `profile_background`, closed to the API:
  the person reads and writes their own through `my_background()` / `set_background()`, and another person gets only
  what its owner switched on, through `shown_background()`. A function that uses another person's hidden one to rank or match
  (`people_to_follow()`) must never return it, or anything that names it: it hands back
  only what the caller may already see of the other person (a shown field; the courses the two share, their number
  included, only when `can_view_profile_section(…, 'classes')`: migration 86. Every shared course ranks, "Only me" too). `course_catalog` is read by student-side accounts and written by no API
  role (`course_catalog_import()`, internal). `profiles.academic_role` (student or professor) is a label the person
  gives at sign-up, never a permission: no policy or function may grant anything by it. It may only take away, as
  Buzz does for a professor (migration 85), and such a rule keeps out those who say they teach and nobody else:
  anyone may say student, so never treat the label as proof of who someone is.
- **Since migration 22, `profiles` and `notifications` are granted column by column.** A migration
  that adds a column to either must also
  `grant select (that_column) on public.<table> to authenticated` (not `anon`, since 79), or the API cannot read it
  and `select *` on that table fails. Never grant SELECT on the whole table.
- Helpers the API must not call: `revoke all on function … from public, anon, authenticated`. `staff_*` functions are
  always internal (`tests/permissions-audit.test.mjs` checks it); the portal's API ones are `admin_*` or `console_*`.
- **PostgREST reads a table whose primary key is two foreign keys as a many-to-many link** between their tables, even
  when the table is closed to the API. A second link between two tables the apps already embed (a profile's
  university) makes that embed ambiguous (`PGRST201`) and breaks the apps: point such a table's people at `auth.users`,
  not `profiles` (migration 72's `staff_campuses`; it broke staging's profile embeds for about 15 minutes on
  2026-11-26 before this rule).
- SQL that must run with and without CampConnect Admin's schema (`public.staff`,
  `is_suspended()`): test for it with `to_regclass` / `to_regprocedure`, read optional tables with
  dynamic SQL, and nest the `IF` so plpgsql resolves an optional function only where it exists
  (migrations 39 and 41 do this).

## Writing a migration

- One file per change in `migrations/`, named `<UTC timestamp>_<name>.sql`, later than every name
  already used: in this folder, in `applied-outside-repo/`, on other branches, and in production's
  `public._migrations` (which also holds `20261103100000`–`20261103100200` from `step-admin`). The
  file order is authoritative; numbers in header comments are informal.
- Open with a header comment: what it adds and why, which migration it follows, where its rollback
  is. Make it safe to run more than once (`create or replace`, `if not exists`,
  `drop policy if exists` before `create policy`).
- Ship with it: `rollbacks/<same name>.down.sql`; a PGlite suite in `tests/` added to the root
  `package.json` `db:test` script; the hand-written types in `packages/shared/src/types/database.ts`
  (or regenerate them: README §"Regenerating database types"). Its "not applied" row in
  docs/migrations.md goes in with its PR (root CLAUDE.md, documentation rule 2).

## Testing (PGlite, offline)

`tests/harness.mjs` runs every migration and the seed in PGlite behind a small imitation of
Supabase's `auth` and `storage` schemas.

- `boot()`: this repo's schema. `boot({ live: true })`: production's order, with the
  `applied-outside-repo/` migrations where they really ran (18, staff invitations by email, included since 2026-11-02). `boot({ upTo })` stops after a migration.
- `mk(email, name)` makes a confirmed user; `as(uid, fn, { aal: "aal2" })` runs as a user after
  two-factor sign-in (it adds a verified factor); `asAnon`, `asService`; `expectOk`, `expectError`,
  `done`.
- `as()` sets the role on the one connection: never run two of them at once (`Promise.all`), or each
  sees the other's user. Loop instead.
- Rehearse a new migration in production's order too (`boot({ live: true })`), not only this repo's: the
  `applied-outside-repo/` migrations change policies the repo's order lacks (CampConnect Admin's `target_visible()`
  in the insert policies of likes and comments refused 69's events until staging caught it).
- `reopen()`: the same database on a new connection. A custom setting (`app.…`) that a migration or
  a function set stays defined, as `''`, in the session that set it, but reads as null on the API's
  fresh connections: test code that depends on one there.
- `tests/staging/` needs a real Supabase project, the staging one (`STAGING_SUPABASE_REF`; the scripts
  refuse production): `business-portal.mjs`; `stories.mjs`, Stories through Auth, the REST API and
  Storage; `events.mjs`, Events through the same (it applies 61 on staging when missing);
  `story-actions.mjs`, a story's likes, replies and shares into direct and group chats through the
  app's own code (it applies 62 on staging when missing); `calls-paused.mjs`, every new call
  refused and open calls ended (it applies 66 on staging when missing); `auth-recovery.mjs`, sign-up, confirmation,
  login and password recovery through Supabase Auth and the apps' own code (links made with the
  admin API; its three calls that send an email run only while staging's mail is caught, see below); and
  `ad-delivery.mjs`, an ad from a business's sign-up to students' first pages through the apps' own code, with
  `--keep` to leave the campaigns live three hours for the website (`apps/web/e2e/sponsored-ads.mjs`) and a phone
  (`student <label>` makes a fresh student per device, since impressions and clicks count once per student, ad and
  hour; `pause <placement>` and `resume <placement>` for the phone's pause check), then `verify` and `cleanup`;
  `university-requests.mjs`, migration 70 applied, checked through Auth, the REST API and the apps' queries,
  rolled back and applied again (`--restore` leaves it rolled back); `audit-feed.mjs`, migration 71 the same way, a
  staff admin's real actions recorded with the gateway's view and the portal's headers, the feed for each role
  (`--restore`); `staff-scopes.mjs`, migration 72 the same way: a campus admin refused everywhere, the platform's
  staff unchanged, a profile's university still embeddable (`--restore`); `campus-moderation.mjs`, migration 73 the
  same way (needs 72): students of two campuses, a campus admin's reports, flags and content through the portal's
  queries, in and out of scope (`--restore`); `campus-users.mjs`, migration 74 the same way (needs 73): users,
  suspensions and appeals for a campus admin in and out of scope, the new suspension rule (`--restore`);
  `campus-events.mjs`, migration 75 the same way (needs 74): each campus's calendar and hidden content, a campus admin
  verifying, hiding and refused feeds (`--restore`); `campus-appointments.mjs`, migration 76 the same way (needs 75):
  owners appointing and inviting campus admins with their campuses, admins refused (`--restore`);
  `campus-e2e-account.mjs`, the staging campus admin for the portal's `apps/admin/e2e/campus-admin.mjs` (`create`, `env`,
  `delete`); `university-console.mjs`, migration 77 the same way (needs 72): campus details changed and put back,
  an owner opening and closing a throwaway domain, the rules refusing the rest (`--restore`);
  `staff-standing.mjs`, migration 78 the same way (needs 72): a staff admin under an account-wide
  Trust & Safety suspension refused everywhere, a Buzz-only ban and a mute ignored, powers back on lifting (`--restore`);
  `signed-in-only.mjs`, migration 79 the same way: Auth's settings read first, then the REST API and GraphQL
  refused signed out, sign-up's calls answered, a student's reads and writes, an unconfirmed account refused
  (`--restore`); `private-uploads.mjs`, migrations 80 and 81 the same way (needs 79): who gets a signed link to whose
  photo through the apps' own upload code, nothing signed out (`--restore`); `admin-e2e-accounts.mjs`, the staging staff
  admin, staff moderator and student for CampConnect Admin's browser check (`create`, `env`, `qr`, `delete`);
  `buzz-students.mjs`, migration 83 the same way: what a business account reaches in Buzz before it and after
  (`--restore`); `signup-flow.mjs`, migration 84 the same way (staging needs 83, then 82, applied first: it refuses without them): one student signed up with the emailed code (while
  staging's mail is caught and its "Confirm signup" email prints the code: `scripts/signup-code-email.mjs`), the steps,
  the catalog, hometown and high school shown and kept, people and organizations to follow with why, a class's group
  chat and the semester's end (run for a semester nobody else on staging has, never for the current one) (`--restore`; roll
  84 back before 82, whose `explore_side_ok()` its catalog policy asks, and 86 and 85 before 84);
  `buzz-professors.mjs`, migration 85 the same way (staging needs 83 and 84): a professor in Buzz before it, refused
  every call of the apps and both server writes after it, everything else still theirs, the answer fixed once the flow
  is finished (`--restore`); `follow-course-privacy.mjs`, migration 86 the same way (needs 84): every shared course
  ranking, its number and names told only for Classes the caller may open, in the apps' own words (`--restore`);
  `professor-e2e-accounts.mjs`, the staging student, professor and two classmates for the website's
  `apps/web/e2e/professor-buzz.mjs` and the app's flows 12 and 13 (`create`, `env`, `login`, `delete`; it needs 84
  and applies nothing); `organization-accounts.mjs`, migration 82 the same way, on top of 83 when staging has it
  (apply 83 alone first to rehearse production's order, and roll it back afterwards): an organization from sign-up
  to an open account, Orbit by its address and the address kept, what it posted read through the apps' queries open
  and closed, a hand-over by its two people and by staff (82's rule: skipped where 89 is applied), Buzz refused (`--restore`; roll 89 back before 82); `organization-e2e-accounts.mjs`, the staging accounts for the website's
  `apps/web/e2e/organization-accounts.mjs` and a look at the app (`create`, `env`, `codes`, `hour`, `recover`,
  `password`, `delete`; it needs 82 on staging and applies nothing); `organization-owner-search.mjs`, migration 87 the same way (needs 82): who an
  organization account finds and what a match carries, nobody outside its campus by name, whose photo opens and for
  how long, thirty searches really made, the pick and the step kept in its metadata, naming the owner (`--restore`);
  `organization-photo-upload.mjs`, migration 88 the same way (needs 82): a closed organization account's picture
  through the apps' upload code and Storage's own policies, no other folder or bucket, nobody else reading it
  (`--restore`); `organization-ownership-transfer.mjs`, migration 89 the same way (needs 82; apply 83, 82 and 84 to
  88 for production's order): the three confirmations through real sessions and Auth's own reauthentication email
  (one email, while staging's mail is caught; the later requests are given Auth's record of a code by hand), a
  one-time-link session approving nothing, the address held on Auth's own table, the account closed by the change
  through Auth itself (the password it had and its session's renewal refused, the token it still holds answered
  nothing, a recovery link's session and password opening nothing until the owner approves, a later reset closing it
  again), cancelling, running out, a new owner no longer verified, a deleted owner approved by staff with a reason,
  the audit feed (`--restore`); `admin-authority.mjs`, migration 67 applied, checked through Auth and the REST API, rolled back and applied again
  (`--restore` leaves it rolled back); `event-engagement.mjs`, events' likes, comments and who is going (migration 69,
  applied when missing) through the app's own code (`--restore` rolls it back); and
  `release-rehearsal.mjs`, which rehearses a release step by step (see its header) and expects every
  migration that went live ahead of the release (58 to 61) to be applied on staging first.
  Staging's `media_jobs` and `platform_activity_daily` (pg_cron's count of the day's activity, every 15 minutes) grow
  on their own: leave them out of row-count comparisons.
- **No test sends an email to an address nobody owns.** Test accounts use made-up addresses at a real domain, which
  bounce: Supabase restricted staging's built-in mailer for it on 2026-12-16. A step that makes Auth send one (a
  sign-up, a reset request, a change of address, a code, an invitation; by a call or by submitting a form) first asks
  `mailSandbox()` in `scripts/mail-sandbox.mjs`, which passes only while the project's custom SMTP is Mailtrap's Email
  Sandbox (it catches everything and delivers nothing) and never for production; otherwise the step is reported as
  skipped, never as passed. Make accounts and links with the admin API (`createUser`, `generateLink`), which sends
  nothing. `npm run check` fails on a script that sends without asking (`scripts/check-test-mail.mjs`). Never point a
  test at production's mail provider. Before it sends, a step takes its turn with `mailTurn(n)`: the sandbox's free
  plan takes one email every ten seconds and 50 a month, so a step that sends two at once (a change of address, both
  addresses confirming) is skipped there; `caughtMail()` reads the email's code and links. `node scripts/mail-sandbox.mjs`
  reports staging's state; `--apply` and `--remove` change staging's Auth settings and need
  the owner's word.

## Production

- **Never run `supabase db push`.** The Supabase CLI's own history is empty on production, so a
  push would re-run every migration. The setup script tracks what ran in `public._migrations`.
  Reconciling the CLI history is open work (`applied-outside-repo/README.md` step 5, needs the
  owner's approval).
- `npm run db:setup` applies **every** pending migration and the seed. It has two modes:
  - database-URL mode, `SUPABASE_DB_URL=… npm run db:setup`: migrations and seed only. **Use this
    for production.**
  - token mode, `SUPABASE_ACCESS_TOKEN=… SUPABASE_PROJECT_REF=… npm run db:setup`: also rewrites
    `apps/web/.env.local`, keeps the project URL and service key in Vault, and **sets the auth Site
    URL to `SITE_URL`, which defaults to `http://localhost:3000`**, breaking production's sign-in
    emails. Only for a fresh or local project, or with the real `SITE_URL` (and
    `BUSINESS_SITE_URL`) plus `SKIP_ENV=1`.
  - `DRY_RUN=1` lists what it would apply and changes nothing: run it first. Each migration runs in
    its own transaction with its `_migrations` row. A pending file older than a row already applied
    (out of order) is refused unless `ALLOW_OUT_OF_ORDER=1`: production's Business v2 release needs
    that flag, since 44 and 46 are older than 47 and 58 to 60, which went live before them.
- Staging is one project shared by everyone's sessions: read `public._migrations` and the row
  counts before a rehearsal, expect another session's migrations and rows to appear while yours
  runs, and remove only the rows your own run made.
- A migration that needs only what production already has may go live ahead of a pending release,
  alone (58 to 60 did, 2026-10-30; 61 is written to): rehearse it offline on production's state
  (`boot({ live: true, skip })`, as `tests/stories-rollout.test.mjs` and `tests/events-rollout.test.mjs`
  do) and on staging, apply it as below, then take it out of the release lists (`PENDING` in
  `tests/production-rollout.test.mjs`, `RELEASE` in `tests/staging/release-rehearsal.mjs`) and out of
  the `AHEAD` skips in the rollout suites.
- To apply one migration alone, run the file in one transaction together with
  `insert into public._migrations (name) values ('<file name>')`, then
  `notify pgrst, 'reload schema'` when it adds functions. To roll one back, the same with its
  `rollbacks/` file and `delete from public._migrations where name = '<file name>'`, newest first
  (the SQL editor runs a pasted script as one transaction).
- Before a production migration, take a backup that restores:
  `SUPABASE_ACCESS_TOKEN=… SUPABASE_PROJECT_REF=… node scripts/backup.mjs before-migration-<n> --full`
  (`~/CampConnect-backups/<date>-before-migration-<n>/` on the owner's Mac, 0600: rows, accounts with
  their password hashes, every file; never committed). It restores with
  `SUPABASE_PROJECT_REF=<ref> node scripts/restore.mjs <folder> --yes` into a project that has the
  same migrations (it refuses production unless `RESTORE_INTO_PRODUCTION=1`); the pair is rehearsed by
  `tests/staging/restore-rehearsal.mjs`. Without `--full` the folder is a row-count snapshot only. A
  daily full backup runs from the owner's Mac (`scripts/backup-daily.sh`, launchd). Supabase's own
  backups (Pro plan) are better when the plan allows; a CLI dump needs Docker, which the Mac lacks.
  After it, check the objects it created and record it in docs/migrations.md with a docs-only PR.
- `applied-outside-repo/` holds the four migrations production received from `step-admin` on
  2026-10-25. **Read its README before touching the live database.**
- Read-only: `SUPABASE_ACCESS_TOKEN=… node supabase/applied-outside-repo/verify.mjs --live`, a
  schema diff against production.
- **Not read-only:** `SUPABASE_ACCESS_TOKEN=… SUPABASE_PROJECT_REF=… npm run db:check` creates two
  temporary users, listings, chats and files on the live project and deletes them afterwards: a
  production write.

## Also here

- `functions/livekit-token/`: the Edge Function that mints LiveKit tokens for people the database
  has in a call.
- `seed.sql`: universities with campus coordinates and `email_domain`. A new campus is a row there.
