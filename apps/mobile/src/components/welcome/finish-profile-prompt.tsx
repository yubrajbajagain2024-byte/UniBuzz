import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useIsFocused, useRouter } from "expo-router";
import { finishProfilePrompt, getOnboardingState, isOrganizationRole, ONBOARDING_DONE, type OnboardingState } from "@apartment-book/shared";
import { Icon } from "@/components/icon";
import { useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { radius, space } from "@/lib/theme";
import { makeStyles, useColors } from "@/lib/theme-provider";

/** Put away, the prompt stays away this long, then asks once more while something is still empty. */
const SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;
const keyFor = (userId: string) => `unibuzz:finish-profile:${userId}`;

/**
 * Home's "Finish your profile" prompt for someone who skipped a step of the sign-up flow (migration 84): what is still
 * empty (onboarding_state()), in the shared words, and a button that opens the first such step (app/welcome.tsx). It
 * can be put away, which this phone remembers for two weeks. Nothing is drawn until both the database and the phone
 * have answered, so a prompt that was put away never flashes; an organization account has no such steps. It asks again
 * each time Home comes back into view, so it leaves once the step is filled in.
 */
export function FinishProfilePrompt() {
  const styles = useStyles();
  const colors = useColors();
  const router = useRouter();
  const focused = useIsFocused();
  const { profile } = useSession();
  const userId = profile && !isOrganizationRole(profile.role) && profile.onboarded_at != null ? profile.id : null;
  const [state, setState] = useState<OnboardingState | null>(null);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    if (!userId || !focused) return;
    let live = true;
    void (async () => {
      const [answer, until] = await Promise.all([getOnboardingState(supabase).catch(() => ONBOARDING_DONE), AsyncStorage.getItem(keyFor(userId)).catch(() => null)]);
      if (!live) return;
      setState(answer);
      setHidden(Number(until ?? 0) > Date.now());
    })();
    return () => {
      live = false;
    };
  }, [userId, focused]);

  const prompt = userId && state && !hidden ? finishProfilePrompt(state, profile) : null;
  if (!prompt || !userId) return null;
  return (
    <View style={styles.card} accessibilityLabel={prompt.title} testID="finish-profile">
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={styles.title}>{prompt.title}</Text>
        <Text style={styles.body}>{prompt.body}</Text>
        <Pressable onPress={() => router.push({ pathname: "/welcome", params: { step: prompt.step } } as never)} hitSlop={6} accessibilityRole="button" accessibilityLabel="Continue" testID="finish-profile-open">
          <Text style={styles.action}>Continue</Text>
        </Pressable>
      </View>
      <Pressable
        onPress={() => {
          setHidden(true);
          AsyncStorage.setItem(keyFor(userId), String(Date.now() + SNOOZE_MS)).catch(() => {});
        }}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="Not now"
        testID="finish-profile-dismiss"
      >
        <Icon name="close" size={18} color={colors.muted} />
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  card: { flexDirection: "row", alignItems: "flex-start", gap: space.md, marginHorizontal: space.md, marginBottom: space.sm, padding: space.md, backgroundColor: colors.brandSoft, borderRadius: radius.lg, borderCurve: "continuous" },
  title: { fontSize: 15, fontWeight: "700", color: colors.text },
  body: { fontSize: 14, lineHeight: 19, color: colors.text },
  action: { fontSize: 15, fontWeight: "700", color: colors.brand, paddingTop: 2 },
}));
