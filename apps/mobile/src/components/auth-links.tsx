import { Text, View } from "react-native";
import { SUPPORT_PATH } from "@apartment-book/shared";
import { openSitePage } from "@/lib/site-pages";
import { useColors } from "@/lib/theme-provider";

const LINKS = [
  { title: "Help & Support", path: SUPPORT_PATH },
  { title: "Privacy", path: "/privacy" },
  { title: "Terms", path: "/terms" },
] as const;

/** Under the sign-in screens: the website's pages anyone may open signed out, in the in-app browser. */
export function AuthLinks() {
  const colors = useColors();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: 18, rowGap: 6, paddingTop: 8 }}>
      {LINKS.map((l) => (
        <Text key={l.path} onPress={() => openSitePage(l.path)} accessibilityRole="link" suppressHighlighting={false} style={{ color: colors.muted, fontSize: 13, fontWeight: "500", paddingVertical: 4 }}>
          {l.title}
        </Text>
      ))}
    </View>
  );
}
