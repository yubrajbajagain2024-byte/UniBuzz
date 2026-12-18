import { useEffect, useRef, useState } from "react";
import { Alert, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { APP_NAME, ORGANIZATION_EMAIL_COPY, organizationDetailsSchema, parseBusinessHours, saveOrganizationAccount, setOrganizationAccountOwner, withHttps, type BusinessHours, type OrganizationAccountState, type OrganizationKind } from "@apartment-book/shared";
import { FormSection } from "@/components/form";
import { Button, EmptyState, ErrorBanner, Field, Loading } from "@/components/ui";
import { alertWithHaptic, hapticSuccess } from "@/lib/haptics";
import { errorText } from "@/lib/hooks";
import { useOrganizationAccount } from "@/lib/organization-account";
import { useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { space, textStyle } from "@/lib/theme";
import { makeStyles } from "@/lib/theme-provider";
import { HoursField } from "./hours-editor";
import { OrganizationEmailSection, OrganizationHandoverSection } from "./organization-account-extras";
import { KindChips } from "./organization-fields";
import { OwnerPicker, type OwnerPick } from "./owner-picker";
import { PhotoField } from "./photo-field";
import { ServicesField } from "./services-field";

/** How the person named stands, in a few words under their name. */
const OWNER_STANDING: Record<string, string> = { invited: "Asked. Waiting for their answer.", accepted: "Accepted. Shown on your profile and events.", declined: "Declined." };

/**
 * "Organization details": where an organization account changes what it entered (migration 82), reached from Settings,
 * from Edit on its profile and, while the account still waits for approval, from the waiting screen's "Edit details".
 * It holds the forms and nothing else: what the account is waiting for has a screen of its own
 * (organization-pending.tsx), and a sign-up that was never submitted is finished in its steps (signup/flow.tsx).
 * The owner is found by name (owner-picker.tsx: before approval the pick replaces the person asked, after it the
 * account is handed over), the hours are edited here (hours-editor.tsx) and services are a list (services-field.tsx).
 * The profile's name, picture and words are the organization's and are edited here, never in Edit profile.
 */
export function OrganizationAccountPanel() {
  const styles = useStyles();
  const { state, loaded, error, refresh } = useOrganizationAccount();
  if (!state) return <View style={styles.screen}>{loaded && error ? <View style={{ padding: space.lg }}><ErrorBanner message={error} onRetry={() => void refresh()} /></View> : <Loading />}</View>;
  if (!state.organization) return <EmptyState icon="business-outline" title="Finish your sign-up first" body="Your organization's details are added in its sign-up's steps." />;
  return <OrganizationDetailsForm state={state} error={error} refresh={refresh} />;
}

/** The forms themselves, for an account whose organization exists. */
export function OrganizationDetailsForm({ state, error, refresh }: { state: OrganizationAccountState; error: string | null; refresh: () => Promise<void> }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { user, refreshProfile } = useSession();
  const o = state.organization;

  const [name, setName] = useState("");
  const [kind, setKind] = useState<OrganizationKind>("club");
  const [description, setDescription] = useState("");
  const [website, setWebsite] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [services, setServices] = useState<string[]>([]);
  const [photo, setPhoto] = useState<string | null>(null);
  const [hours, setHours] = useState<BusinessHours | null>(null);
  const [pick, setPick] = useState<OwnerPick | null>(null);
  const [saving, setSaving] = useState(false);
  const [naming, setNaming] = useState(false);

  // The form is filled once, from the organization: never again over what is being typed.
  const filled = useRef(false);
  useEffect(() => {
    if (filled.current || !o) return;
    filled.current = true;
    setName(o.name ?? "");
    setKind((o.kind as OrganizationKind | null) ?? "club");
    setDescription(o.description ?? "");
    setWebsite(o.website ?? "");
    setContactEmail(o.contact_email ?? "");
    setPhone(o.phone ?? "");
    setAddress(o.address ?? "");
    setServices(o.services ?? []);
    setPhoto(o.avatar_url ?? null);
    setHours(parseBusinessHours(o.hours));
  }, [o]);

  if (!o) return null;

  const verified = Boolean(o.verified);
  const owner = state.owner;

  async function save() {
    const parsed = organizationDetailsSchema.safeParse({ name, kind, description, website: withHttps(website), contactEmail, phone, address, services, hours, avatarUrl: photo ?? "", universityId: "" });
    if (!parsed.success) return Alert.alert("Almost there", parsed.error.issues[0]?.message ?? "Check the form");
    setSaving(true);
    try {
      // Every field is named, so one that was emptied is cleared on the server (it changes only the keys it is given).
      const d = parsed.data;
      await saveOrganizationAccount(supabase, { name: d.name, kind: d.kind, description: d.description, website: d.website, contactEmail: d.contactEmail, phone: d.phone, address: d.address, services: d.services ?? [], avatarUrl: d.avatarUrl, hours: d.hours ?? null });
      setWebsite(withHttps(website));
      await Promise.all([refresh(), refreshProfile()]);
      hapticSuccess();
    } catch (e) {
      alertWithHaptic("error", "Could not save", errorText(e));
    } finally {
      setSaving(false);
    }
  }
  async function nameOwner() {
    if (!pick) return;
    setNaming(true);
    try {
      await setOrganizationAccountOwner(supabase, pick.username);
      setPick(null);
      await refresh();
      hapticSuccess();
    } catch (e) {
      alertWithHaptic("error", "Could not ask this person", errorText(e));
    } finally {
      setNaming(false);
    }
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ padding: 12, gap: 12, paddingBottom: insets.bottom + 40 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      {error ? <ErrorBanner message={error} onRetry={() => void refresh()} /> : null}

      {verified && o.owner_status === "accepted" ? (
        <OrganizationHandoverSection state={state} refresh={refresh} />
      ) : (
        <FormSection title="Account owner">
          {owner && o.owner_status !== "none" ? (
            <Text style={styles.body} testID="organization-owner-standing">
              {owner.full_name || `@${owner.username}`}
              <Text style={styles.note}>{`  @${owner.username}\n${OWNER_STANDING[o.owner_status ?? ""] ?? ""}`}</Text>
            </Text>
          ) : null}
          {verified ? (
            <Text style={styles.note}>A verified organization's owner is changed by {APP_NAME} staff.</Text>
          ) : (
            <>
              <Text style={styles.note}>{owner && o.owner_status !== "none" ? "To ask someone else instead, find them here." : "Find the verified student or staff member who answers for this account."}</Text>
              <OwnerPicker value={pick} onChange={setPick} excludeId={o.owner_status === "invited" || o.owner_status === "accepted" ? owner?.id : null} note="They are asked to accept, and their name shows on your profile and events." />
              {pick ? <Button title={`Ask ${pick.full_name || `@${pick.username}`}`} plain loading={naming} onPress={() => void nameOwner()} testID="organization-name-owner" /> : null}
            </>
          )}
        </FormSection>
      )}
      <OrganizationEmailSection state={state} refresh={refresh} onContactEmail={setContactEmail} />

      <FormSection title="Details">
        <Field label="Name" value={name} onChangeText={setName} placeholder="Robotics Club" maxLength={80} editable={!verified} hint={verified ? `A verified organization's name and kind are changed by ${APP_NAME} staff.` : undefined} />
        <KindChips value={kind} onChange={setKind} disabled={verified} />
        <Field label="About" value={description} onChangeText={setDescription} placeholder="Who you are, what you do, when you meet." multiline maxLength={1000} />
        <ServicesField value={services} onChange={setServices} />
        <Field label="Website" value={website} onChangeText={setWebsite} placeholder="yourclub.org" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
        <Field label={ORGANIZATION_EMAIL_COPY.contactLabel} value={contactEmail} onChangeText={setContactEmail} autoCapitalize="none" keyboardType="email-address" placeholder="hello@yourclub.org" hint={ORGANIZATION_EMAIL_COPY.contactHint} />
        <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="512 555 0100" maxLength={40} />
        <Field label="Location" value={address} onChangeText={setAddress} placeholder="LBJ Student Center, Room 4-1.9" maxLength={240} />
      </FormSection>
      <FormSection title="Photo and hours">
        {user ? <PhotoField value={photo} onChange={setPhoto} userId={user.id} /> : null}
        <HoursField value={hours} onChange={setHours} />
      </FormSection>
      <Button title="Save details" size="large" plain loading={saving} onPress={() => void save()} testID="organization-save" />
    </ScrollView>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.bg },
  body: { ...textStyle.body, fontWeight: "600", color: colors.text },
  note: { ...textStyle.footnote, fontWeight: "400", color: colors.muted },
}));
