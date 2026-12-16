# organization-accounts

- **Owner:** Sunil. **As of 2026-12-16:** branched from `main` at `c390427`; draft PR #150. Written by an AI session.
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
| Changing the address (revised brief) | To a university one, confirmed by a code before it takes effect; Orbit opens once confirmed |
| Another handler (revised brief) | The organization can hand its account to another verified UniBuzz account, shown in place of the one before |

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
- Order of release (the owner, 2026-12-16): migration 83 has its own branch and pull request, merged first; this
  branch then goes on top of it. Migration 82 is applied on its own and must be live on production before this branch
  merges or any app build ships from it. No merge into `main` and no deploy until the owner says so.

**Asked by the owner on 2026-12-16, not decided yet. How it works as written:**

- *The reverse change, a university address back to a non-university one.* Not offered and not refused. Both apps accept only
  an address at the organization's own campus's domain as the new one, so no screen makes the reverse change. The
  database has no rule about it: Supabase Auth changes any signed-in account's address when called directly (the
  sign-up rule, `enforce_university_email()`, runs on sign-up only), and an organization that did so would read Orbit
  again from its next write, its earlier posts staying. Refusing it would be a trigger on `auth.users` in migration 82
  (applied nowhere yet).
- *A verified organization registered with a non-university address, in the Official tab.* Yes. An event is official
  by its source: a calendar feed's, or an organization's, which shows once staff (a campus admin for their campus, or
  the platform's staff) verified the organization and its owner accepted. The address decides Orbit only; no rule
  about events reads it.

Choices the brief left open, made by the AI session and easy to change (say so):

- **"A recognized university email" is an address at the organization's own campus's domain**, confirmed: the rule that
  proves a student's campus. An address of another university's domain reads only.
- **A reading organization may still** follow people, save posts, answer messages, and like or comment on events
  (events are its own ground). It may not post, share a Reel or a Story, like or comment on Orbit.
- **A hand-over needs the new person's acceptance only**, not the current owner's (who is told at once and when it
  happens) and not a second staff approval: the organization stays verified. One request an hour.
- **The apps offer only a university address** in "Registration email"; the database itself does not refuse another
  one (the account would simply read Orbit again).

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
- **Handing over.** On a verified organization `organization_account_set_owner()` asks the person named instead of
  replacing the owner; the request lives in `organization_handovers` (closed to the API; the person asked reads theirs
  through `organization_handovers_mine()`), and `organization_owner_respond()` puts them in the owner's place.
- **An account's organization shows with its account:** until it is open, the `organizations` row is read by the
  account, the owner it named and staff only, so nobody's name sits beside an organization they did not agree to.
- **Events.** `events.source` gains `'student'` and events gain `author_id`. Official: a calendar feed's event, or a
  verified organization's. Unofficial: a student's, on their verified campus, visible at once, at most five a day.
  Every event shows who posted it: the organization and the person who runs it, or the student. `'event'` joins the
  report types, and a removed event is hidden.
- **Organizations students made before** keep working: their first owner is shown as the person who runs them.

## State (as of 2026-12-16)

Committed and pushed: the first brief (`452a22d`) and the revised brief (the commit after it), in draft PR #150.

| Part | State |
| --- | --- |
| Migration 82, `20261216000000_organization_accounts.sql`, with its rollback | Written. Rehearsed on staging three times and rolled back each time: **applied nowhere** |
| `supabase/tests/organization-accounts.test.mjs` (in `db:test`) | See "Checks" |
| `packages/shared` (types, schemas, queries, `eventHost`, the email change, `usesBuzz`) | Written; unit tests in `packages/shared/tests/organization-accounts.test.mjs` |
| Website | Written; typechecks and lints. Not opened in a browser |
| App | Written; typechecks, the route and image guards pass. Not run on a simulator or a device |
| Staff: the website's console and the Master Admin Portal | Show the account's address and whether it posts on Orbit, contact details, owner, a pending hand-over; Verify waits for the owner. Typechecks |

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
- `/organizations/<id>`: the owner's Accept / Decline, "Run by", Step down; Accept / Decline for a hand-over.
- No Buzz for an organization account: no Home tab, no "Buzz" in Create, `/buzz/…` sends it home.
- A reading organization: Create offers Event alone, `/posts/new` and `/reels/new` send it to `/organization#email`,
  and Home says why with a link there.
- `/organization`: "Registration email" (the address, what it allows, a new address, the code or codes) and, once
  verified, "Account owner" with the hand-over (ask, pending, take it back).

### What the app has

The same, in `apps/mobile` (screen `organization`, components under `components/organization/`,
`lib/organization-account.ts`): the sign-up choice, the closed account's screen in place of the tabs, no compass and no
listing entry points, the organization panel on profiles, three Events pages, the event form open to every student
("Posted by: Myself" by default), the owner's Accept / Decline / Step down, Report on an event. And for the revised
brief: Home has Orbit alone for an organization account (the pager does not reach Buzz, the camera has no BUZZ mode);
a reading organization's create buttons offer the event form or the address change; the organization screen has
"Registration email" and the hand-over; the organization's page asks the person a hand-over names.

## Known gaps and decisions still open

- **Buzz in the database is migration 83**, live on production since 2026-12-16 (applied alone, ahead of 82): it
  refuses business and organization accounts at every Buzz function and server write. It is on its own branch,
  `buzz-students`, with its own pull request; this branch takes it from `main` once that merges. 82 on top of 83 is
  rehearsed offline in that work (the schema is the one the file order gives).
- **The "Change email address" email must print a code.** Staging's template prints a link only (read 2026-12-16), so
  a real person changing the address there gets no code to type; production's template was not read. Changing a
  project's template is a change to that project's Auth settings: production's needs the owner's approval. The
  rehearsal takes the codes from the admin API instead.
- **Screens were not looked at.** No browser, simulator or device has seen this. The database rules are tested offline
  and on staging through the apps' shared code; the screens are typechecked and linted only. In particular the app's
  Home with one tab (an organization's) is new code in the tab row (`sliding-tabs.tsx`) that nobody has seen run.
- **Merging is deploying, and the code needs the migration:** the events queries read `author_id` and the owner join,
  which a database without 82 refuses, so Events would fail on the website and in the app. 82 must be live before
  this branch merges and before any EAS update from it. Builds already installed keep working after 82: they list
  students' events too, without the Unofficial label.
- **In the app, a reading organization still sees** like and comment buttons, and the story tray's own "+"; the
  database answers with its sentence in the alert. A Buzz thread opened from a link has no screen of its own
  saying why it does not open. The website likewise still draws like and comment buttons for it.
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

All on 2026-12-16, on the tree this note is committed with:

- `npm run db:test`'s 77 suites, each run on its own, one after another: ✅ 77 passed, 3015 checks, 0 failures.
  Earlier failures were this branch's doing and are fixed here: `business-hours.test.mjs` rolled 57 back with 82 in
  place (see Known gaps), and the five rollout rehearsals (`stories-`, `events-`, `story-actions-`, `discover-buzz-`
  and `production-rollout`) needed 82 in their lists of migrations that came later.
- `node supabase/tests/organization-accounts.test.mjs`: ✅ 154/154, in this repo's order and production's, the
  rollback's exactness included.
- `npm run check -- --concurrency=1 --cache=local:r`: ✅ 9/9 tasks, none cached (typecheck of shared, moderation,
  web, admin and mobile; lint and build of web and admin; the app's route and image guards).
- `npm run test:shared`: ✅ 346/346 (13 of them `packages/shared/tests/organization-accounts.test.mjs`).
- Staging, `node supabase/tests/staging/organization-accounts.mjs --restore`, three runs: the first brief ✅ 22/22;
  the revised brief 25 of 26 (the one failure was the script's own row-count comparison catching
  `platform_activity_daily`, which pg_cron grows; now left out), then ✅ 26/26: sign-up through Auth, the closed
  account, staff verifying, the owner accepting, Orbit refused for an outside address and allowed after a real address
  change with both of Auth's codes, the hand-over, events from both kinds of account, the rollback. 82 is rolled back
  there; each run leaves three rows in staging's append-only audit log and nothing else.
- Not run: any browser, simulator or device; anything on production.

## Next steps

1. The owner's answers: the open choices and the two questions above, the email template.
2. `buzz-students`' pull request merges (the owner's word). Then this branch goes on top of `main`: the owner asked
   for a rebase; the branch is pushed, so that rewrites pushed commits (root CLAUDE.md says not to), unless `main` is
   merged into it instead. To settle with the owner then.
3. Each with the owner's approval, one at a time: a backup and 82 on production, applied alone (83 is recorded after
   it, so `db:setup` would refuse it without `ALLOW_OUT_OF_ORDER=1`), the "Change email address" email, the merge
   (which deploys both sites), the app's update (after PR #142's packages).
4. A look at the screens in a browser and on a simulator against staging.
