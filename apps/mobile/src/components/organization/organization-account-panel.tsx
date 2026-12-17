import { useEffect, useRef, useState } from "react";
import { Alert, Linking, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { APP_NAME, ORGANIZATION_EMAIL_COPY, organizationDetailsSchema, ownerFieldValue, parseBusinessHours, saveOrganizationAccount, setOrganizationAccountOwner, type OrganizationAccountState, type OrganizationKind, type PhotoMeta } from "@apartment-book/shared";
import { BusinessHoursBlock } from "@/components/business-hours";
import { FormSection } from "@/components/form";
import { Icon, type IconName } from "@/components/icon";
import { Image } from "@/components/image";
import { MediaPicker } from "@/components/photo-picker";
import { Button, ErrorBanner, Field, Loading } from "@/components/ui";
import { alertWithHaptic, hapticSuccess } from "@/lib/haptics";
import { errorText } from "@/lib/hooks";
import { useOrganizationAccount } from "@/lib/organization-account";
import { useSession } from "@/lib/session";
import { SITE_URL, supabase } from "@/lib/supabase";
import { radius, space, textStyle } from "@/lib/theme";
import { makeStyles, useColors } from "@/lib/theme-provider";
import { OrganizationEmailSection, OrganizationHandoverSection } from "./organization-account-extras";
import { CampusChips, KindChips, useSignUpCampuses } from "./organization-fields";
import { RunByRow } from "./organization-panel";

/** One step towards an open account: done, waiting on someone, or still to do. */
function Step({ state, title, body }: { state: "done" | "waiting" | "todo"; title: string; body: string }) {
  const styles = useStyles();
  const colors = useColors();
  const icon: IconName = state === "done" ? "checkmark-circle" : state === "waiting" ? "time-outline" : "ellipse-outline";
  const tint = state === "done" ? colors.successText : state === "waiting" ? colors.warningText : colors.faint;
  return (
    <View style={styles.step} accessible accessibilityLabel={`${title}. ${body}`}>
      <Icon name={icon} size={20} color={tint} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={styles.stepTitle}>{title}</Text>
        <Text style={styles.stepBody}>{body}</Text>
      </View>
    </View>
  );
}

/** What is still between this account and the student side, in the order it happens. */
function Steps({ state, confirmed }: { state: OrganizationAccountState; confirmed: boolean }) {
  const o = state.organization;
  const who = state.owner ? state.owner.full_name || `@${state.owner.username}` : "your owner";
  const status = o?.owner_status ?? "none";
  return (
    <View style={{ gap: space.md }}>
      <Step state={o ? "done" : "todo"} title="Your organization's details" body={o ? "Saved. You can correct them below." : "Finish them below: the name, the kind and your campus."} />
      <Step
        state={status === "accepted" ? "done" : status === "invited" ? "waiting" : "todo"}
        title="Your account owner"
        body={
          status === "accepted"
            ? `${who} answers for this account and is shown on its profile and events.`
            : status === "invited"
              ? confirmed
                ? `Waiting for ${who} to accept in their notifications.`
                : `${who} is asked once you confirm your email address.`
              : status === "declined"
                ? `${who} declined. Name another verified student or staff member below.`
                : "Name a verified student or staff member below."
        }
      />
      <Step state={o?.verified ? "done" : status === "accepted" ? "waiting" : "todo"} title={`${APP_NAME} staff approval`} body={o?.verified ? "Approved." : status === "accepted" ? "Staff are reviewing your organization. You are told here as soon as they decide." : "Staff review your organization once your owner accepted."} />
    </View>
  );
}

/**
 * An organization account's own screen (migration 82). While the account is closed it stands in place of the tabs
 * (`closed`): what is still waiting (the owner's acceptance, then staff approval), the details to finish or correct,
 * the owner to name, and Log out. Once open it is the "Organization details" screen from Settings and the profile's
 * Edit button: the same form, since the profile's name, picture and words are the organization's and are edited here,
 * never in Edit profile. Hours are shown when set; they are edited on the website (there is no hours editor here).
 */
export function OrganizationAccountPanel({ closed }: { closed: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user, signOut, refreshProfile } = useSession();
  const { state, loaded, error, refresh } = useOrganizationAccount();
  const campuses = useSignUpCampuses();
  const o = state?.organization ?? null;
  const draft = state?.signup ?? null;

  const [name, setName] = useState("");
  const [kind, setKind] = useState<OrganizationKind>("club");
  const [universityId, setUniversityId] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [website, setWebsite] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [services, setServices] = useState("");
  const [existingImage, setExistingImage] = useState<string | null>(null);
  const [photos, setPhotos] = useState<PhotoMeta[]>([]);
  const [owner, setOwner] = useState("");
  const [saving, setSaving] = useState(false);
  const [naming, setNaming] = useState(false);
  const [checking, setChecking] = useState(false);

  // The form is filled once, from the organization, or from what the sign-up typed when its details could not be kept
  // (a name already taken on the campus, or no campus yet): never again over what is being typed.
  const filled = useRef(false);
  useEffect(() => {
    if (filled.current || !state) return;
    filled.current = true;
    setName(o?.name ?? draft?.name ?? "");
    setKind(((o?.kind ?? draft?.kind) as OrganizationKind | null | undefined) ?? "club");
    setUniversityId(o?.university_id ?? draft?.university_id ?? null);
    setDescription(o?.description ?? draft?.about ?? "");
    setWebsite(o?.website ?? draft?.website ?? "");
    setContactEmail(o?.contact_email ?? "");
    setPhone(o?.phone ?? draft?.phone ?? "");
    setAddress(o?.address ?? draft?.address ?? "");
    setServices((o?.services ?? draft?.services ?? []).join("\n"));
    setExistingImage(o?.avatar_url ?? null);
    setOwner(o ? ownerFieldValue(state.owner?.username, o.owner_status) : (draft?.owner ?? ""));
  }, [state, o, draft]);

  // The person named declined, or stepped down later: the field stops offering them (the website's form does the
  // same). Anything else being typed is left alone.
  const namedOwner = state?.owner?.username ?? null;
  const ownerStatus = o?.owner_status ?? null;
  useEffect(() => {
    if (!filled.current || !namedOwner || ownerFieldValue(namedOwner, ownerStatus) !== "") return;
    setOwner((typed) => (typed.trim().toLowerCase() === namedOwner.toLowerCase() ? "" : typed));
  }, [namedOwner, ownerStatus]);

  if (!state) {
    const body = loaded && error ? <ErrorBanner message={error} onRetry={() => void refresh()} /> : <Loading />;
    return (
      <View style={[styles.screen, closed && { paddingTop: insets.top + space.xl }]}>
        <View style={{ padding: space.lg, gap: space.lg }}>
          {body}
          {closed ? <Button title="Log out" variant="secondary" onPress={() => void signOut()} /> : null}
        </View>
      </View>
    );
  }

  const verified = Boolean(o?.verified);
  const hours = parseBusinessHours(o?.hours);
  const confirmed = Boolean(user?.email_confirmed_at);

  async function save() {
    const parsed = organizationDetailsSchema.safeParse({ name, kind, description, website, contactEmail, phone, address, services, avatarUrl: photos[0]?.url ?? existingImage ?? "", universityId: o ? "" : (universityId ?? "") });
    if (!parsed.success) return Alert.alert("Almost there", parsed.error.issues[0]?.message ?? "Check the form");
    if (!o && !parsed.data.universityId) return Alert.alert("Almost there", "Pick your campus.");
    setSaving(true);
    try {
      // Every field is named, so one that was emptied is cleared on the server (it changes only the keys it is given).
      const d = parsed.data;
      await saveOrganizationAccount(supabase, { name: d.name, kind: d.kind, description: d.description, website: d.website, contactEmail: d.contactEmail, phone: d.phone, address: d.address, services: d.services ?? [], avatarUrl: d.avatarUrl, universityId: d.universityId });
      // The owner the sign-up named is not kept when its details were not: named again now that there is an organization.
      if (!o && owner.trim()) await setOrganizationAccountOwner(supabase, owner).catch((e) => alertWithHaptic("warning", "Your details are saved", `${errorText(e)} Name your owner below.`));
      await Promise.all([refresh(), refreshProfile()]);
      hapticSuccess();
    } catch (e) {
      alertWithHaptic("error", "Could not save", errorText(e));
    } finally {
      setSaving(false);
    }
  }
  async function nameOwner() {
    if (!owner.trim()) return Alert.alert("Almost there", "Enter your owner's UniBuzz username.");
    setNaming(true);
    try {
      await setOrganizationAccountOwner(supabase, owner);
      await refresh();
      hapticSuccess();
    } catch (e) {
      alertWithHaptic("error", "Could not name this owner", errorText(e));
    } finally {
      setNaming(false);
    }
  }
  async function check() {
    setChecking(true);
    await refresh();
    setChecking(false);
  }

  return (
    // Closed, this screen stands in place of the tabs and has no bar of its own: the status bar's height is kept
    // clear outside the scroll view, so what scrolls never shows under the clock.
    <View style={[styles.screen, closed && { paddingTop: insets.top }]}>
    <ScrollView style={styles.screen} contentContainerStyle={{ padding: 12, gap: 12, paddingTop: closed ? space.lg : 12, paddingBottom: insets.bottom + 40 }} keyboardShouldPersistTaps="handled">
      {closed ? (
        <View style={styles.head}>
          <View style={styles.mark}>
            <Icon name="business-outline" sf="building.2" size={28} color={colors.brand} />
          </View>
          <Text style={styles.title} accessibilityRole="header">
            {o?.name ?? "Your organization"} isn't open yet
          </Text>
          <Text style={styles.lead}>An organization's account opens once the person who answers for it accepted and {APP_NAME} staff approved it. Until then nobody sees its profile.</Text>
        </View>
      ) : null}
      {error ? <ErrorBanner message={error} onRetry={() => void refresh()} /> : null}
      <FormSection title={state.open ? "Status" : "What is waiting"}>
        {state.open ? <Step state="done" title="Your organization is open" body="Its profile shows to everyone on UniBuzz, and its events appear in Official." /> : <Steps state={state} confirmed={confirmed} />}
        {closed ? <Button title="Check again" variant="secondary" size="compact" icon="refresh-outline" loading={checking} onPress={() => void check()} style={{ alignSelf: "flex-start" }} /> : null}
      </FormSection>

      {verified && o?.owner_status === "accepted" ? (
        <OrganizationHandoverSection state={state} refresh={refresh} />
      ) : (
      <FormSection title="Account owner">
        {state.owner && o?.owner_status === "accepted" ? <RunByRow owner={state.owner} /> : null}
        {o ? (
          <>
            <Field label="Owner's UniBuzz username" value={owner} onChangeText={(v) => setOwner(v.replace(/^@+/, ""))} autoCapitalize="none" autoCorrect={false} placeholder="mayatorres" hint="A verified student or staff account. They are asked to accept; their name shows on your profile and events." />
            <Button title={o.owner_status === "none" ? "Send invitation" : "Name this owner instead"} variant="secondary" loading={naming} onPress={() => void nameOwner()} />
          </>
        ) : (
          <Field label="Owner's UniBuzz username" value={owner} onChangeText={(v) => setOwner(v.replace(/^@+/, ""))} autoCapitalize="none" autoCorrect={false} placeholder="mayatorres" hint="A verified student or staff account. They are asked once your details are saved." />
        )}
      </FormSection>
      )}
      {o ? <OrganizationEmailSection state={state} refresh={refresh} onContactEmail={setContactEmail} /> : null}

      <FormSection title="Details">
        <Field label="Name" value={name} onChangeText={setName} placeholder="Robotics Club" maxLength={80} editable={!verified} hint={verified ? `A verified organization's name and kind are changed by ${APP_NAME} staff.` : undefined} />
        <KindChips value={kind} onChange={setKind} disabled={verified} />
        {!o ? <CampusChips campuses={campuses.data} value={universityId} onChange={setUniversityId} /> : null}
        <Field label="About" value={description} onChangeText={setDescription} placeholder="Who you are, what you do, when you meet." multiline maxLength={1000} />
        <Field label="Website" value={website} onChangeText={setWebsite} placeholder="https://" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
        <Field label={ORGANIZATION_EMAIL_COPY.contactLabel} value={contactEmail} onChangeText={setContactEmail} autoCapitalize="none" keyboardType="email-address" placeholder="hello@yourclub.org" hint={ORGANIZATION_EMAIL_COPY.contactHint} />
        <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="512 555 0100" maxLength={40} />
        <Field label="Location" value={address} onChangeText={setAddress} placeholder="LBJ Student Center, Room 4-1.9" maxLength={240} />
        <Field label="Services" value={services} onChangeText={setServices} placeholder={"Tutoring\nEquipment loans"} multiline hint="Optional. One on each line." />
      </FormSection>
      <FormSection title="Picture">
        {existingImage && photos.length === 0 ? (
          <View style={styles.existing}>
            <Image source={{ uri: existingImage }} style={styles.existingImage} contentFit="cover" />
            <Button title="Remove picture" variant="secondary" size="compact" onPress={() => setExistingImage(null)} />
          </View>
        ) : user ? (
          <MediaPicker kind="organizations" userId={user.id} photos={photos} onPhotos={(p) => setPhotos(p.slice(-1))} plain maxPhotos={1} />
        ) : null}
      </FormSection>
      <FormSection title="Hours">
        {hours ? <BusinessHoursBlock hours={hours} /> : <Text style={styles.note}>No opening hours yet.</Text>}
        <Button title="Edit hours on the website" variant="ghost" size="compact" icon="open-outline" onPress={() => void Linking.openURL(`${SITE_URL}/organization`).catch(() => {})} style={{ alignSelf: "flex-start" }} />
      </FormSection>
      <Button title={o ? "Save details" : "Save and continue"} size="large" loading={saving} onPress={() => void save()} />
      {closed ? <Button title="Log out" variant="secondary" onPress={() => void signOut()} /> : null}
    </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.bg },
  head: { alignItems: "center", gap: space.sm, paddingHorizontal: space.md, paddingBottom: space.sm },
  mark: { width: 60, height: 60, borderRadius: 30, alignItems: "center", justifyContent: "center", backgroundColor: colors.brandSoft },
  title: { ...textStyle.title2, color: colors.text, textAlign: "center" },
  lead: { ...textStyle.subheadline, color: colors.muted, textAlign: "center" },
  step: { flexDirection: "row", alignItems: "flex-start", gap: space.sm },
  stepTitle: { ...textStyle.subheadline, fontWeight: "700", color: colors.text },
  stepBody: { ...textStyle.footnote, color: colors.muted },
  note: { ...textStyle.footnote, color: colors.muted },
  existing: { flexDirection: "row", alignItems: "center", gap: space.md },
  existingImage: { width: 72, height: 72, borderRadius: radius.lg, borderCurve: "continuous", backgroundColor: colors.skeleton, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
}));
