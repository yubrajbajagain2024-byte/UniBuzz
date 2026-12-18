# UniBuzz – mobile app (Expo)

The UniBuzz app for iOS and Android: a private social network for university life — connecting students, clubs, events, campus news, housing, and the student marketplace in one place. React Native, with Expo. All data access lives in `packages/shared`
(the same code the website uses); this app only adds screens.

## Run it

```bash
# from the repo root, once
npm install

cd apps/mobile
npx expo start               # a development build of the app (see below); press i for the iOS Simulator, a for Android
npx expo start --go --tunnel # phone anywhere with Expo Go: scan the QR code
```

Since `expo-dev-client` is a dependency, a plain `npx expo start` serves development builds; add `--go` for Expo Go.

`.env` holds only public keys (Supabase URL + anon key, website URL). Row-level
security protects the data, so they are safe to ship.

### Development builds (calls need one)

Expo Go cannot carry a call's sound and picture: the LiveKit media module is compiled only into the app's own builds.
`eas.json`'s `development` profile makes a **development build** (an `expo-dev-client` app that loads its JavaScript from
your Metro server, so you keep Fast Refresh): an iOS build for the simulator and an Android APK, built in the cloud by EAS
(the `apartmentbook` Expo account, project `4e98759f-dbc5-4217-b4cb-ec8030ffce49`; no Xcode, CocoaPods or Android SDK needed
on your Mac):

```bash
cd apps/mobile
npx -y eas-cli@latest build --platform ios --profile development      # simulator build (.tar.gz with ApartmentBook.app)
npx -y eas-cli@latest build --platform android --profile development  # APK for any Android phone (install it from the link)
npx expo start                                                         # then open the build: it lists this server
```

Install the simulator build with `xcrun simctl install booted ApartmentBook.app` (after `tar xzf` of the artifact), launch
it, and pick the server from its list; a phone installs the APK from the build page's link or QR code. An iOS build for a
real iPhone (`eas build --platform ios --profile development-device`, the same development build signed for devices)
needs an Apple Developer Program membership: run it once in interactive mode, sign in with the Apple ID, and EAS makes the
certificate and provisioning profile and keeps them (in non-interactive mode it stops with "couldn't find any credentials
suitable for internal distribution"); the phone's UDID has to be registered on the first run (`eas device:create`).
Pushes (new messages, missed calls, and the ring of an incoming call, migration 36) reach only real devices: the app
registers its Expo push token on a phone, never in a simulator. A simulator's camera is a stand-in that sends no frames,
so LiveKit never announces a simulator's video to the others (its audio flows); to see a remote video on a simulator, join
the call from a browser with a fake camera (`chromium.launch({ channel: "chrome", args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] })`
with `livekit-client` and a token from the function), which draws in the grid like any phone's.


### Your own iPhone, free (no paid Apple Developer Program)

A free Apple ID can sign the app for your own iPhone through Xcode's **Personal Team**. `app.config.js` keeps app.json
as it is for every other build, and with `CAMPCONNECT_FREE_SIGNING=1` (which `npm run ios:device` sets) it makes the one
build a free team can sign: its own bundle id (`com.apartmentbook.app.<your Mac user name>`, or `CAMPCONNECT_BUNDLE_ID`),
and no Push Notifications entitlement, which only paid teams can sign. Everything else is the real app, LiveKit included.

Once, on the Mac:

1. CocoaPods. With macOS's own Ruby 2.6 it installs into your user folder like this (the macOS 15 SDK builds the
   gems' native parts, and these versions are the last that support Ruby 2.6):
   ```bash
   export LANG=en_US.UTF-8 SDKROOT=/Library/Developer/CommandLineTools/SDKs/MacOSX15.sdk
   gem install --user-install --no-document ffi -v 1.16.3 --platform ruby
   for g in concurrent-ruby:1.3.4 i18n:1.14.1 tzinfo:2.0.6 minitest:5.18.1 activesupport:6.1.7.10; do
     gem install --user-install --no-document --conservative ${g%%:*} -v ${g##*:}; done
   gem install --user-install --no-document --conservative cocoapods
   ```
   `npm run ios:device` (`scripts/ios-device.mjs`) finds it in `~/.gem/ruby/*/bin` itself.
2. Xcode → Settings → Accounts → **+** → Apple ID: sign in with your Apple ID. It shows "(Personal Team)". Then, in
   the same window, select the account → **Manage Certificates…** → **+** → **Apple Development** → Done. (Expo CLI
   signs with the certificate it finds; signing in alone does not make one.)

Once, on the iPhone:

3. Connect it to the Mac with a cable, unlock it and tap **Trust**.
4. Settings → Privacy & Security → **Developer Mode** → on, and restart when it asks.

Then, from `apps/mobile`, with the iPhone and the Mac on the same Wi-Fi:

```bash
npm run ios:device              # pick your iPhone; or: npm run ios:device -- "iPhone"
```

It generates `ios/` (git-ignored) the first time or when it was made for the normal builds, updates it in place when
app.json or app.config.js changed since (a permission text, a plugin), and puts package.json back as it was each time
(prebuild would rewrite its `ios` and `android` scripts); then `expo run:ios` builds, signs with your
Personal Team, installs and opens the app, and runs Metro on port 8083 for it. It also adapts the local copies of a few files that EAS never needs changed, each only when it
finds the exact published text, and again after a fresh `npm install`:

- **Xcode 26 (Swift 6.2).** SDK 57 is written for Xcode 27. In `expo-modules-jsi` the `SWIFT_RETURNS_RETAINED`
  annotations on `RuntimeScheduler`'s constructors go (Swift 6.2 refuses them, while already treating those
  constructors the way they say; a quick compiler probe decides), and in `JavaScriptRuntime.swift` and
  `expo-modules-core`'s `EventEmitter.swift` the values the code marks `nonisolated(unsafe)` travel in a Sendable
  wrapper instead, because Swift 6.2 ignores that mark there (a compiler bug Expo works around the same way elsewhere).
- **A space in the project's path** ("Apartment Book 3"). The expo-constants and expo-updates script phases, a
  `basename` in expo-constants and the app's "Bundle React Native code and images" phase run a path unquoted; they get
  the quotes (and `pod install` runs again to pick them up).

The `filter_map` warnings `pod install` prints come from macOS's Ruby 2.6 in Expo's optional lookup of precompiled
modules; it then builds every module from source, which is what this build does anyway. If it stops with "No code signing certificates", step 2's certificate is missing. The first time the app opens, iOS refuses it until you trust yourself: Settings →
General → VPN & Device Management → your Apple ID → **Trust**. Allow the local network, microphone and camera when asked.

What a free team cannot do: the copy expires after **7 days** (run `npm run ios:device` again to renew it), at most three
such apps fit on a phone, and it gets **no push notifications**, so a call rings it only while the app is open or when it
comes back to the front (the other side's call row and missed-call notification still arrive). Before an EAS build
nothing needs undoing: `ios/` is git-ignored, so EAS generates its own from app.json. To go back to the normal native
project locally, delete `ios/` (or run `npx expo prebuild --clean` without the flag).

Someone to call: `SUPABASE_ACCESS_TOKEN=sbp_… node e2e/call-partners.mjs make` makes three throwaway accounts (one for
your phone, two for simulators or other phones) with a direct chat and a group chat, and prints their logins (`--with
you@txstate.edu` puts your own account in the chats instead). `… call-partners.mjs bot direct` (or `group`) answers the
call your phone is making as the first partner and joins from a headless Chrome with a fake camera and microphone, so
your iPhone has a moving picture and a tone to receive; `… call-partners.mjs clean` deletes them all again.

To drive a simulator build without touching it, point its launcher at Metro and sign in through Metro's debugger: seed
`expo.devlauncher.recentlyopenedapps` in the app's user defaults with `{"url": "http://127.0.0.1:8081"}` (the launcher opens
the last server itself; `xcrun simctl openurl` with the app's own scheme pops a system "Open in…?" dialog instead), and
sign in with `apartmentbook://dev-login?email=…&password=…` once that dialog has been accepted once on that simulator.

## Home and the tabs

The bottom bar is five icons and no labels: Home, Events, Create, Messages, Profile (screen readers still hear each
place, counting Create: "Home, tab, 1 of 5", "Create, 3 of 5", "Messages, tab, 4 of 5, 3 new"). Explore took the
compass in Home's top bar when Events came back to the bar (the owner's sketch, 2026-11-21). It floats over the
content as a frosted glass pill, 60pt tall, 14pt in from the screen's sides and low, just above the home indicator
(12pt into the home-indicator inset, 22pt up from the screen's edge on a Face ID iPhone; 10pt up where there is no
indicator) (`src/app/(tabs)/_layout.tsx`, its size and place in `src/lib/tab-bar.ts`): on iOS 26 real liquid glass, the
system's blur before it, over a see-through wash (`tabFill`), so what scrolls under it shows softly, with a hairline
edge and a soft shadow that lifts it off a white page. Its five places are equal, Create exactly in the middle. Each
icon is the outlined SF Symbol at rest, in the muted grey, and filled in the text colour on the tab on screen, which
sits on a capsule washed with the aurora (cyan into violet, faint; 6pt in from the bar's top and bottom, 2pt from its
ends). Tapping a tab glides the capsule there, its leading edge a beat ahead of its trailing one so it stretches a touch
in flight and settles, and bounces the new symbol once (silently: no haptic) (`src/components/floating-tab-bar.tsx`, on
Reanimated; at once with Reduce Motion). Profile is your own photo in a circle (22pt), ringed with the aurora while the
tab is on screen (the person icon signed out); the unread count is the system's plain red badge. Create (`action`) is a
plain plus inside a thin aurora ring, 36pt across and nothing filled, so the glass shows through; it opens the
camera on SNAP (BUZZ | SNAP | POST | REEL; signed out, the login screen) and never becomes the tab on screen; your
circle on the Stories page and Upload in the menu on your Profile open it on POST, where a story is shared, and Buzz
keeps its pen at the bottom right.

