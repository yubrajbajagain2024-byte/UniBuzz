import { useState } from "react";
import { Alert, Text, View } from "react-native";
import {
  APP_NAME,
  confirmEmailChange,
  confirmOwnershipTransferCode,
  contactEmailIsStale,
  contactEmailLine,
  getAllowedEmailDomains,
  ORGANIZATION_EMAIL_COPY,
  ORGANIZATION_EMAIL_HELD,
  ORGANIZATION_ORBIT_READ_ONLY,
  OWNERSHIP_TRANSFER_INTRO,
  OWNERSHIP_TRANSFER_STEPS,
  ownershipEndsIn,
  ownershipStepNote,
  ownershipStepState,
  ownershipTransferMessage,
  requestEmailChange,
  requestOwnershipTransferCode,
  saveOrganizationAccount,
  setOrganizationAccountOwner,
  universityIdForEmail,
  withdrawOrganizationHandover,
  type OrganizationAccountState,
  type OwnershipTransferResult,
} from "@apartment-book/shared";
import { FormSection } from "@/components/form";
import { Button, Field } from "@/components/ui";
import { alertWithHaptic, hapticSuccess } from "@/lib/haptics";
import { errorText, useQuery } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { radius, space, textStyle } from "@/lib/theme";
import { useNow } from "@/lib/use-activity-status";
import { makeStyles } from "@/lib/theme-provider";
import { RunByRow } from "./organization-panel";
import { OwnerPicker, type OwnerPick } from "./owner-picker";

/**
 * A verified organization asks to change its owner (migration 89), the new one found by name as its first owner was
 * (owner-picker.tsx). Three confirmations, in this order, and nothing changes until all are done: the owner in place
 * approves from their own account with their password (UniBuzz staff, only for an owner whose account is gone,
 * deactivated or no longer verified); this account confirms a code emailed to the address it signs in with; the new
 * owner accepts. The database keeps the order and the limits (one request at a time, one an hour, 48 hours, four
 * codes, five tries); this draws what it says, in the shared words. The request can be cancelled until it happens.
 */
