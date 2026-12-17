import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { ORGANIZATION_KINDS, parseBusinessHours, type EventPersonSummary, type OrganizationWithOwner } from "@apartment-book/shared";
import { Avatar } from "@/components/avatar";
import { BusinessHoursBlock } from "@/components/business-hours";
import { Icon, type IconName } from "@/components/icon";
import { useOpenProfile } from "@/lib/open-profile";
import { radius, space, textStyle } from "@/lib/theme";
import { makeStyles, useColors } from "@/lib/theme-provider";

/** "Student club", "University department", …: what an organization is, in words. */
export function organizationKindLabel(kind: string | null | undefined): string {
  return ORGANIZATION_KINDS.find((k) => k.value === kind)?.label ?? "Organization";
}

/**
 * "Run by": the verified student or staff member who answers for an organization, with their photo, name and
 * @username; a tap opens their profile. Shown wherever the organization is (its profile, its page, its events) once
 * that person accepted.
 */
export function RunByRow({ owner, compact = false }: { owner: EventPersonSummary; compact?: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  const openProfile = useOpenProfile();
  const name = owner.full_name || `@${owner.username}`;
  return (
    <Pressable onPress={() => openProfile(owner.id)} accessibilityRole="button" accessibilityLabel={`Run by ${name}`} accessibilityHint="Opens their profile" style={({ pressed }) => [styles.runBy, compact && styles.runByCompact, pressed && { opacity: 0.7 }]}>
      <Avatar name={owner.full_name} url={owner.avatar_url} size={compact ? 24 : 36} userId={owner.id} online={false} />
      <View style={{ flex: 1 }}>
        <Text style={styles.runByLabel}>Run by</Text>
        <Text style={styles.runByName} numberOfLines={1}>
          {name}
          {owner.username && owner.full_name ? <Text style={styles.runByHandle}>{`  @${owner.username}`}</Text> : null}
        </Text>
      </View>
      <Icon name="chevron-forward" sf="chevron.right" size={14} color={colors.faint} />
    </Pressable>
  );
}

/** One line of the panel: an icon and its words, a link when it opens something. */
function Line({ icon, text, onPress, label }: { icon: IconName; text: string; onPress?: () => void; label?: string }) {
  const styles = useStyles();
  const colors = useColors();
  const body = (
    <>
      <Icon name={icon} size={16} color={onPress ? colors.brand : colors.muted} />
      <Text style={[styles.lineText, onPress && { color: colors.brand, fontWeight: "600" }]} numberOfLines={2}>
        {text}
      </Text>
    </>
  );
  if (!onPress) return <View style={styles.line}>{body}</View>;
  return (
    <Pressable onPress={onPress} accessibilityRole="link" accessibilityLabel={label ?? text} style={({ pressed }) => [styles.line, pressed && { opacity: 0.6 }]}>
      {body}
    </Pressable>
  );
}

const open = (url: string) => void Linking.openURL(url).catch(() => {});

/**
 * What an organization account's profile adds to the normal profile (migration 82): what kind it is and whether staff
 * verified it, who runs it (once they accepted), then how to reach it and what it offers: website, email, phone, where
 * it is, its services and its hours. A line with nothing to say is left out. The name, the picture and the words about
 * it are the profile's own, copied from the organization by the database.
 */
export function OrganizationPanel({ organization }: { organization: OrganizationWithOwner }) {
  const styles = useStyles();
  const colors = useColors();
  const o = organization;
  const hours = parseBusinessHours(o.hours);
  const services = o.services ?? [];
  return (
    <View style={styles.panel} testID="organization-panel">
      <View style={styles.kindRow}>
        <Icon name="business-outline" sf="building.2" size={15} color={colors.muted} />
        <Text style={styles.kind}>{organizationKindLabel(o.kind)}</Text>
        {o.verified ? (
          <View style={styles.verified}>
            <Icon name="checkmark-circle" sf="checkmark.seal.fill" size={14} color={colors.brand} />
            <Text style={styles.verifiedText}>Verified</Text>
          </View>
        ) : null}
      </View>
      {o.owner && o.owner_status === "accepted" ? <RunByRow owner={o.owner} /> : null}
      {o.website ? <Line icon="globe-outline" text={o.website.replace(/^https?:\/\//, "").replace(/\/$/, "")} onPress={() => open(o.website!)} label="Website" /> : null}
      {o.contact_email ? <Line icon="mail-outline" text={o.contact_email} onPress={() => open(`mailto:${o.contact_email}`)} /> : null}
      {o.phone ? <Line icon="call-outline" text={o.phone} onPress={() => open(`tel:${o.phone!.replace(/[^\d+]/g, "")}`)} /> : null}
      {o.address ? <Line icon="location-outline" text={o.address} /> : null}
      {services.length > 0 ? (
        <View style={styles.services} accessible accessibilityLabel={`Services: ${services.join(", ")}`}>
          {services.map((s) => (
            <View key={s} style={styles.service}>
              <Text style={styles.serviceText} numberOfLines={1}>
                {s}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      {hours ? <BusinessHoursBlock hours={hours} /> : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  panel: { marginTop: 12, gap: space.sm },
  kindRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  kind: { ...textStyle.subheadline, fontWeight: "600", color: colors.text },
  verified: { flexDirection: "row", alignItems: "center", gap: 3, marginLeft: 4 },
  verifiedText: { ...textStyle.footnote, fontWeight: "700", color: colors.brand },
  runBy: { flexDirection: "row", alignItems: "center", gap: space.sm, padding: 10, borderRadius: radius.md, borderCurve: "continuous", backgroundColor: colors.panel },
  runByCompact: { padding: 0, backgroundColor: "transparent" },
  runByLabel: { ...textStyle.caption1, color: colors.muted },
  runByName: { ...textStyle.subheadline, fontWeight: "600", color: colors.text },
  runByHandle: { fontWeight: "400", color: colors.muted },
  line: { flexDirection: "row", alignItems: "center", gap: 8 },
  lineText: { ...textStyle.subheadline, color: colors.text, flexShrink: 1 },
  services: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  service: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: colors.input, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, maxWidth: "100%" },
  serviceText: { ...textStyle.footnote, fontWeight: "600", color: colors.text },
}));
