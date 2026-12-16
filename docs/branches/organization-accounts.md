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
- *The apps offer only a university address* in "Registration email" (the section is named "Sign-in email" since the
  fixes of 2026-12-16). **Confirmed as written**, with the refusal above added in the database.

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
  the change once both sides agreed. An agreement is for the person named: naming someone else starts over. One
  request an hour, on a clock of its own (`organization_handover_asks`, closed to the API): taking a request back, a
  decline and staff ending it all leave the hour running, and the owner's first invitation does not start it.
- **An owner whose account is deleted** leaves the organization open with no owner shown (`owner_id` empty). Its
  hand-over then takes the person asked and staff.
- **An account's organization shows with its account:** until it is open, the `organizations` row is read by the
  account, the owner it named and staff only, so nobody's name sits beside an organization they did not agree to.
- **Events.** `events.source` gains `'student'` and events gain `author_id`. Official: a calendar feed's event, or a
  verified organization's. Unofficial: a student's, on their verified campus, visible at once, at most five a day.
  Every event shows who posted it: the organization and the person who runs it, or the student. `'event'` joins the
  report types, and a removed event is hidden.
- **Organizations students made before** keep working: their first owner is shown as the person who runs them.
- **Kept out is said, not failed** (2026-12-16). What an account opens is answered once, by `accountAccess()` in
  `packages/shared/src/account-access.ts`, for the website, the app and both staff views. A screen an account is kept
  out of on purpose shows a notice in the same words everywhere, and a button that would only meet the database's
  refusal is not offered, or says why. How it works: docs/technical-reference.md, "Organization accounts and
  students' events".

## State (as of 2026-12-16)

Committed and pushed, in draft PR #150: the first brief (`452a22d`), the revised brief (`e68cd2f`), the brief as
restated, the owner's two rules of 2026-12-16, the look at the screens (`0429e60`), and the fixes to what it found
(`ed4401c` to `d17084a`, and the commit this note is in).

