# organization-accounts

- **Owner:** Sunil. **As of 2026-12-16:** branched from `main` at `c390427`, with `main` at `5b18ff1` merged in the
  same day (it brought migration 83); draft PR #150. Written by an AI session.
- **Purpose:** organizations (clubs, departments, the university itself) get their own sign-up and login beside the
  student one, a profile like a student's, and official events; students may post events too, shown as unofficial.
  The owner's brief of 2026-12-15. It re-opens the decision of 2026-10-31 ("events come from two sources only"), at
  the owner's request.

## The owner's decisions (2026-12-15, the brief as revised late that day, and as restated on 2026-12-16)

| Question | Decision |
| --- | --- |
| Which addresses may an organization sign up with | Any address, Gmail and Outlook included (first answered "university domains only", changed the same day). The sign-up names its campus, and staff see the address when they review |
| The Events tabs | For you (official events only), Official, Unofficial |
| When a student's event shows | Immediately; students report it and staff hide it |
| May an organization start a private conversation | No: it replies to students who wrote first, and joins no group |
| Buzz (revised brief) | None for an organization account, whatever address it is registered with (restated 2026-12-16). The database refuses it since migration 83 |
| Orbit (revised brief) | By the address the account is registered with: a university address posts and interacts like a student; any other reads Orbit and posts events only |
| Changing the address (revised brief) | To a university one, confirmed by a code before it takes effect; Orbit opens once confirmed. Never back: the database refuses to move a university address to another kind (2026-12-16) |
| Another handler (revised brief) | The organization can hand its account to another verified UniBuzz account, shown in place of the one before, once that person **and the current handler** both accepted; a campus admin or the platform's staff accept in place of a handler who cannot be reached (2026-12-16) |

**The rules as the owner restated them on 2026-12-16** (the screens and the database follow them):

- An organization account has no access to Explore, class groups or Buzz. No organization interacts on Buzz,
  regardless of its email.
- Orbit depends on the registration email. An organization registered with a recognized university email posts and
  interacts on Orbit like a student. One registered with any other email cannot post or interact there and only reads
  it; its posting is limited to the Events section.
- An organization can later transfer the account to a different handler, who must also be a verified UniBuzz account
  and is then shown on the profile in place of the previous one.
- An organization can later change its registration email from a non-university address to a university one. The new
  address must be confirmed by a code before it takes effect; once confirmed, the account gains Orbit posting and
  interaction.
- Order of release (the owner, 2026-12-16): migration 83 had its own branch and pull request, merged first (PR #151,
  09:47 UTC); this branch then took `main` by a merge (no rebase and no force-push: the branch is pushed). Migration
  82 is applied on its own and must be live on production before this branch merges or any app build ships from it.
  No merge of this branch into `main` and no deploy from it until the owner says so.

**The owner's answers of 2026-12-16** to what the brief left open:

- *The reverse change, a university address back to a non-university one:* **refused, and by the database**, not the
  apps alone. Once the account is registered with an address at its own campus's domain it changes only to another
  address there (`organization_email_guard()` on `auth.users`, in migration 82).
- *A verified organization registered with a non-university address, in the Official tab:* yes, as written (described
  to the owner, who left it). An event is official by its source: a calendar feed's, or an organization's, which shows
  once staff (a campus admin for their campus, or the platform's staff) verified the organization and its owner
  accepted. The address decides Orbit only; no rule about events reads it.
- *"A recognized university email" is an address at the organization's own campus's domain*, confirmed: the rule that
  proves a student's campus. An address of another university's domain reads only. **Confirmed as written.**
- *A reading organization may still* follow people, save posts, answer messages, and like or comment on events
  (events are its own ground). It may not post, share a Reel or a Story, like or comment on Orbit. **Confirmed as
  written.**
- *A hand-over* was written as needing the new person's acceptance only. **Changed:** the current handler must accept
  as well. Where they cannot be reached (graduated, the account lost, gone), a campus admin or the platform's staff
  approve in their place. One request an hour and taking it back before it happens both stay. The owner's reason: as
  first written, anyone with the organization's login could move the account to a person of their choosing who then
  accepted it, a notification the only thing in the way.
- *The apps offer only a university address* in "Registration email". **Confirmed as written**, with the refusal above
  added in the database.

One narrower choice is still the AI session's, easy to change (say so): the database does not stop an account on an
*outside* address from moving to another outside address when Auth is called directly. The apps do not offer it and
nothing is gained by it (the account reads Orbit before and after); the rule as asked is about a university address
going back.

## Design

- **A new kind of account.** `profiles.role = 'organization'`, made at sign-up from `account_type = 'organization'`
  in the sign-up's metadata, with any address (the sign-up rule's third exception, beside businesses and invited
  staff) and the campus it names. Its details live on the existing `organizations` row (`account_id` points at the
  profile), which gains: contact email, phone, location, hours (the business hours format), services, the named owner
  and whether they accepted. The organization's name, picture and "about" are copied to its profile, so the profile
  screens need no second source.