**The camera's beauty filters** (2026-11-17, `src/lib/beauty-gl.ts`, `src/components/compose/`, the looks themselves in
`packages/shared/src/beauty.ts`): the sparkles on the camera's right rail opens a row of round thumbnails along the
bottom, TikTok's way: None, **Natural Glow**, **Warm Beauty** and **Bright Radiance**, the one in use in a white ring
with its name under the row, and a slider above it for how strong it is (0 to 100, 65 to start). Each thumbnail is a
disc of the colours its look lends, so nothing has to load. Tapping the one in use turns it off; the choice and its
strength are kept on the device (`lib/beauty-store.ts`) and are there next time. Every look smooths skin with an
edge-keeping blur (thirty-two samples in four rings, each counted less the further its colour is from the pixel's), laid
on in full only where the colour is a skin tone of any shade and keeping a fifth of the skin's own texture, so blemishes
and pores even out while eyes, lips, hair and the edge of the face stay sharp; then the light and colour each look is
named for. Nothing about a face is detected, reshaped or stored. On iOS the live picture is the filtered one (a GL view
over the camera's preview, fed the camera's own frames), so what is on screen is what the photo will be; the photo is
drawn through the very same shader as it is taken (`lib/beauty-photo.ts`). On Android, and if the live picture cannot
start, the camera's own preview shows and the filter still goes on the photo. **Photos only**: the camera records video
itself, where these filters cannot reach, so on REEL (and while a video is being shot) the row says so and nothing is
filtered. A build made before expo-gl was added (the testers' current one) shows no sparkles at all. Orbit has no floating "+" of its own, and Home's top bar has none. Explore and
search are not tabs: the compass and the magnifier beside the bell in Home's top bar open Explore
(`src/app/housing.tsx`, a screen with Back above the tabs) and search. Every tab's list and floating button keeps
`tabBarInset` clear under it (`useTabBarInset` gives a screen off the tabs, like Explore, just the safe area). The bar
collapses like Reddit's (iOS 26's tab bar minimising), by the speed of the scroll: reading at any pace keeps the whole
bar, and only a deliberate flick down a page of Home (Stories, Buzz) or Events (Messages and your Profile always keep
the whole bar), at 700 points a second or more over at least 32 points
(`createScrollCollapse` in `packages/shared/src/scroll-collapse.ts`, from each scroll event's native timestamp, tuned by
`TAB_BAR_SCROLL` in `src/lib/tab-bar-collapse.ts`; first values, to be tuned on a phone), narrows it to a circle at the
bottom left holding just that tab's icon, the other icons (Create included) and the capsule fading as it goes, and a page's floating "+"
(or Buzz's pen) becomes its twin at the bottom right (the same circle at the same height, as far in from the right edge
as the circle is from the left). Once
the page scrolls back 24 points (at any speed; smaller turns are ignored), or reaches its top, the whole bar returns the same
way, springing on the UI thread (at once with Reduce Motion). A bounce past a list's end is not a scroll back, and once
the bar has come back a new flick has to wait a quarter of a second, so one gesture never flickers it. A tap on the
circle brings it back too, and so do another page of the tab, another tab or a screen reader, which always gets the whole
bar. A profile pushed over a screen and the full-screen viewers never collapse it; Orbit's card feed and Buzz do. Search is the magnifier beside the bell in Home's top bar, which opens `src/app/search.tsx` (below); the people search the share sheet's Find people
and a profile's Find friends push is `src/app/find-people.tsx`. The Notifications bell in the top-right corner of Home's floating top bar opens every
notification the database keeps for you (`src/app/notifications.tsx`: likes, comments and replies, follows,
saves of your listings, places near campus, newest first; new messages and Snaps stay in Messages, with its unread
counts and the push, each unread one marked only by a small blue dot, the row
itself like any other in both themes); tapping one marks it read and opens what
it is about, "Mark all read" sits in the header, and the bell's badge counts the unread live.

Home opens on **Orbit**, a blend of posts and reels (anonymous Buzz threads stay on the Buzz page; the fixed pattern
lives in `packages/shared/src/for-you.ts` and is shared with the website), as a feed of cards under the story tray
(`src/components/home/for-you-section.tsx`, each row the Instagram-style `InstaPost`; a post of nothing but words has
its card too). Each card's picture is laid out as Instagram's Home feed lays one out (the owner's brief, 2026-11-24): the
header, the title and the caption under the name (2026-11-25; two lines with "… more" at the end of the second, Instagram's,
the same fold as the descriptions on Housing, Roommate and Marketplace: `ExpandableText`),
then the photo or video across the whole width with no corners, keeping its shape between 3:4 and 1.91:1 and cropped to
that when it is taller or wider (`frameAspect`; a reel's 9:16 shows at 3:4 here, whole in the viewer; a carousel's
slides all fill the first one's frame, its "1/3" at the top right and, at the bottom of the picture, a white pill for the
slide showing and dots for the rest, as on Roommate and Marketplace: 2026-11-25), then the buttons, "Liked by …" and the newest comments. Sponsored cards already had that shape (4:5, edge to edge). A tap on a post's photo or video opens it full screen in the viewer (`openViewer`, `src/app/reels/[id].tsx`),
TikTok's way: edge to edge on black, its photos swiping sideways with dots at the bottom, its video going on from where
it was with its sound on, the rail (like, comments, save, share, "…") up the right and the name and caption at the
bottom left; a swipe up goes on down Orbit's posts with pictures, their next pages loading as needed. A reel opens on its
own, followed by the Reels feed. The card feed is the landing page again since 2026-11-24 (the owner's request, from a
screenshot of it); from 2026-11-21 to 11-24 Orbit was those full-screen pages themselves, one post to a page
(`src/components/home/orbit-section.tsx`, kept and mounted nowhere, with its stories row).

Its two pages, **Orbit | Buzz**, sit side by side in a pager (`src/lib/home-tabs.ts` holds the row; Posts and
Reels are sections without a tab in the app — `HIDDEN_HOME_SECTIONS` keeps Posts out of the website's row too, and Orbit
carries both their feeds — while their data, their post features and their addresses stay, Posts' Following filter on the
website's `/?tab=posts`): swipe left or right to move between them, or tap a label in the floating top bar.

**Stories** sit at the top of Orbit's card feed as a tray of rings that scrolls away with it, Instagram's way
(`src/components/home/stories-tray.tsx`): "Your story" first with its "+", then everyone whose stories you may see, those
with something unseen in the aurora ring and the rest in a quiet grey one, a first name under each; a ring opens that
person's stories in the full-screen viewer (below), going on through the rest. Signed out there is no tray. From
2026-11-22 to 11-24, on the full-screen Orbit, they were a row of rings that folded away, TikTok's Following page (the
owner's screen recording; `src/components/home/stories-row.tsx` drew it, `orbit-section.tsx` moved it; between
2026-11-21 and 11-22 Stories were a tab of their own before Orbit, playing inline). How that row worked, kept for when it
comes back with the full-screen Orbit: open, the row sat on black under Home's tabs:
"Your story" first with its "+", then everyone whose stories you may see, those with something unseen in the aurora
ring and the rest in a quiet grey one, a first name under each, at TikTok's size (72-point photos, about 98 points
apart), scrolling sideways. The post on screen is a card under it, lowered by the row's room with its top corners
rounded, its words, rail and shades put away and its picture raised into what shows of the card (centred there, or at
the card's top when taller, so a tall video shows its top and its foot passes under the bottom bar; the card is clipped
at the bar's top edge, never drawn behind it). Folded, the post has the whole screen again and a small, quiet pill
under the tabs reads "20 New Stories ▾" (TikTok's: 23 points tall, a lightly see-through dark fill and no edge at all,
soft white 13-point words, a small dim arrow; its tap is a native tap gesture, so it is never lost to the feed still
settling after a swipe, and it opens the row over the post the feed is coming to rest on, finishing that scroll
smoothly as the row opens). It counts other people's stories you have not seen ("20 New Stories"); once all are
watched, every story there is, yours included ("1 Story" for one of your own); with none at all it reads "Stories".
Signed in there is always a pill, so the row is one tap away from any post (2026-11-22: with only the owner's own story
it used to be missing). At the top of the feed the row's room is part of the feed itself, TikTok's way
(2026-11-22): a black header above the first post as tall as the row's room, with a refresh room above it, and the feed
snaps to the open row, to the first post (the row folded) and then post by post (`snapToOffsets`, one stop per swipe).
So the row folds as the first post is swiped up (from the open row a swipe up always lands on the first post, however
long), scrolling back up from lower posts stops on the first post with the row still folded, and only a further pull
down scrolls into the row's room, natively, following the finger with the scroll's own physics, the row easing into
view ahead of it, and settles the moment the finger lifts, from the UI thread: open past 48 points or on a flick down,
back folded short of that (a swipe up from the open row folds it the same way). The settle is the row's own, not the
scroll view's eased-in glide: the feed follows an eased-out value frame by frame (150 to 260 ms by distance, `settleY`),
starting at speed and landing softly; a finger back on the feed stops it at once. The pill tapped on the first post and
a tap folding the row settle the same way. Pulled on past the open row into the refresh room (56 points or more) and let
go, the feed reloads under a spinner in the gap above the first post, then settles back on the open row. The row, the
pill, the first post's rounded corners and its chrome all follow the scroll on the UI thread (`scrollOpen`, from a
Reanimated scroll handler), so nothing re-renders or lags while it moves. Over any later post a tap on the pill opens
the row over that post instead (`pillOpen`): the card is lowered under it and the feed holds still until a drag up over
the card (past 30% of the way, or a flick; otherwise it springs back) or a tap on it folds it again, in 280 ms, easing
out. On the first post the pill scrolls the feed to the open row. The row also opens at the top when the feed loads,
after a refresh and on Home tapped again. While the row is open the post's buttons take no touches (`chromeOff`).
Signed out there is no row and no header, and the feed pages from its first post with its usual pull to refresh. Why
the row's room is in the feed: nested in Home's sideways pager, the list can never be pulled past its top, and a pull
on the first post never reached a gesture of the row's own (checked in the Simulator; see docs/decisions.md). A ring
opens that person's stories in the full-screen viewer (below), going on through the rest.
**Buzz** is unchanged. A post with several photos takes the sideways swipes first, TikTok's way:
from its last photo the next swipe on goes to the next section, from its first the next swipe back to the one before,
so a carousel never keeps the finger (`src/lib/section-pager.ts`; Explore's three pages do the same; it never moves to
another tab of the bottom bar). On iOS the carousel's own scroll gesture still takes a swipe that starts at its end,
though it cannot move, so the pager never gets it and the touch used to end as a tap that opened the post: the carousel
(`src/components/photo-carousel.tsx`) reads the finger from React Native's touches, which keep coming meanwhile, moves
the pager by it and drops the tap; let go, the pager glides on (a quarter of the way, or a flick) or back. Orbit's
full-screen pages do the same from their own gesture (`usePageSwipe` in `src/lib/viewer-swipe.ts`): a sideways swipe
that leaves the carousel — on past its last picture, back past its first, or on a page with one picture — is handed to
the same pager, so neither a photo nor a video ever keeps the finger. In the full-screen viewer, which is on no pager of
sections, that swipe is the way back instead.

The top bar is one row (`src/components/home/home-top-tabs.tsx`): the three labels along its left, 24 points apart as in
every tab row of the app (`TAB_GAP` in `src/components/sliding-tabs.tsx`; Explore's, Messages' and Events' rows too),
Buzz's lime mask hanging just before its label while Buzz is near, the active one bold with a rounded aurora underline
as wide as the label, sliding with the finger; and at its right the compass (Explore), the Notifications bell with its
badge and the magnifier (search). Moving between sections, by tap or swipe, plays no haptic. Your photo and its menu are
not up here: Profile is the last tab of the bottom bar and carries the same menu. No line divides the tabs from the page
under them: the bar is the screen's own colour (Buzz's canvas near Buzz; on the full-screen Orbit of 2026-11-21 to 11-24
it was nothing at all, its labels and icons white with a soft shadow), so they read as one surface. While it is shown, a second row holds the Campus |
Global toggle, a small segmented pill whose thumb slides to the choice: Campus is your own university, Global every
university (and, only while Posts has a tab, Following: the posts of people you follow, which switches to Posts); the
choice scopes Orbit, Posts and Reels alike (`src/lib/home-scope.ts`; Buzz has its own Campus | Global, its two feeds
being separate). Someone without a university has nothing to choose, so the row is not drawn.
For now the toggle is hidden everywhere, here and in the viewer (`SCOPE_TOGGLE_SHOWN` in `src/lib/home-scope.ts` is
`false`): the bar is just its one row and every feed stays on your own campus. Its code is all kept; set the flag
back to `true` to bring it back.
Tapping any reel, or the photo or video of any post (photos, videos or both), anywhere in the app opens it full screen in
the viewer (`src/app/reels/[id].tsx`), like Instagram. It does not slide in: the tapped picture itself grows out of its
place in the feed, the grid or the chat to fill the screen while the screen behind fades to the page's colour (black
behind a video, the theme's behind a photo; a see-through modal with no system animation; the page stays full size inside
the growing frame, scaled so the picture keeps its size and crop), and on the way out (Back or Android's back) it shrinks
back into the same place; opened from a link or a page other than the tapped one, it fades and scales out instead. The
first and last frames are the feed's own picture: the zoom waits, unseen, until the page has drawn the tapped picture (the
photo's `onDisplay`, the video's first frame; a frame or two, 350ms at most, the feed's live picture showing meanwhile), so
it never opens on a black frame or a photo still fading in, and no poster goes over a feed player that has drawn a frame
(`hasDrawn`), even while it buffers or loops; a post partly under Home's floating bars opens out of (and lands on) only the
band between them (`OpeningBand`, from a JS copy of the collapsing bar's position), the bars staying drawn over the rest;
a video is lined up on the whole of its picture (`wholeVideo`: drawn whole, past the page's sides where it
fills a phone taller than 9:16, and trimmed by the page, a carousel's slide or the zoom's opening), so the opening starts on
exactly the feed's crop at the feed's size (the feed trims a vertical video's top and bottom, the viewer its sides) and lands
back on it; and a video's shades come and go with the words and the rail, never over the bare picture. A
sideways swipe, either way, goes back too, under the finger (`usePageSwipe` in `src/lib/viewer-swipe.ts`): the page
follows it, shrinking and rounding its corners as the screen it was opened from shows through, its words and buttons
fading away; let go past about a third of the way, or with a flick, and it carries on, shrinking into the post it came
from, still exactly where it was (the feed keeps its scroll position and its video plays on, and a carousel post's row has
followed the viewer to the photo on screen, `emitPostSlide`): from the page it opened on, the feed's own picture takes
over as it lands; from any other (a later reel), it fades into that picture on the way (`CROSS_FADE`), as Instagram's
does. Only a viewer opened from a link, with no post behind it, sends the page sliding on out and
fading. Let go sooner (under 30% of the width, or a flick of under 40 points) and it springs back. The page has no Back button (2026-11-21, the owner's choice): it is left by a swipe to
the right begun at the screen's left edge (within 24pt of it, as elsewhere in iOS), wherever the post's photos stand, or
by a swipe to the right on its first photo or on a page with one picture (`swipeChoice` in
`src/lib/viewer-swipe.ts`); Android's own back button and, over the tabs, tapping the tab it was opened from leave too.
Every other sideways swipe moves between a post's photos, and past the last one the edge resists (about a third of the
pull shows) and the photo springs back: the viewer never closes from there, and a back pull turned round to the left
only stretches. The viewer is a modal screen, outside the view in which the gesture library cancels React
Native's touches, so the page's taps check `swipedJustNow` themselves: a touch that ended a swipe never pauses, likes or
opens anything. Feed and viewer videos skip Live Text on a paused frame (`allowsVideoFrameAnalysis={false}`): its button
would sit over the play control, and its scan was what crashed Expo Go in the simulator. Screens opened from the viewer (a profile, a chat) come up as cards over it. Pictures are laid out
TikTok style (`src/components/home/reel-item.tsx`), on Orbit, in the full-screen viewer and in Buzz's media alike
(2026-11-22). Every photo and video lives in the area from the very top of the screen down to the **top edge of the
bottom navigation bar**, never behind or below it (`mediaBox`, given the bar's room as `mediaBottom` wherever the bar is
drawn: Orbit, and the viewer opened over the tabs, which draws a copy of it; with no bar the area runs to the bottom).
In that area the picture is placed TikTok's way (the owner's brief and table, 2026-11-22; one `fitWhole` for photos and
videos): a vertical one (9:16, or anything up to 3:5, the shape a phone films in) fills the whole area, a sliver cropped
where its shape and the phone's differ (on a phone taller than 9:16, about 9% of an exact 9:16's width, a little from
each side); a portrait (4:5), square or landscape (16:9) one is shown whole, in its own shape, as wide as the area
allows and centred in it, black above and below. Never stretched or distorted. A shape not known yet is shown whole in
the area until it is. Whatever the picture leaves, the bar's own strip included, is pure black (`colors.mediaBg`, black
in both themes). The name, the caption and the rail sit in the same place whatever the shape. Orbit's sponsored pages
still show their picture or video whole in the same area (`mediaBottom` on `SponsoredReel`; an ad's shape is not
known there). Before: from 2026-11-21 to 11-22 a vertical picture filled the whole screen, running under the bar; then
for a day nothing was cropped at all, a 9:16 picture sitting on the bar with a band of black above it, and pictures
narrower than the area were raised toward the top row (`mediaRoom`, now kept only for the zoom and the heart). Nothing is
pushed down by the safe area: the status bar and the viewer's top row float over the page with no shade at the top at
all, the top of the picture showing clear, TikTok's (the feeds since the owner's brief of 2026-11-22, the full-screen
viewer since the owner's of 2026-11-24, which called it a shadowy layer over the top); Home's labels and icons carry
their own soft text shadow, and the viewer's row holds only the Campus | Global toggle, hidden today. The shade at the
bottom, under the name and the rail, stays (`MediaFrame` in `reel-item.tsx`).
A video uploaded without its size takes its poster's shape once that loads. The chat's photo and video viewer
(`src/components/messages/media-viewer.tsx`) and a Snap's (`src/app/snap/[id].tsx`) lay out the same way, whole and
centred on black, a video's shape read from its own player; the chat's videos play with their sound on, always (there is no sound
switch: the phone's volume buttons rule it), with the app's own controls instead of the system's (a tap shows or hides
them, and they fade a moment after it plays): play or pause in the middle and the same timeline with the time gone and
the time left, as in Photos, plus the hold for 2×; the close button and the counter are clear glass; with VoiceOver on they never fade
(`useScreenReader` in `src/lib/accessibility.ts`), and faded ones leave the accessibility tree as they leave touch.
The story viewer (`StoryPlayer` in `src/components/stories/story-player.tsx`, drawn by `src/app/stories/[id].tsx`,
which adds the pull down to close and the Close button) is laid out as Instagram's (the owner's brief and screenshot,
2026-11-22), the picture drawn to its frame (a story is shot for the phone, so the little it overflows is cropped),
which runs from the very top of the screen down to the top of the bottom row, its bottom corners rounded, the row on
black below it (2026-11-22; signed out, with no bottom row, it runs to the screen's bottom). Across
the very top, a bar for each of that person's stories, filling as it plays. Under it, their photo, their name, how long
ago and who it went to, then at the far end pause or play, "⋯" and Close; on someone else's story, until you follow
them, a small red "+" on their photo follows them (the owner's ask of 2026-11-21, here now that there is no rail). Along
the bottom, on **every** story, your own included, Instagram's bar (the owner's reference, 2026-11-23): the "Send
message…" field (no fill, a soft grey edge one point wide, white words), the heart and the paper plane (thin, even
outlines, each in the same 44-point square; the heart red when liked). A reply is
a message to the author, so on your own story the field reads "Send to friends…" and opens the share sheet instead
(`sendStoryReply` refuses your own story: there is no chat with yourself), and the eye with its view count sits just
above it, opening the list of who has seen it (a full-width sheet, as the share sheet is). "⋯" holds Delete on your own story and Report, Mute and Block on
someone else's. You may like your own story like anyone else's (migration 68 — until that is live the database refuses
it and the heart goes back with the reason). There is no sound button: every video plays with its sound on (`VIDEO_MUTED`,
the owner's rule since 2026-11-16), which is why the screenshot's mute icon is not here.

**Navigation is Instagram's** (2026-11-22). A tap on the right goes to the next story and, past this person's last, to
the next person's first; a tap on the left goes to the story before and, before their first, to the previous person's
**last** story (their page turns in already on it: StoryPlayer's `entries`), or at the very first story of all, back to
its start. A swipe **sideways** switches people, the page turning like a face of a cube (`CubeFace`: each page hinges
on the edge it shares with the page coming on, a quarter turn over a whole page, darkening as it turns away, all from
the pager's offset on the UI thread). Holding the picture pauses the story and its bar and fades every control away so
it is seen whole; letting go plays on from that exact place, and a hold never counts as a tap. The pause button does
the same until it is pressed again or the story changes. The clock running out moves on exactly as a tap on the right
does, closing the viewer after the last person; a pull **down** closes it too, the viewer shrinking after the finger.
The tap zones start under the top row and stop above the bottom row (and your own story's views), so a near miss on a
control never moves the story. How much of a story has played is kept from timestamps, never read back from the bar's
animated value: on the JS side that value could still be the last story's 1 (full) just after a change, and a story
that had to load first was then counted as over and skipped, with every story after it (found and fixed 2026-11-22).
The pager is a plain horizontal `ScrollView` drawing only the page on screen and the two beside it. (For a day,
2026-11-21, while Stories was a tab of Home, people moved up and down instead, TikTok's way, the name sat at the bottom
left with a post's rail down the right, and taps never left a person.)
Over every page of the post viewer, one top row with the
Campus | Global toggle in the middle (for reels and For you, while the toggle is shown); the creator's name, the words and the heart, comments, share,
save and "…" rail sit at the bottom (as on the Reels page, the rail a little nearer the right edge: `railRight`). The
words (the name, the title and caption, a link) sit right on what is under them, TikTok's way (2026-11-16): their last
line 10pt over the bottom inset on a photo and just over the timeline's touch band on a video (`WORDS_GAP`,
`WORDS_OVER_TIMELINE` in `src/components/home/reel-item.tsx`), gliding between the two when a post's slides change kind,
growing upward with however many lines they have, in their own column beside the rail, which keeps its place
(`OVERLAY_PAD`); the viewer's bottom inset is the tab bar's room and 4pt where the bar is drawn, else the home indicator's
area and 16pt (`BOTTOM_ROOM` in `src/app/reels/[id].tsx`; it once kept the 58pt of a comment bar the viewer no longer
has). All of it over a
video's shades (gradients only, as Instagram's: a blur under the words was re-drawn every frame the video played or the
page zoomed, and dropped frames). Opened over the tabs, the viewer keeps the app's tab bar in view under them: it draws a copy of the
tabs' own bar in the same place (`TabBarMirror` in `src/components/floating-tab-bar.tsx`); the tab it was opened from
closes it like Back, another switches tabs at once. Opened from a profile, a chat, Saved or a link, there is no bar. There
is no comment bar: the rail's Comments (a tour's Inbox) opens the comments or the chat. Share opens the same share sheet
as the feeds (send to friends, or "Share to…" the system share sheet with the page's link: `/posts/<id>` for posts and
posted reels, `/apartments/<id>` or `/roommates/<id>` for listing tours); the viewer mounts its own `ShareSheetProvider`,
since iOS presents a sheet from the screen on top and the root layout's one cannot appear over this modal screen. The
rail's buttons, the words, the top row and the status bar are white on every page (a crisp dark edge on the rail's
strokes keeps it readable on a white wall). A tap pauses a video: a play button appears in the middle, fading away again
the moment it plays; there is no sound button (every video plays with its sound on). Every video plays at
1×; pressed and held while it plays it runs at 2× until the finger lifts (or a scroll takes the touch), Instagram's way,
with a glass "2×" pill under the top row while the words and the rail step aside (and leave the accessibility tree),
VoiceOver hearing "Double speed" (`BOOST_RATE`, `HOLD_MS` in `src/components/video-controls.tsx`). Along its bottom, under the words, a thin timeline shows how far it has played (it
glides between the player's reports on the UI thread) and drags sideways to fast-forward or rewind: it swells under the
finger, the video holds on the frame under it (expo-video's scrubbing mode, loose seeks while it moves and an exact one as
it lets go) with the time over the line, and a tap on it jumps (`VideoTimeline`; VoiceOver hears it as adjustable, five
seconds a step). A post with several
photos or videos swipes sideways on its page, with dots on a small dark pill just above the words at the bottom (TikTok's
place, 2026-11-21; they rise with the words over a video's timeline and as a caption is opened), and opens on the one that was showing in the feed; a video plays while its page and slide are on screen, and a double tap on a video likes. A double tap anywhere on a post's media likes it TikTok's way (2026-11-22, `src/components/heart-burst.tsx`): a heart pops where the finger landed, leaning a little, settles, then floats up, grows and fades, each further quick tap adding one (at most six at once; a fade only under Reduce Motion); the like is never taken back by a double tap. On Orbit a photo's double tap likes too (`photoDoubleTap="like"`); in the full-screen viewer a photo's double tap zooms instead. A pinch on Orbit, on a photo or a video alike, is TikTok's and Instagram's (2026-11-22): the picture follows the fingers, the point under them staying under them, and springs back as they lift; a pinch that went in (past 1.12×) leaves the page clear, the name, the caption, the rail, the dots, the timeline, the shades, the stories pill (or row) and Home's top bar (Orbit | Buzz, the compass, the bell, the magnifier) all fading away so only the picture, the status bar and the bottom bar show (`FeedClearContext`: only the clear post reports, so the posts beside it never bring the bar back), with a small button in the corner over the bottom bar to bring them back. They also come back on a pinch out (below 0.92×) and on moving to another post. The feed holds still during a pinch (`ViewerPagerLockContext`). The full-screen viewer keeps its Photos-style zoom. On a buzz the double tap is an upvote (`upvoteBuzz`, never taken back), in the viewer and on a Buzz card's photos or video alike, where a lone tap then opens the viewer once a second tap is ruled out (at once on your own buzz or a removed one) and VoiceOver gets an Upvote action. A photo zooms instead, as in Photos
(`src/components/zoomable.tsx`, on the UI thread): pinch around the fingers, double tap to zoom in on that point (until the
photo fills the screen, 2× to 3×) or back out, and, zoomed, one finger pans with momentum, its edges rubber-banding; past
4× or below its own size a pinch gives a little and springs back. While a photo is zoomed the words, the rail and the shades
step aside, the page's sideways swipe and the viewer's pager hold still (`ViewerPagerLockContext`), and a second finger never
starts a swipe; a photo turned away, or a viewer closing over it, settles back to rest. The like stays on the rail's heart. The rail itself (2026-11-22, the owner's brief: bold and symmetrical): like, comments, save, share and "•••" are solid white glyphs (red when liked, gold when saved), each centred in the same 42-point square with a soft shadow, the counts bold with even digits, the column 2 points from the screen's right edge on the feeds as in the viewer (`RailButton`). On iOS a video tapped while it plays in the feed is played on in the viewer by the
feed's own player (`src/lib/video-handoff.ts`: lent as the viewer opens, in `openViewer`, so a tap that opens something
else never lends it; counted, so the page showing it borrows it too, for as long as that page is in reach; given back as
the viewer goes), so it opens on the very frame that was showing and never pauses, reloads or jumps, there or back. Neither
side calls play or sets the sound on a player already doing the right thing; closing sets it playing first, so it is
moving as it shrinks back (or as the page in front fades), and sends back no time, which could only make it seek; a feed
row that goes while the viewer still holds its player (`useLendablePlayer`) lets it go only once it is back, and For you
does not reload under the viewer (a Campus | Global choice made there applies once Home is back). Closing from another
page pauses that page's own video, so only the one going back is heard; deleting the opened post stops its player. The
zoom closed brakes evenly to a stop on the feed's own live picture (300ms, `ZOOM_OUT_CURVE`): iOS's long-tailed curve left
the page creeping its last few points for a fifth of a second, and there the page is a scaled copy of the picture, a
little softer than the feed's own (expo-image filters trilinearly) and shimmering as it crept, so going back looked shaky
and blurred. Its edges sit on whole pixels and the page inside is placed from them (`onPixel`), so the picture never
twitches against its frame, and it fades out over the feed's own in the last 50ms, as it covers its last few pixels, so
the crisp one has taken over by the time it stops. The viewer leaves two frames later: the copy of the screen
react-native-screens keeps up while a modal goes is then see-through, never a frozen frame that skips ahead. The status
bar takes the viewer's style only once the page covers most of the screen. Every video plays with its sound on, with no
mute or sound button anywhere (`VIDEO_MUTED` in `src/lib/video-sound.ts`, 2026-11-16; the phone's volume buttons rule
it): feed videos, the Reels tab, the viewer, sponsored reels, chats, Stories and Snaps (the Snap camera's preview keeps
its own sound switch for the sender), so a video handed between the feed and the viewer keeps its sound both ways; so
that two are never heard at once, For you and Posts play one video at a time (the first row on screen that has one), the
Reels tab and the viewer only the page on screen, and a carousel's videos only while their screen is the one on show,
every video pausing as its screen is covered or the app goes to the background (`audioMixingMode` "auto": a muted
preview, such as a chat thumbnail's, leaves the person's music playing). Each loop of a short clip still holds about 0.15–0.5s: expo-video loops an HLS stream by
seeking back to its start, and neither a seek just before the end nor buffering changes help (measured); seamless loops
need progressive MP4 renditions with `useCaching`, or a native looper in a development build. Elsewhere (Android cannot
show one player in
two places) it goes on in the viewer from where it
had got to (`startAt`: the feed's poster, then the still from that moment, cover the jump), and the feed's own player
goes on from wherever the viewer leaves it (`emitPostSlide` with a time) rather than starting again. Saved fills the
bookmark in the rail's own colour. Swiping between pages never blinks: two pages ahead (and one behind) are laid out
with their videos loaded and waiting (from the moment the zoom open has finished: until then only the page opened on
has its player and pictures, since a large photo or poster is decoded and resized on the main thread as it
arrives, which made the zoom drop frames; profiled with Instruments), a video's still is its very first frame (Mux `time=0`) so the player takes over
without a jump, and in dark mode the top row keeps one style over photos and videos alike. The bottom tab bar plays no
haptic, and neither do Home's Orbit | Buzz, Explore's Housing | Roommate | Marketplace and its "+", Messages'
Chats | Groups, the profile's section tabs or the inbox's All | Unread | Requests pills. A swipe up moves on: a reel goes on
into the Reels feed (only reels, page by page, the other campus choice keeping the page on screen while what follows comes
from the new choice); a post in For you goes on down For you, its next pages loading as needed; a square in a profile grid
(Posts, Reels, Saved, Liked) goes on through that grid; a saved post through your saved posts; a post's own screen and a
post shared in a chat go on into the Reels feed. Words-only posts and listings keep their own screens. A buzz's photos or
video open here too (`viewerItemFromBuzz`): the tapped tile grows to the screen, a sideways swipe moves between its
photos, and closing lands on the tile of the photo on screen (`origins`). From a Buzz list (the feed, search, My
buzzes) a swipe up or down moves through that list's buzzes with media, as loaded, then its next pages from where it has
got to, with its own ranking (`BuzzViewerList` and useBuzzList's `viewerPages`, `buzzAfter`), into Buzz's store but not
into the list, which stays where it was; folded and inactive buzzes, words-only ones and replies are passed over. From a
buzz's own thread screen it is the one buzz. The
page is anonymous: its author is nobody, it shows the thread's alias and the words as the Buzz card does (no profile, no
links out of the words), and its rail is Buzz's own, wired to the same store and actions as the card (votes, replies on
the thread's screen, Share with the thread's link only); no post function takes its id (`sourceType` "buzz" is not a
post's, and the post menu, likes, saves, reports and double tap stop at once for it). The source
hands its pages over (`src/lib/reel-viewer.ts`), so the viewer opens at once with the
row's counts (a grid square, which knows only the post's id, loads its post as it comes near, its picture standing in,
the same view all along, until the loaded page has drawn its own: no black frame between the two), and
what you like, save or comment there shows on the row when you come back (`emitPostEngagement` in `src/lib/posts-events.ts`);
a post deleted there leaves the feeds too.
The bar scrolls like Instagram's (`src/lib/collapsing-header.ts`): it slides up out of the way as the page on screen
scrolls down, by as much as the page moved, and slides back the moment the page scrolls up, however far down it is; a
swipe or a tap between pages brings it back too, and Reels never moves it. Orbit's card feed and Buzz both move it.
On the full-screen Orbit (2026-11-21 to 11-24), which paged whole screens, the bar stayed put while the feed scrolled
(the owner's brief, 2026-11-22), and the rest of this paragraph is how it worked: only the stories pill steps away, fading, while the
finger drags the feed down past 24 points (on to later posts), and comes back the moment it drags up as far, or once
the feed is at its top (the first post, or the row open); only the finger's drag decides, never the settle after it,
so a small pull that springs back never makes it flicker (`scrolledAway` in `orbit-section.tsx`). The bar fades away
only while a post is clear after a pinch (`HomeTopTabs` `hidden`). On Buzz the filter bar slides under it first,
then rides away with it (both from Buzz's one scroll value, `scrollValue` in the collapsing header), so Buzz's feed
reaches the top edge too. The same goes for Explore's and Events' search and filters (DiscoveryBar; the bar with the
title stays put): they slide up under the fixed bar
as the list under them scrolls down, and back as soon as it
scrolls up. The bottom bar never moves. The choice lives in
`src/lib/home-scope.ts` and drives Orbit and Posts alike: those pages have no filter chips of their own (Buzz keeps its
own filter bar, see Buzz below).
Explore (housing.tsx in the code, opened by the compass in Home's top bar — a screen of its own above the tabs since
Events took its place in the bottom bar on 2026-11-21: Back returns to Home, and no bottom bar is drawn there) works the
same way with three pages,
**Housing | Roommate | Marketplace** (apartments, roommates, items) (`src/app/housing.tsx`): the big "Find"
title, then three levels and nothing more (`src/components/discovery-bar.tsx`, shared with Events): the three labels
with the sliding aurora underline; one search field (searching the page on screen) with the filter button beside it,
which counts the filters on; and one row of small round pills, see-through with a hairline ring (the one in force in
UniBuzz blue, ring and words, on the soft blue fill): the page's few quick filters, each applied with one tap (Furnished, Pets OK, Within 1 mi on Housing; Has a room, Looking for a room on Roommate; Furniture, Textbooks,
Electronics, Kitchen on Marketplace), a chip for every other choice in force (video tours included), which a tap
drops, and Clear.
Everything else is in the sheet the button opens (`src/components/housing/filter-sheet.tsx`, one set of choices per
page, a dot by each group in force, Reset, applied on "Show results"): apartments sort, bedrooms, rent, distance from
campus, furnished, pets and video tours; roommate posts has a room or looking, a budget cap, who the post is open to,
distance and video; items every category, sort, condition and price. The chips and the counts come from
`packages/shared/src/discovery.ts` (`exploreQuickFilters`, `exploreActiveChips`). The bar slides up under the title as
the page scrolls. It opens on Housing, a swipe or a tap on the label above the
pager moves to Roommate or the Marketplace and back (silently, by tap or swipe, like Home's), and the floating "+"
(no haptic either) follows the visible page ("List an apartment",
"Create roommate post" or "Sell an item"). The order comes from `HOUSING_SECTIONS` in `packages/shared/src/constants.ts`.
The Marketplace page is the old Marketplace tab's grid, moved in whole (`src/components/housing/marketplace-section.tsx`):
the same cards and hearts, its categories in the quick filters and the sheet, its search (applied
once typing pauses, a spinner in the box meanwhile) and "Sell an item", a page at a time as it scrolls; the old
`/marketplace` address redirects to it.
Profiles work like Instagram too: a Follow button (it reads "Following" once you follow), follower / following
counts that open your own two lists (on anyone else's profile, the friends you have in common, since who follows whom
is private; signed out, a log-in prompt), and, signed in, the Following segment of the Home toggle (while Posts has a tab), which keeps only the
posts of people you follow on Posts. Builds from before private follower lists show empty lists on other people's
profiles once migration 21 is live, so publish this code (`npx eas-cli@latest update --channel preview`) right after
applying it. Comments open in a TikTok-style sheet, full width (2026-11-22: edge to edge with no gap at its sides, down
to the screen's bottom, only its top corners rounded; `Sheet` with `edge="full"`, every other sheet still floating):
the header or the list pulled down from its top drags it down and closes it past a quarter of its height or with a
flick (`SheetScrollView`), and with the keyboard up the sheet's top stays where it was while the list gives way and the
composer rides just above the keyboard, on the UI thread (`KeyboardRoom`). "N comments" up top with a Top / Newest sort, each comment with
a heart and its count (a dislike stays private), Reply, replies folded behind "View N replies", the composer pinned at the
bottom, and a hold on a comment for Reply / Report / Block / Delete (your own comment, or any comment on your post). A commenter's
photo or name opens their profile; in the sheet it closes the sheet first and opens the profile once the sheet has gone
(`CommentProfileOpener` in `src/components/comments.tsx`, 2026-11-25), so the thread is never left over it; a like on a
post, a reel or a comment buzzes the phone through `expo-haptics` (`src/lib/haptics.ts`). The same file holds the rest of the vocabulary: a selection tick for chips, segments, switches and the sound buttons, the softest impact when a primary button commits or a list is pulled to refresh, success when something is published, and a warning or an error with the alerts that ask before a delete or report a failure (`alertWithHaptic`). Tapping the tab you are on scrolls its page back to the top, as on every iOS tab bar (`src/lib/tab-reselect.ts`).
The Share button on posts, reels and listings opens a sheet of your friends (full width since 2026-11-23, edge to edge and down to the screen's bottom like the comments, its list pulling it down from its top: `edge="full"`, `SheetScrollView`), the people you follow who follow you back
(`src/components/share-sheet.tsx`, mounted once in `src/app/_layout.tsx`): search, tap one or more faces, add an optional
note and Send, and each friend gets a chat message with the post as a card that opens it, the note under it; "Share to…"
at the bottom is the system share sheet. It needs migration 17 (`supabase/migrations/20260926000000_shared_posts.sql`).

The Profile tab is your profile (`src/components/profile/`, one `ProfileView` for the tab and for `/profile/[id]`), its
top kept as the owner chose it (2026-10-31): the cover band with round buttons over it, since 2026-11-22 the menu's gear
at the left (Find friends, Settings and privacy, Saved, the legal pages, Log out) and Home's magnifier at the right (the
search screen), where Find friends and the gear were; your photo in its aurora ring with a "+" to change it, Share profile
(a sheet with the profile's QR code and Share) and Edit profile beside it; your full name (the account sheet, Log out),
@username (made from your name at sign-up, changed in Settings → Account & Profile → Edit profile, which Edit profile
opens too) with a QR icon; then, with no labels (2026-11-15, the owner's pick of three), the university in bold (17pt)
with the major and class year under it in grey, "Computer Science · ’28" (the year in the text colour; major and year
from Settings → Account & Profile → Major & class year; what is missing drops out); the bio; and the
card with Posts | Followers | Following | Likes (every like on your posts, reels and listings); then the tabs
Posts | Classes | Reels | Saved | Liked | Listings as icons (the open one filled, with a short underline under its icon
(32 points, rounded ends; tab-wide until 2026-11-25) and a small mark of who can see that section: a lock for Only me, two people for Friends, a globe for
Everyone; the filled icon and the mark crossfade with the swipe on the native side, like the underline, so they never
wait for the pager to settle), over Instagram's grid: three 3:4 tiles to a row (9:16 on Reels), edge to edge with a
hairline between them and square corners, a play count on videos only (Listings: your live
apartments, roommate posts and items for sale, each tile its picture with only the kind's small icon on it, no
words). A stacked profile has Back at the top
left instead of the gear, and on your own the menu with Find friends at the right. The Classes tab lists classes by semester, this one first (up to 12 each; add your own there with the subject and course number as two boxes, "CS" and "3358", kept as the one code "CS 3358" the database checks, the section, the days and times it meets and the room; a hold on a class card offers Edit (the same form, filled in; Save moves you between course chats when the section changes) and Delete, which asks first, and there is no other way to change or remove one; once a class is in or changed, the form closes and a line under "Add class" says so, the button bringing it back). Listing a section puts you in that section's course chat, a group in Messages shared by everyone at your campus taking it this semester: the first classmate's listing creates it, removing the class leaves it, a notification tells you about both, it cannot be renamed or hand-filled, and it goes with the semester after a week's notice (migration 24).
Settings (`src/app/settings.tsx` and `src/app/settings/`, Apple's Settings in UniBuzz's colours: inset grouped sections,
compact rows, SF Symbols, native switches, small aurora icon tiles, all from `src/components/settings/settings-ui.tsx`)
keeps your photo with Change photo at the top, then a short menu whose sections each open their own screen with the
system's push: **Account & Profile** (Edit profile: name, @username and bio, with Save; University; Major & class year,
with Save; your sign-in email; and Account Management, where Delete account sits alone at the very bottom as quiet red
text, asks first, and deletes everything), **Privacy** (who can see Classes, Saved, Liked and Listings, each picked from
a sheet; My buzzes and How Buzz anonymity works), **Safety & Security** (Blocked accounts, with Unblock; Activity
status; Account status; the Community Guidelines; how to report), **Notifications** (new places near campus; whether
the phone allows UniBuzz's notifications, with a row into the phone's Settings), **Appearance** (Light, Dark, System)
and **About & Support** (help, the Privacy Policy and Terms on the website, the version). Switches and choices save at
once, with a tick, and go back if the save fails; the two forms save with Save in their header and ask before
discarding changes. Each saves only what it changed (`updateProfileSettings` in `packages/shared`, which never writes a
column it was not given). The university picker searches by name, city or email domain (`matchUniversities`) and lets
you choose only the university your confirmed sign-in email proves (`verifiedCampus`, `universityChoice`), sealed at
the top; every other says which address it needs; an account no university verifies chooses freely, as before.
Classes, Saved, Liked and Listings each have a setting (Everyone, Friends, Only me; friends are people you follow who
follow you back), changed from the line at the top of the tab or in Settings → Privacy; by default Classes is Friends and
Saved, Liked and Listings are Only me (migration 37). A visitor without access gets no tab for that section at all (the
pager has one page per tab they get), while you always see all six. A sideways swipe changes tab only when it is meant
(`intendedSwipe` in `src/components/profile/profile-view.tsx`): dragged at least 18% of the page (56 points at least),
or flicked at 500 points a second or more over at least 24 points; anything less springs back to the open tab. Each tab
keeps its page mounted and its grid loaded once. The Profile tab keeps its whole layout as it scrolls, the bottom bar
included (it never collapses there): the header scrolls up under the floating bar and the tabs row sticks under it. Someone
else's profile, pushed over the feed, closes with a swipe right from anywhere on its first tab (iOS's own back swipe,
following the finger, the feed underneath where it was); on its first tab the pager takes no touches, since that swipe
waits for any sideways scroll view to give up and the pager never does, and a leftward drag moves it under the finger
instead (`firstTabSwipe`). Your own photo or name on a post, a reel, a comment or a mention opens the Profile tab rather
than a copy of it (`useOpenProfile` in `src/lib/open-profile.ts`). A square never
changes under a finger (no dimming: a touch that turns into a scroll or a swipe would flash it), a tap is a touch that
moved under 10 points (`TAP_SLOP` in `src/components/profile/profile-tile.tsx`: a slide inside a square no longer opens the
post), and its picture is kept decoded in memory as well as on disk, so a square drawn again shows it at once. Hold one of your own posts or reels in the grid (or use
its ••• menu) to pin it to the top of your profile, three at most. Someone else's profile has Follow, Message and More
(block, report) instead. It needs migration 18 (`supabase/migrations/20260927000000_profile_page.sql`: usernames, the
who-can-see settings, `profile_classes`, likes readable only through functions, `profile_stats`, `post_view_counts` and
`feed_posts.pinned_at`); without it the header still shows, with zeros, and each tab says what it could not load.

The Messages tab is the inbox (`src/app/(tabs)/messages.tsx`): the big "Messages" title with Home's magnifier in the
top-right corner (the search screen, since 2026-11-22, where the new-message pencil was; the pencil now sits at the
right of the search box below, giving way to Cancel while a search is on), Chats | Groups with Home's sliding aurora underline (each label's unread count raised just after it), a rounded search box and the All | Unread |
Requests pills (each with its count; Requests on Chats only), then the two pages side by side in a pager like Home's: a
swipe or a tap on a label moves between your direct chats and your group chats, silently, as on Home. All of that header
scrolls away with the list, point for point as if it were part of it, and comes back only as the list returns to its
top (the status bar stays clear: rows pass out of sight under it); only the bottom bar stays, whole. A drag that starts
on the title or between the controls scrolls the list too. Before the other page comes into view its list is moved to
match, so the header never jumps between Chats and Groups; a new pill or a search starts both lists at the top, and
during a search the header holds still with results passing under it. On Chats the row of
friends online now sits above the chats (photo, name, the time at the right, the last message under it, no line between
rows; no @usernames anywhere in Messages, names only, though typing a handle still finds the chat). A long press on a row (or Chat
info) mutes that person's messages everywhere or that group, and a group also offers every group chat at once, each for 1, 8 or
24 hours or until unmuted (`src/lib/use-mutes.ts`, migration 26: the message and the unread count still arrive, only the notice is
withheld); a muted chat shows a small bell-slash after its name. While Unread is chosen and lists something, a "Mark all as
read" pill floats above the bottom bar, as in GroupMe: one tap marks every chat it lists read in one call
(`mark_conversations_read`, migration 27), the rows and the Messages badge clearing at once (`reportMessagesRead` in
`src/lib/use-unread.ts`) and the server catching up behind. Requests holds the direct chats that people you do not follow started with you, until you reply or follow them
(`src/lib/use-message-requests.ts`: nothing is stored for it, it is read off the chats, the follow stats and whether you
have written in each, so every device agrees). Searching looks only in the page on screen.

A shared post, reel or listing in a chat is a photo bubble too, as a sent photo would be: its picture fills the chat's photo width
(4:5 for a post or a listing, taller for a reel) with who posted it and its words on a shade along the bottom, and no label of what
it is; one without a picture stays a card of its words. A tap opens it as before (`SharedPostBubble` in `message-bubble.tsx`).

A chat (`src/app/messages/[id].tsx`) is laid out like the Messages app on iOS 26, its top bar, bubbles and message bar on one
16-point side margin (`CHAT_EDGE`). The floating top bar (`src/components/messages/chat-header.tsx`) is one row of three glass
pieces, each 44 points tall on one centre line: Back in a glass circle on the left; in the middle of the screen a glass capsule
with the chat's name and, under it, the activity line ("Active now" after a small green dot, "Active 5 min ago", or "4 members");
and the chat's photo on the right (the other person's, with the green dot while they are active; a group's two members
overlapping, as in the inbox). The capsule and the photo open the chat's details (Search is there); Audio call and Video call
join the right side only while calls are on. Nothing solid sits behind the bar: the messages scroll under it and are dimmed and
blurred into the screen's colour (iOS 26's scroll edge effect, `scrollEdge` in `src/lib/theme.ts` over a `ProgressiveBlur` held
at full strength behind the bar), nearly solid behind the controls and fading out 20 points below them, so the name and the
clock always read. The other side's face sits beside the last message of each of their runs, level with its bottom, as in
Instagram's DMs: in a group each sender's own (a tap opens their profile), in a one-to-one chat the header's
(`chatPeerFace` in `chat-header.tsx`: an anonymous poster's mask while hidden, a business's logo, never a staff member's
photo). The bubbles (`message-bubble.tsx`) have, as in Instagram, no times under them: a small centred stamp
("**Today** 14:05", "**Yesterday** 09:30", "**Mon, 3 Mar** 10:15", the day a weight above the time, in the phone's own time zone) sits above the first message of each day and
above any message that comes after half an hour's quiet; a tap on a message's words shows its exact time under it until the next tap
(a hold shows it as the menu's title, for photos, voice messages and the like too); your newest message says "Sending…", "Sent" or
"Delivered" under it; and "Seen", with the readers' small photos, sits under the last message they read. A group shows the sender's
name above a run of theirs. The words are 16-point, in UniBuzz's own colours: yours on the aurora, its blue into its
indigo corner to corner (`bubbleMine`, `bubbleMineFill` in `src/lib/theme.ts`, white words at 4.5:1 or better), theirs on
a neutral grey (`bubble`), 36 points tall for one line, with 20-point corners; a run of messages from one
person reads as one stack, its bubbles 2 points apart and their corners on the sender's side tightened to 6 points where they
meet (a voice message or a call row too). A message that arrives, or that you send, rises a little and grows from its own bottom
corner on a spring. A message of one to three emoji and nothing else is a sticker (`jumboEmoji` in
`packages/shared/src/stickers.ts`): drawn large with no bubble (56 points for one, 42 for two or three), popping in from small
with a little bounce; typed or picked from the sticker sheet, it is the same message, so the website, the inbox, reports
and every rule treat it as words. A message's photos and videos sit in one block with 18-point corners and a hairline
edge (a white photo keeps its edge on a white screen), a video with a glass play button and a glass pill with its
length. The message bar (`composer.tsx`) floats too, the same fade over the messages above it: "+" in a 44pt glass
circle (photo or video, camera, file), a fully rounded 44pt see-through glass capsule holding the 16pt field (it grows to about six
lines, then scrolls) and, at its end, three 32pt tools: stickers (`sticker-sheet.tsx`: reactions, campus life and moods, the
ones you sent lately first, kept on the phone; a tap sends one at once and leaves what you typed in the field), photos and
videos straight from the library, and the microphone; once something is typed or picked the tools fade and the aurora Send
springs in, the slot gliding to its new width with the field. An anonymous poster's bar has stickers but no "+", photos or
microphone (they send words only). The voice recorder
that stands in for it while you record keeps the same sizes; picked files and the message being answered sit on glass panels above it. With the
keyboard down the bar keeps the home-indicator space; with it up the bar rides on the keyboard, 8 points above it, and the
messages rise with it as one piece, the newest just above the bar and never under it. Both are lifted frame by frame on the
UI thread by Reanimated's keyboard tracking (`useAnimatedKeyboard`, `keyboardLift` in `composer.tsx`) rather than laid out
again by a KeyboardAvoidingView, so the bar never lags behind the keyboard or jumps, and the list's far end keeps the same
extra room for its oldest message to clear the header. Where Reanimated can find the keyboard's view it also follows a
swipe down on the messages (interactive dismissal); on the iOS 26 Simulator it could not, and the bar went down with the
keyboard once it was let go, as before.

Swipe a message to the right (`swipe-to-reply.tsx`, in direct and group chats alike; a hold offers Reply too) to answer it: a reply
mark surfaces from under it, the phone ticks when the drag is far enough, and letting go puts the quote ("Replying to Maya", the
words or "Photo" / "Voice message" / …, with the picture when it is on screen) above the field, with an ✕. The reply carries a
quote of the original above its bubble (`reply-quote.tsx`), tucked behind it Messenger style; tapping the quote jumps to the
original, loading older pages on the way as a search result does. The database builds the quote itself from the original
(`messages.reply_to`, migration 31, `supabase/migrations/20261024000000_message_replies.sql`): the app sends only the
original's id, the original must be in the same chat, the quote never changes afterwards and stays if the original is deleted;
`replyOf()`, `replySnapshotOf()` and `replyText()` in `packages/shared/src/message-replies.ts` read and build it the same way.

Voice messages (`src/components/messages/voice-recorder.tsx`, `voice-bubble.tsx`, `src/lib/voice.ts`, `src/lib/voice-audio.ts`;
expo-audio): with nothing typed or picked, Send is a microphone. A tap records in the bar (discard, a red dot and the time on a
glass capsule, the voice's level moving as you speak, and Send); it sends at once as an "audio" attachment (mono AAC at 44.1 kHz
and 96 kbps, the encoder's best quality, up to five minutes) into the chat's private files. A voice message plays in a waveform
bubble that fills in as it plays, through the loudspeaker at full level (the playback session is always set, and awaited, before
a play, since the session a recording leaves behind plays through the quiet earpiece path), out loud even on silent, pausing
other apps' music while it plays; once it has started a speed pill offers 1×, 1.5× and 2× (pitch corrected, kept for every voice
message and across launches). A build without expo-audio (made before it) shows no microphone and lists voice messages as files.
Messages' Chats and Groups labels carry red counts of their unread messages (adding up to the tab's badge), refreshed as
messages arrive and as chats are read here or elsewhere.

Snaps (`src/app/snap/index.tsx`, `src/app/snap/[id].tsx`, `src/components/snap/`, `src/lib/snap-capture.ts`; the rules
are migration 28's, see the root README): Snap in the create sheet opens the phone's own camera (a photo, or a video up to
30 seconds; in the Simulator, which has no camera, the photo library) over whatever is on screen, through a see-through
screen that shows nothing until there is something to show, so closing the camera lands you where you were. A photo is
re-encoded as a JPEG at most 1920 px long, without its metadata. The take fills the screen on black (a photo over a blurred
copy of itself) with close and "take another" (the camera again; it waits for Send To to be fully gone, since iOS presents
nothing over a sheet that is still leaving) and the Aurora "Send To". That starts the upload (straight from the file, with
progress) and slides up Send To, a full page since 2026-11-25 (`send-to-sheet.tsx`, a full-screen modal; the owner's brief:
a whole page as camera apps have, not a sheet): the chevron that closes it beside a search field, All | Recent | Friends
pills, your direct chats, the most recent first, then your friends, in full-width rows, a ring per person that fills with the Aurora when picked (only what turns on bounces), and a bar that
rises with who it goes to and the round send button: a spinner and "Sending… 42%", then the plane flies off and a tick
lands on green, and the Snap fades away. In a chat (`snap-bubble.tsx`) a Snap is the same large bubble as a sent photo, at the Snap's own shape, and never its picture: it
shows only its 32-pixel preview (of the photo, or the first frame of the video) in its own colours, lightly softened under a
semi-transparent pane of frosted glass (Liquid Glass on iOS 26, a thin system blur elsewhere, with a hairline of light round its rim), so
its colours and shapes show softly through and nothing can be made out (with Reduce Transparency there is no pane and the preview is
blurred heavily instead), with "Tap to view" or "Delivered" on a glass mark in the middle and "Snap" in the corner; tapping opens it full screen once (a photo until
you tap, swipe it down or close it; a video plays through once with a bar along the top). Once opened the bubble keeps the same blurred
preview (migration 32 leaves it on the message) at seven tenths of the size, with "Opened" and "You viewed it" / "They viewed it" on the
mark. A Snap that expired, was deleted or went unopened loses its preview, as before, and shows its status on a plain dark surface (so
does a Snap sent from an app too old to make a preview); the chat follows realtime updates of its messages, so both sides change at once.

Under the bubble, Snapchat style, the newest thing that happened to the Snap with its time ("Delivered · 14:02", "Opened · 14:05",
"Screenshot taken · 14:05", "Snap deleted", "Expired"), a quiet grey note for every kind, never a warning, and a tap on it (or Snap activity on a hold) opens the Snap's whole
story on a sheet (`snap-activity-sheet.tsx`): sent, delivered, opened, every screenshot or recording, deleted, expired, each with its
time, on both sides of the chat and kept after the Snap is over. The database logs it on the message (`messages.snap.activity`,
migration 33, `supabase/migrations/20261026000000_snap_activity.sql`): the chat reports "delivered" when a Snap reaches it, the one
view reports "opened" together with what that phone can detect, the viewer reports a screenshot (`report_snap_capture()`, the sender
getting a "snap_activity" notification at once), the sender can take a waiting Snap back (Delete Snap on the sheet or the hold menu:
`delete_snap()`, the file going at once and every chat saying "Snap deleted"), and the purge logs "expired". Detection is only ever what
the viewing phone can do, and the sheet says so (`src/lib/snap-capture-guard.ts`, expo-screen-capture): an iPhone reports every
screenshot and blacks out the screen while it is recorded or mirrored (iOS gives apps no recording event, so none is claimed); an
Android phone blocks screenshots and recordings outright while the Snap is open; a build without the module reports "none", and the
sender is told that nothing on it would be reported. The viewer
opens it once (`open_snap()`), loads it through Storage's signed-in download with your own session (every request, each
range of a video too, is checked against the view, so nothing can be loaded after it), keeps a photo in memory only, and closes with a tap, a swipe down, its close button, the end of a video or the app going to the background,
calling `close_snap()`. Both screens leave on a timer rather than when their fade reports it ended, so an interrupted
fade can never leave an invisible screen taking the touches. Until migration 28 is applied, sending says Snaps aren't set
up yet.

Calls (`src/app/call/[id].tsx`, `src/components/calls/`, `src/lib/calls.ts`, `src/lib/call-sounds.ts`; the rules are migration 35's, see the root README) are **paused and hidden** for the launch (since 2026-11-02, to hold down operating costs): `CALLS_PAUSED` in `src/lib/calls.ts` leaves Audio call and Video call out of every chat's bar (Info stands alone), listens for no ring (so no incoming-call screen and no Join banner), sends a link to `call/[id]` to Messages, makes no Calls channel on Android, and keeps a past call's row as history only (no phone at its end, nothing on a tap, long press still offers the message's actions). `coming-soon.tsx`, a small glass "Coming Soon · Audio and video calls" pill, now answers only if something still asks the provider for a call. Start Metro with `EXPO_PUBLIC_CALLS_ENABLED=1` (in a development build) to bring them back. When on: the chat's top bar has Audio call and Video call in glass circles beside Info (Search moved into the chat's details). A call is its own full screen on a dark stage with a soft Aurora wash, like FaceTime: the other person's video filling it (or their photo in a ring while they have no camera) with your own camera in a small window at the top right, mirrored while it is the front one; a group is a grid of two columns, you among them, the people still ringing faded with "ringing" under their names, the one speaking ringed in blue; their name and the call's standing at the top ("Calling…", "Ringing…", "Connecting…", then the running time), and a glass bar along the bottom with mute, speaker, camera, flip camera (while the camera is on) and the people in the call (a group), each filled white when its state is on, and the red End button under it. An audio call starts on the earpiece and a video call on the speaker. `CallProvider` (around the whole app in `_layout.tsx`) watches your own `call_participants` rows over realtime and looks again whenever the app comes to the front: a call ringing you fills the screen over whatever is open (`incoming-call.tsx`: the caller's photo breathing in a ring, "UniBuzz Video", Decline and Accept) while the phone rings and buzzes (`assets/sounds/ring.wav`, through expo-audio, the ring respecting the silent switch), for at most 45 seconds; the caller hears a ringback and gives up at 45 seconds ("No answer"), and two short notes mark every end. In the chat a call is a row (`call-row.tsx`: the phone or camera in a circle, "Video call" with "3:24", "No answer", "In progress" or "Calling…" under it, "Missed audio call" in red) that follows the call live, calls back on a tap or joins a call still going on, and a glass pill under the bar offers to Join a call going on in the chat that you are not in (`call-banner.tsx`). A phone whose app is in the background or closed is rung by a push (migration 36; `src/lib/push.ts` keeps a Calls channel on Android with the app's ring and the expo-notifications plugin bundles `assets/sounds/ring.wav` into both apps): while the app is open the push shows nothing (the app rings on its own), and a tap on it opens the incoming call if it is still ringing, as a tap on any other push opens its link (`watchNotificationTaps`, used by `CallProvider`). The media module is only in the app's own builds (`CALLS_AVAILABLE` in `src/lib/calls.ts` looks for it): in Expo Go a call still rings, answers and writes its rows, and the call screen says this copy cannot carry calls, with End. Leaving the call screen in any way hangs up (`leave_call()` runs when it unmounts too), and when everyone else has gone, yours ends on its own.

A direct chat shows the other person's activity status under their name, like Instagram (`src/lib/use-activity-status.ts`,
the wording in `packages/shared/src/activity.ts`): a small green dot and "Active now" while they are online, otherwise
when they were last active ("Active 5 min ago", "Active 3 hours ago", "Active yesterday", "Active 2 days ago", redrawn every
30 seconds, asked again every minute in view and whenever they send a message), or nothing when there is nothing to show
(they hide theirs, or a block; someone who has never written to you shows "Active now" while online, never a time); group
chats keep "N members". Presence (`src/lib/presence.tsx`) runs only while you show your own status: when the app goes to
the background it stamps your last-active time and stops showing you online at once, while it still can (a phone runs no
timer in the background; a glance at Notification Center is not leaving); back in front it stamps first and shows you
again once that stamp confirms your status is still shown; it stamps the time and reads the block list every minute in
front, leaves out people blocked either way, and stops at once when you log out. Settings → Safety & Security → Activity
status turns it off, and then you see nobody's either and your app stops marking messages "Delivered" (people see "Seen"
once you read something new); Settings reads your profile again whenever it opens, and the switch is sent
(`set_show_active_status()`, the only way to turn it back on) only when you flip it. It needs migration 22
(`supabase/migrations/20261011000000_activity_status.sql`); without it no green dots show and chat headers have no
activity line. Builds from before it meet on the old public presence channel, so once it is live they and this version no
longer see each other online and they show no last-seen times, and their Settings can no longer turn activity status back
on: publish this code (`npx eas-cli@latest update --channel preview`) right after applying it.

