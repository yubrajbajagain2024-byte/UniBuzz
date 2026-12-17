import { Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { ORGANIZATION_ORBIT_READ_ONLY } from "@apartment-book/shared";
import { radius, space, textStyle } from "@/lib/theme";
import { makeStyles } from "@/lib/theme-provider";

/**
 * The line an organization that only reads Orbit sees at the top of its feed, as on the website's Home: why it has no
 * post, like or comment there, and the way to change that (its sign-in email, on its own screen).
 */
export function OrbitReadOnlyNote() {
  const router = useRouter();
  const styles = useStyles();
  return (
    <View style={styles.note} accessibilityRole="summary">
      <Text style={styles.text}>{ORGANIZATION_ORBIT_READ_ONLY}</Text>
      <Pressable onPress={() => router.push("/organization" as never)} accessibilityRole="link" hitSlop={8} style={({ pressed }) => pressed && { opacity: 0.6 }}>
        <Text style={styles.link}>Change email</Text>
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  note: { marginHorizontal: space.md, marginBottom: space.sm, padding: space.md, gap: space.xs, borderRadius: radius.md, borderCurve: "continuous", backgroundColor: colors.warningSoft },
  text: { ...textStyle.footnote, color: colors.warningText },
  link: { ...textStyle.footnote, fontWeight: "700", color: colors.warningText, textDecorationLine: "underline" },
}));