| Part | State |
| --- | --- |
| Migration 82, `20261216000000_organization_accounts.sql`, with its rollback | Written. Rehearsed on staging six times and rolled back each time, the last three (2026-12-16) with the kept university address and the two-person hand-over, on top of migration 83 as production will take it; applied there once more that day for the look at the screens (about forty minutes) and rolled back: **applied nowhere**. **Changed in place after those runs** (2026-12-16, `ed4401c`: the hand-over's hour counted in `organization_handover_asks`). The text as it stands has run offline only and **has not been rehearsed on staging** |
| `supabase/tests/organization-accounts.test.mjs` (in `db:test`) | See "Checks" |
| `packages/shared` (types, schemas, queries, `eventHost`, the email change, `usesBuzz`; `account-access.ts`: what an account opens and the notices' words) | Written; unit tests in `packages/shared/tests/organization-accounts.test.mjs` |
| Website | Written; typechecks, lints and builds. Seen in a browser against staging on 2026-12-16: 23 of 23 checks ("Checks"). The fixes to what that look found came after it: **not seen in a browser** ("Known gaps") |
| App | Written; typechecks, the route, image and account-access guards pass. Seen by hand in Expo Go on an iPhone simulator against staging on 2026-12-16 ("Checks"). The fixes came after it: **not seen on a simulator** ("Known gaps"). No device, no Android |
| Staff: the website's console and the Master Admin Portal | Show the account's address and whether it posts on Orbit, contact details, owner, a pending hand-over with who agreed and "Approve for the owner" / "Refuse" (the console's Organizations list; the portal's Support page, in a card of its own); Verify waits for the owner. Typechecks. Against staging on 2026-12-16 the console's Verify and "Approve for the owner" and the portal's card with its "Approve for the owner" were used; "Refuse" in neither. Both name the account's Orbit standing in the same words since the fixes (`organizationOrbitLabel`); not seen on a screen since |

### What the website has

- `/signup?as=organization` beside the student form (a Student | Organization switch), `signUpOrganizationAction`.
- `/organization` (its own layout, outside `(app)`): the three steps, the details form with the portal's hours editor,
  naming an owner. `(app)/layout.tsx` sends a closed organization account there.
- No Explore tab and no listing in Create for an organization account; the three listing sections send it Home, where
  a notice says why ("Explore is for students", worded by whether the account posts on Orbit); Settings points at
  Organization details; Messages says organizations reply, offers no New message, and its empty list does not tell it
  to message a listing's owner or start a chat.
- A profile of an organization account: its type under the name, the verified mark from the organization (never
  "verified student"), the organization panel, no Classes or Listings tab.
- Events: For you | Official | Unofficial (an old `view=all` link opens Official), "Post" and `/events/new` (times read
  on the campus's clock), who posted each event on cards and pages, Report, and Delete for whoever posted it.
- `/organizations/<id>`: the owner's Accept / Decline, "Run by", Step down; for a hand-over, Accept / Decline for the
  person asked and "Hand it over" / "Keep the account" for the owner in place, each told when the other has agreed.
- No Buzz for an organization account: no Home tab, no "Buzz" in Create, `/buzz/…` sends it Home with the notice "Buzz
  is for students"; a Buzz refusal that arrives anyway is drawn as that notice, without Retry.
- A reading organization: Create offers Event alone, `/posts/new` and `/reels/new` send it to `/organization#email`,
  and Home says why with a link there. A like or a comment on a post shows a bar that says why, with the same link,
  and sends nothing.
- `/organization`: "Sign-in email" (the address, what it allows, which address the profile shows, a new address, the
  code or codes, and after a change the offer to show the new address on the profile) and, once verified, "Account
  owner" with the hand-over (ask, who has agreed so far, take it back, and where to write when the owner cannot be
  reached). The details form calls the profile's address "Public contact email".
- Log in and Forgot password take the field's label from the words the app uses ("Email"), for every kind of account.

### What the app has

The same, in `apps/mobile` (screen `organization`, components under `components/organization/`,
`lib/organization-account.ts`): the sign-up choice, the closed account's screen in place of the tabs, no compass and no
listing entry points, the organization panel on profiles, three Events pages, the event form open to every student
("Posted by: Myself" by default), the owner's Accept / Decline / Step down, Report on an event. And for the revised
brief: Home has Orbit alone for an organization account (the pager does not reach Buzz, the camera has no BUZZ mode);
a reading organization's create buttons offer the event form or the address change; the organization screen has
"Sign-in email" and the hand-over with who has agreed; the organization's page asks the two people of a
hand-over, each on their side. Since the fixes of 2026-12-16: a Buzz or Explore address opened by an organization, and
the create flow for one that only reads Orbit, draw a notice screen in their place (`AccessNotice`); a reading
organization gets no "+" on the story tray and no "Create post" on its empty profile, a note on Home with the way to
change its address, and an alert that says why when it taps a like or sends a comment on a post; Log in and Forgot
password ask for "Email".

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
- **The screens were looked at once, against staging (2026-12-16, "Checks"), and not all of them. Still pending,**
  each as it was before the fixes below:
  - a sign-up that goes through, on the website's form or the app's: staging's mailer limit answered every attempt
    ("Too many tries in a row. Wait a few minutes, then try again."), so the forms were seen and filled, and the
    accounts were made by the admin API;
  - "Refuse" for a hand-over, in the console and in the portal;
  - an organization's own post, like or comment made through a screen (the database's rule for them is tested, and
    so is what the screens decide; no screen was watched doing it);
  - signing up, confirming and changing the address with a real mailbox (Next steps);
  - Android, a real device, VoiceOver;
  - the website's script as it now stands. After its last run its test addresses lost their "+" (the app's sign-in
    link breaks on one), and the fix round added checks to it: the Home notices for Buzz and Explore, a like that is
    told why, the empty Messages, the two emails and the offer after a change, a first hand-over inside the owner's
    first hour. **Those checks have never run.**