- **The named owner** must be a confirmed student or staff account. They are told, and accept or decline; accepting
  makes them an owner in `organization_members`. Nobody is named an owner without agreeing.
- **Staff approval** is the existing verification (`events_console_set_organization`), which now also needs the owner's
  acceptance. Until then the account is as closed as a business account on the student side (`student_side_ok()`), and
  its profile shows to itself, its owner and staff alone.
- **An approved organization** uses Home, Events, saved posts and its profile. The database refuses it the listings
  (apartments, roommate posts, the Marketplace, saved listings), classes and course chats, starting a direct
  conversation, and groups. It has no Buzz: the apps show none (see "Known gaps" for the
  migration that comes first).
- **Orbit by address.** `organization_orbit_ok()` is asked at each write (a trigger on `feed_posts`, `post_comments`,
  `post_likes`, `post_comment_votes`, `stories`, `story_likes`): the account's confirmed address at its campus's
  domain, or it only reads. Likes and comments on events pass. Supabase Auth writes a new address to
  `auth.users.email` only once it is confirmed, so nothing has to be switched afterwards.
- **A university address is kept.** `organization_email_guard()`, a trigger on `auth.users`, refuses a change from an
  address at the organization's own campus's domain to any other kind, whoever asks (the account through Auth, the
  admin API, SQL), and already on the address Auth holds until its codes are entered (`email_change`, where the
  project has that column), so no code goes out. The database's owner lifts it for one transaction
  (`app.organization_email`).
- **Handing over, two people agreeing.** On a verified organization `organization_account_set_owner()` asks instead
  of replacing the owner; the request lives in `organization_handovers` (closed to the API) with who agreed so far.
  The person named and the owner in place each answer with `organization_handover_respond()` (they read the request
  through `organization_handovers_mine()`, nobody else does), in either order; the organization's own login can answer
  for neither. Staff agree for an owner who cannot be reached, or end it, with `events_console_handover()` (whoever may
  verify that organization; never one the hand-over names; audited). `organization_handover_settle()` (internal) makes
  the change once both sides agreed. An agreement is for the person named: naming someone else starts over.
- **An owner whose account is deleted** leaves the organization open with no owner shown (`owner_id` empty). Its
  hand-over then takes the person asked and staff.
- **An account's organization shows with its account:** until it is open, the `organizations` row is read by the
  account, the owner it named and staff only, so nobody's name sits beside an organization they did not agree to.
- **Events.** `events.source` gains `'student'` and events gain `author_id`. Official: a calendar feed's event, or a
  verified organization's. Unofficial: a student's, on their verified campus, visible at once, at most five a day.
  Every event shows who posted it: the organization and the person who runs it, or the student. `'event'` joins the
  report types, and a removed event is hidden.
- **Organizations students made before** keep working: their first owner is shown as the person who runs them.

## State (as of 2026-12-16)

Committed and pushed, in draft PR #150: the first brief (`452a22d`), the revised brief (`e68cd2f`), the brief as
restated, and the owner's two rules of 2026-12-16 (the commit this note is in).

