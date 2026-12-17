# organization-accounts

- **Owner:** Sunil. **As of 2026-12-16:** branched from `main` at `c390427`, with `main` at `5b18ff1` merged in the
  same day (it brought migration 83); PR #150, **merged 2026-12-17** (merge `c888408`) after migration 82 went live
  ("The release"). Written by an AI session.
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
| Changing the address (revised brief) | To a university one, confirmed by a code before it takes effect; Orbit opens once confirmed. Never back: the database refuses to move a university address to another kind (2026-12-16) |
| Another handler (revised brief) | The organization can hand its account to another verified UniBuzz account, shown in place of the one before, once that person **and the current handler** both accepted; a campus admin or the platform's staff accept in place of a handler who cannot be reached (2026-12-16) |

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
- Order of release (the owner, 2026-12-16): migration 83 had its own branch and pull request, merged first (PR #151,
  09:47 UTC); this branch then took `main` by a merge (no rebase and no force-push: the branch is pushed). Migration
  82 is applied on its own and must be live on production before this branch merges or any app build ships from it.
  No merge of this branch into `main` and no deploy from it until the owner says so.

**The owner's answers of 2026-12-16** to what the brief left open:

- *The reverse change, a university address back to a non-university one:* **refused, and by the database**, not the
  apps alone. Once the account is registered with an address at its own campus's domain it changes only to another
  address there (`organization_email_guard()` on `auth.users`, in migration 82).
