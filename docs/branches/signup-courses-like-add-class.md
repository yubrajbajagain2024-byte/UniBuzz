# `signup-courses-like-add-class`

Owner: Sunil. Branched from `main` at `d4937fb` on 2026-12-18 (2026-12-17 in Texas); `main` at `2e9812a` merged in
later that day. Written by an AI session. State as of 2026-12-18: committed, pushed, **PR #164 open, not merged**;
checked offline only; **nothing of it is on production**. The work sat in a stash for most of that day while the
organization sign-up was built and released.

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
- **Walks and suite, rewritten for the new step and not run:** `apps/web/e2e/signup-flow.mjs` (the form's boxes, the
  notice word for word, a catalog pick filling the form, the class in its section's chat),
  `supabase/tests/staging/signup-flow.mjs` (the class saved with its section is in the chat the database names),
  `apps/mobile/e2e/flows/11-signup-steps.yaml` with `e2e/signup-flow-account.mjs` (`state` shows the section and
  the chat). Each now takes the run's classes off before deleting its accounts, so the chats go with them.

## Checked

Results in [../testing.md](../testing.md), all on 2026-12-18 with `main` merged in:

- `supabase/tests/signup-class-chats.test.mjs`: 11 of 11, in production's order. A class added by an account still
  signing up keeps every field; the one chat by university, semester, course and section, a classmate in it; another
  section, semester or campus another chat; none without a section or for an ended semester; a professor's section;
  nobody in a chat twice (saved again, moved and back, removed and added, the same course refused); the chat there on
  the semester's last day and gone the day after with its members and messages, the classes kept.
- The shared unit tests (409, one of them this branch's), `npm run check` (9 of 9 tasks and four guards).
- The whole `db:test` was not repeated: no SQL changed.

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

- **No class was saved through the step's screens**, on either platform: the class landing in its section's chat is
  proved for the queries the step calls (the suite above), not seen from the screens. Signed-in screens need staging,
  and staging's token is spent.
- **That the daily job is scheduled on production was not read** (`cron.job`, `course-groups-rollover`): it needs a
  token. It is the release's first look; without the job nothing deletes a chat.
- A course picked from a catalog filling the form in was not driven (it needs a catalog and a signed-in account).
- The three staging scripts above were not run since they were changed.
- The notice's final wording was not looked at on a screen: the sentence changed after the look above, the layout
  did not.
- No phone was used, and VoiceOver was not listened to.

## Limits, as they are

- **A semester ends when the database says so**: Spring on 31 May, Summer on 31 July, Fall on 31 December
  (`term_end()`), not on a university's own last day of classes. A chat is deleted by the daily run after that day,
  and its members are told a week before.
- The semesters offered are the Classes tab's (this one, the next, the last), on both the profile and the step. A
  class added to a semester that has ended joins no chat, as from the profile.
- A class without a section joins no chat; the form asks for the section, as on the profile.
- A professor who gives a section joins that section's chat, as from the profile today; the notice, which speaks of
  classmates, is shown to students only.
- Classes added at sign-up before this (a code without a section) are in no chat until their owner edits the class
  in the app, or removes and adds it again on the website, with a section.
- The course catalog import is still the sign-up flow's one outstanding piece: the subject and number typed here are
  the stopgap ([../decisions.md](../decisions.md)).

## Next steps, each on the owner's word

1. With a fresh staging token: 83, 82 and 84 applied there, the suite, the website's walk and the app's flows 10 and
   11 (three sandboxed emails), then staging put back.
2. On production: read that the daily job is scheduled; merge (it deploys the website and the portal); publish the
   app's update to `preview`. No migration and no backup of data is needed for it.
