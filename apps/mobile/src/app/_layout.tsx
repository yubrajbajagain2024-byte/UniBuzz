import { useEffect, useRef } from "react";
import { router, Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { Platform, StyleSheet } from "react-native";
import { StatusBar } from "expo-status-bar";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ActionSheetProvider } from "@/components/action-sheet";
import { CallProvider } from "@/components/calls/call-provider";
import { ShareSheetProvider } from "@/components/share-sheet";
import { phosphor } from "@/lib/palette";
import { setLinkSession, takeLinkTarget } from "@/lib/link-target";
import { PresenceProvider } from "@/lib/presence";
import { SessionProvider, useSession } from "@/lib/session";
import { AppThemeProvider, useAppTheme } from "@/lib/theme-provider";

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        {/* Around all of the app's own providers, so the session, presence and sheet providers and every screen can read the theme. */}
        <AppThemeProvider>
          <SessionProvider>
            <PresenceProvider>
              <ActionSheetProvider>
                <ShareSheetProvider>
                  {/* Calls ring over whatever is on screen, so their provider sits around the whole stack. */}
                  <CallProvider>
                    <ThemedStack />
                  </CallProvider>
                </ShareSheetProvider>
              </ActionSheetProvider>
            </PresenceProvider>
          </SessionProvider>
        </AppThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/** Never keep the app behind the splash screen longer than this, even if the stored session does not answer. */
const SESSION_WAIT_MS = 4000;
/** After a login, how long the guards get to move from Log in to Home before a remembered link opens over it. */
const LINK_AFTER_LOGIN_MS = 250;

/**
 * The status bar and every pushed screen's header and background in the current theme; rendered under AppThemeProvider
 * so it can read it.
 *
 * UniBuzz is for signed-in students only (migration 79; docs/decisions.md). Signed out, the app is its sign-in screens
 * (log in, create an account, forgot password) and nothing else: every other screen is inside the first Protected
 * group, which sends whoever opens one (a link, a notification) to Log in. Signed in, the sign-in screens send them Home.
 * Logging out, or a session that ends (Supabase Auth refuses to refresh it), flips the guards and lands on Log in. The
 * stored session is read behind the splash screen, so a returning student goes straight to Home and never sees Log in.
 * Every screen file under app/ must be declared here, in a group or as one of the few open to both
 * (scripts/check-route-guard.mjs, run by `npm run typecheck`): one left out would be open signed out. The database
 * refuses the signed-out role whatever a screen asks for. A link opened while signed out is remembered
 * (app/+native-intent.tsx, lib/link-target.ts) and opened over Home as soon as the person logs in.
 */