The Maestro flows in `e2e/flows/` check this in Expo Go on the booted iOS Simulator and take
screenshots (Maestro 2 keeps them under `~/.maestro/tests/<run>/`, with debug files that hold whatever a flow was
given: remove a run's folder after a flow that took a link or a password). They need
[Maestro](https://maestro.mobile.dev) installed in `~/.maestro`, Java 17 or newer (`JAVA_HOME`), `npx expo start`
running (`METRO_PORT` when it is not on 8081), and seeded test data:

```bash
cd apps/mobile
SUPABASE_ACCESS_TOKEN=sbp_... node e2e/sim-seed.mjs      # test users and sample posts (the test account and Leo follow each other, so Leo is a friend to share with; Maya lists CS 3358 and MATH 3398 for this semester, visible to everyone); prints the login, writes e2e/.sim-state.json
e2e/run.sh e2e/flows/00-signed-out.yaml                 # signed in only: opens on Log in ("Welcome back"), the eye shows and hides the password, a deep link to a signed-in screen lands on Log in, Sign up and Forgot password open, nothing else does
EMAIL=... PASSWORD=... e2e/run.sh e2e/flows/01-signed-in.yaml   # your own profile (adds CS 1428 under Classes and removes it, Saved says only you can see it), then likes, comments (write, heart, reply, delete from the hold menu), shares the top post with Leo and finds the card in your chat with him (Messages), votes, replies, the Campus | Global toggle under the labels (skipped while it is hidden), follows and unfollows Maya (her Classes tab shows CS 3358, her Listings tab her apartment), opens your own Followers (Leo) and Maya's Mutual friends (none: Leo follows her one way), as the seeded account
SUPABASE_ACCESS_TOKEN=sbp_... node e2e/sim-seed-thread.mjs   # nested replies and votes for 03-buzz-thread.yaml (Buzz v2 writes are service-role only)
SUPABASE_ACCESS_TOKEN=sbp_... node e2e/sim-cleanup.mjs  # removes the test data afterwards
```

Password recovery has its own two flows and its own account, on staging only, while staging's mail is caught by the
sandbox (`node scripts/mail-sandbox.mjs`; each run of 05 sends one email):

```bash
cd apps/mobile                                          # SUPABASE_ACCESS_TOKEN, STAGING_SUPABASE_REF, MAILTRAP_API_TOKEN and MAILTRAP_SANDBOX_ID in the environment
eval "$(node e2e/recovery-account.mjs env)" && npx expo start --go --port 8082   # Metro with staging's public keys
EMAIL="$(node e2e/recovery-account.mjs create)"         # a confirmed student at a made-up address; no email
METRO_PORT=8082 e2e/run.sh e2e/flows/05-password-recovery.yaml -e EMAIL="$EMAIL"   # Log in → Forgot password? → Send reset link → "Check your email"
RESET_LINK="$(node e2e/recovery-account.mjs link "$EMAIL")"   # the caught email's link, followed: the app's address with its session
USED_LINK="$(node e2e/recovery-account.mjs used "$EMAIL")"    # the same link a second time: the app's address with Auth's refusal
METRO_PORT=8082 e2e/run.sh e2e/flows/06-password-reset-link.yaml -e RESET_LINK="$RESET_LINK" -e USED_LINK="$USED_LINK" -e NEW_PASSWORD=…   # the form, a mismatch refused, the password saved, signed in, the used link expired
node e2e/recovery-account.mjs delete "$EMAIL"           # log out in the app first, or it keeps a dead session
```

The link reaches the form only with the session as its query: Expo Router drops what follows a native link's `#`
before a screen sees it. No email leads to the app's reset screen today; the app asks for a link to the website's page.

The sign-up flow (migration 84) has two flows and a helper, on staging only, with migration 84 applied there, the
"Confirm signup" email printing its code (`node scripts/signup-code-email.mjs`) and staging's mail caught by the
sandbox (each run of 10 sends one email). iOS puts two sheets of its own over these screens, and the flows answer
both: "Use Strong Password?" when the password field is focused (Maestro cannot see it, and it takes what is typed;
flow 10 taps its X where it sits on the iPhone 16e, so another model needs that point changed), and "Save Password?"
over the code screen (declined, "Not Now", by whichever flow meets it):

```bash
cd apps/mobile                                          # SUPABASE_ACCESS_TOKEN, STAGING_SUPABASE_REF, MAILTRAP_API_TOKEN and MAILTRAP_SANDBOX_ID in the environment; Metro on 8082 with staging's keys
EMAIL="$(node e2e/signup-flow-account.mjs seed)"        # a classmate with the same major, two people from the same hometown, two catalog courses, two organizations; prints the address to sign up with; no email
METRO_PORT=8082 e2e/run.sh e2e/flows/10-signup-account.yaml -e EMAIL="$EMAIL" -e PASSWORD=…   # student or professor → the account, the university named from the address → "Enter your code"
CODE="$(node e2e/signup-flow-account.mjs code "$EMAIL")"   # the code in the caught email
KEEP_APP=1 METRO_PORT=8082 e2e/run.sh e2e/flows/11-signup-steps.yaml -e CODE="$CODE" -e YEAR=…   # the code, then major and class year (YEAR: this year + 4), a class added with the "Add a class" form (a catalog course filling it in, section 001 typed) under the notice about class chats, hometown shown and high school kept, a bio, people and organizations with why, Home's prompt
node e2e/signup-flow-account.mjs state "$EMAIL"         # what the database holds for the account: it only looks
node e2e/signup-flow-account.mjs delete "$EMAIL"        # log out in the app first; the account and everything the seed made
```

An organization's sign-up in steps (migrations 82 and 87) has four flows and a helper, on staging only, with both
migrations applied there, the "Confirm signup" email printing its code and staging's mail caught by the sandbox (each
run of 14 sends one email). The same two sheets of iOS's are answered as in flow 10. Flow 16 is run without
`KEEP_APP`, so that `run.sh` relaunches the app: it must open on step 5, where 15 stopped. No flow picks a photo:
iOS's own picker took a tap by position only; to look at that step, staging also needs migration 88 and Expo Go must
be allowed to read the Simulator's library.

```bash
cd apps/mobile                                          # SUPABASE_ACCESS_TOKEN, STAGING_SUPABASE_REF, MAILTRAP_API_TOKEN and MAILTRAP_SANDBOX_ID in the environment; Metro on 8082 with staging's keys
EMAIL="$(node e2e/organization-signup-account.mjs seed)"     # two students of the campus who could answer for the organization, the first with a photo; prints the address to sign up with; no email
eval "$(node e2e/organization-signup-account.mjs values "$EMAIL")"   # ORG_NAME, SEARCH, OWNER, OWNER_NAME, OTHER, OTHER_NAME
METRO_PORT=8082 e2e/run.sh e2e/flows/14-organization-signup-account.yaml -e EMAIL="$EMAIL" -e PASSWORD=… -e ORG_NAME="$ORG_NAME"   # "Register an organization" → the name and kind → the address and password → "Enter your code"
CODE="$(node e2e/organization-signup-account.mjs code "$EMAIL")"     # the code in the caught email
KEEP_APP=1 METRO_PORT=8082 e2e/run.sh e2e/flows/15-organization-signup-steps.yaml -e CODE="$CODE" -e SEARCH="$SEARCH" -e OWNER="$OWNER" -e OWNER_NAME="$OWNER_NAME" -e OTHER="$OTHER"   # the code → step 3, the search and the pick → step 4, about, services, website → step 5
METRO_PORT=8082 e2e/run.sh e2e/flows/16-organization-signup-submit.yaml -e EMAIL="$EMAIL" -e ORG_NAME="$ORG_NAME" -e OWNER_NAME="$OWNER_NAME"   # relaunched: step 5 again, Back to step 4's answers, the hours sheet, the review and Edit, Submit → "Waiting for …"
P=(-e OTHER="$OTHER" -e OTHER_NAME="$OTHER_NAME")       # given to every run of 17
node e2e/organization-signup-account.mjs answer "$EMAIL" decline     # the person named answers, signed in as themselves
KEEP_APP=1 METRO_PORT=8082 e2e/run.sh e2e/flows/17-organization-pending.yaml -e EXPECT="$OWNER_NAME declined" -e SHOT=declined "${P[@]}"   # Check again → declined → Choose another owner → "Ask …" → "Waiting for <the other>"
node e2e/organization-signup-account.mjs answer "$EMAIL" accept
KEEP_APP=1 METRO_PORT=8082 e2e/run.sh e2e/flows/17-organization-pending.yaml -e EXPECT="With staff for review" -e SHOT=accepted "${P[@]}"
node e2e/organization-signup-account.mjs verify "$EMAIL"             # a staff member of the run, with a second factor, verifies it by the console's function
KEEP_APP=1 METRO_PORT=8082 e2e/run.sh e2e/flows/17-organization-pending.yaml -e EXPECT="Create, .*" -e SHOT=open "${P[@]}"   # Check again → the tabs
node e2e/organization-signup-account.mjs state "$EMAIL"              # what the database and the account's metadata hold: it only looks
node e2e/organization-signup-account.mjs delete "$EMAIL"             # log out in the app first; the account, its organization, its files and the run's people
```

Buzz without professors (migration 85) has two flows and the website walk's accounts, on staging only, with
migration 85 applied there. Neither sends an email or writes anything:

```bash
cd apps/mobile                                          # SUPABASE_ACCESS_TOKEN and STAGING_SUPABASE_REF in the environment; Metro on 8082 with staging's keys
node ../../supabase/tests/staging/professor-e2e-accounts.mjs create     # a student, a professor and two classmates, their sign-up flows finished; no email
xcrun simctl openurl booted "$(node ../../supabase/tests/staging/professor-e2e-accounts.mjs login professor)"   # signs the professor in, once the app is open
METRO_PORT=8082 e2e/run.sh e2e/flows/12-professor-buzz.yaml  # Orbit alone on Home, Buzz's screens are the professor's notice, no Buzz under Privacy, no BUZZ in the camera
xcrun simctl openurl booted "$(node ../../supabase/tests/staging/professor-e2e-accounts.mjs login student)"     # log out in the app first
METRO_PORT=8082 e2e/run.sh e2e/flows/13-student-buzz.yaml    # a student keeps the tab, the Privacy section and BUZZ in the camera
node ../../supabase/tests/staging/professor-e2e-accounts.mjs delete     # log out in the app first; remove the runs' folders under ~/.maestro/tests/ (the link holds a password)
```

An organization account hidden while the app has its screens open has three flows, a helper and a driver, on staging
only, with migration 82 applied there and the organization left open by the website's walk
(`STOP_AFTER="it likes a student's post and comments on it" … node apps/web/e2e/organization-accounts.mjs`):

```bash
cd apps/mobile                                          # SUPABASE_ACCESS_TOKEN and STAGING_SUPABASE_REF in the environment; Metro on 8082 with staging's keys
node e2e/organization-hidden.mjs seed                   # its Reel and Story; the student Cara follows it, liked its Reel, saved its post, commented on it, sent its post to Bob as a chat card
eval "$(node e2e/organization-hidden.mjs values)"       # ORG, ORG_FIRST, ORG_POST_TEXT, REEL_TEXT, ORG_POST, REEL, ORG_PROFILE, CHAT
xcrun simctl openurl booted "$(node e2e/organization-hidden.mjs login)"   # signs Cara in, once the app is open
E="-e ORG=$ORG -e ORG_FIRST=$ORG_FIRST -e ORG_POST=$ORG_POST -e REEL=$REEL -e ORG_PROFILE=$ORG_PROFILE -e CHAT=$CHAT"   # plus -e ORG_POST_TEXT="…" -e REEL_TEXT="…", quoted
METRO_PORT=8082 e2e/run.sh e2e/flows/07-organization-shown.yaml $E …    # Home, the profile's Liked and Saved tabs, the chat card, Saved, its Reel, its post, its Story paused: all left open
node e2e/organization-hidden.mjs hide                   # staff hide it; the database announces it; the app is not touched
KEEP_APP=1 METRO_PORT=8082 e2e/run.sh e2e/flows/08-organization-hidden.yaml $E …   # every screen left open is without it, with no tap and no pull
node e2e/organization-hidden.mjs rows                   # as before 08: it only looks
node e2e/organization-hidden.mjs show && node e2e/organization-hidden.mjs seed   # shown again; 07 passes again
METRO_PORT=8082 e2e/organization-missed.sh              # a screen that missed the announcement: 09, once for a like, a comment, a save, a Reel's like, a reply to a Story and Message on the profile
```

Flow 08 reads the screens flow 07 left open, so `KEEP_APP=1` keeps `run.sh` from relaunching the app.
`organization-missed.sh` runs `09-organization-missed.yaml` in two parts for each tap: the screen is opened while the
organization is shown, the organization is then hidden with `hide --unannounced` (the row written with the
announcement's trigger off for that one transaction, as a phone that was asleep meets it), and the tap is refused by the
database: the app says "This post is no longer available" (the Story, the account), why, and "Nothing was sent.", and
the post leaves. One tap a run, since the first refusal takes everything the organization posted off every screen. The
Story's step is a reply, not the heart: in Expo Go the floating developer button lies over the Story's heart. It ends
with the organization shown. Log out in the app before the accounts are deleted (`organization-e2e-accounts.mjs
delete`), and roll the migrations back on staging.

The flows that like, vote or post (01 to 03) only ever act as a seeded `ui-sim-…` account and
stop if someone else is signed in on the simulator (they read the email on the account sheet behind your name on the
Profile tab, which shows "Edit profile" when you are signed in); 00 and 04 only look.

Roommate posts have no public comments, anywhere: someone looking for a roommate is reached in private. Their screen
(`src/app/roommates/[id].tsx` through `src/components/listing-detail.tsx`) carries the Posts action bar right under the photos
(under the words when there are none), the same one as in the Roommates feed: the heart with its count, Share, the outlined Inbox
pill that opens a private chat with the poster (your own post's opens your Inbox) and the bookmark at the far right; every listing
detail, the poster card with Message, and the menu (Save, Share, Report) stay. A roommate video tour in Reels has an Inbox button on
its rail in place of the comments one; the chat opens with a first message
about the post. `hasPublicComments()` in `packages/shared` decides it for the app and the website; Marketplace items have none either
(the seller is reached through Inbox or Message), while posts, reels, apartments and Buzz keep their threads.

## Search

The search screen (`src/app/search.tsx`, opened from the magnifier beside the bell in Home's top bar; it was the
Discover tab until Events took that place in the bar) is Instagram's search for every campus at once. The box at the top
finds people (any university: `searchPeople`), topics (#tags, by their start) and posts (the start of each word typed),
under Top | Accounts | Topics | Posts (`src/components/discover/discover-search.tsx`); a tag typed in full always offers
its page. With the box empty it shows what is popular: trending topics, then the posts and reels with the most going on
lately as Instagram's Explore grid (a tall tile, the first video among five, beside four squares, then a row of three,
the tall side alternating: `discoverMosaic` in packages/shared), with "Suggested for you" (accounts from every
university, with their campus and follower count) a little way down. Everywhere by default, your own campus at a tap.
A tile opens the full-screen viewer with the rest of the grid to swipe through, as on a profile. A #tag in a caption, a
trending topic or a topic result opens the topic's page (`src/app/topics/[tag].tsx`): its post count and grid, Top or
Recent.

The rankings are the database's (migration 44, `supabase/migrations/20261103000300_discover.sql`): `discover_refresh()`
scores every post and reel of the last 90 days (likes, comments and views against age, as Reddit's "hot"), every tag
(recent use, weighted by engagement and by how many different people use it) and every student account (followers, new
followers, engagement on recent posts) every 10 minutes (pg_cron), and the readers (`discover_feed`, `discover_accounts`,
`discover_topics`, `discover_topic_posts`, the searches) run as the caller, so blocks, posts hidden by moderators,
suspended accounts and business sessions stay out exactly as everywhere else. Before migration 44 the screen still works:
the grid is the newest posts and reels, the suggestions the newest people, and topics are empty
(`packages/shared/src/queries/discover.ts`).

## Events

Events (`src/app/(tabs)/events.tsx`), the campus's calendar, is the bottom bar's second tab (it was a screen of its own,
opened from a calendar in Home's top bar, between 2026-11-15 and 2026-11-21): the big "Events" title with
Saved at its right,
For you | All events above a pager, with Explore's three levels (DiscoveryBar: the labels, one search field with the
filter button, one row of chips, all sliding up under the title as a page scrolls), and the floating "+" to publish.
Since 2026-11-25 Events' top is drawn exactly as Messages' is (the owner's brief; DiscoveryBar's `look="messages"`, its
measures `INBOX_MEASURES` from `src/components/messages/inbox-header.tsx`): the same title row, no line under the
labels, the inbox's 46-point search field, the filter button bare like the inbox's pencil, and filled pills as All |
Unread | Requests are (blue when on). Explore keeps its own look.
The quick filters narrow both pages with a tap: Today, This week, Weekend (`eventDateRange` in packages/shared, on the
campus's clock; Upcoming is none of them), then a chip for each event type in force, a tap from being dropped, and
Clear. The filter button counts the choices in force and opens a sheet (`src/components/events/event-filter-sheet.tsx`)
with When and Event type: Academic, Career, Social, Sports, Music, Arts, Tech, Wellness, Cultural, Service, Faith and
Other (`EVENT_CATEGORIES`), any number of them, Reset and "Show results", and Your interests at the bottom. **For you** (`src/components/events/for-you-events-section.tsx`) ranks the campus's upcoming
events for the person (`rankEvents`: picked interests, the categories they keep saving and opening, the organizations
they follow, how soon, how many others saved it; signed out, soonest and most saved first), asks once for interests
in a single line that opens `src/app/events/interests.tsx` and can be dismissed for good (remembered on the phone,
`src/lib/event-interests.ts`; the filter sheet's Your interests stays; a save re-ranks at once), and suggests
organizations to follow while they follow few. **All events** (`all-events-section.tsx`) is time order under day headings ("Today", "Tomorrow", "Thu,
Nov 12"), a page at a time. Each row (`event-card.tsx`) is the picture or the category's glyph, the title, when, where,
who is holding it and the category, then a row of buttons as under a post (2026-11-25): the heart and the comments
with their counts, Share, a Going pill with how many are going (blue once you are) and the bookmark; cancelled events
stay, greyed and marked. An event's page (`src/app/events/[id].tsx`) adds the organization with a Follow pill, Like |
Comment | Share | Going | Save, who is going (their faces and first names, a tap opening a profile; everyone signed in
who may see the event sees every name, the owner's choice), the registration link as the one big button and, for the
organization's members, Edit, Cancel and Delete. Comments open the same sheet as a post's. Likes, comments and Going
need migration 69 (`20261121000000_event_engagement.sql`): on a server without it the app shows Save | Share |
Directions as before (`useEventEngagementReady`, `src/lib/event-engagement.ts`). Nobody is notified of a like or a
comment on an event (it has no owner); a reply to a comment there notifies its writer. Saved events are
`src/app/events/saved.tsx` and a group on Saved; interests `src/app/events/interests.tsx`.

Events come from two places (migration 61, `supabase/migrations/20261113000000_events.sql`): the university's own
ICS and RSS calendars, which staff add in the website's console and the website syncs (`event_feeds`, source `feed`),
and verified clubs, student organizations and departments (`organizations`), whose members publish their own
(`src/app/events/new.tsx`, `edit/[id].tsx`, the form in `src/components/events/event-form.tsx`). Any student creates
an organization (`src/app/organizations/new.tsx`) and owns it; until staff verify it, its events are `pending` and show
to its members alone. An organization's page (`src/app/organizations/[id].tsx`) has its events, its people, Follow,
and for owners Edit and Members (`members/[id].tsx`: add by name, make owner or editor, remove; the database keeps one
owner). The saved and followed sets are read once and flipped optimistically for the whole app
(`src/lib/event-saves-store.ts`, `organization-follows-store.ts`, built on `id-set-store.ts`); times are shown on the
campus's clock (`src/lib/campus-time-zone.ts`, `universities.timezone`). Sharing sends the website's `/events/<id>`.

## Buzz

Buzz is UniVerse's anonymous campus feed, ported screen for screen (`src/components/buzz/`, the Buzz page of Home in
`src/components/home/buzz-section.tsx`, the screens in `src/app/buzz/`), on the shared Buzz v2 data layer
(`packages/shared/src/buzz`: `buzz_v2_*` database functions for reads and actions, the website's moderated
`POST /api/buzz` and `/api/buzz/<id>/replies` for new buzzes and replies, called with the session's access token). It is
painted in **Phosphor**, UniVerse's incognito world (`phosphor` in `src/lib/palette.ts`: a near-black green canvas, lime
accents, a coral downvote), the same in Light and Dark, and Phosphor appears nowhere else. As Home's pager comes to Buzz
its top bar turns Phosphor too, your photo gives way to a plain person glyph (not drawn at all while the pager rests on
Buzz, so nothing on the Buzz page shows who is looking) and the Buzz label carries a small lime mask
(`src/components/home/buzz-top-bar.tsx`). Home's bar stays put on Buzz; Buzz's own filter bar slides away instead.

- **Gate.** Signed out, the page asks you to log in. Before the current guidelines are accepted it shows the inline
  "Before your first buzz" panel (never a sheet), only while the page is the one on screen, and loads nothing else; "Not
  now" goes back to the section you came from, and swiping through Buzz always works. A thread, Search and My buzzes show
  it with Back.
- **Feed.** Under Home's bar a filter bar (the search pill, Hot | New | Top, Campus | Global) slides up as the feed
  scrolls down and back as it scrolls up; Top adds Today | This week | All time; Hot shows today's prompt with "Answer
  anonymously" and, once anyone has answered on that feed, "See all N answers" (its thread, which Hot then leaves out of
  the list below; "No answers yet. Be the first." before that); small campuses get a note; an empty campus Hot feed moves to Global with a banner (cold start). Cards show
  the alias (an emoji in a dashed ring of its colour, never a photo), "You · Anon X" on your own, the campus on Global,
  your own items' review status, the title and words (six lines, Show more), 1–4 photos or one video (a tap opens them in
  the full-screen viewer, anonymously: see the viewer above), a poll (results once you vote), the support link, "Top reply" (the
  thread's most upvoted reply, two lines, a tap opening the thread at it: it unfolds to it, scrolls there and lights it
  up a moment), and the vote pill (optimistic, tap again to undo, coral down), replies and share. A top reply needs 3
  upvotes (`BUZZ_TOP_REPLY_MIN_UPVOTES`) and more up than down; it is never a reply that touched on self-harm, a hidden
  one, one you reported or one from an anon you hid; it keeps its thread alias. The database picks it
  (`supabase/migrations/20261108000100_buzz_top_reply.sql`); without that migration cards show none. Community-collapsed
  cards fold to "Hidden by the community · Tap to view". Under the alias line, the category its author picked ("📚
  Classes"; nothing when none). A day's prompt thread shows "✦ Daily prompt" where the alias
  would be and counts answers; an answer posted as its own buzz has the prompt as its title and "Daily prompt · See all
  answers" linking to that thread. The FAB (a pen with the mask, at the bottom right; it stays while the feed scrolls and
  becomes the collapsed bottom bar's twin, opposite it) and the camera's BUZZ open the composer (the camera's since
  2026-11-25: the same sheet over the paused camera, photos and video included, its X back to the camera's mode; the
  camera had a words-only composer of its own before, `buzz-stage.tsx`, which now shows only the guidelines gate).
- **Composer.** A full-height sheet (the system's page sheet on iPhone): "You're anonymous", Campus | Global with what
  each means, a category (one row of chips, `BUZZ_CATEGORIES`; optional, tap the chosen one again for none; the line
  under it says what belongs there; a database without `supabase/migrations/20261108000300_buzz_categories.sql` does
  not keep it), an optional title, the words (500), up to 4 photos (re-encoded on the phone,
  no metadata, stored in the anonymous folder: `src/lib/buzz-photos.ts`) or one video of at most a minute (refused before
  upload: `src/lib/buzz-video.ts`), a poll (2–4 options, 1/3/7 days, unlocked 24 hours after joining) and "Buzz it".
  Answering today's prompt ("Answer the prompt"), the prompt is the title, always (the database sets it), and "Where your
  answer goes" picks Prompt's thread (the default: a reply in that day's prompt thread on the feed, words only, then the
  thread opens at it) or Its own buzz (a thread of its own, photos and polls allowed). Each day's prompt has one thread
  per campus and one on Global, owned by no one and made by its first answer
  (`supabase/migrations/20261108000200_buzz_prompt_threads.sql`); on a database without it an answer is its own buzz. While
  the account cannot post, "Muted until … · Details" stands in for the actions. A blocked text gets the engine's sheet
  (Edit, the guidelines, and support resources where they apply); a held one says it is with the safety team.
- **Thread.** The root large, then the conversation as a tree, laid out like Reddit's: every reply under the one it
  answers, one step in, at any depth, with its alias mark, its words across the row (17 pt) and one quiet line of
  actions at its right (the menu, Reply, the votes on nothing). A subtle grey-green line runs down from each reply below
  its words, curving into the marks of its replies, so who answers whom reads at a glance; each conversation under the
  buzz is set apart by a band. Best (the default; the choice holds for the session), New or Old orders each level. A tap
  on a reply's header folds it and everything under it ("+N ⌄"); so does a tap on any thread line, which folds the reply
  that line belongs to and brings it back into view if it was scrolled past. Past three replies under a top-level one
  (two deeper) the rest wait behind "N more replies ⌄", and past six levels "Continue this thread" shows that branch on
  its own ("All replies" goes back). A round ⌄ button at the bottom right goes to the next conversation under the buzz
  (from the top, to the first).
  Replies that arrived since you last opened the thread carry a lime dot and "N new" goes to the first (when you last
  looked is kept on the phone only, `src/lib/buzz-seen.ts`). Folds, placeholders, the reply bar ("You're anonymous",
  the "replying to" chip, 500 characters, send) or the locked line. The nesting comes from `treeParentId`
  (`supabase/migrations/20261108000000_buzz_reply_tree.sql`); on a database without it, replies show on two levels,
  deeper ones with "replying to". The tree and its rows are `buildBuzzReplyForest` and `buzzThreadRows` in
  `packages/shared`; the website still shows two levels. Posts publish after a random delay, so nothing is pushed live:
  a thread loads again when it comes back on screen, on pull to refresh, after your own reply and every 30 seconds while
  it is open, keeping the order on screen (a pull to refresh orders it afresh).
- **Menus.** Hide this thread · Hide this anon in this thread · Share (the link through the system sheet) · Report (the
  reasons, a note for "Something else"; the item then leaves your lists) · Delete (your own). Never Block, never a
  profile, never a handle.
- **Search, My buzzes, Settings, Notifications.** Search Buzz (Newest | Top, Campus | Global, suggestions); My buzzes
  (Threads | Replies, your private karma) is reached from Settings → Privacy → Buzz, never from Home, next to "How Buzz
  anonymity works"; Settings → Safety & Security → Account status lists warnings, removals and restrictions with "Got it"
  and appeals. Buzz
  notifications carry the mask, never a photo.
- **Memory only.** Drafts, folds, the search and every loaded item live in memory (`src/lib/buzz-store.ts`), never in
  AsyncStorage or SecureStore, and are wiped the moment the session ends.

## Look and feel on iPhone

The app keeps its own look (the brand blue, white or black surfaces, the system font) and adds what makes an iPhone app
feel native:

- **The Aurora.** UniBuzz's signature is a gradient, cyan → sky blue → periwinkle → violet (`aurora`,
  `auroraGlow` and `auroraWash` in `src/lib/palette.ts`, drawn with `auroraGradient` from `src/lib/theme.ts`). It is used
  sparingly: primary buttons (the compact ones that repeat down a list stay solid blue), the send buttons, the floating
  "+", the active tab's underline in Home, Explore, Messages and on a profile, the selected segment, and the rings
  around your photo in the Home bar, on the Profile tab and on a
  profile page. Under white words the stops are deep enough that a label keeps 4.5:1 across the middle where it sits;
  rings and underlines use a brighter version on black. The solid brand blue is the aurora's blue stop (#166fe5 in
  light, 4.7:1 on white), for links, icons and active chips. A roommate post's screen wears it most fully, and still
  quietly (`src/components/aurora.tsx`): its sections sit on the page instead of grey cards, its preference cards are
  panels tinted at the Aurora's faintest (`auroraPanel`, with an `auroraEdge` hairline), its status is an Aurora pill, its
  headings carry a short Aurora bar and its fact icons the Aurora's ink (`auroraInk`); the words keep the theme's own
  colours, so the contrast is the same as anywhere else. A "No longer looking" status keeps its amber.

- **Dark by default.** Until someone picks a theme in Settings → Appearance the app is Dark, on iOS and Android alike
  (`DEFAULT_THEME_PREFERENCE` in `src/lib/palette.ts`); Light and System Default stay there, and a choice is remembered.
  Anyone who already picked one keeps it.

- **Icons.** On iOS every icon is the matching SF Symbol (`src/components/icon.tsx`), in Apple's weights and optical
  alignment: filled when on, outlined when off. A like, a save, a vote and a newly chosen tab bounce once. Android keeps Ionicons.
- **Type.** One scale of Apple's text styles (`textStyle` in `src/lib/theme.ts`): the Search, Find and Messages titles
  are iOS Large Titles (34pt bold), names and screen titles are Title 2, sheet titles are Headline. Nothing is heavier
  than bold except the UniBuzz wordmark, and the system font keeps its own tracking.
- **Buttons.** One `Button` (`src/components/ui.tsx`), an iOS 26 capsule in three sizes: compact (34pt) in list rows,
  regular (44pt) for most actions, large (50pt) for the action that ends a form or a sheet. Semibold labels, a spring
  press and a soft haptic on the primary ones.
- **No waiting on what is already known (2026-11-25).** `useQuery`'s `key` (`src/lib/query-cache.ts`) keeps a
  screen's result for the session, in memory, per reader, emptied when the account changes: a screen opened again
  shows it at once and reads it again behind it (not at all while it is under 15 seconds old), and a load already
  running for the key is joined. The inbox hands each chat to the chat screen (`src/lib/chat-warm.ts`), a finger on a
  row starts its newest messages loading, and a chat keeps its newest page when left; a one-to-one chat loads the other
  person's profile behind it (`warmProfile`). The Housing, Roommate, Marketplace and Events lists hand their rows to the
  screens they open (`useKeepRows`), which show them at once; a post's page asks for everything in one round trip.
  Events, Messages and Profile render behind Home 1.2 seconds after it opens (`lazy: false` from then), so switching to
  them finds them loaded.
- **Sheets.** One `Sheet` (`src/components/sheet.tsx`) under the comments, share, filter and share-profile sheets: the
  screen dims as the sheet rises on UIKit's presentation spring, the header (or the whole sheet when nothing in it
  scrolls) pulls it down on the UI thread, and a flick or a long pull closes it. Every sheet has the same grabber,
  centred title and close button, floats 8pt in from the screen edges with 34pt continuous corners, and keeps its text
  fields above the keyboard. Menus stay the system's own action sheet.
- **Glass only where it does a job.** The tab bar and the controls over photos and video (Back over a reel, the Campus |
  Global toggle over a reel, Back and the menu over a profile cover) are Liquid Glass on iOS 26
  (`src/components/glass.tsx`). Everything else is solid, including the floating "+" buttons and the Mark all as read
  pill. Reduce Transparency swaps every glass surface for a solid fill.
- **Scrolling.** The For you, Buzz, Housing and Roommate feeds draw each row through a memoised component with stable
  handlers, so a scroll only redraws the rows whose content changed, and they keep about four screens of rows mounted
  instead of ten. Photos show the tiny blurred preview saved at upload at once and fade the full photo in over it. On
  Home (For you and Buzz), the feed runs on under the status bar to the screen's top edge once the bar has slid away, as
  Reddit's does, clearly visible: nothing opaque stays there, only a faint tint of the bar's colour behind the icons (a
  fifth of its strength at the top, gone by the status bar's bottom edge; Phosphor on Buzz, none over Reels), fading in
  as the bar's own background leaves the status bar (`statusShade` in `src/lib/theme.ts`).
- **Motion.** Buttons and glass controls dip under the finger on a spring, the blue thumb of a segmented control slides
  to the chosen option, and the rows of every feed and list fade in once as they first arrive. Reduce Motion turns the
  scaling, sliding, fading and bouncing off, and sheets then fade instead of sliding (`src/lib/accessibility.ts`).
- **Readability.** Secondary and faint text pass WCAG AA contrast (4.5:1) on the page and on cards in both themes
  (light placeholders sit at about 4.1:1 on the grey input fill). Text follows Apple's type sizes, with nothing under
  11pt apart from the counts and tags on small badges, and the shades at the top and bottom of a reel keep its white
  words readable even on a white frame.

Haptics and tap-to-top are covered with the comments above.

## Project state

- EAS project: `@apartmentbooks-team/apartment-book` (id in `app.json` → `extra.eas.projectId`)
- Bundle id / package: `com.apartmentbook.app`
- Apple Developer team: `H7F8K4XUB4` (paid membership active as of 2026-11-09). It is in `eas.json` → `submit.production.ios`,
  and deliberately **not** in `app.json` (`ios.appleTeamId`): any change to `app.json` changes the native fingerprint of
  both platforms, which would cut the testers' Android build off from updates. EAS records the team with the credentials
  when you sign in with the Apple ID, and signs every build with it.
- iOS capabilities: Push Notifications (the `aps-environment` entitlement from expo-notifications; EAS enables it on the
  App ID when it sets up credentials) and background audio (`UIBackgroundModes`, no App ID setting). No Sign in with
  Apple, associated domains, location or App Groups.
- iOS credentials on EAS (2026-11-10): the distribution certificate (expires 2027-11-09), the App Store profile, the
  push key, and an ad hoc profile (2026-11-11) holding four iPhones (the owner's and three registered through an
  `eas device:create` link on 2026-11-11). The iPhone build for all four is `preview` build `d30b8306` (internal, 1.0.0
  (1), 2026-11-21, from `828e0a4`, install link valid until 2026-12-05): it carries expo-gl for the beauty filters, so
  updates from `main` since then reach it and not the older `8f77d85f` (2026-11-11) or `b2aaee9d` (2026-11-10, the
  owner's iPhone alone). See
  "Set up Apple signing" below.
- Build profiles: `eas.json` (`production` auto-increments build numbers on EAS)
- Workflow: `.eas/workflows/create-production-builds.yml` builds both platforms on push to `main`
  once the GitHub repo is linked on expo.dev (set base directory to `apps/mobile`).
- Backend features the stores require are live: account deletion (Settings → Account & Profile → Account Management), report and
  block (••• menu on posts, More on profiles), privacy policy and terms (website `/privacy`, `/terms`).

## Set up Apple signing (once, needs the Apple ID's password and two-factor code)

EAS makes and keeps every certificate and profile; nothing is stored on a Mac or in the repo. Run these in your own
Terminal (they ask questions), from `apps/mobile`, logged in to Expo (`npx eas-cli@latest whoami` says `apartmentbook`):

```bash
npx eas-cli@latest credentials -p ios
# → production → log in to your Apple account: yes → Apple ID, password, 2FA code → team H7F8K4XUB4
# → Build Credentials → "All: Set up all the required credentials to build your project"
#   (registers com.apartmentbook.app on the team with Push Notifications, makes the distribution certificate and the
#   App Store provisioning profile)
# → Push Notifications → set up a push key (the APNs key the Expo push service sends with)
npx eas-cli@latest device:create          # each tester's iPhone, for internal (preview, development-device) builds
npx eas-cli@latest credentials -p ios     # → preview → Build Credentials → All (an ad hoc profile with those iPhones)
```

The distribution certificate is shared by the App Store and ad hoc profiles. A team holds at most a few distribution
certificates; when EAS says the limit is reached, let it revoke one it does not use, never one another app ships with.
A new iPhone means `eas device:create`, then the next `preview` build offers to add it to the profile.

## Ship to the App Store (first time)

```bash
cd apps/mobile
npx eas-cli@latest build --profile production --platform ios   # after "Set up Apple signing"
npx eas-cli@latest submit --platform ios --latest              # uploads to TestFlight / App Store Connect
```

`eas submit` offers to create the app in App Store Connect on the first run (name "UniBuzz", or another if that name is
taken, bundle id `com.apartmentbook.app`, team `H7F8K4XUB4`); add its Apple id to `eas.json` → `submit.production.ios`
→ `ascAppId` afterwards so later submissions run without questions. Then fill the listing: screenshots, description,
privacy policy URL `https://apartment-book-vyass.vercel.app/privacy`, support URL,
age rating, and the App Privacy questionnaire (email, name, photos, messages,
user content; not used for tracking).

## Ship to Google Play

```bash
npx eas-cli@latest build --profile production --platform android
npx eas-cli@latest submit --platform android --latest   # needs a Play Console service-account JSON
```

Or upload the `.aab` from the EAS build page by hand under Internal testing.

## After the first release

Later builds and submissions run non-interactively, including from CI:

```bash
EXPO_TOKEN=... npx eas-cli@latest build --platform all --profile production --non-interactive
```
