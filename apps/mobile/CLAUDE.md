# apps/mobile/ — Expo app instructions

The iOS and Android app: Expo SDK 58, React Native 0.88, expo-router. The root
[CLAUDE.md](../../CLAUDE.md) has the shared rules; [README.md](README.md) explains each screen,
device builds and store releases.

## Layout

```
src/app/(tabs)/   index (Home: Orbit | Buzz, Orbit a card feed under the story tray, a tap opening a post full screen), events, messages, profile; the bar is icons only,
                  Create in its middle (_layout.tsx)
src/app/housing.tsx  Explore (Housing | Roommate | Marketplace), pushed from the compass in Home's top bar
src/app/search.tsx  the search screen (people, topics, posts, what is popular): the magnifier beside the bell
src/app/compose/  the create flow behind Create and every "+": camera → edit → publish; listing, listing-form,
                  listing-preview for roommate posts and Marketplace items
src/app/create/   per-kind entry points: post, reel, buzz, apartment, roommate, item
src/app/…         buzz, messages, posts, reels, apartments, roommates, marketplace, profile, follows,
                  call, snap, stories, topics, settings, notifications, saved, find-people, events
                  (an event, saved, interests, new, edit; the For you | Official | Unofficial screen is the tab),
                  organizations (page, new, edit, members), organization (an organization account's editing
                  forms: its details, photo and hours, its owner or handing over, its sign-in email; a closed account's
                  sign-up steps and its pending screen stand in place of the tabs, `components/organization/`), (auth)/forgot-password,
                  reset-password (a recovery link that opens the app; Change password), welcome (the sign-up
                  flow's steps after the account: the tabs send a new student or professor there, migration 84)
src/lib/          app-only helpers: calls.ts, home-scope.ts, stories-store.ts, event-saves-store.ts,
                  organization-follows-store.ts, campus-time-zone.ts, supabase.ts, dev-overrides.ts, …
e2e/              Maestro flows (flows/*.yaml, run.sh), seed and lifecycle scripts
```