- *A verified organization registered with a non-university address, in the Official tab:* yes, as written (described
  to the owner, who left it). An event is official by its source: a calendar feed's, or an organization's, which shows
  once staff (a campus admin for their campus, or the platform's staff) verified the organization and its owner
  accepted. The address decides Orbit only; no rule about events reads it.
- *"A recognized university email" is an address at the organization's own campus's domain*, confirmed: the rule that
  proves a student's campus. An address of another university's domain reads only. **Confirmed as written.**
- *A reading organization may still* follow people, save posts, answer messages, and like or comment on events
  (events are its own ground). It may not post, share a Reel or a Story, like or comment on Orbit. **Confirmed as
  written.**
- *A hand-over* was written as needing the new person's acceptance only. **Changed:** the current handler must accept
  as well. Where they cannot be reached (graduated, the account lost, gone), a campus admin or the platform's staff
  approve in their place. One request an hour and taking it back before it happens both stay. The owner's reason: as
  first written, anyone with the organization's login could move the account to a person of their choosing who then
  accepted it, a notification the only thing in the way.
- *The apps offer only a university address* in "Registration email" (the section is named "Sign-in email" since the
  fixes of 2026-12-16). **Confirmed as written**, with the refusal above added in the database.

One narrower choice is still the AI session's, easy to change (say so): the database does not stop an account on an
*outside* address from moving to another outside address when Auth is called directly. The apps do not offer it and
nothing is gained by it (the account reads Orbit before and after); the rule as asked is about a university address
going back.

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
- **A university address is kept.** `organization_email_guard()`, a trigger on `auth.users`, refuses a change from an
  address at the organization's own campus's domain to any other kind, whoever asks (the account through Auth, the
  admin API, SQL), and already on the address Auth holds until its codes are entered (`email_change`, where the
  project has that column), so no code goes out. The database's owner lifts it for one transaction
  (`app.organization_email`).
- **Handing over, two people agreeing.** On a verified organization `organization_account_set_owner()` asks instead
  of replacing the owner; the request lives in `organization_handovers` (closed to the API) with who agreed so far.
  The person named and the owner in place each answer with `organization_handover_respond()` (they read the request
  through `organization_handovers_mine()`, nobody else does), in either order; the organization's own login can answer
  for neither. Staff agree for an owner who cannot be reached, or end it, with `events_console_handover()` (whoever may
  verify that organization; never one the hand-over names; audited). `organization_handover_settle()` (internal) makes
  the change once both sides agreed. An agreement is for the person named: naming someone else starts over. One
  request an hour, on a clock of its own (`organization_handover_asks`, closed to the API): taking a request back, a
  decline and staff ending it all leave the hour running, and the owner's first invitation does not start it.
- **An owner whose account is deleted** leaves the organization open with no owner shown (`owner_id` empty). Its
  hand-over then takes the person asked and staff.
- **An account's organization shows with its account:** until it is open, the `organizations` row is read by the
  account, the owner it named and staff only, so nobody's name sits beside an organization they did not agree to.
- **Events.** `events.source` gains `'student'` and events gain `author_id`. Official: a calendar feed's event, or a
  verified organization's. Unofficial: a student's, on their verified campus, visible at once, at most five a day.
  Every event shows who posted it: the organization and the person who runs it, or the student. `'event'` joins the
  report types, and a removed event is hidden.
- **Organizations students made before** keep working: their first owner is shown as the person who runs them.
- **Kept out is said, not failed** (2026-12-16). What an account opens is answered once, by `accountAccess()` in
  `packages/shared/src/account-access.ts`, for the website, the app and both staff views. A screen an account is kept
  out of on purpose shows a notice in the same words everywhere, and a button that would only meet the database's
  refusal is not offered, or says why. How it works: docs/technical-reference.md, "Organization accounts and
  students' events".

## State (as of 2026-12-17)

Committed and pushed, in draft PR #150: the first brief (`452a22d`), the revised brief (`e68cd2f`), the brief as
restated, the owner's two rules of 2026-12-16, the look at the screens (`0429e60`), the fixes to what it found
(`ed4401c` to `86f52b5`), the staging rehearsal of 82 as changed with the second look at the screens (five commits to
`415130e`: test scripts and this record, no product code), the fix of the blocker that look found (`0b80bfe` to
`8f1bdf3`, and this record), the write rule and the mail sandbox (to `dd3ad7c`), the staff buttons and the app's open
screens as checks (to `4abf5fb`), and, after `4abf5fb`, the three things those checks left for the owner, fixed on
the owner's brief of 2026-12-16 ("Fix the remaining identified issues before proceeding with the release"):

- **Screens left open drop a closed organization's content by themselves.** The database announces a closing or an
  opening once, over Realtime, and each app keeps a record of what is gone; nothing polls and no screen asks the
  database again ("Checks", "Open screens, refused taps and the portal's Organizations page"; how it works: docs/technical-reference.md, "Screens that were already
  open").
- **A refused like, save, comment, vote, follow, report, share, Story reply or Message says why:** "This post is no
  longer available. It was removed, or the account that posted it is closed. Nothing was sent." (a Story, a comment
  and an account in their own words), and what was tapped leaves the screen.
- **The Master Admin Portal has Content → Organizations:** every organization the member of staff may act on, by
  standing and by name, with Verify or Unverify and Hide or Restore, behind the same permission, second factor,
  campus scope and audit log as before (no new database function).

**The blocker is fixed (2026-12-16):** once an organization that had posted or commented on Orbit was closed again,
students' Home broke, on the website and in the app. What an organization account posted now shows only where its
profile does, in migration 82 itself, and the feed's and the comments' queries ask for the author as a condition.
Rehearsed on staging and seen on the website and in the app the same day ("Known gaps", the first entry; "Checks").
No other blocker is known as of this writing; what is still pending and what waits on the owner is in "Known gaps"
and "Next steps".

| Part | State |
| --- | --- |
| Migration 82, `20261216000000_organization_accounts.sql`, with its rollback | Written. Rehearsed on staging seven times and rolled back each time. The last four (2026-12-16) had the kept university address and the two-person hand-over, on top of migration 83 as production will take it; the seventh (19:00 to 19:02 UTC, 32 of 32) ran the text as changed in place that day (`ed4401c`: the hand-over's hour counted in `organization_handover_asks`). Applied on staging three more times that day for the two looks at the screens and rolled back with 83 each time. **Changed in place once more that day** (what students read of a closed organization: "Known gaps", the first entry) and rehearsed as that text an eighth time (22:45 to 22:47 UTC, 34 of 34), then applied once more for the screens and rolled back with 83 at 22:59 UTC. **Changed in place a third time that evening** (what a closed organization posted takes nothing new: "Known gaps"), rehearsed on staging on 2026-12-17 (38 passed, 0 failed, one email step skipped; "Checks"). **Changed in place a fourth time on 2026-12-17** (the closing announced on Realtime with who may listen, the hint on the write rule's refusals and on a first chat with a closed account), rehearsed on staging the same day as that text (07:30 to 07:33 UTC: 41 passed, 0 failed, one email step skipped; "Checks", "Open screens, refused taps and the portal's Organizations page"), so the text in the repository is the text rehearsed. **Applied nowhere** |
| `supabase/tests/organization-accounts.test.mjs` (in `db:test`) | See "Checks" |
| `packages/shared` (types, schemas, queries, `eventHost`, the email change, `usesBuzz`; `account-access.ts`: what an account opens and the notices' words; `content-availability.ts` and `queries/organization-visibility.ts`: what is gone, its words, the listener) | Written; unit tests in `packages/shared/tests/organization-accounts.test.mjs` and `content-availability.test.mjs` |
| Website | Written; typechecks, lints and builds. Seen in a browser against staging on 2026-12-16, before the fixes (23 of 23 checks) and after them (31 of 31: the fixes, the organization's own post, like and comment, and a hand-over declined, kept and refused; "Checks"). A student's Home and a post's page broke once an organization that had posted or commented was closed again: fixed, and seen fixed in the browser the same day (32 of 32, the last check; "Known gaps", "Checks") |
| App | Written; typechecks, the route, image and account-access guards pass. Seen by hand in Expo Go on an iPhone simulator against staging on 2026-12-16, before the fixes and after them: the fixes seen on the screens, and the organization's own like, comment and photo post ("Checks"). A student's Home broke there too: fixed, and seen fixed on the simulator the same day (Home, the post's page, Notifications; "Checks"). No device, no Android |
| Staff: the website's console and the Master Admin Portal | Show the account's address and whether it posts on Orbit, contact details, owner, a pending hand-over with who agreed and "Approve for the owner" / "Refuse" (the console's Organizations list; the portal's Support page, in a card of its own); Verify waits for the owner. Typechecks. Against staging on 2026-12-16: the console's Verify, "Approve for the owner" and "Refuse"; the portal's card with "Approve for the owner" (the first look) and "Refuse" (the second: the owner stayed, the note reached the audit log). Both name the account's Orbit standing in the same words since the fixes (`organizationOrbitLabel`): seen in the console for an account that reads ("other email: reads Orbit") and in the portal for one that posts ("university email: posts on Orbit"). Since 2026-12-17 the portal has Content → Organizations: every organization the member of staff may act on, by standing and by name, with Verify or Unverify, Hide (asked first for one open to students) and Restore; pressed against staging that day, 14 of 14 ("Checks") |

### What the website has

- `/signup?as=organization` beside the student form (a Student | Organization switch), `signUpOrganizationAction`.
- `/organization` (its own layout, outside `(app)`): the three steps, the details form with the portal's hours editor,
  naming an owner. `(app)/layout.tsx` sends a closed organization account there.
- No Explore tab and no listing in Create for an organization account; the three listing sections send it Home, where
  a notice says why ("Explore is for students", worded by whether the account posts on Orbit); Settings points at
  Organization details; Messages says organizations reply, offers no New message, and its empty list does not tell it
  to message a listing's owner or start a chat.
- A profile of an organization account: its type under the name, the verified mark from the organization (never
  "verified student"), the organization panel, no Classes or Listings tab.
- Events: For you | Official | Unofficial (an old `view=all` link opens Official), "Post" and `/events/new` (times read
  on the campus's clock), who posted each event on cards and pages, Report, and Delete for whoever posted it.
- `/organizations/<id>`: the owner's Accept / Decline, "Run by", Step down; for a hand-over, Accept / Decline for the
  person asked and "Hand it over" / "Keep the account" for the owner in place, each told when the other has agreed.
- No Buzz for an organization account: no Home tab, no "Buzz" in Create, `/buzz/…` sends it Home with the notice "Buzz
  is for students"; a Buzz refusal that arrives anyway is drawn as that notice, without Retry.
- A reading organization: Create offers Event alone, `/posts/new` and `/reels/new` send it to `/organization#email`,
  and Home says why with a link there. A like or a comment on a post shows a bar that says why, with the same link,
  and sends nothing.
- `/organization`: "Sign-in email" (the address, what it allows, which address the profile shows, a new address, the
  code or codes, and after a change the offer to show the new address on the profile) and, once verified, "Account
  owner" with the hand-over (ask, who has agreed so far, take it back, and where to write when the owner cannot be
  reached). The details form calls the profile's address "Public contact email".
- Log in and Forgot password take the field's label from the words the app uses ("Email"), for every kind of account.
- Since 2026-12-17, for a student: a page left open (Home, Reels, a post's page, a profile and its grid, a chat with a
  card) loses a closed organization's content when the database announces the closing, with no request; a post's
  page and a profile say "… no longer available" in its place; and a like, comment, vote, save, follow, report, share
  or Message the database refuses for it shows a bar at the foot of the page with the reason and "Nothing was sent."
  (`components/layout/content-availability.tsx`, `viewer-access.tsx`).

### What the app has

The same, in `apps/mobile` (screen `organization`, components under `components/organization/`,
`lib/organization-account.ts`): the sign-up choice, the closed account's screen in place of the tabs, no compass and no
listing entry points, the organization panel on profiles, three Events pages, the event form open to every student
("Posted by: Myself" by default), the owner's Accept / Decline / Step down, Report on an event. And for the revised
brief: Home has Orbit alone for an organization account (the pager does not reach Buzz, the camera has no BUZZ mode);
a reading organization's create buttons offer the event form or the address change; the organization screen has
"Sign-in email" and the hand-over with who has agreed; the organization's page asks the two people of a
hand-over, each on their side. Since the fixes of 2026-12-16: a Buzz or Explore address opened by an organization, and
the create flow for one that only reads Orbit, draw a notice screen in their place (`AccessNotice`); a reading
organization gets no "+" on the story tray and no "Create post" on its empty profile, a note on Home with the way to
change its address, and an alert that says why when it taps a like or sends a comment on a post; Log in and Forgot
password ask for "Email". Since 2026-12-17, for a student: every screen left open (Home's feed and tray, a post's
page, the Reel and Story viewers, Saved, search, a profile and its tabs, a chat's card) loses a closed organization's
content when the closing is announced, and a tap the database refuses for it (a like, comment, vote, save, follow,
report, share, Story like or reply, Message) is answered by an alert with the reason and "Nothing was sent.", after
which what was tapped leaves (`src/lib/content-availability.ts`).

## Known gaps and decisions still open

- **A closed organization's post or comment broke Home for students: fixed** (found 2026-12-16 on the second look at
  the screens, on staging; fixed the same day, the way recommended then, on the owner's word to go on). Migration 82
  hid a closed organization account's profile from students (`profiles_organization_scope`: unless the organization is
  verified, active and its owner accepted, only its owner and staff read the row) and left its rows in `feed_posts`,
  `post_comments` and `stories` readable. So once an organization that had posted or commented closed again (its
  owner stepped down: seen), a student was served the post without its author: the website's Home answered "Something
  went wrong: Cannot read properties of null (reading 'full_name')", a post's page "… (reading 'id')", and the app's
  Home threw at `apps/mobile/src/components/home/insta-post.tsx` (`author.id`). The shared type says a feed post
  always has its author, and no check read a student's Home after an organization that had posted closed.
  - *The rule now, in migration 82 itself* (changed in place: no project has the migration): what an organization
    account posted shows only where its profile does. `organization_author_visible()` is asked by a restrictive read
    policy on `feed_posts`, `post_comments` and `stories` (`<table>_organization_scope`), and by
    `can_view_profile_section()`, which decides the parts of a profile and whose name stands under a post as "Liked
    by". The account, the person it named and staff still read it all; it returns when the account opens again;
    nothing is deleted. The rollback drops the policies and the function and restores migration 37's
    `can_view_profile_section()`.
  - *The second lock, in `packages/shared`:* `FEED_POST_SELECT` and `COMMENT_SELECT` ask for the author as a condition
    of the row (`!inner`), so a post or a comment whose author the reader may not read is not returned at all, by any
    feed query, whatever rule hid the profile. Both apps read posts and comments through these two alone; Stories,
    follows, chat members and notifications already dropped or allowed a missing person.
  - *What holds it:* the offline suite (a closed organization's post, comment, Story, "Liked by" face and Liked list
    read by a student, by the person it named and by staff, hidden by staff and shown again, then after the owner
    steps down; run against the migration as it was, the new checks fail with a student reading all five); the
    shared test (the two selects and the three tables); the staging rehearsal (the apps' own feed and comment queries,
    open and closed); the browser scenario's last check (a student's Home, the post it commented on, its own post).
  - *Seen:* "Checks", "The fix for what a closed organization posted". The screenshots of the fault are `bug-closed-org-*.png`, those of the fix
    `20-*-after-close.png` (website) and `fix-closed-org-*.png` (app).
- **What still answers about a closed organization, none of it a name on a screen, none fixed** (seen or read while
  fixing the above, 2026-12-16): a post's like count still includes a closed organization's like (the number, never
  the name: seen, "1" under a student's post with "No comments yet"); a notification already delivered keeps the words
  it was written with (a student's own "… commented" and "… liked your post" still name the organization: seen in the
  app); and four functions that run with the definer's rights still answer someone who already holds its id, or
  already has a chat with it: `profile_stats()` and `follow_stats()` (its numbers), `activity_status()` (when it was
  last active, if it shows that) and `list_snap_recipients()` (its name in the Send-to list, for a chat it had or a
  mutual follow; sending is refused). These were so before the fix, for an organization closed from the start; they
  read from the code, none was tried on a screen.
- **The new read rule's cost was not measured.** `organization_author_visible()` is asked once for each post, comment
  and Story row read, as the block rule (`is_blocked_either_way()`) already is, and looks one profile up by its key.
  Staging's tables are small; nobody timed a feed on a large one with and without it.
- **A write aimed at what a closed organization posted was still accepted: fixed** (found 2026-12-16 after the read
  fix, offline; fixed the same day on the owner's word, in migration 82 itself, which is applied nowhere). Hiding the
  rows did not refuse a write aimed at one: a student who still held the id (a screen opened before the account
  closed, the app's kept copy, an old link) could like, comment on, save and report the hidden post, reply to and
  vote on the hidden comment, follow the hidden account, and send a card of its post or Story into a chat, where
  `guard_message_story_card()` filled the card in with the account's name and picture. The older checks
  (`can_see_feed_post()`, CampConnect Admin's `target_visible()`) run with the definer's rights and know nothing of
  the organization rule.
  - *The rule now:* `block_hidden_organization_writes()`, a trigger `<table>_block_hidden_organization` on
    `post_likes`, `post_comments`, `post_comment_votes`, `saved_listings`, `post_views`, `story_likes`, `story_views`,
    `reports`, `follows` and `messages`, asks as the row is written whether its writer may read what it points at
    (`organization_target_visible()`: a post, a comment with the post it stands under, a Story; a follow asks about
    the account). Refused: the like, the comment, the reply (to its comment, or to anyone's comment under its post),
    the vote, the save, the report of a post, comment or Story (in Trust & Safety's own words, "That content isn't
    available."), the Story like, the card, the follow. A view is dropped without a word. Nothing of an earlier
    migration is replaced; the rollback drops the ten triggers and the two functions.
  - *What it leaves alone, on purpose:* the account, the person it named and staff read hidden content and so pass
    (staff's own report of a hidden post still reaches the queue, and a report made while the account was open stays
    theirs to answer); every write aimed at a student's content; taking a like, a save, a vote or a follow back, and
    deleting one's own comment under the hidden post (deletes are never asked); a report of the account's profile or
    of a message it sent, which the reader still holds; an event's likes, comments and "going", which the events'
    own read rule already refuses once the organization closes. A write with nobody signed in behind it (the
    database's owner, the server) is not asked.
  - *What holds it:* the offline suite, in this repository's order and in production's: open, all eleven writes are
    accepted and both views count; hidden by staff, none is and no view counts; shown again, all are; after the
    owner steps down each is refused by name, nothing is written, four reports are refused, a student's own post
    takes everything as before, the person it named and staff pass, Bob takes back what he gave; open again by the
    owner's road, all eleven are accepted again. Run against migration 82 as it was committed before, 38 of these
    checks fail. **Not yet run on staging** ("Next steps"): the rehearsal script has the checks, through the apps' own
    calls (`likePost`, `addComment`, `voteComment`, `toggleSaved`, `reportContent`, `followUser`, `likeStory`,
    `sendMessage`, `recordView`, `markStorySeen`).
- **A screen that is already open keeps what it had** (read from the code on 2026-12-16 by a search of both apps;
  not tried on a screen). Neither app keeps feed rows on disk or shares them between people, and neither refreshes a
  list on its own: the website's Home, Reels and profile grids hold their rows until the page is opened again; the
  app's For you until it is pulled down; the app's post screen shows its kept copy for 15 seconds, and for as long as
  the network fails. A post's card shared into a chat is a copy stored on the message: it keeps the words, the
  picture and the author's name, and a tap on it leads to "not found" (website) or "This post is no longer
  available" (app). A student's reply under a hidden comment is shown as a comment of its own. For you pages by
  position, so a row that disappears from an earlier page makes the next page skip one. A refused like goes back
  without a message. None of it throws. Since the write rule above, a tap on such a kept row is refused by the
  database; what the screens then say was not looked at.
- **What staging has still not rehearsed** (as of 2026-12-17; "Checks" has what it now has): the organization
  hidden or unverified through the console's or the portal's screens (the console's function was called, not its
  button); a list held on a screen from before the closing **in the app**, and the app's Reels, Saved, Liked tab and
  shared card for hidden content (in the app only four screens were looked at, by direct link); a link to a hidden
  Reel; and `signed-in-only.mjs`, the portal's and the business scripts after the queries' `!inner`. Covered on
  2026-12-17: the write rule through the apps' own calls (a reply under a hidden comment, a save and a card in a chat
  among them), staff hiding and showing through the console's function, the Reel in the Reels feed, the Story through
  the tray's query, the account opening again by its owner's road, two tabs kept from before the closing on the
  website, and the app's screens for a link to a hidden post and to the closed profile.
- **Staging's built-in mailer was restricted by Supabase for bounced emails** (the owner, 2026-12-16), **and our own
  test runs sent them.** Staging's Auth log (about one day is kept) shows five emails sent in the last 23 hours, all
  "Change email address", all to made-up `…-club@txstate.edu` addresses of that day's rehearsals and browser
  scenario: the university's real mail server refuses each. The steps that make Auth send to a made-up address:
  `supabase/tests/staging/organization-accounts.mjs` (the change of address), `apps/web/e2e/organization-accounts.mjs`
  (the sign-up form and the change-of-address form), `apps/web/e2e/password-recovery.mjs` and
  `supabase/tests/staging/auth-recovery.mjs` (sign-up and Forgot password). No email-related test runs on staging
  until it has a mailer that delivers to no real mail server ("Next steps"). **The owner's decision (2026-12-16):**
  Mailtrap's Email Sandbox through custom SMTP for staging, never production's mail provider for automated tests,
  and safeguards in every script that sends. **Done in the code:** `scripts/mail-sandbox.mjs` answers whether a
  project's mail is caught (its custom SMTP host is the sandbox's; production never passes; a browser script also
  needs a local build of the site); each of those steps asks it and is otherwise reported as skipped, never passed,
  the account being made by the admin API so the rest still runs; `apps/mobile/e2e/run.sh` asks it for a flow marked
  `# sends-email` (`05-password-recovery.yaml`); and `npm run check` fails on a test script that sends without asking
  (`scripts/check-test-mail.mjs`, tried on a probe script and a probe flow, which it refused). **Done on 2026-12-17 (UTC), on the owner's
  approval: staging's Auth mail goes to Mailtrap's Email Sandbox** (`node scripts/mail-sandbox.mjs --apply`: the
  sandbox's host and login, a sender that is nobody's, 30 emails an hour, the local test sites added to the redirect
  list, and the "Change email address" email printing its code beside the link). The login was first checked without
  sending anything (`--login`). **The sandbox's plan is the free one** (Mailtrap's pricing page, 2026-12-16, and the
  sandbox's own counters): 50 emails a month, **one every ten seconds**, the last ten kept. So each sending step takes
  its turn (`mailTurn()`: twelve seconds apart, the month's count read from the sandbox), and **a change of address by
  the account's own request cannot be rehearsed on it**: with both addresses confirming Auth sends two emails together,
  the sandbox refuses the second ("too many emails per second"), and Auth answers the request 500 "Error sending
  email change email" with nothing left pending. That was tried once on purpose (a throwaway student, deleted): the
  one email caught printed an eight-digit code, which proves the template, and that code was refused, the request
  having failed. The refused email did not count against the month. A plan that takes two at once (Mailtrap's Basic,
  ten per ten seconds) or staging's "secure email change" switched off for that step would let it run; neither is
  decided. The rounds of 2026-12-17 used 6 of the month's 50. Staging's Auth settings as read that day
  (read-only): the built-in mailer, two emails an hour, confirmation required, both addresses confirm a change, codes
  and links good for one hour, eight-digit codes; the Site URL and the redirect list name `localhost:3010` only (the
  browser scenarios run on 3062); every template is a link, and "Change email address" prints no code although the
  apps confirm that change by code.
- **What the sandbox's free plan leaves untested, and the recommendation (reviewed 2026-12-17; the owner's question).**
  Mailtrap's own pages, read that day: the free Email Sandbox takes 50 emails a month, one every ten seconds, and
  keeps the last ten; Basic is $17 a month billed monthly ($14 a month billed yearly): 500 emails a month, and by the
  pricing page read on 2026-12-16 ten every ten seconds.
  - *Covered on the free plan, with real caught emails:* the sign-up confirmation and its link, Forgot password and
    the reset link, through the API, the website and the app ("Checks"); the "Change email address" email and the
    code it prints (one caught email). Every other step of the organization rehearsal needs no email: the accounts
    are made by the admin API and the change of address is confirmed with the codes the admin API hands over, on the
    same "both addresses confirm" setting production has.
  - *Not covered, and reported as skipped each run, never as passed:* (1) a change of address **asked by the account
    itself** through the form or the API, because Auth then sends two emails together and the plan refuses the
    second, so Auth answers 500; (2) with it, what Auth answers the account for the refused change (a university
    address back to an outside one); the database's refusal of that change is proved three other ways (the admin
    API's pending and direct change, and the database asked directly). (3) Volume: one full round of every sending
    step is about seven emails (the API's recovery script three, the website's two, the app's flow one, the
    organization walk's sign-up one), so the month allows about seven rounds; 13 of December's 50 were used by
    2026-12-17. (4) Delivery itself: a sandbox delivers nothing, on any plan. Whether mail reaches a university inbox
    is the real-mailbox test, which stays pending until the template and the production mailer are ready.
  - *Options.* **(a) Stay on the free plan (no cost):** nothing changes; the two steps above stay skipped.
    **(b) One month of Basic ($17, once):** set `MAILTRAP_EMAILS_PER_10S=10` and `MAILTRAP_EMAILS_PER_MONTH=500` for
    the runs and the skipped steps run as written, with room for the whole matrix many times; cancel after the month.
    **(c) A Send Email hook on staging** (an Edge Function that stores Auth's emails in a table instead of sending
    them; no cost, no limits): it replaces SMTP on staging, so staging would stop sending the way production will,
    and it is a function to write, deploy and keep; not worth it for two steps. **(d) Switching "secure email change"
    off on staging:** the step would send one email, but staging would then test a setting production does not have.
    Not recommended.
  - **Recommended:** stay on the free plan now, and take one month of Basic in the week of the release rehearsal,
    together with the real-mailbox test, then go back to free. Nothing is bought or changed until the owner says so.
- **Buzz in the database is migration 83**, live on production since 2026-12-16 (applied alone, ahead of 82) and on
  `main` since PR #151: it refuses business and organization accounts at every Buzz function and server write. This
  branch has it from `main`, and adds the organization accounts' own checks to its suite
  (`supabase/tests/buzz-students.test.mjs`): 82 applied on top of 83, as production will take it, a closed and an open
  organization account refused, and the schema the one the file order gives.
- **What Auth answers an account that asks for the refused change is still not known.** The address rule met a real
  project on 2026-12-16 (staging, "Checks"): the database refuses the direct change and the pending one, with its own
  sentence, and lets a change inside the university through. But the account's own request never reached the database
  there: Supabase Auth handles the emails before it writes the pending address, and staging's mailer refused the
  made-up current address first (`400 email_address_invalid`). So on a project whose mailer accepts both addresses,
  Auth probably sends its code emails and then answers with an error of its own (the admin API's answers were
  `500 Error updating user` and `500 Unexpected failure, please check server logs for more information`: Auth does not
  pass the database's sentence on, so `authErrorMessage`'s mapping of it has nothing to match). This is a guess from
  the order seen on staging, not something watched. The apps refuse an outside address before they ask Auth, so only
  someone calling Auth directly gets there; a test with a real mailbox would show it (on hold with the template change).
- **Rows of 2026-12-16 stay in staging's append-only logs.** From the first rehearsal and look, twenty-nine:
  `audit_log` went from 14 to 27 rows and `staff_audit_log` from 81 to 97: twelve from the rehearsal's three runs
  (four a run: 14 to 20, 81 to 87) and seventeen from the look at the screens (20 to 27, 87 to 97). Counted, not read
  back. By the migration's code the rehearsal's are the two things its staff admin does, verifying the organization
  and agreeing to a hand-over (`organization.verify`, `organization.handover_approve`), each kept in both logs; the
  look at the screens did the same things more often, and why its two logs grew by different numbers (7 and 10) was
  not looked into. From the rehearsal of 82 as changed and the second look, twenty-four more: `audit_log` 27 to 39
  and `staff_audit_log` 97 to 109 (a refused hand-over among them, `organization.handover_refuse`, with the note
  typed in the portal). The business checks run that day for regressions left 46 rows in `business_audit_log` (89 to
  135) and 22 in `audit_request_context` (1 to 23). All name throwaway accounts that were deleted afterwards. These
  logs are append-only by design, so the rows were not removed and nothing should remove them; the earlier
  rehearsals left three rows a run the same way. A count of any of them on staging includes them.
- **Nobody is told when an owner's account is deleted**: the organization stays open with no owner shown until its
  account asks for a hand-over. Staff are not notified of a waiting hand-over either: they see it in the console's
  list and the portal's Support card, or hear of it through support.
- **An organization can point at a maker who is gone, on `main` today** (found 2026-12-16 while testing the deleted
  owner; seen offline on production's migration order through 81). Migration 61's `organizations_before_write()` puts
  `created_by` back when a client's update changes it, and that also undoes the foreign key's own "set null" when the
  maker deletes their account from their own session: the row keeps the id of an account that no longer exists
  (Postgres does not check a referential action's result again). Nothing reads `created_by` for access, so it is a
  wrong value and not a way in; a row-by-row restore into an empty project would refuse such a row. Migration 82
  replaces that trigger and keeps the cleared value, for `created_by` and for the new `owner_id` (tested). Whether
  production has such a row was not looked at (a read-only count, with the owner's approval); rows already wrong would
  need one `update` there.
- **The "Change email address" email must print a code, and on production it does not** (read 2026-12-16, below).
  Production's template and staging's are the same text: a link (`{{ .ConfirmationURL }}`) and no code
  (`{{ .Token }}`), while both projects ask both addresses to confirm. So an organization changing its address on
  production today would get two emails with a link each and nothing to type into the apps' code fields; the link
  itself was never followed in a test. Until the template prints the code, the apps' screen for this change does
  not work for a real person. Changing a project's template is a change to that project's Auth settings:
  production's needs the owner's approval. **Staging's prints the code since 2026-12-17** (approved by the owner;
  `EMAIL_CHANGE_BODY` in `scripts/mail-sandbox.mjs` is the text, the link kept beside the code), seen in a caught
  email. One thing to weigh before production takes the same text: a mail system that opens links to scan them (a
  university's often does) can use a one-time link up before the person types the code, so the email may be better
  with the code alone. The rehearsal still takes the codes from the admin API, since the request that would email
  them cannot complete on the sandbox's free plan (the mail entry above).
- **Production's Auth settings, read once on 2026-12-16** (two GETs through the Management API with a token the
  owner issued for that read; nothing written, no secret printed or kept). What bears on this branch: custom SMTP
  is on, through Gmail's SMTP with a personal mailbox as the sender, not a transactional mail service and not
  Resend; confirming the address is required to sign in; a change of address is confirmed by both addresses; codes
  are eight digits and, like links, good for one hour; the only sign-in provider is email; no Auth hook is on;
  every template is a link except the re-authentication code; the Site URL is the website and the redirect list is
  its `/auth/callback` (and `localhost:3000`). Staging, read the same way that day, differs in three things only:
  its mailer (built in), its emails allowed an hour, and its Site URL and redirect list; the templates are the
  same by subject, length and variables. The limits and the hardening settings the read showed were reported to
  the owner and are not repeated in this public repository.
- **The screens were looked at twice against staging on 2026-12-16, before the fixes and after them ("Checks").
  Seen on the second look for the first time:** "Refuse" for a hand-over, in the console and in the portal; a
  hand-over declined by the person asked and kept by the owner in place; an organization's own post, like and comment,
  through the website's pages and through the app's screens; the website's script as it now stands, the fix round's
  checks included. **Still pending:**
  - a sign-up that goes through, on the website's form or the app's: staging's mailer again answered the attempt
    ("Too many tries in a row. Wait a few minutes, then try again."), so the forms were seen and filled, and the
    accounts were made by the admin API. Staging's built-in mailer sends two emails an hour and refuses made-up
    addresses: this cannot be seen there;
  - signing up, confirming and changing the address with a real mailbox (Next steps);
  - Android, a real device, VoiceOver;
  - `apps/web/e2e/home-feed.mjs`, the older walk of a student's website, not run (its last run, 2026-10-28, is from
    before the website was signed-in only); students were checked with `signed-in-only.mjs` and by hand in the app.
- **What that look found, and the fix for each** (2026-12-16, the same day; commits `ed4401c` to `d17084a`). None was
  a way around a rule: the database held every one. Each was wording, or a screen that let an account walk into the
  database's refusal. All ten are fixed in the code, each held by a test or a guard rule ("Checks"), **and all ten
  were seen on the screens on the second look, the same day** (on the website, in the app, or both: "Checks"). Where
  a fix is held by `scripts/check-account-access.mjs`, the guard reads the source: it proves the screen still asks,
  not how it draws.
  1. *App, a Buzz link opened by an organization* drew the database's "Buzz is for students." inside "Buzz didn't
     load. That's on us." with "Try again". **Fixed** (`105c5fd`): the Buzz screens (a buzz, My Buzz, search, the
     composer) ask `useAccountAccess()` first and draw the notice "Buzz is for students" with Back, asking Buzz for
     nothing; Buzz's error state, in the app and on the website, draws the database's sentence as the same notice
     should it arrive anyway; the website's Home says why it sent the account there. Shared tests (a refusal told
     apart from a failure) and the guard.
  2. *App, an organization that only reads Orbit* was given the camera with SNAP, POST and REEL and the story tray's
     "+". **Fixed** (`91fd50a`): the create flow's layout waits for the account's standing and draws the notice with
     "Post an event" and "Change email"; the tray has no "+" and an empty profile no "Create post" for it; Home
     carries the note the website has; a like or a comment on a post says why and sends nothing, in the app and on
     the website (an event's pass). The guard, which also fails on a camera imported outside `compose/`.
  3. *App, "Keep the acco…"* on the iPhone 16e. **Fixed** (`215a015`): the answers are stacked at full width. Guard.
  4. *App, the closed organization's screen under the status bar's clock.* **Fixed** (`215a015`): the status bar's
     height is kept clear outside the scroll view. Guard.
  5. *App, the owner field still filled after a decline or a step-down.* **Fixed** (`215a015`): `ownerFieldValue`
     empties it, also when the status turns while the screen is open. Shared test and guard.
  6. *App, "University email" on Log in and Forgot password.* **Fixed** (`316287e`): "Email" and "Log in with the
     email you signed up with." (`SIGN_IN_COPY`). The website's two forms had the label right and the line under it
     wrong, "Use your @txstate.edu email address.": fixed with `signInEmailHint` (`4777b42`). Sign-up's student form
     still asks for a university email. Shared tests and guard.
  7. *Website, an organization's empty Messages* told it to message a listing's owner or start a chat. **Fixed**
     (`316287e`): its own text (`messagesEmptyText`), and no "New message" on the list. Shared test and guard.
  8. *App, "Explore is for students"* told a reading organization to post and share Stories. **Fixed** (`105c5fd`):
     the body is worded by the account's Orbit standing (`exploreNoticeBody`), in the app and on the website's Home.
     Shared test and guard.
  9. *The profile's contact email* left showing the old address. **Fixed** (`67089f0`, `2f47a6a`): the two are named
     apart ("Sign-in email", "Public contact email", each with a line saying what it is for), the sign-in section
     says which address the profile shows, and after a confirmed change both apps offer to show the new address on
     the profile when it still shows the old sign-in one (`contactEmailIsStale`). Nothing changes unasked: an
     organization may publish a shared inbox on purpose (docs/decisions.md). Shared tests and guard.
  10. *The hand-over's one request an hour* shared the clock of the owner's first invitation. **Fixed in migration 82
      itself** (`ed4401c`; 82 is applied nowhere, so no applied migration changed and no new number was needed):
      `organization_handover_asks`, closed to the API, one row an organization. The limit is as strict as before:
      taking a request back, a decline and staff ending it all leave the hour running (tested at 59 and 61 minutes).
      Eight new checks in `supabase/tests/organization-accounts.test.mjs`, four in each order.
  Found while fixing, of the same kind: the row of friends on the app's Messages tab announced an organization's
  "replies only" refusal as "Couldn't open the chat" (`94aa27b`: titled as the rule; shared test and guard).
- **Small things seen on the second look, none fixed** (2026-12-16; wording and one detail of layout, no rule
  involved). In the app: an empty profile tab still titles itself "Share your first post" for an organization that
  only reads Orbit (the "Create post" button under it is gone, as fixed); the Sign-in email section says "It is not
  shown on your profile." right above "Your profile shows this address as its contact email too." when the two
  addresses are the same; a long address is drawn small inside the "Show <address>" button; Log in and Forgot
  password still carry `you@txstate.edu` as the field's placeholder; an organization that was open and is closed
  again is told it "isn't open yet".
- **Migration 82 as changed for the hand-over's clock has met a real project** (staging, 2026-12-16: 32 of 32, then
  the browser scenario and the app on top of it; "Checks"). The fix above changed it once more, in place, and that
  text was rehearsed the same day (34 of 34, the browser scenario 32 of 32 and the app on top of it; "Checks"): **the
  text in the repository is the text that was rehearsed**. Any further change to the file needs a rehearsal of its
  own before production.
- **The app has no test runner**, so its fixes are held by the shared unit tests (what is decided) and a source guard
  (that the screen asks). Neither proves a layout: findings 3 and 4 were judged from the code until the second look
  saw them on the simulator, and the next change to those screens will be judged from the code again.
- **Merging is deploying, and the code needs the migration:** the events queries read `author_id` and the owner join,
  which a database without 82 refuses, so Events would fail on the website and in the app. 82 must be live before
  this branch merges and before any EAS update from it. Builds already installed keep working after 82: they list
  students' events too, without the Unofficial label.
- **A reading organization still sees like and comment buttons**, in the app and on the website. A tap says why (an
  alert in the app, a bar on the website, each with the way to change the address) and sends nothing; the database's
  refusal stays behind them. They are not hidden: an event's likes and comments are the organization's own, and in
  the app the same buttons serve them.
- **The website's event form has no picture and no edit**; both are in the app. Organization hours are edited on the
  website only (the app shows them and says so).
- **In the app** the "message the author" actions on posts, reels and story replies still show for an organization
  account, since a chat a student started is the organization's to open from there. One it may not start is
  answered by the database's sentence ("Organizations reply to people who message them first.") in an alert titled
  "Message", and from the Messages tab's row of friends in one titled "Organizations reply first" (2026-12-16).
- **Google sign-in** makes student accounts only; an organization signs up with email and password.
- **A vote in a Buzz poll** now passes the same account-type trigger as the other Buzz writes
  (`buzz_poll_votes_block_business`), which also applies to business accounts.
- **Migration 57's rollback now needs 82 rolled back first:** an organization's hours use 57's
  `business_hours_valid()`. `tests/business-hours.test.mjs` checks the refusal and the newest-first order.
- **Old CampConnect Admin builds** read the same console functions; the new fields are additions.
- An EAS update from this branch needs PR #142's packages *installed*, not merged: the owner's Mac has them, and the
  fingerprints matched the testers' builds from this tree on 2026-12-17 ("The release", step 6).
- **Seen on 2026-12-17 while pressing the staff buttons and tapping in the app: fixed the same day** (the owner's
  brief; "State" and "Checks", "Open screens, refused taps and the portal's Organizations page"). The three were: the Master Admin Portal could hide an organization
  that waits for verification but not restore it, nor hide a verified one; a like or a save the database refuses
  sprang back without a word; a Home left open kept a hidden organization's card until refreshed. **What the fix
  leaves, known and not changed:**
  - *An announcement is not replayed.* An app that was asleep, or whose socket was down, when the account closed
    learns it from its next query, or from the notice on its next tap (checked in the app for a like, a comment, a
    save, a Reel's like, a Story's reply and Message; on the website for a like, a comment, a save and Message). The
    other way round, an opening that was missed leaves the account off that device's screens until the app is
    started again or the page is loaded again: the record lives for the session and errs towards not showing.
  - *A card of its post already sent into a chat* is drawn "Post no longer available" on a screen that heard the
    closing; a chat opened later draws the card from the snapshot stored with the message (its name, its words, no
    picture it could not read), and a tap on it opens "This post is no longer available" (docs/decisions.md).
  - *Staff keep hidden content on their screens:* they still read it, and they do not listen.
  - *The Story's heart was not tapped in the simulator:* in Expo Go the floating developer button lies over it. Its
    refusal goes through the same call as the reply's notice (`noteRefusedWrite`), which was seen; a development
    build or a device shows the heart itself.
  - *The portal's audit page* shows an organization's verify, hide and restore with the note, under the action's
    code name (no label of its own).
  - *Production's Realtime was not looked at.* The announcement needs `realtime.send()` and the policies on
    `realtime.messages` that staging has (migration 82 asks for both with `to_regprocedure` / `to_regclass` and skips
    the announcement where they are missing: the content is then hidden as before, only not pushed to open screens).
    A read-only look belongs to the step that applies 82 there. **Looked at on 2026-12-17, before 82 went live: both are there.**

## The release (prepared, approved and run on 2026-12-17)

The owner's brief of 2026-12-17: finish the original requirements without widening them, reuse the results already
recorded, prepare every production step, and ask once for the whole release instead of once a step. Until that
approval nothing below touches production, `main` or the testers' apps; PR #150 stays a draft and PR #142 as it is.
**Approved by the owner on 2026-12-17 (about 09:00 UTC): every step below, in this order, without a further ask per
step, stopping only for a failed check, a missing credential or a security risk.** The Resend API key and a fresh
production token reached the Mac at 09:03 UTC, and the release ran from 09:07 UTC.

### What ran on production (2026-12-17)

1. **The look, 09:07 UTC.** 86 migrations recorded, 83 there, 82 absent; 9 accounts, no organization account;
   `verify.mjs --live --except` 82: the same schema. Realtime has `realtime.send()` and `realtime.messages`, whose
   two policies are the `presence:active` topic's. Auth's mail: Gmail's SMTP from a personal mailbox, "Change email
   address" a link and no code, sign-up confirmation and both-address confirmation on.
2. **The backup, 09:10 UTC.** `~/CampConnect-backups/2026-12-17-before-migration-82/`: 1,674 rows in 104 tables,
   9 accounts, 108 files; all 218 checksums recomputed equal.
3. **Migration 82, 09:10:43 UTC**, alone, in 1.3 s; every check of step 3 below passed (docs/migrations.md has them).
   The rollback was not needed.
4. **The mail, 09:13 UTC.** The key is a sending-only key, so Resend's API does not say whether the domain is
   verified; instead one message went through Resend's SMTP from `noreply@unibuzz.win` to Resend's own test sink
   (`delivered@resend.dev`; no person was written to) and was accepted. Then `scripts/mail-production.mjs --apply
   --production`: host `smtp.resend.com`, port 465, sender `UniBuzz <noreply@unibuzz.win>`, "Change email address"
   printing its code; read back, with confirmation at sign-up, both-address confirmation, the 8-digit codes, the
   30 emails an hour and the Site URL as they were. What it replaced is kept in
   `~/CampConnect-backups/2026-12-17-auth-mail-before-resend-….json` (no password in it). **Not yet seen: an email
   of Auth's arriving in a real mailbox** (no session reads one, and no production account's mailbox is known to be
   the owner's): the owner's two looks are in step 4 below.
5. **The merge, 09:16:46 UTC.** PR #150 marked ready and merged (merge `c888408`); both production builds
   completed. Signed out, the website's public pages answer, every other page goes to Log in, Sign up offers
   "Register your organization", the portal answers; the API answers sign-up's three calls and refuses the rest.
6. **The app's update, 09:20 UTC.** `fingerprint:compare` matched the testers' iOS and Android builds; published
   from `main` at `c888408` to the `preview` channel: iOS group `c1c76291`, Android group `92d7a8be`, on the
   testers' runtimes. PR #142 untouched.
7. **After it.** Every row count on production as before the release but the migration's own row; no organization
   account yet. The Resend key's file and the production token's file deleted from the Mac; the key itself stays
   valid, since production's Auth signs in to Resend with it.

**Open, and the owner's:** a password reset for his own account arriving from `noreply@unibuzz.win`; one organization
signed up with a mailbox he controls, confirmed, and its address changed with both codes; this branch deleted and
this file retired to docs/history.md.

The steps below are the plan as it was written before it ran.
No blocker is known. Nothing was run again for this section except `npm run check`, a local bundle of the app and
read-only looks (public DNS, EAS's lists, GitHub).

### The brief's requirements, and where each was seen

On migration 82's final text (the tree at `ed03f46`) unless a row says otherwise; the runs are under "Checks".

| The brief | Seen |
| --- | --- |
| An organization signs up, has a profile, is verified, has a verified owner | The staging rehearsal through the apps' own code (41 passed, 0 failed, 1 skipped; 2026-12-17, 07:30 UTC); the website in a browser (37 passed, 0 failed, 1 skipped; 06:05 UTC, one change older: the chat refusal's hint); the offline suite (284 checks, both orders) |
| No Explore, no class groups, no Buzz | The same three, with 82 on top of 83 as production has it; the route and account-access guards in `npm run check` (58 screens, 96 rules) |
| A university address posts and interacts on Orbit; an outside address reads Orbit and publishes in Events | The staging rehearsal and the website walk, an organization of each kind |
| Official events and students' unofficial ones show the right account and owner | The website walk, the staging rehearsal, the unit tests of `eventHost` |
| A hand-over; a change of address, confirmed | The staging rehearsal: the hand-over by its two people and by staff for the owner; the change confirmed with the codes Supabase Auth itself made, through the apps' `confirmEmailChange`, both addresses, a wrong code refused, a university address kept. **Not seen: the two emails of an account's own request leaving Auth** (the sandbox's free plan takes one at a time). Step 4 sees them, in a real mailbox |
| Students and businesses as before | `npm run db:test`: 78 suites, 3,267 checks, 0 failures (2026-12-17); `npm run check`; staging's business portal 58/58 and ad delivery 14/14 with 82 applied (2026-12-16, an earlier text of 82: the changes since are about a closed organization's content) |

### What only the owner can supply

1. **A Resend API key** of the account that holds `unibuzz.win` ("Sending access" is enough), in a file only the
   owner reads: `~/.unibuzz-resend.env`, one line, `RESEND_API_KEY=…`, mode 0600. As of 2026-12-17 the domain's DKIM
   key (`resend._domainkey`) and return path (`send`) are in public DNS (`node scripts/mail-production.mjs --dns`;
   they were not there earlier the same day). Whether Resend calls the domain verified is Resend's to say:
   `--login` asks it. No DMARC record yet: recommended (a TXT record at `_dmarc`), not required.
2. **A fresh access token for the production project**, in `~/.unibuzz-production.env` in place of the one read on
   2026-12-16, which is spent and should be revoked: one token for the release's steps, revoked when they end.
3. **Resend's plan.** Its free plan sends 100 emails a day and 3,000 a month (Resend's pricing and limits pages,
   read 2026-12-17: check them again). Enough for testers; a launch day with more sign-ups and resets than that
   needs the paid plan first. Supabase Auth's own limit on production is 30 emails an hour, left as it is unless
   `MAIL_RATE_PER_HOUR` is given.

### The steps, in order

A step whose check fails stops the release there. The token and the key are loaded from their files for each
command and never printed.

1. **Look, read-only.** `public._migrations` on production: 86 rows, 83 there, 82 absent.
   `SUPABASE_ACCESS_TOKEN=… node supabase/applied-outside-repo/verify.mjs --live --except 20261216000000_organization_accounts.sql`:
   the same schema. Realtime: `select to_regprocedure('realtime.send(jsonb, text, text, boolean)'), to_regclass('realtime.messages')`,
   both present (where one is missing 82 still applies and hides content as rehearsed; only the push to screens
   left open is skipped). `node scripts/mail-production.mjs`: what Auth sends with now.
2. **Backup.** `SUPABASE_ACCESS_TOKEN=… SUPABASE_PROJECT_REF=… node scripts/backup.mjs before-migration-82 --full`;
   its manifest's checksums verified.
3. **Migration 82, alone**, as 83 was: the file and
   `insert into public._migrations (name) values ('20261216000000_organization_accounts.sql')` in one transaction
   through the Management API, then `notify pgrst, 'reload schema'`. After it: 87 rows in `_migrations`; the role,
   the tables closed to the API (`organization_handovers`, `organization_handover_asks`), the guards on
   `auth.users`, the listening policy and no insert policy on `realtime.messages`; `anon` reaches nothing new;
   every row count as in the backup; no organization account exists; `verify.mjs --live`: the same schema; the
   website and the testers' apps unchanged (they do not know the role yet). **If a check fails:** the rollback
   (`supabase/rollbacks/20261216000000_organization_accounts.down.sql` with its `_migrations` delete, one
   transaction, rehearsed on staging each time). It is for these minutes only: once students post events or an
   organization signs up, the rollback deletes or closes them (its header).
4. **Production's mail.** `RESEND_API_KEY=… node scripts/mail-production.mjs --login` (Resend takes the key and
   calls the domain verified; nothing is sent), `--apply --dry-run`, then `--apply --production`: Resend's SMTP,
   the sender `UniBuzz <noreply@unibuzz.win>`, and the "Change email address" email printing its code (the text
   staging rehearsed). It writes nothing else, refuses unless sign-up confirmation and both-address confirmation
   are on, and keeps what it replaced in `~/CampConnect-backups/` for `--restore`. **Then the owner, by hand, with
   real mailboxes:** a password reset for their own account arrives from the new sender; after step 5, an
   organization signs up and confirms, and changes its address with both codes. If Resend is not ready that day,
   the email's text alone can be pasted in the dashboard (Authentication, Emails, "Change email address":
   `EMAIL_CHANGE_BODY` in `scripts/mail-sandbox.mjs`) and the sender changed later: organization accounts need the
   code, not the provider.
5. **The merge.** PR #150 marked ready and merged by the owner's word (it deploys the website and the portal).
   After the deploys, by read-only requests and by eye: both sites answer; signed out, the public pages answer as
   before and every other page still goes to Log in; the sign-up page offers the organization form. No automated
   signed-in check runs against production (root CLAUDE.md).
6. **The app's update**, from the owner's Mac as it is: its installed packages are PR #142's, which is what the
   testers' builds run, so the update needs nothing of #142 merged. Not before
   `npx eas-cli@latest fingerprint:compare --build-id <id>` says the fingerprints match for the testers' iOS and
   Android builds (it did on 2026-12-17 from this tree), and no `npm install` or `npm ci` in between. Then, from
   `apps/mobile`, on `main` after the merge: `npx eas-cli@latest update --channel preview --environment preview`.
   The app bundles for both platforms from this tree (`npx expo export`, 2026-12-17, nothing published). Builds
   that have not taken the update keep working: they list students' events without the Unofficial label.
7. **Afterwards.** The token revoked and the key's file deleted or kept by the owner's choice; the rollout written
   into docs/migrations.md, docs/status.md and docs/history.md by a docs-only PR; this file reduced to a summary
   in docs/history.md once the branch is deleted.

### Left for later, on purpose (none blocks the release)

- A change of address by the account's own request on staging, which needs a sandbox plan that takes two emails at
  once; step 4 sees it on production instead.
- Android and a real device, VoiceOver included; the Story's heart tapped on a device ("Known gaps").
- An opening the app missed shows after a restart; a card of a closed organization's post already in a chat keeps
  its snapshot; the portal's audit page names an organization's actions by their code names ("Known gaps").
- The portal's own browser check (`apps/admin/e2e/admin.mjs`) and the business scripts on staging were not run again
  on 82's final text.
- The website still answers at its `vercel.app` address while mail comes from `unibuzz.win`; a DMARC record for the
  domain; Resend's paid plan before a launch larger than the free plan's day.
- `main`'s lockfile still fails EAS *builds* until PR #142 merges (docs/branches/mobile-expo-58-patches.md): it does
  not stop an update, and it is the owner's to decide.

## Checks

### Open screens, refused taps and the portal's Organizations page (2026-12-17, 05:50 to 07:33 UTC; the night of 2026-12-16 to 17 in Texas)

On the tree after `4abf5fb`, with what was committed afterwards, on the owner's brief of 2026-12-16 ("Fix the remaining
identified issues before proceeding with the release"). Production was not touched. Staging: 83 then 82 applied for the
run (1.1 s and 1.3 s) and rolled back after it, no setting changed, two sandbox emails (the website's sign-up form, in
its two walks). On the 8 GB Mac the browser parts ran with the simulator shut down and the app part with the web
servers stopped; `db:test` ran alone afterwards.

- **Offline, on the final tree:** `supabase/tests/organization-accounts.test.mjs` ✅ 284 checks in the two orders, 0
  failed (the announcement on a stand-in for Realtime: once a closing, once an opening, nothing for a change that
  leaves the answer as it was; who may listen; the hint on each refusal and on a first chat with a closed account,
  and none on a write refused for another reason or on a chat with an account that does not exist; the rollback).
  `packages/shared`'s `content-availability.test.mjs` 15 of 15 (the record of what is gone, the words, the hint
  against Trust & Safety's "not found", a Story's reply keeping the mark) in ✅ 373 of 373; moderation ✅ 429 of 429;
  `npm run check` ✅ 9 of 9 tasks, its account-access guard at 96 rules (39 new: each app listens, nothing polls, the
  screens that draw other accounts' content read the record, the buttons that write say when their target went; the
  guard first failed on the portal's Support page, whose organization rows had moved to a component of their own,
  and now reads that component and both pages). `npm run db:test`, alone, after staging was restored: ✅ 78 suites,
  3267 checks, 0 failures (38.5 min), the business, student, Buzz and signed-in-only suites among them, on top of 82
  as it now reads. `npm audit --omit=dev`: 11 advisories (1 critical, `cross-spawn`; 3 high, `@expo/cli`, `ws`, `zod`;
  7 moderate), all in Expo's tooling or its dependencies and none in a package this branch changed (the lockfile is
  `main`'s; they are PR #142's subject, which the owner is holding). Everything this change adds was scanned for
  tokens, keys, database URLs, the staging ref, the sandbox's ids and personal addresses: none.
- **Migration 82 through the apps' own code** (`supabase/tests/staging/organization-accounts.mjs`): ✅ 40 passed, 0
  failed, 1 skipped at 05:50 to 05:53 UTC, on the text as it was then; and, after a first chat with a closed account
  got its hint (below), ✅ **41 passed, 0 failed, 1 skipped at 07:30 to 07:33 UTC on the final text**, applied anew
  in 1.1 s and rolled back by the run (the 41st check). Skipped both times, and not verified: Auth's answer to the
  account's own request for an outside address (two emails at once). New in it:
  - *Who may listen.* Two students and the open organization join `organizations:visibility`; staff past their second
    factor, a signed-out client and the closed organization are refused ("Unauthorized: You do not have permissions
    to read from this Channel topic").
  - *A closing is heard once,* by each listener, as `account_id`, `owner_id` and `open` and nothing else, and the
    apps' record takes it; the opening the same way; an update that leaves the answer as it was is not announced.
  - *Nobody else can announce.* A forged announcement sent by a student over the socket, through Realtime's REST
    endpoint and on a public channel of the same name was answered "ok" by the server each time and reached no
    listener.
  - *Every refusal carries the mark the apps read:* a like, a comment, a reply, a vote, a save, a follow, a Story
    like, a card of its post and of its Story, a first chat with it and a first reply to its Story by the hint; the
    two reports by Trust & Safety's code. No row was written; a view did not count.
- **The website, in a browser** (`apps/web/e2e/organization-accounts.mjs`, its production build pointed at staging on
  `localhost:3062`): ✅ **37 passed, 0 failed, 1 skipped** (the university address through the form: two emails at
  once), no request to production (06:05 UTC). New in it, with three of a student's tabs left open and listening
  (Home, the post's page, the organization's profile) and three with their Realtime socket cut:
  - when the owner steps down, the listening tabs lose the card, the page and the profile **with no request to the
    database or to the site** between the closing and the check (the requests are counted);
  - from the tabs that missed it, a like, a comment and a save are each answered "This post is no longer available.
    It was removed, or the account that posted it is closed. Nothing was sent." in the bar at the foot of the page,
    and the post leaves.
  The walk ran before the last change (the hint on a first chat); the two website files that change touched are
  covered by the Message check below.
- **The staff buttons, in a browser** (`apps/web/e2e/organization-hide.mjs`; the website's and the portal's
  production builds on `localhost:3062` and `localhost:3063`): ✅ 13 of 13 at 06:22 UTC and, on the final tree with
  both builds made again, ✅ **14 passed, 0 failed, no request to production** (07:29 UTC):
  - the console's Hide, Restore and Unverify as before;
  - *a tab that missed the closing:* Message on the profile it still shows opens no chat, the bar says "This account
    is no longer available. It was closed or removed. Nothing was sent.", and the profile leaves the page;
  - the portal asks for the second factor before Organizations opens, and shows a student's account no page of it;
  - Support lists the organization among those asking to be verified, with Verify and Hide, and links to all of them;
    its Hide asks nothing for an organization students do not see;
  - Organizations lists it under Hidden with Restore; restored, it is back on Support's list, still closed while it
    waits; Verify opens it; **Hide of an organization open to students asks first** (declined: nothing changes;
    accepted: hidden, still verified, closed to students at once); the audit log has the hiding with the note written
    beside the button; Restore opens it again at once; the search finds it by name and says when nothing matches.
- **A campus admin in the portal** (`apps/admin/e2e/campus-admin.mjs` against the same build): ✅ 8 of 8, with
  `/organizations` among the pages a campus admin opens. `apps/admin/e2e/admin.mjs` was not run.
- **The app** (Expo Go on the iPhone 16e simulator, iOS 26.3, Metro with staging's keys, Maestro 2.14.0; a student who
  follows the organization, liked its Reel, saved its post, commented on it and sent its post to a friend). Each flow
  ran again on the final tree, 07:13 to 07:25 UTC:
  - ✅ **07, 33 steps:** left open, in this order: Home with its card and its Story's ring, the student's profile on
    its Liked tab and then its Saved tab, the chat with the card, the Saved screen, its Reel playing, its post's page,
    its Story paused.
  - ✅ **08, 47 steps, after staff hid the organization, with no tap that reloads and no pull:** the Story's viewer
    had closed by itself; the post's page says "This post is no longer available"; the Reel's viewer had moved on;
    the Saved screen is without its post and keeps the other save; the chat's card reads "Post no longer available";
    the profile's Saved tab and Liked tab are without its squares; Home has neither its card nor its ring. Opened
    anew by link: the same. The student's rows afterwards as before (the flow only looks).
  - ✅ **09, by `e2e/organization-missed.sh`, six of six:** on a screen opened while the organization was shown, then
    hidden with the announcement's trigger off for that one transaction (a phone that was asleep): a like, a comment
    and a save on the post's page and a like in the Reel's viewer are each answered "This post is no longer
    available" with "It was removed, or the account that posted it is closed. Nothing was sent.", and after OK the
    post is gone; a reply to its Story is answered "This story is no longer available … Nothing was sent." and the
    viewer closes; Message on its profile is answered "This account is no longer available. It was closed or
    removed. Nothing was sent." and the profile reads "Profile not found". In the database after each: no like of
    the post, the one comment from before, no chat with the organization; the save and the Reel's like that the step
    itself took back are not re-added (taking back is never refused).
  - **Found by 09 and fixed in the run:** the reply to the Story was first answered "Couldn't send your reply: User
    not found". A first reply opens the chat with the Story's author before the card is tried, and a closed account
    is in no new chat (`conversation_members_skip_organization()`, with the sentence a missing account gets). That
    refusal now carries the write rule's hint, `sendStoryReply()` keeps it, and the Message buttons read it (the
    app's profile, post, Reel, New message and row of friends; the website's Message button). Staging got the one
    function by its own `create or replace` for the rest of the app run, and the whole text again in the rehearsal
    at 07:30.
  - **Found and left:** in Expo Go the floating developer button lies over the Story's heart, so a tap there opens
    its menu; the Story's step is the reply ("Known gaps").
  - Lessons for the flows are in the flows' own comments: a profile's tab is found by `profile-tab-<key>`, a Story's
    buttons by `story-pause`, `story-play` and `story-like` (a Reel under the viewer has a Pause and a Like of its
    own), a page opened by link over a viewer is a sheet with no Back.
- **Staging after** (07:33 UTC): the test student signed out in the app, the six test accounts deleted and every
  table's row count as at their start; 82 rolled back, then 83; the schema equal to the snapshot taken before in all
  twelve parts, 85 migrations, 12 accounts, no organization profile, no function, trigger or policy of the
  announcement left. Row counts as before but for the append-only logs (`audit_log` 66 to 147, `staff_audit_log` 121
  to 129) and the tables that grow on their own (`media_jobs`, `platform_activity_daily`). The sandbox at 13 of its
  month's 50 emails. Both staging builds removed, Metro and the servers stopped, the simulator shut down.
- **Not run:** the change of address by the account's own request, and Auth's answer to the refused one (two emails
  at once on the sandbox's free plan); a real mailbox; the Story's heart; a report, a vote and a follow from a
  screen that missed the closing in the app (the API rehearsal refuses each with the mark; the app's buttons for them
  pass the refusal to the same notice); the portal's `admin.mjs`; the website on a phone; flows 00 to 06; Android; a
  device; production's Realtime; the business portal's and the ads' staging scripts (`business-portal.mjs`,
  `ad-delivery.mjs`: last run with 82 applied on 2026-12-16, before this change; what holds student and business
  accounts in place for this change is `db:test`, where their suites run on top of 82 as it now reads).

### The staff buttons, and the app's screens left open (2026-12-17, 03:32 to 04:05 UTC; the evening of 2026-12-16 in Texas)

On the tree after `a471372`, with what was committed afterwards, on the owner's word to run the two checks left from
the rehearsal. Production was not touched. Staging: 83 then 82 applied for the run and rolled back after it, no setting
changed; one sandbox email (the website's sign-up form). To keep the 8 GB Mac out of swap, the browser part ran with the
simulator shut down, and the app part with both web servers stopped.

- **Getting there:** `apps/web/e2e/organization-accounts.mjs` with `STOP_AFTER` at its own post, like and comment:
  ✅ 22 passed, 0 failed, 1 skipped (the university address through the form: two emails at once), no request to
  production. The organization was then open, verified, on its university address, with a post of its own.
- **The staff buttons, in a browser** (`apps/web/e2e/organization-hide.mjs`, new; the website's and the portal's
  production builds pointed at staging, on `localhost:3062` and `localhost:3063`): ✅ **8 passed, 0 failed, no request
  to production.** After each button, what a student reads through the REST API (its profile, posts, comments,
  Stories) and sees on the website (its post's page, its profile, Home):
  - the console's **Hide**: the row says hidden and offers Restore; the student reads none of it, its post's page says
    "Page not found", its profile and Home are without it. **Restore**: all of it back. **Unverify**: the account
    closes, the student reads none of it;
  - the portal's Support page lists it only now, among the organizations asking to be verified, with **Verify** and
    **Hide**. Its Hide answers "Hidden", the organization leaves the portal's list and the console shows it hidden;
    restored in the console, it is back in the portal's list; the portal's Verify answers "Verified", the account is
    open and the student reads and sees all of it again.
  - **Seen on the way, not changed: the portal cannot restore an organization or hide a verified one.** Its Support
    page lists only organizations that are shown and not verified, so the Restore and Unverify that
    `organization-review.tsx` can draw are never reached there; both are done in the website's console.
- **The app, on screens left open** (Expo Go on the iPhone 16e simulator, iOS 26.3, Metro with staging's keys, Maestro
  2.14.0; `apps/mobile/e2e/flows/07-organization-shown.yaml`, `08-organization-hidden.yaml` and
  `e2e/organization-hidden.mjs`, all new; a student who follows it, liked its Reel, saved its post and commented on it):
  - ✅ **07, 21 steps, three times** (before hiding, and twice after it was shown again): its Story in the tray and its
    post on Home, its Reel on the profile's Liked tab, its post on the Saved screen, its Reel and its post's page.
    Shown again, everything is back.
  - ✅ **08, 43 steps**, run without reloading the app after staff hid the organization (the function behind the
    console's Hide). On the post's page left open: a like springs back, a comment is answered "This post is not
    available." and not added, taking the save back works and saving again springs back. The profile's Liked tab,
    read again when shown, is without the Reel. Home as left: the tray has no Story of it, **the feed still shows its
    card until refreshed**; a like from that card springs back and its profile opens as "Profile not found"; pulled
    down, the card is gone. Opened anew: its Reel and its post say "This post is no longer available", its profile
    "Profile not found", Saved is without its post.
  - **In the database afterwards:** no like of its post, one comment (the one from before), no save (taken back on
    purpose), the earlier like of its Reel kept. No error in Metro's log.
  - **What a person meets, none of it changed:** a refused like or save springs back without a word, only the comment
    says why; the card on a Home left open stays, with its name and words, until the feed is refreshed.
- **Staging after** (04:05): the six test accounts deleted and every table's row count as at their start; 82 rolled
  back, then 83; the schema equal to the snapshot taken before, 85 migrations, none of the write rule's functions or
  triggers left, 12 accounts as before. Row counts as before but for the append-only logs (`audit_log` 55 to 66,
  `staff_audit_log` 119 to 121) and `media_jobs`. The sandbox at 11 of its month's 50 emails. Both staging builds
  removed, Metro and the servers stopped, the simulator shut down.
- **Not run:** the profile's own Saved tab (a tap on it did not change the tab under Maestro; the Saved screen was
  read); a Reel left open (only opened anew); a chat card, a Story left open, a report and a follow from a screen
  left open; the website's console and the portal on a phone; flows 00 to 04; Android; a device.

### The app's password-recovery flow on the simulator (2026-12-17, about 02:20 to 03:00 UTC; the evening of 2026-12-16 in Texas)

On the tree after `dd3ad7c`, with what was committed afterwards. The owner's word (2026-12-16): stay on the sandbox's
free plan, install Maestro on the Mac, run the app's flow. Production was not touched. Staging got one throwaway
student (made with the admin API, deleted afterwards) and no setting or migration.

- **Installed on the Mac:** Maestro 2.14.0 in `~/.maestro` (the release's zip; no shell profile changed), Java 17
  (`brew install openjdk@17`, which Maestro needs; `JAVA_HOME` is set per command), and Maestro's driver on the booted
  simulator (iPhone 16e, iOS 26.3).
- **The flow is two files now:** `05-password-recovery.yaml`, the app's own request, which sends the one email, and
  `06-password-reset-link.yaml`, the link, which exists only once that email is caught.
  `apps/mobile/e2e/recovery-account.mjs` (staging only) makes the student, hands Metro staging's public keys and
  makes both links from the caught email; `e2e/run.sh` takes `METRO_PORT`.
- ✅ **05, 10 steps** (the last run about 02:55): Log in, "Forgot password?", the address, "Send reset link", "Check
  your email". **The email was caught** in each of its four passing runs: the link for 06 is made from it.
- ✅ **06, 23 steps:** the link's session opens "Choose a new password" in the running app; two passwords that differ
  are refused ("The passwords don't match"); the new one is saved ("Your password is changed.", "You're logged in.");
  Home, signed in; the email's link followed a second time, which Auth refuses (`otp_expired`), shows "This link has
  expired" and "Request a new link".
- **What the runs showed; each is now said in the flows or in the screen's comment, and none is fixed:**
  - **The running app reads a link's session only as its query.** With the tokens after the `#`, where Supabase's
    redirect writes them, the screen said "Open the link from your email". The cause, read in the installed router
    (expo-router 58.0.33, `fromDeepLink` in `build/fork/extractPathFromURL.js`): a native link becomes a route from
    its host, path and query, and what follows its `#` is dropped. A cold start of Expo Go by the link landed on Log
    in with either shape, so whether a cold start reads the fragment, as `reset-password.tsx` means to through
    `Linking.useURL()`, is **not verified**: it needs a development build. **No email leads to this screen today:**
    the app asks for a link to the website's `/reset-password`, which the website's script covers, and the app has no
    associated domains. If a recovery link is ever to open the app, it has to be rewritten on arrival
    (`src/app/+native-intent.tsx` sees it whole) or carry the tokens as its query.
  - **The address with the session is not the email's link.** Opened again while the session it made is still signed
    in, it shows the form again: the flow as first written expected "expired" there and failed on it. Once the person
    logs out it is refused as expired. Both seen. The flow's last step now opens what the email's own link brings the
    second time.
  - **Maestro's tap on the words "Forgot password?" changed nothing in two runs of five;** the flow falls back to a
    tap at the link's place. A filled password field is found by its placeholder, never by what was typed.
  - Maestro 2.14 keeps a flow's screenshots and its debug files, the links a flow was given among them, under
    `~/.maestro/tests/<run>/`, not in `e2e/screenshots/`: that day's folders were removed.
- **Afterwards:** the student logged out in the app and deleted, no `app-auth-…` account left on staging, Metro
  stopped, and the sandbox at **10 of its month's 50** emails (4 from this flow).
- **Not run:** flows 00 to 04; the app's stale screens, Reels, Saved and Liked tab for a hidden organization (run
  since: the section above); Android; a device.

### Staging's mail in the sandbox, and the rehearsal of the write rule (2026-12-17, 01:30 to 02:05 UTC; the evening of 2026-12-16 in Texas)

On the tree after `f2ac55e`, with what was committed afterwards. Production was not touched. The staging token and
ref, and the sandbox's login and API token, came from the owner's files and are in no file of the repository.

- **Before anything was changed:** the sandbox took the SMTP login over TLS with no message sent, and Mailtrap's API
  answered with its counters (0 sent, ten kept at most): `node scripts/mail-sandbox.mjs --login`.
- **Staging's settings changed, on the owner's approval** (`--apply`): Auth mail to the sandbox, 30 emails an hour,
  the local test sites in the redirect list, the "Change email address" email printing its code. Nothing else.
- **Auth through the apps' code** (`supabase/tests/staging/auth-recovery.mjs`, no migration needed): ✅ **16 passed,
  0 failed, 1 skipped.** The first emails this project's tests ever had caught: the sign-up's confirmation and the
  reset email, each to the made-up address and from staging's sender, and the links **in them** confirmed the
  address and landed on `/reset-password` with a session. A second sign-up of the confirmed address sent nothing.
  Skipped: the change of address by the account's own request (two emails at once; "Known gaps", the mailer).
- **That change tried once on purpose**, outside the scripts, on a throwaway student: Auth answered 500 "Error
  sending email change email" in 1.3 s; the new address's email was caught, printing an eight-digit code and Auth's
  link; the current address's was not; nothing was left pending; the code was refused. The account was deleted.
- **Staging before the rehearsal:** healthy, 85 migrations, neither 82 nor 83, no test account, the schema equal in
  all twelve parts to the snapshot of 22:59 UTC.
- **Migration 82 as it now reads** (`supabase/tests/staging/organization-accounts.mjs --restore`, 01:46 to 01:48,
  83 applied alone first in 1.0 s, 82 in 1.3 s): ✅ **38 passed, 0 failed, 1 skipped.** New and passing: what a
  student sends a closed organization's content through the apps' own calls (a like, a comment, a reply to its
  comment under a student's post, a vote, a save, a report, a follow, a Story like, a card of its post and of its
  Story in a chat) is refused and a view does not count, while a student's own post takes all of it and the person
  it named still likes its post; staff hide and show the organization through the console's function; its Reel in
  the Reels feed and its Story in the tray's query, read open and gone closed; the account open again by its owner's
  road. Skipped: Auth's answer to the account's own request for the refused change (two emails at once). **The run
  three minutes before it failed 8 of 38**, on this script's own expectation (it counted the Reel among the posts
  listed by author, which lists posts): the first failure left the organization hidden and the other seven followed
  from that. What that run read was right; the expectation was corrected and nothing else.
- **The website** (01:49 to 01:56; a production build at `localhost:3062`, 82 applied again on top of 83, the account
  tool's accounts): ✅ **34 passed, 0 failed, 1 skipped, no request to production.** New: the sign-up form went
  through for the first time ("We sent a confirmation link", the email caught with Auth's link); a student's two
  tabs kept from before the closing, Home and the organization's post, take nothing to it afterwards (a like on each
  and a comment do not stay) and reloaded are without the post. Skipped: the university address asked through the
  form (two emails at once). `apps/web/e2e/password-recovery.mjs` on the same build: ✅ **10/10**, the confirmation
  link from the caught email opened in the browser that signed up (landing signed in on the new student's profile
  settings) and the reset link from the caught email opening the form.
- **The app** (Expo Go on the iPhone 16e simulator, Metro with staging's keys, the organization closed with its post,
  comment and like still stored; a student signed in; each screen opened once, by direct link): Home opens; the link
  to its post shows "This post is no longer available"; the student's post it commented on shows "No comments yet"
  (and a like count of 1, the known gap); the link to its profile shows "Profile not found". No error in Metro's
  log. Nothing was tapped: no stale screen, Reels, Saved or Liked tab was looked at.
- **Staging after** (about 02:03): the six test accounts deleted and every table's row count as at their start; 82
  rolled back, then 83; **the schema equal to the snapshot in all twelve parts**, 85 migrations, neither 82 nor 83,
  no test account, none of the write rule's functions or triggers left. Row counts as before but for the append-only
  logs (`audit_log` 44 to 55, `staff_audit_log` 113 to 119) and `media_jobs`, which grows on its own. **Staging's
  Auth mail stays on the sandbox**, which had taken 6 of its month's 50 emails.
- **Not run:** the app's password-recovery flow (Maestro was not on this Mac yet: run since, the section above); the console's and the
  portal's screens for hiding an organization; `signed-in-only.mjs`, the portal's and the business scripts; a real
  mailbox; Android and a device. `npm run db:test` was not run again: no SQL changed since the run above.

### The write rule and the mail safeguards (2026-12-16, late evening; offline only, nothing applied or changed anywhere)

On the tree after `119dab8`, with what was committed afterwards as `961eda8`, `0cec937` and `2116af8`. Production and
staging were not changed: no setting changed, no migration applied, no email sent. Each was read: staging's Auth
settings by `scripts/mail-sandbox.mjs`, production's once, with a token issued for that read ("Known gaps").

- **`supabase/tests/organization-accounts.test.mjs` alone, both orders:** ✅ 266, the rollback restoring 81 exactly (46
  more than before: the eleven writes accepted while open and both views counting; none accepted and no view counting
  while staff hide it; all accepted again when shown; each of the eleven refused by name after the owner steps down,
  nothing written, four reports refused in Trust & Safety's words; a student's own post taking everything and its
  report reaching the queue; the person it named and staff passing, an earlier report still open; Bob taking back
  his like, save and follow; the ten triggers there and the two functions closed to every API role; all eleven
  accepted again once the account is open by the owner's road). **Run against migration 82 as committed at
  `119dab8`, 38 of them fail** (19 in each order), a Story card among the writes that went through.
- **`npm run db:test`:** ✅ 78 suites, 3249 checks, 0 failures, exit 0, 2026-12-16 (one run of the whole script, 38 minutes, `npm run check`
  running beside it for part of it). A comment in migration 82 was reworded while it ran; the suite alone passed
  again on the final text (266, both orders).
- **`npm run test:shared`:** ✅ 358/358. **`npm run test:moderation`:** ✅ 429/429.
- **`npm run check`:** ✅ 9/9 tasks (typecheck, lint and build of every app; three from turbo's cache) and four guards: the route guard, images, 55 account-access rules, and the new test-mail guard.
- **The mail guard** (`node scripts/check-test-mail.mjs`, now part of `npm run check`): ✅ four scripts ask the sandbox
  before sending, two say why they send nothing, one app flow is marked, six checks of the rule itself; with a probe
  script that calls `auth.signUp()` without asking and a probe flow that taps "Send reset link" unmarked, it fails on
  both (the probes were deleted). `node scripts/mail-sandbox.mjs`, read-only, against staging: not caught, the
  built-in mailer, two emails an hour (exit 1), which is why every mail step would be skipped there today.
- **Security checks:** the uncommitted changes and the two new scripts scanned for tokens, keys, database URLs and the
  staging ref: none. `npm audit --omit=dev`: 11 advisories in packages this branch did not change (1 critical,
  `cross-spawn`; 3 high, `@expo/cli`, `ws`, `zod`; 7 moderate), all in Expo's tooling or its dependencies; the
  lockfile is `main`'s, and the packages are PR #142's subject, which the owner is holding. Nothing was changed for
  them. The database's own guards (`signed-in-only`, `permissions-audit`, `buzz-students`) are part of `db:test`.
- **Written and not run** (they need staging, which waits for its mail sandbox: "Next steps"): the staging
  rehearsal's new checks (the write rule through the apps' own calls, staff hiding and showing the organization
  through the console's function, its Reel in the Reels feed and its Story in the tray's query, the account opening
  again by the owner's road); the browser scenario's two kept tabs (a like and a comment sent after the closing from
  a Home and a post page opened before it). Nothing of them is verified.

### The review after the fix (2026-12-16, evening; offline and read-only, nothing applied or changed anywhere)

On the tree at `8178c90`. No setting of production or staging was changed, and no migration applied.

- **Offline, the suite alone:** `supabase/tests/organization-accounts.test.mjs` now reads the organization's Reel
  through `reels_feed()` beside the other five, and opens the account again by the owner's road (named again,
  accepted, verified: hidden until the third, then everything back for students and its event scheduled again):
  ✅ 220 in both orders, the rollback restoring 81 exactly. Not committed as of this writing; the whole `db:test` was
  not run again (only this suite changed).
- **Offline, probes that were not kept** (PGlite; the first in this repository's order only, the second in both): a
  closed organization's content is absent from `reels_feed()`, `discover_feed()`, `discover_search_posts()` and
  `following_posts()` for a student; a student's post loses the hidden comment from its count and keeps the hidden
  like in its count; the hidden post's own engagement reads 0 and 0. Writes onto the hidden rows are accepted
  ("Known gaps").
- **Both apps' code read** for what a screen does with a row that is gone (a search by a second session, with file
  and line for each; nothing was run): "Known gaps".
- **Staging, read-only:** its Auth settings and its last day of Auth logs ("Known gaps", the mailer).
- **Production, read-only, through the public sign-up settings every visitor's browser reads** (the app's public
  key): email sign-in on and every other provider off, sign-up open, an email confirmation required. **Not read:**
  its mail provider, templates, the change-of-address rule, rate limits, code lifetime, Site URL and redirect list.
  Those need the owner's token for that one read ("Next steps").

### The fix for what a closed organization posted (2026-12-16; offline, then staging 22:44 to 22:59 UTC)

On the tree after `415130e`, with the fix that was committed afterwards as `0b80bfe` to `8f1bdf3`. Production was not touched; the staging token
and ref came from the owner's file and are in no file of the repository.

- **Offline.** `supabase/tests/organization-accounts.test.mjs` alone, in both orders: all passed, the rollback
  restoring 81 exactly; **run against migration 82 as it was at `415130e`, its six new checks fail** (three in each
  order: a student still reads all five of a hidden organization's post, comment, Story, face and Liked list).
  `npm run test:shared` 358/358 (one new). `npm run db:test`: 78 suites, 3201 checks, 0 failures (39 minutes on the owner's Mac). `npm run check`: ✅ 9/9 tasks (the builds, lints and the website's typecheck run; four typechecks from the cache of the run made just before, after the change) and three guards.
- **Staging before:** `campconnect-staging` healthy, 85 migrations, neither 82 nor 83, no test account, the schema
  equal in all twelve parts to the day's first snapshot.
- **The rehearsal** (22:45 to 22:47; 83 applied alone first in 0.9 s, then 82 as changed in 1.2 s by
  `supabase/tests/staging/organization-accounts.mjs --restore`): ✅ **34 passed, 0 failed** (the 32 of before and two
  new). New: while the organization is open, a student reads its post through the apps' own queries (the feed by
  author with its count, the post by id, Home's first page, the following feed), its comment and its face under a
  student's post, and its Story; once its owner steps down, two students read none of them and no query returns a row
  without its author (the bare REST read of the post, without the queries' condition, returns no row either: the
  database's rule, not the query's), while the person it named and staff read them all, and a student's own post is
  untouched. The queries' `!inner` condition was thereby run on real PostgREST for a list with a count, a single
  row, an insert that reads its row back and a function's result. 82 rolled back by the script.
- **The website** (22:49 to 22:55; a production build pointed at staging, 82 applied again, the account tool's
  accounts): ✅ **32 passed, 0 failed, no request to production** (the 31 of before and one new). The new check, after
  the owner steps down: a student's Home opens, without the organization's post; the student's post it had commented
  on opens with "No comments yet" and neither its comment nor its name; its own post's address answers "not found" to
  a student and still opens for the person it named. A sign-up through the form was answered by the mailer's limit
  again: still not verified.
- **The app** (Expo Go on the iPhone 16e simulator, Metro with staging's keys, the organization closed with its post,
  comment and like still stored: read from the database first): as a student, **Home opens** with the feed (it threw
  there before the fix); the student's post opens with "No comments yet" and a like count of 1; as the student whose
  post it was, Notifications opens, the organization's two notifications still worded as delivered. No error in
  Metro's log. Three screens, looked at once each; nothing else of the app was looked at again.
- **Staging after** (22:59): the five test accounts deleted and every table's row count as at their start; 82 rolled
  back, then 83; **the schema equal to the snapshot in all twelve parts**, 85 migrations, neither 82 nor 83, no test
  account, none of the fix's functions or policies left, no post, notification or file of the day. Row counts as
  before the round but for the append-only logs (`audit_log` 39 to 44, `staff_audit_log` 109 to 113) and
  `media_jobs`, which grows on its own.
- **Not run in this round:** the portal, `signed-in-only.mjs`, the business scripts, anything of the app beyond the
  three screens, a staff member hiding the organization through the console (the offline suite does it through the
  console's function), and everything still pending below.

### The rehearsal of 82 as changed and the second look at the screens (2026-12-16, staging, the tree at `86f52b5`)

All times UTC, all on staging: production was not touched. The token and the project's ref came from a file on the
owner's Mac and are in no file of the repository.

- **Before anything** (18:59): the project is the staging one and healthy; 85 migrations recorded, neither 82 nor 83;
  schema and row counts equal to how the first look left them; nobody else at work (the newest account from
  2026-11-27). A snapshot was kept: the schema in twelve hashed parts (functions with their grants, columns,
  constraints, policies, triggers on `public`, `auth` and `storage`, indexes, table grants, column grants, views,
  enums, tables, the migration list) and every table's row count.
- **The rehearsal**, `node supabase/tests/staging/organization-accounts.mjs --restore` (19:00 to 19:02), 83 applied
  alone first (1.4 s) and 82 as changed on top of it by the run (1.3 s): ✅ **32 passed, 0 failed**. The new check,
  the thirty-second: the hand-over's hour is a clock of its own. A first request minutes after the owner's invitation
  is taken (the migration's first text refused it); `owner_invited_at` and `owner_invites` are left as they were;
  `organization_handover_asks` answers neither the account nor staff through the API; taking the request back leaves
  the hour running; a second request is refused at once and at 59 minutes, and taken at 61. 82 rolled back by the run.
- **The website**, `node apps/web/e2e/organization-accounts.mjs` against a production build with staging's public
  keys (no file of the build names production's project), 82 applied again on top of 83 (19:05): ✅ **31 passed, 0
  failed, no request to production**, on the second run (19:14 to 19:21), on fresh accounts. The first run 30 of 31:
  the script's new Log in check left the sign-up page before the next check filled its form (the script's order,
  corrected). Seen for the first time: Home's notices for Buzz and Explore; a like and a comment told why while the
  organization reads, nothing kept; its own text on an empty Messages; Log in and Forgot password asking for "Email"
  with a line that does not ask for a university address; the sign-in email and the public contact email apart, and
  the offer to show the new address after the change, accepted; a first hand-over inside the owner's first hour;
  **the organization's own post through the form, read by a student under its name; its like and its comment kept
  and seen by a student**; **a hand-over declined by the person asked, kept by the owner in place, and refused by
  staff in the console**, the owner staying each time; staff approving for the owner. The sign-up form was again
  answered by the mailer's limit. Later the same day, on fresh accounts each time, the script ran three more times as
  far as it was asked (`STOP_AFTER`), to set accounts up for the app and the portal: 10 of 10, one cut short by the
  Mac's restart, and 20 of 20.
- **Students on the website**, `node apps/web/e2e/signed-in-only.mjs` on the same build, 82 and 83 applied: ✅
  **48/48** on the third run (21:25). The first, 45 of 48, ran while a closed organization's post was on staging (the
  blocker in "Known gaps"); the second, 47 of 48, after that data was removed: the script's own navigation raced the
  page's redirect in a production build (`net::ERR_ABORTED`; the script now waits for `/login` and asks again).
- **The app**, by hand: Expo Go on the iPhone 16e simulator (iOS 26.3), Metro started with staging's keys. The fixes,
  by their numbers in "Known gaps":
  1. a buzz's address as an organization: "Buzz is for students … Nothing is wrong with your account." with Back,
     and Back returns Home;
  2. a reading organization: Home with its note and "Change email", no "+" on the story tray; Create answers "Your
     organization reads Orbit" (Post an event, Change email, Not now); `/compose` draws the notice and no camera; the
     empty profile tab has no "Create post"; a like and a comment each answer with the reason, and the database kept
     neither;
  3. "Accept" and "Decline", "Hand it over" and "Keep the account": stacked at full width, nothing cut off;
  4. the closed organization's screen clear of the status bar, at rest and scrolled;
  5. after the owner stepped down: "Ann Owner declined. Name another verified student or staff member below." and
     an empty owner field;
  6. Log in and Reset password: "Email", "Log in with the email you signed up with.";
  7. an organization's Messages tab: its own text and no new-message button; a friend in the row above answers
     "Organizations reply first";
  8. Explore as a reading organization ("Publish events instead; with a university email your organization also
     posts and shares Stories.") and as one that posts ("Post, share Stories and publish events instead."), Back
     returning Home;
  9. "Change email" opening the details; the sign-in email with its lines; both codes typed, "One more step" between
     them; then the offer to show the new address on the profile, taken, and the database showing it;
  10. a first hand-over typed and sent inside the owner's first hour: taken.

  And: the owner in place tapping "Keep the account" (the request ended, the owner stayed); **the organization on
  its university address liking a post, commenting, and publishing a photo post from the library**, each shown under
  its name; its Home then without the note and with the tray's "+"; a student's own screens as they were (Home, Buzz's
  gate and a thread, Explore, Messages, Profile, Create, Events).
- **The Master Admin Portal**, a production build with staging's keys, a staff admin signed in with their second
  factor (22:01): the Support page's hand-over card ("From … to …", "has not answered", "has not agreed");
  **"Refuse" with a note**: the card says "Refused · the owner stays the same", the request is gone after a reload,
  the owner is unchanged in the database and the note is in `audit_log` (`organization.handover_refuse`). Then, the
  owner having
  stepped down, the organization's row among those asking to be verified: its account's address with "university
  email: posts on Orbit", its owner "declined", its contact details, and Verify held back. The website's console had
  shown such an account on its outside address as "other email: reads Orbit". No request to production, no page error.
- **Business accounts**, with 82 and 83 applied (21:58 to 22:09):
  - `node supabase/tests/staging/business-portal.mjs`: 51 of 58 as it stood. The seven that failed all read as a
    signed-out visitor, which migration 79 has refused since 2026-12-14 (the script was last run on 2026-10-31).
    With those three reads made as a signed-in student, the script as it is committed now: ✅ **58/58**;
  - `node supabase/tests/staging/ad-delivery.mjs --keep`: ✅ **14/14**;
  - the business portal in a browser as each of that run's two owners (a temporary script, not kept): logging in at
    `/business/login`, its eleven sections each opening without an error, and ten addresses of the student side
    each sending the business back to its portal (Home, Buzz, Messages, Events, Housing and `/organization` as both
    owners; a student's profile, Notifications, Saved and Search as one). No page error, no request to production.
- **Staging left as found** (22:17 to 22:20): every test account and what it made deleted (none left; 12 accounts
  and 4 organizations, as before); 82 rolled back (1.3 s), then 83 (1.0 s); **the schema equal to the snapshot in all
  twelve parts**, the same 85 migrations recorded. Row counts equal but for what cannot be undone or grows alone: the
  append-only logs ("Known gaps") and `media_jobs`. What the business checks leave behind after their own cleanup was
  removed by hand, those rows only: six conversations with their eleven messages and three promotions whose accounts
  and business were gone, one notification to a staging admin about an ad since deleted, two 3-byte files in
  `uploads`. Staging was also restored once in the middle (21:23, the same comparison) and the two migrations applied
  again a minute later, after the Mac had slept through two hours of the run.
- **What went wrong with the run itself:** the Mac slept for two hours with its lid closed (19:32 to 21:22) and
  restarted at 21:50, why is not known. The restart cut a walk that was only setting accounts up, and cleared the
  session's scratch files, the snapshot's row counts among them: the last comparison of row counts uses the counts
  the account tool took at 21:44, which the comparison at 21:23 ties to the snapshot (the schema's twelve hashes were
  recovered whole from the session's record). The raw screenshots of a student's screens in the app went with them;
  the others had been copied.
- **Not run:** `apps/web/e2e/home-feed.mjs` (last run 2026-10-28, before the website was signed-in only);
  `apps/web/e2e/release-smoke.mjs` and `business-sidebar.mjs` (they need the release rehearsal's seed); a sign-up
  through a form; a real mailbox; Android; a real device; VoiceOver. The offline suites were not run again:
  no product code and no SQL changed after their run at this tree (below), only four test scripts, which parse.
- The screenshots are on the owner's Mac only, git-ignored: the website's 58, the app's 118 (this look's are named
  `look2-…`) and the portal's 7, in each app's `e2e/screenshots/organization-accounts/`.
- What it found: the blocker and the small things in "Known gaps".
### After the fixes (2026-12-16; all offline, on the owner's Mac)

On the tree at `4777b42`, but for the shared tests, run again at `d17084a` (a test-only commit after it):

- `npm run db:test`: ✅ 78 suites, 3191 checks, 0 failures, each suite run on its own, one after another (3183
  before the fixes: the eight new checks are `organization-accounts.test.mjs`'s). Started on the tree at `ed4401c`,
  the commit that changed the migration; nothing under `supabase/` changed after it. The Mac slept for some hours in
  the middle of the run, which went on where it stood.
- `node supabase/tests/organization-accounts.test.mjs`: ✅ 208/208 in this repo's order and production's (200 before
  the fixes). The eight new checks, four in each order, are the hand-over's own clock: an owner invited a minute ago
  can be followed by a hand-over request at once, and `owner_invited_at` is left alone; the hour survives taking the
  request back, a decline and staff ending it; a second request is refused at 59 minutes and taken at 61; the clock
  is one row an organization, closed to the API, and gone with the rollback.
- `node supabase/tests/buzz-students.test.mjs`: ✅ 122/122, with 82 as changed applied on top of 83.
- `npm run test:shared`: ✅ 357/357 (24 of them `packages/shared/tests/organization-accounts.test.mjs`, 15 before).
  The nine new tests: what each kind of account opens (`accountAccess`, every role the database knows); a refusal on
  purpose told apart from a failure, for Buzz, Orbit and a chat an organization may not start, each sentence read
  from its migration; the notices blaming nothing; the Explore notice by Orbit standing; the staff views' label; an
  organization's empty Messages; Log in's label and hint; the owner field after a decline; the two emails and when
  the profile's is stale.
- `npm run test:moderation`: ✅ 429/429 (nothing of it changed).
- `npm run check -- --concurrency=1 --cache=local:r`: ✅ 9/9 tasks, none cached (typecheck of shared, moderation,
  web, admin and mobile; lint and build of web and admin), and before them the three guards: the route guard (58
  screens need sign-in, 3 sign-in screens, 2 open to both), the image guard and the new account-access guard.
- `node scripts/check-account-access.mjs` (new; run by `npm run typecheck` and `npm run check`): ✅ 55 rules hold on
  the website, the app and the staff views.
- Not run in that round: the staging rehearsal of migration 82 as changed, the browser scenario with its new
  checks, any look at a fixed screen. The fix round was asked for the offline suites, and nothing on staging or on
  production was touched by it. All three were done later the same day (the section above).
### Before the fixes (2026-12-16, the tree at `0429e60`)

All on 2026-12-16, on the tree as it was then (`main` at `5b18ff1`, with migration 83, merged in):

- `npm run db:test`'s 78 suites, each run on its own, one after another: ✅ 78 passed, 3183 checks, 0 failures
  (before the merge, without 83's suite: 77 suites, 3061 checks, 0 failures).
  Earlier failures were this branch's doing and are fixed here: `business-hours.test.mjs` rolled 57 back with 82 in
  place (see Known gaps), and the five rollout rehearsals (`stories-`, `events-`, `story-actions-`, `discover-buzz-`
  and `production-rollout`) needed 82 in their lists of migrations that came later.
- `node supabase/tests/organization-accounts.test.mjs`: ✅ 200/200, in this repo's order and production's (production's
  with Supabase Auth's pending-address column on `auth.users`, the repo's without it), the rollback's exactness
  included. The 46 checks added on 2026-12-16:
  - *the kept university address*: refused back to an outside address and to another university's, a change within the
    campus allowed, the pending address refused as early, the database owner's setting lasting one transaction, an
    outside address not held, students' and businesses' addresses untouched, both triggers gone with the rollback;
  - *the two-person hand-over*: each answer alone changing nothing, either person declining, the organization's own
    login and the owner's invitation refused, taking it back after one agreed, an agreement not carried to another
    person, staff agreeing for the owner and ending one (audited), a campus admin in and out of scope, staff never for
    a hand-over naming themselves, non-staff and staff without their second factor refused;
  - *an owner or a maker who deletes their own account*: no organization left pointing at nobody, and that
    organization's hand-over taking the person asked and staff.
- `node supabase/tests/buzz-students.test.mjs`: ✅ 122/122 (68 on `main`). This branch adds: migration 82 applied on
  top of 83, as production will take it; a closed organization account and an open one that posts on Orbit refused
  every Buzz call and server write, nothing of theirs kept; the schema the one the file order gives.
- `npm run check -- --concurrency=1 --cache=local:r`: ✅ 9/9 tasks, none cached (typecheck of shared, moderation,
  web, admin and mobile; lint and build of web and admin; the app's route and image guards).
- `npm run test:shared`: ✅ 348/348 (15 of them `packages/shared/tests/organization-accounts.test.mjs`).
- Staging, `node supabase/tests/staging/organization-accounts.mjs --restore`, 2026-12-16 11:22 to 11:31 UTC, with
  the two rules: ✅ **31/31** (twice; the run before them 30/30, see below). Staging was found with every migration
  through 81 and neither 82 nor 83, and nobody else at work on it (no account made since 2026-11-27). 83 was applied
  first, alone, so that 82 landed on top of it as it will on production (applied in about 1.2 s each time). What the
  runs showed on a real project, through Auth, the REST API and the apps' shared code:
  - *the address rule*: both triggers on `auth.users`; the change to the campus's address with both of Auth's codes
    still works under them; the way back refused for a direct change (the admin API: `500 Error updating user`) and
    for a pending one (the admin API's link: `500 Unexpected failure, please check server logs for more information`),
    the database's own sentence for each column when asked directly, the hand-correction setting let through, and a
    change to another address at the same university taken. The account's own request was answered by Auth's mailer
    before the database (known gaps);
  - *the hand-over*: one answer changes nothing, the organization's own login and other people are refused, it can
    be taken back, the owner in place and the person asked hand it over, and staff agree for an owner who cannot be
    reached;
  - *Buzz*: the organization account, open and posting on Orbit and then closed again, refused all 11 of the apps'
    Buzz calls with "Buzz is for students.", and the server's writes in its name storing nothing;
  - *the rollback of 82 with 83 in place*, three times.
  The first of the three runs passed 30/30 for a wrong reason in one check: Auth takes one request for a change a
  minute, and that wait answered the account's request for the way back, not the rule. The script now moves that clock
  back, asks the admin API for both kinds of change and the database directly, and has the control for a change
  inside the university. **Staging was left as found**: 82 rolled back by each run, 83 rolled back at the end; the
  functions with their grants, columns, constraints, policies, triggers (on `auth` and `storage` too), indexes,
  table and column grants and the list of migrations all compare equal to a snapshot taken before; every row count
  too, except what cannot be undone or grows alone: 12 rows in the append-only audit logs (4 a run) and `media_jobs`.
  Earlier runs, before the two rules: the first brief ✅ 22/22; the revised brief 25 of 26 (the script's own row-count
  comparison catching `platform_activity_daily`, which pg_cron grows; now left out), then ✅ 26/26.
- Vercel previews of `8076164` (the commit with the rehearsal's record, 2026-12-16): both built and deployed, the
  website's and the Master Admin Portal's. Their pages sit behind Vercel's own login and were not opened.
- **The screens, against staging**, 2026-12-16, 11:47 to 12:30 UTC. Staging was found as the rehearsal left it and
  with nobody else at work on it; migration 83 and then 82 were applied alone at 11:48. The accounts came from
  `supabase/tests/staging/organization-e2e-accounts.mjs` (three students, a staff admin with an authenticator, an
  organization as its sign-up leaves it; `create`, `env`, `codes`, `hour`, `delete`), made by the admin API with no
  email sent. Both sites ran as production builds with staging's public keys (`next build`, then `next start`):
  `next dev` ran the 8 GB Mac deep into swap and then out of disk during the first try.
  - *The website*, `node apps/web/e2e/organization-accounts.mjs` (Playwright, Chrome): ✅ **23/23, no request to
    production**, on its third run (12:07 to 12:12 UTC). The first run, on the development server, 16 of 23 (the disk
    filling up, and the script reading a page before a layout's redirect had landed); the second 21 of 23 (the
    script's own selector for the console's row). All three were faults of the script or the machine. Seen:
    the sign-up page with Student | Organization and the organization's form; the closed account landing on
    `/organization` and sent back there from every student page; its page and profile not found for a student; the
    owner told, accepting; staff with their second factor verifying in `/admin/events`; the open account's page; Home
    without a Buzz tab and with the note that it reads; `/apartments`, `/roommates`, `/marketplace`, `/buzz/mine` and a
    buzz's address sent Home; `/posts/new` and `/reels/new` sent to `/organization#email` while it reads;
    `/messages/new` with the organization's notice; the Buzz API answering 403 "Buzz is for students." for a buzz and
    for a reply; its event under Official with its owner, a student's under Unofficial; its profile and page as a
    student sees them; an outside address refused by the form ("Use an address at your own university's domain."),
    the change to a university address with both codes typed into the form, Orbit open to it afterwards, the way
    back refused by the form; a hand-over asked, one answer changing nothing, the owner in place agreeing, a request
    taken back, staff pressing "Approve for the owner" and the person asked accepting; the owner stepping down and
    the account closed again, its event and profile gone.
  - *The Master Admin Portal*, by hand in the same browser: the Support page's hand-over card for a staff admin with
    their second factor, "has not answered / has not agreed", then "Approve for the owner", then the person asked
    accepting: handed over. No request to production.
  - *The app*, by hand: Expo Go on an iPhone 16e simulator (iOS 26.3), Metro started with staging's keys (the bundle
    named staging's project and never production's). Seen: the sign-up screen with Student | Organization and the
    organization's form; the closed account on its own screen with its three steps, and kept there when Home is
    opened; the owner's "named you as its owner" and **Accept** tapped; open: Home with one tab (Orbit, no Buzz), the
    bar with Events where Explore is, the profile (verified, "Run by", contact, services), Events with For you |
    Official | Unofficial; `/housing` answering "Explore is for students", `/create/buzz` sent Home, `/messages/new`
    answering "Organizations reply to people who message them first"; **a hand-over through the screens** (the
    username typed, "Ask them", both answers shown with "Take it back", the person asked tapping Accept, the owner
    tapping "Hand it over"); **the change of address through the screens** (the new address's code, "One more
    step", the current address's code, then Orbit open; an outside address answered "Use your university's
    address"); the new owner tapping "Step down as owner" and the organization's app showing the closed screen again.
  - *Staging left as found* (checked 12:29 UTC): the accounts and everything they made deleted, every table's row
    count as at their start; 82 rolled back, then 83; the schema equal in all twelve compared parts to the snapshot
    from before, the same 85 migrations recorded; row counts differing only in the two audit logs (known gaps) and
    `media_jobs`, which grows alone.
  - The screenshots are on the owner's Mac only, git-ignored: `apps/web/e2e/screenshots/organization-accounts/` (34),
    `apps/mobile/e2e/screenshots/organization-accounts/` (80) and `apps/admin/e2e/screenshots/organization-accounts/` (3).
  - What it did not see and what it found: known gaps.
- Not run: a real device, Android, the test with a real mailbox, anything on production. `npm run check` was not run
  again after the look at the screens, which added two scripts and documentation and changed no product code; the
  two scripts parse, and the website's passes its lint.

## Next steps

1. Done on 2026-12-16: the blocker fixed, with the offline suites and a staging rehearsal of that text ("Checks").
   Any further change to migration 82 repeats that rehearsal: **82 was changed once more that evening (the write
   rule), and that text was rehearsed on staging on 2026-12-17 (step 4).**
2. Done on 2026-12-16: the read of production's Auth settings ("Known gaps": the template prints no code; both
   addresses confirm; the sender is a personal mailbox through Gmail's SMTP). **Owed from it, each on the owner's
   word:** the "Change email address" template printing `{{ .Token }}` on production before organization accounts
   open there (a production settings write), the same on staging for the rehearsal, and the owner's choice of a
   mail provider for the launch. **Chosen on 2026-12-17: Resend, from `noreply@unibuzz.win`;
   `scripts/mail-production.mjs` writes both, in the release's step 4. Not applied.** The token used for the read is to be revoked by the owner; no session uses it
   again.
3. Done on 2026-12-17: staging's Auth mail goes to Mailtrap's Email Sandbox, its change-of-address email prints the
   code ("Known gaps", the mailer). It stays that way; `node scripts/mail-sandbox.mjs --remove` undoes it.
4. Done on 2026-12-17 as far as "Checks" says: 83 then 82 as it now reads, the rehearsal script with the write rule,
   the website with kept tabs and the emails caught, four screens of the app, staging restored. **Left from it:**
   (a) a change of address by the account's own request, and Auth's answer to the refused one, which need a sandbox
   plan that takes two emails at once (the owner stays on the free plan, 2026-12-16), or the owner's word on another
   way. (b) and (c) are done since, on 2026-12-17 ("Checks", "The staff buttons, and the app's screens left open"): the app's screens left open, its
   Reel, Saved and Liked for a hidden organization, and the console's and the portal's own buttons. What they showed
   and nobody changed then: the portal has no Restore, and a Home left open keeps the card until refreshed. **Both
   fixed on 2026-12-17, with the notice for a refused tap** ("State"; "Checks", "Open screens, refused taps and the portal's Organizations page").
5. **The test with a real mailbox stays pending until the email template and the mailer are ready** (the owner,
   2026-12-16). It is the one way left to see what Supabase Auth answers an account that asks it directly for the
   refused change of address (known gaps), and whether a code email goes out before that answer. It is also where a
   sign-up through the website's and the app's forms can be watched going through, which staging's mailer limit
   prevented on 2026-12-16.
6. **The release, on one approval (the owner's brief of 2026-12-17):** "The release" above has the steps, what
   each checks and what only the owner can supply (a Resend API key, a fresh production token). Approved on
   2026-12-17, about 09:00 UTC, and run from 09:07 UTC: "The release", "What ran on production".
7. Android and a real device, VoiceOver included: no session has looked at either. A device is also where the Story's
   heart can be tapped for its refusal ("Known gaps").
8. With step 6's production step, read-only and first: whether production's Realtime has `realtime.send()` and takes
   the listening policy as staging did ("Known gaps").
9. The owner's choice on the sandbox's plan for the release rehearsal ("Known gaps", the recommendation): until then
   the change of address by the account's own request stays skipped and is reported so.
