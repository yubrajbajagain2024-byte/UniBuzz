import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { addOrganizationServices, ORGANIZATION_SERVICE_MAX, ORGANIZATION_SERVICES_MAX, organizationServiceSuggestions, removeOrganizationService } from "@apartment-book/shared";
import { Icon } from "@/components/icon";
import { hapticSelect } from "@/lib/haptics";
import { radius, space, textStyle } from "@/lib/theme";
import { makeStyles, useAppTheme } from "@/lib/theme-provider";

/**
 * What an organization offers, as a list of chips instead of a box of lines: a tap on a suggestion adds it, anything
 * else is typed and added with Add or the keyboard's Done (a pasted list, split by commas or lines, adds each), and a
 * chip's ✕ takes it off. The rules (no repeats, the longest a service may be, how many) are the database's, in
 * packages/shared.
 */
export function ServicesField({ value, onChange }: { value: string[]; onChange: (services: string[]) => void }) {
  const styles = useStyles();
  const { colors, isDark } = useAppTheme();
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const suggestions = organizationServiceSuggestions(value);
  const full = value.length >= ORGANIZATION_SERVICES_MAX;

  function add(text: string) {
    const result = addOrganizationServices(value, text);
    setProblem(result.problem);
    if (result.services.length !== value.length) {
      hapticSelect();
      onChange(result.services);
    }
    setTyped("");
  }

  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.head}>
        <Text style={styles.label}>Services</Text>
        <Text style={styles.count}>{value.length ? `${value.length} of ${ORGANIZATION_SERVICES_MAX}` : "Optional"}</Text>
      </View>
      {value.length > 0 ? (
        <View style={styles.chips} testID="services-chosen">
          {value.map((service) => (
            <View key={service} style={styles.chosen}>
              <Text style={styles.chosenText} numberOfLines={1}>
                {service}
              </Text>
              <Pressable
                onPress={() => {
                  hapticSelect();
                  setProblem(null);
                  onChange(removeOrganizationService(value, service));
                }}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${service}`}
                style={({ pressed }) => [styles.remove, pressed && { opacity: 0.5 }]}
              >
                <Icon name="close" sf="xmark" size={12} weight="semibold" color={colors.brand} />
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}
      {full ? null : (
        <View style={styles.row}>
          <TextInput
            value={typed}
            onChangeText={(v) => {
              setTyped(v);
              if (problem) setProblem(null);
            }}
            onSubmitEditing={() => add(typed)}
            placeholder="Add a service"
            placeholderTextColor={colors.faint}
            keyboardAppearance={isDark ? "dark" : "light"}
            maxLength={ORGANIZATION_SERVICE_MAX * 4}
            returnKeyType="done"
            // The keyboard stays up after Done, for the next one.
            submitBehavior="submit"
            accessibilityLabel="Add a service"
            testID="services-input"
            style={styles.input}
          />
          <Pressable onPress={() => add(typed)} disabled={!typed.trim()} accessibilityRole="button" accessibilityLabel="Add this service" testID="services-add" style={({ pressed }) => [styles.add, !typed.trim() && { opacity: 0.4 }, pressed && { opacity: 0.6 }]}>
            <Text style={styles.addText}>Add</Text>
          </Pressable>
        </View>
      )}
      {problem ? <Text style={[styles.hint, { color: colors.warningText }]}>{problem}</Text> : null}
      {!full && suggestions.length > 0 ? (
        <View style={styles.chips} accessibilityLabel="Suggestions" testID="services-suggestions">
          {suggestions.map((service) => (
            <Pressable key={service} onPress={() => add(service)} accessibilityRole="button" accessibilityLabel={`Add ${service}`} style={({ pressed }) => [styles.suggestion, pressed && { opacity: 0.6 }]}>
              <Icon name="add" sf="plus" size={13} weight="semibold" color={colors.muted} />
              <Text style={styles.suggestionText}>{service}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  head: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" },
  label: { fontSize: 13, fontWeight: "600", color: colors.muted },
  count: { ...textStyle.caption1, color: colors.faint },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  chosen: { flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "100%", minHeight: 36, paddingLeft: 14, paddingRight: 6, borderRadius: radius.pill, backgroundColor: colors.brandSoft },
  chosenText: { ...textStyle.subheadline, fontWeight: "600", color: colors.brand, flexShrink: 1 },
  remove: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: space.sm },
  input: { flex: 1, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, borderCurve: "continuous", paddingHorizontal: 12, paddingVertical: 11, fontSize: 16, color: colors.text },
  add: { minHeight: 44, paddingHorizontal: space.lg, alignItems: "center", justifyContent: "center", borderRadius: radius.pill, backgroundColor: colors.brandSoft },
  addText: { ...textStyle.subheadline, fontWeight: "600", color: colors.brand },
  hint: { ...textStyle.footnote, color: colors.muted },
  suggestion: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 36, paddingHorizontal: 12, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.card },
  suggestionText: { ...textStyle.subheadline, color: colors.text },
}));
