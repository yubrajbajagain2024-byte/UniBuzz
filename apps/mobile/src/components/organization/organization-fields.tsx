import { Pressable, StyleSheet, Text, View } from "react-native";
import { listUniversities, ORGANIZATION_KINDS, type OrganizationKind } from "@apartment-book/shared";
import { Icon } from "@/components/icon";
import { Chip } from "@/components/ui";
import { hapticSelect } from "@/lib/haptics";
import { useQuery } from "@/lib/hooks";
import { supabase } from "@/lib/supabase";
import { radius, space, textStyle } from "@/lib/theme";
import { makeStyles, useColors } from "@/lib/theme-provider";

/** What each kind is, in a few words, for the sign-up's list. */
const KIND_NOTES: Record<OrganizationKind, string> = {
  club: "Run by students around an interest.",
  organization: "A registered student organization.",
  department: "An office or academic department.",
  university: "The university's own account.",
};

/**
 * What kind of organization this is, as a list of rows for the sign-up's first step: one is chosen, each a full-width
 * row to tap, the chosen one marked with the accent colour and a check.
 */
export function KindList({ value, onChange }: { value: OrganizationKind; onChange: (kind: OrganizationKind) => void }) {
  const styles = useKindStyles();
  const colors = useColors();
  return (
    <View style={{ gap: space.xs }}>
      <Text style={{ fontSize: 13, fontWeight: "600", color: colors.muted }}>Kind</Text>
      <View style={styles.list} accessibilityRole="radiogroup">
        {ORGANIZATION_KINDS.map((k, i) => {
          const on = value === k.value;
          return (
            <Pressable
              key={k.value}
              onPress={() => {
                hapticSelect();
                onChange(k.value);
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${k.label}. ${KIND_NOTES[k.value]}`}
              testID={`organization-kind-${k.value}`}
              style={({ pressed }) => [styles.row, i > 0 && styles.divider, pressed && { backgroundColor: colors.input }]}
            >
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={[styles.label, on && { color: colors.brand }]}>{k.label}</Text>
                <Text style={styles.note}>{KIND_NOTES[k.value]}</Text>
              </View>
              <View style={[styles.mark, on && { backgroundColor: colors.brand, borderColor: colors.brand }]}>{on ? <Icon name="checkmark" sf="checkmark" size={13} weight="bold" color={colors.onBrand} /> : null}</View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const useKindStyles = makeStyles((colors) => ({
  list: { backgroundColor: colors.card, borderRadius: radius.lg, borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 60, paddingHorizontal: space.lg, paddingVertical: 10 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  label: { ...textStyle.callout, fontWeight: "600", color: colors.text },
  note: { ...textStyle.footnote, color: colors.muted },
  mark: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
}));

/** What kind of organization this is: a club, a student organization, a department, or the university itself. */
export function KindChips({ value, onChange, disabled = false }: { value: OrganizationKind; onChange: (kind: OrganizationKind) => void; disabled?: boolean }) {
  const colors = useColors();
  return (
    <View style={{ gap: space.xs }}>
      <Text style={{ ...textStyle.footnote, fontWeight: "600", color: colors.muted }}>Kind</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm, opacity: disabled ? 0.5 : 1 }} accessibilityRole="radiogroup">
        {ORGANIZATION_KINDS.map((k) => (
          <Chip key={k.value} label={k.label} active={value === k.value} onPress={disabled ? undefined : () => onChange(k.value)} />
        ))}
      </View>
    </View>
  );
}

/** The campuses an organization can belong to: the ones open for sign-ups (those with an email domain). */
export function useSignUpCampuses() {
  return useQuery(async () => (await listUniversities(supabase)).filter((u) => Boolean(u.email_domain)), []);
}

/**
 * The campus an organization belongs to. Its email need not be the university's (a club may have only a Gmail or
 * Outlook mailbox), so the sign-up names the campus instead. With one campus open it is picked already.
 */
export function CampusChips({ campuses, value, onChange }: { campuses: { id: string; name: string }[] | null; value: string | null; onChange: (id: string) => void }) {
  const colors = useColors();
  return (
    <View style={{ gap: space.xs }}>
      <Text style={{ ...textStyle.footnote, fontWeight: "600", color: colors.muted }}>Campus</Text>
      {campuses === null ? (
        <Text style={{ ...textStyle.footnote, color: colors.faint }}>Loading campuses…</Text>
      ) : campuses.length === 0 ? (
        <Text style={{ ...textStyle.footnote, color: colors.muted }}>No campus is open for sign-ups right now.</Text>
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }} accessibilityRole="radiogroup">
          {campuses.map((c) => (
            <Chip key={c.id} label={c.name} active={value === c.id} onPress={() => onChange(c.id)} />
          ))}
        </View>
      )}
    </View>
  );
}