export function OrganizationHandoverSection({ state, refresh }: { state: OrganizationAccountState; refresh: () => Promise<void> }) {
  const styles = useStyles();
  const now = useNow(60_000);
  const [pick, setPick] = useState<OwnerPick | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const next = state.next_owner;
  const owner = state.owner;

  async function ask() {
    if (!pick) return;
    setBusy(true);
    try {
      await setOrganizationAccountOwner(supabase, pick.username);
      setPick(null);
      setSaid({ ok: true, text: "Asked. Your owner approves first." });
      await refresh();
      hapticSuccess();
    } catch (e) {
      alertWithHaptic("error", "Could not ask them", errorText(e));
    } finally {
      setBusy(false);
    }
  }
  /** One step of the request: what the database answered is said in the shared words, and the state is read again. */
  async function step(run: () => Promise<OwnershipTransferResult>, failed: string) {
    setBusy(true);
    try {
      const told = ownershipTransferMessage(await run());
      setSaid(told);
      if (told.ok) {
        setCode("");
        hapticSuccess();
      }
      await refresh();
    } catch (e) {
      alertWithHaptic("error", failed, errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function cancel() {
    setBusy(true);
    try {
      await withdrawOrganizationHandover(supabase);
      setCode("");
      setSaid({ ok: true, text: "The request was cancelled. Nothing changed." });
      await refresh();
    } catch (e) {
      alertWithHaptic("error", "Could not cancel it", errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const people = { owner: owner ? `@${owner.username}` : null, newOwner: next ? `@${next.username}` : "" };
  return (
    <FormSection title="Account owner">
      {owner ? <RunByRow owner={owner} /> : <Text style={styles.note}>Your owner's {APP_NAME} account is gone. Name the person who runs this account now; {APP_NAME} staff approve in the old owner's place.</Text>}
      {next ? (
        <View style={{ gap: space.sm }} testID="organization-handover-pending">
          <Text style={styles.body}>
            You asked to make @{next.username} this account's owner. Nothing changes until all three steps are done. {ownershipEndsIn(next.expires_at, now)}
          </Text>
          {OWNERSHIP_TRANSFER_STEPS.map(({ step: which, title }, i) => {
            const standing = ownershipStepState(next.step, which);
            return (
              <View key={which} style={styles.step} testID={`organization-handover-step-${which}`}>
                <Text style={styles.stepTitle}>
                  {i + 1}. {title}
                  <Text style={styles.note}> · {standing === "done" ? "done" : standing === "now" ? "now" : "next"}</Text>
                </Text>
                <Text style={styles.note}>
                  {ownershipStepNote(which, next, people)}
                  {which === "owner" && standing === "now" && next.owner_unable ? " Support is in Settings, About & Support." : ""}
                </Text>
                {which === "code" && standing === "now" ? (
                  <View style={{ gap: space.sm }}>
                    {next.code_requested_at ? (
                      <>
                        <Field label="Code from the email" value={code} onChangeText={setCode} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" placeholder="12345678" maxLength={12} testID="transfer-code" />
                        <Button title="Confirm code" loading={busy} disabled={busy || code.replace(/\s+/g, "").length < 6} onPress={() => void step(() => confirmOwnershipTransferCode(supabase, code), "Could not confirm the code")} testID="transfer-code-confirm" />
                      </>
                    ) : null}
                    <Button
                      title={next.code_requested_at ? "Send another code" : "Email me the code"}
                      variant="secondary"
                      disabled={busy || next.codes_left === 0}
                      onPress={() => void step(() => requestOwnershipTransferCode(supabase), "Could not send the code")}
                      testID="transfer-code-send"
                    />
                    <Text style={styles.note}>
                      {next.codes_left ?? 0} {next.codes_left === 1 ? "code" : "codes"} left to ask for, {next.tries_left ?? 0} {next.tries_left === 1 ? "try" : "tries"} left. A code is good for ten minutes.
                    </Text>
                  </View>
                ) : null}
              </View>
            );
          })}
          <Button title="Cancel the request" variant="secondary" size="compact" disabled={busy} onPress={() => void cancel()} style={{ alignSelf: "flex-start" }} testID="transfer-cancel" />
        </View>
      ) : (
        <>
          <Text style={styles.note}>{OWNERSHIP_TRANSFER_INTRO}</Text>
          <OwnerPicker value={pick} onChange={setPick} excludeId={owner?.id} note="They accept last, after your owner approved and you confirmed the code." />
          {pick ? <Button title={`Ask ${pick.full_name || `@${pick.username}`}`} plain loading={busy} onPress={() => void ask()} testID="organization-handover-ask" /> : null}
        </>
      )}
      {said ? (
        <Text style={said.ok ? styles.said : styles.refused} accessibilityLiveRegion="polite" testID="transfer-said">
          {said.text}
        </Text>
      ) : null}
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
 *
 * While a change of owner waits (migration 89) the address is held: the request's code goes to it, so the database
 * refuses a change until the request is finished or cancelled, and this says so in place of the form.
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
  if (state.next_owner) {
    return (
      <FormSection title={ORGANIZATION_EMAIL_COPY.signInTitle}>
        <Text style={styles.body}>{current}</Text>
        <Text style={styles.note}>{ORGANIZATION_EMAIL_COPY.signInNote}</Text>
        <Text style={styles.note} testID="organization-email-held">
          {ORGANIZATION_EMAIL_HELD}
        </Text>
      </FormSection>
    );
  }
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
  step: { gap: 4, padding: space.sm, borderRadius: radius.md, borderCurve: "continuous", backgroundColor: colors.brandSoft },
  stepTitle: { ...textStyle.subheadline, fontWeight: "600", color: colors.text },
  said: { ...textStyle.footnote, color: colors.text },
  refused: { ...textStyle.footnote, color: colors.red },
}));
