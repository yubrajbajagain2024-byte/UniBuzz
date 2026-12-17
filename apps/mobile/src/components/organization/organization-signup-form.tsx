import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { organizationSignUpMetadata, organizationSignUpSchema, type OrganizationKind } from "@apartment-book/shared";
import { Button, Field, PasswordField } from "@/components/ui";
import { SITE_URL, supabase } from "@/lib/supabase";
import { textStyle } from "@/lib/theme";
import { useColors } from "@/lib/theme-provider";
import { CampusChips, KindChips, useSignUpCampuses } from "./organization-fields";

/**
 * The organization sign-up, beside the student one (migration 82): a club, a department or the university registers
 * with its name, its official email (any address: a club may have only a Gmail or Outlook mailbox), its campus, how to
 * reach it, a few words, optionally the services it offers, and the UniBuzz username of the verified student or staff
 * member who answers for it. That person is asked to accept once the address is confirmed and the account signs in;
 * UniBuzz staff then review the organization, and the account opens. Opening hours are added afterwards.
 */
export function OrganizationSignUpForm({ onDone }: { onDone: (email: string) => void }) {
  const colors = useColors();
  const campuses = useSignUpCampuses();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<OrganizationKind>("club");
  const [universityId, setUniversityId] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [website, setWebsite] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [description, setDescription] = useState("");
  const [services, setServices] = useState("");
  const [owner, setOwner] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // With one campus open (Texas State today) there is nothing to choose.
  const only = campuses.data?.length === 1 ? campuses.data[0]!.id : null;
  useEffect(() => {
    if (only) setUniversityId((current) => current ?? only);
  }, [only]);

  async function submit() {
    const parsed = organizationSignUpSchema.safeParse({ name, kind, universityId: universityId ?? "", email, password, website, phone, address, description, services, owner });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check your details");
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase.auth.signUp({
      email: parsed.data.email,
      password: parsed.data.password,
      options: { data: organizationSignUpMetadata(parsed.data), emailRedirectTo: `${SITE_URL}/auth/callback?next=/organization` },
    });
    setBusy(false);
    if (err) return setError(/database error saving new user/i.test(err.message) ? "We could not create this account. Check the details and try again." : err.message);
    if (data.user && data.user.identities?.length === 0) return setError("An account with this email already exists. Try logging in.");
    // Signed in at once (a project that does not ask to confirm emails): the root layout's guards take over.
    if (data.session) return;
    onDone(parsed.data.email);
  }

  return (
    <View style={{ gap: 16 }}>
      <Text style={{ color: colors.muted }}>For a club, a student organization, a department or the university. A verified student or staff member answers for the account and is shown on its profile and events; UniBuzz staff approve it before it opens.</Text>
      <Field label="Organization name" value={name} onChangeText={setName} placeholder="Robotics Club" maxLength={80} autoCapitalize="words" />
      <KindChips value={kind} onChange={setKind} />
      <CampusChips campuses={campuses.data} value={universityId} onChange={setUniversityId} />
      <Field label="Official email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" placeholder="club@txstate.edu" hint="Any address the organization uses: a university, Gmail or Outlook mailbox." />
      <PasswordField label="Password" value={password} onChangeText={setPassword} autoComplete="new-password" placeholder="At least 8 characters" />
      <Field label="Account owner's UniBuzz username" value={owner} onChangeText={(v) => setOwner(v.replace(/^@+/, ""))} autoCapitalize="none" autoCorrect={false} placeholder="mayatorres" hint="Someone with a verified student or staff account. They are asked to accept, and their name shows on your profile and events." />
      <Field label="About" value={description} onChangeText={setDescription} placeholder="Who you are, what you do, when you meet." multiline maxLength={1000} />
      <Field label="Website" value={website} onChangeText={setWebsite} placeholder="https://" autoCapitalize="none" autoCorrect={false} keyboardType="url" hint="Optional." />
      <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="512 555 0100" maxLength={40} hint="Optional." />
      <Field label="Location" value={address} onChangeText={setAddress} placeholder="LBJ Student Center, Room 4-1.9" maxLength={240} hint="Optional. Where people find you." />
      <Field label="Services" value={services} onChangeText={setServices} placeholder={"Tutoring\nEquipment loans"} multiline hint="Optional. One on each line. Opening hours are added after you sign in, on the website." />
      {error ? <Text style={{ color: colors.red }}>{error}</Text> : null}
      <Button title="Create organization account" size="large" onPress={() => void submit()} loading={busy} />
      <Text style={{ ...textStyle.footnote, color: colors.muted, textAlign: "center" }}>We send a confirmation link to the official email first.</Text>
    </View>
  );
}
