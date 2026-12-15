# mobile-expo-58-patches

- **Owner:** Sunil. **As of 2026-12-15 (UTC):** branched from `main` at `ba60b7b` (2026-11-27), `main` merged in at `fe296bf`. Written by an AI session.
- **Purpose:** the dependency advisories left after PR #139, all inside Expo SDK 58's tooling, fixed by moving the app
  to SDK 58's latest versions (no SDK change, no downgrade) with a new native build, as the owner decided
  (2026-11-27).

## What it changes

- `apps/mobile/package.json` (`npx expo install --fix` from `apps/mobile`): `expo` 58.0.19 to 58.1.0, React Native
  0.88.0 to 0.88.1, and the 29 other SDK 58 packages to the versions SDK 58 expects (`expo-router` 58.0.33,
  `expo-updates` 58.0.23, `expo-notifications` 58.1.10, `react-native-safe-area-context` 5.11.1,
  `react-native-screens` 4.30.1, …). No app code changed.
- `package-lock.json`: npm first nested the new versions under `apps/mobile/node_modules` beside the old ones at the
  root (two `expo` copies, which Metro must not see). The stale lock entries for Expo and React Native packages were
  dropped and installed again, so each has one hoisted copy; the third-party config plugins
  (`@config-plugins/react-native-webrtc`, `@livekit/react-native-expo-plugin`) keep their versions.

## Results (2026-11-27)

- `npm audit`: 13 advisories (2 high) to **6 moderate**, none in the app at run time:
  - `minimatch` (< 11.0.1) in `@expo/fingerprint` 0.22.0 (through `expo` and the WebRTC config plugin's peer): it
    matches only the project's own ignore patterns when computing the runtime version. No SDK 58 fix.
  - `uuid` 3.4.0 in `@expo/ngrok` (the optional `expo start --tunnel` helper), which calls only `v4()`; the advisory
    is about v3, v5 and v6 with a buffer. No fix in `@expo/ngrok` 4.
- `npx expo install --check`: up to date. `expo-doctor`: 20/20 (one check failed before: 31 packages out of date).
- `npm run check` (all 9 tasks, the mobile typecheck included) passes; `test:shared` 321/321.
- `npx expo export` bundles for iOS (2,867 modules) and Android (3,067).
- Native fingerprint: `49dc2a1…` on `main` to `355f83e…` here (44 sources: autolinking and the native packages), so
  **a new native build is required**. Existing builds will not take an update made from this branch, by design.

## Native builds (2026-11-27, with the owner's approval)

- EAS `preview` builds from this branch at `80d7d29` (internal distribution, channel `preview`), both **finished**:
  iOS `02f69997` (about 6 minutes) and Android `0f72ddb9` (about 25 minutes). Their install pages are on expo.dev
  under the project's builds (signed in to the team's account) until 2026-12-11; the download links are kept out of
  this public repository.
- `eas fingerprint:compare` against this branch: both match (iOS `13d1b42…`, Android `cfe89d9…`).
- The iOS build installs on the four iPhones registered to the Apple team; another phone is registered with
  `npx eas-cli@latest device:create` (from `apps/mobile`) and needs a new iOS build after it.
- Not checked here: running either build (no Android emulator on the owner's Mac; the iOS build is for devices).

## A build from `main` failed the runtime check (2026-12-15 UTC)

- **What happened:** an Android `preview` build from `main` at `c390427` (EAS `27f6af30`, 2026-12-15 00:31 UTC)
  stopped in *Configure expo-updates*: the runtime version computed on the Mac (`cfe89d9…`) was not the one EAS
  computed (`3f21293…`). Expo Doctor's version check also failed there (31 packages behind SDK 58's versions).
- **Why:** this branch was never merged, so `main` still locks the old versions (`expo` 58.0.19, React Native 0.88.0),
  and EAS installs them with `npm ci`. The owner's Mac still had this branch's install (identical to its lockfile, every
  package checked), so every fingerprint computed there, today's `eas update` from `main` included, was this branch's.
  EAS's diff listed every native package's `package.json` as changed, plus the `android` folder its prebuild writes
  (which the 2026-11-27 builds had too, and they passed).
- **Consequences:** the testers' builds above, the update published on 2026-12-14 and the Mac all agree; only `main`'s
  lockfile disagrees. An update published from `main` after a fresh `npm ci` would carry a runtime no build has, and
  reach nobody.
- **Fix, as the owner chose (2026-12-15):** merge `main` into this branch (one docs conflict, no package change; the
  lockfile stays byte-for-byte this branch's) and build from it, keeping the testers' runtime. Moving on to SDK 58's
  newest patches (`expo` 58.1.3, React Native 0.88.2, `expo-router` 58.1, …) changes the runtime on both platforms and
  is left for a later step that rebuilds both together.
- **Checks at `fe296bf`:** `npm ci --dry-run` accepts the lockfile; `eas fingerprint:compare` matches both testers'
  builds (Android `cfe89d9…`, iOS `13d1b42…`); `npm run check` 9/9 plus both app guards; `test:shared` 333/333;
  `npx expo export` bundles Android (3,074 modules) and iOS (2,344); Expo Doctor 19/20, the failing check listing 12
  packages with newer SDK 58 patches (3 minor: `@expo/ui`, `expo-router`, `react-native-screens`; 9 patch).
- **New Android build:** EAS `acb51221` from `fe296bf` (channel `preview`, the remote keystore,
  `--freeze-credentials`), **finished** 2026-12-15 01:03 UTC (about 20 minutes): EAS computed runtime `cfe89d9…`,
  the same as the Mac, so *Configure expo-updates* passed; Expo Doctor on EAS listed the same 12 packages (31 from
  `main`). In the APK: `assets/fingerprint` is `cfe89d9…`, the update channel `preview`, the production Supabase URL
  (no staging ref, no calls switch), and a v2 signature by the certificate created with the first build
  (2026-09-13 18:50 UTC), so it installs over the testers' Android build. The update published on 2026-12-14
  (Android group `1743b68f`) has the same runtime. The install page and download link are on expo.dev under the
  project's builds until 2026-12-29, kept out of this public repository.
- Not checked here: running the APK (no Android emulator on the owner's Mac).

## Next steps

1. Install the new Android build and check sign-in, Home, Stories, Reels, messages, camera and notifications.
2. Merge this PR (with the owner's approval): then `main` locks what the installed builds run, builds from `main` pass
   the runtime check, and updates from `main` reach the testers.
3. Later, as one step: SDK 58's newest patches, then new iOS and Android builds together (Expo Doctor 20/20).
