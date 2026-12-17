# `signup-flow`

Owner: Sunil. Branched from `main` at `574d1c6` on 2026-12-17. **As of 2026-12-17: pushed with a pull request open,
not merged; migration 84 is on no project (not staging, not production).** Merging deploys the website, and the new
pages need 84: it must be live first (root CLAUDE.md, Workflow).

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
| `npm run test:shared` | ✅ 392/392 (13 new in `onboarding.test.mjs`) |
| `npm run check` | ✅ 9/9 tasks and four guards (route guard: 59 screens; account access: 96 rules; test mail: 7 scripts ask the sandbox, 2 app flows marked) |
| The importer on sample CSV and JSON files, without a project | ✅ rows counted, refused and repeated ones reported, nothing written |
| The website's new pages in a browser (a local build, `next start`, Chrome at 1280 and 390 wide; signed out, nothing submitted) | ✅ seen: `/signup` (the role), `/signup?role=student` and `?role=professor` (the account; "Your university: Texas State University" appears once the address is typed), `/signup?as=organization` (unchanged), and the six steps and Home's prompt drawn from sample data on a temporary page (never committed), for a student with a catalog and a professor without one; no browser errors. One fix from it: a suggestion's reason now wraps on a phone instead of being cut off |
| The app in Expo Go on the iPhone 16e Simulator, signed out: `e2e/flows/00-signed-out.yaml` (Maestro) | ✅ passed, its first run with Maestro: Log in, the eye, a deep link landing on Log in, **the role screen and the account screen ("Step 2 of 6")**, Forgot password. Its older password step was corrected for Maestro (the field is found by its placeholder; a typed value cannot be read) |
| The app's steps on a temporary screen with a sample profile (never committed), signed out | ✅ seen: the university named under a typed address, the academic step for a student and a professor, the term chips and the typed course code (no catalog readable signed out), hometown and high school with "Suggestions only" chosen and "Show on my profile" switching one field alone, the photo and bio, the empty lists' words |

**Not run, and why: nothing was run against a real project.** Staging has no migration 84 and no staging token is
on the Mac (memory: a fresh one per step), so: no sign-up with a real confirmation code, no signed-in walk of
`/welcome` on the website or in the app, no course picked from a loaded catalog on a screen, no suggestion list drawn
from real rows, no profile seen with a hometown shown. The checks for exactly that are written and wait for staging:
`supabase/tests/staging/signup-flow.mjs`, `apps/web/e2e/signup-flow.mjs`, the app's flows 10 and 11. They parse, pass
the mail guard and their imports resolve; **none has run**. The older walks edited for the new steps
(`apps/web/e2e/password-recovery.mjs`, `signed-in-only.mjs`, `organization-accounts.mjs`, `release-smoke.mjs`) have not
run either.

## Before it can be released (each a write to a real project, each needing the owner's word)

1. Staging (the owner's go-ahead of 2026-12-17 covers it; it waits for a staging token): `node
   supabase/tests/staging/signup-flow.mjs` (applies 84), `node scripts/signup-code-email.mjs --apply`, the website's
   walk and the app's two flows, the older walks, then everything put back (`--restore`, the email's text restored).
   The sandbox's mail budget: about five emails.
2. Production: a full backup, 84 alone in one transaction with its `_migrations` row, `notify pgrst`.
3. Production: `scripts/signup-code-email.mjs --apply` (one Auth setting: the "Confirm signup" email's text). Without
   it the code step has no code to enter; the email's link still confirms the address and lands on `/welcome`.
4. Merge the pull request (the website deploys), then the app's EAS update.
5. The catalog: `scripts/import-course-catalog.mjs <file> --domain txstate.edu --apply`, once there is a file.

## Open decisions for the owner

- **A professor is self-declared.** Texas State's students and staff share `@txstate.edu`, so the email cannot tell
  them apart. `academic_role` is a label, not a permission: a professor's account opens everything a student's does,
  **Buzz included**. Whether professors should be kept out of Buzz (or of anything else) is not decided.
- **Shared-course counts.** A suggestion says "2 shared courses" for someone whose Classes are for friends only (the
  codes are named only when the viewer may open that person's Classes; "Only me" classes are not counted at all).
- **Texas State's course list is not loaded and has no source yet.** Until it is, the course step takes a typed code
  (checked like any class's), which is what the profile's Classes tab already does.

## Left for later (not blockers)

- The profile's Classes tab still adds a class by typed code; only the flow's step picks from the catalog.
- The Classes tab's grouping and course chats' rollover (`currentTerm`, `term_end()`, `next_term()`) count semesters
  only. Nothing changes for Texas State; a trimester school needs them taught its terms before it opens.
- The staff views (the website's `/admin`, the Master Admin Portal) do not label a professor.
- An account made by an app from before the flow (its sign-up sends no role) starts with the flow finished and gets
  Home's prompt instead.
- In the app, a new member sees Home for a moment before the flow opens (the profile is read after the session).
- The Privacy page does not yet say that hometown and high school are used for suggestions.
