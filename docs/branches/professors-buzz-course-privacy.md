# `professors-buzz-course-privacy`

Owner: Sunil. Branched from `main` at `d89defc` on 2026-12-17. State as of 2026-12-17: written, tested offline,
pushed, its pull request open; **nothing of it is on production**.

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
production's, the full database list, the shared unit tests, `npm run check`, and the staging checks once they run.

## Not done

- **No staging rehearsal yet, and no professor's screen was looked at on a real project.** Everything it needs is
  written (2026-12-17) and has not run: `supabase/tests/staging/buzz-professors.mjs` and
  `follow-course-privacy.mjs` (85 and 86 applied alone, checked through the apps' own queries, rolled back to the
  byte), `professor-e2e-accounts.mjs` (a student, a professor, two classmates), the website's walk
  `apps/web/e2e/professor-buzz.mjs` and the app's flows 12 and 13. Staging has none of 82, 83 and 84 and its saved
  token answers 401: the rehearsal needs a fresh token, then 83, 82, 84, 85 and 86 applied there and rolled back
  afterwards, newest first.
- VoiceOver was not listened to for the new label (the Simulator has none).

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