function ThemedStack() {
  const { colors, isDark } = useAppTheme();
  const { session, loading } = useSession();
  const isSignedIn = session !== null;
  useEffect(() => {
    if (!loading) {
      SplashScreen.hideAsync().catch(() => {});
      return;
    }
    const timer = setTimeout(() => SplashScreen.hideAsync().catch(() => {}), SESSION_WAIT_MS);
    return () => clearTimeout(timer);
  }, [loading]);
  // Whether someone was signed in the last time the session was known: null before the stored session is read.
  const wasSignedIn = useRef<boolean | null>(null);
  useEffect(() => {
    if (loading) return;
    setLinkSession(isSignedIn);
    const before = wasSignedIn.current;
    wasSignedIn.current = isSignedIn;
    if (!isSignedIn) return;
    // Signed in: a remembered link is taken either way. On a cold start already signed in, Expo Router opened the link
    // itself; after logging in (signed out a moment ago) it is opened here, over Home, once the guards have moved there.
    const target = takeLinkTarget();
    if (before !== false || !target) return;
    const timer = setTimeout(() => router.push(target as never), LINK_AFTER_LOGIN_MS);
    return () => clearTimeout(timer);
  }, [loading, isSignedIn]);
  const content = { backgroundColor: colors.bg };
  // Android's header edge is an elevation shadow, which cannot show between a black bar and a black screen, so in dark mode
  // the content of a screen with a header starts with a hairline instead (iOS draws its own separator line).
  const contentUnderHeader = Platform.OS === "android" && isDark ? { ...content, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border } : content;
  // Buzz's screens draw their own Phosphor header; behind them (a push, a swipe back) the screen is Phosphor too, in both themes.
  const buzzContent = { backgroundColor: phosphor.canvas };
  // Settings' screens sit on iOS's grouped background (see components/settings/settings-ui.tsx), their header on the same
  // colour with no line under it, so header and page read as one surface.
  const grouped = isDark ? colors.bg : colors.panel;
  const settings = { headerStyle: { backgroundColor: grouped }, headerShadowVisible: false, contentStyle: { backgroundColor: grouped } };
  // Until the stored session is read, nothing: the splash screen is still up, so no screen is shown to the wrong person.
  if (loading) return null;
  const signedIn = isSignedIn;
  return (
    <>
      <StatusBar style={isDark ? "light" : "dark"} />
      <Stack screenOptions={{ headerTintColor: colors.brand, headerTitleStyle: { color: colors.text, fontWeight: "700" }, headerStyle: { backgroundColor: colors.bar }, headerBackButtonDisplayMode: "minimal", contentStyle: contentUnderHeader }}>
        {/* Signed out: only these. Log in is where the app opens; Create account and Log in replace each other. */}
        <Stack.Protected guard={!signedIn} redirectTo="/">
          <Stack.Screen name="(auth)/login" options={{ title: "Log in", headerBackVisible: false, gestureEnabled: false }} />
          <Stack.Screen name="(auth)/signup" options={{ title: "Create account", headerBackVisible: false, gestureEnabled: false }} />
          <Stack.Screen name="(auth)/forgot-password" options={{ title: "Reset password" }} />
        </Stack.Protected>
        {/* Signed in or out: where a recovery link that opens the app lands (its session signs the person in), and
            Settings' Change password. The development-only dev-login is open the same way (app/dev-login.tsx). */}
        <Stack.Screen name="reset-password" options={{ title: "New password" }} />
        {/* Signed in: everything else. */}
        <Stack.Protected guard={signedIn} redirectTo="/login">
          <Stack.Screen name="(tabs)" options={{ headerShown: false, contentStyle: content }} />
          {/* The sign-up flow's steps after the account (migration 84): the tabs send a new student or professor here
              until they finish it or choose "Finish later"; the screen sets its own title, Back and close button. */}
          <Stack.Screen name="welcome" options={{ title: "Welcome" }} />
          <Stack.Screen name="apartments/[id]" options={{ title: "Apartment" }} />
          <Stack.Screen name="roommates/[id]" options={{ title: "Roommate post" }} />
          <Stack.Screen name="marketplace/[id]" options={{ title: "Item" }} />
          <Stack.Screen name="posts/[id]" options={{ title: "Post" }} />
          {/* The full-screen viewer zooms open out of the picture that was tapped and back into it on the way out (see
              app/reels/[id].tsx), so it is a see-through screen with no slide of its own: the screen behind stays in view
              while the page grows over it and the backdrop darkens. It draws its own Back and closes on a swipe from the
              left edge. */}
          <Stack.Screen name="reels/[id]" options={{ headerShown: false, presentation: "transparentModal", animation: "none", gestureEnabled: false, contentStyle: { backgroundColor: "transparent" } }} />
          {/* Snaps, the same way: the phone's camera opens over whatever is on screen and the Snap then fills it, with Send
              To (snap/index); a Snap in a chat opens once, full screen (snap/[id]). Both fade in and out on their own. */}
          <Stack.Screen name="snap/index" options={{ headerShown: false, presentation: "transparentModal", animation: "none", gestureEnabled: false, contentStyle: { backgroundColor: "transparent" } }} />
          <Stack.Screen name="snap/[id]" options={{ headerShown: false, presentation: "transparentModal", animation: "none", gestureEnabled: false, contentStyle: { backgroundColor: "transparent" } }} />
          {/* Stories, the same way: over Home, fading in and out on their own, closed by a pull down (app/stories/[id]). */}
          <Stack.Screen name="stories/[id]" options={{ headerShown: false, presentation: "transparentModal", animation: "none", gestureEnabled: false, contentStyle: { backgroundColor: "transparent" } }} />
          <Stack.Screen name="buzz/[id]" options={{ headerShown: false, contentStyle: buzzContent }} />
          <Stack.Screen name="buzz/search" options={{ headerShown: false, contentStyle: buzzContent }} />
          <Stack.Screen name="buzz/mine" options={{ headerShown: false, contentStyle: buzzContent }} />
          {/* A chat draws its own floating bar (Back, the name in a capsule and the chat's photo, on glass), so the messages scroll under it. */}
          <Stack.Screen name="messages/[id]" options={{ headerShown: false, contentStyle: content }} />
          {/* A call fills the screen on its own dark stage, as FaceTime's does, and is left only by hanging up. */}
          <Stack.Screen name="call/[id]" options={{ headerShown: false, presentation: "fullScreenModal", animation: "fade", gestureEnabled: false, contentStyle: { backgroundColor: "#0b0b14" } }} />
          <Stack.Screen name="messages/new" options={{ title: "New message" }} />
          <Stack.Screen name="messages/info/[id]" options={{ title: "Chat info" }} />
          <Stack.Screen name="messages/search/[id]" options={{ title: "Search" }} />
          <Stack.Screen name="find-people" options={{ title: "Search" }} />
          {/* The search screen (people, topics, posts, what is popular) draws its own bar; opened from the magnifier beside the bell. */}
          <Stack.Screen name="search" options={{ headerShown: false }} />
          {/* Explore draws its own top bar (Back, "Find", then Housing | Roommate | Marketplace): opened from the compass in Home's top bar. */}
          <Stack.Screen name="housing" options={{ headerShown: false }} />
          <Stack.Screen name="events/[id]" options={{ title: "Event" }} />
          <Stack.Screen name="events/saved" options={{ title: "Saved events" }} />
          <Stack.Screen name="events/interests" options={{ title: "Interests", presentation: "modal" }} />
          <Stack.Screen name="events/new" options={{ title: "New event" }} />
          <Stack.Screen name="events/edit/[id]" options={{ title: "Edit event" }} />
          <Stack.Screen name="organizations/[id]" options={{ title: "Organization" }} />
          <Stack.Screen name="organizations/new" options={{ title: "New organization" }} />
          <Stack.Screen name="organizations/edit/[id]" options={{ title: "Edit organization" }} />
          <Stack.Screen name="organizations/members/[id]" options={{ title: "Members" }} />
          {/* An organization account's own details, owner and status (migration 82); closed, it sees them in place of the tabs. */}
          <Stack.Screen name="organization" options={{ title: "Organization details" }} />
          <Stack.Screen name="topics/[tag]" options={{ title: "Topic" }} />
          <Stack.Screen name="notifications" options={{ title: "Notifications" }} />
          {/* A profile draws its own floating bar (Back over the cover, the menu or More), so the cover can run under the status bar. */}
          <Stack.Screen name="profile/[id]" options={{ headerShown: false, contentStyle: content }} />
          <Stack.Screen name="follows/[id]" options={{ title: "Followers" }} />
          <Stack.Screen name="saved" options={{ title: "Saved" }} />
          <Stack.Screen name="settings" options={{ title: "Settings", ...settings }} />
          <Stack.Screen name="settings/account" options={{ title: "Account & Profile", ...settings }} />
          <Stack.Screen name="settings/edit-profile" options={{ title: "Edit profile", ...settings }} />
          <Stack.Screen name="settings/study" options={{ title: "Major & class year", ...settings }} />
          <Stack.Screen name="settings/university" options={{ title: "University", ...settings }} />
          <Stack.Screen name="settings/account-management" options={{ title: "Account Management", ...settings }} />
          <Stack.Screen name="settings/privacy" options={{ title: "Privacy", ...settings }} />
          <Stack.Screen name="settings/notifications" options={{ title: "Notifications", ...settings }} />
          <Stack.Screen name="settings/safety" options={{ title: "Safety & Security", ...settings }} />
          <Stack.Screen name="settings/blocked" options={{ title: "Blocked accounts", ...settings }} />
          <Stack.Screen name="settings/appearance" options={{ title: "Appearance", ...settings }} />
          <Stack.Screen name="settings/about" options={{ title: "About & Support", ...settings }} />
          <Stack.Screen name="settings/account-status" options={{ title: "Account status" }} />
          <Stack.Screen name="settings/buzz-anonymity" options={{ title: "How Buzz anonymity works" }} />
          <Stack.Screen name="create/apartment" options={{ title: "List an apartment" }} />
          {/* Roommate posts and items are made in the create flow too (app/compose): these hand over to it. */}
          <Stack.Screen name="create/roommate" options={{ headerShown: false, animation: "none" }} />
          <Stack.Screen name="create/item" options={{ headerShown: false, animation: "none" }} />
          {/* Posts and reels are made in the create flow (app/compose): TikTok's camera, editor and publish screen, rising
              over the app as one full-screen modal with its own stack inside. The old addresses hand over to it. */}
          <Stack.Screen name="compose" options={{ headerShown: false, presentation: "fullScreenModal", gestureEnabled: false, contentStyle: { backgroundColor: "#000" } }} />
          <Stack.Screen name="create/post" options={{ headerShown: false, animation: "none" }} />
          <Stack.Screen name="create/reel" options={{ headerShown: false, animation: "none" }} />
          {/* Kept for links: it hands over at once to the composer sheet on Home's Buzz page (see app/create/buzz.tsx). */}
          <Stack.Screen name="create/buzz" options={{ headerShown: false, animation: "none", contentStyle: buzzContent }} />
          {/* Declared so they are guarded too: a business's page titles itself; Marketplace's own list keeps the defaults. */}
          <Stack.Screen name="businesses/[id]" />
          <Stack.Screen name="marketplace/index" />
        </Stack.Protected>
      </Stack>
    </>
  );
}
