import { Text, View } from "react-native";
import { listUniversities, ORGANIZATION_KINDS, type OrganizationKind } from "@apartment-book/shared";
import { Chip } from "@/components/ui";
import { useQuery } from "@/lib/hooks";
import { supabase } from "@/lib/supabase";
import { space, textStyle } from "@/lib/theme";
import { useColors } from "@/lib/theme-provider";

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
