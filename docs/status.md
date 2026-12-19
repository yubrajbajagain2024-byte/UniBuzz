# Project status

As of **2026-10-31**. Sources: the code, commit messages, and the owner's deploy notes (read-only
checks of production). Migration-by-migration status is in [migrations.md](migrations.md); branch
details in [branches/](branches/README.md). Refer to an item below by its title.

## Completed (on `main`)

- **Buzz is students' own in the database** (2026-12-16, PR #151, migration 83, live; [history.md](history.md)): a
  business account is refused at every Buzz function and server write; before, one calling the API by hand could read
  Buzz and post through the website's write API. Nobody had. Left for later: the website's write API moderates a
  refused account's text before the database refuses it.
- **Signed in only, and private uploads** (2026-12-14, PRs #146 to #148, migrations 79 to 81; [history.md](history.md)):
  signed out, the website and the app show only Log in, Sign up and the public pages, and the database refuses the rest;
  show/hide on every password field; a link opened signed out in the app returns to its screen after logging in;
  uploaded photos open only through signed links, for signed-in people who can see what shows them.
- **Accounts:** university-email-only sign-up (form + trigger), confirmation email, optional
  Google sign-in, profiles (TikTok style), profile privacy controls, verified-student badge.
- **Social:** follows with private follower lists, threaded comments with likes, sharing to friends,
  blocking, notifications with mutes and mark-all-read, activity status, push (migration 36).
- **Home:** Orbit (posts + reels blend), Buzz tab, Reels viewer, floating "+" on Orbit, the menu
  under your photo; Posts kept as a tabless section.
- **Create flow (app):** camera first (BUZZ | POST | REEL | SNAP since 2026-10-30, front lens by default), gallery,
  editor, publish with title, link, audience (campus | global | friends | selected) and comments
  switch; roommate posts and Marketplace items made in the same flow, optionally anonymous.
- **Search** (the former Discover tab, a screen behind the magnifier beside the bell since the
  `events` branch): search plus popular posts, topics and accounts per campus (falls back until 44
  is live).
- **Buzz v2:** anonymous threads, moderation engine, staff console at `/admin` (41 + 42 live since
  2026-10-26). Since PR #41 (2026-10-27) an emoji no longer holds a Buzz for review. In the app,
  replies form a Reddit-style tree, feed cards show a top reply, and each day's prompt has one
  thread per feed; in the app and on the website a buzz may have a category. These need 51 to 54,
  not live as of 2026-11-01; until then both fall back (two levels, no top reply, prompt answers
  as their own buzz, no category kept).
- **Messages:** realtime chats, groups, semester course chats, voice messages, replies,
  attachments, requests, mute; **Snaps** (view-once); **Calls** (built; paused and hidden for the
  launch, "Calls hidden for the launch" below).
- **Explore:** apartments with PostGIS distance and maps, roommates, Marketplace (one video per
  item, no comments), anonymous listings with per-chat reveal (47, live since 2026-10-27).
- **Business portal** (`/business`): live with migration 39. Its left sidebar, Billing and Settings pages (PR #56,
  2026-10-29 03:34 UTC) and the Inbox below Overview with live alerts and inquiry context (PR #57, 04:06 UTC; for
  businesses awaiting review too since PR #58, 06:14 UTC) are on production too; Ads and Analytics still need 49 and 50.
  **Made instant on `business-performance`** (2026-10-30, pushed, PR to open): no Auth round trip per request
  (local token verification in the proxy and the portal), parallel and deduplicated reads, pages prefetched in full on
  intent, skeletons that wait 160 ms, filters that cost no request, one live channel and a self-updating Inbox list;
  `npm run check` and the unit tests pass, the browser timings (`apps/web/e2e/business-performance.mjs`) still need a
  staging run ([branches/business-performance.md](branches/business-performance.md)).
- **Staging** (`campconnect-staging`) has production's migrations since 2026-10-28 (it got 41, 42,
  45 and the two admin migrations then; `verify.mjs --live` against it matches production's model).
- **Video:** Mux uploads and tours. **Mobile:** Expo SDK 58 / RN 0.88; Android release build works
  (R8 rule for LiveKit).
- **AI documentation:** the root `CLAUDE.md` (PR #42), restructured on 2026-10-27 into one shared
  file plus these docs (PR #45).

## Open work, in priority order

- **A secure change of an organization's owner: written, tested and rehearsed on staging; waits for the release**
  (as of 2026-12-19 UTC; branch `organization-ownership-transfer`, **PR #167 open, not merged**; migration 89
  not on production; [branches/organization-ownership-transfer.md](branches/organization-ownership-transfer.md)). The owner's brief of
  2026-12-18: started from the organization account or by the owner from their own account; three confirmations in
  order (the owner's approval with their password again, a single-use code emailed to the organization's registered
  address, the new owner's acceptance, checked for a verified student or staff account at that moment); cancelled by
  either side, gone after 48 hours, one at a time and one an hour, none while the organization awaits approval, its
  address held meanwhile; staff approving in the place of an owner who cannot, with the reason; ownership moved in
  one transaction with the previous owner's rights removed and everything else kept; every step in the audit log; on
  the website, in the app and in both staff views. **The change also closes the organization's account** (the
  owner's instruction of 2026-12-18): its password is removed and it is signed out everywhere, and it opens only
  with a new password that the new owner approves from their own account; a reset through the organization's
  mailbox opens nothing by itself. How it works: [technical-reference.md](technical-reference.md),
  "Organization accounts"; results: [testing.md](testing.md).
  **Rehearsed on staging 2026-12-19 UTC**, through real sessions and Auth's own email, in a browser and through
  the app, the account's lock included, and rolled back there. **Open, in order:** (1) the release the owner
  approved on 2026-12-18, migration and code together (between them the old screens cannot approve): a backup,
  production's "Reauthentication" email template read (it must print the code), migration 89, the merge, the app's
  update; (2) not seen anywhere: the Master Admin Portal's Support card and staff approving in an owner's place in
  a browser, a real phone, anything on production; (3) for the owner to decide: someone who reads an organization's
  mailbox cannot open its account, but can still lock its owner out through Auth (a reset, a moved address, a second
  factor) until staff put it right by hand ([branches/organization-ownership-transfer.md](branches/organization-ownership-transfer.md),
  "Judgment calls").
- **Sign-up's course step is the profile's "Add a class" form: released**
  (2026-12-18 UTC; branch `signup-courses-like-add-class`, **merged as PR #164 on the owner's approval of the
  release**, which deployed both sites at 23:33 UTC; the app's update on `preview` since 23:37 UTC; no migration;
  [history.md](history.md)). The owner's request: the step identical to "Add a class" (subject, course number,
  section, semester, meeting days, times and location) on the website and in the app; students put in the group
  chat of their university, semester, course and section, never twice; the notice "Class group chats automatically
  expire at the end of the semester. Connect with your classmates and make friends before the semester ends!"; and
  the chats ending with the semester.
  **How:** on each platform the step mounts the Classes tab's own component, so the form, its rules and its list
  are one thing. The section, required as on the profile, is what joins the chat: the database does it when a class
  is saved with one, keeps one chat per university, semester, course and section and one membership per person,
  and deletes the chats the day after a semester ends (migrations 24 and 25). A student reads the notice above the
  form, word for word; a professor (whose section joins its chat too) reads it in the step's own words. A catalog,
  once a university has one, is searched above the form and fills in the subject, number and name.
  **The expiry job on production, read on 2026-12-19 00:14 UTC (read only):** `course-groups-rollover` is scheduled
  and active (`15 9 * * *`, `select public.course_groups_rollover()`), its last five daily runs succeeded, and the
  function it calls is migration 25's text for text; a chat's members and messages go with it and the class stays
  ([history.md](history.md)). Nothing had to be scheduled. **Its first deletion on production is due on 2027-01-01
  at 09:15 UTC** (Fall 2026; no semester has ended since course chats went live on 2026-10-17): worth one look at `cron.job_run_details`
  and `course_groups` that day.
  **Open:**
  1. Classes added at sign-up before this release (a code without a section) are in no chat until their owner edits
     the class in the app, or removes and adds it again on the website, with a section.
  2. The course catalog import, still the sign-up flow's one outstanding piece (below).
  **Limits, as they are:** a semester ends when the database says so (Spring on 31 May, Summer on 31 July, Fall on
  31 December, `term_end()`), not on a university's own last day; members are told a week before. The semesters
  offered are the Classes tab's (this one, the next, the last); a class added to an ended semester, or without a
  section, joins no chat.
  **Not checked:** anything signed in on production; the daily job deleting a chat on a real day after a semester,
  on any project (what ran is the function it calls, for that day, on staging for one far semester and in PGlite); days, times or
  a room picked on a screen (saved and read back through the apps' queries); the app's flow 11 as one file; a real
  phone, VoiceOver, a tester's phone.
- **The app's organization sign-up in steps: released** (2026-12-18 UTC; branch `organization-signup-steps`,
  **merged as PR #162 on the owner's approval of the release**, which deployed both sites; migrations 87 and 88
  live on production since 18:32 and 18:33 UTC that day, the app's update on `preview` since 18:39 UTC;
  [history.md](history.md), [migrations.md](migrations.md)).
  The owner's request: six short steps like the student onboarding instead of one long form (name and kind; sign-in
  email and its code; account owner; profile details; photo and hours; review and submit), each saved and resumed;
  the owner found by a live search with name, @username and photo (migration 87); the hours editor in the app;
  services as chips; the pending status on a screen of its own, apart from the editing forms. The website's
  one-page form is unchanged. **Checked before the release:** offline (both migrations' suites in both orders, the
  shared unit tests, the whole database suite, `npm run check`), and on staging: migration 87 through the real
  Auth, API and Storage (19 of 19), migration 88 through Storage's own policies (11 of 11), and the app's whole
  sign-up in the Simulator from "Register an organization" to an open account, with the owner declining, another
  chosen, accepting, and staff verifying ([testing.md](testing.md)). Staging was put back as it was.
  **Found on staging and fixed before the merge:** an organization that is not open yet could not upload its
  picture at all, the forms released earlier included (migration 88: its own organizations folder, twenty files
  while closed); step 1 could send a campus it did not show; two lines said the sign-in address is never shown
  while the profile starts with it as its contact email. The search was also tightened before any project had it:
  nobody outside the organization's own campus by name, and no search before the organization exists.
  **Not checked, as of 2026-12-18:** nothing signed in on production (no organization was registered there after
  the release; the proof of the search and of the upload is staging's); the update on a tester's phone; a real
  phone at all, VoiceOver, Android; the emailed code in a real mailbox; the website's organization forms after 88
  (a pending organization's picture uploads there too now, by the same rule), not looked at in a browser; the
  hand-over between two owners in the app's new picker. No committed flow picks a photo (iOS's picker takes a tap
  by position only). On a 6.1-inch iPhone step 1's Continue starts below the fold (the screen scrolls).
- **Professors without Buzz, hidden courses in suggestions, the check mark's words: released** (2026-12-18 UTC,
  the evening of 2026-12-17 in Texas; branch `professors-buzz-course-privacy`, **merged as PR #160 on the owner's
  approval of the release**, which deployed both sites; migrations 85 and 86 live on production since 02:01 UTC
  that day, the app's update on `preview` since 02:07 UTC; [history.md](history.md),
  [migrations.md](migrations.md)). The owner's three decisions after the sign-up flow's release:
  **1. Buzz stays students' own.** A member who signed up as a professor keeps everything else and has no Buzz:
  migration 85 makes the database refuse (the one question every Buzz function and moderated write asks), and the
  website and the app offer no Buzz tab, page, composer or link and show a notice instead.
  **2. A suggestion does not tell hidden courses.** Migration 86: every shared course ranks, Classes kept to "Only
  me" too, and neither the codes nor the number reach someone who may not open that person's Classes.
  **3. The check mark** on posts, Reels and lists reads "Verified university email", not "Verified student".
  **What the Buzz rule is worth, stated:** "professor" is the person's own word (students and staff share
  `@txstate.edu`). The rule keeps out everyone who says they teach and not a professor who signs up as a student;
  it follows the answer while the sign-up flow is open and cannot be switched once the flow is finished; a student
  who chose Professor by mistake needs the database's owner to change it (the choice, the next step and the notice
  say so). Telling faculty from students takes the university's records, which nothing reads.
  **What hidden courses still move:** a person's place in the list, as a hidden hometown does.
  **Rehearsed on staging, 2026-12-17** (83, 82 and 84 applied there first, everything rolled back afterwards,
  staging's schema identical to its start): 85 and 86 each applied alone and checked through the apps' own queries
  (19/19 and 14/14), a professor's and a student's screens on the website (8/8) and in the app on the Simulator
  (flows 12 and 13); results in [testing.md](testing.md).
  **Not checked:** VoiceOver was not listened to for the new label (the Simulator has none); no real phone was
  used; the update was not looked at on a tester's phone; production has no professor's account (all 11 profiles
  were students when 85 ran), so there the refusal was read from the function and the signed-out API, and a
  professor's screens were walked on staging only.
  **Left as found:** an organization's rows wear the same check mark, which is not true of one registered with an
  address outside its university; the staff portal's "Verified students" count includes professors.
- **The sign-up flow for students and professors: released, with the course catalog outstanding** (2026-12-17;
  branch `signup-flow`, **merged as PR #158 on the owner's approval of the release**, which deployed both sites;
  migration 84 live on production since 23:26 UTC that day, the "Confirm signup" email printing its code since 23:27
  UTC, the app's update on `preview` since 23:35 UTC; [history.md](history.md), [migrations.md](migrations.md)).
  Sign-up is role → account (the university shown from the email's domain, the address confirmed by a code) →
  studies → courses → hometown and high school (suggestions only unless shown) → profile, each later step skippable,
  then people and organizations to follow with the reason for each; whoever skips a step gets "Finish your profile"
  on Home. On the website and in the app; rehearsed on staging on both before the release
  ([testing.md](testing.md)).
  **Outstanding, the feature's one unfinished piece: the course catalog.** Texas State's course list is not loaded
  and has no source file yet, so the course step takes a typed code. That is a stopgap, not the catalog the feature
  asks for (the owner, 2026-12-17): the step is complete only once the university's course data exists and
  `scripts/import-course-catalog.mjs <file> --domain txstate.edu --apply` has loaded it (a production write, on the
  owner's word).
  **Decided by the owner since (2026-12-17) and released on 2026-12-18 UTC:** professors are kept out of Buzz, and
  a suggestion no longer says "2 shared courses" for someone whose Classes the caller may not open (the entry
  above; migrations 85 and 86).
  **Left for later, not blockers:** the profile's Classes tab still adds a class by typed code; the Classes tab's
  grouping and course chats' rollover count semesters only (nothing changes for Texas State; a trimester school
  needs them taught its terms); the staff views do not label a professor; an account made by an app from before the
  flow starts with it finished and gets Home's prompt instead; in the app a new member sees Home for a moment before
  the flow opens. **Not checked:** the update on a tester's phone, VoiceOver on a real iPhone, Android; the
  wordings added with the release were unit-tested and built, not walked on staging again; no account was signed up
  on production (signed-in checks use staging's accounts).

- **A published event that was not under Events** (2026-12-17; branch `events-appear-after-publishing`, **merged as
  PR #156 on 2026-12-17 on the owner's word**, which deployed both sites, and the app's update went to the testers'
  builds the same hour; the website, the app and `packages/shared`, no migration; [history.md](history.md)). The
  owner published an event and did not find it in the Events section. **Production's row was not read** (no session
  holds a production token), so which of the causes below hid his event is not known from here; each was found in
  the code and is fixed.
  **Found:** (1) in the app, the three lists read the database when they first open and on a pull, and nothing told
  them an event was published, edited, cancelled or deleted on another screen: a new event was in none of them until
  the app was restarted; (2) on both, the lists asked for events that start later or end later, so an event without an
  end left every list the moment it started, and an all-day event posted for today without an end (what the app's form
  sends) was never listed, while its own page said "Happening now"; (3) on both, For you asked for official events only
  (the owner's rule of 2026-12-15), so a student's event was on Unofficial alone, and it took the 200 soonest official
  events, which the calendars fill, so an organization's event a few weeks out never reached the ranking, not even for
  its followers. **Not a fault:** the database saves a student's event as unofficial and scheduled on their campus, a
  verified organization's as official and scheduled, a member's for a club staff have not verified as pending (its
  members and staff see it), and refuses an organization account staff have not verified; the website's pages are
  server-rendered and its publish action revalidates `/events`. **The fix:** the lists ask for what is not over by
  the rule the pages already use (`unendedEventStarts`); For you takes every event the reader may see, official or a
  student's, and asks for what people posted on its own (`listForYouEvents`, `forYouEvents`; the decision is revised in
  [decisions.md](decisions.md)); the app's lists read again when an event is written
  (`apps/mobile/src/lib/events-changed.ts`); [technical-reference.md](technical-reference.md), "Upcoming, and a new
  event". **Checked:** the units, a new offline database suite that posts and reads with the apps' own queries under
  row-level security, `npm run check`, and on staging on 2026-12-17 (a fresh token from the owner): the API suite with
  its new check (39 passed, 1 skipped: the real API takes the nested date filter), the website in a browser (7 of 7)
  and the app on the simulator, where a published event was in Unofficial and For you on the way back with no pull
  and no relaunch, and For you held students' and an organization's events, each labelled
  ([testing.md](testing.md), "A published event under Events on the screens"). **Not checked:** an edit, a cancel and
  a delete on a screen, Android, a real phone, VoiceOver. **Left:** a read of the owner's own event on
  production if he wants its row checked (a fresh read-only token), a look at the update on a tester's phone, and
  the staging token of 2026-12-17, which is spent and should be revoked.
- **Organization approvals, found from Users** (2026-12-17; branch `organization-approvals-in-users`, **merged as
  PR #155 on 2026-12-17 on the owner's word**, which deploys both sites; the staff app and `packages/shared` only, no
  migration; [history.md](history.md)). The owner signed an
  organization up on production after the release and found no way to review or approve it from the portal's Users
  page. What was true: the review existed (Support → Requests, and Content → Organizations), but nothing under Users
  said an account was an organization's or led to its review, and on the review row Verify stays off, with only a
  tooltip, until the organization's address is confirmed and the owner it named has accepted (the owner's rule of
  2026-12-15, kept: the database refuses Verify before that). **The branch:** the Users page marks an organization's
  account (`Organization`, and where its registration stands), shows a notice and a tab **Organization approvals** with
  the count (to `/organizations?show=awaiting`), an organization account's own page carries the review row and its
  buttons, every row that is not approved says whose move it is in words (`organizationReviewStep()`), Support lists
  the ones staff can decide now first, and the account and the owner on a row link to their pages under Users
  ([technical-reference.md](technical-reference.md), "Finding a registration from Users"). **Checked:** the units, a
  new offline database suite that holds the words to what the database takes at each stage, `npm run check`, and the
  new pieces drawn on a local build with made-up rows, desktop and phone ([testing.md](testing.md)). **Not checked:**
  the pages in a browser against a database (staging's saved token answered 401 on 2026-12-17, and no session may sign
  in to production's portal); production's rows were not read, so where the owner's organization stands is not known
  from here. **Open:** the owner's own look at the portal on production (Users, the organization's account, its
  row and buttons), and a run in a browser against a database once staging has a token again.
  **Left for later:** an account whose sign-up could not keep its details (a name already taken on its campus) has no
  organization yet and shows under Users unmarked until it logs in and finishes them (marking it needs the role from
  `admin_users_list`, a migration); the marks come from the first 200 organizations the database lists, the unapproved
  first; the website's `/admin` console still shows only the tooltip.
- **Organization accounts and students' events: released on 2026-12-17** (migration 82 at 09:10 UTC, Auth's mail through Resend at 09:13, PR #150 merged at 09:16 with both sites deployed, the app's update to the testers' builds at 09:20; [history.md](history.md)). **Open after the release:** the owner's two looks with real mailboxes (an email of Auth's arriving from `noreply@unibuzz.win`; an organization's change of address with both codes), which no session can make; a DMARC record for `unibuzz.win`; Resend's free plan of 100 emails a day before a larger launch; Android, a physical device and VoiceOver. The branch is retired ([history.md](history.md)). No organization account existed on production when the release ended. What follows is the record up to the release. The owner's brief of 2026-12-15; branch `organization-accounts`,
  PR #150: written for the database, the website, the app and both staff views; offline suites and a staging
  rehearsal pass, the rehearsal with the two rules the owner set on 2026-12-16 (a hand-over needs the owner in place
  to agree as well, or staff for them; a university address never goes back to another kind) and with 82 on top of
  83, as production will take it (2026-12-16; staging left as found). **On production since 2026-12-17:** migration 82 went live at 09:10 UTC after a full backup, and Auth's mail moved to Resend (`noreply@unibuzz.win`, the change-of-address email printing its code) at 09:13 UTC, on the owner's approval of the whole release; the merge and the app's update followed in the same release ([migrations.md](migrations.md); the branch's last record (`git show 9c64bbe:docs/branches/organization-accounts.md`), "The release"). **Still to be seen by the owner: an email arriving in a real mailbox, and an organization's change of address with both codes.** What the plan was, before it ran: a backup and
  migration 82, applied alone (migration 83, Buzz for students only, went live ahead of it on 2026-12-16 and is on
  `main`; this branch has `main` merged in); the "Change email address" email printing its code on production (read on 2026-12-16: it prints a link only, so the apps' code screen for that change does not work for a real person there yet). Then the merge, then the app's update (from the owner's Mac, whose installed packages are PR #142's: nothing of #142 needs merging for it). **Prepared as one release on 2026-12-17, approved by the owner the same day (about 09:00 UTC) and run from 09:07 UTC:** the steps are in the branch's last record (`git show 9c64bbe:docs/branches/organization-accounts.md`), "The release". The screens
  were looked at against staging twice on 2026-12-16. The first look (the website in a browser 23/23, the portal's
  hand-over card and the app on an iPhone simulator by hand) found every rule holding and ten things in the wording
  and the app's screens; all ten were fixed in the code the same day, each held by a test or a source guard (offline
  suites and `npm run check` pass). The second, after the fixes: migration 82 as changed in place for one of them
  (the hand-over's hour on a clock of its own) rehearsed 32/32, the website 31/31, the ten fixes seen in the app, the
  portal's "Refuse", an organization's own post, like and comment through the screens, students' and business
  accounts' checks passing with 82 applied; staging left as found. That second look also found a blocker, **fixed
  the same day**: once an organization that had posted or commented on Orbit was closed again (its owner stepped
  down), students' Home broke on the website and in the app, because its post stayed readable while its profile was
  hidden. What an organization account posted now shows only where its profile does (migration 82, changed in place
  once more), and the feed's queries ask for the author as a condition; offline suites pass, 82 as changed was
  rehearsed on staging again (34/34, the website 32/32, a student's Home seen opening in the app) and staging left as
  found. A review after that fix found the hidden content still took writes (a like, a comment, a save, a report, a
  card in a chat, a follow, from a screen that kept the id): closed the same evening in migration 82 itself, by a
  trigger on each table that holds an interaction; offline suites pass, and **that text was rehearsed on staging on 2026-12-17 (UTC)**:
  38 passed, 0 failed through the apps' own calls, the website in a browser 34 passed, 0 failed, staging left as found.
  Staging's built-in mailer was restricted by Supabase for bounced emails that our own test runs sent: test scripts
  now send an email only while the project's mail is caught by a sandbox, and **staging's Auth mail goes to Mailtrap's
  Email Sandbox since 2026-12-17** (the owner's account, free plan), its "Change email address" email printing the code.
  With it a sign-up through the forms, its confirmation link and the reset link were seen going through for the first
  time (the emails caught, their links opened). **Not verified: a change of address by the account's own request**, which
  sends two emails at once; the free plan takes one every ten seconds and Auth answers 500 (tried once). Production's Auth
  settings were read once on 2026-12-16 (read-only): its mail goes out through Gmail's SMTP from a personal mailbox;
  the owner chose Resend for production's mail, from `noreply@unibuzz.win` (2026-12-17): `scripts/mail-production.mjs` applied it to production on 2026-12-17 at 09:13 UTC (Resend's SMTP with a sending-only key; no DMARC record for the domain yet; Resend's free plan sends 100 emails a day). The app's password-recovery flow ran on the simulator on 2026-12-17 with its
  email caught (Maestro, now on the Mac: [testing.md](testing.md)); its reset screen reads a link that opens the running
  app by its query only, which no email relies on today. Also run on 2026-12-17, on staging: the console's and the
  portal's buttons for hiding an organization, and the app's screens left open when one is hidden. They showed three
  things, **fixed the same day** on the owner's brief: a screen left open kept the hidden organization's card until
  refreshed (the database now announces a closing once over Realtime and both apps drop its content from every open
  screen, with no polling and no new query); a refused like or save sprang back without a word (every refused
  interaction now says "… no longer available … Nothing was sent." and what was tapped leaves); the portal could not
  restore an organization or hide a verified one (Content → Organizations lists every organization, with Verify or
  Unverify, Hide and Restore, behind the same permission, second factor, campus scope and audit log). Migration 82
  was changed in place a fourth time for it and **that text was rehearsed on staging on 2026-12-17**: 41 passed, 0
  failed through the apps' own calls, the website 37 passed, the staff buttons 14 of 14, the app's flows 07 to 09 on
  the simulator; one email step skipped each time (two emails at once); staging left as found. Still not seen at all:
  a real mailbox, Android, a device, production's Realtime. State, open choices and gaps: the branch's last record (`git show 9c64bbe:docs/branches/organization-accounts.md`).
- **Signed in only and private uploads: follow-ups** (live since 2026-12-14, [history.md](history.md)): a recheck that
  old photo addresses stay refused signed out (the owner has the details); videos keep public Mux playback (signed
  playback is the owner's call); the Help & Support page needs a real contact address.
- **UniBuzz Master Admin Portal** (the owner's approval of 2026-11-25): CampConnect Admin (`apps/admin`) grows into the
  one staff portal, in phases, each its own branch and PR, each migration rehearsed offline and on staging and applied
  to production only with the owner's approval and a backup; the decisions are in [decisions.md](decisions.md).
  0. **University requests: done.** Migration 70 live on production since 2026-11-26 01:37 UTC, the website and
     CampConnect Admin since PR #125's merge (18:48 UTC): students ask for a missing university and owners and admins of
     the staff review the requests in `/universities` ([history.md](history.md), 2026-11-26).
  1. **Name, audit view, CSP, permissions: done.** Migration 71 live since 2026-11-26 21:16 UTC, the portal's code since
     PR #127's merge (21:21 UTC): the name UniBuzz Master Admin Portal, one audit log with where staff actions came from,
     a nonce Content-Security-Policy, one permission table ([history.md](history.md), 2026-11-26).
  2. **Campus scopes** (2a merged, PR #129; [history.md](history.md), 2026-11-27): in
     layers, default deny until scoped. **2a** (migration 72: the Campus Admin role with no permissions, `staff_campuses`,
     the role resolvers default-deny, the permission table in SQL, the portal reading it) live on production since
     2026-11-27 00:15 UTC (PR #129). **2b** (migration 73: reports, flags and their content scoped to the campus admin's
     campuses by the author's verified campus) live since 2026-11-27 00:52 UTC (PR #130). **2c** (migration 74:
     users, suspensions and appeals by the student's verified campus; staff accounts in no campus) live since
     2026-11-27 01:33 UTC (PR #132). **2d** (migration 75: the campus calendar by its own campus, hidden content by
     the author's) live since 2026-11-27 06:48 UTC (PR #133). **2e** (migration 76: owners appoint campus admins with
     their campuses; the portal's Campus Admin dashboard and permission-only navigation) live since 2026-11-27 07:11 UTC
     (PR #135, merged 2026-11-27 07:15 UTC). **Phase 2 is complete.**
  3. **Universities** (`admin-portal-phase-3`; [branches/admin-portal-phase-3.md](branches/admin-portal-phase-3.md),
     migration 77): campus details, sign-up domains opened by owners only, calendar feeds moved from the website; live
     since 2026-11-27 10:40 UTC (migration 77, PR #138).
  4. **One moderation model** (`admin-portal-phase-4`): **4a** (migration 78: an account-wide Trust & Safety suspension
     or ban ends staff powers too, in the portal, Trust & Safety and the business console) live since 2026-11-27
     07:48 UTC. Next: 4b, the website console's queue in the portal; 4c, one sanction system; 4d, safety metrics.
  5. Organizations and departments: directory, editing, members and ownership, official departments.
  6. A content browser. 7. Business and ads: the portal's parity with `/business/admin`, owner-only financial approvals.
  8. Platform settings. 9. The website's staff tools retired after verified parity. 10. Scale and hardening.
- **The app's redesign of 2026-11-17 to 11-24** (`mobile-ui-beauty-filters`, PRs #113 to #117; branch file
  [branches/mobile-ui-beauty-filters.md](branches/mobile-ui-beauty-filters.md)): the bottom bar and camera, beauty filters
  for photos, black full-screen viewers, Home as Orbit (a card feed under the story tray, a tap opening the viewer) |
  Buzz, stories as a post's page. On testers' iPhones with the EAS update of 2026-11-25 (group `d95d4605`, build
  `d30b8306`, from the branch at `bfb6f3d`: also Orbit's Instagram-style cards, bold white buttons, the events' likes,
  comments and Going and the rest of 2026-11-25's work, not on `main` yet). **Migrations 68** (a like on
  one's own story) **and 69** (likes, comments and who is going on events) are on production and staging since
  2026-11-25 (docs/migrations.md), and the app's part with them. **Still to check:** the update on a real iPhone; Android.
- **Chat redesign, media viewing and the keyboard (app)** (merged as PR #112, 2026-11-15 21:51 UTC; on `main`, summary in
  [history.md](history.md)): an Apple-style chat, tab labels side by side in every tab row, Home without lines between
  the tabs, the story tray and the feed, photos that pinch and double tap to zoom in the full-screen viewer, a video
  timeline that scrubs and 2× while held, and the chat's message bar riding the keyboard. No migration and no native
  change. **Testers have it only after an EAS update** (the owner's approval; none was published from these sessions as
  of 2026-11-15). **Still to check on a real iPhone:** VoiceOver and swiping the keyboard down; Android is unchecked.
- **Events** (PR #74, merged and deployed 2026-10-31 03:43 UTC; [branches/events.md](branches/events.md)): the bar is
  Home, Explore, Messages, Events, Profile; the Events tab (For you | All events, date and category pills, search,
  saved), event pages, organizations that students create and staff verify, the university's ICS and RSS feeds synced by
  the website, the console's Events section; migration 61, rehearsed offline and on staging, **on production since
  2026-11-01 23:31 UTC**, alone, after a full backup ([migrations.md](migrations.md)): the Events tables exist there, so
  saving interests no longer fails with "Could not find the table 'public.event_interests' in the schema cache".
  Checked through the API and, as a student, inside a transaction rolled back afterwards (interests picked, read back,
  replaced; another student reads none); **not yet checked in the app on a real iPhone** (save interests, close the
  app, reopen it). Reviewed on 2026-10-31 through a staging-backed preview with Texas State's real calendar synced.
  Still to do, each with the owner's approval: `CRON_SECRET` in Vercel's Production environment, Texas State's
  calendar feed added in `/admin/events`, an EAS update so testers get the tab (and PR #81's filters and readable
  Events error).
- **Profile navigation** (`profile-navigation`, merged as PR #89, 2026-11-02 09:13 UTC): someone's profile opened from a
  post closed only with a swipe from the very screen edge, a few points wide: iOS 26's full-screen back swipe waits for
  any sideways scroll view under it to give up, and the profile's tab pager never does (reproduced on the iOS
  Simulator). Now on the first tab of a pushed profile the pager takes no touches (a scroll view switched off once the
  finger is down is too late, also tried), a swipe right from anywhere is iOS's own back swipe, following the finger
  with Home behind it where it was, and a leftward drag moves the pager to the next tab by the same intent rule. Your own
  photo or name on a post, a reel, a comment or a mention opens the Profile tab instead of a copy of your profile
  (`useOpenProfile`). The Profile tab no longer collapses the bottom bar on a flick; the profile's header, its
  information and its tabs row never changed size (they scroll up as one), so the bar was what shrank (read that way:
  to be confirmed). Checked on the Simulator against staging: the back swipe mid-drag and on release, Home's place kept,
  the leftward tab swipe, a nudge springing back, a rightward swipe on the second tab changing tab, vertical scrolling,
  your own name opening the Profile tab and Home kept. Also on the branch: a square of Profile → Listings shows only
  its kind's small icon over the photo (people for a roommate post, a tag for an item, a house for an apartment), with
  no "For sale", "Roommate post" or title over it; and New Message's search field is the compact one (40 points, 12
  above and below, aligned with the list) with a little more room between the people in its list. Both looked at on the
  Simulator against staging with a throwaway item and roommate post, deleted afterwards. Not checked on an iPhone. App
  only, no migration.
- **Messages' header scrolls with the list** (`profile-navigation`, merged as PR #89, 2026-11-02 09:13 UTC): the title,
  Chats | Groups, the search field and the All | Unread | Requests pills stayed fixed over the inbox. Now they scroll
  away with the list on screen, point for point, and come back only as it returns to its top; only the bottom bar stays,
  and on Messages it no longer collapses on a flick (the owner asked for it to stay fixed). Checked on the Simulator
  against staging with twelve throwaway chats (deleted afterwards): a slow drag (the header and the rows move together),
  the header gone and staying gone on a scroll back mid-list, a swipe to Groups and back with no jump, a drag from the
  title, a tap on Messages and pull to refresh (the spinner below the header), a new pill while the header was part
  way up (both back at the top), a flick (the whole bar stays), and a search (the header holds still, results under it).
  A tap on the search field could not be scripted on the Simulator (on Events' either), so the search was opened with
  text typed in by a temporary edit, since removed. Not checked on an iPhone or in light mode. App only, no migration.
- **Password recovery, and sign-in's words** (`password-recovery`, merged as PR #88, 2026-11-02 07:17 UTC): "Forgot
  password?" in the app sent a reset email, but nothing anywhere let the person set a new password from its link (the
  website had no page for it and no "Forgot password?" of its own), so a forgotten password could not be recovered.
  Now: `/forgot-password` and `/reset-password` on the website, a Forgot password screen in the app, and a
  `reset-password` screen in the app for a link that opens it and for Settings → Safety & Security → Change password.
  Both apps ask Supabase for the implicit kind of link, so it opens in any browser (decisions.md); the page reads the
  session from the link and enters it; a link lasts an hour and one use, and an expired, used or hand-opened page says
  what to do. Supabase's answers are said in plain words that never reveal whether an account exists; emails are
  trimmed before they are checked (iOS adds a space). No production Supabase setting changes: a redirect to any
  address on the site's own host is allowed. Checked on staging through the API (`staging/auth-recovery.mjs`, 14/14:
  sign-up, confirmation, login, both error paths, the link, the new password, expiry, the allow-list) and the website
  in a browser (`e2e/password-recovery.mjs`, 9/9); in the app on the Simulator by deep link (the Mac's screen was
  locked, so nothing was tapped): Forgot password, the Change password row and form, an expired link, and a recovery
  link's tokens entering the screen's session (as query parameters: Expo Go's `exp://` address drops a `#` part; a
  real `apartmentbook://` link carries them after the `#`, to be checked on a development build). Not yet tried on an
  iPhone: the Forgot screen's send and the reset form's save, in the app (the same code the website and the staging
  probe exercised). **Ankur's "Invalid login
  credentials"** on production was not looked up (that reads a student's account): with Google sign-in off there, it
  is a wrong password or no account for that email; Forgot password now covers the first, Create an account the second.
- **Calls hidden for the launch** (`pause-calls`, merged as PR #90, 2026-11-02 23:59 UTC; migration 66 after it, first written as 64 and renamed on 2026-11-04): calls were already paused behind
  `CALLS_PAUSED`, but every chat's bar still showed Audio call and Video call, which only brought up a "Coming Soon"
  pill. The owner postponed calls for the launch to hold down operating costs (docs/decisions.md), so now nothing of
  them shows in the app: Info stands alone in a direct or group chat's bar, no ring is listened for (no incoming-call
  screen, no Join banner), a link to the call screen opens Messages, and Android gets no Calls notification channel. A
  call made before the pause keeps its row in the chat as history (no phone at its end, nothing on a tap, long press
  still offers Reply and Report), as the website already showed calls. No code, database function or call record is
  deleted; a build bundled with `EXPO_PUBLIC_CALLS_ENABLED=1` brings everything back. Checked on the Simulator against
  staging with throwaway calls from Ann (deleted afterwards, with their notifications): both bars show only Info, a
  tap on a missed call does nothing while a tap on a bubble beside it works, long press opens the message's menu, a
  ring from Ann while Sim's chat was open showed no incoming screen, and a call link landed on Messages. Testers get it
  with the next EAS update. The app alone left a gap: a signed-in request made outside the app could still start a
  call (it then showed in the chat as a live "Ringing" row and rang the other phone through a push). **Migration 66**
  (`20261118000000_calls_paused.sql`, written the same day as `20261116000000_calls_paused.sql`, 64, and pushed to
  `pause-calls` after PR #90 was merged; renamed on 2026-11-04, `main` merged in, because `main`'s report auto-hide had
  gone live as `20261116000000_report_auto_hide.sql`; PR to open) closes it: the database refuses every
  new call, whoever asks, and ends any call still open when it runs, keeping every past call; `start_call()` and its
  grants stay as they are. Rehearsed offline (`calls-paused.test.mjs`; the other rollout suites leave it out of production's state until it is
  live) and on staging (12/12), where it stays applied;
  **on production since 2026-11-05 01:44 UTC**, applied alone with the owner's approval after a full backup
  (docs/migrations.md); the branch's PR (66 and its tests) is to open.
- **The story viewer, redesigned** (PR #86, merged 2026-11-02 05:28 UTC, the website redeployed without a change of its own): on a tall phone the
  story is a rounded 9:16 card under the status bar and its actions sit on black below it (`storyFrame`), so they are
  always legible and a tap that misses one never moves the story on; on a short screen (iPhone SE) the story fills it
  and the bar floats over a deeper shade. The reply pill says "Reply to Ann…" with a round send arrow inside it once
  there are words; the heart and the paper plane are 46-point targets (SF Symbols), hidden while typing; your own story
  has Activity (views and likes, a tap lists them), Send and Delete with their words under them (Delete moved down from
  the header). The header: thinner bars, the name, "1h · Friends" (who it was shared with unless everyone), More and
  Close without plates. Holding a story fades every control away. Also fixed: a tap on the story now always puts the
  reply away (with a hardware keyboard `Keyboard.dismiss()` alone left the field focused), and the list of views was
  dark text on the dark sheet. Checked on the iOS Simulator (iPhone 17 Pro) against staging: someone else's story, Like
  and Unlike, typing, the hold, your own story, Activity and its list, Send's share sheet. Not checked: the short-screen
  layout (no simulator of that size here) and a real iPhone. App only, no migration; testers get it with an EAS update.
- **Story likes, replies and sharing** (`story-actions-fix`, 2026-11-02): on production a like answered "Could not find
  the table 'public.story_likes' in the schema cache", a reply "violates check constraint messages_shared_post_check",
  and a share "Some people in this chat can't see this story". One root cause, **migration 62 was not on production**
  (no `story_likes`; the card check still refused a story card), and a second for the share's words: the share sheet
  and the website's share dialog guessed that reason for any failed send of a non-Global card, and `sendSharedPost`
  dropped the real one. Reproduced offline on production's state. Fixed on the branch: `sendSharedPost` returns each
  failure's reason (`shareFailureOf`) and both sheets say it, naming the friend or group; the app's share sheet offers
  group chats as well as friends; the heart's requests go one at a time with the last tap winning (`createLikeSync`);
  a like, reply or mute on a database without 62 says so in words (`STORY_ACTIONS_NOT_READY`). 62 itself needed no
  change: its offline suite now covers group chats and every audience (46 checks). On staging, 62 applied and
  `staging/story-actions.mjs` 15/15; the website on staging (a story reply in Ann's inbox and chat, a story shared
  into a group, nothing in the group with someone who may not see it, no request to production). **Migration 62 on
  production since 2026-11-02 04:32 UTC**, alone, after a full backup ([migrations.md](migrations.md)): likes, replies
  and shares work against production from then on (checked as students in a rolled-back transaction). **Not checked
  in the app on an iPhone** (the Mac's iOS Simulator stopped drawing within a minute of each boot). Still to do: the
  pull request; an EAS update for the app's part (share reasons, group chats, the heart), not approved yet.
- **The Business v2 release is live (2026-11-03 00:19 UTC).** 44, 46, 49 to 57 and 63 applied in one `db:setup` run with the
  owner's approval, after a full verified backup and a zero-difference schema diff; the diff is zero again after it and
  rows, accounts and files are as in the backup ([migrations.md](migrations.md)). Still to do: the app's EAS update for
  the features that need these migrations (owner's approval).
- **Ads refresh with the feed** (branch `ads-refresh`, merged by the owner as PR #103, 2026-11-05 02:42 UTC; no migration;
  the website and CampConnect Admin redeployed, both Ready on Vercel; the app's part reached build `0493abcf` with the
  EAS update of 2026-11-05 03:13 UTC). On an iPhone, a
  campaign paused in UniBuzz Business stayed in Orbit after a pull-to-refresh: the app fetched a feed's ads once per
  screen (`useFeedAds` kept them and asked again only as the feed grew), so a paused, ended or hidden ad stayed and a
  resumed or newly approved one did not appear until the screen was opened again. `ads_for_feed()` was right: it decides
  by the ad's state and the clock on every call. Now each first page (a pull-to-refresh, a new filter) starts a new round
  of a feed's ads (`nextAdsRequest`, `receiveAds` in `packages/shared`) in Orbit, Reels and Housing: asked for again from
  the first, the old ones kept on screen until the new arrive, an unchanged set left as it was so the list does not
  re-render, late answers from an earlier round dropped; a screen counts an impression once, refreshes included
  (`adsToCount`). The website has no in-place refresh: a reload or a navigation already asks again
  (`apps/web/e2e/sponsored-ads-refresh.mjs`). On an iPhone in Expo Go against staging, with the fix: a pause, then a
  pull-to-refresh, took the card away at once; a resume and a refresh brought it back; one impression throughout. Results
  in [testing.md](testing.md). The app's part reaches testers only
  with an EAS update, the owner's approval; it changes no native code.
- **Test ads on production** (read-only check, 2026-11-05 23:00 CST). The only business, The Summit Apartments, has
  four Housing ads whose words are tests, two of them pasted development notes: "Best Apartment", **active** ("We offer
  worst apartment", a $100 payment); "addition", **scheduled from 2026-11-05 09:00 CST** (a $50 payment); and two
  drafts. `ads_for_feed()` serves them to its campus, but production has no listings, so no Housing feed shows them
  yet; the first listing would. Removing them (pause or reject, void the payments, delete the drafts) waits on the
  owner's decision. The business uses a real apartment complex's name and website: whether it is the owner's test
  account or the complex's is for the owner to confirm.
- **Ads reach students** (branch `ads-delivery`, merged by the owner as PRs #97, #98 and #99, 2026-11-03 21:25 UTC to
  2026-11-04 09:14 UTC; no migration; the website's part is live on production). Ads approved in UniBuzz
  Business did not show in the student feeds. Not the connection: the portal is part of the website, and the website's
  and the app's settings name the same Supabase project (`apps/web/.env.local`, `apps/mobile/.env`; Vercel's own
  variables not read), which has had the ads schema since the release above (read-only check as `anon`, 2026-11-03). Not
  the approval or the serving: an ad built, submitted and approved through the apps' own code is returned by
  `ads_for_feed()` on production's migrations (`supabase/tests/ad-delivery.test.mjs`). The cause was where the feeds put
  ads: the first one waited for the 9th organic row, but the first page of For You and of Reels has 8 rows (Housing 12),
  so those feeds never asked for an ad on their first page, and a campus with fewer than 9 posts never showed one; and
  the app's Reels had no ads at all. Now the first ad follows the 3rd row, then one per 9 at most; a feed that has ended
  with 1 or 2 rows ends with its ad ([decisions.md](decisions.md)); the app's Reels shows Sponsored reels. Staging found
  one more (2026-11-04): an ad whose promoted listing was already on the page was skipped, leaving the only slot empty,
  so on a campus with a page or less of listings a Housing ad never showed; now the ad runs and the listing's organic
  row leaves the feed (the owner's choice, decisions.md). The app's part reaches testers only with an EAS update, the
  owner's approval, and only builds with the same native fingerprint take it (see the EAS row under "Blockers and known
  risks"). The live website and portal (their public JavaScript), EAS's production, preview and
  development variables and the local settings all name the same live project, with the same anon key (2026-11-03).
  On staging, 2026-11-04 (staging first brought to production's schema, history.md): the API run 13/13 (three runs)
  and the browser 6/6, both as the run's student and as a fresh one whose impressions and clicks reached the
  businesses; the iPhone in Expo Go is in [testing.md](testing.md). Any EAS update waits on the owner's approval.
- **UniBuzz Business v2's migrations are live** (since the release of 2026-11-03 00:19 UTC, migrations.md): the
  portal's posts, invites and Ads screens work on production; a read-only schema diff on 2026-11-05 shows production
  and `main` identical (607 functions).
- **UniBuzz Business v2** (merged in PR #49 on 2026-10-28 at 04:07 UTC). It upgrades the v1 portal to the business spec:
  - team roles;
  - business posts;
  - the Ads Manager with admin review and recorded payment;
  - Sponsored ads in For You, Reels and Housing;
  - public business profiles;
  - analytics from real events;
  - an Apple-style portal with light and dark modes.

  **Released 2026-11-03 00:19 UTC** (steps 2 and 3 below done; step 4, the app update, still waits on the owner).
  Order of release (the full list, rollbacks included, is "Production deployment checklist" in
  [branches/business-v2.md](branches/business-v2.md); rehearsed on staging on 2026-10-28). PR #51,
  the website part with 55 and 56, is live since 2026-10-28 07:06 UTC.
  1. Gates: `business-v2`'s fixes to 50, 55 and 56 merged (done: PR #52, 2026-10-28 19:03 UTC), and
     a restorable backup possible: production is on the Free plan, with no Supabase-managed backup
     (read-only check, 2026-10-28), so Pro's daily backups or a CLI dump.
  2. Release day: back up (a CLI dump, and `scripts/backup.mjs`), then check production is in the
     rehearsed state (`verify.mjs --live --except …`).
  3. Run `db:setup` once from `main`: 44, 46 and 49 to 57 (57 on `main` since PR #59; 47 and 58 to 60 are applied), and 63 once `admin-analytics-business` merges (61 goes alone first, as 58 to 60 did; `ALLOW_OUT_OF_ORDER=1`, since 44 and 46 are older than rows already applied). Then `verify.mjs --live`
     and the smoke test.
  4. Publish the app update.
  If it must be undone, the release's rollback is 63 (once merged; its functions read 50's tables, so it goes first), 57, 56, 55, 50 and 49 only: Buzz's 51 to 54 stay. Once an ad
  without a listing or deal has a recorded payment, 50's rollback first needs those payments refunded and deleted.
  **Reviewed and rehearsed again on 2026-10-30** (two staging cycles, all green); the Preview gate is closed (the
  service key left Vercel's Preview environment on 2026-10-30) and a restorable backup now exists: this repo's full
  backup and restore (`scripts/backup.mjs --full`, `scripts/restore.mjs`), rehearsed on staging on 2026-10-30; Supabase's
  own daily backups (Pro plan) remain the better path. See "Review of 2026-10-30" in
  [branches/business-v2.md](branches/business-v2.md).

  Follow-up work is listed in [branches/business-v2.md](branches/business-v2.md).
- **Business hours and the profile preview** (PR #59, merged and deployed 2026-10-29 07:19 UTC): the preview and the
  Website button are live on the website; the hours need **migration 57** on production (with the release above) and
  the app's part an EAS update, both the owner's approval. Until 57, the website shows and offers no hours. See
  [branches/business-hours.md](branches/business-hours.md).
- **Explore and Events, simplified** (`discovery-redesign`, PR #81, merged 2026-11-01 23:18 UTC): three levels (the
  section labels; one search field with a filter button counting the filters on; one row of chips: each page's few quick
  filters, a removable chip for every other choice in force, Clear), the rest in the filter sheets (Marketplace
  categories and roommate post types moved there, a dot by each group in force); For you's interests panel is one
  dismissible line, and Your interests is in the Events filter sheet. The quick filters are thin-outlined pills, the one
  in force UniBuzz blue; Housing and Roommate have no video quick filter (it is in the sheet). Profile tabs change only
  on an intended swipe (18% of the page, or a 500 pt/s flick over 24 points) and the bottom bar's collapse starts over
  on each profile tab; the grid's blinking was reproduced on the iOS Simulator by recording the screen and measuring a
  square's brightness frame by frame (a touch dimmed it to 85% until the touch became a scroll or a swipe; a slow
  sideways slide on the first tab opened the post) and is gone there after the fix (no dimming, a 10-point tap
  allowance, pictures kept in memory). Not yet checked on a real iPhone. Shared logic in
  `packages/shared/src/discovery.ts`, offline tests. Seen on the iOS Simulator (iPhone 17 Pro, dark theme): Housing,
  Marketplace and For you laid out; **tapping the chips and the sheets not tried there** (the simulator's display
  stopped updating), nor on a real iPhone. App only; reaches testers with an EAS update (owner's approval).
- **Settings, redesigned** (`settings-redesign`, PR #80, merged 2026-11-01): the long single screen becomes a menu of
  sections, each its own screen (Account & Profile, Privacy, Safety & Security, Notifications, Appearance, About &
  Support) on Apple-style grouped rows; switches and choices save at once, the two forms with Save; each saves only what
  it changed (`updateProfileSettings`); a searchable university picker that allows only the university the sign-in email
  proves; Blocked accounts with Unblock (new); Delete account as quiet text at the bottom of Account → Account
  Management. Seen on the iOS Simulator (iPhone 17 Pro, dark theme): every screen. Nothing was saved there (the
  simulator is signed in to a live account); **saving, the light theme and a real iPhone not tried**. App only; reaches
  testers with an EAS update (owner's approval).
- **Home's feeds reach the top edge** (`home-full-bleed-top`, PR #79, merged 2026-11-01): the opaque strip under the
  status bar is gone; For you and Buzz scroll on to the screen's top edge once the top bar has slid away, clearly
  visible, with only a faint tint behind the clock (20% at the top, none below the status bar) that fades in only then;
  on Buzz the top bar now slides away too, the filter bar with it. Seen on the iOS Simulator (iPhone 17 Pro, dark theme,
  For you): a photo runs behind the clock and the Dynamic Island. **Not tried on a real iPhone**; the light theme and
  Buzz (its first-buzz notice) not seen on screen.
- **The bottom bar collapses by the speed of a scroll** (`nav-velocity-collapse`, PR #78, merged 2026-11-01): reading at
  any pace keeps the whole bar; a flick of 700 points a second or more, over at least 32 points, collapses it to the
  tab's icon at the bottom left with the "+" as its twin; 24 points back, or the top, restores it. On every tab's lists,
  Messages and Profile now included (`packages/shared/src/scroll-collapse.ts`, offline tests). Checked on the iOS
  Simulator (iPhone 17 Pro) with scripted drags on Orbit, Marketplace, Events, Messages and Profile: 278 to 625 points a
  second kept the bar, 1,643 to 1,786 collapsed it, small turns were ignored, one change per gesture, sideways photo
  swipes at over 2,000 never counted, short lists never flicker. **Not tried on a real iPhone**; Buzz (its first-buzz
  notice was up), Reduce Motion and a profile with posts not tried. The values still need tuning on a phone. Reaches
  testers with an EAS update (owner's approval).
- **The full-screen viewer in the app**: no "Add comment…" bar, the tab bar kept in view, the rail nearer the right edge
  (PR #61); closing from a later reel shrinks into the post it was opened from (PR #62); the zoom at Instagram's speed
  and no blur under the words (PR #63); Buzz's photos and video in the same viewer, anonymously (PR #64); swiping up and
  down through the Buzz list's buzzes with media (PR #65); every picture whole from the screen's top edge, a blurred
  copy of it filling the rest, in the post viewer, chat media and Snaps (`viewer-full-bleed`, PR #77, merged 2026-11-01:
  seen on the iOS Simulator (iPhone 17 Pro) for photos; **not yet confirmed on a real iPhone**; videos, chat media and
  Snaps not seen on screen). All reach testers only with an EAS update (owner's approval); none has been timed on a
  device.
- **The Buzz thread, laid out like Reddit's** (PR #66): larger replies with their actions at the right, subtle thread
  lines that fold their branch when tapped, a band between conversations, a button to the next one. App only; reaches
  testers with an EAS update (owner's approval). Not seen on a device.
- **Snap previews in chats** (PR #67): a lighter frost and a slow drift while unopened, in the app and on the website.
  The preview itself is unchanged (32 pixels). Not seen on a device.
- **One camera for POST and REEL** (branch `camera-post-reel`, no PR yet): BUZZ | POST | REEL | SNAP; one TikTok row
  above the shutter for both (3m, 60s, 15s, Photo); on iOS the camera stays in video mode, so switching never reloads it
  (photos then come from the 1080p video session, 16:9 rather than 4:3, their exact size the phone's; the microphone
  indicator stays on while the camera is open). Merged as PR #68. Not tried on a device: photo size and back-camera
  flash in video mode need checking there.
- **Stories** (PR #69, merged 2026-10-30 17:26 UTC; **migration 58 live since 2026-10-30 19:30 UTC**, applied on its
  own ahead of the release above, so it leaves that release): a row of story rings under Home's tabs with "Your story",
  a full-screen viewer (tap, hold, swipe, pull down; your own views with who; redesigned in PR #86,
  2026-11-02: a rounded card with the actions on black below it, below), "Your story" beside Post on the publish
  screen with the post's own audience choice; the database keeps the audience, the 24 hours and blocks. Shared from
  the owner's iPhone in Expo Go against production on 2026-10-30: a Texas State story, seen from a second account, and a
  Selected people story, both with exactly 24 hours (a read-only count of production; deleting one on the device and
  the 24-hour expiry not yet watched there). `stories-live` adds: the viewer's
  bar waits for the photo or video and stops while a video buffers, the next photo loads ahead, expired stories leave
  an open tray, and Home's pull to refresh reloads the tray. `stories-media` adds **migration 59** (live since 2026-10-30
  20:30 UTC, applied on its own after 58): a story's photo moves into `uploads/stories/<author>/`, which only its owner reads through the
  API; the database takes a photo from there only and a video only from the author's own uploads, and deletes the
  photo when the story goes (deleted, expired within ten minutes, or its account gone). Stories shared before 59 keep
  their photo where it was. **Migration 60** (branch `post-media-privacy`; live since 2026-10-30 21:46 UTC, applied on its own)
  closes the same gap for every other folder of the uploads bucket: through the API a person's files are listed by that person alone (a Friends-only or Selected
  people post's photos could be found by listing `posts/<their id>/`), a post takes only its author's own uploads, and
  a post's photos are deleted when the post goes. Testers' builds get Stories with an EAS update (owner's approval).
  App only (the website shows no stories yet).
- **Analytics and Business for the UniBuzz team, and CampConnect Admin on `main`** (PR #60, merged 2026-11-02): two
  new sections of **CampConnect Admin** (`apps/admin`) for owners and admins of the staff in a two-factor session.
  Analytics: growth, active and engaged students, engagement, ad delivery, the review queue and revenue, live, with CSV
  exports. Business: advertisers, campaigns (review with the payment, drafting, schedule and budget, pause), payments,
  a rate card, students' reports and the business audit log. The PR also brings the admin app itself to `main` from
  `step-admin`, with its scripts, suites and README section (its migration files stay where they are:
  [branches/step-admin.md](branches/step-admin.md)); on the website only two sign-in and account-deletion messages
  change. **Migration 63** (`20261115000000_console_business.sql`), **live since 2026-11-03 00:19 UTC** with the release: both
  sections work for the owner (staff owner, admin role, authenticator). Rehearsed on staging 2026-10-30/31 with the Business v2 release, through the API and in the admin app
  signed in as staff with a second factor. The `campconnect-admin` Vercel project is reconnected to the repository and deployed from `main` (PR #91,
  2026-11-02); no `grant_role` was needed (the only staff account already has the admin role). See
  [branches/admin-analytics-business.md](branches/admin-analytics-business.md).
- **Buzz on the website.** The app has the threaded replies, top replies and prompt threads; the
  website still shows two levels of replies, no top reply, and prompt threads as ordinary buzzes
  (categories it has). See [branches/ankur/dev.md](branches/ankur/dev.md).
- **Admin authority fix live** (migration 67, `fix/security-2026-10-27`, merged as PR #106 on 2026-11-05 22:31 CST,
  branch deleted). Until then the business portal's staff tools (business review, payments, and since Business v2 ad
  review) trusted the admin role on its own, with a password alone. Now an admin is a staff owner or admin, not
  suspended, past a second factor, and the portal sends a staff admin to `/business/two-factor` first. Rollout, each
  step with the owner's approval: a full backup, the website from the branch (22:05 CST), 67 alone (04:15 UTC), then
  PR #106, whose deployments (website and CampConnect Admin) are Ready and serve production. Read-only checks after
  the merge: the build lists `/business/two-factor`; a staff admin with a password only is told to pass the second
  factor, past it allowed, a student and a visitor refused, on business review, ad review, payments and reports;
  production's schema the same as `main` (608 functions). Open: the owner's real sign-in through the two-factor page
  since the merge, and the rollout plan's two product questions (docs/admin-authority-rollout.md).
- **Decide and merge `step-admin`.** `admin-analytics-business` (draft PR #60) brings its app, scripts, suites,
  README section and website hunks to `main`'s tree (as of 2026-10-31); what still waits is its migration files'
  placement, production's `_migrations` rows, migration 18 and the `hidden_at` message types: the owner's questions
  1 to 3 and 5 of its merge plan. The website keeps its `/admin` console (decided). See
  [branches/step-admin.md](branches/step-admin.md).
- **Reconcile the Supabase CLI migration history** on production (applied-outside-repo README
  step 5), only after `step-admin` is merged, never with a real `db push`.
- **Fix the duplicate "migration 44" headers** ([migrations.md](migrations.md)).
- **Housekeeping**, when the owner says so: close PRs #43, #44, #46 and #47 without merging (they
  only carry old per-branch `CLAUDE.md` copies, #47 also the stray `app.json`, and conflict with
  `main`); delete the branches
  [branches/README.md](branches/README.md) lists as safe to delete; revert the stray `app.json` on
  `business-portal-prelaunch`; retire `step-1-brand-shell`; remove the leftover `claude/…`
  worktree branch.
- **Optional: hard-coded project refs.** The live project ref is written into the README,
  `docs/technical-reference.md`, `scripts/e2e-home-feed.mjs` and the scripts in
  `apps/mobile/e2e/`. Reading it from `SUPABASE_PROJECT_REF` instead would let them run against a
  staging project. Not a secret (it is part of the public URL), so not urgent.

## Blockers and known risks

| Item | Where it is written up |
| --- | --- |
| The sign-up flow (migration 84, live since 2026-12-17 23:26 UTC) confirms an address by an emailed code: a project whose "Confirm signup" email prints no `{{ .Token }}` leaves the code step with nothing to enter (the email's link still confirms). Production's prints the code above its link since 2026-12-17 23:27 UTC; staging's prints a link only (given the code for the rehearsal of that day, then restored), so a staging run needs `scripts/signup-code-email.mjs --apply` again; a new project needs it once | [migrations.md](migrations.md), row 84; `scripts/signup-code-email.mjs` |
| **The sign-up flow's one outstanding piece:** Texas State's course catalog is not loaded and has no source file yet. Until it is, the course step takes typed codes (a stopgap, not the finished catalog), and "shared courses" match only on codes typed the same way | "Open work" above; `scripts/import-course-catalog.mjs` |
| A professor's account is self-declared (students and staff share `@txstate.edu`): it is shown as "Professor (self-reported)", never as verified faculty, and it opens everything a student's does except Buzz (migration 85, live since 2026-12-18 02:01 UTC). That wall is by the same self-declared word: a professor who signs up as a student is not kept out of Buzz | "Open work" above; [decisions.md](decisions.md) |
| `db:setup` token mode resets the production auth Site URL to localhost by default | [supabase/CLAUDE.md](../supabase/CLAUDE.md) |
| Supabase CLI history empty on production; `supabase db push` would re-run everything | `supabase/applied-outside-repo/README.md` |
| Calls are paused and hidden for the launch (operating costs, 2026-11-02); switching them on also needs an Apple Developer Program membership (USD 99/yr), and the native ring (CallKit/PushKit, Android full-screen intent) is not built. Since migration 66 went live (2026-11-05) the database refuses new calls too; switching calls on takes its rollback as well as a build with `EXPO_PUBLIC_CALLS_ENABLED=1` | README §"Calls"; "Calls hidden for the launch" above |
| `is_suspended(uuid)` callable while signed out (low severity); migration 79 (signed in only, not on production) closes it with everything else signed out | applied-outside-repo README §"Security review" |
| Buzz's `admin.spam` rule pack flags ordinary phrases (staff can turn it off under Rules) | README §"Buzz (anonymous)" |
| A Buzz photo can be dated by Storage's `Last-Modified` despite the publication delay | same |
| Supabase CDN may serve a just-deleted Snap to the same viewer for ~1 minute | README §"Snaps" |
| Since migration 81 (2026-12-14): a recheck that old photo addresses stay refused signed out is open (the owner has the details); the website shows uploads at their stored size (no optimizer for private photos) | [decisions.md](decisions.md), [history.md](history.md) |
| Supabase free projects pause after a week idle (Pro, USD 25/mo, before real users); built-in auth email is rate-limited (custom SMTP needed) | README §"Production checklist" |
| Vercel Hobby optimizes 5,000 source images a month | README §"Photos" |
| Testers' app: EAS updates reach only builds with the same native fingerprint (since `828b9d3`); today that is Android build `0493abcf` alone (update of 2026-11-05 03:13 UTC), whose install link stops working on 2026-11-17 (installed apps keep working); the old Android build gets no more updates; the iPhone build is `preview` build `d30b8306` (2026-11-21, from `828e0a4`, internal distribution to the four iPhones registered so far: the owner's and three testers', team `H7F8K4XUB4`, install link valid until 2026-12-05; it has expo-gl for the beauty filters, so updates from `main` since then reach it alone, and the older iPhone builds `8f77d85f` (2026-11-11) and `b2aaee9d` (2026-11-10) get no more); more testers' iPhones need `eas device:create` and a new build and no store build (the last Play Store build is on SDK 57) | "Ads refresh with the feed" above |
| Production has no listings and no For You or Reels campaigns (read-only, 2026-11-05): Housing is empty everywhere and no student sees an ad until listings and campaigns exist | "Production's one live campaign is not visible yet" above |
| Test records on production (read-only, 2026-11-05): four test Housing ads with two test payments (one ad scheduled from 2026-11-05 09:00 CST), and three accounts from the calls end-to-end test of 2026-10-24 whose passwords sit in a local, world-readable `apps/mobile/e2e/.call-partners.json` | "Test ads on production" above |
| The daily backup of production is not running on the owner's Mac (no job in `launchctl list` as of 2026-11-24; `scripts/backup-daily.sh` not loaded). One full backup exists: `~/CampConnect-backups/2026-11-25-before-migration-68-69` (221 files checked). The project folder was deleted on 2026-11-25 while space was freed and cloned again from GitHub: nothing pushed was lost, but `apps/web/.env.local` and the never-pushed local branch copies went with it | supabase/CLAUDE.md ("Production") |
| The staging access token (a Supabase personal access token, in `~/.config/unibuzz/staging.env`) reaches every project in the account, production included: revoke it in the dashboard and delete the file once testing is done. The file is gone as of 2026-11-24; whether the token was revoked is not checked | docs/environment.md |

## Future plans

- **Core, next up:** clubs and organizations (pages to follow and join), campus events, campus
  news (none started); calls switched on (paused for the launch and blocked, above); more campuses (a `universities` row
  with its `email_domain` and campus coordinates).
- **Buzz category sections:** buzzes can carry a category (54); how sections show them is not
  decided yet (filter chips on the feed, a page per category, following or muting categories).
- **Explore tools, later:** saved searches with alerts; seller ratings.
- **Long term:** the main digital community for university students worldwide (README
  §"Long-term vision").
