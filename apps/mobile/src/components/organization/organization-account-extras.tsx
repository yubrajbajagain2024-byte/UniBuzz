import { useState } from "react";
import { Alert, Text, View } from "react-native";
import {
  APP_NAME,
  confirmEmailChange,
  contactEmailIsStale,
  contactEmailLine,
  getAllowedEmailDomains,
  handoverWaitsFor,
  ORGANIZATION_EMAIL_COPY,
  ORGANIZATION_ORBIT_READ_ONLY,
  requestEmailChange,
  saveOrganizationAccount,
  setOrganizationAccountOwner,
  universityIdForEmail,
  withdrawOrganizationHandover,
  type OrganizationAccountState,
} from "@apartment-book/shared";
import { FormSection } from "@/components/form";
import { Button, Field } from "@/components/ui";
import { alertWithHaptic, hapticSuccess } from "@/lib/haptics";
import { errorText, useQuery } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { space, textStyle } from "@/lib/theme";
import { makeStyles } from "@/lib/theme-provider";
import { RunByRow } from "./organization-panel";
import { OwnerPicker, type OwnerPick } from "./owner-picker";

/**
 * A verified organization hands its account to someone else, found by name as its first owner was (owner-picker.tsx).
 * Two people must agree: the person named, and the owner in place (UniBuzz staff, for an owner who cannot be reached).
 * The owner stays who it was, on the profile and on every event, until both have. One request at a time; it can be
 * taken back.
 */
