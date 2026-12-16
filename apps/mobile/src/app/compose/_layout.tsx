import { useEffect } from "react";
import { View } from "react-native";
import { Redirect, Stack } from "expo-router";
import { AccessNotice } from "@/components/access-notice";
import { Loading } from "@/components/ui";
import { useAccountAccess } from "@/lib/account-access";
import { useOrganizationAccount } from "@/lib/organization-account";
import { useAppTheme } from "@/lib/theme-provider";

/**
 * The create flow, TikTok's: it rises over the app as one full-screen modal (see the root layout) and keeps its own
 * stack inside, camera → editor (a quick crossfade) → publish screen (pushed from the right, swiped back); a listing's
 * goes on from the editor to its details, its form and its preview. The camera and the editor are always dark, being all
 * picture; the screens after them follow the app's theme.
 *
 * An organization account that only reads Orbit (its sign-in email is outside its university) has no post, Reel or
 * Story to make, and the database refuses them at publish: every way into this flow (Create, a profile's "Create
 * post", /compose and the older /create links) ends here, where it is told so instead of being handed a camera. Until
 * its standing is known the flow waits; an account that is not open yet goes back to its own screen.
 */
export default function ComposeLayout() {
  const { colors } = useAppTheme();
  const { access, known, isOrganization, open } = useAccountAccess();
  const { refresh } = useOrganizationAccount();
  useEffect(() => {
    // Opened by a link before the tabs read the account's state: read it now.
    if (isOrganization && !known) void refresh();
  }, [isOrganization, known, refresh]);
  if (isOrganization && !known) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: "center" }}>
        <Loading />
      </View>
    );
  }
  if (isOrganization && !open) return <Redirect href="/(tabs)" />;
  if (isOrganization && !access.orbit) return <AccessNotice notice="orbit" />;
  // The screens after the editor follow the app's theme, under a plain native bar.
  const themed = {
    headerShown: true,
    headerTintColor: colors.text,
    headerTitleStyle: { color: colors.text, fontWeight: "700" as const },
    headerStyle: { backgroundColor: colors.bg },
    headerShadowVisible: false,
    headerBackButtonDisplayMode: "minimal" as const,
    contentStyle: { backgroundColor: colors.bg },
  };
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: "#000" } }}>
      <Stack.Screen name="index" options={{ gestureEnabled: false }} />
      {/* No swipe back out of the editor: leaving it asks first (discard or save a draft), as TikTok's does. */}
      {/* The shot fades into the editor in place, quickly, as on TikTok, rather than sliding in from the side. */}
      <Stack.Screen name="edit" options={{ gestureEnabled: false, animation: "fade", animationDuration: 220 }} />
      <Stack.Screen name="publish" options={themed} />
      {/* A roommate post's or an item's own steps after the editor (or Skip): details, the listing's form, the preview. */}
      <Stack.Screen name="listing" options={themed} />
      <Stack.Screen name="listing-form" options={themed} />
      <Stack.Screen name="listing-preview" options={themed} />
    </Stack>
  );
}
