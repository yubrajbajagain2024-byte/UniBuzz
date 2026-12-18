# UniBuzz

**A private social network for university life — connecting students, clubs, events, campus news, housing, and the student marketplace in one place.**

## What UniBuzz is

UniBuzz is a **social network for verified university students**. Students connect with each other and with their campus: they post photos, videos and reels, talk anonymously in Buzz, follow each other, and message friends, groups and their classes. Each university is its own private community, where students mainly see their own campus's people, clubs, events, discussions and news.

It launches first at **Texas State University (TXST)**, with plans to expand to campuses worldwide.

**Signed in only.** Like Facebook and Instagram, nothing inside UniBuzz shows before you sign in with a confirmed
university email. Signed out, the website and the app open on Log in, and only Sign up, Forgot password and the public
pages (Privacy Policy, Terms of Service, Community Guidelines, Help & Support) open besides; a returning session goes
straight to Home, and logging out or a session that ends goes back to Log in. The website's `proxy.ts` and its
signed-in layout send everyone else to `/login` (the public paths are `isSignedOutPath()` in
`packages/shared/src/auth.ts`); the app's `_layout.tsx` guards every screen with `Stack.Protected`; and the database
refuses the API's signed-out role everything but sign-up's lookups (migration 79), so neither a typed address nor a
direct API request gets around the pages. A link opened while signed out (a post, a profile) opens after
logging in, on the website (`?next=`) and in the app (`+native-intent.tsx`). Uploaded photos are private too (see
"Photos" below). Every password field has an eye button to show or hide it.

**Mission:** connect students, clubs, organizations and campus communities in one place, so university life is more social, more connected and more convenient.

Facebook began as a network for college students and then became a network for everyone. UniBuzz brings back that university-only feel. It isn't a general social network, and it isn't an apartment or marketplace app. It's the digital home of campus life.

### The core: the social network

This is the product. New work, navigation and wording should start here.

| Feature | What students get |
| --- | --- |
| **Orbit** | The personalized home feed (the For you feed): photos, videos, posts and reels from their campus. |
| **Buzz** | Anonymous campus talk in separate Campus and Global feeds, with polls, per-thread aliases, votes and replies, moderated by Trust & Safety. |
| **Reels** | TikTok-style short videos, full screen. |
| **Profiles and following** | University-verified identities with major, graduation year, bio and classes, followers, and privacy controls. |
| **Messages** | Private chats, group chats and automatic class group chats, with voice messages, replies and view-once Snaps. |
| **Search** | Find students to follow first, plus the listings on Explore. |

**Coming next**, and part of the core:
- **Clubs and organizations:** pages to follow and join.
- **Campus events:** activities, club meetings, career fairs and hackathons.
- **Campus news:** university and student news.
- **Calls:** audio and video calls in any chat. They are built and paused behind a "Coming soon" label.

### Supporting features: tools for campus life

These help with everyday student life and keep students in their community. They live together on the **Explore** tab and support the social network rather than define it.

| Tool | What it does |
| --- | --- |
| **Housing** | Apartments and subleases near campus, including listings from local apartment communities. |
| **Roommates** | Posts from students who have a room to share or are looking for one. |
| **Marketplace** | Buy, sell, trade or give away furniture, electronics, textbooks, bikes and more. |

### Three connected platforms