- **What that look found, and the fix for each** (2026-12-16, the same day; commits `ed4401c` to `d17084a`). None was
  a way around a rule: the database held every one. Each was wording, or a screen that let an account walk into the
  database's refusal. All ten are fixed in the code, each held by a test or a guard rule ("Checks"). **None of the
  fixes has been seen on a screen:** the fix round ran offline only (below). Where a fix is held by
  `scripts/check-account-access.mjs`, the guard reads the source: it proves the screen still asks, not how it draws.
  1. *App, a Buzz link opened by an organization* drew the database's "Buzz is for students." inside "Buzz didn't
     load. That's on us." with "Try again". **Fixed** (`105c5fd`): the Buzz screens (a buzz, My Buzz, search, the
     composer) ask `useAccountAccess()` first and draw the notice "Buzz is for students" with Back, asking Buzz for
     nothing; Buzz's error state, in the app and on the website, draws the database's sentence as the same notice
     should it arrive anyway; the website's Home says why it sent the account there. Shared tests (a refusal told
     apart from a failure) and the guard.
  2. *App, an organization that only reads Orbit* was given the camera with SNAP, POST and REEL and the story tray's
     "+". **Fixed** (`91fd50a`): the create flow's layout waits for the account's standing and draws the notice with
     "Post an event" and "Change email"; the tray has no "+" and an empty profile no "Create post" for it; Home
     carries the note the website has; a like or a comment on a post says why and sends nothing, in the app and on
     the website (an event's pass). The guard, which also fails on a camera imported outside `compose/`.
  3. *App, "Keep the acco…"* on the iPhone 16e. **Fixed** (`215a015`): the answers are stacked at full width. Guard.
  4. *App, the closed organization's screen under the status bar's clock.* **Fixed** (`215a015`): the status bar's
     height is kept clear outside the scroll view. Guard.
  5. *App, the owner field still filled after a decline or a step-down.* **Fixed** (`215a015`): `ownerFieldValue`
     empties it, also when the status turns while the screen is open. Shared test and guard.
  6. *App, "University email" on Log in and Forgot password.* **Fixed** (`316287e`): "Email" and "Log in with the
     email you signed up with." (`SIGN_IN_COPY`). The website's two forms had the label right and the line under it
     wrong, "Use your @txstate.edu email address.": fixed with `signInEmailHint` (`4777b42`). Sign-up's student form
     still asks for a university email. Shared tests and guard.
  7. *Website, an organization's empty Messages* told it to message a listing's owner or start a chat. **Fixed**
     (`316287e`): its own text (`messagesEmptyText`), and no "New message" on the list. Shared test and guard.
  8. *App, "Explore is for students"* told a reading organization to post and share Stories. **Fixed** (`105c5fd`):
     the body is worded by the account's Orbit standing (`exploreNoticeBody`), in the app and on the website's Home.
     Shared test and guard.
  9. *The profile's contact email* left showing the old address. **Fixed** (`67089f0`, `2f47a6a`): the two are named
     apart ("Sign-in email", "Public contact email", each with a line saying what it is for), the sign-in section
     says which address the profile shows, and after a confirmed change both apps offer to show the new address on
     the profile when it still shows the old sign-in one (`contactEmailIsStale`). Nothing changes unasked: an
     organization may publish a shared inbox on purpose (docs/decisions.md). Shared tests and guard.
  10. *The hand-over's one request an hour* shared the clock of the owner's first invitation. **Fixed in migration 82
      itself** (`ed4401c`; 82 is applied nowhere, so no applied migration changed and no new number was needed):
      `organization_handover_asks`, closed to the API, one row an organization. The limit is as strict as before:
      taking a request back, a decline and staff ending it all leave the hour running (tested at 59 and 61 minutes).
      Eight new checks in `supabase/tests/organization-accounts.test.mjs`, four in each order.
  Found while fixing, of the same kind: the row of friends on the app's Messages tab announced an organization's
  "replies only" refusal as "Couldn't open the chat" (`94aa27b`: titled as the rule; shared test and guard).
- **Migration 82 as it now stands has not met a real project.** The six staging rehearsals and the look at the
  screens ran its text from before the hand-over's clock moved. The two staging scripts were changed to move the new
  clock (`organization-accounts.mjs`; `organization-e2e-accounts.mjs hour`) and have not run since. **Rehearse it on
  staging again before it goes to production** (Next steps).
- **The app has no test runner**, so its fixes are held by the shared unit tests (what is decided) and a source guard
  (that the screen asks). Neither proves a layout: findings 3 and 4 in particular are judged from the code.
- **Merging is deploying, and the code needs the migration:** the events queries read `author_id` and the owner join,
  which a database without 82 refuses, so Events would fail on the website and in the app. 82 must be live before
  this branch merges and before any EAS update from it. Builds already installed keep working after 82: they list
  students' events too, without the Unofficial label.
- **A reading organization still sees like and comment buttons**, in the app and on the website. A tap says why (an
  alert in the app, a bar on the website, each with the way to change the address) and sends nothing; the database's
  refusal stays behind them. They are not hidden: an event's likes and comments are the organization's own, and in
  the app the same buttons serve them.
- **The website's event form has no picture and no edit**; both are in the app. Organization hours are edited on the
  website only (the app shows them and says so).
- **In the app** the "message the author" actions on posts, reels and story replies still show for an organization
  account, since a chat a student started is the organization's to open from there. One it may not start is
  answered by the database's sentence ("Organizations reply to people who message them first.") in an alert titled
  "Message", and from the Messages tab's row of friends in one titled "Organizations reply first" (2026-12-16).
- **Google sign-in** makes student accounts only; an organization signs up with email and password.
- **A vote in a Buzz poll** now passes the same account-type trigger as the other Buzz writes
  (`buzz_poll_votes_block_business`), which also applies to business accounts.
- **Migration 57's rollback now needs 82 rolled back first:** an organization's hours use 57's
  `business_hours_valid()`. `tests/business-hours.test.mjs` checks the refusal and the newest-first order.
- **Old CampConnect Admin builds** read the same console functions; the new fields are additions.
- An EAS update from this branch needs PR #142's packages first (docs/branches/mobile-expo-58-patches.md).

## Checks

### After the fixes (2026-12-16; all offline, on the owner's Mac)

On the tree at `4777b42`, but for the shared tests, run again at `d17084a` (a test-only commit after it):

- `npm run db:test`: ✅ 78 suites, 3191 checks, 0 failures, each suite run on its own, one after another (3183
  before the fixes: the eight new checks are `organization-accounts.test.mjs`'s). Started on the tree at `ed4401c`,
  the commit that changed the migration; nothing under `supabase/` changed after it. The Mac slept for some hours in
  the middle of the run, which went on where it stood.
- `node supabase/tests/organization-accounts.test.mjs`: ✅ 208/208 in this repo's order and production's (200 before
  the fixes). The eight new checks, four in each order, are the hand-over's own clock: an owner invited a minute ago
  can be followed by a hand-over request at once, and `owner_invited_at` is left alone; the hour survives taking the
  request back, a decline and staff ending it; a second request is refused at 59 minutes and taken at 61; the clock
  is one row an organization, closed to the API, and gone with the rollback.
- `node supabase/tests/buzz-students.test.mjs`: ✅ 122/122, with 82 as changed applied on top of 83.
- `npm run test:shared`: ✅ 357/357 (24 of them `packages/shared/tests/organization-accounts.test.mjs`, 15 before).
  The nine new tests: what each kind of account opens (`accountAccess`, every role the database knows); a refusal on
  purpose told apart from a failure, for Buzz, Orbit and a chat an organization may not start, each sentence read
  from its migration; the notices blaming nothing; the Explore notice by Orbit standing; the staff views' label; an
  organization's empty Messages; Log in's label and hint; the owner field after a decline; the two emails and when
  the profile's is stale.
- `npm run test:moderation`: ✅ 429/429 (nothing of it changed).
- `npm run check -- --concurrency=1 --cache=local:r`: ✅ 9/9 tasks, none cached (typecheck of shared, moderation,
  web, admin and mobile; lint and build of web and admin), and before them the three guards: the route guard (58
  screens need sign-in, 3 sign-in screens, 2 open to both), the image guard and the new account-access guard.
- `node scripts/check-account-access.mjs` (new; run by `npm run typecheck` and `npm run check`): ✅ 55 rules hold on
  the website, the app and the staff views.
- **Not run, and owed before 82 goes to production:** the staging rehearsal of migration 82 as changed; the browser
  scenario with its new checks; any look at a fixed screen, in a browser or on a simulator. The fix round was asked
  for the offline suites; putting 82 on staging again is a step of its own (Next steps). Nothing on staging or on
  production was touched by it.

### Before the fixes (2026-12-16, the tree at `0429e60`)

All on 2026-12-16, on the tree as it was then (`main` at `5b18ff1`, with migration 83, merged in):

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

1. **A staging rehearsal of migration 82 as it now stands, and a second look at the screens**, on staging only and
   restored afterwards (on the owner's word, with a staging token): `organization-accounts.mjs --restore` with 83
   applied first, then the browser scenario with its new checks, then the app's fixed screens on a simulator. It is
   also the next chance at what is still pending: a sign-up through the forms (if the mailer's limit allows),
   "Refuse" for a hand-over in the console and the portal, an organization's own post, like and comment through a
   screen.
2. The owner's read of production's Auth settings (their token, read-only): whether the "Change email address" email
   prints the code, whether both addresses confirm, which sender. Changing the template waits on what that shows.
3. **The test with a real mailbox stays pending until the email template and the mailer are ready** (the owner,
   2026-12-16). It is the one way left to see what Supabase Auth answers an account that asks it directly for the
   refused change of address (known gaps), and whether a code email goes out before that answer. It is also where a
   sign-up through the website's and the app's forms can be watched going through, which staging's mailer limit
   prevented on 2026-12-16.
4. Each with the owner's approval, one at a time: a backup and 82 on production, applied alone and only after step
   1's rehearsal (83 is recorded after it, so `db:setup` would refuse it without `ALLOW_OUT_OF_ORDER=1`), the merge
   (which deploys both sites), the app's update (after PR #142's packages, which the owner is holding as of
   2026-12-16).
5. Android and a real device, VoiceOver included: no session has looked at either.