| Part | State |
| --- | --- |
| Migration 82, `20261216000000_organization_accounts.sql`, with its rollback | Written. Rehearsed on staging six times and rolled back each time, the last three (2026-12-16) with the kept university address and the two-person hand-over, on top of migration 83 as production will take it; applied there once more that day for the look at the screens (about forty minutes) and rolled back: **applied nowhere** |
| `supabase/tests/organization-accounts.test.mjs` (in `db:test`) | See "Checks" |
| `packages/shared` (types, schemas, queries, `eventHost`, the email change, `usesBuzz`) | Written; unit tests in `packages/shared/tests/organization-accounts.test.mjs` |
| Website | Written; typechecks and lints. Seen in a browser against staging on 2026-12-16: 23 of 23 checks ("Checks"; what it found is in "Known gaps") |
| App | Written; typechecks, the route and image guards pass. Seen by hand in Expo Go on an iPhone simulator against staging on 2026-12-16 ("Checks"; "Known gaps"). No device, no Android |
| Staff: the website's console and the Master Admin Portal | Show the account's address and whether it posts on Orbit, contact details, owner, a pending hand-over with who agreed and "Approve for the owner" / "Refuse" (the console's Organizations list; the portal's Support page, in a card of its own); Verify waits for the owner. Typechecks. Against staging on 2026-12-16 the console's Verify and "Approve for the owner" and the portal's card with its "Approve for the owner" were used; "Refuse" in neither |

### What the website has

- `/signup?as=organization` beside the student form (a Student | Organization switch), `signUpOrganizationAction`.
- `/organization` (its own layout, outside `(app)`): the three steps, the details form with the portal's hours editor,
  naming an owner. `(app)/layout.tsx` sends a closed organization account there.
- No Explore tab and no listing in Create for an organization account; the three listing sections send it home; Settings
  points at Organization details; Messages says organizations reply and offers no New message.
- A profile of an organization account: its type under the name, the verified mark from the organization (never
  "verified student"), the organization panel, no Classes or Listings tab.
