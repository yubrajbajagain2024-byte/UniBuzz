# `signup-courses-like-add-class`

Owner: Sunil. Branched from `main` at `d4937fb` on 2026-12-18 (2026-12-17 in Texas). State as of 2026-12-18:
written and checked offline, on the owner's Mac only (not committed, not pushed); **nothing of it is on production**.

## Purpose

The owner's request, 2026-12-18, and nothing else:

1. Sign-up's course step is identical to the profile's "Add a class": subject, course number, section, semester,
   and the optional meeting days, times and location.
2. Students are put in their classes' group chats.
3. A notice: "Class group chats automatically expire at the end of the semester, so connect with your classmates
   and make friends before the semester ends!"

## What is in it

- **No migration.** A class saved with a section already joins that section's course chat
  (`profile_classes_course_group()`, migrations 24 and 25), and `course_groups_rollover()` already deletes a chat
  once its semester has ended, which is what makes the notice true. The step joined no chat before because it saved
  a code without a section.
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
- **Walks and suite, rewritten for the new step and not run:** `apps/web/e2e/signup-flow.mjs` (the form's boxes, the
  notice word for word, a catalog pick filling the form, the class in its section's chat),
  `supabase/tests/staging/signup-flow.mjs` (the class saved with its section is in the chat the database names),
  `apps/mobile/e2e/flows/11-signup-steps.yaml` with `e2e/signup-flow-account.mjs` (`state` shows the section and
  the chat). Each now takes the run's classes off before deleting its accounts, so the chats go with them.

## Checked

Results in [../testing.md](../testing.md): the shared unit tests (397, one new: the step's words, the notice, who
sees the classes), `npm run check`.

Looked at on 2026-12-18 with sample data and no backend behind it (a temporary screen and a temporary page, both
deleted; the Supabase address a dead local port, so nothing reached staging or production):

- **The app**, in Expo Go on the iPhone 16e Simulator: the notice above the profile's "Add a class" form, open without
  the keyboard; a subject, number and section typed, Monday and Wednesday picked with their time rows; the line on who
  sees the classes and Continue under the form; Add reaching the network (and saying it could not connect); with two
  classes there, "Add class" over the list by semester; a professor's step without the notice.
- **The website**, in Chrome at 1280 and 390 points wide: the notice word for word, the form's five boxes (three and
  two on a row; stacked on a phone), seven days, three semesters, Skip with no class and Continue with two, the
  catalog's search above the form where a catalog exists, a professor's step without the notice.

## Not done

- Nothing was saved anywhere: no class was added through the step, so the class landing in its section's chat was
  not seen end to end from these screens (the database's side is unchanged and is what the profile uses today).
  Signed-in screens need staging, and staging's token is spent.
- A course picked from a catalog filling the form in was not driven (it needs a catalog and a signed-in account).
- The three staging scripts above were not run since they were changed.
- No phone was used, and VoiceOver was not listened to.

## Limits, as they are

- The semesters offered are the Classes tab's (this one, the next, the last), on both the profile and the step. A
  class added to a semester that has ended joins no chat, as from the profile.
- A professor who gives a section joins that section's chat, as from the profile today; the notice, which speaks of
  classmates, is shown to students only.
- Classes added at sign-up before this (a code without a section) are in no chat until their owner edits the class
  in the app, or removes and adds it again on the website, with a section.
- The course catalog import is still the sign-up flow's one outstanding piece: the subject and number typed here are
  the stopgap ([../decisions.md](../decisions.md)).

## Next steps, each on the owner's word

1. Commit, push and open the pull request.
2. With a fresh staging token: 83, 82 and 84 applied there, the suite, the website's walk and the app's flows 10 and
   11, then staging put back.
3. Merge (it deploys the website and the portal) and publish the app's update to `preview`.
