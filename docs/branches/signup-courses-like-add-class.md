# `signup-courses-like-add-class`

Owner: Sunil. Branched from `main` at `d4937fb` on 2026-12-18 (2026-12-17 in Texas); `main` at `2e9812a` merged in
later that day. Written by an AI session. State as of 2026-12-18: committed, pushed, **PR #164 open, not merged**;
checked offline and rehearsed on staging (the suite, the website, the app), staging put back afterwards;
**nothing of it is on production**. The work sat in a stash for most of that day while the organization sign-up was
built and released.

## Purpose

The owner's request (2026-12-18, repeated in full when the work was taken up again), and nothing else:

1. Sign-up's course step is identical to the profile's "Add a class": subject, course number, section, semester,
   meeting days, time and location, on the website and in the app.
2. Students are put in the class group chat of their university, semester, course and section, never twice.
3. A notice: "Class group chats automatically expire at the end of the semester. Connect with your classmates and
   make friends before the semester ends!"
4. The chats end when the semester ends.
5. The existing class and group chat infrastructure is reused.

## What is in it

- **No migration.** Everything in points 2 and 4 is what migrations 24 and 25 (live) already do for the Classes tab:
  a class saved with a section joins that section's chat (`profile_classes_course_group()`), there is one chat per
  university, semester, course and section (`course_groups_unique`), a person is added with `on conflict do nothing`,
  and `course_groups_rollover()` deletes a chat, its members and messages the day after its semester ends (a daily
  job, 09:15 UTC, where pg_cron is installed). The step joined no chat before because it saved a code without a
  section.
- **`packages/shared`:** `CLASS_CHAT_EXPIRY_NOTICE` (the notice, word for word) and `ClassPrefill` in `profile.ts`;
  the step's words for a student and for a professor, and `signupClassesNote()` (who sees the classes), in
  `onboarding.ts`. The step no longer says "your schedule stays yours": it takes days, times and a room.
- **App:** `ClassesSection` (`components/profile/classes-section.tsx`) takes `startOpen`, `flush` and `finder`;
  `CoursesStep` (`components/welcome/profile-steps.tsx`) mounts it under the notice. The form opens without the
  keyboard when the step starts; after the first class it waits behind "Add class", as on the profile.
- **Website:** `ProfileClasses` (`components/profile/profile-classes.tsx`) takes `startOpen`, `compact` and
  `finder`; `CoursesStep` (`components/welcome/courses-step.tsx`) mounts it under the notice, and the page hands it
  the Classes tab's groups and semesters. The step's own add and remove actions are gone: the Classes tab's
  (`actions/profile-page.ts`) do both.
- **The catalog** is kept: where a university has one, its search sits above the form and a pick fills in the
  subject, number and name; the section is still typed, since the catalog has no sections. No university has one yet.
- **A suite for the promises:** `supabase/tests/signup-class-chats.test.mjs` (in `db:test`), through the queries the
  step saves with.
