import { useEffect, useRef, useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import {
  confirmSignUp,
  organizationEmailStepSchema,
  organizationNameStepSchema,
  organizationStepCopy,
  resendSignUpCode,
  SIGN_UP_CODE_AGAIN,
  SIGN_UP_CODE_HINT,
  signUpOrganization,
  type OrganizationKind,
} from "@apartment-book/shared";
import { Button, Field, Loading, PasswordField } from "@/components/ui";
import { errorText } from "@/lib/hooks";
import { clearOrganizationDraft, loadOrganizationDraft, saveOrganizationDraft } from "@/lib/organization-signup-draft";
import { SITE_URL, supabase } from "@/lib/supabase";
import { space, textStyle } from "@/lib/theme";
import { useColors } from "@/lib/theme-provider";
import { CampusChips, KindList, useSignUpCampuses } from "../organization-fields";
import { StepFrame, StepNote } from "./step-frame";

/** Where the confirmation email's link lands on the website: the organization's own page there. */
const CONFIRM_REDIRECT = `${SITE_URL}/auth/callback?next=/organization`;

type Stage = "name" | "email" | "code";

/**
 * The first two steps of an organization's sign-up, before its account exists (migration 82): the organization's name,
 * kind and campus, then the address it signs in with (any mailbox it uses) and a password, confirmed with the code
 * from the email, as a student's is. Entering the code signs the account in; the root layout's guards then open the
 * app, where the tabs hand an organization that has not submitted yet the rest of the steps (flow.tsx). What is typed
 * is kept on this device, never the password, so the sign-up can be left and picked up again, on the code too.
 */
export function OrganizationSignUpStart({ onExit, onLogIn, legal }: { onExit: () => void; onLogIn: () => void; legal: ReactNode }) {
  const colors = useColors();
  const campuses = useSignUpCampuses();
  const [ready, setReady] = useState(false);
  const [stage, setStage] = useState<Stage>("name");
  const [direction, setDirection] = useState<"forward" | "back">("forward");
  const [name, setName] = useState("");
  const [kind, setKind] = useState<OrganizationKind>("club");
  const [universityId, setUniversityId] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Whether this screen is still shown: a confirmed code replaces it with the app. */
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // What an earlier visit typed, once: a sign-up whose code is still owed opens on the code.
  useEffect(() => {
    void loadOrganizationDraft().then((d) => {
      if (!mounted.current) return;
      setName(d.name);
      setKind(d.kind);
      setUniversityId(d.universityId);
      setEmail(d.email);
      if (d.awaitingCode) setStage("code");
      setReady(true);
    });
  }, []);
  useEffect(() => {
    if (ready) void saveOrganizationDraft({ name, kind, universityId, email, awaitingCode: stage === "code" });
  }, [ready, name, kind, universityId, email, stage]);

  // What a step said was wrong goes once the answer is being changed.
  useEffect(() => {
    setError(null);
  }, [name, kind, universityId, email, password, code]);

  // With one campus open (Texas State today) there is nothing to choose. The campus sent is always one the screen
  // shows: a campus kept from an earlier visit that is no longer open for sign-ups is dropped, never sent unseen
  // (the account would be made without its organization, and asked for its name again).
  const only = campuses.data?.length === 1 ? campuses.data[0]! : null;
  const campusId = only ? only.id : campuses.data && !campuses.data.some((c) => c.id === universityId) ? null : universityId;
  useEffect(() => {
    if (campuses.data && campusId !== universityId) setUniversityId(campusId);
  }, [campuses.data, campusId, universityId]);

  function go(next: Stage, way: "forward" | "back") {
    setError(null);
    setNote(null);
    setDirection(way);
    setStage(next);
  }

  function toEmail() {
    const parsed = organizationNameStepSchema.safeParse({ name, kind, universityId: campusId ?? "" });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check your details");
    setName(parsed.data.name);
    go("email", "forward");
  }

  async function createAccount() {
    const parsed = organizationEmailStepSchema.safeParse({ email, password });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check your details");
    setBusy(true);
    setError(null);
    try {
      const result = await signUpOrganization(supabase, { name: name.trim(), kind, universityId: campusId ?? "", ...parsed.data }, CONFIRM_REDIRECT);
      if (result.status === "confirm") {
        setEmail(result.email);
        setCode("");
        go("code", "forward");
      } else {
        // Signed in at once (a project that does not confirm addresses): the root layout's guards open the app.
        await clearOrganizationDraft();
      }
    } catch (e) {
      setError(errorText(e, "Could not create the account. Try again."));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function confirm() {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      // Confirmed, the session signs the account in and this screen is replaced by the rest of the steps.
      await confirmSignUp(supabase, email, code);
      await clearOrganizationDraft();
    } catch (e) {
      setError(errorText(e, "That code did not work. Try again."));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function sendAgain() {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      await resendSignUpCode(supabase, email, CONFIRM_REDIRECT);
      setCode("");
      setNote(SIGN_UP_CODE_AGAIN);
    } catch (e) {
      setError(errorText(e, "Could not send a new code. Try again in a minute."));
    } finally {
      setBusy(false);
    }
  }

  if (!ready) return <Loading />;
  const trailing = { label: "Log in", onPress: onLogIn };
  const problem = error ? <StepNote tone="error">{error}</StepNote> : null;

  if (stage === "name") {
    const copy = organizationStepCopy("name");
    return (
      <StepFrame
        step="name"
        title={copy.title}
        body={copy.body}
        direction={direction}
        onBack={onExit}
        trailing={trailing}
        footer={
          <>
            {problem}
            <Button title="Continue" size="large" plain onPress={toEmail} testID="organization-continue" />
          </>
        }
      >
        <Field label="Organization name" value={name} onChangeText={setName} placeholder="Robotics Club" maxLength={80} autoCapitalize="words" returnKeyType="done" testID="organization-name" />
        <KindList value={kind} onChange={setKind} />
        {only ? (
          <View style={{ gap: 2 }}>
            <Text style={{ fontSize: 13, fontWeight: "600", color: colors.muted }}>Campus</Text>
            <Text style={{ ...textStyle.callout, color: colors.text }}>{only.name}</Text>
          </View>
        ) : (
          <CampusChips campuses={campuses.data} value={campusId} onChange={setUniversityId} />
        )}
      </StepFrame>
    );
  }

  if (stage === "email") {
    const copy = organizationStepCopy("email");
    return (
      <StepFrame
        step="email"
        title={copy.title}
        body={copy.body}
        direction={direction}
        onBack={() => go("name", "back")}
        trailing={trailing}
        footer={
          <>
            {problem}
            <Button title="Send code" size="large" plain loading={busy} onPress={() => void createAccount()} testID="organization-create" />
            {legal}
          </>
        }
      >
        <View style={{ gap: space.lg }}>
          <Field
            label="Email"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            autoComplete="email"
            placeholder="club@txstate.edu"
            hint="A university address lets your organization post on Orbit once approved. With any other it reads Orbit and posts events."
            testID="organization-email"
          />
          <PasswordField label="Password" value={password} onChangeText={setPassword} autoComplete="new-password" placeholder="At least 8 characters" onSubmitEditing={() => void createAccount()} testID="organization-password" />
        </View>
      </StepFrame>
    );
  }

  return (
    <StepFrame
      step="email"
      contentKey="code"
      title="Enter your code"
      body={`We sent a code to ${email}. Enter it to confirm the address.`}
      direction={direction}
      onBack={() => go("email", "back")}
      trailing={trailing}
      footer={
        <>
          {problem}
          {note ? <StepNote>{note}</StepNote> : null}
          <Button title="Confirm" size="large" plain loading={busy} onPress={() => void confirm()} testID="organization-confirm" />
          <Button title="Send a new code" variant="ghost" disabled={busy} onPress={() => void sendAgain()} />
        </>
      }
    >
      <Field
        label="Code from the email"
        value={code}
        onChangeText={(v) => setCode(v.replace(/\D/g, "").slice(0, 10))}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        placeholder="123456"
        hint={SIGN_UP_CODE_HINT}
        onSubmitEditing={() => void confirm()}
        testID="organization-code"
      />
    </StepFrame>
  );
}
