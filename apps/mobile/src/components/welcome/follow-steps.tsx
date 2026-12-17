import { useCallback } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { followReason, listOrganizationsToFollow, listPeopleToFollow, organizationKindLabel, organizationReason, type AcademicRole, type ProfileWithUniversity } from "@apartment-book/shared";
import { Avatar } from "@/components/avatar";
import { OrganizationFollowButton } from "@/components/events/organization-follow-button";
import { FollowButton, useFollowStatsMany } from "@/components/follow-button";
import { Icon } from "@/components/icon";
import { useQuery } from "@/lib/hooks";
import { supabase } from "@/lib/supabase";
import { space } from "@/lib/theme";
import { makeStyles, useColors } from "@/lib/theme-provider";

/*
 * The two screens after sign-up (migration 84): people to follow, then organizations to follow. The database ranks
 * both and says why; the words are followReason() and organizationReason() in packages/shared, so the website and the
 * app explain a suggestion the same way.
 */

/**
 * People on the person's campus, the closest matches first (class year, major, courses, high school, hometown), each
 * with the reason in words. The reason names only what the viewer may already see of the other person: someone ranked
 * by a hometown they keep for suggestions only reads "At <the university>". Names are not links here: profiles open
 * once the flow is finished.
 */
export function PeopleStep({ profile }: { profile: ProfileWithUniversity }) {
  const styles = useStyles();
  const colors = useColors();
  const router = useRouter();
  const people = useQuery(() => listPeopleToFollow(supabase, 30).catch(() => []), [profile.id]);
  const stats = useFollowStatsMany(people.data ?? [], profile.id);
  const needLogin = useCallback(() => router.push("/(auth)/login"), [router]);
  const universityName = profile.university?.name ?? null;
  if (people.data === null) return <ActivityIndicator color={colors.brand} style={{ paddingVertical: space.xl }} />;
  if (people.data.length === 0) return <Text style={styles.empty}>Nobody to suggest yet: you&apos;re among the first on your campus. You can search for people any time.</Text>;
  return (
    <View testID="welcome-people">
      {people.data.map((person, i) => (
        <View key={person.id} style={[styles.row, i > 0 && styles.line]}>
          <Avatar name={person.fullName} url={person.avatarUrl} size="md" online={false} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.name} numberOfLines={1}>
              {person.fullName}
            </Text>
            <Text style={styles.reason} numberOfLines={3}>
              {followReason(person, universityName)}
            </Text>
          </View>
          <FollowButton targetId={person.id} stats={stats[person.id]} userId={profile.id} onNeedLogin={needLogin} compact />
        </View>
      ))}
    </View>
  );
}

/**
 * The campus's organizations: those matching the person's major first (departments before clubs), then their class
 * year, hometown and high school, then the rest. The reason is about the viewer's own details, so it is always theirs
 * to see.
 */
export function OrganizationsStep({ profile, role }: { profile: ProfileWithUniversity; role: AcademicRole }) {
  const styles = useStyles();
  const colors = useColors();
  const organizations = useQuery(() => listOrganizationsToFollow(supabase, 20).catch(() => []), [profile.id]);
  const me = { program: profile.program, graduationYear: profile.graduation_year, academicRole: role };
  const universityName = profile.university?.name ?? null;
  if (organizations.data === null) return <ActivityIndicator color={colors.brand} style={{ paddingVertical: space.xl }} />;
  if (organizations.data.length === 0) return <Text style={styles.empty}>No organizations on your campus yet. They show under Events as they join.</Text>;
  return (
    <View testID="welcome-organizations">
      {organizations.data.map((o, i) => (
        <View key={o.id} style={[styles.row, i > 0 && styles.line]}>
          <Avatar name={o.name} url={o.avatarUrl} size="md" online={false} />
          <View style={{ flex: 1, gap: 2 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Text style={[styles.name, { flexShrink: 1 }]} numberOfLines={1}>
                {o.name}
              </Text>
              {o.verified ? <Icon name="checkmark-circle" sf="checkmark.seal.fill" size={14} color={colors.brand} accessibilityLabel="Verified" /> : null}
            </View>
            <Text style={styles.reason} numberOfLines={3}>
              {organizationKindLabel(o.kind)} · {organizationReason(o, me, universityName)}
            </Text>
          </View>
          <OrganizationFollowButton organizationId={o.id} compact />
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: 10 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  name: { fontSize: 15, fontWeight: "700", color: colors.text },
  reason: { fontSize: 13, color: colors.muted },
  empty: { color: colors.muted, fontSize: 15, textAlign: "center", paddingVertical: space.xl },
}));
