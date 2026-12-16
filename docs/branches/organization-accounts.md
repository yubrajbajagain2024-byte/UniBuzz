# organization-accounts

- **Owner:** Sunil. **As of 2026-12-15:** branched from `main` at `c390427`. Written by an AI session.
- **Purpose:** organizations (clubs, departments, the university itself) get their own sign-up and login beside the
  student one, a profile like a student's, and official events; students may post events too, shown as unofficial.
  The owner's brief of 2026-12-15. It re-opens the decision of 2026-10-31 ("events come from two sources only"), at
  the owner's request.

## The owner's decisions (2026-12-15)

| Question | Decision |
| --- | --- |
| Which addresses may an organization sign up with | Any address, Gmail and Outlook included (first answered "university domains only", changed the same day). The sign-up names its campus, and staff see the address when they review |
| The Events tabs | For you (official events only), Official, Unofficial |
| When a student's event shows | Immediately; students report it and staff hide it |
| May an organization start a private conversation | No: it replies to students who wrote first, and joins no group |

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
- **An approved organization** uses Home, posts, Stories, Reels, Buzz, Events, saved posts and its profile. The
  database refuses it the listings (apartments, roommate posts, the Marketplace, saved listings), classes and course
  chats, starting a direct conversation, and groups.
- **An account's organization shows with its account:** until it is open, the `organizations` row is read by the
  account, the owner it named and staff only, so nobody's name sits beside an organization they did not agree to.
- **Events.** `events.source` gains `'student'` and events gain `author_id`. Official: a calendar feed's event, or a
  verified organization's. Unofficial: a student's, on their verified campus, visible at once, at most five a day.
  Every event shows who posted it: the organization and the person who runs it, or the student. `'event'` joins the
  report types, and a removed event is hidden.
- **Organizations students made before** keep working: their first owner is shown as the person who runs them.

## State (as of 2026-12-15, nothing committed: every file is an uncommitted change on this branch)

| Part | State |
| --- | --- |
| Migration 82, `20261216000000_organization_accounts.sql`, with its rollback | Written. Applied nowhere (not staging, not production) |
| `supabase/tests/organization-accounts.test.mjs` (in `db:test`) | ✅ 116 checks, in this repo's order and production's, 2026-12-15, before the saved-posts change below; the full `npm run db:test` result is recorded in this file's "Checks" once it finishes |
| `packages/shared` (types, schemas, queries, `eventHost`, the sync's duplicate check) | Written; `packages/shared/tests/organization-accounts.test.mjs` ✅ 10/10 |
| Website | Written; typechecks and lints. Not opened in a browser |
| App | Written (by a parallel session of the same AI); typechecks, route guard 58 screens, image guard. Not run on a simulator or a device |
| Staff: the website's console and the Master Admin Portal | Show the account's address, contact details, owner and its answer; Verify waits for the owner. Typechecks |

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
- `/organizations/<id>`: the owner's Accept / Decline, "Run by", Step down.

### What the app has

The same, in `apps/mobile` (screen `organization`, components under `components/organization/`,
`lib/organization-account.ts`): the sign-up choice, the closed account's screen in place of the tabs, no compass and no
listing entry points, the organization panel on profiles, three Events pages, the event form open to every student
("Posted by: Myself" by default), the owner's Accept / Decline / Step down, Report on an event.

## Known gaps and decisions still open

- **Nothing was run end to end.** No browser, simulator, device or staging project has seen this. The database rules
  are tested offline; the screens are only typechecked. A staging rehearsal (apply 82, sign up an organization through
  Auth, accept as the owner, verify as staff, post events, roll back) is the next step:
  `supabase/tests/staging/organization-accounts.mjs` is written for it and has **never run** (syntax-checked only).
- **Merging is deploying, and the code needs the migration:** the events queries read `author_id` and the owner join,
  which a database without 82 refuses, so Events would fail on the website and in the app. 82 must be live before
  this branch merges and before any EAS update from it. Builds already installed keep working after 82: they list
  students' events too, without the Unofficial label.
- **Buzz.** An open organization account can use Buzz, which is anonymous. The owner's brief excluded only Explore
  and class groups; whether organizations should be kept out of Buzz was not asked. Not decided.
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
- The shared docs (status, migrations with 82 "not applied", testing, decisions with the re-opened 2026-10-31 entry,
  branches/README, the README's feature table) go in with the PR, after merging `main` (root CLAUDE.md, rule 2).
  Already changed here: the three `CLAUDE.md` files and docs/technical-reference.md.

## Checks

All on 2026-12-15, on the uncommitted tree, offline:

- `npm run db:test`: ✅ all 77 suites, run in three parts rather than as the one command (the first pass stopped at
  its first failure; the rest ran one by one, and the six that failed were rerun after their fixes). The failures
  were this branch's doing and are fixed here: `business-hours.test.mjs` rolled 57 back with 82 in place (see Known
  gaps), and the five rollout rehearsals (`stories-`, `events-`, `story-actions-`, `discover-buzz-` and
  `production-rollout`) needed 82 in their lists of migrations that came later.
- `node supabase/tests/organization-accounts.test.mjs`: ✅ 118/118, in this repo's order and production's.
- `npm run check -- --concurrency=1 --cache=local:r`: ✅ 9/9 tasks, none cached (typecheck of shared, moderation,
  web, admin and mobile; lint and build of web and admin; the app's route and image guards).
- `npm run test:shared`: ✅ 343/343 (10 of them `packages/shared/tests/organization-accounts.test.mjs`).
- Not run: any browser, simulator, device or staging project; `supabase/tests/staging/organization-accounts.mjs`.

## Next steps

1. The owner's decisions: Buzz for organizations; commit, push and open a draft PR.
2. Staging rehearsal (`SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=… node supabase/tests/staging/organization-accounts.mjs`,
   `--restore` to leave 82 rolled back), then (each with the owner's approval, one at a time): a backup, 82 on production, the merge,
   the app's update.
