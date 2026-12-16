import { View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, EmptyState } from "@/components/ui";
import { useColors } from "@/lib/theme-provider";

/**
 * What an organization account finds where Explore would be (housing, roommates, the Marketplace and their create
 * flows): organization accounts do not use listings (migration 82; the database refuses them too), so a link that
 * lands here says so and offers the way back instead of an empty list.
 */
export function NoExploreNotice() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  return (
    <View style={{ flex: 1, paddingTop: insets.top, backgroundColor: colors.bg }}>
      <EmptyState
        icon="compass-outline"
        title="Explore is for students"
        body="Organization accounts do not use listings, saved listings or classes. Post, share Stories and publish events instead."
        action={<Button title="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)" as never))} />}
      />
    </View>
  );
}
