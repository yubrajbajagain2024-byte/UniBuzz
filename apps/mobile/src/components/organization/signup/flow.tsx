import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  APP_NAME,
  contactEmailLine,
  hoursSummary,
  nextOrganizationStep,
  ORGANIZATION_EMAIL_COPY,
  ORGANIZATION_KIND_VALUES,
  ORGANIZATION_ORBIT_READ_ONLY,
  organizationKindLabel,
  organizationNameStepSchema,
  organizationProfileStepSchema,
  organizationProgressOf,
  organizationResumeStep,
  organizationStepCopy,
  organizationSubmitProblems,
  parseBusinessHours,
  previousOrganizationStep,
  saveOrganizationAccount,
  saveOrganizationProgress,
  searchOrganizationOwners,
  setOrganizationAccountOwner,
  withHttps,
  type BusinessHours,
  type OrganizationAccountState,
  type OrganizationKind,
  type OrganizationStep,
} from "@apartment-book/shared";
import { Avatar } from "@/components/avatar";
import { Icon } from "@/components/icon";
import { Image } from "@/components/image";
import { Button, Field, Loading } from "@/components/ui";
import { hapticSuccess } from "@/lib/haptics";
import { errorText } from "@/lib/hooks";
import { clearOrganizationDraft } from "@/lib/organization-signup-draft";
import { useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { radius, space, textStyle } from "@/lib/theme";
import { makeStyles, useColors } from "@/lib/theme-provider";
import { HoursField } from "../hours-editor";
import { CampusChips, KindList, useSignUpCampuses } from "../organization-fields";
import { OwnerPicker, type OwnerPick } from "../owner-picker";
import { PhotoField } from "../photo-field";
import { ServicesField } from "../services-field";
import { StepFrame, StepNote } from "./step-frame";

/** The people kept usernames were found to be, for this run of the app: found once, not at every look. */
const foundOwners = new Map<string, OwnerPick>();
const asTyped = (username: string): OwnerPick => ({ id: "", full_name: "", username, avatar_url: null });
const asKind = (value: string | null | undefined): OrganizationKind => ((ORGANIZATION_KIND_VALUES as readonly string[]).includes(value ?? "") ? (value as OrganizationKind) : "club");

/** One block of the review: what a step holds, with Edit to go back to it. */
function ReviewCard({ title, onEdit, children, testID }: { title: string; onEdit?: () => void; children: ReactNode; testID?: string }) {
  const styles = useStyles();
  return (
    <View style={styles.card} testID={testID}>
      <View style={styles.cardHead}>
        <Text style={styles.cardTitle}>{title}</Text>
        {onEdit ? (
          <Pressable onPress={onEdit} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Edit ${title.toLowerCase()}`} style={({ pressed }) => [styles.edit, pressed && { opacity: 0.6 }]}>
            <Text style={styles.editText}>Edit</Text>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/**
 * An organization's sign-up after its account exists, a step a screen (packages/shared/src/organization-signup.ts has
 * the steps and their words): its name and kind (to correct, or to finish when the sign-up could not keep them), the
 * address it confirmed, the person who answers for it, what its profile says, its picture and hours, then a review.
 * It stands in place of the tabs until the sign-up is submitted (organization-closed.tsx). Every step saves what it
 * holds when it is left by Continue (the organization's own row; the owner picked and the step reached in the
 * account's metadata), so logging out, or closing the app, loses nothing and the next visit opens where this one
 * stopped. Nobody is told anything until Submit, which names the owner: the database then asks them, and the account
 * waits on a screen of its own.
 */
export function OrganizationSignUpFlow({ state, refresh }: { state: OrganizationAccountState; refresh: () => Promise<void> }) {
  const styles = useStyles();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user, signOut, refreshProfile } = useSession();
  const campuses = useSignUpCampuses();
  const o = state.organization;
  const draft = state.signup;
  // Read once for this account: what an earlier visit kept (later saves must not move the step under the person).
  const kept = useMemo(() => organizationProgressOf(user?.user_metadata), [user?.id]);

  const [step, setStep] = useState<OrganizationStep>(() => organizationResumeStep(state, kept.step));
  const [direction, setDirection] = useState<"forward" | "back">("forward");
  /** A step opened from the review goes back to it when saved. */
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    // The account exists: what the first two steps kept on this device has done its work.
    void clearOrganizationDraft();
    return () => {
      mounted.current = false;
    };
  }, []);

  // Every step's answers live here, so going back and forth keeps what was typed; each starts from what is saved.
  const [name, setName] = useState(o?.name ?? draft?.name ?? "");
  const [kind, setKind] = useState<OrganizationKind>(asKind(o?.kind ?? draft?.kind));
  const [universityId, setUniversityId] = useState<string | null>(o?.university_id ?? draft?.university_id ?? null);
  const [description, setDescription] = useState(o?.description ?? draft?.about ?? "");
  const [website, setWebsite] = useState(o?.website ?? draft?.website ?? "");
  const [contactEmail, setContactEmail] = useState(o?.contact_email ?? "");
  const [phone, setPhone] = useState(o?.phone ?? draft?.phone ?? "");
  const [address, setAddress] = useState(o?.address ?? draft?.address ?? "");
  const [services, setServices] = useState<string[]>(o?.services ?? draft?.services ?? []);
  const [photo, setPhoto] = useState<string | null>(o?.avatar_url ?? null);
  const [hours, setHours] = useState<BusinessHours | null>(() => parseBusinessHours(o?.hours));

  // What a step said was wrong goes once the answer is being changed.
  useEffect(() => {
    setError(null);
  }, [name, kind, universityId, description, website, contactEmail, phone, address, services, photo, hours]);

  // The owner picked is kept as a username; who that is (name, photo) is found once, through the same search.
  const [owner, setOwnerState] = useState<OwnerPick | null>(() => (kept.owner ? (foundOwners.get(kept.owner.toLowerCase()) ?? null) : null));
  const [finding, setFinding] = useState(() => Boolean(kept.owner) && !foundOwners.has(kept.owner.toLowerCase()));
  const [ownerQuery, setOwnerQuery] = useState("");
  useEffect(() => {
    const username = kept.owner;
    if (!username || foundOwners.has(username.toLowerCase())) return;
    let live = true;
    searchOrganizationOwners(supabase, username)
      .then((people) => {
        if (!live) return;
        const exact = people?.find((p) => p.username.toLowerCase() === username.toLowerCase()) ?? null;
        // Without a search (an older database) the username stands as typed, and is checked when the sign-up is submitted.
        const person = exact ?? (people === null ? asTyped(username) : null);
        if (person) {
          foundOwners.set(username.toLowerCase(), person);
          setOwnerState((current) => current ?? person);
        } else {
          // Not a username anyone has (a name typed on the website's form, say): the search starts from it.
          setOwnerQuery(username);
        }
      })
      .catch(() => {
        if (live) setOwnerState((current) => current ?? asTyped(username));
      })
      .finally(() => {
        if (live) setFinding(false);
      });
    return () => {
      live = false;
    };
  }, [kept.owner]);
  function setOwner(person: OwnerPick | null) {
    if (person) foundOwners.set(person.username.toLowerCase(), person);
    setOwnerState(person);
    setError(null);
  }

  function go(next: OrganizationStep, way: "forward" | "back", opts: { editing?: boolean } = {}) {
    setError(null);
    setDirection(way);
    setEditing(opts.editing ?? false);
    setStep(next);
    scroll.current?.scrollTo({ y: 0, animated: false });
    // Where the next visit opens. Not worth an error of its own: the answers themselves are saved by each step.
    void saveOrganizationProgress(supabase, { step: next }).catch(() => {});
  }
  /** After a step saved: back to the review it was opened from, or on to the next step. */
  function onward() {
    const next = editing ? "review" : nextOrganizationStep(step);
    if (next) go(next, "forward");
  }
  const back = () => {
    const previous = editing ? "review" : previousOrganizationStep(step);
    if (previous) go(previous, "back");
  };

  /** Runs a step's save, with the button busy and what went wrong said under it. */
  async function saving(work: () => Promise<void>, fallback: string) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      if (mounted.current) setError(errorText(e, fallback));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  const saveName = () =>
    saving(async () => {
      const parsed = organizationNameStepSchema.safeParse({ name, kind, universityId: o?.university_id ?? universityId ?? "" });
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check your details");
      if (!o || o.name !== parsed.data.name || o.kind !== parsed.data.kind) {
        await saveOrganizationAccount(supabase, { name: parsed.data.name, kind: parsed.data.kind, universityId: o ? undefined : parsed.data.universityId });
        await Promise.all([refresh(), refreshProfile()]);
      }
      setName(parsed.data.name);
      onward();
    }, "Could not save. Check your connection and try again.");

  const saveOwner = () =>
    saving(async () => {
      await saveOrganizationProgress(supabase, { owner: owner?.username ?? null });
      onward();
    }, "Could not save. Check your connection and try again.");

  const saveDetails = () =>
    saving(async () => {
      const link = withHttps(website);
      const parsed = organizationProfileStepSchema.safeParse({ description, website: link, contactEmail, phone, address, services });
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check your details");
      const d = parsed.data;
      // Every field is named, so one that was emptied is cleared on the server (it changes only the keys it is given).
      await saveOrganizationAccount(supabase, { description: d.description, website: d.website, contactEmail: d.contactEmail, phone: d.phone, address: d.address, services: d.services ?? [] });
      setWebsite(link);
      await refresh();
      onward();
    }, "Could not save. Check your connection and try again.");

  const savePhoto = () =>
    saving(async () => {
      await saveOrganizationAccount(supabase, { avatarUrl: photo ?? "", hours });
      await Promise.all([refresh(), refreshProfile()]);
      onward();
    }, "Could not save. Check your connection and try again.");

  const problems = organizationSubmitProblems({ hasOrganization: Boolean(o), owner: owner?.username ?? "" });
  const submit = () =>
    saving(async () => {
      if (problems[0] || !owner) throw new Error(problems[0]?.message ?? "Choose the person who answers for this account.");
      // Naming the owner is what submits: the database asks them, and staff review once they have accepted.
      await setOrganizationAccountOwner(supabase, owner.username);
      hapticSuccess();
      // The account's state now says it was submitted, and the waiting screen takes this one's place.
      await refresh();
    }, "Could not submit. Check your connection and try again.");

  function logOut() {
    Alert.alert("Log out?", "Your answers are saved. Log in again to pick up where you left off.", [
      { text: "Cancel", style: "cancel" },
      { text: "Log out", onPress: () => void signOut() },
    ]);
  }

  const copy = organizationStepCopy(step, { confirmed: true });
  const problem = error ? <StepNote tone="error">{error}</StepNote> : null;
  const primary = (title: string, onPress: () => void, testID = "organization-continue") => <Button title={editing ? "Save" : title} size="large" plain loading={busy} onPress={onPress} testID={testID} />;
  const skip = editing ? null : <Button title="Skip for now" variant="ghost" disabled={busy} onPress={onward} accessibilityHint="You can add this later" testID="organization-skip" />;
  const email = state.email ?? user?.email ?? "";
  const campus = campuses.data?.find((c) => c.id === (o?.university_id ?? universityId))?.name ?? null;

  let content: ReactNode;
  let footer: ReactNode;
  if (step === "name") {
    content = (
      <>
        {!o ? <StepNote>We could not keep the name from your sign-up: another organization on your campus may already use it. Enter it as people know it.</StepNote> : null}
        <Field label="Organization name" value={name} onChangeText={setName} placeholder="Robotics Club" maxLength={80} autoCapitalize="words" returnKeyType="done" testID="organization-name" />
        <KindList value={kind} onChange={setKind} />
        {!o ? <CampusChips campuses={campuses.data} value={universityId} onChange={setUniversityId} /> : null}
      </>
    );
    footer = (
      <>
        {problem}
        {primary("Continue", () => void saveName())}
      </>
    );
  } else if (step === "email") {
    content = (
      <View style={styles.card}>
        <View style={styles.line}>
          <View style={styles.mark}>
            <Icon name="mail-outline" sf="envelope" size={20} color={colors.brand} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.value} numberOfLines={1} testID="organization-email-confirmed">
              {email}
            </Text>
            <View style={styles.confirmed}>
              <Icon name="checkmark-circle" sf="checkmark.circle.fill" size={14} color={colors.successText} />
              <Text style={[styles.small, { color: colors.successText, fontWeight: "600" }]}>Confirmed</Text>
            </View>
          </View>
        </View>
        <Text style={styles.small}>{state.orbit ? `A university address: once approved, your organization posts and interacts on Orbit like a student.` : ORGANIZATION_ORBIT_READ_ONLY}</Text>
        {/* The sign-up starts the public contact email as this same address: said here, and changed two steps on. */}
        <Text style={styles.small} testID="organization-email-shown">
          {contactEmailLine(contactEmail, email)} You choose what it shows in Profile details.
        </Text>
        <Text style={styles.small}>You can change the sign-in address later in Organization details.</Text>
      </View>
    );
    footer = primary("Continue", onward);
  } else if (step === "owner") {
    content = finding ? (
      <Loading />
    ) : (
      <OwnerPicker value={owner} onChange={setOwner} initialQuery={ownerQuery} note={`They are asked to accept when you submit. Until then nothing is sent.`} />
    );
    footer = (
      <>
        {problem}
        {primary("Continue", () => void saveOwner())}
        {owner ? null : skip}
      </>
    );
  } else if (step === "details") {
    content = (
      <>
        <Field label="About" value={description} onChangeText={setDescription} placeholder="Who you are, what you do, when you meet." multiline maxLength={1000} testID="organization-about" />
        <ServicesField value={services} onChange={setServices} />
        <View style={{ gap: space.lg }}>
          <Field label="Website" value={website} onChangeText={setWebsite} placeholder="yourclub.org" autoCapitalize="none" autoCorrect={false} keyboardType="url" testID="organization-website" />
          <Field label={ORGANIZATION_EMAIL_COPY.contactLabel} value={contactEmail} onChangeText={setContactEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" placeholder="hello@yourclub.org" hint="Shown on your profile. Leave it empty to show none." />
          <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="512 555 0100" maxLength={40} />
          <Field label="Location" value={address} onChangeText={setAddress} placeholder="LBJ Student Center, Room 4-1.9" maxLength={240} hint="Where people find you." />
        </View>
      </>
    );
    footer = (
      <>
        {problem}
        {primary("Continue", () => void saveDetails())}
        {skip}
      </>
    );
  } else if (step === "photo") {
    content = (
      <>
        {user ? <PhotoField value={photo} onChange={setPhoto} userId={user.id} /> : null}
        <HoursField value={hours} onChange={setHours} />
      </>
    );
    footer = (
      <>
        {problem}
        {primary("Continue", () => void savePhoto())}
        {skip}
      </>
    );
  } else {
    const profileLines = [description.trim(), withHttps(website).replace(/^https?:\/\//, ""), contactEmail.trim(), phone.trim(), address.trim()].filter(Boolean);
    content = (
      <View style={{ gap: space.md }}>
        <ReviewCard title="Organization" onEdit={() => go("name", "back", { editing: true })} testID="review-name">
          <Text style={styles.value}>{name || "No name yet"}</Text>
          <Text style={styles.small}>
            {organizationKindLabel(kind)}
            {campus ? ` · ${campus}` : ""}
          </Text>
        </ReviewCard>
        <ReviewCard title={ORGANIZATION_EMAIL_COPY.signInTitle} testID="review-email">
          <Text style={styles.value} numberOfLines={1}>
            {email}
          </Text>
          <Text style={styles.small}>Confirmed. {contactEmailLine(contactEmail, email)}</Text>
        </ReviewCard>
        <ReviewCard title="Account owner" onEdit={() => go("owner", "back", { editing: true })} testID="review-owner">
          {owner ? (
            <View style={styles.line}>
              <Avatar name={owner.full_name || owner.username} url={owner.avatar_url} size={44} online={false} />
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={styles.value} numberOfLines={1}>
                  {owner.full_name || `@${owner.username}`}
                </Text>
                <Text style={styles.small} numberOfLines={1}>
                  @{owner.username}
                </Text>
              </View>
            </View>
          ) : finding ? (
            <Text style={styles.small}>Loading…</Text>
          ) : (
            <Text style={[styles.small, { color: colors.warningText }]}>Not chosen yet. Your organization needs one to be submitted.</Text>
          )}
        </ReviewCard>
        <ReviewCard title="Profile details" onEdit={() => go("details", "back", { editing: true })} testID="review-details">
          {profileLines.length === 0 && services.length === 0 ? <Text style={styles.small}>Nothing added. You can add it later.</Text> : null}
          {profileLines.map((line, i) => (
            <Text key={i} style={i === 0 && description.trim() ? styles.about : styles.small} numberOfLines={i === 0 && description.trim() ? 3 : 1}>
              {line}
            </Text>
          ))}
          {services.length > 0 ? <Text style={styles.small}>Services: {services.join(", ")}</Text> : null}
        </ReviewCard>
        <ReviewCard title="Photo and hours" onEdit={() => go("photo", "back", { editing: true })} testID="review-photo">
          <View style={styles.line}>
            <View style={styles.thumb}>{photo ? <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Icon name="business-outline" sf="building.2" size={20} color={colors.faint} />}</View>
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={styles.small}>{photo ? "Photo added" : "No photo"}</Text>
              {hours ? (
                hoursSummary(hours).map((l) => (
                  <Text key={l.days} style={styles.small}>
                    {l.days}: {l.text}
                  </Text>
                ))
              ) : (
                <Text style={styles.small}>No opening hours</Text>
              )}
            </View>
          </View>
        </ReviewCard>
      </View>
    );
    footer = (
      <>
        {problem ?? (problems[0] && !finding ? <StepNote>{problems[0].message}</StepNote> : null)}
        <Button title="Submit for approval" size="large" plain loading={busy} disabled={problems.length > 0 || finding} onPress={() => void submit()} testID="organization-submit" />
        <StepNote>
          {owner ? `We ask ${owner.full_name || `@${owner.username}`} to accept` : "We ask your owner to accept"}, then {APP_NAME} staff review your organization. Nobody sees its profile until both are done.
        </StepNote>
      </>
    );
  }

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <ScrollView ref={scroll} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: space.xs, paddingBottom: insets.bottom + 40 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <StepFrame step={step} title={copy.title} body={copy.body} direction={direction} onBack={editing || previousOrganizationStep(step) ? back : undefined} trailing={{ label: "Log out", onPress: logOut, testID: "organization-logout" }} footer={footer}>
          {content}
        </StepFrame>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.bg },
  card: { gap: space.sm, padding: space.lg, backgroundColor: colors.card, borderRadius: radius.lg, borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  cardHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  cardTitle: { ...textStyle.footnote, fontWeight: "600", color: colors.muted },
  edit: { minHeight: 28, justifyContent: "center" },
  editText: { ...textStyle.subheadline, fontWeight: "600", color: colors.brand },
  line: { flexDirection: "row", alignItems: "center", gap: space.md },
  mark: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.brandSoft, alignItems: "center", justifyContent: "center" },
  confirmed: { flexDirection: "row", alignItems: "center", gap: 4 },
  value: { ...textStyle.headline, color: colors.text },
  about: { ...textStyle.subheadline, color: colors.text },
  small: { ...textStyle.footnote, color: colors.muted },
  thumb: { width: 44, height: 44, borderRadius: radius.md, borderCurve: "continuous", overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: colors.input },
}));