- **Signed in only.** `src/app/_layout.tsx` puts every screen in one of two `Stack.Protected` groups: signed out,
  only `(auth)/login`, `signup` and `forgot-password`; signed in, everything else (`reset-password` opens either way).
  Expo Router adds a screen file nobody declared without a guard, so declare each new screen in the signed-in group:
  `scripts/check-route-guard.mjs` (run by the root's `npm run typecheck` and `npm run check`) fails otherwise. Logging in or out needs no
  navigation of its own; the groups switch by themselves. A link opened signed out is remembered
  (`src/app/+native-intent.tsx`, `src/lib/link-target.ts`) and opened after logging in.
- **Kept out on purpose is a notice, never an error.** `useAccountAccess()` (`src/lib/account-access.ts`, over
  `accountAccess()` in `packages/shared`) says what the signed-in account opens: Buzz (students only: not an
  organization, not a member who signed up as a professor), Explore, Orbit, starting chats.
  A screen it may not open draws `AccessNotice` (`src/components/access-notice.tsx`) in its place, before asking the
  database for anything, and a button that would only meet the database's refusal is not offered, or says why
  (`orbitReadOnlyAlert`). Take the words from `packages/shared/src/account-access.ts`, never write them in a screen.
  `scripts/check-account-access.mjs` (run by the root's `npm run typecheck` and `npm run check`) fails when a listed
  screen stops asking: add a new Buzz, Explore or create screen to its lists. A camera opens only under `compose/`,
  whose layout is the gate for an organization that only reads Orbit.
- **Gone is said, and leaves the screen.** A screen that draws other accounts' posts, Stories or people leaves out
  what `useAvailability()` says is gone (`src/lib/content-availability.ts`: an organization account that closed while
  the app was open, heard once over Realtime, never polled), and a write it sends passes its refusal to
  `noteRefusedWrite()` before any error of its own: that is the notice "no longer available", in `packages/shared`'s words.

## Commands (from `apps/mobile/`)

```bash
npx expo start              # a development build (calls need one); add --go --tunnel for Expo Go
npm run ios:device          # scripts/ios-device.mjs: a free signed build on your own iPhone
npm run typecheck
npx eas-cli@latest update --channel preview --environment preview   # publish JS to installed builds
```

- **Run every Expo and EAS command from `apps/mobile/`.** At the repo root EAS finds no project
  and writes a stub `app.json` there (it happened on 2026-10-26; see
  docs/branches/business-portal-prelaunch.md), and `npx expo start` writes `.expo/` and a stub
  `tsconfig.json` there (2026-11-15). Delete such stubs; never commit them.
- `eas update` publishes JavaScript only. A change to native configuration (`app.json` plugins,
  permissions, SDK) needs a new native build; `npx eas-cli@latest build:list` shows which exist.
  The runtime version is the native fingerprint, so an update reaches only builds with the same
  native code. The fingerprint counts `apps/mobile/package.json` whole, its `scripts` included: put a new check in
  the root's scripts, not the app's (2026-12-14: a longer `typecheck` line there would have kept an update from every
  installed build). Before publishing, `npx eas-cli@latest fingerprint:compare --build-id <id>` against
  the testers' build should say the fingerprints match.
- The fingerprint is computed from the installed `node_modules`, and EAS installs the lockfile with `npm ci`. After
  switching branches, run `npm ci` at the root before `fingerprint:compare`, `eas update` or `eas build`, and merge a
  dependency change into `main` once its builds reach testers (2026-12-15: an install left from an unmerged branch
  made the Mac's runtime version differ from EAS's, and an Android build from `main` failed in *Configure expo-updates*).
- Publishing an update reaches real testers, so it is a production write.

## Configuration

- `app.json` plus `app.config.js`, which reads `CAMPCONNECT_BUNDLE_ID` and
  `CAMPCONNECT_FREE_SIGNING` at build time.
- Developer-only settings go in the git-ignored `.env.local`, never in the committed `.env`.

## Flags kept in the code

Why each exists: [docs/decisions.md](../../docs/decisions.md).

- `CALLS_PAUSED` (`src/lib/calls.ts`): calls are off and hidden (no call button, ring, banner or call
  screen; past calls are history rows) unless `EXPO_PUBLIC_CALLS_ENABLED=1`. Check it in any new
  call entry point, and never bundle that variable into a build without the owner's decision.
  Since migration 66 went live (2026-11-05) the database refuses new calls too: turning calls on also takes its
  rollback.
- `SCOPE_TOGGLE_SHOWN = false` (`src/lib/home-scope.ts`): the Campus | Global toggle is hidden.
- `HIDDEN_HOME_SECTIONS = ["posts"]` (`packages/shared/src/constants.ts`, read by the website's
  Home too): Posts has no Home tab. The app's own row is `APP_HOME_TABS` in `src/lib/home-tabs.ts`
  (Orbit | Buzz): Reels has no tab in the app either, Orbit carrying it, while the website
  keeps its Reels tab. Orbit is the card feed (`components/home/for-you-section.tsx`, `stories-tray.tsx`);
  the full-screen Orbit of 2026-11-21 to 11-24 and its folding stories row are kept
  (`orbit-section.tsx`, `stories-row.tsx`): nothing mounts them.
- `EXPO_PUBLIC_BUZZ_FIXTURES=<variant>` in `.env.local`: development only, answers Buzz from
  sample data.

## Media, gestures and the keyboard

- **Uploaded photos are private** (migrations 80 and 81): draw every picture with `Image` from
  `@/components/image`, never expo-image's own (`scripts/check-image-imports.mjs`, run by the root's `npm run typecheck`
  and `npm run check`, fails otherwise). It swaps an upload's address for a signed link (`src/lib/upload-links.ts`) cached under the file's path;
  `Image.prefetch` signs too. Anything else that needs an upload's bytes (a download, a share) must sign it first.
- A photo that zooms uses `src/components/zoomable.tsx`; a video's timeline and its "2×" pill are
  `src/components/video-controls.tsx` (1× always, 2× only while a finger is held on it). In the
  full-screen viewer a double tap on a photo zooms it; in the feeds a double tap likes (`photoDoubleTap`); on the
  full-screen Orbit (unmounted since 2026-11-24) a pinch also sprang back and left the page clear (TikTok's)
  ([docs/decisions.md](../../docs/decisions.md)).
- A bar that rides the keyboard (the chat's message bar, a story's reply row) moves by Reanimated's
  `useAnimatedKeyboard` and a transform (`keyboardLift` in `src/components/messages/composer.tsx`),
  not a KeyboardAvoidingView, and needs no new native module, so an EAS update still reaches it.
- Gesture Handler inside a React Native `Modal` needs its own `GestureHandlerRootView` in it.
- Every video plays with its sound on and there is no mute or sound button (`VIDEO_MUTED` in
  `src/lib/video-sound.ts`): keep one video playing at a time, paused when its screen is covered.
- The full-screen viewer has no Back button: it is left by a swipe to the right from the screen's
  left edge, or one on a post's first photo (`swipeChoice` in `src/lib/viewer-swipe.ts`). On Home's
  Orbit a sideways swipe moves between a post's photos and, once it leaves them, is handed to the
  pager of sections (`useSectionPager`), so Buzz is always a swipe away. Keep a way out
  of every page.
- The camera's beauty filters are for photos only: the camera records video itself, where the shader
  cannot reach. The looks are numbers in `packages/shared/src/beauty.ts`, the shader and GL in
  `src/lib/beauty-gl.ts`; expo-gl is optional, so check `BEAUTY_AVAILABLE` and never import it at a
  module's top (an older build reading an update over the air does not have it).
- A sticker is a message of one to three emoji (`jumboEmoji` in `packages/shared`): never a new
  message kind, so every reader and rule keeps treating it as words.

## End-to-end checks

- **Signed-in checks run on staging, never the live project.** `SUPABASE_ACCESS_TOKEN=…
  STAGING_SUPABASE_REF=… node e2e/sim-seed.mjs` makes three throwaway students with posts, two chats
  and a story, and prints the test login (**without `STAGING_SUPABASE_REF` it seeds production**).
  Start Metro with staging's `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` in the
  environment (they win over `.env`), sign in with
  `exp://<host>:<port>/--/dev-login?email=…&password=…&to=<route>&theme=light|dark`, and clean up with
  `node e2e/sim-cleanup.mjs` (it follows the seed's project). The token goes on the command line only.
- A temporary development screen under `src/app/` with sample data is fine for a look; never commit it.
- The iOS Simulator has no VoiceOver: check VoiceOver on a real iPhone.
- Simulator: `e2e/run.sh e2e/flows/00-signed-out.yaml` (Maestro), with data from
  `node e2e/sim-seed.mjs`; remove it afterwards with `node e2e/sim-cleanup.mjs`.
- Password recovery in the app: flows 05 (it sends one email: staging's mail must be caught) then 06, with the account
  and both links from `node e2e/recovery-account.mjs`; the commands are in README.md, "The Maestro flows". Maestro needs
  Java 17 (`JAVA_HOME`); `METRO_PORT` names a dev server that is not on 8081. Log out in the app before deleting the
  account, and remove the run's folder under `~/.maestro/tests/`: it keeps the link.
- The sign-up flow in the app: flows 10 (it sends one email: staging's mail must be caught) then 11 on the screen 10
  left open (`KEEP_APP=1`), with the people, courses and organizations from `node e2e/signup-flow-account.mjs`
  (`seed`, `code`, `state`, `delete`); staging needs migration 84 and a "Confirm signup" email that prints its code.
- An organization's sign-up in the app: flows 14 (it sends one email: staging's mail must be caught), 15 on the screen
  14 left open (`KEEP_APP=1`), 16 after `run.sh`'s relaunch (it must open where 15 stopped) and 17 once for each
  answer (`KEEP_APP=1`), with the people and the answers from `node e2e/organization-signup-account.mjs` (`seed`,
  `values`, `code`, `state`, `answer`, `verify`, `delete`); staging needs migrations 82 and 87 and a "Confirm signup"
  email that prints its code. No flow picks a photo (iOS's picker takes a tap by position only); a look at that step
  needs migration 88 on staging and Expo Go allowed to read the Simulator's library.
- Buzz without professors in the app: flows 12 (a professor: Orbit alone, the notice on Buzz's screens, no BUZZ in the
  camera) and 13 (a student keeps all of it), each signed in by the link of
  `node ../../supabase/tests/staging/professor-e2e-accounts.mjs login professor|student`; staging needs migration 85.
- A hidden organization in the app: flows 07 (shown) and 08 (hidden, on the screens 07 left open: `KEEP_APP=1` keeps
  `run.sh` from relaunching), with `node e2e/organization-hidden.mjs` (`seed`, `values`, `login`, `hide`, `show`, `rows`);
  `e2e/organization-missed.sh` runs flow 09 for a screen that missed the closing (`hide --unannounced`), one tap a run.
  Staging needs migration 82 and the open organization the website's walk leaves (README.md, "The Maestro flows").
- `e2e/snap-lifecycle.mjs` and `e2e/call-lifecycle.mjs` run between two real accounts.
- **Without a staging ref these scripts create throwaway accounts and data on the live project**
  (they need `SUPABASE_ACCESS_TOKEN`), so they are production writes. Always clean up afterwards.