export function OrganizationHandoverSection({ state, refresh }: { state: OrganizationAccountState; refresh: () => Promise<void> }) {
  const styles = useStyles();
  const [pick, setPick] = useState<OwnerPick | null>(null);
  const [busy, setBusy] = useState(false);
  const next = state.next_owner;
  const owner = state.owner;

  async function ask() {
    if (!pick) return;
    setBusy(true);
    try {
      await setOrganizationAccountOwner(supabase, pick.username);
      setPick(null);
      await refresh();
      hapticSuccess();
    } catch (e) {
      alertWithHaptic("error", "Could not ask them", errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function takeBack() {
    setBusy(true);
    try {
      await withdrawOrganizationHandover(supabase);
      await refresh();
    } catch (e) {
      alertWithHaptic("error", "Could not take it back", errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <FormSection title="Account owner">
      {owner ? <RunByRow owner={owner} /> : <Text style={styles.note}>Your owner's {APP_NAME} account is gone. Name the person who runs this account now; {APP_NAME} staff agree in the old owner's place.</Text>}
      {next ? (
        <>
          <Text style={styles.body}>You asked @{next.username} to take the account over. Two people must agree, and nothing changes until both have.</Text>
          <Text style={styles.note}>
            @{next.username}: {next.accepted ? "accepted" : "has not answered yet"}
            {"\n"}
            {owner ? `@${owner.username}, your owner` : "Your owner"}: {next.released ? "agreed" : "has not agreed yet"}
          </Text>
          {handoverWaitsFor(next) === "current" || !owner ? (
            <Text style={styles.note}>If your owner cannot be reached, write to {APP_NAME} support (Settings, About & Support): staff can agree in their place.</Text>
          ) : null}
          <Button title="Take it back" variant="secondary" size="compact" loading={busy} onPress={() => void takeBack()} style={{ alignSelf: "flex-start" }} />
        </>
      ) : (
        <>
          <Text style={styles.note}>To hand the account to someone else, find them here. They replace the owner once they and your owner have both agreed; staff agree for an owner who cannot be reached.</Text>
          <OwnerPicker value={pick} onChange={setPick} excludeId={owner?.id} note="They are asked to take the account over, and your owner is asked to agree." />
          {pick ? <Button title={`Ask ${pick.full_name || `@${pick.username}`}`} plain loading={busy} onPress={() => void ask()} testID="organization-handover-ask" /> : null}
        </>
      )}
    </FormSection>
  );
}

/**
 * The address the account signs in with, and changing it to the university's. With a university address the
 * organization posts and interacts on Orbit; with any other it reads Orbit and posts events. The change takes the
 * code from the email sent to the new address (and, where the project asks both, the one sent to the current address).
 *
 * It is not the address on the profile: that is the public contact email, in Details below, and the two never follow
 * each other. The section says which one the profile shows; after a change that left the profile showing the old
 * sign-in address it offers the new one in its place (`onContactEmail` puts it in the Details form too, so a later
 * save does not write the old one back).
 */
export function OrganizationEmailSection({ state, refresh, onContactEmail }: { state: OrganizationAccountState; refresh: () => Promise<void>; onContactEmail: (email: string) => void }) {
  const styles = useStyles();
  const { user } = useSession();
  const domains = useQuery(() => getAllowedEmailDomains(supabase), []);
  const [email, setEmail] = useState("");
  /** The new address while a code is owed: from this screen's own request, or one still waiting from before. */
  const [pending, setPending] = useState<string | null>(user?.new_email ?? null);
  /** The address the next code was sent to: the new one first, then the current one when the project asks both. */
  const [codeFor, setCodeFor] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const current = state.email ?? user?.email ?? "";
  const target = codeFor ?? pending;

  async function send() {
    const next = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(next)) return Alert.alert("Almost there", "Enter the new email address.");
    setBusy(true);
    try {
      // Only an address at the organization's own campus opens Orbit: the one that proves the campus, as a student's does.
      if ((await universityIdForEmail(supabase, next)) !== state.organization?.university_id) {
        return Alert.alert("Use your university's address", "The new email must be at your own university's domain.");
      }
      const s = await requestEmailChange(supabase, next);
      setPending(s.pending ?? next);
      setCodeFor(null);
      setCode("");
      hapticSuccess();
    } catch (e) {
      alertWithHaptic("error", "Could not send the code", errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function confirm() {
    if (!target) return;
    setBusy(true);
    try {
      const s = await confirmEmailChange(supabase, target, code);
      setCode("");
      if (s.pending) {
        // One side agreed; the other address's code is owed.
        setCodeFor(target.toLowerCase() === s.pending.toLowerCase() ? (s.email ?? current) : s.pending);
        Alert.alert("One more step", `Enter the code we sent to ${target.toLowerCase() === s.pending.toLowerCase() ? (s.email ?? current) : s.pending}.`);
      } else {
        setPending(null);
        setCodeFor(null);
        setEmail("");
        await refresh();
        hapticSuccess();
        const contact = state.organization?.contact_email ?? null;
        const now = s.email ?? "";
        if (now && contactEmailIsStale(contact, current, now)) {
          Alert.alert("Your profile still shows the old address", `${contact} is your public contact email, and you no longer sign in with it. Show ${now} on your profile instead?`, [
            { text: "Keep it", style: "cancel" },
            { text: `Show ${now}`, onPress: () => void showOnProfile(now) },
          ]);
        }
      }
    } catch (e) {
      alertWithHaptic("error", "Could not confirm", errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function showOnProfile(address: string) {
    try {
      await saveOrganizationAccount(supabase, { contactEmail: address });
      onContactEmail(address);
      await refresh();
      hapticSuccess();
    } catch (e) {
      alertWithHaptic("error", "Could not change the contact email", errorText(e));
    }
  }

  const domain = domains.data?.[0];
  return (
    <FormSection title={ORGANIZATION_EMAIL_COPY.signInTitle}>
      <Text style={styles.body}>{current}</Text>
      <Text style={styles.note}>{ORGANIZATION_EMAIL_COPY.signInNote}</Text>
      <Text style={styles.note}>{state.orbit ? "A university address: your organization posts and interacts on Orbit like a student." : ORGANIZATION_ORBIT_READ_ONLY}</Text>
      <Text style={styles.note}>{contactEmailLine(state.organization?.contact_email, current)} It is changed in Details below.</Text>
      <Field
        label="New university email"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        placeholder={domain ? `organization@${domain}` : "organization@university.edu"}
      />
      <Button title={pending ? "Send a new code" : "Send code"} variant="secondary" loading={busy && !target} disabled={busy} onPress={() => void send()} />
      {target ? (
        <View style={{ gap: space.sm }}>
          <Field label={`Code sent to ${target}`} value={code} onChangeText={setCode} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" placeholder="12345678" maxLength={12} hint="The new address takes effect once the code is entered." />
          <Button title="Confirm" loading={busy} onPress={() => void confirm()} />
        </View>
      ) : null}
    </FormSection>
  );
}

const useStyles = makeStyles((colors) => ({
  body: { ...textStyle.body, color: colors.text },
  note: { ...textStyle.footnote, color: colors.muted },
}));
