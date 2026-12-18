# `professors-buzz-course-privacy`

Owner: Sunil. Branched from `main` at `d89defc` on 2026-12-17. State as of 2026-12-17: written, tested offline
and on staging, pushed, PR #160 open; **nothing of it is on production**.

## Purpose

Three things the owner decided after the sign-up flow's release (PR #158, migration 84), and nothing else:

1. **Buzz stays students' own.** A member who signed up as a professor keeps every other feature and has no Buzz,
   in the database and on both apps' screens, with the limits of a self-declared role stated.
2. **A suggestion does not tell hidden courses.** Courses kept to "Friends" or "Only me" still rank people to
   follow; neither their codes nor their number reach someone who may not open that person's Classes.
3. **The check mark's words.** On posts, Reels and lists it no longer reads "Verified student".

## What is in it

- **Migration 85**, `20261219000000_buzz_professors.sql`: `buzz_v2_account_ok()` also refuses an account whose
  `academic_role` is professor. Every Buzz function and moderated write already asks it. Rollback beside it.
- **Migration 86**, `20261220000000_follow_course_privacy.sql`: `people_to_follow()` ranks by every shared course
  and returns the number and the codes only when `can_view_profile_section(…, 'classes')` allows. Same columns.
  Rollback beside it.
- **`packages/shared`:** `usesBuzz(role, academicRole)` and `accountAccess(role, orbit, academicRole)`;
  `buzzNoticeBody()` and the general notice naming professors; the professor's choice at sign-up and the academic
  step say Buzz is not theirs and that the choice is fixed once sign-up is finished; `followReason()` says nothing
  of a course count that comes without codes; `VERIFIED_MARK_LABEL`.
- **Website:** Home's Buzz tab, swipe and notice; Buzz's pages (`refuseAccountWithoutBuzz()`); the Create menu;
  the settings' Buzz links; the four check marks; one sentence in the Privacy policy about courses and suggestions.
- **App:** `useAccountAccess()` knows a professor; Home's pager and top tabs, the camera's BUZZ mode, the privacy
  settings' Buzz section and the Buzz notice ask it; Home returns to Orbit if the account turns out to have no
  Buzz after the Buzz page was reached; the three check marks.
- **Guard:** `scripts/check-account-access.mjs` holds each of those switches in place (106 rules).

## Checked

Results and dates are in [../testing.md](../testing.md): the two new PGlite suites in the repository's order and
production's, the full database list, the shared unit tests, `npm run check`, and on staging (2026-12-17):

- 83, 82 and 84 applied to staging first (it had none), then `supabase/tests/staging/buzz-professors.mjs` (19/19)
  and `follow-course-privacy.mjs` (14/14): each migration applied alone, checked through Auth, the REST API and the
  apps' own queries, rolled back to the byte and applied again.
- `apps/web/e2e/professor-buzz.mjs` against a local build pointed at staging: 8/8, no request to production. The
  Buzz write API answered a professor 403 "Buzz is for students." for a buzz and for a reply.
- The app in Expo Go on the iPhone 16e Simulator, its bundle naming staging only: flow 12 (a professor) and flow 13
  (a student) pass.
- Staging restored: the four accounts deleted, 86, 85, 84, 82 and 83 rolled back; against the snapshot taken at
  the start, the same 85 migrations, 12 accounts, every row count (but `media_jobs`, which grows alone) and the
  schema object by object.

Seen on the way and left as found: on Home, an account whose pager of sections is off (a professor's, and an
organization's since migration 82) opens a post when a sideways swipe runs across its photo, as a tap does; the
swipe never reaches Buzz.

## Not done

- VoiceOver was not listened to for the new label (the Simulator has none), and no real phone was used.

## Limits, as they are

- "Professor" is the person's own word: the Buzz rule keeps out everyone who says they teach and not a professor
  who signs up as a student. It follows the answer while the sign-up flow is open and cannot be switched once the
  flow is finished; only the database's owner changes it then, for a student who chose it by mistake.
- A hidden course still moves a person's place in the suggestions, as a hidden hometown does.
- Left as found: an organization's rows wear the same check mark, which is not true of one registered with an
  address outside its university; the staff portal's "Verified students" count includes professors.

## Next steps, each on the owner's word

1. Migration 85 on production, alone, after a backup; read the function back and compare the schema.
2. Migration 86 the same way.
3. Merge the pull request (it deploys the website and the portal); read the live site.
4. Publish the app's update to `preview`, after `fingerprint:compare` against the testers' builds.
5. Record the rollout with a docs-only pull request, move this file's summary to [../history.md](../history.md)
   and delete the branch.
