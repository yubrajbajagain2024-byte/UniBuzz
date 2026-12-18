import { Alert, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ACCESS_NOTICES, buzzNoticeBody, type AccessNoticeKey } from "@apartment-book/shared";
import { Button, EmptyState } from "@/components/ui";
import { useSession } from "@/lib/session";
import { space } from "@/lib/theme";
import { useColors } from "@/lib/theme-provider";

type Router = ReturnType<typeof useRouter>;

const ICONS = { buzz: "school-outline", explore: "compass-outline", orbit: "eye-outline" } as const;

/**
 * What an account finds on a screen it is kept out of on purpose (Buzz and Explore for an organization, Buzz for a
 * member who signed up as a professor, the create flow for an organization that only reads Orbit): the reason in plain
 * words and the ways on. A notice, not an error: no "didn't load", no "Try again" (the database would answer the same
 * every time). The words are packages/shared's, the same the website shows; Buzz's are the account's own
 * (`buzzNoticeBody`: a professor is told what stays theirs and who corrects a mistaken choice).
 */
export function AccessNotice({ notice, body }: { notice: AccessNoticeKey; body?: string }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const { profile } = useSession();
  const words = body ?? (notice === "buzz" ? buzzNoticeBody(profile?.academic_role) : ACCESS_NOTICES[notice].body);
  const back = () => (router.canGoBack() ? router.back() : router.replace("/(tabs)" as never));
  return (
    <View style={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom, backgroundColor: colors.bg }}>
      <EmptyState
        icon={ICONS[notice]}
        title={ACCESS_NOTICES[notice].title}
        body={words}
        action={
          <View style={{ alignSelf: "stretch", gap: space.sm, marginTop: space.sm }}>
            {notice === "orbit" ? (
              <>
                <Button title="Post an event" icon="calendar-outline" onPress={() => router.replace("/events/new" as never)} />
                <Button title="Change email" variant="secondary" onPress={() => router.replace("/organization" as never)} />
              </>
            ) : null}
            <Button title="Back" variant={notice === "orbit" ? "ghost" : "primary"} onPress={back} />
          </View>
        }
      />
    </View>
  );
}

/**
 * The same notice for a tap that cannot become a screen (a like, a comment, a create button): an organization that
 * only reads Orbit is told so and offered what it can do, before anything is sent.
 */
export function orbitReadOnlyAlert(router: Router) {
  Alert.alert(ACCESS_NOTICES.orbit.title, ACCESS_NOTICES.orbit.body, [
    { text: "Post an event", onPress: () => router.push("/events/new" as never) },
    { text: "Change email", onPress: () => router.push("/organization" as never) },
    { text: "Not now", style: "cancel" },
  ]);
}