- **Walks and suite, rewritten for the new step:** `apps/web/e2e/signup-flow.mjs` (the form's boxes, the
  notice word for word, a catalog pick filling the form, the class in its section's chat),
  `supabase/tests/staging/signup-flow.mjs` (the class saved with its section is in the chat the database names; a
  classmate in it once, another section another chat; the semester's end, run for a semester nobody else on staging
  has; the daily job's row in `cron.job`), `apps/mobile/e2e/flows/11-signup-steps.yaml` with
  `e2e/signup-flow-account.mjs` (`state` shows the section and the chat). Each takes the run's classes off before
  deleting its accounts, so the chats go with them.

## Checked

Results in [../testing.md](../testing.md), all on 2026-12-18 with `main` merged in:

- `supabase/tests/signup-class-chats.test.mjs`: 11 of 11, in production's order. A class added by an account still
  signing up keeps every field; the one chat by university, semester, course and section, a classmate in it; another
  section, semester or campus another chat; none without a section or for an ended semester; a professor's section;
  nobody in a chat twice (saved again, moved and back, removed and added, the same course refused); the chat there on
  the semester's last day and gone the day after with its members and messages, the classes kept.
- The shared unit tests (409, one of them this branch's), `npm run check` (9 of 9 tasks and four guards).
- The whole `db:test` was not repeated: no SQL changed.

**On staging, 2026-12-18** (a fresh token from the owner; 83, 82 and 84 applied, then 85 to 88 for the walks; three
sandboxed emails, 26 of the month's 50 used):

- **The suite**, 17 of 17 through Auth, the REST API and the apps' own queries. The class the step saves is in
  `MGEO 3358-001 · Fall 2026` with one membership. A class without a section is in no chat; a classmate who gives the
  same section is in the same chat, once each, with the days, times and room kept; their Messages lists it once;
  nobody outside reads it. Another section is another chat; moving there and back, saving again and adding the course
  twice never double a membership. **The semester's end**, for a semester nobody else on staging has (Fall 2098, so
  no other session's chat was touched): the chat there on its last day and its members told once; the day after, the
  chat, its members and its message gone, the classes kept without a chat, this semester's chat untouched; a
  student's own call of the cleanup refused. **The daily job on staging:** `course-groups-rollover`, `15 9 * * *`,
  `select public.course_groups_rollover()`, active, its last three daily runs succeeded.
- **The website**, 12 of 12 in Chrome against a local production build pointed at staging: the notice word for word
  over the Classes tab's form (subject, number, section, location, name, seven days, three semesters), a catalog
  course filling it in, section 001 typed, the class saved in its section's chat with one membership.
- **The app**, flows 10 and 11 in Expo Go on the iPhone 16e Simulator: the notice word for word, "Add a class" with
  its Section box, the catalog's course filling the form in, 001 typed, the class saved and listed under "Fall 2026 ·
  This semester", every later step to Home's prompt; the database holding the class in `MGEO 3358-001 · Fall 2026`;
  and the chat listed under Messages, Groups (a temporary flow). The screenshots show the form's every field:
  Subject, Course number, Section, Meeting days and times, Location, Class name, Semester.
- **Staging put back:** the run's accounts and rows deleted, the "Confirm signup" email's text restored, 88, 87, 86,
  85, 84, 82 and 83 rolled back in that order, and staging compared with a snapshot taken before: the same 85
  migrations, 12 accounts, every row count (`media_jobs` aside), the schema identical object by object.

Looked at earlier that day with sample data and no backend behind it (a temporary screen and a temporary page, both
deleted; the Supabase address a dead local port, so nothing reached staging or production), with the notice's first
wording:

- **The app**, in Expo Go on the iPhone 16e Simulator: the notice above the profile's "Add a class" form, open without
  the keyboard; a subject, number and section typed, Monday and Wednesday picked with their time rows; the line on who
  sees the classes and Continue under the form; Add reaching the network (and saying it could not connect); with two
  classes there, "Add class" over the list by semester; a professor's step without the notice.
- **The website**, in Chrome at 1280 and 390 points wide: the notice, the form's five boxes (three and two on a row;
  stacked on a phone), seven days, three semesters, Skip with no class and Continue with two, the catalog's search
  above the form where a catalog exists, a professor's step without the notice.

## Not done

- **That the daily job is scheduled on production was not read** (`cron.job`, `course-groups-rollover`): it needs a
  production token. It is the release's first look; without the job nothing deletes a chat. Staging has it, as the
  same migration schedules it.
- **The job itself was not watched deleting a chat on a real day after a semester**: staging's clock cannot be moved.
  What ran is the function the job calls, for the day after a semester's end, on staging (one far semester) and in
  PGlite.
- No walk picks meeting days, times or a room on a screen: the boxes are seen there, and the values are saved and
  read back through the apps' queries (the staging suite).
- The app's flow 11 ran in two pieces, not as one file: its first run stopped on the line after the save (a selector
  of the flow's, corrected), and the rest ran from that line on the open screen.
- No phone was used, and VoiceOver was not listened to. Nothing signed in was looked at on production.

## Limits, as they are

- **A semester ends when the database says so**: Spring on 31 May, Summer on 31 July, Fall on 31 December
  (`term_end()`), not on a university's own last day of classes. A chat is deleted by the daily run after that day,
  and its members are told a week before. As of 2026-12-18 "this semester" is Fall 2026: a chat joined at sign-up
  now is deleted on 1 January 2027, and the form offers Spring 2027 beside it.
- The semesters offered are the Classes tab's (this one, the next, the last), on both the profile and the step. A
  class added to a semester that has ended joins no chat, as from the profile.
- A class without a section joins no chat; the form asks for the section, as on the profile.
- A professor who gives a section joins that section's chat, as from the profile today; the notice, which speaks of
  classmates, is shown to students only.
- Classes added at sign-up before this (a code without a section) are in no chat until their owner edits the class
  in the app, or removes and adds it again on the website, with a section.
- The course catalog import is still the sign-up flow's one outstanding piece: the subject and number typed here are
  the stopgap ([../decisions.md](../decisions.md)).

## Next steps, on the owner's one approval

On production, with a fresh token: read that the daily job is scheduled (if it is not, stop and say so before the
merge); merge PR #164 (it deploys the website and the portal); publish the app's update to `preview` once the
fingerprint matches the testers' builds; record the release. No migration and no backup of data is needed for it.
