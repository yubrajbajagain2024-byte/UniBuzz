import { useCallback, useRef, useState } from "react";
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import {
  acceptOwnershipTransfer,
  approveOrganizationAccountPassword,
  approveOwnershipTransfer,
  cancelOwnershipTransfer,
  confirmPasswordAgain,
  getOrganizationWithOwner,
  listEvents,
  listHandoverInvitations,
  listOrganizationAccountsToOpen,
  listOrganizationMembers,
  ORGANIZATION_KINDS,
  organizationAccountApproveMessage,
  organizationAccountToOpenCard,
  OWNERSHIP_TRANSFER_OWNER_INTRO,
  ownershipCardForNewOwner,
  ownershipCardForOwner,
  ownershipEndsIn,
  ownershipTransferMessage,
  respondToOrganizationOwnership,
  startOwnershipTransfer,
  type EventSummary,
  type OwnershipTransferResult,
} from "@apartment-book/shared";
import { Avatar } from "@/components/avatar";
import { EventCard, useToggleSavedEvent } from "@/components/events/event-card";
import { RowGap } from "@/components/events/events-page";
import { OrganizationFollowButton } from "@/components/events/organization-follow-button";
import { RunByRow } from "@/components/organization/organization-panel";
import { Icon } from "@/components/icon";
import { Button, EmptyState, Field, Loading, PasswordField } from "@/components/ui";
import { useCampusTimeZone } from "@/lib/campus-time-zone";
import { savedEvents } from "@/lib/event-saves-store";
import { alertWithHaptic, hapticSuccess } from "@/lib/haptics";
import { errorText, useQuery } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { radius, space, textStyle } from "@/lib/theme";
import { makeStyles, useColors } from "@/lib/theme-provider";
import { useNow } from "@/lib/use-activity-status";

/**
 * An organization's page: its picture, name and verified seal, what kind it is and how many follow it, its website, a
 * Follow pill and its words; then its upcoming events and the people behind it. A member gets "New event"; an owner
 * also Edit and Members. Pending (unverified) and hidden organizations show to their members and staff alone: the
 * database decides, this only draws what it sent. An organization with its own account (migration 82) also shows who
 * runs it once they accepted, and a way to its profile; the person it named sees the invitation here (Accept or
 * Decline: their notification opens this page), and once they accepted, a quiet Step down. A change of owner
 * (migration 89) shows its two people their part here, in the shared words: the owner in place approves with their
 * password typed again (the first of three confirmations; the organization's emailed code is the second, on its own
 * account), and the person asked accepts last. Either cancels it until it happens. The owner of an open organization
 * can also start one here, which takes their password and is their approval. Those fields are why the page's scroll
 * view lets a tap through while the keyboard is up: Approve must not take two taps.
 */
