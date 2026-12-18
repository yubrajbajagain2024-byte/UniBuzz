import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Icon } from "@/components/icon";
import { Image } from "@/components/image";
import { errorText } from "@/lib/hooks";
import { pickPhotos, uploadPickedPhoto } from "@/lib/photos";
import { radius, space, textStyle } from "@/lib/theme";
import { makeStyles, useColors } from "@/lib/theme-provider";

/**
 * An organization's one picture: shown large beside what can be done with it (choose one from the library, change it,
 * remove it). A chosen photo is uploaded at once to the account's own folder and handed back as its address; the form
 * saves it with the rest. Null is no picture: the profile then shows the organization's initials.
 */
export function PhotoField({ value, onChange, userId }: { value: string | null; onChange: (url: string | null) => void; userId: string }) {
  const styles = useStyles();
  const colors = useColors();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function choose() {
    setError(null);
    try {
      const [asset] = await pickPhotos(1);
      if (!asset) return;
      setBusy(true);
      const photo = await uploadPickedPhoto(asset, "organizations", userId);
      onChange(photo.url);
    } catch (e) {
      setError(errorText(e, "Could not add the photo. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.row}>
        <Pressable onPress={() => void choose()} disabled={busy} accessibilityRole="button" accessibilityLabel={value ? "Profile photo. Change it" : "Choose a profile photo"} testID="organization-photo" style={({ pressed }) => [styles.frame, pressed && { opacity: 0.7 }]}>
          {value ? <Image source={{ uri: value }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} /> : <Icon name="business-outline" sf="building.2" size={34} color={colors.faint} />}
          {busy ? (
            <View style={styles.busy}>
              <ActivityIndicator color={colors.onMedia} />
            </View>
          ) : null}
        </Pressable>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.title}>Profile photo</Text>
          <Text style={styles.note}>{value ? "Shown on your profile, your posts and your events." : "A logo or a photo people recognize. Optional."}</Text>
          <View style={styles.actions}>
            <Pressable onPress={() => void choose()} disabled={busy} hitSlop={6} accessibilityRole="button" style={({ pressed }) => [styles.action, pressed && { opacity: 0.6 }]}>
              <Text style={styles.actionText}>{value ? "Change" : "Choose a photo"}</Text>
            </Pressable>
            {value ? (
              <Pressable onPress={() => onChange(null)} disabled={busy} hitSlop={6} accessibilityRole="button" accessibilityLabel="Remove the photo" style={({ pressed }) => [styles.action, pressed && { opacity: 0.6 }]}>
                <Text style={[styles.actionText, { color: colors.muted }]}>Remove</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </View>
      {error ? <Text style={[styles.note, { color: colors.red }]}>{error}</Text> : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  row: { flexDirection: "row", alignItems: "center", gap: space.lg },
  frame: { width: 96, height: 96, borderRadius: radius.lg + 8, borderCurve: "continuous", overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: colors.input, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  busy: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center", backgroundColor: colors.mediaScrim },
  title: { ...textStyle.callout, fontWeight: "600", color: colors.text },
  note: { ...textStyle.footnote, color: colors.muted },
  actions: { flexDirection: "row", gap: space.xl, paddingTop: 2 },
  action: { minHeight: 40, justifyContent: "center" },
  actionText: { ...textStyle.subheadline, fontWeight: "600", color: colors.brand },
}));