1. **UniBuzz:** the social network for students, as an app for iOS and Android and a website.
2. **UniBuzz Business:** a portal at `/business` for local businesses, from apartment communities to restaurants, cafés, shops, startups and services. They post updates, products, deals and events and housing listings, run Sponsored ads in For You, Reels and Housing after the UniBuzz team's review, answer student inquiries (students always write first), read analytics and run a team with roles (Business v2, migrations 49 and 50).
3. **CampConnect Admin:** managing users, businesses, content and platform security. It covers the staff console at `/admin` on the website (see [Buzz (anonymous)](#buzz-anonymous)) and the separate CampConnect Admin staff app (see [Admin app (CampConnect Admin)](#admin-app-campconnect-admin)).

### Business model and design

The student platform is free. Revenue comes from businesses: advertising, promoted posts, paid listings and partnerships. Sponsored content is always labeled.

The design is modern, minimal and Apple-inspired, combining the best of Instagram, TikTok, Reddit and Discord.

### Product direction for developers and AI assistants

- **Social first.** Lead with people, posts, Orbit, Buzz, Reels and messages. Housing, roommates and the marketplace are supporting tools, so don't let them set the app's identity, navigation or wording outside Explore.
- **Campus first.** Every feature belongs to a university community, and only verified students join, with a university email.
- **Businesses stay off the social side.** They can answer students who contact them but never start a conversation. "Sponsored" appears only on paid promotions, and "Verified Partner" only on businesses that have been checked.
- **Legacy names.** The product was called CampConnect until 2026-10-26 and is now **UniBuzz**; the separate staff app keeps the name CampConnect Admin. The project began as an apartment finder called "Apartment Book". That name survives only in identifiers: the package names (`@apartment-book/shared`), the app's slug, URL scheme and bundle ID (`apartmentbook`), the Vercel project and old migration comments. They're history, not direction. Don't rename them, because that would break builds, deep links and the database history.

### Long-term vision

Become the main digital community for university students worldwide: one place to meet people, join clubs, find events and opportunities, follow campus news, and handle everyday student life, from housing to buying and selling.

## Technology

Built with **Next.js 16 + TypeScript + Tailwind** for the website and **Expo (React Native)** for the iOS and Android app, on top of **Supabase** (Postgres, auth, realtime chat, image storage). The backend is a hosted service that the apps talk to directly, and all data-access code lives in a shared package, so the website and the app share everything except their screens.

### How the app is organized

The layout follows the Facebook pattern: a top bar with three tabs (Home, Explore, Messages) plus the search box, a create menu and a profile menu; on phones the bar is Home, Explore, Messages, Events, Profile at the bottom of the screen (the app's bar is icons only: Home, Explore, Create, Messages, Profile, with the Events calendar, Search and a Notifications bell that opens every notification in Home's top-right corner). Search finds people by name first (with a Follow button on every result), then apartments, roommates and items. Home itself has three top tabs, Orbit | Buzz | Reels (in the app under a UniBuzz wordmark, Instagram style; Posts is a fourth section that keeps its feed and its `/?tab=posts` address on the website but has no tab), see [Home feed](#home-feed); the Explore tab holds Housing (apartments), Roommate and the Marketplace side by side, see [Housing](#housing).

The sections below describe how each feature is built, the social network first and the Explore tools after it, then setup and deployment.

## Feature map

| Feature | How it is built |
| --- | --- |
| Home feed | Three swipeable tabs, Orbit first (Posts keeps its section and address without a tab). Posts and reels are `feed_posts` rows with likes, comments and saves; Buzz threads live in `buzz_*` tables that the API cannot read directly, only the `buzz_*` database functions can. The Orbit blend (posts and reels; Buzz stays on its own tab) is pure code in `packages/shared/src/for-you.ts`. See [Home feed](#home-feed) |
| Following | Follow people from their profile, like Instagram. Every profile shows follower / following counts to everyone, but who follows whom is private: on your own profile the counts open your Followers and Following lists, on anyone else's both open one list, Mutual friends (the people who are friends with both of you, by name), with a note that their followers and following are private; signed out, you are asked to log in instead. Home → Posts has a "Following" filter with only the posts of people you follow (in the app, a row of the feed dropdown in the Home top bar), and a notification tells you when someone starts following you; blocking someone ends the follow both ways. Migration 14 (`supabase/migrations/20260923000000_follows.sql`) adds the `follows` table and the `follow_stats` / `following_posts` functions; migration 21 (`supabase/migrations/20261010000000_private_follow_lists.sql`) lets only the two people in a follow read it (the counts come from `follow_stats`: the same totals for every viewer, whoever they have blocked, so a block cannot be used to find out whom someone follows) and adds the `mutual_friends()` function. The view each person gets and its wording live in `packages/shared/src/profile.ts` (`followListView`), the query in `listMutualFriends` |
| Profile | TikTok style, the same on the website (`/profile/[id]`, `/profile/me`) and in the app (the Profile tab and `/profile/[id]`): the photo (yours with a "+" to change it), then three lines in this order: the full name, the major, class year and university ("CS ’28 @ Texas State University": `profileStudyLine()` and `majorAbbreviation()` in `packages/shared/src/profile.ts`, which shortens "Computer Science" to CS and keeps what was typed short already) and the bio; under them the @username with a QR button, Following · Followers · Likes (every like on their posts, reels and listings), Edit profile / Share profile / Find friends on your own profile and Follow / Message / ••• (block, report) on someone else's, then the tabs Posts, Classes, Reels, Saved, Liked and Listings over a three-column grid with view counts (in the app the tabs are icons with a sliding underline, and the open one carries a mark of who can see that section: a lock, two people or a globe). Listings holds their apartments, roommate posts and items for sale, each square with its kind and title (on the website the owner also sees the rented, sold or found ones, marked so). Every profile gets an @username made from the name, changed in Settings (unique; 3 to 30 letters, numbers, dots and underscores); people search matches it too. Classes are listed per semester (this one first, up to 12 each) with a section, the days and times it meets and the room; your own are added from two boxes, the subject and the course number ("CS" and "3358", kept as the one code "CS 3358" the database checks: `joinClassCode` and its checks in `packages/shared/src/profile.ts`), and the form closes once the class is in, a line by "Add class" saying so until the button brings the form back; in the app a hold on a class card offers Edit (the same form, filled in; `updateProfileClass`) and Delete, which asks first, while the website keeps its remove cross; listing a section puts you in its course chat, a group chat shared by everyone at your university taking that section that semester (the first classmate's listing creates it, removing the class leaves it, and a notification tells you about both). Who can see Classes, Saved, Liked and Listings is each person's choice of Everyone, Friends (people you follow who follow you back) or Only me, set from the line at the top of the tab or in Settings → Privacy; the defaults are Friends for Classes and Only me for Saved, Liked and Listings (migration 37), and a visitor without access (or anyone blocked either way) gets no tab for that section at all: no icon, no lock, and its address opens Posts. The owner always sees every tab. The listings themselves stay public in Explore; the setting covers the profile's Listings tab. Pin up to three of your posts or reels to the top of the grid from their ••• menu (in the app also by holding the square). Share profile, or the QR button, opens a sheet with the QR code of the profile's web address, Share and, on the website, Copy link. Migration 18 (`supabase/migrations/20260927000000_profile_page.sql`) adds `profiles.username` and the three visibility columns, the `profile_classes` table, `feed_posts.pinned_at` (three pins at most, checked by trigger) and the `profile_stats`, `post_view_counts`, `profile_section_access`, `profile_saved_items` and `profile_liked_items` functions; likes stop being readable row by row, so counts come from `post_like_count()` and the "Liked by" faces from `post_likers_many()`, which honours each liker's Liked setting. The wording and helpers live in `packages/shared/src/profile.ts`, the queries in `packages/shared/src/queries/profile-page.ts` |
| Comments | Under every post, reel and apartment (roommate posts and Marketplace items have none: their posters are reached in private, through the Inbox button, in the app and on the website alike; `hasPublicComments()` in `packages/shared/src/share.ts`), TikTok style: a "N comments" header with a Top / Newest sort (`COMMENT_SORTS` and `threadComments(…, { sort })` in `packages/shared`: Top puts the most-hearted first, replies always stay oldest first), each comment as avatar, name (the post owner's carry an "Author" tag), text, time and Reply, with a heart and its count and a thumbs-down on the right (hearts are counted; a dislike stays private and only moves the score); threaded replies (answer a comment and it nests under it, folded behind "View N replies"; the indent stops at three levels, `COMMENT_MAX_DEPTH`); hold a comment for Reply, Report, Block or Delete (your own comment or any comment on your post; its replies go with it); and a notification for the author of the comment you answered ("… replied to your comment"; the post owner keeps the usual "commented on your post", one message when they are the same person). Migration 15 (`supabase/migrations/20260924000000_comment_threads.sql`) adds `post_comments.parent_id` and `score` (the sum of the votes, kept by trigger), the `post_comment_votes` table (readable like `post_likes`, written only through the `post_comment_vote()` function: 1 up, -1 down, 0 clears) and the reply notification; migration 16 (`supabase/migrations/20260925000000_comment_likes.sql`) adds `post_comments.likes` (how many people hearted it, kept by trigger) and has `post_comment_vote()` return the score, the likes and your vote |
| Sharing | In the app, the Share button on posts and reels and the Share item in every listing's ••• menu (apartments, roommates, marketplace) open a sheet of your friends; on the website, the Share button on posts and reels (video tours of apartments and roommates included) and on apartment cards that carry a video does, while the ••• "Share post" item still copies the link or opens the system share. The sheet is Instagram style: the people you follow who follow you back (blocked people never show), with a search box. Pick one or more, add an optional note and Send: each friend gets a direct message carrying the post as a card (its picture, author, caption or title, and "View post" / "View reel" / "View listing"; in the app a post with a picture is a photo bubble the size of a sent photo, the author and the words on a shade along its bottom) that opens it, with the note as a normal bubble under it. The sheet also offers "Copy link" on the website, plus "Share to…" (the system share sheet) in the app and in phone browsers that support it. The card's link is always rebuilt from the shared thing's type and id, and the database refuses any other link, so a hand-made message cannot turn a card into an outside link. Migration 17 (`supabase/migrations/20260926000000_shared_posts.sql`) adds `messages.shared_post` (a snapshot of what was shared), lets a message carrying a share have no words (the inbox and the notification then read "Sent a post", "Sent a reel" or "Sent a listing") and adds the `list_friends()` function; the snapshots are built in `packages/shared/src/share.ts` |
| Messaging | Supabase Realtime over `conversations`, `conversation_members`, `messages`. Device push tokens stored in `device_push_tokens` for the future apps. The app's inbox has two pages, Chats and Groups, side by side like Home's (a swipe or a tap on a label, with the same knock), and All \| Unread \| Requests pills: a direct chat that someone you don't follow started with you sits under Requests until you reply (or follow them). No table holds this: it is read off the chats, `follow_stats` and whether you have written in each (`conversationsWrittenIn` in `packages/shared/src/queries/messages.ts`), so it is the same on every device |
| Calls | Audio and video calls in every chat, direct and group (class groups included), from the app (see [Calls](#calls)). The database keeps the call (`calls`, `call_participants`, migration 35) and writes its row into the chat (`messages.call`, following the call live: "Calling…", "In progress", "Audio call · 3:24", "Missed video call"); the sound and picture travel over [LiveKit](https://livekit.io), with a token minted by the `livekit-token` Edge Function only for someone the database has in the call. The website shows the call rows and says calls are made from the app |
| Activity status | Instagram style, the same in the app and on the website: under the other person's name at the top of a direct chat (the Messages page and the desktop chat dock on the website), a small green dot and "Active now" while they are online, otherwise when they were last active ("Active 1 min ago", "Active 3 hours ago", "Active yesterday" for the day before today, "Active 2 days ago", redrawn every 30 seconds and asked again every minute while the chat is open, and whenever they send a message), or no status at all when there is nothing to show (the website's chat header then says "Direct message", as before). Group chats keep "N members". Who is online comes from Supabase Realtime Presence on a private channel, `presence:active` (`PRESENCE_TOPIC`), that only signed-in people who show their activity status may join (the green dots on avatars, the app's online friends row and Roommates' Online now come from it too, leaving out people blocked either way, from `blocked_either_way_ids()`). The app going to the background stamps the time and stops appearing there at once (no timer runs in the background on a phone, so a grace would last until the server dropped the silent connection); a hidden browser tab does the same 15 seconds later on a computer (a quick look at another tab changes nothing for anyone), and at once on a phone or tablet or when the browser freezes the page. Back in front, they stamp first and appear once that stamp confirms the status is still shown; after a dropped connection that outlasted the last stamp they stamp again before appearing; in front, the time is stamped and the block list read again every minute. Logging out leaves the channel at once. Exact last-active times live in `user_activity`, a table the API can neither read nor write: `activity_status()` answers only while you show your own status (hide yours and you see nobody's), they show theirs and neither of you has blocked the other: for anyone you share a chat with, whether they are recent (so "Active now" can show, as their green dot does anyway), and their time, cut to the minute, only once they have written to you in a chat you are both in, since you joined it (an empty chat, a group someone made with everyone, or what a group said before you joined is not enough). "Active now" needs presence and a recent stamp both, since anyone on the channel could claim presence for someone else. Settings → "Show your activity status" turns it off: it deletes your time, and your devices stop marking messages "Delivered" (people see "Seen" once you read something new). Only that switch turns it back on (`set_show_active_status()`), so a stale Settings save from an installed old build cannot undo a hide. Migration 22 (`supabase/migrations/20261011000000_activity_status.sql`) adds the table, the `touch_activity()`, `activity_status()`, `blocked_either_way_ids()` and `set_show_active_status()` functions and the Realtime Authorization policies of the channel, retires the public `profiles.last_seen_at` (emptied and never written again; old builds still read it), makes `mark_delivered_all()` do nothing while you hide your status and `mark_conversation_read()` change nothing when there is nothing new to read (opening a chat no longer tells its members when you had the app open), dates every message no later than when it is sent (one dated ahead used to stay "new" and keep "Seen" and "Delivered" moving), lets chat members change only their own receipts and a group's name (no moving a membership into another chat, no turning a direct chat into a group), lets a notification be changed (`read_at` only) or deleted only once it shows, and grants `profiles` and `notifications` to the API column by column so their system columns (`xmin`, `xmax`, which traced who wrote or locked a row and when, down to anonymous Buzz replies and when they were made) are unreadable. The labels live in `packages/shared/src/activity.ts`, the presence store and the queries in `packages/shared/src/queries/presence.ts` |
| Login | `@txstate.edu` only. The allowed domains live on the `universities` table (`email_domain`), the sign-up form validates against them, a `before insert` trigger on `auth.users` rejects everything else, and new users are attached to their university automatically. **Sign-up is a short flow** for students and professors (migration 84, live on production since 2026-12-17; [docs/technical-reference.md](docs/technical-reference.md), "The sign-up flow"): role, then the account with the university shown from the email's domain and the address confirmed by an emailed code, then studies, courses from the university's catalog, hometown and high school (suggestions only unless the person shows them) and the profile, each skippable, then people and organizations to follow. **Forgot password** (website and app) emails a link that lands on the website's `/reset-password`, which reads the link's session from the address and sets the new password; a link lasts an hour and one use, and an expired one says so (`packages/shared/src/auth.ts`). The app's own `reset-password` screen serves a link that opens the app and Settings → Safety & Security → Change password. Supabase's answers are said in plain words that never reveal whether an account exists ("That email and password don't match" for a wrong password and an unknown email alike). |
| Housing (Apartments and Roommates) | One main tab, labelled Explore in the bar, two slidable halves with the Marketplace as a third page after them (see [Housing](#housing)). Postgres tables with PostGIS: campus and listing coordinates, `apartments_within(university, radius)` for "within 2 miles of campus", distance filled by a trigger. Map view and location picker use Leaflet + OpenStreetMap (free); address search uses Nominatim through `/api/geocode` |
| Events | The website's fourth tab (Home, Explore, Messages, **Events**, Profile); in the app, the calendar beside the magnifier in Home's top bar. A campus's events from two sources: the university's own calendars (ICS and RSS feeds staff add in the console at `/admin/events`; the website syncs them, `apps/web/src/lib/events-server`) and verified clubs, student organizations and departments, which any student can create and staff verify; an unverified organization's events show to its members alone. **For you** ranks upcoming events with one deterministic formula (`rankEvents` in `packages/shared/src/events.ts`: picked interests and the categories someone keeps saving, followed organizations, how soon, how many saved or opened it); **All events** is time order under day headings; both take the date pills (Upcoming, Today, This week, Weekend), the category pills and the search box. Save, Share (the website's `/events/<id>`), a registration link, and follow an organization. Migration 61 (`20261113000000_events.sql`): `organizations`, `organization_members`, `organization_follows`, `event_feeds` (closed to the API), `events`, `event_saves`, `event_interests`, `event_engagement`, `universities.timezone`, the `events_console_*` functions. See [Events](#events) Likes, comments and Going (who is going, every name seen by everyone signed in who may see the event) on every event card and page since 2026-11-25, with migration 69 (not on production yet) On branch `organization-accounts` (migration 82, not on production as of 2026-12-16): organizations sign up for accounts of their own, students post events too, and the tabs are For you, Official, Unofficial: [docs/technical-reference.md](docs/technical-reference.md), "Organization accounts and students' events" |
| Marketplace | Same listing pattern with a `category` field; the third page of the Explore tab. No payments |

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


### Stories

A story is one photo or video shared for **24 hours**, Instagram's way. In the app, a tray of rings sits at the top of Orbit's feed, under Home's Orbit | Buzz tabs, and scrolls away with it (Instagram's way): **Your story** first (your photo with a +; once you have one, your ring, which opens it), then everyone whose stories you may see, those with something unseen first in the aurora ring, the rest in grey. A tap opens them full screen: a photo for five seconds, a video for its length (60 seconds at most), a bar for each along the top; tap right to go on, left to go back, hold to pause, swipe sideways to the next person, pull down to close. Your own stories show how many people have seen each, a tap on which lists them, and a bin to take one down. A story is shared from the publish screen of the + create flow: **Your story** beside Post, with the post's own audience choice (**Texas State**, **Global**, **Friends** or **Selected people**) and editing tools; each photo and video becomes a story. The website shows no stories yet.

Migration 58 (`supabase/migrations/20261110000100_stories.sql`) keeps every rule on the server: `stories` with a restrictive select policy that applies migration 44's audience rule (`can_see_story()`: campus by the verified email domain, friends both ways, `story_viewers` for selected people, written by `set_story_viewers()`), the expiry and blocks; a trigger stamps the author, the time and the 24 hours whatever the client sent; only the author deletes, nothing updates; `story_views`, written by `mark_story_seen()` alone (once per viewer, never the author's own, never for a story the viewer may not see), read in full by the author and one's own rows by a viewer; `stories_sweep()` deletes stories a day past their expiry (pg_cron hourly). `supabase/tests/stories.test.mjs` runs all of it in PGlite; `packages/shared/tests/stories.test.mjs` the tray's order and the viewer's timing.
## Calls

**Paused and hidden for the launch** (since 2026-11-02, to hold down operating costs; at first because no iPhone build could carry calls without an Apple Developer Program membership). Nothing of calls shows in the app: no Audio call or Video call in a direct or group chat's bar (Info stands alone), no Join banner, no ring and no incoming-call screen, and a link to the call screen opens Messages; Android gets no Calls notification channel. A call made before the pause keeps its row in the chat as history that a tap no longer calls back (long press still offers the message's actions), as the website shows calls. Nothing is written to the database and no ring is listened for (`CALLS_PAUSED` in `apps/mobile/src/lib/calls.ts`). Everything below stays in place, deployed and tested (the screens, the database and the call records, the `livekit-token` function and its LiveKit secrets, the native modules and their config); migration 66 (`20261118000000_calls_paused.sql`, first written as 64; on production since 2026-11-05) makes the database refuse as well: `guard_calls_paused()`, before insert on `calls`, refuses every new call whoever asks, and the calls still open when it ran were ended (a ring missed, a call in progress completed), while `start_call()` and its grants stay unchanged. Calls come back, when the owner decides, with 66's rollback and a build bundled with `EXPO_PUBLIC_CALLS_ENABLED=1`. The rest of the app runs in Expo Go.

Audio and video calls, FaceTime style, in every chat: a direct chat rings one person, a group (a class group too) rings everyone in it, and anyone can join a call that is going on. The chat's top bar has **Audio call** and **Video call** beside Info; a call opens on its own dark stage with the other person's video (or their photo) filling the screen and your own camera in a small window, a grid for a group (the people it is still ringing faded, "ringing" under their names), their name and the call's standing at the top ("Calling…", "Connecting…", the running time) and a glass bar of controls along the bottom: mute, speaker, camera on and off, flip camera, the people in the call (a group), and the red End button. The caller hears a ringback; the phone being called rings and buzzes (respecting the silent switch) and shows a full-screen incoming call with the caller's photo and Decline / Accept over whatever is on screen; a ring that nobody answers within 45 seconds stops on its own and the call is missed. Every call is a row in the chat, the same on both sides and on the website, that follows the call live and reads, once it is over, "Audio call · 3:24", "No answer" (for the caller), "Missed video call" (for whoever did not pick up, in red, with a `call` notification), "Video call declined"; a tap on it calls back, or joins the call if it is still going on, and a glass pill under the chat's bar offers to **Join** a call going on in the chat that you are not in. Leaving the call screen in any way hangs up; when everyone else has left, yours ends too.

The database keeps every call and who stands where in it (migration 35, `supabase/migrations/20261028000000_calls.sql`): the `calls` and `call_participants` tables, readable only by the chat's members, written only through `start_call()`, `answer_call()`, `decline_call()` and `leave_call()` (`get_call()` and `current_call()` read them with the participants' names and photos); `messages.call`, the call's row in the chat, is written only by those functions (a trigger refuses it from the API) and updated as the call goes on, so the chats and the inbox preview follow it live over the existing realtime channel; a ring that was never answered is closed as missed by the next call anyone makes (`expire_stale_calls()`, 60 seconds on), and an active call left hanging is closed after 6 hours; the call's own message sends no "new message" notification, and only a missed call sends one (`call`, deduplicated per call). `supabase/tests/calls.test.mjs` runs all of it in PGlite (ringing, answering, declining, cancelling, the ring running out, a group where some decline and some join late, strangers and the API refused, the row's text on both sides); `packages/shared/tests/calls.test.mjs` the row's wording.

The sound and picture travel over **LiveKit** (WebRTC, end-to-end over DTLS-SRTP), one room per call named by the call's id. The `livekit-token` Edge Function (`supabase/functions/livekit-token/index.ts`) checks the caller's session, asks the database with `get_call()` that they are in the call (state `joined`) and mints a two-hour token for that room alone; without a token nobody connects, so the chat's membership rules are the call's. To set it up: make a LiveKit Cloud project (free tier at cloud.livekit.io; or run a LiveKit server), then `npx -y supabase@latest secrets set --project-ref dskbzoqreandwwpxiplh LIVEKIT_URL=wss://… LIVEKIT_API_KEY=… LIVEKIT_API_SECRET=…` with `SUPABASE_ACCESS_TOKEN` set (the function itself is deployed with `npx -y supabase@latest functions deploy livekit-token --project-ref dskbzoqreandwwpxiplh`, no Docker needed; the Dashboard's Edge Functions page takes the same file). Until the secrets are set the function answers "Calls aren't set up on the server yet." and the call screen says so. `SUPABASE_ACCESS_TOKEN=sbp_… node apps/mobile/e2e/call-lifecycle.mjs` runs the whole signalling lifecycle against the live project with throwaway accounts, asks the function to check its key pair against LiveKit (`{"check": true}` answers whether LiveKit accepted a server token, never a secret) and reports whether a call token can be minted, leaving nothing behind. The apps' media module (`@livekit/react-native`, `@livekit/react-native-webrtc`, with their Expo config plugins in `app.json`: microphone and camera permission texts, background audio, Android's communication audio mode and Bluetooth permissions; the camera text is written twice, as `ios.infoPlist.NSCameraUsageDescription` and as expo-image-picker's `cameraPermission`, and the plugin's is the one iOS shows, so the two stay the same: video calls, taking photos and recording videos) is compiled only into the app's own builds, never into Expo Go: in Expo Go calls still ring, answer and show their rows, but no sound or picture flows, and the call screen says the build cannot carry calls. Ringing reaches a phone over realtime while the app is open (and any ring still waiting is picked up when the app comes back to the front, within the 45 seconds); a phone whose app is in the background or closed is rung by a push (migration 36: `start_call()` sends "Incoming video call · Maya is calling" to everyone it rings, with the app's own ring sound on the Calls channel, dropped unseen once the 45 seconds are over), and tapping it opens the incoming call in the app if it is still ringing. That is a notification, not a system call screen: the full-screen native ring of a locked phone (iOS CallKit with PushKit, Android's full-screen intent) is not built, and would need an Apple Developer account's VoIP certificate. In a call, an iPhone keeps the sound going in the background (`UIBackgroundModes: audio`) and pauses the camera, as every app's does; an Android phone keeps it only as long as the system lets a backgrounded app use the microphone (newer versions cut it after a while without a foreground service, which is not built either). A refused microphone or camera does not end the call: the screen says to allow it in Settings.

## Home feed

Home has three tabs in TikTok's layout, left to right: **Orbit | Buzz | Reels**; Posts is a section without a tab (`HIDDEN_HOME_SECTIONS`): its feed, its `/?tab=posts` address and every post feature stay, and Orbit keeps blending posts (and reels) in. They are swipeable: in the app the three pages sit side by side in a pager, and on the website a sideways touch swipe across the section body moves to the neighbouring tab (touch screens only; a multi-photo carousel keeps its own swipes). In the app the floating top bar over the feed has two rows, like X's: your photo in a teal-to-violet ring on the left, which opens your profile, the UniBuzz wordmark (`HOME_BRAND`) in the middle (it reads "Following" while that feed shows), and Search and the Notifications bell on the right (Search opens the people search; the bell opens the notifications screen and its badge counts the unread); then the three labels side by side in the middle of the second row, 24 points apart as in every tab row of the app (Explore's, Messages' and Events' too), highlighted like X: the active one bold with a rounded violet underline as wide as the label, sliding with the finger (in the app with no line under the bar: the tabs, the story tray and the feed read as one surface); moving between sections, by tap or swipe, plays no haptic. Under the labels sits a Campus | Global toggle, a small segmented pill whose thumb slides to the choice: Campus is your own university, Global every university (Following joins it only while Posts has a tab: it keeps Posts to the people you follow and moves to Posts); the row is not drawn for someone without a university. For now the toggle is hidden everywhere, under the labels and in the full-screen viewer (`SCOPE_TOGGLE_SHOWN` in `apps/mobile/src/lib/home-scope.ts` is `false`): the bar is just its first two rows and every feed stays on your own campus; the toggle's code is all kept, and setting the flag back to `true` brings it back. The bottom bar reads Home, Explore, Messages, Events, Profile on the website; the app's bar is icons only, Instagram's way: Home, Explore, Create, Messages, Profile, with Create in the middle opening the camera (Buzz keeps its pen, the menu under your photo its Upload), and Events and search are the calendar and the magnifier beside the bell in Home's top bar. Home's top bar has no "+", over Reels included. The bar scrolls like Instagram's: it slides up out of the way as the page on screen scrolls down and back the moment the page scrolls up, however far down it is (a swipe or a tap between pages brings it back too; Reels never moves it). Explore's Housing | Roommate | Marketplace row and the pills under it (the Marketplace's categories among them) do the same under its fixed top bar. The bottom bar floats over the content as a rounded glass pill (real liquid glass on iOS 26, a translucent fill elsewhere), and every tab keeps room clear under it; while a page of Home (For you, Buzz), Explore or Events scrolls on it collapses like Reddit's to a circle holding that tab's icon (Home's, Explore's or Events'), the other tabs fading, the "+" becoming the same circle opposite it, and it returns whole as soon as the page scrolls back (`apps/mobile/src/lib/tab-bar-collapse.ts`). The campus and the Following choice live only in that menu (`apps/mobile/src/lib/home-scope.ts`, shared by Orbit, Buzz, Posts and Reels): the pages have no filter chips of their own. Orbit is the landing tab and keeps the clean `/` address, the others live at `/?tab=buzz`, `/?tab=posts` and `/?tab=reels`. The order and the addresses come from `HOME_SECTIONS` and `homeSectionHref` in `packages/shared/src/constants.ts`, so the website and the app always agree.

| Tab | What it shows |
| --- | --- |
| Orbit | Posts and reels blended into one feed; anonymous Buzz threads are never part of it, they live only on the Buzz tab. `blendForYou` in `packages/shared/src/for-you.ts` spreads the reels between the posts in a fixed pattern (post, post, reel, post, post, post, reel, post), each kind keeping its own order (newest first), so a page looks the same on every device and every reload. Each kind is paged on its own (`FOR_YOU_PAGE`: 6 posts and 2 reels per page), so page two never repeats page one; a kind that runs short is skipped and the other fills in. Works signed out |
| Buzz | UniVerse's anonymous campus feed, ported whole: Campus and Global as separate feeds, per-thread emoji aliases ("☄️ Anon Comet"), Hot / New / Top, search, polls, photos or one video, each card's top reply, replies threaded like Reddit's (two levels on the website) and My buzzes, in the dark "Phosphor" look. Every buzz and reply passes the moderation engine before it is stored, and the `buzz_*` tables cannot be read through the API at all: only the `buzz_v2_*` database functions decide what leaves the database. See [Buzz (anonymous)](#buzz-anonymous) |
| Posts | Photo-first rows (in the app a post, on Orbit and on its own page, has its picture laid out as Instagram's Home feed lays one out since 2026-11-24: avatar, name and "<campus> · Oct 2" up top, the title and the words under them (since 2026-11-25), folded to two lines with "… more" at the end of the second (Instagram's; "less" once open), then the photo or video edge to edge, keeping its shape between 3:4 and 1.91:1 and cropped to that when taller or wider (a reel shows at 3:4 here and whole in the full-screen viewer; every slide of a carousel fills the first one's frame), heart / comment / share / bookmark (a carousel's position at the bottom of the picture: a white pill for the photo showing, dots for the rest, since 2026-11-25), "Liked by …". A roommate post and a Marketplace item keep the words first, then the photo in a rounded frame inset from the screen edges, and an apartment its YouTube-style card; their descriptions fold to two lines with "… more" too; no card box anywhere) with swipeable carousels, heart / comment / share / bookmark (the heart pops when tapped and a double tap on the photo likes with a big heart burst; in the app the like also buzzes the phone through `expo-haptics`), "Liked by …", a caption with hashtags, the newest comment and, behind the comment icon, the thread itself, TikTok style: "N comments" with a Top / Newest sort, a heart with its count on every comment (a dislike stays private), Reply, replies folded behind "View N replies", and a hold on a comment for Reply / Report / Block / Delete |
| Reels | Vertical full-screen video (reels and apartment video tours), one at a time, autoplay with a shared sound button on the website, with the sound always on and no sound button in the app; the heart in the side rail and a double tap on the video like it with the same heart burst (and buzz in the app), the comment icon opens the same thread in a drawer |

Checks for the Home feed:

| Check | How |
| --- | --- |
| The Orbit blend, the Home and Housing tab order and addresses, the snapshot a shared post carries into a chat (`packages/shared/tests/share.test.mjs`) and the profile helpers (`packages/shared/tests/profile.test.mjs`: semesters and classes grouped by term, class codes and usernames checked like the database checks them, the who-can-see wording, which follower list a viewer gets and its wording, grid squares) and calls (`packages/shared/tests/calls.test.mjs`: the call read from a message, durations, the inbox preview and the row's text on each side) and activity status (`packages/shared/tests/activity.test.mjs`: "Active 1 min ago" to "Active 2 days ago", "yesterday" by the calendar (also the nights the clocks change), never "0 min", a few minutes of clock skew, nothing before presence is known or without anything to show, "Active now" only with a recent stamp (and with no time for someone who has not written to you); the presence store on its private channel, with its readiness, appearing only while a fresh stamp is in, the grace before a tab stops appearing and leaving at once on a phone, coming back (no re-appearing after a hide made elsewhere), Realtime's presence-call limit, the minute heartbeat and block list, a status hidden on another device, a refused join, a session that ended and one only being renewed, rejoining after a close, a dropped connection short or long, people blocked either way; `activity_status` asked in batches of 100) (unit tests, no network, Node 22.18+) | `npm run test:shared` |
| Migrations, row-level security, Buzz v2 (`supabase/tests/buzz-v2.test.mjs`) and Trust & Safety (`supabase/tests/trust-safety.test.mjs`, see [Buzz (anonymous)](#buzz-anonymous)), following (`supabase/tests/follows.test.mjs`: the `follows` policies, `follow_stats`, `following_posts`, the follow notification, blocking, account deletion) and comment threads (`supabase/tests/comment-threads.test.mjs`: replies and their parent checks, `post_comment_vote()` and the score, the reply notification, deletion with its replies, blocking) and comment likes (`supabase/tests/comment-likes.test.mjs`: the hearts count only the likes, a dislike stays private, the counts belong to the server) and shared posts (`supabase/tests/shared-posts.test.mjs`: friends are mutual follows minus blocks, a share without words, the "Sent a post" / "Sent a reel" previews and notifications, plain messages unchanged) and the profile page (`supabase/tests/profile-page.test.mjs`: usernames, the who-can-see settings and their defaults, classes per semester, the Saved and Liked lists behind those settings with like counts unchanged, blocking, profile numbers, view counts, at most three pins) and private follower lists (`supabase/tests/private-follow-lists.test.mjs`: a follow readable only by the two people in it, the owner reading all of theirs, `follow_stats` giving every viewer the same totals whoever they have blocked (zeros only across a block with that profile), mutual friends (exactly the friends both have, by name; nothing signed out, on your own profile or across a block), `are_friends()` closed to the API while friends-only sections still open, and `list_friends`, `following_posts`, following, its notification and blocking unchanged) and activity status (`supabase/tests/activity-status.test.mjs`: `user_activity` closed to the API signed in and out, heartbeats that stamp only people who show their status (`touch_presence` from old builds too) and leave no trace on `profiles`, not even a lock, `profiles`' and `notifications`' system columns closed to the API (an anonymous Buzz reply can no longer be matched to its author or dated), the grant following whatever columns each table has, hiding deleting the time and stopping "Delivered", showing it again only through `set_show_active_status()` (a stale save cannot), `mark_conversation_read()` moving only for something new (a message sent dated ahead is dated when it was sent, so it cannot keep "Seen" or "Delivered" moving), chat members changing only their receipts and a group's name (even with no filter), a scheduled notification out of reach of filterless updates and deletes, `activity_status()` rule by rule (hide yours and you see nobody's, someone hiding theirs, blocked either way, no shared chat, an empty chat or a group nobody wrote in giving "recent" with no time, what a group said before you joined, leaving a group, cut to the minute, recent, 100 ids at most, refused signed out), `blocked_either_way_ids()`, `profiles.last_seen_at` emptied for good, and the presence policies against a stand-in realtime schema) and Snaps (`supabase/tests/snaps.test.mjs`: the private bucket and its upload rules, who a Snap can go to, every check in `send_snap()`, one message, preview and notification per person and none in a muted chat, the one view with its two minutes and `close_snap()`, expiry, blocking, a sender's account going, and `purge_snaps()` against stand-ins for pg_net and Vault) and calls (`supabase/tests/calls.test.mjs`, see [Calls](#calls)) and push (`supabase/tests/push.test.mjs`: every notification pushed once per device, the ring push with its channel, sound and 45-second life, a muted chat quiet, no tokens no request, the Vault access token, the API refused), offline in PGlite | `npm run db:test` |
| The website's Home and Housing on a desktop and a phone viewport, the top bar and the phone bottom bar, swipes, following (the Follow button on a profile, Maya's Followers and Following numbers opening your mutual friends instead of her lists, a log-in prompt there signed out, your own Followers and Following lists, Posts → Following) and the comment thread under a post (heart a comment and clear it, reply, the "N comments" header and its sort menu, delete the reply from its options menu) and sharing a post with a friend (the Share dialog offers Leo, whom the seed makes a friend, and not Maya; pick him, add a note, Send, then the card and the note in your chat with him) included, plus the carousel dots sitting above the heart / comment / share row, and the profile page (signed out: Maya's Following · Followers · Likes, @username, tabs, grid, no classes card above the tabs, CS 3358 on her Classes tab, her apartment on her Listings tab and her locked Saved tab; signed in: your own profile, and its Saved setting set to Everyone, seen from a signed-out visitor, and back to Only me) (Playwright) | seed data with `SUPABASE_ACCESS_TOKEN=sbp_… node apps/mobile/e2e/sim-seed.mjs`, start the site (`npm run dev -w web -- -p 3060`), then `BASE=http://localhost:3060 node apps/web/e2e/home-feed.mjs` (add `PLAYWRIGHT_CHANNEL=chrome` to use the installed Chrome instead of downloading Playwright's browser) |
| The app in the iOS Simulator (Maestro; `01-signed-in.yaml` also tours your own profile: Leo among your Followers, adds and removes a class, the Saved line, and on Maya's profile the empty Mutual friends list behind her Followers number and her Classes and Listings tabs) | the flows in `apps/mobile/e2e/flows/`: `e2e/run.sh e2e/flows/00-signed-out.yaml` from `apps/mobile`, with the same seeded data (see `apps/mobile/README.md`) |

## Buzz (anonymous)

Buzz is UniVerse's Buzz, ported whole into the app and the website: the same feeds, aliases, rules, moderation and look, running on Supabase instead of UniVerse's Express + SQLite server.

| Piece | Where |
| --- | --- |
| Buzz database: tables, aliases, the serializer, every read and interaction | migration 42, `supabase/migrations/20261103000100_buzz_v2.sql` |
| Trust & Safety: reports, the moderation queue, sanctions, appeals, the audit log, the staff console's functions | migration 41, `supabase/migrations/20261103000000_trust_safety.sql` |
| Moderation engine: rule packs, the private-info detector, policy, what the writer is told | `packages/moderation` (server only, never bundled into the app) |
| Write API for new buzzes and replies | `apps/web/src/app/api/buzz/**`, `apps/web/src/lib/buzz-server/**` |
| Types, copy, limits, helpers and the client calls both apps use | `packages/shared/src/buzz/**`, `packages/shared/src/trust-safety` |
| Screens | website `apps/web/src/components/buzz/**` and `/buzz/*`; app `apps/mobile/src/components/buzz/**` and `src/app/buzz/*` |
| Staff console | website only, `/admin` (`apps/web/src/app/(app)/admin/**`) |

What it does:

- **Two separate feeds, Campus and Global.** A buzz goes to exactly one of them. Hot, New and Top (Today, This week, All time), plus search.
- **Posts.** A buzz has an optional title (up to 100 characters) and text up to 500. It can carry up to 4 photos or one video of up to 60 seconds, or a poll. Polls have 2–4 options and run 1, 3 or 7 days. Their results stay hidden until you vote, and they unlock 24 hours after joining.
- **Aliases.** Everyone in a thread gets an emoji alias for that thread, such as "☄️ Anon Comet", with the original poster marked OP. The alias comes from a secret salted hash of the thread and the author, so the same person has a different alias in every thread.
- **The gate.** Before their first read, everyone accepts the Buzz guidelines. To ask everyone again, bump `BUZZ_GUIDELINES_VERSION` (`packages/shared/src/buzz/constants.ts`) together with `public.buzz_guidelines_version()`.
- **Campus extras:**
  - a daily Campus Prompt;
  - a campus with no buzzes yet shows Global (cold start);
  - campuses under 50 students get a "small campus" note in the composer and are never named next to a buzz.
- **Votes.** Up and down. A buzz or reply collapses at a score of −5 or less with at least 8 eligible votes. It is hidden for review at −10 or less with at least 12. Eligible votes come from accounts older than 24 hours that aren't muted. Authors get milestone notifications at 10, 25, 50, 100 and 250.
- **Replies.** In the app, a tree like Reddit's: each reply under the one it answers at any depth, with thread lines, Best / New / Old, folding, "N more replies", "Continue this thread" and a dot on replies new since your last visit (`treeParentId`, migration `20261108000000_buzz_reply_tree.sql`). The website, and the app on a database without that migration, show two levels; deeper replies are flattened and show who they are replying to.
- **Daily prompt.** Each day's prompt has one thread per campus and one on Global, owned by no one and titled with the prompt; answers go into it as replies by default, or as a buzz of their own, which carries the prompt as its title (one posted before the migration keeps a title its author wrote) and links to the prompt's thread. Migration `20261108000200_buzz_prompt_threads.sql`; the app shows it, the website shows prompt threads as ordinary buzzes for now.
- **Categories.** Posting a buzz, its author may pick one category (Confessions, Questions, Hot takes, Rants, Dating, Classes, Funny, Events, Housing, Careers), or none; cards and threads show it under the alias line. Nothing filters by it yet. The list is `BUZZ_CATEGORIES` (`packages/shared/src/buzz/constants.ts`), and the database refuses anything else; to change it, change both (migration `20261108000300_buzz_categories.sql` has the database's copy; `supabase/tests/buzz-categories.test.mjs` checks they agree).
- **Top reply.** In the app's feed and Buzz search, a card shows its thread's most upvoted reply under the buzz (3 upvotes and more up than down; never one that touched on self-harm, nor one you reported or from an anon you hid); a tap opens the thread at it. Migration `20261108000100_buzz_top_reply.sql`; the website does not show it yet.
- **My buzzes.** Your buzzes and replies with your buzz karma. Only you ever see this list.
- **The overflow menu.** Share or copy link, report, hide this thread, hide this anon in this thread, and delete (your own). There is no Block on Buzz, because a block filter would let you test who wrote what.
- **The look.** Buzz is painted in UniVerse's "Phosphor" incognito theme (lime `#c5f53b` on `#070908`) and nothing else. The tokens are `BUZZ_PHOSPHOR`. While Home rests on Buzz, your own photo in the header and tab bar is replaced by a neutral icon.

The anonymity firewall:

- **Closed tables.** The `buzz_*` tables cannot be read through the API. Every read goes through `buzz_v2_*` functions that build the outgoing JSON field by field, in one serializer. It sends aliases, never an author id, name or photo, and cuts times to the minute. Only the client functions are callable; every internal helper (the alias book, the author lookup) is revoked from every API role.
- **Jitter.** New threads publish 0–3 minutes late and replies 0–45 seconds late, so a buzz can't be timed against someone's activity. For the same reason Buzz has no realtime; the screens refresh every 30 seconds.
- **Held items.** Something held or hidden for review is shown only to its author. "Not found" looks the same whether an item doesn't exist, is held, or is someone else's.
- **Notifications** about Buzz never carry who acted or anything that identifies them. A reply notification quotes your own buzz, never the reply.
- **Media.** Photos are stored under `uploads/buzz/anon/<random>` with location and camera details removed, and that folder cannot be listed. Videos go through Mux with nothing linking them to the uploader.
- **Blind moderators.** The staff console shows content, never authors, and nothing a moderator does to a buzz shows on anyone's account page. Only an admin can unmask an author, and it takes:
  - a reason code;
  - a written reason of at least 30 characters;
  - the typed word UNMASK.

  The audit row is written before anything is revealed, the other admins are notified, and the identity masks again after 5 minutes. Admins are limited to 10 unmasks a day.

Moderation and Trust & Safety:

- **The write API.** Every new buzz and reply goes through the website's write API (`POST /api/buzz`, `POST /api/buzz/<thread>/replies`), which runs the moderation engine before anything is stored. The database accepts Buzz writes only from that server (service-role functions), so neither the app nor a script can skip moderation. Blocked text gets an explanation linking the Community Guidelines (`/guidelines`). Self-harm gets support resources as well.
- **Optional AI second pass.** With `MODERATION_AI_API_KEY` set, the server asks Claude (`claude-opus-5-5`) to re-check what the rules allowed, after the response has gone out. It can only escalate (flag for review). It never allows something the rules blocked.
- **Reports and sanctions.** Reports (12 reasons) go to the staff queue. Sanctions (warning, mute, suspension, ban) show on Settings → Account status, where the person can appeal once, within 14 days. A different staff member from the one who acted reviews the appeal.
- **Hidden at 10 reports** (migration `20261116000000_report_auto_hide.sql`, needs CampConnect Admin's schema, so production only). A post, reel, comment, apartment, roommate post, Marketplace item, buzz or Buzz reply that 10 different people report is hidden at once for everyone but its owner. This is a backstop on top of Trust & Safety's own thresholds, which still hide Buzz sooner. Profiles and messages are never hidden.
  - **Who counts:** one report per person and thing. A report counts only if Trust & Safety marked it eligible when it was filed (account 24 h+, trust not low, no sanction, not blocked, not the author) and is not about self-harm. The reporter must still be legitimate now: confirmed email, not banned, suspended or muted, trust not low. Blocking reporters afterwards does not cancel their reports.
  - **Never hidden this way:** content staff approved (Trust & Safety's rule: what they approved never hides automatically again). A buzz Trust & Safety hid itself is flagged too; one hidden by community votes or by hand in CampConnect Admin is not.
  - **What happens:** the item is flagged in `report_auto_hides` for CampConnect Admin and raised to P1 in the console's queue. The owner gets the usual "hidden while our team reviews it" notice. Both audit logs record it with no actor; neither a Buzz flag nor an anonymous listing's names its author.
  - **Review** (CampConnect Admin, or the console's Approve/Restore): restore, keep hidden, or delete (admins).
    - A restore dismisses the reports that hid the item, so the same people cannot hide it again: it takes 10 new ones. Dismissed reports also lower a reporter's trust, so a group whose reports keep being dismissed stops counting.
    - Keeping it hidden or deleting it closes the reports as actioned.
    - A review never closes a self-harm report (it is about the person, not the content) or a queue item about someone's wellbeing or on legal hold; an escalated item is closed only when an admin acts.
    - As in the console, nobody reviews content they wrote or reported, and a moderator cannot act on an escalated item or one on legal hold.
    - The console's Approve, Restore and granted appeals bring back only what reports hid, never a hide staff made by hand, and write CampConnect Admin's audit log when they do.
  - **Photos:** since migration 81 a hidden item's photo opens only for its uploader and staff (`upload_visible()` follows the row's own rules), and never signed out; the media worker still quarantines it.
- **Sanctions outside Buzz.** As in UniVerse, sanctions also hold outside Buzz:
  - a mute, a suspension, a ban or an unacknowledged warning refuses new posts, reels, comments, listings and roommate posts at the database;
  - suspended and banned accounts cannot send messages, but muted people can still answer in their chats.

  A suspended or banned account can still sign in and read, because UniBuzz has no restricted session. The console lists this and its other differences from UniVerse under Limitations.
- **The staff console** (`/admin`, website only) has Queue, Users, Appeals, Audit, Metrics and Rules. Everyone who isn't staff gets a plain 404 there. Staff confirm it's them with an authenticator app first (`/two-factor`, two-factor sign-in): the database refuses every console function without it.
- **With CampConnect Admin.** Production also runs CampConnect Admin, the separate staff app whose migrations reached the live project from outside this repo (`supabase/applied-outside-repo/README.md`). Where its tables exist the two work as one:
  - its staff list is the console's: owners and admins are admins, moderators are moderators, and staff are added and removed there, never in the console;
  - its two-factor rule is the console's, with the same authenticator app (it's the same account);
  - hiding a buzz or reply there removes it on Buzz (out of every feed, a placeholder in its thread, still its author's), and restoring it brings it back; a removal or an auto-hide on Buzz shows in its hidden list;
  - Buzz reports reach its report queue (a reply's as `buzz_comment`), without the author;
  - its suspensions stop Buzz posts, replies and votes, without changing what Buzz shows.

  `supabase/tests/campconnect-admin-buzz.test.mjs` checks all of it on production's schema.

Setting it up:

1. Apply migrations 41 and 42 (on the live project since 2026-10-26; this step is for a new project). Don't use `npm run db:setup` with an access token for this: that mode also rewrites the auth Site URL. Use its database-URL mode (`SUPABASE_DB_URL=… npm run db:setup`), or run the two files in order in the SQL editor and record each in `public._migrations`. First check that the live project matches this repo plus the outside migrations: `SUPABASE_ACCESS_TOKEN=… node supabase/applied-outside-repo/verify.mjs --live --except 20261103000000_trust_safety.sql,20261103000100_buzz_v2.sql`. Once migration 42 is live, the old Buzz functions (`buzz_feed`, `buzz_get`, `buzz_create`, …) answer "update the app", so redeploy the website and publish the app update right after (`cd apps/mobile && npx eas-cli@latest update --channel preview`). Existing threads and replies are converted and kept: threads without a campus become Global.
2. Give the website's server the service-role key. Set `SUPABASE_SERVICE_ROLE_KEY=…` in `apps/web/.env.local` and in Vercel (Production and Preview). Never make it a `NEXT_PUBLIC_` variable. Without it, reading Buzz works but posting answers that Buzz isn't set up (503).
3. Staff. On the live project, staff are CampConnect Admin's: an owner invites people there, and they use the console once they've set up two-factor sign-in. On a database without CampConnect Admin, run `insert into public.staff_members (user_id, role) values ('<your user id>', 'admin');` in the SQL editor (your user id is under Authentication → Users; moderators get `'moderator'`).
4. Optional: set `MODERATION_AI_API_KEY` for the AI second pass.
5. The app posts through the website. Its `EXPO_PUBLIC_SITE_URL` (`apps/mobile/.env`, default the live Vercel site) must point at a deployment that has this code and the service-role key.
6. Without pg_cron (Database → Extensions), run `select public.buzz_v2_housekeeping()` every few minutes another way. It closes due polls, tells their authors, and clears old rate-limit rows.

On a development server, `/?tab=buzz&buzzFixtures=1` shows every Buzz screen with sample data, and so do `/buzz/search?buzzFixtures=1` and `/buzz/mine?buzzFixtures=1`. Other variants: `gate`, `muted`, `new`, `small`, `empty`, `error`, `blocked`, `held`, `support`. Production builds leave the switch out.

Tests:

- `npm run test:moderation`: the engine, 422 tests.
- `npm run test:shared`: the helpers.
- `npm run db:test`: includes `trust-safety.test.mjs` and `buzz-v2.test.mjs`, offline in PGlite.
- `scripts/e2e-home-feed.mjs`: checks Buzz v2 on a live project once the migrations are applied.

Known limits:

- With every rule pack on, the `admin.spam` pack flags some ordinary phrases, such as "do i have to pay upfront for housing". Staff can turn that pack off under Rules.
- Storage sends a photo's upload time with the file (`Last-Modified`), so a photo buzz can be dated to the second despite the publication delay. UniVerse's uploads behave the same. Serving Buzz photos through the website without that header would close it.

## Housing

Housing is one main tab, labelled **Explore** in the bar with a compass icon, with two halves, left to right: **Housing | Roommate** (apartments and roommates), and the **Marketplace** as a third page right after them (its grid, hearts, category pills, search and "Sell an item" moved in unchanged). Like the Home tabs they are slidable: in the app the three feeds sit side by side in a pager under the tab's own bar, laid out like the inbox's ("Find", the labels with the sliding underline, the inbox's search box searching the page on screen with a round filter button beside it (a sheet of the page's own filters: sort, bedrooms, rent, distance from campus, furnished, pets and video tours for rooms; budget, who the post is open to, distance and video for roommate posts; sort, condition and price for items), then the pills: All, All | Has a room | Looking for a room, or All and the item categories) (tap a label or swipe; no haptic, like Home's), and on the website a sticky Housing | Roommate | Marketplace bar sits under the navbar and a sideways touch swipe across the page moves to the neighbouring section (touch screens only; the photo rail, the map and a multi-photo carousel keep their own swipes). Housing is the landing half. The website keeps the `/apartments`, `/roommates` and `/marketplace` addresses, so listing links, filters and the `?university=` query are unchanged; the Explore tab in the navbar links to `/apartments` and stays highlighted on both. In the app the floating "+" follows the visible half: "List an apartment" on Apartments, "Create roommate post" on Roommates, "Sell an item" on Marketplace. The order and the addresses come from `HOUSING_SECTIONS`, `DEFAULT_HOUSING_SECTION` and `housingSectionHref` in `packages/shared/src/constants.ts`, so the website and the app always agree.

## Events

Events is the website's fourth tab and, in the app, the calendar beside the magnifier in Home's top bar (a screen with Back, above the tabs). It shows the campus's events in one place and lets people save them, share
them, register and follow the organizations behind them. Two pages sit under the title, **For you | All events**, with the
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
migration 79, time and popularity alone; since 79 nobody signed out reaches Events.)

**Staff.** `/admin/events` in the Trust & Safety console: the counts, the feeds (status of the last sync, its error, Sync
now, add, edit, delete), the organizations (verify, unverify, hide, restore, with a note) and the events (hide, cancel,
restore, with filters). Every change is an `audit_log` row (`organization.verify`, `event.hidden`, `event_feed.create` …)
written in the same transaction by the `events_console_*` functions, which answer non-staff "not found" and need
two-factor sign-in like the rest of the console.

**Multi-campus.** Every event, feed and organization belongs to a university; every university has a time zone; the
Events shows the signed-in student's campus. A new campus is a seed row with its zone.

## Business portal

**UniBuzz Business** is a website of its own for landlords and local businesses, served at `/business` on the main site, and at its own domain once one is set (`NEXT_PUBLIC_BUSINESS_SITE_URL`; none yet). It has its own login and sign-up but shares the backend and the auth with the student apps; there is no mobile app for it, and the student app shows a business account only a notice pointing to the portal.

- **Roles.** `profiles.role` is `student` (everyone so far), `business_owner`, `business_staff` or `admin` (migration 39, `supabase/migrations/20261101000000_business_portal.sql`). Nobody can change their own role: a trigger keeps it, and only the sign-up trigger and `grant_role()` (database owner only) set it. Make someone an admin from the SQL editor with `select public.grant_role('<profile id>', 'admin');`. On the live project, staff owners and admins from the admin section become admins here too.
- **Signing up and review.** A business signs up with any email address (students still need a university one) and starts as a **pending** business. The UniBuzz team approves, rejects or suspends it on the portal's **Review** page (admins only); approval waits until the owner has confirmed their email.
- **Standing decides access, on every request.** *Pending:* the profile, deal drafts and the team; nothing students see, no listings, no inquiries. *Approved:* everything below. *Rejected:* the owner may fix the profile; nothing else. *Suspended:* nothing. The listings are archived and hidden from students whatever their status says, the deals are paused, and the team's sessions immediately lose the chats (live message events stop too), the listings, deals, numbers and uploads; the portal shows only the suspension. Students keep their chat history with a suspended business but can't write to it.
- **Labels.** "Verified Partner" only for a business an admin verified, with what was checked on record (`admin_set_verified()`; the database refuses the mark without it, and anything but approval clears it). "Sponsored" only for a listing or deal with a **paid promotion** running now: an admin records it on the Review page once it is paid, with the period, the amount and the invoice or receipt reference (`admin_record_promotion()`; nothing else can create one, and payment itself happens outside UniBuzz). Students read the labels through the `listing_sponsored` and `deal_sponsored` computed fields; a business that is neither shows a plain "Business".
- **Listings.** Apartments posted from the portal are ordinary `apartments` rows with `business_id` set, owned by the business's owner whoever on the team posts them. They appear in **Explore › Housing** in the app and on the website with the business's name and logo, its label and no student profile behind them.
- **Deals.** Offers with campus targeting (the universities whose students see them; none ticked means every campus), a start, an optional end and an optional code. Students see live deals of approved businesses on the website's `/deals` page, reached from a link on the Housing page when any exist.
- **Inquiries, never cold messages.** A student messages a business from one of its listings or deals (`start_business_inquiry()`). That opens one chat per student and business, named after the business, with **every team member** in it (later members join it, removed ones leave it). Businesses can't open chats with anyone, can't be messaged directly, can't be added to groups, can't call, and may write in a chat only after the student has, and only while approved. The portal's **Inbox** has its own list beside the website's chat window (receipts and real-time delivery included), pointed at the portal's own paths: teammates' replies sit on the business's side under their names, and a chat says "Student inquiry" instead of showing the student's activity (v2's Inbox below).
- **Off the student side.** A signed-in business session reads no student content (feeds, comments, likes, roommate posts, items, classes, follows, other listings) and sees only the profiles of its team and of students in its own inquiries; it writes nothing there, never shows or sees who is online or anyone's activity status, and the student website and app send it to the portal. Public pages stay what signed-out visitors always saw.
- **Private details.** Students can read a business's public columns only: the contact email, the admin's review note and the verification evidence are for the team (`my_business()`) and admins.
- **Analytics.** Per listing: views (one per viewer per day; the team's own views don't count), views this week, saves, "Message" taps, inquiries and when its paid promotion ends. Per deal: views and inquiries. The dashboard adds the 30-day totals (`business_listing_stats()`, `business_deal_stats()`, `business_overview()`, readable by a team in good standing and admins only).
- **Team.** The owner invites a colleague by email and passes on the join link the portal shows (`/join/<token>`, valid 14 days, only for that address, only for an address with no UniBuzz account yet). Signing up from it makes a staff account; the invite is used up and the person joins the team **only once they confirm their email** (a trigger on Supabase Auth's confirmation), and only if the invite is still valid, the business still in good standing and the inviter still its owner. Staff see every inquiry and post and edit listings and deals; only the owner edits the business profile and the team.

### UniBuzz Business v2 (migrations 49 and 50)

Built on the v1 rules above, which all still hold (`business-portal.test.mjs` runs them on the new schema).

- **The portal's sidebar** (`components/business/portal-sidebar.tsx`). The business's name and photo at the top open its public profile preview. Graphite, with Overview, Inbox, Advertisements,
  Products & Services, Analytics and Billing in that order, and Settings apart at the bottom above the account menu
  (appearance, log out). `portalSectionsFor()` decides what a member sees: an analyst has no Inbox, an editor no
  Billing, a pending business an Inbox that says it opens on approval, a rejected one Overview and Settings. On tablets and phones it is a drawer
  behind the top bar's menu button.
  - **Overview:** active ads, the month's spending and the inquiries waiting for a reply, then the last 30 days.
  - **Inbox** (owner, admins, editors; `inbox/layout.tsx`, `components/business/inquiry-list.tsx`), Instagram style:
    - each row is the student's photo and name, the newest message ("You:" or a teammate's first name when the team
      wrote it), what the chat is about (a listing, a post, an ad or the profile) and an unread count, or a dot when the
      student wrote last;
    - filters (All, Unread, Needs reply, and Listings, Posts, Ads or Profile when there are any), a search over names,
      messages and what was asked about, and "Mark all read";
    - a chat opens with what the student asked about at its top (`inquiry-context.tsx`: the listing, post or ad as it is
      now, with its photo and price, linked to its page in the portal);
    - everything is live: new messages and receipts move the list, arrive in the open chat, and a reply shows at once;
    - on every portal page a new message shows a toast with Reply (not for the chat already on screen), raises the
      Inbox's badge and puts the count in the tab's title (`message-alerts.tsx`). Desktop notifications are off until
      turned on in Settings › Account or with the bell in the Inbox, per browser.
    - Students always start: the database refuses a business's chat, and any business message before the student's
      first. The Inbox lists, and opens, only chats a student has written in (migration 56 also hides the rest in the
      database). The inquiry helpers (`inquiryKindOf`, `inquiryNeedsReply`, `INQUIRY_FILTERS`, `inquiryMatches`) are in
      `packages/shared/src/business.ts`; `getInquiryDetails()` reads what each chat is about and who wrote last.
  - **Products & Services:** the posts, with a type filter (products, services, special offers, events, updates), and,
    for housing businesses, the listings.
  - **Billing** (owner, admins, analysts): the payments the UniBuzz team recorded, totals for the month, 30 days and
    all time, a CSV for the books, and a printable receipt for each payment. Nothing is charged from the portal.
  - **Settings:** the business profile, the team, verification (the review and Verified Partner, with a profile
    checklist) and the account (appearance, notifications, log out).

- **Roles** (`20261107000000_business_teams.sql`). A business's team is an owner, admins, editors and analysts (v1's staff became editors). `business_can(business, capability)` decides for every policy and function:

  | Role | What it can do |
  | --- | --- |
  | Everyone on the team | view the business, read analytics |
  | Owner, admins, editors | publish posts and listings, draft ads, reply to inquiries |
  | Owner and admins | run the team, edit the profile, submit, resume and end ads |

  - Only the owner makes admins.
  - **Analysts are never in inquiry chats** and never see a student's profile. A role change moves the person in or out of the chats at once.
  - Owners and admins invite with a role (30 invites a day), change roles and remove people.
- **Audit log.** `business_audit_log` is append-only and closed to the API.
  - It records reviews, team changes, posts, ads, payments and closed reports.
  - It is read through `business_audit()`: the UniBuzz team sees everything; a business's owner and admins see their own, with the reviewers shown as "UniBuzz team".
- **Posts** (`20261107000100_business_ads.sql`). The `deals` table holds every post, and the portal calls them Posts.
  - Kinds: update, product, service, deal, event, promotion.
  - Up to 10 photos or one video (checked to be the team's own upload), a price, a promo code, a link and an event time.
  - `image_url` still mirrors the first photo for older apps. 30 posts a day per business.
  - Students see live posts on the business's profile; offers (deals and promotions) also appear on `/deals`.
- **Public business profile** (`/businesses/<id>` on the website, a screen in the app).
  - Laid out like a student's: logo, name, the **Business** badge (and Verified Partner), category, place, bio, its hours, website and phone, campuses, a grid of posts and, for housing, its listings.
  - Only approved businesses have one.
  - Students message the business from it (inquiry target `business`), open its website (a **Website** button, a new tab, no referrer), report it or block it.
  - One component on the website, `components/business-profile/profile-view.tsx` (`BusinessProfileView`), renders both this page and the portal's preview.
- **Preview** (`/preview` in the portal). The business's name and photo at the top of the sidebar ("View public profile") open the profile exactly as students see it: the same component in its preview mode, in a window with the student site's look in either portal theme (`[data-student-preview]` in `globals.css`), with nothing to tap. Every member of the team may look; before approval it says students can't see it yet.
- **Hours** (migration 57, `20261110000000_business_hours.sql`; `packages/shared/src/business-hours.ts`).
  - `businesses.hours` (jsonb, public like the profile): a time zone (one of the seven United States zones in `HOURS_TIMEZONES`), each weekday's ranges (none is closed; up to 3, for a break; "00:00"–"24:00" is open 24 hours; a close at or before the open runs past midnight) and special hours by date (a holiday or event, named or not, closed or with its own hours), which replace that date's usual hours.
  - The owner and admins set them in Settings › Business profile (`hours-editor.tsx`): a switch to show them, the time zone, a switch and times for each day, "Copy Monday to weekdays", and holiday and special hours. Saving drops dates before yesterday. The form only offers hours where the database has the column.
  - The database checks the shape (`businesses_hours_check`, the same rules as `businessHoursSchema`); editors, analysts and students cannot change them; the audit log records the change.
  - Students see whether the business is open now, in the business's time zone whatever their own (`businessHoursStatus()`): Open, Open 24 hours, Closes soon (within the hour), Opens soon, or Closed, with when it next closes or opens ("Closes 2 AM" after a late night, "Opens tomorrow 9 AM", "Opens Sat 10 AM") and today's special hours by name. Back-to-back days join, so open around the clock never "closes at midnight". The status is worked out again every half minute while the profile is open; a tap opens the week (today in bold), the coming holiday hours and the time zone. The app shows the same (`apps/mobile/src/components/business-hours.tsx`).
- **Ads.** An ad has:
  - a name, an objective, its campuses (campus is the only targeting), its placements;
  - a headline, caption and media, a button, optionally a post or listing it promotes;
  - a budget and a required start and end.

  Its statuses run draft → pending review → scheduled → active → completed, with paused and rejected (with the reason) on the side.
  - The team edits drafts and rejected ads. Every other change goes through `ad_submit`, `ad_withdraw`, `ad_pause`, `ad_resume`, `ad_end` and the `admin_*_ad` functions. A trigger keeps the status otherwise.
  - Editors draft, take back and pause. Owners and admins submit (10 a day), resume and end.
  - `ad_problems()` lists what still stops a draft, in the portal's words.
- **Placement rules, in the database.**
  - A **housing ad** (a housing business's, or one promoting a listing) runs in **Housing only**.
  - Every other ad runs in **For You and/or Reels**.
  - **Reels needs one vertical video**, at most 60 seconds. Approval also asks Mux for the video's size.
- **Fair Housing.** `fair_housing_flags()` screens housing ads for preferences by race, color, national origin, religion, sex, familial status or disability (and source of income, which some cities protect).
  - The portal shows the flags while the business types.
  - The reviewer must confirm a Fair Housing check for every housing ad, and give a note to approve a flagged one.
- **Review and payment.** There is no payment provider yet. The UniBuzz team approves an ad on the portal's **Review › Ads** by recording its payment (amount and invoice or receipt reference) in `listing_promotions`, now the ledger of ad payments.
  - So **Sponsored still means paid**, and `listing_sponsored`/`deal_sponsored` read the paid, running ads.
  - The team can also reject with a reason, or pause a running ad for a policy reason (the business cannot resume that one).
  - v1's `admin_record_promotion()` still works and creates the ad. Every v1 promotion became an ad, its payment linked.
- **Time.** `ads_sweep()` (pg_cron, every 5 minutes):
  - starts scheduled ads at their start;
  - completes every ad at its end date;
  - returns a submitted ad whose dates passed to draft.

  It tells the team each time. What students see never waits for it: the serving checks the dates itself.
- **What students see.** `ads_for_feed(placement, limit, offset)` returns running, paid ads of approved businesses for the caller's campus, in a daily rotation that is the same for everyone there.
  - **Signed-in students only.** No budget, no targeting.
  - The website and the app place the **first after the 3rd** post, reel or listing, then **at most one after every 9** (`interleaveAds`, `adSlotCount`, `ADS_FIRST_AFTER`, `ADS_EVERY`), so every feed's first page has one; a feed that has ended with fewer than 3 rows ends with its ad. When an ad promotes a listing or post that is also in the feed, the ad keeps its slot and the organic copy is left out, so nothing shows twice. A pull-to-refresh in the app (and a reload on the website) asks for the feed's ads again, so a paused, ended or hidden campaign leaves and a newly approved or resumed one comes in; a screen counts each ad's impression once, refreshes included (`nextAdsRequest`, `receiveAds`, `adsToCount`).
  - Each ad looks like the post or listing next to it, with **Sponsored** under the business's name: a post in For You, a full-screen page in Reels (the app's `SponsoredReel` since 2026-11-03), a listing in Housing.
  - The "…" menu **hides** the ad, **reports** it (`business_reports`: 20 a day per student, read by the UniBuzz team only, never by the business), **blocks the business** (`business_blocks`: its ads and posts disappear and it cannot be messaged) or explains why the ad is there.
  - Students can save an ad, and message the business from it; the business can still only reply.
- **Analytics.** `business_events` is closed to the API and written by `record_business_event()`. It keeps impressions and clicks once per student per hour; saves, profile visits and inquiries once per day. The team's own views never count.
  - `business_ad_stats()`, `business_daily_stats()` and `business_analytics_overview()` return counts and reach (distinct students) only, never who.
  - The portal shows them per ad and overall, as a chart and as a table.
- **What students see is what was reviewed** (migration 56).
  - An approved ad shows the copy of its post or listing taken at approval (`promoted_snapshot`).
  - Changing anything students see of that post or listing, or the business's category, name or logo, pauses the ad until the UniBuzz team resumes it, even if the business had paused it; an ad waiting for review goes back to draft.
  - The team's resume runs an ad only as the kind of ad (housing or not), and with the Fair Housing flags, it approved (`reviewed_screen`); otherwise the business copies it into a new draft.
  - Every ad's words (and a promoted listing's amenities) are screened for Fair Housing; a flagged ad needs the reviewer's check and a note.
  - Ad photos must be uploads to this project's storage by someone on the team, and the apps load business images only from there. While an ad is live, its uploader cannot replace or delete those files, and its videos are not re-read from the media rows.
  - An ad whose promoted post or listing is removed stops. Payments stay on record when a business is deleted.
  - A business sees an inquiry chat, and the student in it, once the student has written.
  - A block between the student and the business stops the chat both ways.
- **Videos** (migration 55). A video's processing details, and its id, are written by the database and the website's server, never by a signed-in session. Each person has 30 new videos a day, and a ready video is 10 minutes at most. The Mux webhook accepts only recently signed requests.
- **Notifications.** Types `business` (reviews, the Verified Partner mark, role changes) and `ad` (approved, rejected, live, paused by the UniBuzz team, ended, needs new dates). They go to the team; the portal has a bell and a list.
- **The portal's design.** Its own colour world under `[data-surface="business"]` (`globals.css`), like Buzz's:
  - light and dark, or the system's, with a switch remembered in the `biz-theme` cookie;
  - SF Pro where the system has it, Inter elsewhere;
  - one accent; frosted glass on the bars only.

  Inside a dark portal the shared components are remapped rather than rewritten. Every page has loading, error and not-found states.
- **Inquiries.** 15 new business chats an hour per student. Inquiry targets are now `apartment`, `deal`, `roommate`, `item`, `business` and `ad`.

Checks for v2: `supabase/tests/business-teams.test.mjs`, `business-ads.test.mjs`, `media-server-fields.test.mjs`, `business-hardening.test.mjs` and `production-rollout.test.mjs` (PGlite, rollbacks included), and `packages/shared/tests/business-ads.test.mjs` and `video-security.test.mjs`.

Checks: `supabase/tests/business-portal.test.mjs` runs every rule above in PGlite (95 checks), and `packages/shared/tests/business.test.mjs` the labels, deal timing and targeting, standings and the team inbox's titles. `supabase/tests/staging/business-portal.mjs` runs the same rules on a real Supabase project through Supabase Auth (real sign-ups and email confirmation, with generated links so no email is sent), the REST API, Realtime (the presence channel, live message events across a suspension) and Storage, then deletes what it made; it refuses the production project:

```bash
SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=<staging ref> node supabase/tests/staging/business-portal.mjs
```

The staging project (`campconnect-staging`) is built like production: this repo's migrations through 36, the two in `supabase/applied-outside-repo`, then 37 onwards, and the seed.

**Presence (migration 40).** Testing presence on staging showed that Supabase Realtime checks a private channel's join with a broadcast read, so migration 22's presence policy, which allowed only presence reads, refused every join: "Active now" and the green dots stay empty. Migration 40 (`20261102000000_presence_channel_join.sql`) allows reading that one topic for either kind, still only for people who show their status (sending stays presence only, so there are no broadcasts to read); `supabase/tests/presence-channel-join.test.mjs` checks it.

## Admin app (CampConnect Admin)

**Sections (2026-11-03).** The sidebar lists nine sections, each with what it holds; a section's pages show as tabs
under the page title: **Dashboard** (KPIs, alerts, pending decisions), **Users** (accounts, suspensions, verification,
staff accounts), **Moderation** (reports, appeals, automatic hiding), **Content** (hidden content, events), **Business &
Ads** and **Analytics** (owners and admins), **Operations** (media jobs, system health, email), **Support** (requests:
organizations awaiting verification; appeals; issues: failing media jobs and calendar feeds) and **Administration**
(staff, audit log, security, settings: the Buzz rule packs, who can sign up). Routes did not move; the sections are
groupings (`apps/admin/src/lib/sections.ts`). System health and the Verification filter need migration 65.

Staff run UniBuzz from **CampConnect Admin**, a separate Next.js app in `apps/admin` that talks to the **same Supabase project** as the website and the mobile app: whatever staff change there applies to both at once, and the admin app has no student features. The website keeps one staff console of its own, the Buzz Trust & Safety console at `/admin` (see [Buzz (anonymous)](#buzz-anonymous)); where CampConnect Admin's tables exist, the two share the staff list and the two-factor rule.

```bash
npm run dev            # website on http://localhost:3000 and the admin app on http://localhost:3001
npm run dev:admin      # the admin app alone
```

The admin app needs its own `apps/admin/.env.local` (`npm run db:setup` writes it next to the website's, from `ADMIN_URL`; `apps/admin/.env.example` lists every variable). It uses the same Supabase URL and anon key, its own public URL in `NEXT_PUBLIC_SITE_URL` and the website's address in `NEXT_PUBLIC_MAIN_SITE_URL` for "open on site" links. Its `/auth/callback` (and `/auth/confirm`, where invitation links land) must be in Supabase's redirect allow-list: the setup script adds `<ADMIN_URL>/auth/**`; by hand: Authentication → URL Configuration → Redirect URLs.

Its database side came from the `step-admin` branch: migrations 14 to 17 (staff roles, invitations, the append-only audit log, moderation support, the dashboard queries, a hardening) are on production and kept in `supabase/applied-outside-repo/`, whose README has their security review and the plan for bringing them into `supabase/migrations/`; migration 18 (invitation emails) is on production but in no folder of this repo yet (docs/branches/step-admin.md). `boot({ live: true })` in `supabase/tests/harness.mjs` is production's order, with them.

### Who gets in

Three gates, in order, and the database is the authority behind all of them:

1. **Sign in** (`/login`, email + password or Google). There is no sign-up: accounts are created on the website or through a staff invitation. A student who signs in is told the account is not on the team (`/no-access`) and offered the way out; nothing of the app is shown.
2. **Staff row.** The layout asks the database (`admin_me`) whether the person is staff and not suspended. Staff permissions live in tables the API cannot read or write (`staff`, `staff_invites`, `staff_audit_log`: row-level security on, no policies, no grants).
3. **Second factor.** Every page except Security needs a session that verified an authenticator-app code (JWT claim `aal = 'aal2'`); the proxy sends anyone else to `/security`. Every database function behind every button re-checks role **and** second factor in SQL (`staff_require`), so opening a page grants nothing.

The app is never indexed (`robots.txt` disallows everything, every response carries `X-Robots-Tag: noindex, nofollow` and `Cache-Control: private, no-store`), and its session cookies are its own: being signed in on the website does not sign you in here, and the other way round.

### Roles

| Role | Can do |
| --- | --- |
| Owner | Everything: add owners, admins and moderators, change anyone's role, remove anyone, withdraw any invitation |
| Admin | Run the app day to day: add and remove moderators and withdraw moderator invitations, delete content permanently. Cannot touch owners or other admins |
| Moderator | Moderation: review reports, hide and restore content, suspend and unsuspend people (never staff of equal or higher rank), look up accounts, retry media jobs and run the worker. Sees the team (but not who among the owners and admins lacks a second factor) and, in the audit log, moderation activity plus their own actions. No access to pending invitations; cannot change the team; cannot delete content permanently |

Nobody can change their own role or remove themselves, and the last owner can never be demoted or deleted; a database trigger refuses it even for SQL run as the project owner. Every administrative action is a database function (`admin_staff_add`, `admin_user_suspend`, `admin_content_hide`, …) that checks the caller's role in SQL before doing anything. The pages and server actions run the same checks (`apps/admin/src/lib/admin.ts`) only to hide what a person cannot do. The Analytics and Business sections, for owners and admins, are described in docs/technical-reference.md ("CampConnect Admin: Analytics and Business").

### Two-factor authentication

Every action needs a verified second factor, not only the sign-in. Staff set up an authenticator app (Google Authenticator, 1Password, Authy…) at `/security`; after a code is verified, Supabase Auth re-issues the session with the claim `aal = 'aal2'`, and each admin function checks that claim in SQL (`Two-factor authentication required` otherwise). Turning an authenticator on or off is written to the audit log by a database trigger on Supabase Auth's factor table, so the entry cannot be forged from a session that only has a password.

### Becoming the first owner

Either run the setup script against the project (it bootstraps the owner without touching the seed, the env files or the auth URLs; run it with `DRY_RUN=1` first, which must list nothing you do not expect):

```bash
SKIP_ENV=1 SKIP_SEED=1 SKIP_AUTH=1 ADMIN_OWNER_EMAIL=you@txstate.edu \
SUPABASE_ACCESS_TOKEN=sbp_xxx SUPABASE_PROJECT_REF=<ref> npm run db:setup
```

or do it in the Supabase **SQL Editor**: `select public.admin_bootstrap_owner('you@txstate.edu');`. On a database built from this repo alone, run the four files of `supabase/applied-outside-repo/` in order first: the setup script only reads `supabase/migrations/`, and the admin functions are not there.

The result is `added` (the account exists and is confirmed), `invited` (no confirmed account yet: the owner role is claimed the moment that address confirms its sign-up) or `already owner`. The owner does not have to be a student: sign-ups are normally limited to university addresses, but an address with a pending staff invitation may sign up too, so an invited Gmail owner uses **Continue with Google** (on the website or on the admin app's login page) or the invitation email the Supabase dashboard can send under Authentication → Users → Invite, and is owner as soon as the account exists. It refuses an address that has signed up but not confirmed its email yet, and a second owner (more owners are added from the Staff page); running it again with a corrected address withdraws the earlier, mistyped invitation (logged as `invite.revoke` with the reason `bootstrap superseded`). The function cannot be called through the API at all.

### What the app does

| Page | What is there |
| --- | --- |
| Overview | Open reports, active suspensions, hidden content, the media queue, people, listings, posts and staff at a glance (migration 16's `admin_overview_stats`), the newest open reports, recent audit activity and your own account state |
| Reports | The queue people fill from the website and the app (open, reviewed, dismissed, all; "Load older" paging). A report opens on a review page with the reported content, the reporter's words, the actions, and the decision form. Hiding, deleting or suspending from that page records the matching decision on the report |
| Flagged | Content hidden automatically because enough different people reported it, from `admin_auto_hidden_list`, a function of a report auto-hide migration that is not in this repo yet (the page shows a setup notice until it is live). Tabs: waiting for review, kept hidden, restored, deleted, all; each row opens the content page with **Keep hidden**, **Restore** and **Delete permanently** |
| Content | Look up anything by pasting its website link or id, and the list of everything currently hidden (`admin_hidden_content_list`). The review screen shows the author (for Buzz, revealed to staff on purpose and logged as `content.view`), text, photos (signed from the private quarantine bucket when hidden), videos and type-specific fields, with **Hide** (reversible, reason shown to the owner), **Restore**, and, for admins and owners, **Delete permanently** behind a typed confirmation |
| Users | Browse everyone newest first, suspended accounts or staff (`admin_users_list`), or search by name or email. A person's page shows profile, activity counts, reports filed and received, the suspension history, and **Suspend** (reason the person sees, duration, staff note) or **Lift**. A staff target needs a strictly higher role; nobody suspends themselves |
| Media | The clean-up queue (`media_jobs`): pending, failing and done counts, whether the worker's storage, Mux and cron credentials are configured, every job with its attempts, next try and last error, **Retry now** per job and **Run the worker now** |
| Staff | The team, pending invitations and adding people by email |
| Audit log | Every team change, security event and moderation action, newest first, linking to the person, report or content concerned |
| Security | Set up, verify and remove the authenticator |
| Analytics, Business | Owners and admins: the advertising operation (docs/technical-reference.md, "CampConnect Admin: Analytics and Business") |

### Invitation emails (migration 18)

Inviting an owner, admin or moderator on the Staff page sends a real email, if the admin app can. The steps:

1. The database records the invitation (role, who invited, open for 7 days).
2. The admin app asks Supabase Auth to send the invitation (`inviteUserByEmail`, through the project's SMTP settings). Supabase creates the invitee's account at once: unconfirmed, no password.
3. `admin_invite_email_result()` records the outcome (sent or failed, when, how often, the error) and **binds** the invitation to that account. Only that account can ever claim it, so someone signing up with the same address cannot take the role.
4. The invitee opens the link. It works once and expires after the project's email-link time (one hour unless changed). Opening it confirms the address, which proves they own the mailbox, and that is when they become staff.
5. They land on the admin app's `/password` page (staff only), choose a password of at least 12 characters, and go straight to `/security` for mandatory two-factor setup. Nothing else opens before that.

The Staff page shows each pending invitation as "Email sent", "Email failed" with Supabase's reason, or "No email sent", with its expiry. It offers **Send again**, which renews the 7 days and sends a new link, and **Withdraw**. Withdrawing also deletes the account the email created, if nobody has opened or used it, so an old link leads nowhere. An expired invitation is not accepted (logged as `invite.expired`) until it is sent again. Owners and admins can also email a team member a **password-reset** link; there is no anonymous "forgot password" form. Every step is in the audit log: `invite.email_sent`, `invite.email_failed`, `invite.resend`, `invite.expired`, `invite.accepted` (with "via email link").

To send emails, the admin app needs `SUPABASE_SERVICE_ROLE_KEY` on its own Vercel project. Without it, invitations are saved and the confirmation says plainly that no email went out. The key does **not** turn the media worker on (below).

Delivery is Supabase's: its built-in email service sends only a few emails per hour, and only to members of your Supabase organization. To invite anyone, set up custom SMTP, for example Resend or Postmark, both of which have free tiers. `SUPABASE_ACCESS_TOKEN=… SUPABASE_PROJECT_REF=… ADMIN_URL=… npm run auth:email` reports the project's email settings without changing anything (every argument is explicit: it has no default project): SMTP, rate limit, link lifetime, whether the invitation template is the server-verified one, whether the admin app's `/auth/**` is an allowed redirect, Confirm email and TOTP. With `--apply`, and after the owner's approval, it adds the redirect, installs the invitation template, and sets SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SENDER_EMAIL`) and `INVITE_LINK_HOURS` when given. It never touches the password-reset template, which the mobile app uses.

Tests: the database side of invitation emails is checked by `staff-invite-email.test.mjs` on the `step-admin` branch, with migration 18, which this repo does not have. `apps/admin/e2e/invite-links.mjs` covers expired and malformed links, the password page's gate, and the worker staying off. `apps/admin/e2e/invite-flow.mjs` is the whole flow for a **staging** Supabase project: invite, link, password, two-factor, dashboard, reuse refused, withdraw. It refuses to run against production.

### Adding staff, and the audit log

From the Staff page an owner or admin types an email address and picks a role. A confirmed account is added at once; any other address is invited and becomes staff when it confirms its sign-up (the same mechanism as the first owner). An address outside the university can be invited as well: the invitation lets it sign up, through Google sign-in or a dashboard invitation, since the website's sign-up form itself only takes university addresses. An address somebody has already signed up with but not confirmed is refused (that person confirms and logs in first, then is added from the list). An invitation is only honoured by an account created after it: when the account predates the invitation the role is not granted, the log gets an `invite.held` row, and an admin adds the person from the list once sure who holds the account. Invitations also go with the inviter's authority: they are withdrawn automatically (and logged with the reason) when the inviter is demoted below the invited role or removed from the team, and disappear when the inviter deletes their account. Everything is written to `staff_audit_log` with who did it, to whom and the details, and the Audit log page shows it newest first. The log is append-only: nobody, staff included, can edit or delete rows through the API.

### Supabase settings

- **Authentication → Multi-Factor**: TOTP (authenticator app) must be enabled. The setup script turns it on when `ADMIN_OWNER_EMAIL` is given together with an access token.
- **Authentication → Providers → Email**: keep **Confirm email** on. Invitations are claimed on confirmation, so an unconfirmed address can never become staff.
- **Authentication → URL Configuration → Redirect URLs**: both apps need their callback: `https://<website>/auth/callback` and `https://<admin app>/auth/**` (plus the two localhost ones for development). `npm run db:setup` adds them (`SITE_URL`, `ADMIN_URL`).
- Lost authenticator: delete the person's factor in **Authentication → Users** (open the user, Multi-factor), then they set it up again at `/security`. Everything stays blocked for them until they do.
- **Staff deleting their own account**: the database refuses to delete a staff account from a session without a verified second factor, and refuses the only owner outright. On the website, staff confirm it's them at `/two-factor` first (the same authenticator), or leave the team first (an owner or admin removes them on the Staff page) and then delete their account like anyone else; the website's form says so. The only owner cannot leave until another owner exists.

### Moderation support (migration 15)

Migration 15 adds the database side of moderation. Every rule is enforced in Supabase itself, so neither app nor a direct API call can get around it:

| Addition | What it does |
| --- | --- |
| Account restrictions (`account_restrictions`) | A suspension with the reason the person sees, a note only staff see, who issued it and an optional end date. The moment it is saved, a trigger on every content table (listings, posts, comments, messages, chats, Buzz, media) refuses the person's inserts and updates, the storage policies refuse their uploads, their profile cannot be edited, and `auth.users.banned_until` stops their next login and token refresh (the website's sign-in form says the account is suspended). Their existing listings and posts disappear for everyone else while it lasts. `my_restriction()` tells the apps what to show them. Suspending someone who is already suspended updates the open row; lifting early clears everything. A suspended account cannot delete itself (that would erase the restriction and let the same address sign up again; a timed suspension ends on its own, otherwise support deletes the account from the dashboard), cannot move its files in Storage, and its saves no longer notify listing owners. A suspended staff member loses every admin power the moment the suspension is saved |
| Content moderation status (`hidden_at`, `hidden_reason`) | Reversible removal for apartments, roommate posts, items, posts and reels, comments, messages, Buzz threads and replies. Hidden rows vanish from feeds, profiles, search, the map, detail pages and the reels feed; the owner still sees their own row with the reason but cannot un-hide it (a trigger pins the two moderation columns against owner updates), and hidden content accepts no new likes, comments or saves. The copies of a hidden message or comment in notifications and in the chat preview are cleared too. Restoring clears it. On Buzz, which is Buzz v2 on production, a hide becomes a removal: the thread or reply leaves every feed and shows only a placeholder on its page (see [Buzz (anonymous)](#buzz-anonymous)). Because photos sit in a public bucket and videos on Mux, hiding also queues media jobs (below) that move the photos to a private `quarantine` bucket and disable the video's playback; restoring queues the reverse |
| Permanent deletion | A separate, deliberate act: admins and owners only, a reason required, and the full content (including its author) is written to the audit log before the row goes. Moderators cannot do it |
| Report review fields | `reviewed_by`, `reviewed_at`, `decision` (dismissed, content hidden, content deleted, user suspended, warning, no action) and `notes` on `reports`, with list, resolve and reopen functions. Reporters can still follow the status of their own report, but the review itself (decision, notes, reviewer) is kept out of the API by column privileges, so a Buzz report can never tell its reporter that the anonymous author was suspended. The report list never names the author of a Buzz target; only `admin_content_get` does, and every such look is logged |
| Admin action log | Nothing new: every function writes to `staff_audit_log` through `staff_log()` with the actor and the reason (`user.suspend`, `user.unsuspend`, `content.hide`, `content.restore`, `content.delete`, `content.view`, `report.resolve`, `report.reopen`, `media.retry`) |
| Media jobs (`media_jobs`) | The cleanup queue, generalised. Deleting a listing, post, message or account (by its owner, by staff or by a cascade) queues `delete_object`, `delete_prefix` and `mux_delete` jobs; hiding and restoring queue `quarantine`/`release` and `mux_disable`/`mux_enable`. Only media the row's author could have uploaded is ever queued (their own folder, or the anonymous Buzz folder, on this project's storage; videos they own), so a row that names someone else's photo or video never becomes that person's deletion. Supabase does not allow touching Storage from SQL, so the admin app's worker (below) claims jobs (`media_jobs_claim`), performs them and reports `media_jobs_done` or `media_jobs_failed`; failures back off (10, 40, 90… minutes) and come back, and staff can see the queue and retry a job at once (not one a worker claimed in the last 15 minutes and has not reported failed) |

Buzz stays anonymous through all of this: a suspension never changes what Buzz shows (a suspect's threads vanishing together would point at them), hides are per thread or reply, the id sequences of the closed tables are revoked (a live reply counter would defeat the publication jitter), and the queue cannot be read by users. The same audit also closed a pre-existing hole unrelated to moderation: a chat member could re-point their membership row into any conversation whose id they knew; the policy now requires them to already be a member.

### Dashboard queries (migration 16) and hardening (migration 17)

`20261103100100_hardening.sql` closes two doors found by the production-readiness audit: the API roles lose `TRUNCATE` on every public table (Supabase grants it by default and row-level security does not govern it; the apps never truncate, so nothing changes for them), and `delete_my_account()` is no longer callable by `anon`.

`20261103100000_admin_dashboard.sql` adds four **read-only** functions for the admin app, all behind `staff_require('moderator')`: `admin_overview_stats()` (the overview counts), `admin_users_list(filter, limit, before)` (browse people newest first: all, suspended or staff), `admin_hidden_content_list(type, limit, before)` (everything hidden, across the eight tables, newest hide first) and `admin_report_get(id)` (one report for the review page, same shape and same Buzz rule as the queue). The hidden-content list carries no Buzz author and shows a Buzz row's published time, never its real `created_at`. Until the migration is applied, the admin app shows a short "database update needed" notice where these are used and keeps working from the older functions (search, the suspended list, the report queue).

### The media worker

The worker moves and deletes files, so it runs **only when switched on explicitly**: `MEDIA_WORKER_ENABLED=true` on the admin project, as well as the service-role key. The key alone, which invitation emails need, never starts it. Every path goes through one check inside the worker: after a hide, restore or delete, the Media page button, and the cron endpoint, which answers 503 while the switch is off. The deploy script refuses to deploy with `MEDIA_WORKER_ENABLED`, Mux keys or `CRON_SECRET` present unless `--allow-worker` is given.

The worker lives in the admin app (`apps/admin/src/lib/media-worker.ts`) and needs server-only variables there: `SUPABASE_SERVICE_ROLE_KEY` for Storage (quarantine, release, delete) and the media queue, `MUX_TOKEN_ID` + `MUX_TOKEN_SECRET` for videos (delete playback ids to disable, create a public one and refresh the row's `videos` snapshot to re-enable, delete assets). It runs in three ways: right after every hide, restore and permanent deletion (after the response is sent); from the Media page's **Run the worker now**; and as a scheduled retry sweep through `GET /api/media/worker`, which Vercel's cron (`apps/admin/vercel.json`, daily) calls with `Authorization: Bearer <CRON_SECRET>` (set `CRON_SECRET` in the project; without it the endpoint is off). The service-role key never reaches the browser and is used for nothing but the queue and storage moves. Each job is idempotent (a file already moved, already deleted or an asset already gone counts as done), and anything that fails keeps its error on the Media page and is retried with back-off.

### Test before launch

| Check | Proven by |
| --- | --- |
| Normal users cannot access admin data or actions | `supabase/tests/launch-checklist.test.mjs` (1): every admin function answers "Not allowed" to a student, with or without a second factor; the staff, restriction and media tables are unreadable; visitors get "permission denied". `admin-dashboard.test.mjs` repeats this for migration 16. Browser: `apps/admin/e2e/admin.mjs` (signed-out visitors are sent to login on every page; with `E2E_USER_EMAIL`/`E2E_USER_PASSWORD` a student lands on "not on the team" and never sees the shell) |
| Users cannot give themselves admin permissions | (2): direct writes to `staff`/`staff_invites` are refused, so is the bootstrap through the API, adding or re-roling yourself, and a moderator promoting anyone |
| Suspensions work on web and mobile, including existing sessions | (3): the same database rules serve both apps. A user is suspended while signed in and their next insert, message, Buzz post (even through the website's server), chat, upload and profile edit all fail; `banned_until` blocks the next login; lifting restores everything on the same session |
| Removed content cannot be fetched through another route | (4): a hidden listing, reel and Buzz thread are fetched by id, by text search, by owner, by radius search, through the reels feed and through Buzz (out of the feed, a placeholder on its page), as another user, as a visitor and as staff reading normally: nothing comes back; its photos and video are queued for quarantine |
| Restoring content works | (5): everything reappears and the hide jobs are superseded by release jobs |
| Every action records its reason and administrator | (6): suspend, lift, hide, restore and delete rows carry the actor's id, email and name and the reason or note; the log cannot be edited through the API |
| Failed media cleanup is retried | (7): a claimed job that fails keeps its error and a later retry time, staff see it and can retry it at once, the second claim succeeds and the stats count it |

`npm run db:test` runs these five suites with the rest, all on production's order (`boot({ live: true })`): `admin.test.mjs` covers migration 14 (the bootstrap, the closed tables, the two-factor gate on every function, what each role may do, the last-owner guard, invite claiming and the audit log), `moderation-support.test.mjs` covers migration 15 in depth, `launch-checklist.test.mjs` is the seven-point list above, `admin-dashboard.test.mjs` covers migration 16 (the gate, the counts, browsing, the hidden list's Buzz rules, one report), and `permissions-audit.test.mjs` enumerates the whole function and table surface (every `admin_*` function refuses students and visitors, internal helpers and the worker functions are unreachable from the API, the closed tables, sequences and the quarantine bucket are locked, reporters cannot read or change review columns, TRUNCATE is gone, and the service role can do exactly the worker's work). `campconnect-admin-buzz.test.mjs` checks the admin app's moderation against Buzz v2. One rule for applying migrations by hand: never re-run an older migration after a newer one (11 to 13 recreate Buzz functions and upload policies that 15 hardens); `npm run db:setup` applies only what `public._migrations` lacks, in one transaction per file, and refuses a pending file older than the newest applied name unless `ALLOW_OUT_OF_ORDER=1` (`DRY_RUN=1` lists what it would do without changing anything). The browser check needs the admin dev server: `npm run dev:admin`, then `BASE=http://localhost:3001 node apps/admin/e2e/admin.mjs` (signed-out gates, robots and caching headers, the worker endpoint's secret, and the staff flow through every page when `ADMIN_E2E_EMAIL`, `ADMIN_E2E_PASSWORD` and `ADMIN_E2E_TOTP_SECRET` are set).

The shared package exposes the same functions for the mobile app: `getMyStaffAccess`, `listStaff`, `listStaffInvites`, `addStaff`, `setStaffRole`, `removeStaff`, `revokeStaffInvite`, `resendStaffInvite`, `recordInviteEmail` and `listAuditLog` in `packages/shared/src/queries/admin.ts`, plus `getMfaStatus`, `startTotpEnrollment`, `confirmTotpEnrollment`, `verifyTotp` and `removeMfaFactor` in `queries/mfa.ts`, the moderation functions (`getMyRestriction`, `suspendUser`, `hideContent`, `restoreContent`, `deleteContentPermanently`, `listReports`, `resolveReport`, the media job helpers…) in `queries/admin-moderation.ts`, and the dashboard reads (`getOverviewStats`, `listUsers`, `listHiddenContent`, `getReport`) in `queries/admin-dashboard.ts`. The database enforces the rules either way, so an admin screen in the app needs no extra backend, and `getMyRestriction()` is how either app shows a suspended person why they cannot post.

### Deploying the admin app

The admin app ships with security headers (no framing, no sniffing, strict referrer, HSTS), `noindex` and `no-store` on every response, and `server-only` guards on the files that hold the service role and Mux access, so a client component can never import them.

It is its own Vercel project (`campconnect-admin`), connected to Git since 2026-11-02: every push to `main` deploys it, as it does the website. To deploy it by hand: `vercel login` once, then `npm run deploy:admin` (a plan that changes nothing) and `npm run deploy:admin -- --apply`, which needs the owner's approval: the script creates or updates the project with Root Directory `apps/admin`, sets only the public variables below, refuses to run if worker secrets are present, deploys the committed tree without touching the website's `.vercel` link, and probes the result (login page, noindex, worker endpoint off). The manual route, in the Vercel dashboard: **Add New → Project**, import the same repository, set **Root Directory** to `apps/admin`, and add the variables from `apps/admin/.env.example`:

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | the same as the website's |
| `NEXT_PUBLIC_SITE_URL` | the admin app's own URL (its `*.vercel.app` address or `https://admin.<your domain>`) |
| `NEXT_PUBLIC_MAIN_SITE_URL` | the website's URL |
| `NEXT_PUBLIC_GOOGLE_LOGIN` | `off` until the Google provider is enabled in Supabase |

Then add `https://<admin app>/auth/**` to Supabase's redirect allow-list, sign in on the deployed URL and pass Security (the session there is separate from localhost). Keep Vercel's Deployment Protection **on** for this project if you like an extra wall in front of the login page; the app does not depend on it. The daily worker sweep in `apps/admin/vercel.json` is picked up automatically (Pro plans may schedule it more often). Add a second owner first (the only owner cannot step back or delete their account), then admins and moderators; each person enrols an authenticator on first sign-in.

Two switches stay off until decided deliberately, each a production change that needs the owner's approval:

- **Invitation emails:** `npm run auth:email` (read-only report) shows what is missing; then custom SMTP plus the admin app's redirect and the invitation template with `npm run auth:email -- --apply` (with `SMTP_*` set), and `SUPABASE_SERVICE_ROLE_KEY` on the **admin** Vercel project only, **not** `MEDIA_WORKER_ENABLED`; then `npm run deploy:admin -- --apply` (`pbpaste | node scripts/deploy-admin.mjs --apply --service-key-stdin; pbcopy < /dev/null` stores the key only after Supabase accepted it, then deploys). Check on the Staff page that a test invitation says "Email sent", and run `apps/admin/e2e/invite-flow.mjs` against a staging project for the whole flow.
- **The media worker** (moves and deletes files): look at the Media page first; every pending job is listed with its kind and file or video. When you agree with them, add `MEDIA_WORKER_ENABLED=true`, `MUX_TOKEN_ID`/`MUX_TOKEN_SECRET` (a Mux token with Video read+write) and a random `CRON_SECRET` (`openssl rand -hex 32`) to the **admin** project only, redeploy, and press **Run the worker now** once while watching the results. From then on hides, restores and deletions run it immediately and the daily cron retries failures. To pause it again, remove `MEDIA_WORKER_ENABLED` and redeploy (the service-role key can stay for invitation emails).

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
| Accounts | Sign-up restricted to verified university emails (`@txstate.edu`), enforced in the form and by a database trigger; a student or a professor (self-declared); the email confirmed by a code or the email's link; Google sign-in (optional, limited to the same domain); profile with photo, university (attached automatically from the email), program, bio; a check mark beside the name for a verified university email (it says "student" only on a student's own profile) |
| Social | Following, like Instagram: a Follow button on every other person's profile ("Following" once you follow, "Follow back" when they follow you), follower / following counts (public, like the profiles) with your own two lists behind them and, on anyone else's profile, the mutual friends you share with them (row-level security keeps every follow readable only by the two people in it), a "Following" filter on Home → Posts (in the app, a row of the feed dropdown in the top bar), and a notification when someone follows you. Blocking someone removes the follow in both directions and stops new ones; row-level security only lets you add or remove your own follows |
| Profiles | TikTok style (see Profile in the [feature map](#feature-map)): @username, Following · Followers · Likes, Edit profile / Share profile with a QR code, classes per semester, the person's listings, and Posts, Classes, Reels, Saved and Liked tabs; each person chooses who can see their Classes (Friends by default), Saved (Only me) and Liked (Everyone); up to three pinned posts |
| Messages | Conversations with participants (a group is simply a conversation with 3+ people): 1:1 chats, group chats (create, rename, add people, leave), course chats (one per section of a class each semester, see Profile above: they fill themselves from the class lists, cannot be renamed or hand-filled, and are deleted when the semester ends after a week's notice), Supabase Realtime delivery, unread badges, "Mark all as read" (a pill above the app's inbox while Unread is chosen, a button in the website's chat list: one call, `mark_conversations_read()` in migration 27, marks every unread chat on screen read, the counts and the badge clearing at once; a chat with nothing new is left alone, as when it is opened), muting (a person's messages everywhere, one group, or every group chat, for 1, 8 or 24 hours or until unmuted: the message and the unread count still arrive, the notice does not; migration 26), rows that show full names only, photo messages, voice messages (recorded in the app with the microphone that takes Send's place while nothing is typed, up to five minutes, played back in a waveform bubble at 1×, 1.5× or 2×; on the website with the browser's player; migration 29), replies (in the app, swipe a message to the right to answer it, in direct and group chats alike; the reply quotes the original above its bubble and a tap on the quote jumps to it; the database builds the quote from the original itself, `messages.reply_to` in migration 31, so nothing can be quoted that was never said; the website shows the quotes), red unread counts on the app's Messages tab and on its Chats and Groups labels, Snaps (a photo or video each person opens once, see [Snaps](#snaps)), posts, reels and listings shared from their Share button (as cards that open them), "Message" buttons that pre-fill a first message about the listing, and "Active now" or "Active 5 min ago" under the other person's name in a direct chat (anyone can hide theirs in Settings, see Activity status in the [feature map](#feature-map)). A `device_push_tokens` table is ready for the mobile apps |
| Comments | Under posts, reels and apartments (not roommate posts or Marketplace items, which go to private messages), TikTok style: threaded replies folded behind "View N replies", a heart with its count on every comment (a dislike stays private), Top / Newest sort, hold a comment for Reply / Report / Block / Delete (your own comment or any comment on your post); the author of a comment you answer gets a notification |
| Housing → Apartments | Listings with photos, rent, address, a map pin (address search or click-to-pin), distance to campus computed automatically with PostGIS, beds/baths, amenities, availability, lease length; list and map views; filters (university, "within 1/2/5/10 miles of campus", price, bedrooms, furnished, pets, sort); save; message the owner; mark as rented; edit/delete |
| Housing → Roommates | "I have a room" / "I need a room" posts with budget, move-in date, area (optionally pinned on the map with distance to campus), gender preference, sleep schedule, cleanliness, smoking/pets; filters incl. distance from campus; save; message. Made in the app's create flow (photos → title, description, who can see it and post as → the form → preview), optionally anonymous: the poster's identity is kept apart in the database, and they can show who they are to one person, in that person's chat |
| Events | For you and All events, date and category pills, search, saved events, event pages with Save, Share and Register, organizations with Follow, publishing for verified organizations, the feed sync and the console's Events section (migration 61) |
| Marketplace (the third page of Explore) | Items with photos, price (or free), category, condition, pickup location; filters; save; message the seller; mark as sold; the same create flow, audiences and anonymous posting as roommate posts. No payments on purpose: meet on campus, like Facebook Marketplace |
| Other | Global search across all three sections, saved listings page, public profile pages, "add your university", SEO metadata + sitemap, PWA manifest |

Security is enforced in the database with row-level security: users can only edit their own listings, only conversation members can read or send messages, and images can only be uploaded to a user's own folder.

## Project structure

```
apartment-book/
├─ apps/
│  ├─ web/                    # Next.js website (App Router, src/ layout)
│  │  ├─ src/app/             # routes: (app)/ has the main site, (auth)/ login + signup
│  │  ├─ src/components/      # UI: layout, home (Orbit, Buzz, Posts, Reels), housing (the Housing | Roommate | Marketplace bar and swipe), apartments, roommates, marketplace, messages, profile
│  │  ├─ src/lib/actions/     # server actions (create/edit/delete, auth, chat)
│  │  ├─ src/lib/supabase/    # Supabase clients for browser and server
│  │  ├─ src/proxy.ts         # auth guard: refreshes sessions, protects private routes
│  │  └─ e2e/                 # home-feed.mjs: Playwright check of the navigation, Home, Housing and the profile page on a desktop and a phone viewport
│  ├─ admin/                  # CampConnect Admin, the separate staff app on port 3001 (see "Admin app (CampConnect Admin)")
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
│     │  ├─ for-you.ts        # blendForYou: the fixed pattern behind Home → Orbit
│     │  └─ constants.ts      # categories, amenities, currencies, HOME_SECTIONS, HOUSING_SECTIONS…
│     └─ tests/               # unit tests (npm run test:shared)
├─ supabase/
│  ├─ migrations/             # database schema, policies and functions, one file per change (first: 20260906000000_init.sql)
│  ├─ applied-outside-repo/   # CampConnect Admin's four migrations, as production received them (read its README)
│  ├─ tests/                  # offline database tests in PGlite (npm run db:test)
│  └─ seed.sql                # starter list of universities
├─ scripts/                   # supabase-setup.mjs (one-shot setup), e2e-check.mjs and e2e-home-feed.mjs (live backend checks),
│                             # deploy-admin.mjs (the admin app's Vercel project), configure-auth-email.mjs (Auth email settings for staff invitations),
│                             # mail-sandbox.mjs (whether a project's Auth mail is caught by a sandbox; test scripts ask it before sending)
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

Each new migration has to reach the live project before the code that uses it: migrations 14, `supabase/migrations/20260923000000_follows.sql` (the `follows` table, the `follow_stats` and `following_posts` functions and the follow notification), 15, `supabase/migrations/20260924000000_comment_threads.sql` (`post_comments.parent_id` and `score`, the `post_comment_votes` table and the `post_comment_vote()` function), 16, `supabase/migrations/20260925000000_comment_likes.sql` (`post_comments.likes` and the `post_comment_vote()` function returning the score, the likes and your vote), 17, `supabase/migrations/20260926000000_shared_posts.sql` (`messages.shared_post` and the `list_friends()` function), 18, `supabase/migrations/20260927000000_profile_page.sql` (usernames, the who-can-see settings, the `profile_classes` table, likes readable only through functions, the `profile_stats` and `post_view_counts` functions and `feed_posts.pinned_at`), 21, `supabase/migrations/20261010000000_private_follow_lists.sql` (follows readable only by the two people in them, `follow_stats` giving everyone the same totals, the `mutual_friends()` function and `are_friends()` closed to the API), and 22, `supabase/migrations/20261011000000_activity_status.sql` (the private `user_activity` table, the `touch_activity()`, `activity_status()`, `blocked_either_way_ids()` and `set_show_active_status()` functions, the Realtime Authorization policies of the private `presence:active` channel, `profiles.last_seen_at` emptied and no longer written, `mark_delivered_all()` doing nothing while you hide your status, `mark_conversation_read()` doing nothing when there is nothing new, messages dated no later than when they are sent, chat members limited to their receipts and a group's name, notifications changed only once shown, and `profiles` and `notifications` granted to the API column by column), must be applied with `SUPABASE_ACCESS_TOKEN=sbp_xxx npm run db:setup` before this version of the website or the app is deployed, or every profile page, Home → Posts → Following, every comment thread, the share sheet and sending a share will fail (only messages that carry a share write `shared_post`, so plain chat keeps working). Without migration 18 a profile still shows its header, with zeros, and each tab says what it could not load, but searching people by name fails (the search also matches @usernames) and posts lose their "Liked by" line and newest comment. Without migration 21 other people's follower lists cannot load (on someone else's profile the counts open your mutual friends, which come from a function only migration 21 adds), and anyone with the public API key can still read who follows whom. Ship this version right after applying it, though: app builds and website versions from before it read other people's lists straight from the `follows` table, so once migration 21 is live they show empty lists (or only you) under the real counts until they get this code. Without migration 22 the private presence channel refuses every join and `touch_activity()` and `activity_status()` do not exist, so no green dots show anywhere (avatars, the app's online friends row, Roommates' Online now) and chat headers show no activity status (the website's says "Direct message", as before); nothing wrong is shown and messaging keeps working. From migration 22 on, `profiles` and `notifications` are granted to the API column by column (so their system columns stay closed): a migration that adds a column to either must also `grant select (that_column) on public.<table> to anon, authenticated`, or the API cannot read it (and `select *` on that table fails until it does), and must never grant SELECT on the whole table again. Once it is live, older builds and website versions keep working but meet on the old public `online` channel, so they and this version no longer see each other online, and they lose last-seen times ("Active 5m ago" read `profiles.last_seen_at`, now always empty); this version still shows their last-active times to the people they have written to, because their heartbeat (`touch_presence()`) now stamps the private table. Their Settings can still hide the activity status but no longer turn it back on (only `set_show_active_status()`, which this version calls, can); the rest of such a save is kept. Right after `npm run db:setup`, redeploy the website and publish the app's JavaScript to installed builds with `cd apps/mobile && npx eas-cli@latest update --channel preview` (a build downloads it on its next launch and runs it from the launch after). Migration 24, `supabase/migrations/20261017000000_course_groups.sql`, adds the section, the meeting times and the room on classes, the `course_groups` table and triggers behind the course chats, and the daily `course_groups_rollover()` that warns members a week before a semester ends and deletes its course chats the day after; it schedules itself with pg_cron where that extension is enabled (Supabase dashboard: Database → Extensions), otherwise run `select public.course_groups_rollover()` once a day another way. Migration 25, `supabase/migrations/20261018000000_course_groups_rollover_params.sql`, lets that function take the day it runs for and one term (`course_groups_rollover('2099-12-26', 'Fall 2099')`), which is how `supabase/tests/course-groups.test.mjs` exercises both the week-before notice and the deletion in PGlite, and moves the leave-the-chat step to an AFTER trigger so a changed section or a deleted chat never collides with the class row it is updating. When a semester ends, the class rows stay on the profile as that semester's history with no chat attached, and the new semester's list starts empty. Migration 28, `supabase/migrations/20261020120000_snaps.sql`, adds Snaps (the private `snaps` bucket, the `snaps`, `snap_recipients` and `snap_purges` tables, `messages.snap`, the "snap" notification, the `list_snap_recipients()`, `send_snap()`, `open_snap()`, `close_snap()` and `purge_snaps()` functions, and `purge_snaps()` every 10 minutes with pg_cron); it turns on pg_net, and `npm run db:setup` (token mode) then keeps the project URL and service key in Vault so `purge_snaps()` can delete files through the Storage API. Until it is applied the app's Snap screen opens but sending says Snaps aren't set up yet. Migration 29, `supabase/migrations/20261022000000_voice_and_snap_previews.sql`, adds voice messages (the `audio` attachment kind, the bucket's audio types, "Sent a voice message") and the blurred preview and shape on a Snap's message (`send_snap()` takes an eighth, optional argument; `open_snap()` and a Snap's going take the preview off); without it voice messages fail to send and Snaps go without a preview (the app falls back to the seven-argument call). Migration 30, `supabase/migrations/20261023000000_snap_close_deletes.sql`, makes `close_snap()` delete the file as soon as the last recipient closes it; without it the purge job deletes it within ten minutes instead. Migration 31, `supabase/migrations/20261024000000_message_replies.sql`, adds replies (`messages.reply_to`, the snapshot of the message answered, built by a trigger from the original); without it sending a reply fails (plain messages keep working). Migration 32, `supabase/migrations/20261025000000_snap_previews_stay.sql`, has `open_snap()` leave a Snap's blurred preview on its message, so opened Snaps keep showing it; without it an opened Snap shows its status on a plain dark surface. Migration 33, `supabase/migrations/20261026000000_snap_activity.sql`, adds the Snap activity log (`messages.snap.activity`, `open_snap()` taking what the viewer's device can detect, `snap_delivered()`, `report_snap_capture()`, `delete_snap()`, the "snap_activity" notification, and `purge_snaps()` saying why a Snap goes); without it the app opens Snaps the old way (`open_snap()` with one argument, claiming nothing about detection), its delivered and capture reports go nowhere, Delete Snap says it is not set up yet, and nothing shows under the bubbles. Both migrations end with `notify pgrst, 'reload schema'`, so PostgREST answers the new signatures the moment they land. Migration 34, `supabase/migrations/20261027000000_snap_close_quiet.sql`, corrects migration 33's trigger so a Snap that was viewed and closed logs nothing more (33 alone wrote "Snap deleted" after "Opened"); apply it with 33. Migrations 31 to 34 went live on 2026-10-23. Migration 37, `supabase/migrations/20261030000000_profile_privacy.sql` (`profiles.listings_visibility`, Liked private by default, `profile_visible_sections()`, the Notifications badge without messages), needs no app update first: before it the apps read Listings as private and fall back to `profile_section_access()`. On its first run it also turns every Liked tab still on the old default (Everyone) private. Four migrations reached the live project from outside this repo on 2026-10-25, CampConnect Admin's (staff access and moderation at 15:11 UTC, its dashboard and a privilege hardening at 22:31 UTC); copies, a security review and the plan for bringing them into `supabase/migrations` are in `supabase/applied-outside-repo/README.md`. Until that is done, never run `supabase db push`: the CLI's own history on the live project is empty, so it would run every migration again. `apps/mobile/e2e/snap-lifecycle.mjs` (needs `SUPABASE_ACCESS_TOKEN`) runs a Snap's whole life between two throwaway accounts on the live project, through the same API the apps use, and removes them after. Migrations 41, `supabase/migrations/20261103000000_trust_safety.sql`, and 42, `supabase/migrations/20261103000100_buzz_v2.sql`, bring Trust & Safety and Buzz v2 (see [Buzz (anonymous)](#buzz-anonymous)). They are **not applied to the live project yet**; until they are, Buzz says it isn't available and posting is refused. They work with CampConnect Admin's migrations (staff list, two-factor rule, hide and restore, reports, suspensions; see [Buzz (anonymous)](#buzz-anonymous)), checked on production's schema by `supabase/tests/campconnect-admin-buzz.test.mjs`.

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
6. **Authentication → Emails → Templates → Confirm signup** must print the code the sign-up flow asks for:
   add `{{ .Token }}` to its text (`node scripts/signup-code-email.mjs` reports whether a project's email does, and
   `--apply` adds it). Optional, recommended: replace the link with
   `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=signup&next=/welcome`
   so confirmation links work from any device or browser.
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

Posting on Buzz also needs the server-only `SUPABASE_SERVICE_ROLE_KEY`, and `MODERATION_AI_API_KEY` is optional; see [Buzz (anonymous)](#buzz-anonymous).

### Start

```bash
npm run dev
```

Open http://localhost:3000, create an account, set your university in Settings, and make a post (or list something on Explore). Open a second browser (or a private window) with another account to try messaging: messages arrive instantly without refreshing.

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
- Never expose the `service_role` key in the app or in a `NEXT_PUBLIC_` variable. The website's pages use only the anon key, and row-level security does the rest. The service key's one server-side use is Buzz's moderated write API (`SUPABASE_SERVICE_ROLE_KEY`, read only on the server).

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

The social network first: pages for clubs and organizations, campus events, campus news, calls switched on, and more campuses. For the Explore tools: saved searches with alerts and ratings for sellers.