export default function OrganizationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const styles = useStyles();
  const colors = useColors();
  const { user } = useSession();
  const org = useQuery(() => getOrganizationWithOwner(supabase, { id }), [id]);
  const [answering, setAnswering] = useState(false);
  // A change of owner: the password typed for it (never kept past the step), what the last step answered, and the
  // owner's own form to start one.
  const [password, setPassword] = useState("");
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [starting, setStarting] = useState(false);
  const [newOwner, setNewOwner] = useState("");
  // The code the organization's account shows, typed here by its owner to approve the account's password.
  const [accountCode, setAccountCode] = useState("");
  const now = useNow(60_000);
  const members = useQuery(() => listOrganizationMembers(supabase, id), [id]);
  const events = useQuery(() => listEvents(supabase, { organizationId: id, from: new Date().toISOString(), limit: 50 }), [id]);
  // The hand-overs waiting on this person: asked to take an account, or the owner of one that asks to be handed on.
  const handovers = useQuery(() => (user?.id ? listHandoverInvitations(supabase) : Promise.resolve([])), [user?.id]);
  // The organizations this person owns whose account is closed until they approve its password (migration 89).
  const toOpen = useQuery(() => (user?.id ? listOrganizationAccountsToOpen(supabase) : Promise.resolve([])), [user?.id]);
  const timeZone = useCampusTimeZone(org.data?.university_id);
  const saved = savedEvents.useIds(user?.id ?? null);
  const toggleSave = useToggleSavedEvent();
  const opened = useRef(false);
  const refreshOrg = org.refresh;
  const refreshMembers = members.refresh;
  const refreshEvents = events.refresh;
  // Back from Edit, Members or a new event: read everything again, quietly (what is on screen stays meanwhile).
  useFocusEffect(
    useCallback(() => {
      if (opened.current) {
        void refreshOrg();
        void refreshMembers();
        void refreshEvents();
      }
      opened.current = true;
    }, [refreshOrg, refreshMembers, refreshEvents]),
  );
  const o = org.data;
  if (org.loading && !o) return <Loading />;
  if (!o) return <EmptyState icon="people-outline" title="This organization is no longer available" />;
  const myRole = members.data?.find((m) => m.user_id === user?.id)?.role;
  const kind = ORGANIZATION_KINDS.find((k) => k.value === o.kind)?.label ?? "Organization";
  const followers = o.follower_count === 1 ? "1 follower" : `${o.follower_count} followers`;
  const upcoming: EventSummary[] = events.data ?? [];
  // The person this organization's account named to answer for it: asked to accept, and able to step down afterwards.
  const namedOwner = Boolean(user && o.account_id && o.owner_id === user.id);
  const handover = handovers.data?.find((h) => h.id === o.id) ?? null;
  const accountToOpen = toOpen.data?.find((a) => a.id === o.id) ?? null;
  const openCard = accountToOpen ? organizationAccountToOpenCard(accountToOpen) : null;
  // What this person reads of a change of owner they have a part in, and what they can do about it right now.
  const card = handover
    ? handover.side === "current"
      ? ownershipCardForOwner(o.name, handover, handover.next_owner ? `@${handover.next_owner.username}` : "someone else")
      : ownershipCardForNewOwner(o.name, handover)
    : null;
  /**
   * One step of a change of owner. A step that is the owner's approval types the password again first
   * (`withPassword`): signing in again is what tells the database the password was given just now.
   */
  async function transfer(run: () => Promise<OwnershipTransferResult>, failed: string, withPassword = false) {
    setAnswering(true);
    try {
      if (withPassword) await confirmPasswordAgain(supabase, password);
      const told = ownershipTransferMessage(await run());
      setSaid(told);
      if (told.ok) {
        hapticSuccess();
        setStarting(false);
        setNewOwner("");
      }
      await Promise.all([refreshOrg(), refreshMembers(), refreshEvents(), handovers.refresh(), toOpen.refresh()]);
    } catch (e) {
      alertWithHaptic("error", failed, errorText(e));
    } finally {
      setPassword("");
      setAnswering(false);
    }
  }
  /**
   * The owner approves the password of the organization's account: the code the account shows, and their own
   * password typed again. A password they did not set is one they do not approve; the account then stays closed.
   */
  async function openAccount() {
    setAnswering(true);
    try {
      const told = organizationAccountApproveMessage(await approveOrganizationAccountPassword(supabase, id, accountCode, password));
      setSaid(told);
      if (told.ok) {
        hapticSuccess();
        setAccountCode("");
      }
      await toOpen.refresh();
    } catch (e) {
      alertWithHaptic("error", "Could not approve", errorText(e));
    } finally {
      setPassword("");
      setAnswering(false);
    }
  }
  async function answer(accept: boolean) {
    setAnswering(true);
    try {
      await respondToOrganizationOwnership(supabase, id, accept);
      if (accept) hapticSuccess();
      await Promise.all([refreshOrg(), refreshMembers(), refreshEvents(), handovers.refresh()]);
    } catch (e) {
      alertWithHaptic("error", accept ? "Could not accept" : "Could not decline", errorText(e));
    } finally {
      setAnswering(false);
    }
  }
  function stepDown() {
    Alert.alert(`Step down from ${o!.name}?`, "Nobody answers for it then, so it is unverified and its events are hidden until another owner accepts and staff approve it again.", [
      { text: "Stay", style: "cancel" },
      { text: "Step down", style: "destructive", onPress: () => void answer(false) },
    ]);
  }

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 48 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <View style={styles.header}>
        <View style={styles.identity}>
          <Avatar name={o.name} url={o.avatar_url} size={72} />
          <View style={{ flex: 1, gap: 2 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text style={styles.name} numberOfLines={2}>
                {o.name}
              </Text>
              {o.verified ? <Icon name="checkmark-circle" sf="checkmark.seal.fill" size={20} color={colors.brand} accessibilityLabel="Verified organization" /> : null}
            </View>
            <Text style={styles.meta}>
              {kind} · {followers}
            </Text>
            {o.website ? (
              <Pressable onPress={() => void Linking.openURL(o.website!)} accessibilityRole="link" style={({ pressed }) => [styles.link, pressed && { opacity: 0.6 }]}>
                <Icon name="globe-outline" size={14} color={colors.brand} />
                <Text style={styles.linkText} numberOfLines={1}>
                  {o.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
        {namedOwner && o.owner_status === "invited" ? (
          <View style={styles.invite}>
            <Text style={styles.inviteTitle}>{o.name} named you as its owner</Text>
            <Text style={styles.inviteBody}>Accept only if you run this organization on UniBuzz: you answer for its account, and your name is shown on its profile and events. UniBuzz staff review it once you accept.</Text>
            <View style={styles.answers}>
              <Button title="Accept" icon="checkmark" loading={answering} onPress={() => void answer(true)} />
              <Button title="Decline" variant="secondary" disabled={answering} onPress={() => void answer(false)} />
            </View>
          </View>
        ) : null}
        {handover && card ? (
          <View style={styles.invite} testID={handover.side === "current" ? "owner-release" : "owner-handover"}>
            <Text style={styles.inviteTitle}>{card.title}</Text>
            <Text style={styles.inviteBody}>
              {card.body} {ownershipEndsIn(handover.expires_at, now)}
            </Text>
            <View style={styles.answers}>
              {card.action === "approve" ? (
                <>
                  <PasswordField label="Your password" value={password} onChangeText={setPassword} textContentType="password" autoComplete="current-password" testID="owner-release-password" />
                  <Button title="Approve" icon="checkmark" loading={answering} disabled={!password} onPress={() => void transfer(() => approveOwnershipTransfer(supabase, id), "Could not approve", true)} testID="owner-release-accept" />
                </>
              ) : null}
              {card.action === "accept" ? <Button title="Accept" icon="checkmark" loading={answering} onPress={() => void transfer(() => acceptOwnershipTransfer(supabase, id), "Could not accept")} testID="owner-accept" /> : null}
              {card.canCancel ? (
                <Button
                  title={handover.side === "current" ? "Cancel the request" : "Decline"}
                  variant="secondary"
                  disabled={answering}
                  onPress={() => void transfer(() => cancelOwnershipTransfer(supabase, id), handover.side === "current" ? "Could not cancel it" : "Could not decline")}
                  testID={handover.side === "current" ? "owner-release-decline" : "owner-decline"}
                />
              ) : null}
            </View>
          </View>
        ) : null}
        {accountToOpen && openCard ? (
          <View style={styles.invite} testID="organization-account-to-open">
            <Text style={styles.inviteTitle}>{openCard.title}</Text>
            <Text style={styles.inviteBody}>{openCard.body}</Text>
            {openCard.steps.map((step, i) => (
              <Text key={step} style={styles.inviteBody}>
                {i + 1}. {step}
              </Text>
            ))}
            <View style={styles.answers}>
              <Field label="Code from the organization's account" value={accountCode} onChangeText={setAccountCode} keyboardType="number-pad" maxLength={12} placeholder="1234 5678" testID="organization-account-open-code" />
              <PasswordField label="Your password" value={password} onChangeText={setPassword} textContentType="password" autoComplete="current-password" testID="organization-account-open-password" />
              <Button title="Approve the password" icon="checkmark" loading={answering} disabled={!password || accountCode.replace(/\s+/g, "").length !== 8} onPress={() => void openAccount()} testID="organization-account-approve" />
            </View>
          </View>
        ) : null}
        {said ? (
          <Text style={said.ok ? styles.said : styles.refused} accessibilityLiveRegion="polite" testID="transfer-said">
            {said.text}
          </Text>
        ) : null}
        {o.owner && o.owner_status === "accepted" ? <RunByRow owner={o.owner} /> : null}
        {!o.verified ? (
          <View style={styles.notice}>
            <Icon name="time-outline" size={16} color={colors.warningText} />
            <Text style={styles.noticeText}>{myRole ? "Awaiting verification by staff: your events show to your members until then." : "Not verified yet."}</Text>
          </View>
        ) : null}
        <View style={styles.buttons}>
          {user?.id ? <OrganizationFollowButton organizationId={o.id} style={{ flex: 1 }} /> : <Button title="Follow" onPress={() => router.push("/(auth)/login")} style={{ flex: 1 }} />}
          {myRole ? <Button title="New event" variant="secondary" icon="add" onPress={() => router.push({ pathname: "/events/new", params: { organization: o.id } } as never)} /> : null}
        </View>
        {myRole === "owner" ? (
          <View style={styles.buttons}>
            <Button title="Edit" variant="secondary" size="compact" icon="create-outline" onPress={() => router.push({ pathname: "/organizations/edit/[id]", params: { id: o.id } } as never)} />
            <Button title="Members" variant="secondary" size="compact" icon="people-outline" onPress={() => router.push({ pathname: "/organizations/members/[id]", params: { id: o.id } } as never)} />
          </View>
        ) : null}
        {o.description ? (
          <Text style={styles.description} selectable>
            {o.description}
          </Text>
        ) : null}
        {o.account_id && o.verified ? <Button title="View profile" variant="secondary" size="compact" icon="person-circle-outline" onPress={() => router.push({ pathname: "/profile/[id]", params: { id: o.account_id! } } as never)} style={{ alignSelf: "flex-start" }} /> : null}
        {namedOwner && o.owner_status === "accepted" ? (
          <Pressable onPress={stepDown} disabled={answering} hitSlop={6} accessibilityRole="button" accessibilityLabel="Step down as this organization's owner" style={({ pressed }) => [{ alignSelf: "flex-start" }, pressed && { opacity: 0.6 }]}>
            <Text style={styles.stepDown}>Step down as owner</Text>
          </Pressable>
        ) : null}
        {namedOwner && o.owner_status === "accepted" && o.verified && o.status === "active" && !handover && !accountToOpen ? (
          starting ? (
            <View style={styles.invite} testID="owner-transfer-start">
              <Text style={styles.inviteBody}>{OWNERSHIP_TRANSFER_OWNER_INTRO}</Text>
              <View style={styles.answers}>
                <Field label="New owner's UniBuzz username" value={newOwner} onChangeText={setNewOwner} autoCapitalize="none" autoCorrect={false} spellCheck={false} placeholder="@username" testID="owner-transfer-username" />
                <PasswordField label="Your password" value={password} onChangeText={setPassword} textContentType="password" autoComplete="current-password" testID="owner-transfer-password" />
                <Button
                  title="Ask them"
                  loading={answering}
                  disabled={!password || newOwner.trim().replace(/^@+/, "").length < 2}
                  onPress={() => void transfer(() => startOwnershipTransfer(supabase, id, newOwner.trim().replace(/^@+/, "")), "Could not ask them", true)}
                  testID="owner-transfer-ask"
                />
                <Button
                  title="Not now"
                  variant="secondary"
                  disabled={answering}
                  onPress={() => {
                    setStarting(false);
                    setPassword("");
                  }}
                />
              </View>
            </View>
          ) : (
            <Pressable onPress={() => setStarting(true)} disabled={answering} hitSlop={6} accessibilityRole="button" style={({ pressed }) => [{ alignSelf: "flex-start" }, pressed && { opacity: 0.6 }]} testID="owner-transfer-open">
              <Text style={styles.stepDown}>Hand {o.name} to someone else</Text>
            </Pressable>
          )
        ) : null}
      </View>
      <Text style={styles.sectionTitle} accessibilityRole="header">
        Upcoming
      </Text>
      {upcoming.length === 0 ? (
        <Text style={styles.empty}>{events.loading ? "Loading…" : "Nothing scheduled yet."}</Text>
      ) : (
        upcoming.map((e, i) => (
          <View key={e.id}>
            {i > 0 ? <RowGap /> : null}
            <EventCard event={e} timeZone={timeZone} saved={saved.has(e.id)} onToggleSave={toggleSave} />
          </View>
        ))
      )}
      {(members.data?.length ?? 0) > 0 ? (
        <>
          <Text style={styles.sectionTitle} accessibilityRole="header">
            People
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.people}>
            {(members.data ?? []).map((m) => (
              <Pressable key={m.user_id} onPress={() => router.push({ pathname: "/profile/[id]", params: { id: m.user_id } } as never)} accessibilityRole="button" accessibilityLabel={`${m.profile.full_name}, ${m.role}`} style={({ pressed }) => [styles.person, pressed && { opacity: 0.7 }]}>
                <Avatar name={m.profile.full_name} url={m.profile.avatar_url} size={56} userId={m.user_id} />
                <Text style={styles.personName} numberOfLines={1}>
                  {m.profile.full_name.split(" ")[0]}
                </Text>
                <Text style={styles.personRole}>{m.role === "owner" ? "Owner" : "Editor"}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </>
      ) : null}
    </ScrollView>
  );
}

const useStyles = makeStyles((colors) => ({
  header: { padding: space.lg, gap: space.md },
  identity: { flexDirection: "row", alignItems: "center", gap: space.md },
  name: { ...textStyle.title2, color: colors.text, flexShrink: 1 },
  meta: { ...textStyle.subheadline, color: colors.muted },
  link: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start" },
  linkText: { ...textStyle.footnote, fontWeight: "600", color: colors.brand, flexShrink: 1 },
  notice: { flexDirection: "row", alignItems: "center", gap: 8, padding: 10, borderRadius: radius.md, borderCurve: "continuous", backgroundColor: colors.warningSoft },
  noticeText: { ...textStyle.footnote, color: colors.warningText, flex: 1 },
  buttons: { flexDirection: "row", gap: space.sm, alignItems: "center" },
  // The answers to an invitation or a change of owner, one under the other at full width: side by side, half a small
  // iPhone's width cut a longer title short (and a larger text size would cut the rest).
  answers: { gap: space.sm, alignSelf: "stretch" },
  description: { ...textStyle.body, color: colors.text },
  invite: { gap: space.sm, padding: space.md, borderRadius: radius.lg, borderCurve: "continuous", backgroundColor: colors.brandSoft },
  inviteTitle: { ...textStyle.headline, color: colors.text },
  inviteBody: { ...textStyle.footnote, color: colors.text },
  stepDown: { ...textStyle.footnote, color: colors.muted, textDecorationLine: "underline" },
  said: { ...textStyle.footnote, color: colors.text },
  refused: { ...textStyle.footnote, color: colors.red },
  sectionTitle: { ...textStyle.headline, color: colors.text, paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.sm },
  empty: { ...textStyle.subheadline, color: colors.muted, paddingHorizontal: space.lg },
  people: { gap: space.md, paddingHorizontal: space.lg, paddingBottom: space.sm },
  person: { width: 72, alignItems: "center", gap: 3 },
  personName: { ...textStyle.caption1, fontWeight: "600", color: colors.text },
  personRole: { ...textStyle.caption2, color: colors.muted },
  // Unused for now; kept so a hairline card can frame the header on a later pass without a new style.
  card: { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
}));
