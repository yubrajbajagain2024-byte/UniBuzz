# UniBuzz technical reference

> This is the detailed reference that was the repository README until 2026-10-25, kept as it was apart from its opening description, which now puts the social network first. It describes each feature's design, the database migrations and their rollout order, and setup from scratch. The project began as "Apartment Book", which is why that name still appears below and in package names. For an overview, start with the [README](../README.md).

**A private social network for university life — connecting students, clubs, events, campus news, housing, and the student marketplace in one place.** At its core, students **share posts, reels and anonymous Buzz threads** on Home and **message each other** in private, group and class chats. Explore adds the supporting tools for student life: **apartments near campus**, **roommates**, and a **marketplace** for move-in essentials (mattresses, desks, kitchen gear…). The layout follows the Facebook pattern: a top bar with three tabs (Home, Explore, Messages) plus the search box, a create menu and a profile menu; on phones the bar is Home, Explore, Messages, Profile at the bottom of the screen (the app's bar is Home, Events, + (create), Messages, Profile, with Explore, a Notifications bell that opens every notification, and Search in Home's top-right corner). Search finds people by name first (with a Follow button on every result), then apartments, roommates and items. Home itself has top tabs: Orbit | Buzz | Reels on the website, Orbit | Buzz in the app, where Orbit is a TikTok-style full-screen feed carrying the reels too (Posts is a further section that keeps its feed and its `/?tab=posts` address on the website but has no tab anywhere), see [Home feed](#home-feed); the Explore tab holds Housing (apartments), Roommate and the Marketplace side by side, see [Housing](#housing).

Built with **Next.js 16 + TypeScript + Tailwind** on top of **Supabase** (Postgres, auth, realtime chat, image storage). The backend is a hosted service that iOS/Android apps can talk to directly, and all data-access code lives in a shared package, so the future mobile app reuses everything except the screens.

## Feature map

| Feature | How it is built |
| --- | --- |
| Housing (Apartments and Roommates) | One main tab, labelled Explore in the bar, two slidable halves with the Marketplace as a third page after them (see [Housing](#housing)). Postgres tables with PostGIS: campus and listing coordinates, `apartments_within(university, radius)` for "within 2 miles of campus", distance filled by a trigger. Map view and location picker use Leaflet + OpenStreetMap (free); address search uses Nominatim through `/api/geocode` |
| Events | The website's fourth tab (Home, Explore, Messages, **Events**, Profile); in the app, the calendar beside the magnifier in Home's top bar. A campus's events from two sources: the university's own calendars (ICS and RSS feeds staff add in the console at `/admin/events`; the website syncs them, `apps/web/src/lib/events-server`) and verified clubs, student organizations and departments, which any student can create and staff verify; an unverified organization's events show to its members alone. **For you** ranks upcoming events with one deterministic formula (`rankEvents` in `packages/shared/src/events.ts`: picked interests and the categories someone keeps saving, followed organizations, how soon, how many saved or opened it); **All events** is time order under day headings; both take the date pills (Upcoming, Today, This week, Weekend), the category pills and the search box. Save, Share (the website's `/events/<id>`), a registration link, and follow an organization. Migration 61 (`20261113000000_events.sql`): `organizations`, `organization_members`, `organization_follows`, `event_feeds` (closed to the API), `events`, `event_saves`, `event_interests`, `event_engagement`, `universities.timezone`, the `events_console_*` functions. See [Events](#events) Likes, comments and Going (who is going, every name seen by everyone signed in who may see the event) on every event card and page since 2026-11-25, with migration 69 (not on production yet) |
| Marketplace | Same listing pattern with a `category` field; the third page of the Explore tab. No payments |
| Messaging | Supabase Realtime over `conversations`, `conversation_members`, `messages`. Device push tokens stored in `device_push_tokens` for the future apps. The app's inbox has two pages, Chats and Groups, side by side like Home's (a swipe or a tap on a label, with the same knock), and All \| Unread \| Requests pills: a direct chat that someone you don't follow started with you sits under Requests until you reply (or follow them). No table holds this: it is read off the chats, `follow_stats` and whether you have written in each (`conversationsWrittenIn` in `packages/shared/src/queries/messages.ts`), so it is the same on every device |
| Calls | Audio and video calls in every chat, direct and group (class groups included), from the app (see [Calls](#calls)). The database keeps the call (`calls`, `call_participants`, migration 35) and writes its row into the chat (`messages.call`, following the call live: "Calling…", "In progress", "Audio call · 3:24", "Missed video call"); the sound and picture travel over [LiveKit](https://livekit.io), with a token minted by the `livekit-token` Edge Function only for someone the database has in the call. The website shows the call rows and says calls are made from the app |
| Activity status | Instagram style, the same in the app and on the website: under the other person's name at the top of a direct chat (the Messages page and the desktop chat dock on the website), a small green dot and "Active now" while they are online, otherwise when they were last active ("Active 1 min ago", "Active 3 hours ago", "Active yesterday" for the day before today, "Active 2 days ago", redrawn every 30 seconds and asked again every minute while the chat is open, and whenever they send a message), or no status at all when there is nothing to show (the website's chat header then says "Direct message", as before). Group chats keep "N members". Who is online comes from Supabase Realtime Presence on a private channel, `presence:active` (`PRESENCE_TOPIC`), that only signed-in people who show their activity status may join (the green dots on avatars, the app's online friends row and Roommates' Online now come from it too, leaving out people blocked either way, from `blocked_either_way_ids()`). The app going to the background stamps the time and stops appearing there at once (no timer runs in the background on a phone, so a grace would last until the server dropped the silent connection); a hidden browser tab does the same 15 seconds later on a computer (a quick look at another tab changes nothing for anyone), and at once on a phone or tablet or when the browser freezes the page. Back in front, they stamp first and appear once that stamp confirms the status is still shown; after a dropped connection that outlasted the last stamp they stamp again before appearing; in front, the time is stamped and the block list read again every minute. Logging out leaves the channel at once. Exact last-active times live in `user_activity`, a table the API can neither read nor write: `activity_status()` answers only while you show your own status (hide yours and you see nobody's), they show theirs and neither of you has blocked the other: for anyone you share a chat with, whether they are recent (so "Active now" can show, as their green dot does anyway), and their time, cut to the minute, only once they have written to you in a chat you are both in, since you joined it (an empty chat, a group someone made with everyone, or what a group said before you joined is not enough). "Active now" needs presence and a recent stamp both, since anyone on the channel could claim presence for someone else. Settings → "Show your activity status" turns it off: it deletes your time, and your devices stop marking messages "Delivered" (people see "Seen" once you read something new). Only that switch turns it back on (`set_show_active_status()`), so a stale Settings save from an installed old build cannot undo a hide. Migration 22 (`supabase/migrations/20261011000000_activity_status.sql`) adds the table, the `touch_activity()`, `activity_status()`, `blocked_either_way_ids()` and `set_show_active_status()` functions and the Realtime Authorization policies of the channel, retires the public `profiles.last_seen_at` (emptied and never written again; old builds still read it), makes `mark_delivered_all()` do nothing while you hide your status and `mark_conversation_read()` change nothing when there is nothing new to read (opening a chat no longer tells its members when you had the app open), dates every message no later than when it is sent (one dated ahead used to stay "new" and keep "Seen" and "Delivered" moving), lets chat members change only their own receipts and a group's name (no moving a membership into another chat, no turning a direct chat into a group), lets a notification be changed (`read_at` only) or deleted only once it shows, and grants `profiles` and `notifications` to the API column by column so their system columns (`xmin`, `xmax`, which traced who wrote or locked a row and when, down to anonymous Buzz replies and when they were made) are unreadable. The labels live in `packages/shared/src/activity.ts`, the presence store and the queries in `packages/shared/src/queries/presence.ts` |
| Login | `@txstate.edu` only. The allowed domains live on the `universities` table (`email_domain`), the sign-up form validates against them, a `before insert` trigger on `auth.users` rejects everything else, and new users are attached to their university automatically **Forgot password** (website and app) emails a link that lands on the website's `/reset-password`, which reads the link's session from the address and sets the new password; a link lasts an hour and one use, and an expired one says so (`packages/shared/src/auth.ts`). The app's own `reset-password` screen serves a link that opens the app and Settings → Safety & Security → Change password. Supabase's answers are said in plain words that never reveal whether an account exists ("That email and password don't match" for a wrong password and an unknown email alike). |
| Home feed | Three swipeable tabs, For you first (Posts keeps its section and address without a tab). Posts and reels are `feed_posts` rows with likes, comments and saves; Buzz threads live in `buzz_*` tables that the API cannot read directly, only the `buzz_*` database functions can. The For you blend (posts and reels; Buzz stays on its own tab) is pure code in `packages/shared/src/for-you.ts`. See [Home feed](#home-feed) |
| Following | Follow people from their profile, like Instagram. Every profile shows follower / following counts to everyone, but who follows whom is private: on your own profile the counts open your Followers and Following lists, on anyone else's both open one list, Mutual friends (the people who are friends with both of you, by name), with a note that their followers and following are private; signed out, you are asked to log in instead. Home → Posts has a "Following" filter with only the posts of people you follow (in the app, a row of the feed dropdown in the Home top bar), and a notification tells you when someone starts following you; blocking someone ends the follow both ways. Migration 14 (`supabase/migrations/20260923000000_follows.sql`) adds the `follows` table and the `follow_stats` / `following_posts` functions; migration 21 (`supabase/migrations/20261010000000_private_follow_lists.sql`) lets only the two people in a follow read it (the counts come from `follow_stats`: the same totals for every viewer, whoever they have blocked, so a block cannot be used to find out whom someone follows) and adds the `mutual_friends()` function. The view each person gets and its wording live in `packages/shared/src/profile.ts` (`followListView`), the query in `listMutualFriends` |
| Comments | Under every post, reel and apartment (roommate posts and Marketplace items have none: their posters are reached in private, through the Inbox button, in the app and on the website alike; `hasPublicComments()` in `packages/shared/src/share.ts`), TikTok style: a "N comments" header with a Top / Newest sort (`COMMENT_SORTS` and `threadComments(…, { sort })` in `packages/shared`: Top puts the most-hearted first, replies always stay oldest first), each comment as avatar, name (the post owner's carry an "Author" tag), text, time and Reply, with a heart and its count and a thumbs-down on the right (hearts are counted; a dislike stays private and only moves the score); threaded replies (answer a comment and it nests under it, folded behind "View N replies"; the indent stops at three levels, `COMMENT_MAX_DEPTH`); hold a comment for Reply, Report, Block or Delete (your own comment or any comment on your post; its replies go with it); and a notification for the author of the comment you answered ("… replied to your comment"; the post owner keeps the usual "commented on your post", one message when they are the same person). Migration 15 (`supabase/migrations/20260924000000_comment_threads.sql`) adds `post_comments.parent_id` and `score` (the sum of the votes, kept by trigger), the `post_comment_votes` table (readable like `post_likes`, written only through the `post_comment_vote()` function: 1 up, -1 down, 0 clears) and the reply notification; migration 16 (`supabase/migrations/20260925000000_comment_likes.sql`) adds `post_comments.likes` (how many people hearted it, kept by trigger) and has `post_comment_vote()` return the score, the likes and your vote |
| Sharing | In the app, the Share button on posts and reels and the Share item in every listing's ••• menu (apartments, roommates, marketplace) open a sheet of your friends; on the website, the Share button on posts and reels (video tours of apartments and roommates included) and on apartment cards that carry a video does, while the ••• "Share post" item still copies the link or opens the system share. The sheet is Instagram style: the people you follow who follow you back (blocked people never show), with a search box. Pick one or more, add an optional note and Send: each friend gets a direct message carrying the post as a card (its picture, author, caption or title, and "View post" / "View reel" / "View listing"; in the app a post with a picture is a photo bubble the size of a sent photo, the author and the words on a shade along its bottom) that opens it, with the note as a normal bubble under it. The sheet also offers "Copy link" on the website, plus "Share to…" (the system share sheet) in the app and in phone browsers that support it. The card's link is always rebuilt from the shared thing's type and id, and the database refuses any other link, so a hand-made message cannot turn a card into an outside link. Migration 17 (`supabase/migrations/20260926000000_shared_posts.sql`) adds `messages.shared_post` (a snapshot of what was shared), lets a message carrying a share have no words (the inbox and the notification then read "Sent a post", "Sent a reel" or "Sent a listing") and adds the `list_friends()` function; the snapshots are built in `packages/shared/src/share.ts` |
| Profile | TikTok style, the same on the website (`/profile/[id]`, `/profile/me`) and in the app (the Profile tab and `/profile/[id]`): the photo (yours with a "+" to change it), then three lines in this order: the full name, the major, class year and university ("CS ’28 @ Texas State University": `profileStudyLine()` and `majorAbbreviation()` in `packages/shared/src/profile.ts`, which shortens "Computer Science" to CS and keeps what was typed short already) and the bio; under them the @username with a QR button, Following · Followers · Likes (every like on their posts, reels and listings), Edit profile / Share profile / Find friends on your own profile and Follow / Message / ••• (block, report) on someone else's, then the tabs Posts, Classes, Reels, Saved, Liked and Listings over a three-column grid with view counts (in the app the tabs are icons with a sliding underline, and the open one carries a mark of who can see that section: a lock, two people or a globe). Listings holds their apartments, roommate posts and items for sale, each square with its kind and title (on the website the owner also sees the rented, sold or found ones, marked so). Every profile gets an @username made from the name, changed in Settings (unique; 3 to 30 letters, numbers, dots and underscores); people search matches it too. Classes are listed per semester (this one first, up to 12 each) with a section, the days and times it meets and the room; your own are added from two boxes, the subject and the course number ("CS" and "3358", kept as the one code "CS 3358" the database checks: `joinClassCode` and its checks in `packages/shared/src/profile.ts`), and the form closes once the class is in, a line by "Add class" saying so until the button brings the form back; in the app a hold on a class card offers Edit (the same form, filled in; `updateProfileClass`) and Delete, which asks first, while the website keeps its remove cross; listing a section puts you in its course chat, a group chat shared by everyone at your university taking that section that semester (the first classmate's listing creates it, removing the class leaves it, and a notification tells you about both). Who can see Classes, Saved, Liked and Listings is each person's choice of Everyone, Friends (people you follow who follow you back) or Only me, set from the line at the top of the tab or in Settings → Privacy; the defaults are Friends for Classes and Only me for Saved, Liked and Listings (migration 37), and a visitor without access (or anyone blocked either way) gets no tab for that section at all: no icon, no lock, and its address opens Posts. The owner always sees every tab. The listings themselves stay public in Explore; the setting covers the profile's Listings tab. Pin up to three of your posts or reels to the top of the grid from their ••• menu (in the app also by holding the square). Share profile, or the QR button, opens a sheet with the QR code of the profile's web address, Share and, on the website, Copy link. Migration 18 (`supabase/migrations/20260927000000_profile_page.sql`) adds `profiles.username` and the three visibility columns, the `profile_classes` table, `feed_posts.pinned_at` (three pins at most, checked by trigger) and the `profile_stats`, `post_view_counts`, `profile_section_access`, `profile_saved_items` and `profile_liked_items` functions; likes stop being readable row by row, so counts come from `post_like_count()` and the "Liked by" faces from `post_likers_many()`, which honours each liker's Liked setting. The wording and helpers live in `packages/shared/src/profile.ts`, the queries in `packages/shared/src/queries/profile-page.ts` |

## Photos: full quality, built to hook

Photos are the product, so the pipeline never degrades them:

- **Originals are stored untouched.** The browser uploads the exact file to Supabase Storage (JPG, PNG, WEBP, GIF or HEIC, up to 25 MB each, up to 12 per listing). Nothing is resized or re-encoded on upload.
- **Private to signed-in students** (migrations 80 and 81). The `uploads` bucket is private: a photo opens for its uploader and for a signed-in person who can see a post, story, listing, message, event or profile that shows it (`upload_visible()`, run with the reader's own row-level security; staff with their second factor see all). The website's `/api/uploads/<path>` (in `apps/web` and `apps/admin`) checks the session and answers with a one-hour signed link, 401 signed out and 404 refused; pages point there through `uploadSrc()` and the `Image` wrapper (`apps/web/src/components/ui/image.tsx`; ESLint forbids `next/image` elsewhere). The app signs addresses in batches (`createUploadSigner` in `packages/shared/src/uploads.ts`, through `apps/mobile/src/components/image.tsx`) and caches each picture under its file's path, and clears links and caches when you log out.
- **Sharp on every screen.** An upload is shown as its original file (`unoptimized`, as Next.js advises for images behind a sign-in, so each signed link is not cached for everyone); other pictures render through Next.js image optimization at quality 85 to 90 in AVIF/WebP with a size chosen for the viewer's screen (`images.qualities`, `deviceSizes` and `formats` in `apps/web/next.config.ts`). The full-screen viewer shows the original file itself, and its "Original" button opens it directly.
- **No blank boxes.** At upload time the browser reads each photo's dimensions and builds a tiny blurred preview (about 1 KB) that is saved as `image_meta` next to the listing. Feeds show the blur instantly and fade in the real photo, and layouts never jump.
- **Instagram-style feed.** Cards are photo-first with swipeable multi-photo carousels, a photo counter and dots, price overlaid on the photo, a bookmark button, and double-tap to save with a burst animation. Feeds load more as you scroll ("You're all caught up" at the end) and open with a stories-style strip: closest to campus on Home, fresh finds on Marketplace.
- **Detail pages.** Swipeable hero, thumbnail strip, and a full-screen viewer with swipe, arrow keys, double-tap zoom and the original download.
- **Uploader.** Drag and drop or pick files, instant previews while uploading, per-photo progress and errors, reorder, and "Make cover".

Uploads no longer go through Vercel's optimizer (its Hobby plan allows 5,000 distinct source images a month). If originals prove too heavy on phones, Supabase image transformations (Pro plan) can make sized renditions behind the same signed links.

## Notifications

A `notifications` table that only its recipient can read, mark or delete; rows are created by database triggers so the mobile app gets them for free: a new message (repeated messages in one chat refresh a single unread entry; it rides along for the push but shows only in Messages, see below), someone saved your listing, someone started following you (one entry per follower, however often they follow and unfollow), someone replied to your comment, someone sent you a Snap (one entry per chat until it is read, see [Snaps](#snaps)), a call you missed (`call`, see [Calls](#calls)), and a new place pinned within 2 miles of your campus (opt-in per person in Settings). The top bar shows a bell with a live count and dropdown; `/notifications` lists everything except new messages and Snaps, which belong to Messages alone (its unread counts and badges, and the push): `listNotifications()` and `getUnreadNotificationCount()` in `packages/shared/src/queries/notifications.ts` leave out `MESSAGE_NOTIFICATION_TYPES`, and since migration 37 so does `unread_notification_count()`. Since migration 36 (`supabase/migrations/20261029000000_push.sql`) every notification `notify()` makes also goes to the person's phones: `send_push()` posts it with pg_net to Expo's push service, to the Expo push tokens the app stores in `device_push_tokens` (a real device, signed in, with permission granted), with the notification's type and link as data so a tap opens the right screen; nothing is sent where pg_net is missing, and a push that cannot be sent never fails what it rides on. With Expo's enhanced push security turned on, put the project's access token in Vault as `expo_push_token` and it goes along.

## Snaps

A Snap is a photo or a video (up to 30 seconds) taken with the phone's own camera from the app's **+** menu (Post, Reel, Buzz (anonymous), **Snap**) and sent straight into the direct chats of the people you pick, each of whom can open it **once**. The camera opens over whatever is on screen; what it takes fills the screen on black (a photo over a blurred copy of itself) with close and "take another" at the top and the Aurora **Send To** at the bottom. Send To rises as a sheet with your direct chats (the most recent first) and your friends (people you follow who follow you back), and a search over them; pick up to 50 and the round send button shows the upload going up, then the paper plane flies off and a tick lands. Each person gets one message in your direct chat with them (the chat is made when there is none), the inbox reads "Sent a Snap", and a **snap** notification says "Sent you a Snap" (a muted chat stays quiet). A chat never shows a Snap's picture: it is a bubble at the Snap's own shape (the app draws it like a sent photo, the same size) showing only a tiny preview in its own colours (made on the phone when it is taken, from the photo or the video's first frame), softly visible under a light pane of frosted glass (colours and vague shapes, drifting slowly while the Snap waits to be opened, never a detail: the preview is 32 pixels on its long side), with "Tap to view" for its recipient and "Delivered" for its sender; tapping opens it full screen once (a photo until you tap, swipe it down or close it; a video plays through once with a bar along the top), and from then on both see "Opened" over the same blurred preview (in the app at seven tenths of the size): since migration 32 opening it leaves the preview on the message, while a Snap that goes unopened (it expires, or its sender's account goes) still loses it at once (migration 29). A Snap nobody opened within 31 days expires and both see "Expired". Under every Snap both sides see what happened to it, Snapchat style, with the time: delivered, opened, a screenshot or a screen recording (the sender is told at once with a `snap_activity` notification), all as the same quiet grey note, never a warning, deleted (the sender can take a waiting Snap back), expired; a tap opens the whole story, which stays after the Snap is over (`messages.snap.activity`, migration 33). The sender is never told more than the viewing phone can detect: an iPhone reports screenshots and blacks out recordings, an Android phone blocks both, and anything else reports that it can detect nothing. The website shows the same cards and says to open the app to view one.

The database enforces all of it (migration 28, `supabase/migrations/20261020120000_snaps.sql`). The files live in a private `snaps` bucket that no client can list, replace or delete: the sender uploads into their own folder, and a recipient can read a file only from opening it until they close it, two minutes at most (`open_snap()` / `close_snap()`), never after it expired and never twice; the app loads it through Storage's signed-in download with the viewer's own session, so every request is checked against that and no link outlives the view. The `snaps`, `snap_recipients` and `snap_purges` tables have no policies and no grants, and `messages.snap` is written only by `send_snap()` and `open_snap()` (a trigger refuses it from the API). `send_snap()` takes only friends and people you already have a direct chat with, nobody blocked either way. Every 10 minutes `purge_snaps()` (pg_cron) forgets every Snap that everyone has opened (10 minutes on), every Snap that expired and every file uploaded but never sent (an hour on), and deletes the files through the Storage API with pg_net, using the project URL and service key that `npm run db:setup` keeps in Vault; a file is checked off only once Storage no longer has it, and a chat whose Snap went unopened (it expired, or its sender's account was deleted) is told at once. The moment the last person a Snap went to closes it, `close_snap()` deletes its file itself (migration 30) rather than waiting for the purge. One thing the database cannot close: Supabase's CDN keeps serving a file it has handed out to the same person, under any of their sessions, for about a minute after the file is deleted (and until then for as long as it exists, whatever the policies say by now); nobody else can get it that way (the CDN checks who is asking; this was measured live on 2026-10-23). So with a tampered app the recipient who just watched a Snap could fetch the same bytes once more for up to a minute, and no one else ever can. The app keeps a viewed photo in memory only, never on disk.

## Calls

**Paused and hidden for the launch** (since 2026-11-02, to hold down operating costs; at first because no iPhone build could carry calls without an Apple Developer Program membership). Nothing of calls shows in the app: no Audio call or Video call in a direct or group chat's bar (Info stands alone), no Join banner, no ring and no incoming-call screen, and a link to the call screen opens Messages; Android gets no Calls notification channel. A call made before the pause keeps its row in the chat as history that a tap no longer calls back (long press still offers the message's actions), as the website shows calls. Nothing is written to the database and no ring is listened for (`CALLS_PAUSED` in `apps/mobile/src/lib/calls.ts`). Everything below stays in place, deployed and tested (the screens, the database and the call records, the `livekit-token` function and its LiveKit secrets, the native modules and their config); migration 66 (`20261118000000_calls_paused.sql`, first written as 64; on production since 2026-11-05) makes the database refuse as well: `guard_calls_paused()`, before insert on `calls`, refuses every new call whoever asks, and the calls still open when it ran were ended (a ring missed, a call in progress completed), while `start_call()` and its grants stay unchanged. Calls come back, when the owner decides, with 66's rollback and a build bundled with `EXPO_PUBLIC_CALLS_ENABLED=1`. The rest of the app runs in Expo Go.

Audio and video calls, FaceTime style, in every chat: a direct chat rings one person, a group (a class group too) rings everyone in it, and anyone can join a call that is going on. The chat's top bar has **Audio call** and **Video call** beside Info; a call opens on its own dark stage with the other person's video (or their photo) filling the screen and your own camera in a small window, a grid for a group (the people it is still ringing faded, "ringing" under their names), their name and the call's standing at the top ("Calling…", "Connecting…", the running time) and a glass bar of controls along the bottom: mute, speaker, camera on and off, flip camera, the people in the call (a group), and the red End button. The caller hears a ringback; the phone being called rings and buzzes (respecting the silent switch) and shows a full-screen incoming call with the caller's photo and Decline / Accept over whatever is on screen; a ring that nobody answers within 45 seconds stops on its own and the call is missed. Every call is a row in the chat, the same on both sides and on the website, that follows the call live and reads, once it is over, "Audio call · 3:24", "No answer" (for the caller), "Missed video call" (for whoever did not pick up, in red, with a `call` notification), "Video call declined"; a tap on it calls back, or joins the call if it is still going on, and a glass pill under the chat's bar offers to **Join** a call going on in the chat that you are not in. Leaving the call screen in any way hangs up; when everyone else has left, yours ends too.

The database keeps every call and who stands where in it (migration 35, `supabase/migrations/20261028000000_calls.sql`): the `calls` and `call_participants` tables, readable only by the chat's members, written only through `start_call()`, `answer_call()`, `decline_call()` and `leave_call()` (`get_call()` and `current_call()` read them with the participants' names and photos); `messages.call`, the call's row in the chat, is written only by those functions (a trigger refuses it from the API) and updated as the call goes on, so the chats and the inbox preview follow it live over the existing realtime channel; a ring that was never answered is closed as missed by the next call anyone makes (`expire_stale_calls()`, 60 seconds on), and an active call left hanging is closed after 6 hours; the call's own message sends no "new message" notification, and only a missed call sends one (`call`, deduplicated per call). `supabase/tests/calls.test.mjs` runs all of it in PGlite (ringing, answering, declining, cancelling, the ring running out, a group where some decline and some join late, strangers and the API refused, the row's text on both sides); `packages/shared/tests/calls.test.mjs` the row's wording.

The sound and picture travel over **LiveKit** (WebRTC, end-to-end over DTLS-SRTP), one room per call named by the call's id. The `livekit-token` Edge Function (`supabase/functions/livekit-token/index.ts`) checks the caller's session, asks the database with `get_call()` that they are in the call (state `joined`) and mints a two-hour token for that room alone; without a token nobody connects, so the chat's membership rules are the call's. To set it up: make a LiveKit Cloud project (free tier at cloud.livekit.io; or run a LiveKit server), then `npx -y supabase@latest secrets set --project-ref dskbzoqreandwwpxiplh LIVEKIT_URL=wss://… LIVEKIT_API_KEY=… LIVEKIT_API_SECRET=…` with `SUPABASE_ACCESS_TOKEN` set (the function itself is deployed with `npx -y supabase@latest functions deploy livekit-token --project-ref dskbzoqreandwwpxiplh`, no Docker needed; the Dashboard's Edge Functions page takes the same file). Until the secrets are set the function answers "Calls aren't set up on the server yet." and the call screen says so. `SUPABASE_ACCESS_TOKEN=sbp_… node apps/mobile/e2e/call-lifecycle.mjs` runs the whole signalling lifecycle against the live project with throwaway accounts, asks the function to check its key pair against LiveKit (`{"check": true}` answers whether LiveKit accepted a server token, never a secret) and reports whether a call token can be minted, leaving nothing behind. The apps' media module (`@livekit/react-native`, `@livekit/react-native-webrtc`, with their Expo config plugins in `app.json`: microphone and camera permission texts, background audio, Android's communication audio mode and Bluetooth permissions; the camera text is written twice, as `ios.infoPlist.NSCameraUsageDescription` and as expo-image-picker's `cameraPermission`, and the plugin's is the one iOS shows, so the two stay the same: video calls, taking photos and recording videos) is compiled only into the app's own builds, never into Expo Go: in Expo Go calls still ring, answer and show their rows, but no sound or picture flows, and the call screen says the build cannot carry calls. Ringing reaches a phone over realtime while the app is open (and any ring still waiting is picked up when the app comes back to the front, within the 45 seconds); a phone whose app is in the background or closed is rung by a push (migration 36: `start_call()` sends "Incoming video call · Maya is calling" to everyone it rings, with the app's own ring sound on the Calls channel, dropped unseen once the 45 seconds are over), and tapping it opens the incoming call in the app if it is still ringing. That is a notification, not a system call screen: the full-screen native ring of a locked phone (iOS CallKit with PushKit, Android's full-screen intent) is not built, and would need an Apple Developer account's VoIP certificate. In a call, an iPhone keeps the sound going in the background (`UIBackgroundModes: audio`) and pauses the camera, as every app's does; an Android phone keeps it only as long as the system lets a backgrounded app use the microphone (newer versions cut it after a while without a foreground service, which is not built either). A refused microphone or camera does not end the call: the screen says to allow it in Settings.

## Home feed

Home has three tabs in TikTok's layout. On the website, left to right: **Orbit | Buzz | Reels**; in the app, **Orbit | Buzz**, where Orbit carries the reels as well and the campus's stories are a tray of rings at the top of Orbit's feed that scrolls away with it (Instagram's way) (`apps/mobile/src/lib/home-tabs.ts` holds the app's row; the website knows nothing of a stories page). Posts is a section without a tab anywhere (`HIDDEN_HOME_SECTIONS`): its feed, its `/?tab=posts` address and every post feature stay, and Orbit keeps blending posts (and reels) in. They are swipeable: in the app the three pages sit side by side in a pager, and on the website a sideways touch swipe across the section body moves to the neighbouring tab (touch screens only; a multi-photo carousel keeps its own swipes). In the app Orbit is a feed of cards (each the Instagram-style post, words-only posts included), and a tap on a post's photo or video opens it full screen in the viewer (since 2026-11-24, the owner's request; from 2026-11-21 to 11-24 Orbit was those full-screen pages itself): one post to a page, edge to edge, swiped up for the next, each page drawn by `ReelItem`, so a post's photos swipe sideways with dots at the bottom, its video plays with its sound on, the rail (like, comments, save, share, "…") runs up the right and the name and expandable caption sit at the bottom left, over black wherever the picture does not reach; every photo and video stays between the top of the screen and the top edge of the bottom bar, whole, never cropped or stretched (since 2026-11-22). The app's floating top bar over the feed is one row: the three labels along its left, highlighted like X (at medium weight, never bold, the active one told by its colour, over a short rounded underline (60% of its width) sliding with the finger; the row sits a little higher than the status bar's gap alone would put it (1.2% of the screen's height), and its compass, bell and magnifier are bold (2026-11-22, the owner's brief)), and at its right the compass (Explore), the Notifications bell (its badge counts the unread) and the magnifier (search). Your photo and its menu are not there: Profile is the last tab of the bottom bar. Moving between sections, by tap or swipe, plays no haptic. Under the labels sits a Campus | Global toggle, a small segmented pill whose thumb slides to the choice: Campus is your own university, Global every university (Following joins it only while Posts has a tab: it keeps Posts to the people you follow and moves to Posts); the row is not drawn for someone without a university. For now the toggle is hidden everywhere, under the labels and in the full-screen viewer (`SCOPE_TOGGLE_SHOWN` in `apps/mobile/src/lib/home-scope.ts` is `false`): the bar is just its one row and every feed stays on your own campus; the toggle's code is all kept, and setting the flag back to `true` brings it back. The bottom bar reads Home, Explore, Messages, Events, Profile on the website; the app's bar is icons only, Instagram's way: Home, Events, Create, Messages, Profile, with Create in the middle opening the camera (Buzz keeps its pen, the menu on Profile its Upload), and Explore and search are the compass and the magnifier beside the bell in Home's top bar. Home's top bar has no "+". The bar scrolls like Instagram's: it slides up out of the way as the page on screen scrolls down and back the moment the page scrolls up, however far down it is (a swipe or a tap between pages brings it back too; Orbit's card feed and Buzz both move it). Explore's Housing | Roommate | Marketplace row and the pills under it (the Marketplace's categories among them) do the same under its fixed top bar. The bottom bar floats over the content as a rounded glass pill (real liquid glass on iOS 26, a translucent fill elsewhere), and every tab keeps room clear under it; while a page of Home (Orbit or Buzz) or Events scrolls on it collapses like Reddit's to a circle holding that tab's icon, the other tabs fading, the "+" becoming the same circle opposite it, and it returns whole as soon as the page scrolls back (`apps/mobile/src/lib/tab-bar-collapse.ts`). The campus and the Following choice live only in that menu (`apps/mobile/src/lib/home-scope.ts`, shared by Orbit, Buzz, Posts and Reels): the pages have no filter chips of their own. Orbit is the landing tab and keeps the clean `/` address, the others live at `/?tab=buzz`, `/?tab=posts` and `/?tab=reels`. The order and the addresses come from `HOME_SECTIONS` and `homeSectionHref` in `packages/shared/src/constants.ts`, so the website and the app always agree.

| Tab | What it shows |
| --- | --- |
| For you | Posts and reels blended into one feed; anonymous Buzz threads are never part of it, they live only on the Buzz tab. `blendForYou` in `packages/shared/src/for-you.ts` spreads the reels between the posts in a fixed pattern (post, post, reel, post, post, post, reel, post), each kind keeping its own order (newest first), so a page looks the same on every device and every reload. Each kind is paged on its own (`FOR_YOU_PAGE`: 6 posts and 2 reels per page), so page two never repeats page one; a kind that runs short is skipped and the other fills in. Works signed out |
| Buzz | Anonymous threads (Buzz v2, migration 42): per-thread emoji aliases ("☄️ Anon Comet"), never a name, photo or user id; Campus and Global feeds, Hot / New / Top, search, votes, polls, photos or one video, an optional category, and in the app a Reddit-style reply tree, a top reply on feed cards and one thread per day's prompt (migrations 51 to 54). The `buzz_*` tables cannot be read through the API at all; only the `buzz_v2_*` database functions decide what leaves the database, and every write goes through the website's moderated API. Buzz is students' own: the database refuses a business account at every Buzz function and server write (`buzz_v2_account_ok()`, migration 83). See README §"Buzz (anonymous)" |
| Posts | Photo-first rows (in the app a post, on Orbit and on its own page, has its picture laid out as Instagram's Home feed lays one out since 2026-11-24: avatar, name and "<campus> · Oct 2" up top, the title and the words under them (since 2026-11-25), folded to two lines with "… more" at the end of the second (Instagram's; "less" once open), then the photo or video edge to edge, keeping its shape between 3:4 and 1.91:1 and cropped to that when taller or wider (a reel shows at 3:4 here and whole in the full-screen viewer; every slide of a carousel fills the first one's frame), heart / comment / share / bookmark (a carousel's position at the bottom of the picture: a white pill for the photo showing, dots for the rest, since 2026-11-25), "Liked by …". A roommate post and a Marketplace item keep the words first, then the photo in a rounded frame inset from the screen edges, and an apartment its YouTube-style card; their descriptions fold to two lines with "… more" too; no card box anywhere) with swipeable carousels, heart / comment / share / bookmark (the heart pops when tapped and a double tap on the photo likes with a big heart burst; in the app the like also buzzes the phone through `expo-haptics`), "Liked by …", a caption with hashtags, the newest comment and, behind the comment icon, the thread itself, TikTok style: "N comments" with a Top / Newest sort, a heart with its count on every comment (a dislike stays private), Reply, replies folded behind "View N replies", and a hold on a comment for Reply / Report / Block / Delete |
| Reels | Vertical full-screen video (reels and apartment video tours), one at a time, autoplay with a shared sound button on the website, with the sound always on and no sound button in the app; in the app a video plays at 1× and at 2× only while it is pressed and held, and a thin timeline under the words drags to fast-forward or rewind (a post's photos in the full-screen viewer pinch and double tap to zoom instead, Photos style); the heart in the side rail and a double tap on the video like it with the same heart burst (and buzz in the app), the comment icon opens the same thread in a drawer |

Checks for the Home feed:

| Check | How |
| --- | --- |
| The For you blend, the Home and Housing tab order and addresses, the snapshot a shared post carries into a chat (`packages/shared/tests/share.test.mjs`) and the profile helpers (`packages/shared/tests/profile.test.mjs`: semesters and classes grouped by term, class codes and usernames checked like the database checks them, the who-can-see wording, which follower list a viewer gets and its wording, grid squares) and calls (`packages/shared/tests/calls.test.mjs`: the call read from a message, durations, the inbox preview and the row's text on each side) and activity status (`packages/shared/tests/activity.test.mjs`: "Active 1 min ago" to "Active 2 days ago", "yesterday" by the calendar (also the nights the clocks change), never "0 min", a few minutes of clock skew, nothing before presence is known or without anything to show, "Active now" only with a recent stamp (and with no time for someone who has not written to you); the presence store on its private channel, with its readiness, appearing only while a fresh stamp is in, the grace before a tab stops appearing and leaving at once on a phone, coming back (no re-appearing after a hide made elsewhere), Realtime's presence-call limit, the minute heartbeat and block list, a status hidden on another device, a refused join, a session that ended and one only being renewed, rejoining after a close, a dropped connection short or long, people blocked either way; `activity_status` asked in batches of 100) (unit tests, no network, Node 22.18+) | `npm run test:shared` |
| Migrations, row-level security, the `buzz_*` functions, following (`supabase/tests/follows.test.mjs`: the `follows` policies, `follow_stats`, `following_posts`, the follow notification, blocking, account deletion) and comment threads (`supabase/tests/comment-threads.test.mjs`: replies and their parent checks, `post_comment_vote()` and the score, the reply notification, deletion with its replies, blocking) and comment likes (`supabase/tests/comment-likes.test.mjs`: the hearts count only the likes, a dislike stays private, the counts belong to the server) and shared posts (`supabase/tests/shared-posts.test.mjs`: friends are mutual follows minus blocks, a share without words, the "Sent a post" / "Sent a reel" previews and notifications, plain messages unchanged) and the profile page (`supabase/tests/profile-page.test.mjs`: usernames, the who-can-see settings and their defaults, classes per semester, the Saved and Liked lists behind those settings with like counts unchanged, blocking, profile numbers, view counts, at most three pins) and private follower lists (`supabase/tests/private-follow-lists.test.mjs`: a follow readable only by the two people in it, the owner reading all of theirs, `follow_stats` giving every viewer the same totals whoever they have blocked (zeros only across a block with that profile), mutual friends (exactly the friends both have, by name; nothing signed out, on your own profile or across a block), `are_friends()` closed to the API while friends-only sections still open, and `list_friends`, `following_posts`, following, its notification and blocking unchanged) and activity status (`supabase/tests/activity-status.test.mjs`: `user_activity` closed to the API signed in and out, heartbeats that stamp only people who show their status (`touch_presence` from old builds too) and leave no trace on `profiles`, not even a lock, `profiles`' and `notifications`' system columns closed to the API (an anonymous Buzz reply can no longer be matched to its author or dated), the grant following whatever columns each table has, hiding deleting the time and stopping "Delivered", showing it again only through `set_show_active_status()` (a stale save cannot), `mark_conversation_read()` moving only for something new (a message sent dated ahead is dated when it was sent, so it cannot keep "Seen" or "Delivered" moving), chat members changing only their receipts and a group's name (even with no filter), a scheduled notification out of reach of filterless updates and deletes, `activity_status()` rule by rule (hide yours and you see nobody's, someone hiding theirs, blocked either way, no shared chat, an empty chat or a group nobody wrote in giving "recent" with no time, what a group said before you joined, leaving a group, cut to the minute, recent, 100 ids at most, refused signed out), `blocked_either_way_ids()`, `profiles.last_seen_at` emptied for good, and the presence policies against a stand-in realtime schema) and Snaps (`supabase/tests/snaps.test.mjs`: the private bucket and its upload rules, who a Snap can go to, every check in `send_snap()`, one message, preview and notification per person and none in a muted chat, the one view with its two minutes and `close_snap()`, expiry, blocking, a sender's account going, and `purge_snaps()` against stand-ins for pg_net and Vault) and calls (`supabase/tests/calls.test.mjs`, see [Calls](#calls)) and push (`supabase/tests/push.test.mjs`: every notification pushed once per device, the ring push with its channel, sound and 45-second life, a muted chat quiet, no tokens no request, the Vault access token, the API refused), offline in PGlite | `npm run db:test` |
| The website's Home and Housing on a desktop and a phone viewport, the top bar and the phone bottom bar, swipes, following (the Follow button on a profile, Maya's Followers and Following numbers opening your mutual friends instead of her lists, a log-in prompt there signed out, your own Followers and Following lists, Posts → Following) and the comment thread under a post (heart a comment and clear it, reply, the "N comments" header and its sort menu, delete the reply from its options menu) and sharing a post with a friend (the Share dialog offers Leo, whom the seed makes a friend, and not Maya; pick him, add a note, Send, then the card and the note in your chat with him) included, plus the carousel dots sitting above the heart / comment / share row, and the profile page (signed out: Maya's Following · Followers · Likes, @username, tabs, grid, no classes card above the tabs, CS 3358 on her Classes tab, her apartment on her Listings tab and her locked Saved tab; signed in: your own profile, and its Saved setting set to Everyone, seen from a signed-out visitor, and back to Only me) (Playwright) | seed data with `SUPABASE_ACCESS_TOKEN=sbp_… node apps/mobile/e2e/sim-seed.mjs`, start the site (`npm run dev -w web -- -p 3060`), then `BASE=http://localhost:3060 node apps/web/e2e/home-feed.mjs` (add `PLAYWRIGHT_CHANNEL=chrome` to use the installed Chrome instead of downloading Playwright's browser) |
| The app in the iOS Simulator (Maestro; `01-signed-in.yaml` also tours your own profile: Leo among your Followers, adds and removes a class, the Saved line, and on Maya's profile the empty Mutual friends list behind her Followers number and her Classes and Listings tabs) | the flows in `apps/mobile/e2e/flows/`: `e2e/run.sh e2e/flows/00-signed-out.yaml` from `apps/mobile`, with the same seeded data (see `apps/mobile/README.md`) |

## Housing

Housing is one main tab, labelled **Explore** in the bar with a compass icon, with two halves, left to right: **Housing | Roommate** (apartments and roommates), and the **Marketplace** as a third page right after them (its grid, hearts, category pills, search and "Sell an item" moved in unchanged). Like the Home tabs they are slidable: in the app the three feeds sit side by side in a pager under the tab's own bar, laid out like the inbox's ("Find", the labels with the sliding underline, the inbox's search box searching the page on screen with a round filter button beside it (a sheet of the page's own filters: sort, bedrooms, rent, distance from campus, furnished, pets and video tours for rooms; budget, who the post is open to, distance and video for roommate posts; sort, condition and price for items), then the pills: All, All | Has a room | Looking for a room, or All and the item categories) (tap a label or swipe; no haptic, like Home's), and on the website a sticky Housing | Roommate | Marketplace bar sits under the navbar and a sideways touch swipe across the page moves to the neighbouring section (touch screens only; the photo rail, the map and a multi-photo carousel keep their own swipes). Housing is the landing half. The website keeps the `/apartments`, `/roommates` and `/marketplace` addresses, so listing links, filters and the `?university=` query are unchanged; the Explore tab in the navbar links to `/apartments` and stays highlighted on both. In the app the floating "+" follows the visible half: "List an apartment" on Apartments, "Create roommate post" on Roommates, "Sell an item" on Marketplace. The order and the addresses come from `HOUSING_SECTIONS`, `DEFAULT_HOUSING_SECTION` and `housingSectionHref` in `packages/shared/src/constants.ts`, so the website and the app always agree.

## Events

Events is the website's fourth tab and, in the app, the calendar beside the magnifier in Home's top bar (a screen with Back, above the tabs). It shows the campus's events in one place and lets people save them, share
them, register and follow the organizations behind them. Three pages sit under the title, **For you | Official | Unofficial** (until migration 82, For you | All events), with the
inbox's search box and one row of pills under them: the date pills (Upcoming, Today, This week, Weekend) and the category
pills (Academic, Career, Social, Sports, Music, Arts, Tech, Wellness, Cultural, Service, Faith, Other). Every time is shown on
the campus's own clock (`universities.timezone`).

**Where events come from.** Two sources only, so nobody can fill a campus's calendar on their own:

- **The university's calendars.** Staff add ICS or RSS feeds in the console (`/admin/events`, admins add and change feeds,
  every staff member can press Sync now). The website syncs them (`apps/web/src/lib/events-server/sync.ts`, called by
  `/api/events/sync` from Vercel Cron, daily on the Hobby plan, and by the console): it reads the calendar
  (`packages/shared/src/events/ics.ts`, `rss.ts`: folded lines, local and UTC times, all-day events, weekly and monthly
  rules, overrides, cancellations), plans the difference against what the database has (`events/sync.ts`: new rows,
  changed columns, future events the feed dropped marked cancelled, never deleted), skips an event another feed or an
  organization already lists (same title at the same moment on the same campus), guesses a category from the calendar's
  own words, and writes with the service role. A feed's event a staff member hid stays hidden through later syncs.
- **Organizations.** Any student can create a club, student organization or department and becomes its owner; owners
  add editors and other owners. Members publish and manage its events in the app. Until staff verify the organization
  (the console's Organizations section), its events are `pending`: its members see them, nobody else does. Verifying
  publishes them; unverifying or hiding the organization takes them back.

**What people do.** Save (the bookmark; `/events/saved`), share (the native share sheet with the website's address),
open the registration link, follow an organization, pick interests. Each of those feeds the ranking below. Opens,
registration taps and shares are counted once a day per person (`record_event_click()`); only the counts leave the
database, and a student reads only their own rows.

**For you.** One formula in code (`rankEvents`, `packages/shared/src/events.ts`), the same in the app and on the website,
deterministic: a picked interest (+3), the categories the person keeps saving and opening (up to +2.5), a followed
organization (+4), how soon it is (+3 tonight, half of that in a week), how many others saved or opened it, a picture, a
verified organization; a cancellation counts against. Among the first five rows one organization does not take a third
row in a row while something else scores within a point. The pills always apply on top. (Signed out, before
migration 79, time and popularity alone; since 79 nobody signed out reaches Events.) **What it ranks** (since
2026-12-17; official events only before): every upcoming event of the campus the reader may see, a student's own
included. `listForYouEvents` asks for the 200 soonest official events and, on its own, for up to 200 of what
organizations and students posted: one list by time filled up with the calendars' events of the coming days, so an
organization's event a few weeks out never reached the ranking, not even for its followers. `forYouEvents` ranks the
two together and keeps the 200 best, which is as many as a page's likes, comments and Going are read for.

**Upcoming, and a new event.** A list holds what is not over: an event with an end until it ends; one without for two
hours from its start, an all-day one for its day (`eventEndMs`). The lists' query asks the database for exactly that
(`listEvents`, with `unendedEventStarts`); until 2026-12-17 it asked only for events starting later or ending later,
so an event without an end left every list the moment it started while its own page said "Happening now", and an
all-day event posted for today without an end was never listed. The website's pages are server-rendered and its
actions revalidate `/events`, so a new event is there on the next visit. The app's three lists stay mounted under the
screens that write an event: the form and an event's own page tell them (`apps/mobile/src/lib/events-changed.ts`) and
they read their first page again at once; before, a list read the database when it first opened and on a pull, so a
new event was in none of them until the app was restarted.

**Staff.** `/admin/events` in the Trust & Safety console: the counts, the feeds (status of the last sync, its error, Sync
now, add, edit, delete), the organizations (verify, unverify, hide, restore, with a note) and the events (hide, cancel,
restore, with filters). Every change is an `audit_log` row (`organization.verify`, `event.hidden`, `event_feed.create` …)
written in the same transaction by the `events_console_*` functions, which answer non-staff "not found" and need
two-factor sign-in like the rest of the console.

**Multi-campus.** Every event, feed and organization belongs to a university; every university has a time zone; the
Events shows the signed-in student's campus. A new campus is a seed row with its zone.

### Organization accounts and students' events (migration 82; on production since 2026-12-17)

**Two ways to sign up.** Sign-up has a Student | Organization choice (`/signup?as=organization`; the app's sign-up
screen). An organization (a club, a student organization, a department or the university) gives its name, type,
campus, an official email (any address, Gmail and Outlook included), a password, and optionally a website, phone,
location, about text and services; and the UniBuzz username of its **account owner**, who must already have a verified
student or staff account. The form's values travel as the account's metadata (`organizationSignUpMetadata`), from which
the database's sign-up trigger makes a `profiles` row with `role = 'organization'` and an `organizations` row whose
`account_id` is that profile. Hours (the business hours format) are added after signing in. That one-page form is the
website's; the app asks the same things in steps:

**In the app, six steps** (PR #162, released 2026-12-18; `ORGANIZATION_STEPS` in
`packages/shared/src/organization-signup.ts`, the screens in `apps/mobile/src/components/organization/`). Signed out
(`signup/start.tsx`): 1, the name and kind, and the campus when there are several; 2, the sign-in email and password,
where the account is made (`signUpOrganization`: the name, kind and campus as metadata and **no owner**, so nobody is
asked yet), then the emailed code. Signed in, in place of the tabs (`organization-closed.tsx`, `signup/flow.tsx`): 3,
the account owner; 4, profile details (about, services as chips, website, public contact email, phone, location); 5,
photo and hours; 6, review and submit. Each step is kept as it is left: the signed-out answers on the device
(`organization-signup-draft.ts`, never the password), the owner picked and the step reached in the account's own Auth
metadata (`organization_owner`, `organization_step`; `saveOrganizationProgress`), the details, photo and hours in the
organization's row (`organization_account_save`). **Submit names the owner** (`organization_account_set_owner`), which
is what asks them: `organizationSubmitted()` is `owner_status` in invited, accepted or declined, and from then on the
closed account sees the pending screen alone (`organization-pending.tsx`: what it waits for, Check again, Edit
details, Log out), with the editing forms a tap away at `/organization`.
The owner is found by a live search (`owner-picker.tsx`; migration 87's `organization_owner_search()`: owner-eligible
people of the organization's own campus, and a member of staff from elsewhere only by their whole username; name,
@username and photo, two characters or more, six a search, thirty searches an hour and a hundred a day; their photos
open to the account only for people a search handed it that day, its owner and the person it asked to become its owner; live on
production since 2026-12-18). On a project without 87 the picker takes the exact username instead. Hours are edited in a sheet (`hours-editor.tsx`, the helpers
in `packages/shared/src/business-hours.ts`). The picture is uploaded by the account itself to
`uploads/organizations/<its id>/` before it is approved, which migration 88 allows (that folder alone, twenty files
while the account is closed; live on production since 2026-12-18); on a project without 88 the photo step says the upload was refused and the rest saves.
The sign-up starts the public contact email as the sign-in address (migration 82), and steps 2 and 6 say so
(`contactEmailLine()`); step 4 changes or empties it.

**Opening the account.** The named owner is told only once the address is confirmed and the account signs in
(`organization_account_open()`), and accepts or declines on the organization's page (`organization_owner_respond`).
Staff verify the organization in the console after that; the database refuses to verify one whose owner has not
accepted. Until both happened the account is closed: the website sends it to `/organization` and the app shows the
steps above until it has submitted, then its pending screen, instead of the tabs, its profile and its
organization show to itself, its owner and staff only, and the database refuses it the student side. An owner who
steps down unverifies the organization (its events wait) until another accepts and staff approve again.

**What a closed account posted goes with its profile.** An account that was open and is closed again (its owner
stepped down, staff unverified or hid its organization) keeps its rows, but students stop reading them: its posts,
Reels, Stories and comments are read only where its profile is (`organization_author_visible()`, a restrictive read
policy on `feed_posts`, `post_comments` and `stories`), and so are its name under a post as "Liked by" and the parts
of its profile (`can_view_profile_section()`). The person it named and staff still read them, as they read the
profile; everything returns when the account opens again. Hidden, it takes nothing new either: a like, a comment, a
reply, a vote, a save, a view, a report, a card of it sent into a chat or a follow of the account, from anyone who
may not read it, is refused as the row is written (`block_hidden_organization_writes()`, a trigger on `post_likes`,
`post_comments`, `post_comment_votes`, `saved_listings`, `post_views`, `story_likes`, `story_views`, `reports`,
`follows` and `messages`), which is what a screen opened before the closing meets; taking something back still works. The feed's and the comments' queries ask for the author as
a condition of the row (`FEED_POST_SELECT` and `COMMENT_SELECT`, `!inner`), so a screen is never handed a post or a
comment with nobody on it. Not hidden: a post's like count still includes the closed account's like, and a
notification already delivered keeps the words it was written with.

**Screens that were already open.** Both rules act on the next query or the next tap; a feed drawn before the closing
would keep the card. So the database says when it happens: `organizations_announce_visibility()` (a trigger on
`organizations`) sends `{ account_id, owner_id, open }` once, on Realtime's private topic `organizations:visibility`,
whenever the answer to "verified, active, owner accepted" changes. Each app joins that topic once a session
(`watchOrganizationVisibility()` in `packages/shared`; `ContentAvailabilityWatch` in the website's layout,
`useOrganizationVisibilityWatch()` in the app's session) and keeps a record of what is gone (`contentAvailability`):
the account's posts, Reels, Stories, comments, profile and search results leave every open screen, with no request to
the database, and a post's own page, a Reel and a profile say "This post is no longer available" / "This account is
no longer available" in their place. An opening is announced the same way: what a screen still holds shows again, and
the next query brings the rest. Students and open organizations may listen (`organization_visibility_listener()`, a
select policy on `realtime.messages`); staff, a business, a closed organization and a signed-out client may not, and
nobody may send; the account itself and its owner ignore an announcement about their own account. Nothing polls. A
screen that missed the announcement (the app was asleep, the socket was down: announcements are not replayed) learns
from the refusal instead: the write rule's error carries `hint = 'content_unavailable'`, which `isContentUnavailable()`
reads (with Trust & Safety's `not_found` for a report), and the like, comment, vote, save, follow, report, Story like
or reply, or chat card answers "This post is no longer available. It was removed, or the account that posted it is
closed. Nothing was sent." (`refusedNotice()`; an alert in the app, a bar at the foot of the page on the website) and
the post leaves. The hint means the account is closed, so that screen drops all of the account's content; a report's
`not_found` drops the one post. A first chat with a closed account is refused with the same hint
(`conversation_members_skip_organization()`: the sentence a missing account gets, "User not found", kept), so the
Message button on a profile, a post or a Reel says "This account is no longer available … Nothing was sent." and a
first reply to its Story says the Story is no longer available (`sendStoryReply()` keeps the hint). Known and left: a card of its post already in a chat is drawn "Post no longer
available" only on a screen that knows (a chat opened later draws the stored snapshot; its tap opens "no longer
available"), and staff, who still read the content, keep it on their screens.

**Staff, in the Master Admin Portal.** Content → Organizations (`apps/admin/src/app/(admin)/organizations/page.tsx`)
lists every organization a member of staff may act on (all of them, or their campuses'), by standing (All, Awaiting
verification, Verified, Hidden) and by name, with Verify or Unverify and Hide or Restore on each row
(`OrganizationRow`, `OrganizationReview`); Support keeps its short list of the ones asking to be verified. The page
asks for the `content.view` permission and the second factor like every page there, the buttons go through
`events_console_set_organization()`, which checks both again in the database, keeps a campus admin to their campuses
and writes the audit log with the note typed beside the button. Hide and Unverify ask first when the account is open
to students, since its content leaves the app at once.

**Finding a registration from Users.** An organization that signs up is an account among the people, and the people's
functions (`admin_users_list`, `admin_user_get`) say nothing of what it is, so the portal ties the two itself with
`events_console_organizations` (`apps/admin/src/lib/console/server.ts`): the Users page marks each account that is an
organization's own sign-in (`Organization`, and where its registration stands), counts the organizations not approved
yet in a notice and on the tab **Organization approvals** (both lead to `/organizations?show=awaiting`, which a campus
admin may open too), and an organization account's own page (`/users/<id>`) carries the same row and buttons as
Support and Organizations. The account is found by its profile's name, which is its organization's
(`organizations_sync_profile()`). A failed read of the organizations never fails a Users page: it is logged and the
marks are left out. **Whose move it is** is worded in one place, `organizationReviewStep()`
(`packages/shared/src/account-access.ts`), and drawn on every row that is not approved: staff decide ("Ready for your
decision") exactly when the database takes Verify, which for an organization with its own account is once its address
is confirmed and the owner it named has accepted; before that the row says who it waits for (the organization to
confirm its email or to name an owner, or the named person to accept) and the Verify button stays off.
`supabase/tests/organization-approvals.test.mjs` holds those words to the database at each stage. Known and left: an
account whose sign-up could not keep its details (a name already taken on the campus) has no organization yet, so it
shows among the people unmarked until it logs in and finishes them; marking it needs the role from
`admin_users_list`, a migration.

**What an open organization account is.** A student-side account with a student's profile layout, whose name, picture
and about are its organization's (edited in Organization details, kept in step by the database). Its profile adds a
panel: type, verified mark, "Run by" the owner, website, contact email, phone, location, hours and services. It has no
Explore (no tab, no listing in Create), no classes or course chats, no Buzz (no tab,
page or composer), and it does not start conversations or join groups: it
answers students who wrote first. It keeps follows, saved posts and Events, and Orbit as the next paragraph says.

**Kept out is said, not failed.** `accountAccess(role, orbit, academicRole)` in `packages/shared/src/account-access.ts` is the one
answer the website, the app and the staff views ask for what an account opens (Buzz, Explore, starting chats, Orbit,
events), and `ACCESS_NOTICES` beside it holds the words. An address the account may not open shows a notice, never
the screen's error state: the website sends it Home with the notice (`/?notice=buzz` or `explore`,
`refuseAccountWithoutBuzz()`, `refuseOrganizationAccount()`), the app draws `AccessNotice` in the screen's place (`useAccountAccess()`), and both
draw the database's "Buzz is for students." as that notice, without a retry, should it arrive anyway
(`isBuzzStudentsOnly`). `scripts/check-account-access.mjs`, run by `npm run typecheck` and `npm run check`, fails when
a screen stops asking.

**Orbit depends on the address the account is registered with** (`organization_orbit_ok()`, asked at each write).
Confirmed and at its own campus's domain, the organization posts and interacts on Orbit like a student: posts, Reels,
Stories, likes, comments. With any other address it reads Orbit and posts events, nothing else; likes and comments on
events still pass, since events are its own ground. `organization_account_open()` tells the account which
(`orbit`), the apps offer it nothing it cannot do (Create offers events alone; the app's create flow, the story
tray's "+" and an empty profile's "Create post" are not offered; Home says why, with the way to change the address),
a like or a comment on a post tells it why and sends nothing, and the database answers a
refused write with one sentence (`ORGANIZATION_ORBIT_READ_ONLY` in `packages/shared/src/business.ts` has the same
words). Staff see which it is beside the account's address, in the same words in the console and the Master Admin
Portal (`organizationOrbitLabel`).

**Changing the address** (the account page's "Sign-in email"; `requestEmailChange` and `confirmEmailChange` in
`packages/shared/src/queries/auth.ts`). The apps take only an address at the organization's own campus. Supabase Auth
emails a code to the new address and, where the project has "Secure email change" on (staging has, as of 2026-12-16),
another to the current one; `auth.users.email` changes only once every code asked for was entered, and the next write
on Orbit is then allowed with nothing to switch. **The project's "Change email address" template must print the code**
(`{{ .Token }}`): Supabase's default prints a link only (staging's did, 2026-12-16; production's was not read). The
code's length is the project's own setting (eight digits on staging). **A university address is kept**
(`organization_email_guard()`, a trigger on `auth.users`): once the account is registered with an address at its own
campus's domain, the database refuses a change to any other kind, whoever asks, the admin API included, and refuses it
already on the address Auth holds until its codes are entered (`auth.users.email_change`), so no code is sent. It may
still change to another address at the same campus. An account on an outside address is not held by the database (the
apps offer it a university address only). The database's owner lifts the rule for one transaction by setting
`app.organization_email` to `on`.

**The sign-in email is not the public contact email.** The first is the account's own (`auth.users.email`: it logs
in, receives the codes and decides Orbit); the second is `organizations.contact_email`, shown on the profile and
edited in Organization details as "Public contact email". Changing one leaves the other, and the "Sign-in email"
section says which address the profile shows (`contactEmailLine`). After a confirmed change, when the profile still
shows the address the account signed in with before (`contactEmailIsStale`), both apps offer to show the new one
there; nothing changes it unasked.

**Changing the owner** (migration 89, not live as of 2026-12-18; it replaces migration 82's two-person hand-over).
A request is started by the organization account (`organization_account_set_owner()` on an open organization) or by
the owner in place from their own account (`organization_transfer_start()`). It names another verified student or
staff member and takes **three confirmations, in this order**:

1. The owner in place approves from their own account, with their password typed again
   (`organization_transfer_approve()`; an owner who started the request approved by starting it). The apps sign in
   again with the account's own address (`confirmPasswordAgain()`), and `organization_recent_password()` reads the
   session's `amr` claim: a password, given in the last ten minutes.
2. The organization account confirms a code emailed to the address it is registered with.
   `organization_transfer_code_request()` counts the request (four a request, a minute apart) and only then do the
   apps ask Auth for its reauthentication email (`supabase.auth.reauthenticate()`);
   `organization_transfer_code_confirm()` checks what was typed against Auth's own record of that code (good for ten
   minutes, sent for a counted request), clears it when it is right, and counts a wrong one: the fifth ends the request.
3. The person asked accepts from their own account (`organization_transfer_accept()`) and must be a verified student
   or staff member in good standing at that moment (`organization_transfer_may_own()`); otherwise the request ends.

The request lives in `organization_handovers` (one row an organization, closed to the API);
`organization_handovers_mine()` lists it for its two people with the step it waits for and whether each can act, and
`organization_account_open()` gives the account the step, the time left and what is left of its codes and tries.
The account or either person cancels it (`organization_transfer_cancel()`). It ends by itself after 48 hours
(`organization_transfer_check()` on every step, and the pg_cron job `organization-transfers-sweep`). One request at a
time and one an hour (`organization_handover_asks`, closed to the API, apart from `organizations.owner_invited_at`,
the clock of the owner's first invitation); none for an organization that is not open; the account's address cannot
change while one waits (`organization_email_guard()`), and none starts while a change of address waits.
**An owner who cannot approve** (`organization_owner_cannot_approve()`: the account deleted, deactivated, or no longer
verified): a member of staff who may verify that organization approves step 1 in their place, with a reason of ten
characters or more kept on the request (`events_console_handover()`: the platform's staff, or a campus admin for
their campus; refused for an owner who can approve and for a request that names the member of staff), from the
website's console (Events, Organizations) or the Master Admin Portal (Support). Staff may end any request.
On acceptance, in one transaction, the new owner replaces the old one on the profile and every event, the previous
owner leaves the organization's people (and with that every right over its page and events), and its posts,
followers, events and editors stay; it stays verified. Every step is a row of `ts_audit`
(`organization.transfer_request`, `_owner_approve`, `_staff_approve`, `_code_request`, `_code_wrong`,
`_code_confirm`, `_accept_refused`, `_complete`, `_cancel`, `_expire`, `_void`), which the Master Admin Portal's
audit view reads, and the account and both people are told at each turn. The words every screen shows are in
`packages/shared/src/organization-transfer.ts`. The email is the project's "Reauthentication" template in Supabase
Auth: it must print the code (`{{ .Token }}`).

**The account after the change.** The acceptance also closes the organization's account, in the same transaction
(`organization_account_shut()`): its password is removed, Auth's sessions and second factors for it are deleted, the
phones registered for its notifications are forgotten, and a row in `organization_account_access` (closed to the API)
says so. From then on, for that account, a session counts only while `organization_session_shut()` is false: the
owner approved a password for it, the account's password is still that one (a SHA-256 fingerprint of Auth's hash is
kept, never a password), and the session typed that password itself after the approval (its `amr` claim). A token
that outlives its deleted session, a session from an emailed link or code, and a password nobody approved are all
closed: `student_side_ok()`, `block_business_social_writes()`, `organization_role()`, `organization_upload_ok()`,
the account's own functions and restrictive policies on its notifications, push tokens and files answer such a
session nothing, and a trigger on `organizations` and one on `auth.users` refuse its changes and its deletion.
The organization itself is untouched and stays public. **Opening it:** the new owner sets a new password for the
account (Forgot password, with its sign-in address); the account, in a session that typed that password after it
was set, asks for a code (`organization_account_code()`: eight digits, ten minutes, kept with that password's
fingerprint); the owner types the code on the organization's page in their own account, with their own password
typed again (`organization_account_approve()`; five wrong codes end the code); the account's password is typed once
more, and the session is the account. Every later change of the password closes it again until the owner approves
the new one, which is what keeps a reset through the organization's mailbox from opening anything. The account sees
a closed panel in place of everything else (website `components/organization/account-closed.tsx`, app
`components/organization/organization-shut.tsx`), the owner a card on the organization's page
(`organization_accounts_to_open()`); the audit log gains `organization.account_code`, `_code_wrong` and `_open`.
An organization that never changed its owner has no row and is as before. A browser whose session Auth ended goes
to `/auth/ended`, which forgets the session there and shows the login page (the proxy goes by the token, a page by
Auth: without it the two sent the browser in a circle until the token ran out).

**Events.** Three tabs: **For you** (ranked; official and students' events together since 2026-12-17, official only before), **Official** (the campus calendars and verified
organizations) and **Unofficial** (students' own). Any verified student may post an event of their own
(`events.source = 'student'`, `author_id`): it shows at once on their campus, at most five a day; an organization
account's event is its organization's. Every card and page says who posted it (`eventHost` in
`packages/shared/src/events.ts`): the organization and the person who runs its account, or the student. Events are
reported like posts (`'event'` in the report types) and a removed one is hidden; a student's event never stands in
for a calendar's in the feed sync. Organizations students made before keep working, their first owner shown as the
person who runs them.

## The sign-up flow (migration 84; on no project as of 2026-12-17)

Sign-up for students and professors is a short flow, the same on the website and in the app. Its steps, their order
and every word are in `packages/shared/src/onboarding.ts`; its reads and writes in
`packages/shared/src/queries/onboarding.ts`; the database's part is migration 84
(`supabase/migrations/20261218000000_signup_flow.sql`). Organizations and businesses keep their own forms.

| Step | Website | App | What it saves |
| --- | --- | --- | --- |
| 1. Role | `/signup` | `(auth)/signup.tsx` | nothing yet: student or professor travels with the account |
| 2. Account, then the code | `/signup?role=student\|professor` | the same screen | `auth.signUp` with `first_name`, `last_name`, `full_name`, `academic_role` as metadata; `handle_new_user()` makes the profile |
| 3. Academic | `/welcome/academic` | `welcome.tsx` | `profiles.program`, `graduation_year`, `start_year` (a professor: the department only) |
| 4. Courses | `/welcome/courses` | 〃 | `profile_classes` rows, through the Classes tab's own "Add a class" form; a section puts the person in its course chat |
| 5. Background | `/welcome/background` | 〃 | `profile_background` through `set_background()` |
| 6. Profile | `/welcome/profile` | 〃 | `profiles.avatar_url`, `bio` |
| People to follow | `/welcome/people` | 〃 | follows, as anywhere |
| Organizations to follow | `/welcome/organizations` | 〃 | `organization_follows`, then `finish_onboarding()` |

- **Required:** the role, a first and a last name, a university email and a password. Every step after the account
  has Skip, and "Finish later" on any of them closes the flow.
- **The university is never typed.** `universityForEmail()` matches the address's domain against `universities`
  (readable signed out) and the form shows "Your university: …"; the database attaches it (`university_for_email()`),
  and the `auth.users` trigger refuses a domain that is not listed, as before.
- **The code.** Where the project confirms addresses, `signUpMember()` answers `confirm` and the form asks for the code
  from the email; `confirmSignUp()` enters it (`verifyOtp`, type `email`), which confirms the address and signs the
  person in. "Send a new code" is `auth.resend`. **The project's "Confirm signup" email must print `{{ .Token }}`**
  (`node scripts/signup-code-email.mjs` reports it; `--apply` adds it above the link). The email's link still
  confirms by itself and lands on `/auth/callback?next=/welcome`. A project that does not confirm addresses signs the
  person in at once and the flow goes straight on.
- **Student or professor** is `profiles.academic_role`, a label and not a permission (`profiles.role` is `student`
  for both; the one thing it takes away is Buzz, below). The person may change it while the flow is open (`set_academic_role()`; the academic step offers it, for
  an account made with Google, which carries no form); afterwards only the database owner can. A professor reads
  "Professor (self-reported), Computer Science @ Texas State University" (`profileStudyLine()`): the role is the
  person's own word, nothing verifies it, and every place that names it to other people takes `PROFESSOR_LABEL`. The
  website's check mark on such a profile is labelled "Verified @domain email" (the confirmed address, the one thing
  that was checked). On posts, Reels and lists, whose rows carry the university's domain but not whether the member is
  a student or a professor, the check mark reads "Verified university email" for everyone (`VERIFIED_MARK_LABEL`),
  never "Verified student".
- **A professor has no Buzz** (migration 85, live since 2026-12-18 UTC). `buzz_v2_account_ok()`, which every
  Buzz function asks through `buzz_v2_me()`, `buzz_v2_viewer()` and `buzz_v2_assert_writer()`, refuses an account
  whose `academic_role` is professor, with Buzz's own "Buzz is for students."; everything else stays a professor's.
  `usesBuzz(role, academicRole)` and `accountAccess(role, orbit, academicRole)` are the screens' answer: no Buzz tab
  or swipe on Home, no "Buzz, anonymous" in Create, no BUZZ mode in the app's camera, no Buzz links in settings, and
  Buzz's own pages and screens give the notice (`buzzNoticeBody()`: what stays theirs, and that support changes a
  choice made by mistake). The professor is told at sign-up's first step and at the academic step, where the answer
  can still be switched. **What the rule is worth:** the label is the person's own word, so it keeps out everyone who
  says they teach and not a professor who signs up as a student; it follows the answer while the flow is open and
  cannot be switched once the flow is finished.
- **Open or finished.** `profiles.onboarded_at` is null while the flow is open: the website's `(app)` layout and the
  app's tabs layout then send the account to the flow. `finish_onboarding()` stamps it once, by "Finish later" or the
  last step. Only an account that came through the flow starts open (its metadata names a role, or it signed in with a
  provider); accounts that existed when 84 ran, and accounts made with the Admin API, start finished. The apps compare
  with `=== null`, so a database from before 84 (no such column) sends nobody anywhere.
- **What was skipped.** `onboarding_state()` lists the steps left empty (no major, or for a student no class year; no
  class in a term that has not ended; no hometown and no high school; no bio or no photo). `finishProfilePrompt()`
  turns that into Home's "Finish your profile" card with the first empty step to open; given the person's own
  profile, a step with two parts is asked for by its empty half alone ("a photo" for someone who wrote a bio); putting it away is remembered
  on the device for 14 days (`localStorage` on the website, AsyncStorage in the app). The steps stay reachable from
  Settings ("More about you").
- **Courses.** The step mounts the profile's own "Add a class" (since 2026-12-18; `ProfileClasses` on the website,
  `ClassesSection` in the app, each with `startOpen`, a narrower layout and a catalog finder): subject and course
  number, section, the days and times, the room, a name, and the Classes tab's semesters (`pickableTerms()`: this
  one, the next, the last), then the list. It saves through the Classes tab's writes (`addProfileClass()`,
  `addClassAction` on the website), so the section puts the person in that section's course chat exactly as it does
  from the profile (`profile_classes_course_group()`), and nothing in the step joins a chat itself. Above the form a
  student reads `CLASS_CHAT_EXPIRY_NOTICE` (true because `course_groups_rollover()`, the daily job of migration 24,
  deletes a chat once its semester has ended), and under it who sees the classes (`signupClassesNote()`). One chat
  per university, semester, course and section, nobody in it twice, and its end with the semester are held by
  `supabase/tests/signup-class-chats.test.mjs`, through the queries the step saves with. `course_catalog_search()` searches the
  caller's own university's catalog by code or title; where a catalog is loaded its search sits above the form and a
  pick fills in the subject, number and name (`ClassPrefill`), the section still typed. `courseTerms()` and
  `universities.term_system` are kept and read by no screen: course chats count semesters only.
  `node scripts/import-course-catalog.mjs <file> --domain <email domain> [--apply] [--replace]` loads a JSON or CSV
  course list through `course_catalog_import()`, which no API role can call.
- **Hometown and high school** live in `profile_background`, closed to the API. `my_background()` and
  `set_background()` are the owner's; each field has its own switch, "Suggestions only" (the default) or "Show on my
  profile". `shown_background(user)` hands anyone else only the fields switched on (nothing to someone blocked, or to
  a business account), and that is the "From Austin, TX · Westlake High School" line on a profile; your own profile
  shows what other people see.
- **People to follow** (`people_to_follow()`): people at the caller's university they do not follow, not blocked
  either way, confirmed and not suspended, ranked by same class year, then same major (`major_key()` reads
  "B.S. in Computer Science" and "computer science" as one), then shared courses in terms that have not ended, then
  same high school, then same hometown; then by the number of shared courses, people who follow the caller, people
  with a photo, the newest. **It returns only what the caller may already see:** a high school or hometown is named
  only when its owner shows it; the rank is not returned. Courses, since migration 86 (live since 2026-12-18 UTC):
  every shared course ranks, "Only me" Classes too, and how many are shared and which are returned only when the
  caller may open that person's Classes (Everyone; Friends means mutual followers, who are never in this list; Only
  me means nobody), otherwise 0 and no codes. Before 86 the count was returned for Classes kept to Friends and "Only
  me" classes did not rank; `followReason()` says nothing of a count that comes without codes either way.
  `followReason()` puts a row into words
  ("Class of 2028 · Computer Science", "CS 3358, MATH 2471", "Professor (self-reported) · Computer Science"), and says
  "At Texas State University" for someone who shares nothing that may be named.
- **Organizations to follow** (`organizations_to_follow()`, run as the caller, so the organizations' own read rules
  apply): the campus's organizations the caller does not follow, those whose name or description matches the major
  first (departments and the university before clubs), then the class year ("Class of 2028"), then the hometown (its
  city, state or country, never a word of the university's own name or city), then the high school, then the rest by
  verified, followers and name. `organizationReason()` says why from the caller's own details.

## Business portal

Since migrations 49 and 50 (UniBuzz Business v2: team roles, posts, the Ads Manager, Sponsored ads, business profiles,
analytics), the README's "UniBuzz Business v2" section describes what changed; what follows is v1, all of which still
holds.

**UniBuzz Business** is a website of its own for landlords and local businesses, served at `/business` on the main site, and at its own domain once one is set (`NEXT_PUBLIC_BUSINESS_SITE_URL`; none yet). It has its own login and sign-up but shares the backend and the auth with the student apps; there is no mobile app for it, and the student app shows a business account only a notice pointing to the portal.

- **Roles.** `profiles.role` is `student` (everyone so far), `business_owner`, `business_staff` or `admin` (migration 39, `supabase/migrations/20261101000000_business_portal.sql`). Nobody can change their own role: a trigger keeps it, and only the sign-up trigger and `grant_role()` (database owner only) set it. Make someone an admin from the SQL editor with `select public.grant_role('<profile id>', 'admin');`. On the live project, staff owners and admins from the admin section become admins here too.
- **Signing up and review.** A business signs up with any email address (students still need a university one) and starts as a **pending** business. The UniBuzz team approves, rejects or suspends it on the portal's **Review** page (admins only); approval waits until the owner has confirmed their email.
- **Standing decides access, on every request.** *Pending:* the profile, deal drafts and the team; nothing students see, no listings, no inquiries. *Approved:* everything below. *Rejected:* the owner may fix the profile; nothing else. *Suspended:* nothing. The listings are archived and hidden from students whatever their status says, the deals are paused, and the team's sessions immediately lose the chats (live message events stop too), the listings, deals, numbers and uploads; the portal shows only the suspension. Students keep their chat history with a suspended business but can't write to it.
- **Labels.** "Verified Partner" only for a business an admin verified, with what was checked on record (`admin_set_verified()`; the database refuses the mark without it, and anything but approval clears it). "Sponsored" only for a listing or deal with a **paid promotion** running now: an admin records it on the Review page once it is paid, with the period, the amount and the invoice or receipt reference (`admin_record_promotion()`; nothing else can create one, and payment itself happens outside UniBuzz). Students read the labels through the `listing_sponsored` and `deal_sponsored` computed fields; a business that is neither shows a plain "Business".
- **Listings.** Apartments posted from the portal are ordinary `apartments` rows with `business_id` set, owned by the business's owner whoever on the team posts them. They appear in **Explore › Housing** in the app and on the website with the business's name and logo, its label and no student profile behind them.
- **Deals.** Offers with campus targeting (the universities whose students see them; none ticked means every campus), a start, an optional end and an optional code. Students see live deals of approved businesses on the website's `/deals` page, reached from a link on the Housing page when any exist.
- **Inquiries, never cold messages.** A student messages a business from one of its listings or deals (`start_business_inquiry()`). That opens one chat per student and business, named after the business, with **every team member** in it (later members join it, removed ones leave it). Businesses can't open chats with anyone, can't be messaged directly, can't be added to groups, can't call, and may write in a chat only after the student has, and only while approved. The portal's **Inbox** is the website's Messages (the same two-pane layout, list, chat window, receipts and unread badge) pointed at the portal's own paths: teammates' replies sit on the business's side under their names, and a chat says "Student inquiry" instead of showing the student's activity.
- **Off the student side.** A signed-in business session reads no student content (feeds, comments, likes, roommate posts, items, classes, follows, other listings) and sees only the profiles of its team and of students in its own inquiries; it writes nothing there, never shows or sees who is online or anyone's activity status, and the student website and app send it to the portal. Public pages stay what signed-out visitors always saw.
- **Private details.** Students can read a business's public columns only: the contact email, the admin's review note and the verification evidence are for the team (`my_business()`) and admins.
- **Analytics.** Per listing: views (one per viewer per day; the team's own views don't count), views this week, saves, "Message" taps, inquiries and when its paid promotion ends. Per deal: views and inquiries. The dashboard adds the 30-day totals (`business_listing_stats()`, `business_deal_stats()`, `business_overview()`, readable by a team in good standing and admins only).
- **Team.** The owner invites a colleague by email and passes on the join link the portal shows (`/join/<token>`, valid 14 days, only for that address, only for an address with no UniBuzz account yet). Signing up from it makes a staff account; the invite is used up and the person joins the team **only once they confirm their email** (a trigger on Supabase Auth's confirmation), and only if the invite is still valid, the business still in good standing and the inviter still its owner. Staff see every inquiry and post and edit listings and deals; only the owner edits the business profile and the team.

Checks: `supabase/tests/business-portal.test.mjs` runs every rule above in PGlite (95 checks), and `packages/shared/tests/business.test.mjs` the labels, deal timing and targeting, standings and the team inbox's titles. `supabase/tests/staging/business-portal.mjs` runs the same rules on a real Supabase project through Supabase Auth (real sign-ups and email confirmation, with generated links so no email is sent), the REST API, Realtime (the presence channel, live message events across a suspension) and Storage, then deletes what it made; it refuses the production project:

```bash
SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=<staging ref> node supabase/tests/staging/business-portal.mjs
```

The staging project (`campconnect-staging`) is built like production: this repo's migrations through 36, the two in `supabase/applied-outside-repo`, then 37 onwards, and the seed.

**Presence (migration 40).** Testing presence on staging showed that Supabase Realtime checks a private channel's join with a broadcast read, so migration 22's presence policy, which allowed only presence reads, refused every join: "Active now" and the green dots stay empty. Migration 40 (`20261102000000_presence_channel_join.sql`) allows reading that one topic for either kind, still only for people who show their status (sending stays presence only, so there are no broadcasts to read); `supabase/tests/presence-channel-join.test.mjs` checks it.

## CampConnect Admin: Analytics and Business

Two sections of CampConnect Admin, the separate staff app (`apps/admin`), backed by migration 63
(`supabase/migrations/20261115000000_console_business.sql`); branch notes in
[branches/admin-analytics-business.md](branches/admin-analytics-business.md) while it is not merged. The student website
has none of it.

- **Who may use it.** Owners and admins of the staff (not suspended) in a session signed in with a second factor: the
  app's own gate (`requireStaff(path, { minRole: "admin" })` through `requireConsoleAdmin()`, and the proxy's aal2
  check), each server action (`requireStaffAction`) and each `console_*` function (`ts_require_admin`, migration 41)
  check it. Moderators do not see the two items in the navigation, and the pages send them back to the overview. The
  Business section also needs the UniBuzz admin role on the account (`profiles.role`, set by `grant_role()`), because
  it reuses Business v2's review functions; a staff admin without it sees a notice saying so.
- **Analytics** (`apps/admin/src/app/(admin)/analytics/page.tsx`): Platform, Ads and Revenue views; 7, 30, 90 or 365
  days ending today, in Central-time days; a campus filter (Platform and Ads); every number against the previous range.
  - Platform (`console_analytics_overview`): students and sign-ups (with a running total), engaged students (wrote
    anything: posts, reels, comments, likes, messages, follows, listings, items), active students now / today / 7 /
    30 days and day by day, engagement by kind and day, campuses, the last hour. Buzz counts as posts only, never as
    people, and by when students could see it (`visible_at`), never by when it was written. Business accounts and staff are not counted.
  - Ads (`console_analytics_ads`): impressions, reach, clicks and click rate, saves and messages from ads, business
    profile visits, by day and placement; top 10 campaigns; campaigns by status; review times.
  - Revenue (`console_analytics_revenue`): booked (payments recorded), voided, net, earned (each payment spread over the
    days it paid for), by day, placement, category and advertiser; the pipeline (ads in review and their budgets).
  - "Live" asks again every 30 seconds while the tab is in front (on by default, per browser); charts have a table view
    and keyboard reading; each section downloads as CSV (built in the browser, formulas defused).
- **Business** (`apps/admin/src/app/(admin)/business/`):
  - Overview: businesses to review, ads in review, running and scheduled, money this month, campaigns ending in three
    days.
  - Advertisers: search (name, owner, email, id), filters by standing; a business's page has the standing actions
    (approve, reject, suspend, reinstate, back to review, with the note the business reads), Verified Partner, the
    profile, the advertiser accounts (team, linking to each person's page under Users, where suspensions are), campaigns, payments,
    students' reports (never who reported), the team's notes (never shown to the business) and its audit log.
  - Campaigns: in review first, oldest first; each campaign's page shows the creative as students would see it,
    what still stops it, the money (budget, rate-card price, payments, how much of the paid period has run), its numbers
    by day and its history. Actions: approve with the payment (the rate-card price filled in to start from), reject,
    pause and resume, change the dates and budget (with a reason the business reads; payments already recorded keep their period),
    record a further payment (for the rest of the ad; its note is for the team only).
  - Drafting for a business: the team can prepare a draft for an approved business; it lands in the business's Ads
    Manager and its owner and admins are told. The business adds photos if it likes and submits it: the spend stays its
    decision.
  - Payments: the ledger across businesses (30 / 90 / 365 days or all, in force or voided, search), totals, void with a
    reason (an ad left with no payment in force ends), CSV.
  - Pricing: the rate card, a daily price per campus for each placement and a minimum per ad. A campaign's price is the
    sum over its placements of rate × days × campuses, at least the highest minimum. A suggestion only: approving records
    what was actually paid. Businesses do not see it.
  - Reports and Audit: Business v2's students' reports queue and business audit log, as in the portal's admin pages.
    The team's own records here (notes, rate changes, the note on a further payment) go to the app's Audit log
    (`staff_audit_log`), never to the business's.
- **Migration 63** (`supabase/migrations/20261115000000_console_business.sql`, rollback beside it): the `console_*`
  functions above; three closed tables (`ad_rates`, `business_admin_notes`, `platform_activity_daily`); the
  `platform-activity` pg_cron job (every 15 minutes, last at :59) that keeps active students per campus and day as
  numbers only, because `user_activity` keeps one time per student and only for those who show their activity status.
  It changes no existing object. Its functions read Business v2's tables, so it comes after 49, 50 and 56, and the
  release's rollback undoes it first. The rollback refuses while notes or rates exist (export, then delete them).
  `console_audit()` writes the team's records to CampConnect Admin's `staff_audit_log` where it exists (production) and
  to the staff console's `audit_log` on a database built from this repo alone.
- **Reused, not rebuilt:** Business v2's `admin_review_business`, `admin_set_verified`, `admin_approve_ad`,
  `admin_reject_ad`, `admin_pause_ad`, `admin_resume_ad`, `admin_list_business_reports`,
  `admin_resolve_business_report`, `business_audit`, `business_daily_stats`. The portal's own admin pages
  (`/business/admin`) are unchanged. The admin app holds no service key for this, so before approving a Reels ad it
  does not measure the video at Mux as the portal's admin page does: the reviewer looks at it, and the database
  approves no video ad without migration 55's guard.
- **Before migration 63 is applied**: both sections say they need it; the rest of the app works as before.

Checks: `supabase/tests/console-business.test.mjs` (who may call, every number, the campaign and payment rules, the rate
card, re-running and the rollback, on this repo's schema and production's), `packages/shared/tests/ad-ops.test.mjs`
(money as typed, Central-time fields, CSV), and `apps/admin/e2e/admin.mjs` (with a staff account and its authenticator
key: every view of both sections, shown to owners and admins only).

## Video tours (Mux)

Video is the main attraction, so it gets a real pipeline:

- **Upload straight to the provider.** `POST /api/video/uploads` creates a direct-upload URL at Mux and a `media` row; the browser (or the app, with `Authorization: Bearer <token>`) sends the untouched file there in resumable chunks with progress, so a dropped connection resumes instead of restarting. Nothing passes through our server.
- **Processing.** Mux converts the original into adaptive streams (HLS, up to 4K with `video_quality: plus`) and a poster frame. `GET /api/video/{mediaId}` checks the provider and updates the row until it is `ready`; the uploader polls it. Optionally set `MUX_WEBHOOK_SECRET` and `SUPABASE_SERVICE_ROLE_KEY` and point a Mux webhook at `/api/video/webhooks/mux` for push updates.
- **Listings** store a snapshot of ready videos in `videos` (jsonb); a trigger keeps `has_video` in sync. The feed query ranks `has_video` first, then newest, and the "Video tours only" filter uses the same column. Both rules live in the database, not in the web page.
- **Recording in the browser.** "Record a tour" opens the camera with a room-by-room checklist (front door, living room, kitchen, bedroom, bathroom, window view). Phones can also open the camera app directly. Any phone format is accepted, iPhone .mov included, up to 2 GB.
- **Playback.** Feed videos autoplay muted when in view, one at a time, with a shared mute button; detail pages show the video first in the gallery.

Environment: `MUX_TOKEN_ID` and `MUX_TOKEN_SECRET` (Mux → Settings → Access Tokens, Mux Video read + write) on the server only. The `.env.example` lists them. Mux bills per minute stored and delivered.

## Architecture checklist

| Decision | Status |
| --- | --- |
| Web: Next.js (React, TypeScript) | Done: `apps/web` |
| Mobile later: Expo (React Native) | Ready: the shared package was verified to type-check and bundle inside an Expo SDK 57 app (see [Moving to iOS and Android](#3-moving-to-ios-and-android-later)) |
| Backend: Supabase (Postgres, auth, realtime, storage) with no custom server | Done: `supabase/migrations`, security enforced with row-level security |
| Monorepo from day one with Turborepo | Done: npm workspaces + Turborepo (`turbo.json`): `apps/web`, `packages/shared`, `apps/mobile` later |
| Everything that is not a UI component lives in `packages/shared` | Done: types, zod validation, all Supabase queries, price/date formatting, constants. The web app only keeps Next.js-specific code (server actions, cookies, `cn()` for Tailwind) |

Why npm workspaces rather than pnpm: nothing to install for a new contributor, Vercel and Expo support it out of the box, and Turborepo provides the task pipeline and caching either way. Switching to pnpm later is a matter of adding `pnpm-workspace.yaml` and re-installing.

## What is included

| Area | Features |
| --- | --- |
| Accounts | Sign-up restricted to verified university emails (`@txstate.edu`), enforced in the form and by a database trigger; confirmation email; Google sign-in (optional, limited to the same domain); profile with photo, university (attached automatically from the email), program, bio; a check mark beside the name for a verified university email (it says "student" only on a student's own profile) |
| Housing → Apartments | Listings with photos, rent, address, a map pin (address search or click-to-pin), distance to campus computed automatically with PostGIS, beds/baths, amenities, availability, lease length; list and map views; filters (university, "within 1/2/5/10 miles of campus", price, bedrooms, furnished, pets, sort); save; message the owner; mark as rented; edit/delete |
| Housing → Roommates | "I have a room" / "I need a room" posts with budget, move-in date, area (optionally pinned on the map with distance to campus), gender preference, sleep schedule, cleanliness, smoking/pets; filters incl. distance from campus; save; message. Made in the app's create flow (photos → title, description, who can see it and post as → the form → preview), optionally anonymous: the poster's identity is kept apart in the database, and they can show who they are to one person, in that person's chat |
| Events | For you and All events, date and category pills, search, saved events, event pages with Save, Share and Register, organizations with Follow, publishing for verified organizations, the feed sync and the console's Events section (migration 61) |
| Marketplace (the third page of Explore) | Items with photos, price (or free), category, condition, pickup location; filters; save; message the seller; mark as sold; the same create flow, audiences and anonymous posting as roommate posts. No payments on purpose: meet on campus, like Facebook Marketplace |
| Messages | Conversations with participants (a group is simply a conversation with 3+ people): 1:1 chats, group chats (create, rename, add people, leave), course chats (one per section of a class each semester, see Profile above: they fill themselves from the class lists, cannot be renamed or hand-filled, and are deleted when the semester ends after a week's notice), Supabase Realtime delivery, unread badges, "Mark all as read" (a pill above the app's inbox while Unread is chosen, a button in the website's chat list: one call, `mark_conversations_read()` in migration 27, marks every unread chat on screen read, the counts and the badge clearing at once; a chat with nothing new is left alone, as when it is opened), muting (a person's messages everywhere, one group, or every group chat, for 1, 8 or 24 hours or until unmuted: the message and the unread count still arrive, the notice does not; migration 26), rows that show full names only, photo messages (in the app, a sent video plays with its sound on and no sound switch, with play or pause, a timeline to scrub and 2× while held), stickers (in the app a sheet of big emoji, each sent as a message of its own; any message of one to three emoji alone draws large, without a bubble, so nothing new is stored), voice messages (recorded in the app with the microphone that takes Send's place while nothing is typed, up to five minutes, played back in a waveform bubble at 1×, 1.5× or 2×; on the website with the browser's player; migration 29), replies (in the app, swipe a message to the right to answer it, in direct and group chats alike; the reply quotes the original above its bubble and a tap on the quote jumps to it; the database builds the quote from the original itself, `messages.reply_to` in migration 31, so nothing can be quoted that was never said; the website shows the quotes), red unread counts on the app's Messages tab and on its Chats and Groups labels, Snaps (a photo or video each person opens once, see [Snaps](#snaps)), posts, reels and listings shared from their Share button (as cards that open them), "Message" buttons that pre-fill a first message about the listing, and "Active now" or "Active 5 min ago" under the other person's name in a direct chat (anyone can hide theirs in Settings, see Activity status in the [feature map](#feature-map)). A `device_push_tokens` table is ready for the mobile apps |
| Social | Following, like Instagram: a Follow button on every other person's profile ("Following" once you follow, "Follow back" when they follow you), follower / following counts (public, like the profiles) with your own two lists behind them and, on anyone else's profile, the mutual friends you share with them (row-level security keeps every follow readable only by the two people in it), a "Following" filter on Home → Posts (in the app, a row of the feed dropdown in the top bar), and a notification when someone follows you. Blocking someone removes the follow in both directions and stops new ones; row-level security only lets you add or remove your own follows |
| Comments | Under posts, reels and apartments (not roommate posts or Marketplace items, which go to private messages), TikTok style: threaded replies folded behind "View N replies", a heart with its count on every comment (a dislike stays private), Top / Newest sort, hold a comment for Reply / Report / Block / Delete (your own comment or any comment on your post); the author of a comment you answer gets a notification |
| Profiles | TikTok style (see Profile in the [feature map](#feature-map)): @username, Following · Followers · Likes, Edit profile / Share profile with a QR code, classes per semester, the person's listings, and Posts, Classes, Reels, Saved and Liked tabs; each person chooses who can see their Classes (Friends by default), Saved (Only me) and Liked (Everyone); up to three pinned posts |
| Other | Global search across all three sections, saved listings page, public profile pages, "ask us to add your university" (reviewed by the team, migration 70), SEO metadata + sitemap, PWA manifest |

Security is enforced in the database with row-level security: users can only edit their own listings, only conversation members can read or send messages, and images can only be uploaded to a user's own folder.

## Project structure

```
apartment-book/
├─ apps/
│  ├─ web/                    # Next.js website (App Router, src/ layout)
│  │  ├─ src/app/             # routes: (app)/ has the main site, (auth)/ login + signup
│  │  ├─ src/components/      # UI: layout, home (For you, Buzz, Posts, Reels), housing (the Housing | Roommate | Marketplace bar and swipe), apartments, roommates, marketplace, messages, profile
│  │  ├─ src/lib/actions/     # server actions (create/edit/delete, auth, chat)
│  │  ├─ src/lib/supabase/    # Supabase clients for browser and server
│  │  ├─ src/proxy.ts         # auth guard: refreshes sessions, protects private routes
│  │  └─ e2e/                 # home-feed.mjs: Playwright check of the navigation, Home, Housing and the profile page on a desktop and a phone viewport
│  └─ mobile/                 # Expo app for iOS and Android (see apps/mobile/README.md)
│     ├─ src/app/(tabs)/      # bottom tabs: index.tsx (Home), discover.tsx (search, and what is popular on every campus), messages, housing.tsx (the Explore tab: Housing | Roommate | Marketplace), profile; create starts from the "+" on your photo in Home's top bar, and the bell (notifications.tsx) sits in its top-right corner
│     ├─ src/components/      # UI: home (the Home pager), housing (the Housing pager), profile (the TikTok-style profile), post cards, carousels, forms…
│     └─ e2e/                 # Maestro flows (flows/*.yaml), sim-seed.mjs test data, run.sh
├─ packages/
│  └─ shared/                 # platform-agnostic code reused by the website and the app
│     ├─ src/
│     │  ├─ types/            # Database types + models
│     │  ├─ schemas/          # zod validation for every form
│     │  ├─ queries/          # all reads/writes (apartments, items, roommates, messages, feed, follows, buzz, for-you, storage…)
│     │  ├─ for-you.ts        # blendForYou: the fixed pattern behind Home → For you
│     │  └─ constants.ts      # categories, amenities, currencies, HOME_SECTIONS, HOUSING_SECTIONS…
│     └─ tests/               # unit tests (npm run test:shared)
├─ supabase/
│  ├─ migrations/             # database schema, policies and functions, one file per change (first: 20260906000000_init.sql)
│  ├─ tests/                  # offline database tests in PGlite (npm run db:test)
│  └─ seed.sql                # starter list of universities
├─ scripts/                   # supabase-setup.mjs (one-shot setup), e2e-check.mjs and e2e-home-feed.mjs (live backend checks)
├─ turbo.json                 # Turborepo task pipeline (typecheck -> lint -> build, with caching)
└─ package.json               # npm workspaces root
```

Rules for `packages/shared`: no imports from `next/*`, `react-dom` or browser globals (`window`, `document`, `localStorage`); every query takes the Supabase client as its first argument; keep `types/database.ts` in sync with the migration. The web app's ESLint and type-check run through Turborepo (`npm run check`); the shared package's unit tests run with `npm run test:shared` (plain `node --test` on Node 22.18+, no network).

## 1. Run it locally

Requirements: Node.js 22.18 or newer (the shared unit tests load TypeScript files directly) and npm.

```bash
npm install
```

### Project status

The Supabase project for this app (`dskbzoqreandwwpxiplh`, region us-west-2) is already set up: the migrations and the universities (with campus coordinates and the `txstate.edu` domain) are loaded, `apps/web/.env.local` is written, and the auth URLs point at `http://localhost:3000`. Sign-ups therefore require a `@txstate.edu` address right now. The steps below are for reference, for a second environment, or if you start a fresh project.

Each new migration has to reach the live project before the code that uses it: migrations 14, `supabase/migrations/20260923000000_follows.sql` (the `follows` table, the `follow_stats` and `following_posts` functions and the follow notification), 15, `supabase/migrations/20260924000000_comment_threads.sql` (`post_comments.parent_id` and `score`, the `post_comment_votes` table and the `post_comment_vote()` function), 16, `supabase/migrations/20260925000000_comment_likes.sql` (`post_comments.likes` and the `post_comment_vote()` function returning the score, the likes and your vote), 17, `supabase/migrations/20260926000000_shared_posts.sql` (`messages.shared_post` and the `list_friends()` function), 18, `supabase/migrations/20260927000000_profile_page.sql` (usernames, the who-can-see settings, the `profile_classes` table, likes readable only through functions, the `profile_stats` and `post_view_counts` functions and `feed_posts.pinned_at`), 21, `supabase/migrations/20261010000000_private_follow_lists.sql` (follows readable only by the two people in them, `follow_stats` giving everyone the same totals, the `mutual_friends()` function and `are_friends()` closed to the API), and 22, `supabase/migrations/20261011000000_activity_status.sql` (the private `user_activity` table, the `touch_activity()`, `activity_status()`, `blocked_either_way_ids()` and `set_show_active_status()` functions, the Realtime Authorization policies of the private `presence:active` channel, `profiles.last_seen_at` emptied and no longer written, `mark_delivered_all()` doing nothing while you hide your status, `mark_conversation_read()` doing nothing when there is nothing new, messages dated no later than when they are sent, chat members limited to their receipts and a group's name, notifications changed only once shown, and `profiles` and `notifications` granted to the API column by column), must be applied with `SUPABASE_ACCESS_TOKEN=sbp_xxx npm run db:setup` before this version of the website or the app is deployed, or every profile page, Home → Posts → Following, every comment thread, the share sheet and sending a share will fail (only messages that carry a share write `shared_post`, so plain chat keeps working). Without migration 18 a profile still shows its header, with zeros, and each tab says what it could not load, but searching people by name fails (the search also matches @usernames) and posts lose their "Liked by" line and newest comment. Without migration 21 other people's follower lists cannot load (on someone else's profile the counts open your mutual friends, which come from a function only migration 21 adds), and anyone with the public API key can still read who follows whom. Ship this version right after applying it, though: app builds and website versions from before it read other people's lists straight from the `follows` table, so once migration 21 is live they show empty lists (or only you) under the real counts until they get this code. Without migration 22 the private presence channel refuses every join and `touch_activity()` and `activity_status()` do not exist, so no green dots show anywhere (avatars, the app's online friends row, Roommates' Online now) and chat headers show no activity status (the website's says "Direct message", as before); nothing wrong is shown and messaging keeps working. From migration 22 on, `profiles` and `notifications` are granted to the API column by column (so their system columns stay closed): a migration that adds a column to either must also `grant select (that_column) on public.<table> to anon, authenticated`, or the API cannot read it (and `select *` on that table fails until it does), and must never grant SELECT on the whole table again. Once it is live, older builds and website versions keep working but meet on the old public `online` channel, so they and this version no longer see each other online, and they lose last-seen times ("Active 5m ago" read `profiles.last_seen_at`, now always empty); this version still shows their last-active times to the people they have written to, because their heartbeat (`touch_presence()`) now stamps the private table. Their Settings can still hide the activity status but no longer turn it back on (only `set_show_active_status()`, which this version calls, can); the rest of such a save is kept. Right after `npm run db:setup`, redeploy the website and publish the app's JavaScript to installed builds with `cd apps/mobile && npx eas-cli@latest update --channel preview` (a build downloads it on its next launch and runs it from the launch after). Migration 24, `supabase/migrations/20261017000000_course_groups.sql`, adds the section, the meeting times and the room on classes, the `course_groups` table and triggers behind the course chats, and the daily `course_groups_rollover()` that warns members a week before a semester ends and deletes its course chats the day after; it schedules itself with pg_cron where that extension is enabled (Supabase dashboard: Database → Extensions), otherwise run `select public.course_groups_rollover()` once a day another way. Migration 25, `supabase/migrations/20261018000000_course_groups_rollover_params.sql`, lets that function take the day it runs for and one term (`course_groups_rollover('2099-12-26', 'Fall 2099')`), which is how `supabase/tests/course-groups.test.mjs` exercises both the week-before notice and the deletion in PGlite, and moves the leave-the-chat step to an AFTER trigger so a changed section or a deleted chat never collides with the class row it is updating. When a semester ends, the class rows stay on the profile as that semester's history with no chat attached, and the new semester's list starts empty. Migration 28, `supabase/migrations/20261020120000_snaps.sql`, adds Snaps (the private `snaps` bucket, the `snaps`, `snap_recipients` and `snap_purges` tables, `messages.snap`, the "snap" notification, the `list_snap_recipients()`, `send_snap()`, `open_snap()`, `close_snap()` and `purge_snaps()` functions, and `purge_snaps()` every 10 minutes with pg_cron); it turns on pg_net, and `npm run db:setup` (token mode) then keeps the project URL and service key in Vault so `purge_snaps()` can delete files through the Storage API. Until it is applied the app's Snap screen opens but sending says Snaps aren't set up yet. Migration 29, `supabase/migrations/20261022000000_voice_and_snap_previews.sql`, adds voice messages (the `audio` attachment kind, the bucket's audio types, "Sent a voice message") and the blurred preview and shape on a Snap's message (`send_snap()` takes an eighth, optional argument; `open_snap()` and a Snap's going take the preview off); without it voice messages fail to send and Snaps go without a preview (the app falls back to the seven-argument call). Migration 30, `supabase/migrations/20261023000000_snap_close_deletes.sql`, makes `close_snap()` delete the file as soon as the last recipient closes it; without it the purge job deletes it within ten minutes instead. Migration 31, `supabase/migrations/20261024000000_message_replies.sql`, adds replies (`messages.reply_to`, the snapshot of the message answered, built by a trigger from the original); without it sending a reply fails (plain messages keep working). Migration 32, `supabase/migrations/20261025000000_snap_previews_stay.sql`, has `open_snap()` leave a Snap's blurred preview on its message, so opened Snaps keep showing it; without it an opened Snap shows its status on a plain dark surface. Migration 33, `supabase/migrations/20261026000000_snap_activity.sql`, adds the Snap activity log (`messages.snap.activity`, `open_snap()` taking what the viewer's device can detect, `snap_delivered()`, `report_snap_capture()`, `delete_snap()`, the "snap_activity" notification, and `purge_snaps()` saying why a Snap goes); without it the app opens Snaps the old way (`open_snap()` with one argument, claiming nothing about detection), its delivered and capture reports go nowhere, Delete Snap says it is not set up yet, and nothing shows under the bubbles. Both migrations end with `notify pgrst, 'reload schema'`, so PostgREST answers the new signatures the moment they land. Migration 34, `supabase/migrations/20261027000000_snap_close_quiet.sql`, corrects migration 33's trigger so a Snap that was viewed and closed logs nothing more (33 alone wrote "Snap deleted" after "Opened"); apply it with 33. Migrations 31 to 34 went live on 2026-10-23. Migration 37, `supabase/migrations/20261030000000_profile_privacy.sql` (`profiles.listings_visibility`, Liked private by default, `profile_visible_sections()`, the Notifications badge without messages), needs no app update first: before it the apps read Listings as private and fall back to `profile_section_access()`. On its first run it also turns every Liked tab still on the old default (Everyone) private. Two migrations reached the live project from outside this repo on 2026-10-25 (staff access for an /admin section, and moderation); copies rebuilt from the database, a security review and the plan for bringing them into `supabase/migrations` are in `supabase/applied-outside-repo/README.md`. Until that is done, never run `supabase db push`: the CLI's own history on the live project is empty, so it would run every migration again. `apps/mobile/e2e/snap-lifecycle.mjs` (needs `SUPABASE_ACCESS_TOKEN`) runs a Snap's whole life between two throwaway accounts on the live project, through the same API the apps use, and removes them after.

### Fastest path: the setup script

Create a personal access token at https://supabase.com/dashboard/account/tokens, then:

```bash
SUPABASE_ACCESS_TOKEN=sbp_xxx npm run db:setup      # migration + seed + .env.local + auth URLs
SUPABASE_ACCESS_TOKEN=sbp_xxx SUPABASE_PROJECT_REF=<ref> npm run db:check   # live end-to-end check
```

`db:setup` applies any migration that has not been applied yet and re-runs the seed as an upsert, so it is safe to re-run (for example with `SITE_URL=https://yourdomain.com` after you go live). `db:check` creates two temporary users, exercises listings, chat (including realtime), and photo uploads, then deletes them. Delete the access token from the dashboard when you are done with it.

### Create the Supabase backend by hand (free)

1. Go to https://supabase.com, create an account and a new project. Pick a region close to your students. Save the database password somewhere safe.
2. In the dashboard open **SQL Editor → New query** and run each file in `supabase/migrations/` in order (`20260906000000_init.sql`, then `20260907000000_geo_push_domains.sql`). They create all tables, security policies, chat functions, PostGIS columns, the `uploads` image bucket, realtime for chat, push tokens and the university-email rule.
3. Run `supabase/seed.sql` the same way to load the universities with campus coordinates. Texas State University carries the `txstate.edu` email domain; to open the app to another university, set `email_domain` on its row (SQL: `update universities set email_domain = 'utexas.edu' where name = 'University of Texas at Austin'`).
4. **Authentication → URL Configuration**:
   - Site URL: `http://localhost:3000` for now (change to your domain later).
   - The migration enables the PostGIS extension automatically (it is available on every Supabase project).
   - Redirect URLs: add `http://localhost:3000/auth/callback` (and later `https://yourdomain.com/auth/callback`).
5. **Authentication → Providers → Email** is on by default. Keep "Confirm email" on for production. While developing you can turn it off so sign-ups log in immediately.
6. Optional, recommended: **Authentication → Emails → Templates → Confirm signup**: replace the link with
   `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=signup&next=/settings/profile?welcome=1`
   so confirmation links work from any device or browser.
   For organization accounts to change their address by a code, **Change email address** must print `{{ .Token }}`
   (see "Organization accounts and students' events" above).
7. Optional: Google sign-in. In Google Cloud Console create OAuth credentials (Web application) with the redirect URI shown in **Supabase → Authentication → Providers → Google**, then paste the client ID and secret there and enable the provider.

### Configure the website

```bash
cp apps/web/.env.example apps/web/.env.local
```

Fill in the values from **Supabase → Project Settings → API**:

```
NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ...   (the anon / publishable key, never the service_role key)
NEXT_PUBLIC_SITE_URL=http://localhost:3000
```

### Start

```bash
npm run dev
```

Open http://localhost:3000, create an account, set your university in Settings, and post a listing. Open a second browser (or a private window) with another account to try messaging: messages arrive instantly without refreshing.

Other scripts (all run through Turborepo): `npm run build`, `npm run lint`, `npm run typecheck`, and `npm run check` which runs all three with caching.

## 2. Put it online (hosting + domain)

The website is designed for **Vercel** (the company behind Next.js; free Hobby plan is enough to start) with Supabase as the backend.

### Current deployment

The site is live at **https://apartment-book-vyass.vercel.app** (Vercel project `apartment-book` in the `vyass` team of the `yubrajbajagain2024-2020` account, Root Directory `apps/web`, production environment variables set, Deployment Protection turned off so the public can reach it). Supabase's auth Site URL points at that address. To ship a new version from this machine:

```bash
git push                 # keeps GitHub in sync (yubrajbajagain2024-byte/Apartment-Book)
vercel deploy --prod --yes --archive=tgz   # from the repository root
```

To deploy automatically on every push instead, connect the GitHub repository in the Vercel dashboard (Project → Settings → Git). The `.vercelignore` file keeps build caches out of CLI uploads. Run each new file in `supabase/migrations/` on the live project (or `npm run db:setup`) before deploying code that depends on it.

### Deploy to Vercel (from scratch)

1. Put the project on GitHub:
   ```bash
   git init
   git add .
   git commit -m "Apartment Book"
   # create an empty repo on github.com, then:
   git remote add origin https://github.com/<you>/apartment-book.git
   git push -u origin main
   ```
2. Go to https://vercel.com, sign in with GitHub, click **Add New → Project** and import the repo.
3. In the import screen set **Root Directory** to `apps/web` (Vercel detects the npm workspace automatically).
4. Add the three environment variables from `.env.local`, but with `NEXT_PUBLIC_SITE_URL` set to your real address (for now the `https://<project>.vercel.app` URL Vercel gives you).
5. Click **Deploy**. Every push to `main` redeploys automatically.
6. Back in Supabase → Authentication → URL Configuration, set the Site URL to your Vercel URL and add `https://<project>.vercel.app/auth/callback` to Redirect URLs.

Alternative without GitHub: `npm i -g vercel`, then run `vercel` inside `apps/web` and follow the prompts.

### Connect your own domain

1. Buy a domain from any registrar (Namecheap, Cloudflare Registrar, Porkbun, GoDaddy, Google Domains alternatives). Something like `yourbrand.com` costs roughly USD 10–15 per year.
2. In Vercel open the project → **Settings → Domains** → add `yourbrand.com` and `www.yourbrand.com`.
3. Vercel shows the DNS records to create at your registrar (typically an `A` record pointing to Vercel's IP for the root domain and a `CNAME` for `www`). Add them in the registrar's DNS panel; the site is live on your domain once DNS propagates (minutes to a few hours). HTTPS certificates are automatic.
4. Update `NEXT_PUBLIC_SITE_URL` in Vercel to `https://yourbrand.com` and redeploy.
5. Update Supabase: Site URL `https://yourbrand.com`, add `https://yourbrand.com/auth/callback` to Redirect URLs.

The business portal on its own subdomain (`business.yourbrand.com`): add that domain to the **same** Vercel project (Settings → Domains, then the `CNAME` record Vercel shows), set `NEXT_PUBLIC_BUSINESS_SITE_URL=https://business.yourbrand.com` in Vercel and redeploy, and add `https://business.yourbrand.com/auth/callback` to Supabase's Redirect URLs (`BUSINESS_SITE_URL=https://business.yourbrand.com npm run db:setup` does that with the other auth settings). The proxy (`apps/web/src/proxy.ts`) serves the portal at that host's root and the student pages not at all; until then the portal works at `/business` on the main address.

### Production checklist

- Supabase free projects pause after a week of inactivity; upgrade to the Pro plan (USD 25/month) before real users arrive, which also adds daily backups.
- Supabase's built-in email sender is rate-limited (a few emails per hour). For real sign-ups configure **custom SMTP** (Resend, Postmark, Brevo, SendGrid all have free tiers) under Authentication → Emails → SMTP Settings.
- Keep "Confirm email" enabled so only real mailboxes can sign up. Sign-ups are already limited to the university domains stored on the `universities` table.
- Map tiles come from OpenStreetMap, which is fine for a student site. If traffic grows, set `NEXT_PUBLIC_MAP_TILE_URL` to a MapTiler or Stadia tile URL with your key (both have free tiers).
- Turn on **Vercel Analytics** (free) in the Vercel dashboard for traffic numbers.
- Never expose the `service_role` key in the app. The website only uses the anon key; row-level security does the rest.

## 3. Moving to iOS and Android later

Nothing in the backend has to change, and the shared package already works in React Native: it was verified by creating an Expo SDK 57 app inside a copy of this monorepo, importing `listApartments`, `apartmentSchema`, `formatPrice` and `timeAgo` from `@apartment-book/shared`, type-checking it, and producing a Metro/Hermes bundle. The steps:

1. Scaffold the app inside the monorepo:
   ```bash
   npx create-expo-app@latest apps/mobile --template blank-typescript --no-install
   ```
2. Add these to `apps/mobile/package.json` under `dependencies`, then run `npm install` from the repository root:
   ```json
   "@apartment-book/shared": "0.1.0",
   "@supabase/supabase-js": "^2.115.0"
   ```
   Expo configures Metro for monorepos automatically (SDK 52 and newer). Next.js and Expo both use React 19.2; if npm ever ends up with two React versions (symptom: "Invalid hook call"), pin the same `react` version in both apps.
3. Create the Supabase client the same way as `apps/web/src/lib/supabase/client.ts`, storing the session with `expo-secure-store` (see the Supabase Expo guide), and add the URL and anon key to `app.json` `extra` or an `.env` file.
4. Reuse the shared code in screens:
   ```tsx
   import { listApartments, formatPrice, type ApartmentWithOwner } from "@apartment-book/shared";
   const page = await listApartments(supabase, { universityId, sort: "newest" });
   ```
   Chat uses the same `supabase.channel(...).on("postgres_changes", …)` subscription as `apps/web/src/components/messages/chat-window.tsx`. Three rules learned the hard way, all encoded in `apps/web/src/lib/supabase/client.ts`: set the user's token on the realtime socket before a channel joins (a channel that joins before the session is loaded stays anonymous and row-level security hides every event), give every subscription a fresh channel name, and pass `postgres_changes_options: { wait: true }` so `SUBSCRIBED` means the server is actually streaming. Photo uploads call `uploadImage` with an `ArrayBuffer` read from the picked image (`await fetch(asset.uri).then((r) => r.arrayBuffer())`).
5. Add `"dev": "expo start"` and `"typecheck": "tsc --noEmit"` scripts so Turborepo picks the app up, then ship with **EAS Build**. You will need an Apple Developer account (USD 99/year) and a Google Play developer account (USD 25 once). Push notifications for new messages can be added with Expo Notifications plus a small Supabase Edge Function triggered on message insert.

Until then, the site already works as an installable web app: on a phone, "Add to Home Screen" gives it an icon and a full-screen experience.

## Regenerating database types

`packages/shared/src/types/database.ts` is written by hand to match the migration. If you change the schema, either edit it or generate it with the Supabase CLI:

```bash
npx supabase login
npx supabase gen types typescript --project-id <your-project-ref> > packages/shared/src/types/database.ts
```

## Ideas for later

Map view with pins (Google Maps or Mapbox), university email verification badges, reporting/blocking users, saved searches with email alerts, push notifications, ratings for sellers, and an admin dashboard for moderation.

## The Master Admin Portal: sections

The staff app (`apps/admin`; shown as the UniBuzz Master Admin Portal since 2026-11-26, CampConnect Admin before) is
organised in ten sections, defined once in `apps/admin/src/lib/sections.ts` and
rendered by the sidebar (`components/shell/admin-nav.tsx`: title and what the section holds) and by the tab strip under
each page title (`components/shell/section-tabs.tsx`). A section is a grouping of existing routes, not a route: every
page keeps its path, so deep links and the browser check (`apps/admin/e2e/admin.mjs`) still work. Who sees a section, a
tab or a page is one table, `lib/permissions.ts` (default deny): the sidebar and the tabs read it through the shell's
`PermissionsProvider`, and every page passes its permission to `requireStaff`; the database checks each call again.

| Section | Pages | Reads and writes |
| --- | --- | --- |
| Dashboard `/` | KPIs, alerts (failing media jobs, failing feeds, staff without a second factor, the last owner, an ad over 48 h in review), pending decisions (reports, auto-hidden items, appeals, organizations, businesses, ads) | migrations 16, 41 (`console_queue_counts`), 61 (`events_console_counts`), 63 (`console_business_overview`, admins with the business role), 64 |
| Users `/users` | Accounts (an organization's own account marked, with where its registration stands, and reviewed on its page), Suspensions, Verification (`?filter=unverified`: email unconfirmed or campus unset; migration 65), Organization approvals (a tab to `/organizations?show=awaiting`, with the count), Staff accounts | `admin_users_list`, `admin_user_get`; `events_console_organizations` for the marks (migration 82) |
| Moderation | Reports `/reports`, Appeals `/appeals` (blind review: `console_appeals`, `console_decide_appeal`; never one's own action; suspensions and bans for admins), Automatic hiding `/flagged` | migrations 15, 16, 41, 64 |
| Content | Hidden content `/content`, Events `/events` (hide, cancel, restore: `events_console_events`, `events_console_set_event`), Organizations `/organizations` (every organization by standing; Verify or Unverify, Hide or Restore) | migrations 16, 61, 82 |
| Universities `/universities` | Requests: students' requests for missing universities (waiting, added or linked, declined); approve (never with an email domain), link to a listed university, decline, with the reply the student reads; owners and admins | migration 70 (`console_university_requests`, `console_decide_university_request`) |
| Business & Ads `/business` | unchanged (its own tabs) | migration 63 and Business v2 |
| Analytics `/analytics` | unchanged (Platform = growth and engagement, Ads, Revenue) | migration 63 |
| Operations | Media jobs `/media`, System health `/operations/health` (`console_system_health`, migration 65), Email `/operations/email` (whether invitations can be sent, the invitations and their emails) | CampConnect Admin's media and staff functions, migration 65 |
| Support | Requests `/support` (organizations awaiting verification, those staff can decide now first: `events_console_organizations`, `events_console_set_organization`; businesses and appeals counted), Appeals, Issues `/support/issues` (failing media jobs, calendar feeds failing to sync) | migrations 15, 61, 63 |
| Administration | Staff `/staff`, Audit log `/audit`, Security `/security`, Settings `/settings` (admins: the Buzz rule packs through `console_rule_packs` / `console_set_rule_pack`; the sign-up domains, read-only; where the rest lives) | migrations 14, 15, 41 |

**Audit log** (`/audit`, migration 71): `console_audit_feed()` merges the team's log (`staff_audit_log`), Trust &
Safety's (`audit_log`) and businesses' (`business_audit_log`) newest first, with a keyset cursor, each log's rules for
moderators kept; owners and admins also see, on staff entries, where the action came from (`audit_request_context`,
filled by triggers on the three logs for staff actors only: the gateway's address and browser, the address, browser and
page the portal's server reports in its `x-portal-*` headers from `lib/request-context.ts`, the endpoint, the session).
Without 71 the page shows the team's log alone.

**Content-Security-Policy** (`lib/csp.ts`, set by `proxy.ts` on every response): scripts only by a fresh per-response
nonce with `'strict-dynamic'` (no inline scripts or eval in production), inline styles allowed, images, connections and
forms limited to the app, the Supabase project, Mux, Google avatars and Google sign-in; no framing. Every page renders per
request (the root layout awaits `connection()`), and `instrumentation-client.ts` runs zod jitless so it never tries eval.

The staff console functions are called through `apps/admin/src/lib/console/server.ts` (reads) and
`lib/console/staff-actions.ts` (writes, each checked in the app and again in SQL, where the audit rows are written).
A page whose function the database lacks shows "Database update needed" with the migration's name instead of failing.

