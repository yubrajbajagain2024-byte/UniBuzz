# `signup-flow`

Owner: Sunil. Branched from `main` at `574d1c6` on 2026-12-17. **As of 2026-12-17 23:30 UTC: the owner approved the release; migration 84 is live on production (23:26 UTC) and
its "Confirm signup" email prints the code (23:27 UTC); PR #158 merges next, then the app's update.** The rollout's
record is in [../migrations.md](../migrations.md), row 84.

## Purpose

Sign-up for students and professors as a short, ordered flow instead of one form (the owner's brief, 2026-12-17):

1. **Role**: student or professor.
2. **Account**: first name, last name, university email, password. The university is read from the email's domain and
   shown for confirmation; the address is confirmed with the code from the email.
3. **Academic**: the major (a professor's department); for a student the class year and, optionally, the year they
   started.
4. **Courses**: a term (the university's own: Fall, Spring, Summer, or a trimester school's four) and courses picked
   from the university's catalog. Skippable.
5. **Background**: hometown and high school, both optional, each "Suggestions only" (the default) or "Show on my
   profile".
6. **Profile**: a photo and a bio, both skippable.

Then **People to follow**, ranked by what is shared (class year, major, courses, high school, hometown) with the reason
in words, and **Organizations to follow** (those matching the major first, then class year, hometown, high school).
Name, email and role are required; everything else can be skipped, and whoever skips a step is asked on Home to finish
their profile.

## What is on the branch

- **Database, migration 84** (`supabase/migrations/20261218000000_signup_flow.sql`, rollback beside it,
  `supabase/tests/signup-flow.test.mjs`): `profiles.academic_role`, `start_year`, `onboarded_at`;
  `profile_background` (closed to the API) with `my_background()`, `set_background()`, `shown_background()`;
  `universities.term_system`; `course_catalog` with `course_catalog_search()` and the internal
  `course_catalog_import()`; `set_academic_role()`, `finish_onboarding()`, `onboarding_state()`; `people_to_follow()`,
  `organizations_to_follow()`; `handle_new_user()` replaced (82's text plus the role, a first and last name, and the
  flow's start).
- **`packages/shared`**: `onboarding.ts` (the steps, their order and words, terms, reasons, the prompt),
  `queries/onboarding.ts` (every read and write), `createAccountSchema`, `academicSchema`, `backgroundSchema`,
  `profileStudyLine()` for a professor, the hand-written types.
- **Website**: `/signup` (role), `/signup?role=…` (account and code), `/signup?as=organization` (the organization
  form, unchanged), the steps under `/welcome/<step>`; the signed-in layout sends an account whose flow is open to
  `/welcome`; Home's "Finish your profile" prompt; a profile's "From …" line; "More about you" on `/settings/profile`.
- **App**: `(auth)/signup.tsx` (role, account, code; the organization form from step 1), `welcome.tsx` (the steps), the
  tabs' layout sends an open flow there, the prompt on Home's Orbit, the professor line and the "From …" line on a
  profile, "More about you" in Settings → Account & Profile.
- **Scripts**: `scripts/import-course-catalog.mjs` (a JSON or CSV course list into `course_catalog`; reads only
  without `--apply`) and `scripts/signup-code-email.mjs` (whether a project's "Confirm signup" email prints the code;
  `--apply` adds it, `--restore` puts the text back).
- **Checks for staging** (they refuse production): `supabase/tests/staging/signup-flow.mjs` (84 applied, one student
  signed up with the emailed code, every step through the apps' own queries, `--restore` rolls 84 back and compares
  the schema), `apps/web/e2e/signup-flow.mjs` (the website in a browser, from `/signup` to Home's prompt and the
  profile), and for the app `apps/mobile/e2e/flows/10-signup-account.yaml` and `11-signup-steps.yaml` with
  `apps/mobile/e2e/signup-flow-account.mjs` (the people, courses and organizations they need; the caught code).
- **One older suite changed**: `supabase/tests/business-hours.test.mjs` rolls 84 back before 82, since the catalog's
  policy asks 82's `explore_side_ok()`: on any project, 84's rollback goes before 82's.

How it works, rule by rule: [../technical-reference.md](../technical-reference.md), "The sign-up flow". The choices
and why: [../decisions.md](../decisions.md) (the rows dated 2026-12-17 that name migration 84).

## Checked, as of 2026-12-17

| Check | Result |
| --- | --- |
| `node supabase/tests/signup-flow.test.mjs` (PGlite; this repo's order and production's) | ✅ every check, both orders: applying twice, sign-up's metadata, who starts in the flow, the role's rules, the column grants, background privacy, the catalog and its importer, `onboarding_state()`, the ranking and what a reason may name, organizations' order, nothing for `anon`, the rollback restoring migration 83's schema exactly |
| `npm run db:test` (every suite; 84 added to the rollout suites' not-yet-live lists) | ✅ 81/81, in pieces: the whole list stopped at `business-hours.test.mjs` (it rolled 82 back with 84 in place) and, run one by one after it, `buzz-students.test.mjs` failed its last check (it compared with every migration, 84 now among them). Both suites corrected, both pass; no other suite failed ([../testing.md](../testing.md)) |
| `npm run test:shared` | ✅ 392/392 (13 new in `onboarding.test.mjs`), run again after the rehearsal's fixes |
| `npm run check` | ✅ 9/9 tasks and four guards (route guard: 59 screens; account access: 96 rules; test mail: 7 scripts ask the sandbox, 2 app flows marked), run again after the rehearsal's fixes |
| The importer on sample CSV and JSON files, without a project | ✅ rows counted, refused and repeated ones reported, nothing written |
| The website's new pages in a browser (a local build, `next start`, Chrome at 1280 and 390 wide; signed out, nothing submitted) | ✅ seen: `/signup` (the role), `/signup?role=student` and `?role=professor` (the account; "Your university: Texas State University" appears once the address is typed), `/signup?as=organization` (unchanged), and the six steps and Home's prompt drawn from sample data on a temporary page (never committed), for a student with a catalog and a professor without one; no browser errors. One fix from it: a suggestion's reason now wraps on a phone instead of being cut off |
| The app in Expo Go on the iPhone 16e Simulator, signed out: `e2e/flows/00-signed-out.yaml` (Maestro) | ✅ passed, its first run with Maestro: Log in, the eye, a deep link landing on Log in, **the role screen and the account screen ("Step 2 of 6")**, Forgot password. Its older password step was corrected for Maestro (the field is found by its placeholder; a typed value cannot be read) |
| The app's steps on a temporary screen with a sample profile (never committed), signed out | ✅ seen: the university named under a typed address, the academic step for a student and a professor, the term chips and the typed course code (no catalog readable signed out), hometown and high school with "Suggestions only" chosen and "Show on my profile" switching one field alone, the photo and bio, the empty lists' words |

## The staging rehearsal, 2026-12-17

Staging had neither 82 nor 83 (production has both), so 83, then 82, were applied there first, each alone; its
"Confirm signup" email printed a link only, so it was given the code for the day (`scripts/signup-code-email.mjs
--apply`). Staging's mail was caught by the sandbox throughout: 8 emails, 21 of the month's 50 used.

| Check on staging | Result |
| --- | --- |
| `node supabase/tests/staging/signup-flow.mjs` (applies 84; Auth, the REST API, the apps' own queries) | ✅ 13 passed, 0 failed, 0 skipped: a student signed up with the emailed code, a professor, an account made without the form, the major and class year, the catalog imported, searched and picked from, hometown and high school kept and shown, people and organizations in order with why, finishing and the prompt, nothing signed out |
| `apps/web/e2e/signup-flow.mjs` (the website in Chrome, a production build pointed at staging) | ✅ 12 passed, 0 failed, on its second run and again on its fourth (the first and third failed on the script alone: a label compared by case, a header met twice while the page streamed in) |
| `apps/web/e2e/password-recovery.mjs` | ✅ 10/10: the confirmation link lands a new student on `/welcome/academic` |
| `apps/web/e2e/signed-in-only.mjs` | ✅ 48/48 |
| `/signup` → "Register an organization" (a look, nothing submitted) | ✅ the organization form with its eleven fields, unchanged |
| The app, flows 10 and 11 (Expo Go on the iPhone 16e Simulator, Metro on staging's keys) | ✅ both passed on a fresh account: the role, the account with the university named, the emailed code, the six steps with a course from the catalog and the hometown switched on, people and organizations with why, Home's prompt; `state` showed every answer saved. Flow 10's last edits ran in pieces ([../testing.md](../testing.md)) |
| Staging afterwards | ✅ 84, 82 and 83 rolled back in that order, the email's text restored, both app accounts and every fixture deleted; compared with the snapshot taken before: the same 85 migrations, 12 accounts, every row count (`media_jobs` aside), the schema identical object by object |

**What it found, all fixed on the branch:**

- In the app the keyboard covered the password field on the account step (the new step pushes it into the lower
  half): the sign-up and welcome screens now bring the focused field above the keyboard (`Screen`'s `keyboardInsets`).
- Home's prompt asked for "a bio and a photo" from someone who had written a bio (a step is empty while either half
  is): with the person's own profile in hand it asks for the empty half alone, on the website and in the app.
- In the app a suggestion's reason was cut off after two lines ("Matches your major: Marine Geochemis…"): three now.
- The staging suite refuses a project without 82 and 83, and two of its own checks were corrected; the walk and the two
  flows were corrected for what a real browser and iOS do (iOS's "Use Strong Password?" and "Save Password?" sheets
  among them: apps/mobile/README.md, "The Maestro flows").

**Not run:** `apps/web/e2e/release-smoke.mjs` (it needs the release rehearsal's seed) and the whole of
`apps/web/e2e/organization-accounts.mjs` (only its first check's wording changed; the page it opens was looked at).
The website's prompt was not read in a browser with its new words (the walk's check accepts both wordings; the words
were read in the app and are unit-tested). VoiceOver on a real iPhone, and Android, were not checked.

## The release (the owner's approval of 2026-12-17, one for every step)

1. Staging: done on 2026-12-17 (above), and put back.
2. Production: ✅ a full backup, then 84 alone, 2026-12-17 23:26 UTC ([../migrations.md](../migrations.md)).
3. Production: ✅ the "Confirm signup" email prints its code above its link, 23:27 UTC. The link stays, so an older
   build of the app, which has no code step, still confirms by it.
4. Merge the pull request (the website deploys), then the app's EAS update to `preview`.
5. **Outstanding, the feature's one unfinished piece:** the catalog,
   `scripts/import-course-catalog.mjs <file> --domain txstate.edu --apply`, once the university's course data exists.
   Until then the course step takes a typed code, which is a stopgap and not the catalog (the owner, 2026-12-17).

With the approval the owner asked for two things to be plain to users, both on the branch before the merge
([../decisions.md](../decisions.md)): a professor is named "Professor (self-reported)" wherever the role shows, and
the website's check mark on such a profile reads "Verified @domain email"; and the step that asks for a hometown and
a high school, its "Suggestions only" choice and the Privacy policy say that the two are used to suggest people and
organizations to the person, and the person to people who share them, also while kept off the profile.

## Open decisions for the owner

- **A professor is self-declared**, and shown as such (above). Texas State's students and staff share
  `@txstate.edu`, so the email cannot tell them apart. `academic_role` is a label, not a permission: a professor's
  account opens everything a student's does, **Buzz included**. Whether professors should be kept out of Buzz (or of
  anything else) is not decided.
- **Shared-course counts.** A suggestion says "2 shared courses" for someone whose Classes are for friends only (the
  codes are named only when the viewer may open that person's Classes; "Only me" classes are not counted at all).
- **Texas State's course list is not loaded and has no source yet.** Until it is, the course step takes a typed code
  (checked like any class's), which is what the profile's Classes tab already does: a stopgap, with the import
  outstanding (the release, step 5).

## Left for later (not blockers)

- The profile's Classes tab still adds a class by typed code; only the flow's step picks from the catalog.
- The Classes tab's grouping and course chats' rollover (`currentTerm`, `term_end()`, `next_term()`) count semesters
  only. Nothing changes for Texas State; a trimester school needs them taught its terms before it opens.
- The staff views (the website's `/admin`, the Master Admin Portal) do not label a professor.
- An account made by an app from before the flow (its sign-up sends no role) starts with the flow finished and gets
  Home's prompt instead.
- In the app, a new member sees Home for a moment before the flow opens (the profile is read after the session).