- Events: For you | Official | Unofficial (an old `view=all` link opens Official), "Post" and `/events/new` (times read
  on the campus's clock), who posted each event on cards and pages, Report, and Delete for whoever posted it.
- `/organizations/<id>`: the owner's Accept / Decline, "Run by", Step down; for a hand-over, Accept / Decline for the
  person asked and "Hand it over" / "Keep the account" for the owner in place, each told when the other has agreed.
- No Buzz for an organization account: no Home tab, no "Buzz" in Create, `/buzz/…` sends it home.
- A reading organization: Create offers Event alone, `/posts/new` and `/reels/new` send it to `/organization#email`,
  and Home says why with a link there.
- `/organization`: "Registration email" (the address, what it allows, a new address, the code or codes) and, once
  verified, "Account owner" with the hand-over (ask, who has agreed so far, take it back, and where to write when the
  owner cannot be reached).

### What the app has

The same, in `apps/mobile` (screen `organization`, components under `components/organization/`,
`lib/organization-account.ts`): the sign-up choice, the closed account's screen in place of the tabs, no compass and no
listing entry points, the organization panel on profiles, three Events pages, the event form open to every student
("Posted by: Myself" by default), the owner's Accept / Decline / Step down, Report on an event. And for the revised
brief: Home has Orbit alone for an organization account (the pager does not reach Buzz, the camera has no BUZZ mode);
a reading organization's create buttons offer the event form or the address change; the organization screen has
"Registration email" and the hand-over with who has agreed; the organization's page asks the two people of a
hand-over, each on their side.

## Known gaps and decisions still open

- **Buzz in the database is migration 83**, live on production since 2026-12-16 (applied alone, ahead of 82) and on
  `main` since PR #151: it refuses business and organization accounts at every Buzz function and server write. This
  branch has it from `main`, and adds the organization accounts' own checks to its suite
  (`supabase/tests/buzz-students.test.mjs`): 82 applied on top of 83, as production will take it, a closed and an open
  organization account refused, and the schema the one the file order gives.
- **What Auth answers an account that asks for the refused change is still not known.** The address rule met a real
  project on 2026-12-16 (staging, "Checks"): the database refuses the direct change and the pending one, with its own
  sentence, and lets a change inside the university through. But the account's own request never reached the database
  there: Supabase Auth handles the emails before it writes the pending address, and staging's mailer refused the
  made-up current address first (`400 email_address_invalid`). So on a project whose mailer accepts both addresses,
  Auth probably sends its code emails and then answers with an error of its own (the admin API's answers were
  `500 Error updating user` and `500 Unexpected failure, please check server logs for more information`: Auth does not
  pass the database's sentence on, so `authErrorMessage`'s mapping of it has nothing to match). This is a guess from
  the order seen on staging, not something watched. The apps refuse an outside address before they ask Auth, so only
  someone calling Auth directly gets there; a test with a real mailbox would show it (on hold with the template change).
- **Twenty-nine rows of 2026-12-16 stay in staging's audit logs.** `audit_log` went from 14 to 27 rows and
  `staff_audit_log` from 81 to 97: twelve from the rehearsal's three runs (four a run: 14 to 20, 81 to 87) and
  seventeen from the look at the screens (20 to 27, 87 to 97). Counted, not read back. By the migration's code the
  rehearsal's are the two things its staff admin does, verifying the organization and agreeing to a hand-over
  (`organization.verify`, `organization.handover_approve`), each kept in both logs; the look at the screens did the
  same things more often, and why its two logs grew by different numbers (7 and 10) was not looked into. They name
  throwaway accounts that were deleted afterwards. Both logs are append-only by design, so they were not removed and
  nothing should remove them; the earlier rehearsals left three rows a run the same way. A count of either log on
  staging includes them.
- **Nobody is told when an owner's account is deleted**: the organization stays open with no owner shown until its
  account asks for a hand-over. Staff are not notified of a waiting hand-over either: they see it in the console's
  list and the portal's Support card, or hear of it through support.
- **An organization can point at a maker who is gone, on `main` today** (found 2026-12-16 while testing the deleted
  owner; seen offline on production's migration order through 81). Migration 61's `organizations_before_write()` puts
  `created_by` back when a client's update changes it, and that also undoes the foreign key's own "set null" when the
  maker deletes their account from their own session: the row keeps the id of an account that no longer exists
  (Postgres does not check a referential action's result again). Nothing reads `created_by` for access, so it is a
  wrong value and not a way in; a row-by-row restore into an empty project would refuse such a row. Migration 82
  replaces that trigger and keeps the cleared value, for `created_by` and for the new `owner_id` (tested). Whether
  production has such a row was not looked at (a read-only count, with the owner's approval); rows already wrong would
  need one `update` there.
- **The "Change email address" email must print a code.** Staging's template prints a link only (read 2026-12-16), so
  a real person changing the address there gets no code to type; production's template was not read. Changing a
  project's template is a change to that project's Auth settings: production's needs the owner's approval. The
  rehearsal takes the codes from the admin API instead.
- **The screens were looked at once, against staging (2026-12-16, "Checks"), and not all of them.** Not seen:
  - a sign-up that goes through, on the website's form or the app's: staging's mailer limit answered every attempt
    ("Too many tries in a row. Wait a few minutes, then try again."), so the forms were seen and filled, and the
    accounts were made by the admin API;
  - "Refuse" for a hand-over, in the console and in the portal;
  - an organization's own post, like or comment made through a screen (the database's rule for them is tested);
  - Android, a real device, VoiceOver;
  - the website's script after its test addresses lost their "+" (the app's sign-in link breaks on one): only those
    strings changed after its last run.
- **What that look found.** None is a way around a rule: the database held every one. Each is wording, or a screen
  that lets an account walk into the database's refusal. None is fixed (2026-12-16); which to fix before the merge is
  the owner's choice.
  1. *App, a Buzz link opened by an organization*: the thread screen draws the database's "Buzz is for students."
     inside "Buzz didn't load. That's on us." with "Try again": a refusal on purpose shown as a failure. The website
     sends the same addresses Home.
  2. *App, an organization that only reads Orbit* (its address is outside the university): `/compose` opens the camera
     with SNAP, POST and REEL, and the story tray shows its "+"; the database refuses only at publish. The website
     sends `/posts/new` and `/reels/new` to `/organization#email` and says on Home that the account reads; the app's
     Home says nothing.
  3. *App, the owner's block on an organization's page* (`apps/mobile/src/app/organizations/[id].tsx`): on the
     iPhone 16e the second button is cut to "Keep the acco…".
  4. *App, the closed organization's own screen* (`apps/mobile/src/app/organization.tsx`): scrolled, its content shows
     under the status bar's clock.
  5. *App, after an owner declines or steps down*: the owner field stays filled with that person's username; the
     website clears it.
  6. *App, Log in and Forgot password*: "Log in with your university email." and the field's label "University email",
     where an organization signs in with any address.
  7. *Website, an organization's empty Messages page*: "No conversations yet. Message a listing owner, or start a new
     chat." It can do neither.
  8. *App, "Explore is for students"* (`components/organization/no-explore-notice.tsx`): it tells every organization
     to "Post, share Stories and publish events", one that only reads included.
  9. *The profile's contact email* still shows the outside address after the registration address becomes the
     university's: two fields, by design, and nothing tells the organization to change the other.
  10. *The hand-over's one request an hour* shares its clock (`organizations.owner_invited_at`) with the first
      invitation of the owner: a new organization cannot ask for a hand-over in its first hour, and is told "You asked
      someone to take the account over less than an hour ago." when it asked nobody.
- **Merging is deploying, and the code needs the migration:** the events queries read `author_id` and the owner join,
  which a database without 82 refuses, so Events would fail on the website and in the app. 82 must be live before
  this branch merges and before any EAS update from it. Builds already installed keep working after 82: they list
  students' events too, without the Unofficial label.
- **In the app, a reading organization still sees** like and comment buttons; the database answers with its sentence
  in the alert. The website likewise still draws like and comment buttons for it. (The story tray's "+", the camera
  and a Buzz link: findings 1 and 2 above.)
- **The website's event form has no picture and no edit**; both are in the app. Organization hours are edited on the
  website only (the app shows them and says so).
- **In the app** the "message the author" actions on posts, reels and story replies still show for an organization
  account; the database's sentence ("Organizations reply to people who message them first.") appears in the alert.
- **Google sign-in** makes student accounts only; an organization signs up with email and password.
- **A vote in a Buzz poll** now passes the same account-type trigger as the other Buzz writes
  (`buzz_poll_votes_block_business`), which also applies to business accounts.
- **Migration 57's rollback now needs 82 rolled back first:** an organization's hours use 57's
  `business_hours_valid()`. `tests/business-hours.test.mjs` checks the refusal and the newest-first order.
- **Old CampConnect Admin builds** read the same console functions; the new fields are additions.
- An EAS update from this branch needs PR #142's packages first (docs/branches/mobile-expo-58-patches.md).

## Checks

All on 2026-12-16, on the tree this note is committed with (`main` at `5b18ff1`, with migration 83, merged in):

- `npm run db:test`'s 78 suites, each run on its own, one after another: ✅ 78 passed, 3183 checks, 0 failures
  (before the merge, without 83's suite: 77 suites, 3061 checks, 0 failures).
  Earlier failures were this branch's doing and are fixed here: `business-hours.test.mjs` rolled 57 back with 82 in
  place (see Known gaps), and the five rollout rehearsals (`stories-`, `events-`, `story-actions-`, `discover-buzz-`
  and `production-rollout`) needed 82 in their lists of migrations that came later.
- `node supabase/tests/organization-accounts.test.mjs`: ✅ 200/200, in this repo's order and production's (production's
  with Supabase Auth's pending-address column on `auth.users`, the repo's without it), the rollback's exactness
  included. The 46 checks added on 2026-12-16:
  - *the kept university address*: refused back to an outside address and to another university's, a change within the
    campus allowed, the pending address refused as early, the database owner's setting lasting one transaction, an
    outside address not held, students' and businesses' addresses untouched, both triggers gone with the rollback;
  - *the two-person hand-over*: each answer alone changing nothing, either person declining, the organization's own
    login and the owner's invitation refused, taking it back after one agreed, an agreement not carried to another
    person, staff agreeing for the owner and ending one (audited), a campus admin in and out of scope, staff never for
    a hand-over naming themselves, non-staff and staff without their second factor refused;
  - *an owner or a maker who deletes their own account*: no organization left pointing at nobody, and that
    organization's hand-over taking the person asked and staff.
- `node supabase/tests/buzz-students.test.mjs`: ✅ 122/122 (68 on `main`). This branch adds: migration 82 applied on
  top of 83, as production will take it; a closed organization account and an open one that posts on Orbit refused
  every Buzz call and server write, nothing of theirs kept; the schema the one the file order gives.
- `npm run check -- --concurrency=1 --cache=local:r`: ✅ 9/9 tasks, none cached (typecheck of shared, moderation,
  web, admin and mobile; lint and build of web and admin; the app's route and image guards).
- `npm run test:shared`: ✅ 348/348 (15 of them `packages/shared/tests/organization-accounts.test.mjs`).
- Staging, `node supabase/tests/staging/organization-accounts.mjs --restore`, 2026-12-16 11:22 to 11:31 UTC, with
  the two rules: ✅ **31/31** (twice; the run before them 30/30, see below). Staging was found with every migration
  through 81 and neither 82 nor 83, and nobody else at work on it (no account made since 2026-11-27). 83 was applied
  first, alone, so that 82 landed on top of it as it will on production (applied in about 1.2 s each time). What the
  runs showed on a real project, through Auth, the REST API and the apps' shared code:
  - *the address rule*: both triggers on `auth.users`; the change to the campus's address with both of Auth's codes
    still works under them; the way back refused for a direct change (the admin API: `500 Error updating user`) and
    for a pending one (the admin API's link: `500 Unexpected failure, please check server logs for more information`),
    the database's own sentence for each column when asked directly, the hand-correction setting let through, and a
    change to another address at the same university taken. The account's own request was answered by Auth's mailer
    before the database (known gaps);
  - *the hand-over*: one answer changes nothing, the organization's own login and other people are refused, it can
    be taken back, the owner in place and the person asked hand it over, and staff agree for an owner who cannot be
    reached;
  - *Buzz*: the organization account, open and posting on Orbit and then closed again, refused all 11 of the apps'
    Buzz calls with "Buzz is for students.", and the server's writes in its name storing nothing;
  - *the rollback of 82 with 83 in place*, three times.
  The first of the three runs passed 30/30 for a wrong reason in one check: Auth takes one request for a change a
  minute, and that wait answered the account's request for the way back, not the rule. The script now moves that clock
  back, asks the admin API for both kinds of change and the database directly, and has the control for a change
  inside the university. **Staging was left as found**: 82 rolled back by each run, 83 rolled back at the end; the
  functions with their grants, columns, constraints, policies, triggers (on `auth` and `storage` too), indexes,
  table and column grants and the list of migrations all compare equal to a snapshot taken before; every row count
  too, except what cannot be undone or grows alone: 12 rows in the append-only audit logs (4 a run) and `media_jobs`.
  Earlier runs, before the two rules: the first brief ✅ 22/22; the revised brief 25 of 26 (the script's own row-count
  comparison catching `platform_activity_daily`, which pg_cron grows; now left out), then ✅ 26/26.
- Vercel previews of `8076164` (the commit with the rehearsal's record, 2026-12-16): both built and deployed, the
  website's and the Master Admin Portal's. Their pages sit behind Vercel's own login and were not opened.
- **The screens, against staging**, 2026-12-16, 11:47 to 12:30 UTC. Staging was found as the rehearsal left it and
  with nobody else at work on it; migration 83 and then 82 were applied alone at 11:48. The accounts came from
  `supabase/tests/staging/organization-e2e-accounts.mjs` (three students, a staff admin with an authenticator, an
  organization as its sign-up leaves it; `create`, `env`, `codes`, `hour`, `delete`), made by the admin API with no
  email sent. Both sites ran as production builds with staging's public keys (`next build`, then `next start`):
  `next dev` ran the 8 GB Mac deep into swap and then out of disk during the first try.
  - *The website*, `node apps/web/e2e/organization-accounts.mjs` (Playwright, Chrome): ✅ **23/23, no request to
    production**, on its third run (12:07 to 12:12 UTC). The first run, on the development server, 16 of 23 (the disk
    filling up, and the script reading a page before a layout's redirect had landed); the second 21 of 23 (the
    script's own selector for the console's row). All three were faults of the script or the machine. Seen:
    the sign-up page with Student | Organization and the organization's form; the closed account landing on
    `/organization` and sent back there from every student page; its page and profile not found for a student; the
    owner told, accepting; staff with their second factor verifying in `/admin/events`; the open account's page; Home
    without a Buzz tab and with the note that it reads; `/apartments`, `/roommates`, `/marketplace`, `/buzz/mine` and a
    buzz's address sent Home; `/posts/new` and `/reels/new` sent to `/organization#email` while it reads;
    `/messages/new` with the organization's notice; the Buzz API answering 403 "Buzz is for students." for a buzz and
    for a reply; its event under Official with its owner, a student's under Unofficial; its profile and page as a
    student sees them; an outside address refused by the form ("Use an address at your own university's domain."),
    the change to a university address with both codes typed into the form, Orbit open to it afterwards, the way
    back refused by the form; a hand-over asked, one answer changing nothing, the owner in place agreeing, a request
    taken back, staff pressing "Approve for the owner" and the person asked accepting; the owner stepping down and
    the account closed again, its event and profile gone.
  - *The Master Admin Portal*, by hand in the same browser: the Support page's hand-over card for a staff admin with
    their second factor, "has not answered / has not agreed", then "Approve for the owner", then the person asked
    accepting: handed over. No request to production.
  - *The app*, by hand: Expo Go on an iPhone 16e simulator (iOS 26.3), Metro started with staging's keys (the bundle
    named staging's project and never production's). Seen: the sign-up screen with Student | Organization and the
    organization's form; the closed account on its own screen with its three steps, and kept there when Home is
    opened; the owner's "named you as its owner" and **Accept** tapped; open: Home with one tab (Orbit, no Buzz), the
    bar with Events where Explore is, the profile (verified, "Run by", contact, services), Events with For you |
    Official | Unofficial; `/housing` answering "Explore is for students", `/create/buzz` sent Home, `/messages/new`
    answering "Organizations reply to people who message them first"; **a hand-over through the screens** (the
    username typed, "Ask them", both answers shown with "Take it back", the person asked tapping Accept, the owner
    tapping "Hand it over"); **the change of address through the screens** (the new address's code, "One more
    step", the current address's code, then Orbit open; an outside address answered "Use your university's
    address"); the new owner tapping "Step down as owner" and the organization's app showing the closed screen again.
  - *Staging left as found* (checked 12:29 UTC): the accounts and everything they made deleted, every table's row
    count as at their start; 82 rolled back, then 83; the schema equal in all twelve compared parts to the snapshot
    from before, the same 85 migrations recorded; row counts differing only in the two audit logs (known gaps) and
    `media_jobs`, which grows alone.
  - The screenshots are on the owner's Mac only, git-ignored: `apps/web/e2e/screenshots/organization-accounts/` (34),
    `apps/mobile/e2e/screenshots/organization-accounts/` (80) and `apps/admin/e2e/screenshots/organization-accounts/` (3).
  - What it did not see and what it found: known gaps.
- Not run: a real device, Android, the test with a real mailbox, anything on production. `npm run check` was not run
  again after the look at the screens, which added two scripts and documentation and changed no product code; the
  two scripts parse, and the website's passes its lint.

## Next steps

1. The owner's read of production's Auth settings (their token, read-only): whether the "Change email address" email
   prints the code, whether both addresses confirm, which sender. Changing the template waits on what that shows.
2. **The test with a real mailbox stays pending until the email template and the mailer are ready** (the owner,
   2026-12-16). It is the one way left to see what Supabase Auth answers an account that asks it directly for the
   refused change of address (known gaps), and whether a code email goes out before that answer. It is also where a
   sign-up through the website's and the app's forms can be watched going through, which staging's mailer limit
   prevented on 2026-12-16.
3. Each with the owner's approval, one at a time: a backup and 82 on production, applied alone (83 is recorded after
   it, so `db:setup` would refuse it without `ALLOW_OUT_OF_ORDER=1`), the merge (which deploys both sites), the app's
   update (after PR #142's packages, which the owner is holding as of 2026-12-16).
4. The owner's choice of which findings from the look at the screens (known gaps) to fix before the merge.
