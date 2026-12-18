import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { organizationPending, type OrganizationAccountState, type OrganizationWaitRow } from "@apartment-book/shared";
import { Avatar } from "@/components/avatar";
import { Icon, type IconName } from "@/components/icon";
import { Button, ErrorBanner } from "@/components/ui";
import { useSession } from "@/lib/session";
import { radius, space, textStyle } from "@/lib/theme";
import { makeStyles, useColors } from "@/lib/theme-provider";

/** One of the three things that open the account: done, being waited for, or still to come. */
function WaitRow({ row, last }: { row: OrganizationWaitRow; last: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  const icon: IconName = row.state === "done" ? "checkmark-circle" : row.state === "waiting" ? "time-outline" : "ellipse-outline";
  const tint = row.state === "done" ? colors.successText : row.state === "waiting" ? colors.brand : colors.faint;
  return (
    <View style={styles.row} accessible accessibilityLabel={`${row.title}. ${row.state === "done" ? "Done" : row.state === "waiting" ? "Waiting" : "Not yet"}. ${row.body}`} testID={`organization-wait-${row.key}`}>
      <View style={styles.rail}>
        <Icon name={icon} size={22} color={tint} />
        {last ? null : <View style={styles.thread} />}
      </View>
      <View style={[styles.rowText, !last && { paddingBottom: space.lg }]}>
        <Text style={[styles.rowTitle, row.state === "todo" && { color: colors.muted }]}>{row.title}</Text>
        <Text style={styles.rowBody}>{row.body}</Text>
      </View>
    </View>
  );
}

/**
 * What an organization account sees once its sign-up is submitted and until the account opens, on a screen of its
 * own, apart from every form: what it is waiting for now, the three things that open it in the order they happen
 * (submitted, its owner's answer, staff's approval), the person asked, and three plain actions: look again, change
 * the details (the editing screen, pushed over this one), log out. When the owner declined, the one thing to do is
 * choose someone else, and the first button says so. The words are packages/shared's (organizationPending()).
 * It stands in place of the tabs (organization-closed.tsx); the state is read again whenever the app comes forward.
 */
export function OrganizationPendingScreen({ state, error, refresh }: { state: OrganizationAccountState; error: string | null; refresh: () => Promise<void> }) {
  const styles = useStyles();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, signOut } = useSession();
  const [checking, setChecking] = useState(false);
  const pending = organizationPending(state, Boolean(user?.email_confirmed_at));
  const owner = state.owner;

  async function check() {
    setChecking(true);
    await refresh();
    setChecking(false);
  }
  const edit = () => router.push("/organization" as never);

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 24, paddingTop: space.xl * 2, paddingBottom: insets.bottom + 32, gap: 32 }} testID="organization-pending">
        <View style={styles.head}>
          <View style={styles.mark}>
            <Icon name={pending.needsOwner ? "person-add-outline" : "hourglass-outline"} sf={pending.needsOwner ? "person.badge.plus" : "hourglass"} size={28} color={colors.brand} />
          </View>
          <Text style={styles.title} accessibilityRole="header" testID="organization-pending-title">
            {pending.title}
          </Text>
          <Text style={styles.lead}>{pending.body}</Text>
        </View>
        {error ? <ErrorBanner message={error} onRetry={() => void refresh()} /> : null}

        <View style={styles.card}>
          {pending.rows.map((row, i) => (
            <WaitRow key={row.key} row={row} last={i === pending.rows.length - 1} />
          ))}
        </View>

        {owner && !pending.needsOwner ? (
          <View style={[styles.card, styles.owner]} accessible accessibilityLabel={`Account owner: ${owner.full_name || owner.username}, @${owner.username}`}>
            <Avatar name={owner.full_name || owner.username} url={owner.avatar_url} size={44} online={false} />
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={styles.ownerLabel}>Account owner</Text>
              <Text style={styles.ownerName} numberOfLines={1}>
                {owner.full_name || `@${owner.username}`}
                {owner.full_name ? <Text style={styles.ownerHandle}>{`  @${owner.username}`}</Text> : null}
              </Text>
            </View>
          </View>
        ) : null}

        <View style={{ gap: space.sm }}>
          {pending.needsOwner ? <Button title="Choose another owner" size="large" plain onPress={edit} testID="organization-choose-owner" /> : <Button title="Check again" size="large" plain loading={checking} onPress={() => void check()} testID="organization-check" />}
          <Button title="Edit details" variant="secondary" size="large" onPress={edit} testID="organization-edit" />
          <Button title="Log out" variant="ghost" onPress={() => void signOut()} testID="organization-logout" />
        </View>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.bg },
  head: { alignItems: "center", gap: space.md },
  mark: { width: 64, height: 64, borderRadius: 32, alignItems: "center", justifyContent: "center", backgroundColor: colors.brandSoft, marginBottom: space.xs },
  title: { ...textStyle.title1, color: colors.text, textAlign: "center" },
  lead: { ...textStyle.callout, color: colors.muted, textAlign: "center" },
  card: { padding: space.lg, paddingBottom: space.lg, backgroundColor: colors.card, borderRadius: radius.lg, borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  row: { flexDirection: "row", gap: space.md },
  rail: { alignItems: "center", width: 22 },
  thread: { flex: 1, width: StyleSheet.hairlineWidth * 2, backgroundColor: colors.border, marginVertical: 4 },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { ...textStyle.callout, fontWeight: "600", color: colors.text },
  rowBody: { ...textStyle.footnote, color: colors.muted },
  owner: { flexDirection: "row", alignItems: "center", gap: space.md },
  ownerLabel: { ...textStyle.caption1, color: colors.muted },
  ownerName: { ...textStyle.headline, color: colors.text },
  ownerHandle: { fontWeight: "400", color: colors.muted },
}));
