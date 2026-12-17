import { useState } from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import {
  ACADEMIC_ROLE_OPTIONS,
  confirmSignUp,
  createAccountSchema,
  FLOW_STEP_COUNT,
  flowStepNumber,
  getAllowedEmailDomains,
  listUniversities,
  resendSignUpCode,
  SIGN_UP_CODE_AGAIN,
  SIGN_UP_CODE_HINT,
  signUpMember,
  universityForEmail,
  type AcademicRole,
} from "@apartment-book/shared";
import { AuthLinks } from "@/components/auth-links";
import { Icon } from "@/components/icon";
import { OrganizationSignUpForm } from "@/components/organization/organization-signup-form";
import { Button, Field, PasswordField, Screen } from "@/components/ui";
import { errorText, useQuery } from "@/lib/hooks";
import { SITE_URL, supabase } from "@/lib/supabase";
import { radius, space, textStyle } from "@/lib/theme";
import { makeStyles, useColors } from "@/lib/theme-provider";

/** Where the confirmation email's link lands on the website: the flow's steps after the account. */
const CONFIRM_REDIRECT = `${SITE_URL}/auth/callback?next=${encodeURIComponent("/welcome")}`;

type Stage = "role" | "account" | "code" | "organization" | "organization-sent";

/**
 * Create account, as a short flow (migration 84; the steps and their words are in packages/shared/src/onboarding.ts):
 * first who is signing up, a student or a professor (step 1), then the account: first and last name, university email
 * and password (step 2), with the university the address belongs to shown for confirmation, and the code from the
 * confirmation email. Entering the code signs the person in; the root layout's guards then open the app, which sends a
 * new member to the rest of the flow (app/welcome.tsx). An organization registers on its own form, reached from step 1
 * (components/organization/organization-signup-form.tsx), and ends on "Check your email".
 */
export default function SignupScreen() {
  const colors = useColors();
  const styles = useStyles();
  const router = useRouter();
  const { data: domains } = useQuery(() => getAllowedEmailDomains(supabase).catch(() => [] as string[]), []);
  const { data: universities } = useQuery(() => listUniversities(supabase).catch(() => []), []);
  const [stage, setStage] = useState<Stage>("role");
  const [role, setRole] = useState<AcademicRole>("student");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const university = universityForEmail(universities ?? [], email);

  function go(next: Stage) {
    setError(null);
    setNote(null);
    setStage(next);
  }

  async function createAccount() {
    const parsed = createAccountSchema(domains ?? []).safeParse({ role, firstName, lastName, email, password });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check your details");
    setBusy(true);
    setError(null);
    try {
      const result = await signUpMember(supabase, parsed.data, CONFIRM_REDIRECT);
      // Signed in at once (a project that does not confirm addresses): the root layout's guards open the app.
      if (result.status === "confirm") {
        setEmail(result.email);
        setCode("");
        go("code");
      }
    } catch (e) {
      setError(errorText(e, "Could not create your account. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      // Confirmed, the session signs the person in and this screen is replaced by the app.
      await confirmSignUp(supabase, email, code);
    } catch (e) {
      setError(errorText(e, "That code did not work. Try again."));
    } finally {
      setBusy(false);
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

  const stepCount = (step: "role" | "account") => (
    <Text style={styles.step} accessibilityRole="text">
      Step {flowStepNumber(step)} of {FLOW_STEP_COUNT}
    </Text>
  );
  const logIn = (
    <Pressable onPress={() => router.replace("/(auth)/login")}>
      <Text style={{ textAlign: "center", color: colors.brand, fontWeight: "600" }}>Already have an account? Log in</Text>
    </Pressable>
  );
  const legal = (
    <Text style={{ color: colors.muted, fontSize: 12, textAlign: "center" }}>
      By joining you agree to our{" "}
      <Text style={{ color: colors.brand }} onPress={() => void Linking.openURL(`${SITE_URL}/terms`)}>
        Terms
      </Text>{" "}
      and{" "}
      <Text style={{ color: colors.brand }} onPress={() => void Linking.openURL(`${SITE_URL}/privacy`)}>
        Privacy policy
      </Text>
      .
    </Text>
  );

  if (stage === "organization-sent") {
    return (
      <Screen>
        <View style={{ gap: 12, paddingTop: 24 }}>
          <Text style={{ ...textStyle.title2, color: colors.text }}>Check your email</Text>
          <Text style={{ color: colors.muted, fontSize: 16 }}>We sent a confirmation link to {email}. Open it, then come back and log in.</Text>
          <Button title="Go to log in" size="large" onPress={() => router.replace("/(auth)/login")} />
        </View>
      </Screen>
    );
  }

  let body: React.ReactNode;
  if (stage === "role") {
    body = (
      <>
        {stepCount("role")}
        <Text style={{ ...textStyle.title1, color: colors.text }}>Join UniBuzz</Text>
        <Text style={{ color: colors.muted, fontSize: 16 }}>Every member is verified by their university email. First, are you a student or a professor?</Text>
        <View style={{ gap: space.md }} accessibilityRole="radiogroup">
          {ACADEMIC_ROLE_OPTIONS.map((option) => (
            <Pressable
              key={option.value}
              onPress={() => {
                setRole(option.value);
                go("account");
              }}
              accessibilityRole="button"
              accessibilityLabel={`${option.label}. ${option.description}`}
              testID={`signup-role-${option.value}`}
              style={({ pressed }) => [styles.choice, pressed && { opacity: 0.7 }]}
            >
              <View style={styles.choiceIcon}>
                <Icon name={option.value === "professor" ? "easel-outline" : "school-outline"} size={22} color={colors.brand} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.choiceTitle}>{option.label}</Text>
                <Text style={styles.choiceBody}>{option.description}</Text>
              </View>
              <Icon name="chevron-forward" size={18} color={colors.faint} />
            </Pressable>
          ))}
        </View>
        <Button title="Register an organization" variant="ghost" onPress={() => go("organization")} accessibilityHint="For clubs, departments and the university" />
        {logIn}
      </>
    );
  } else if (stage === "account") {
    body = (
      <>
        {stepCount("account")}
        <Text style={{ ...textStyle.title1, color: colors.text }}>Create your account</Text>
        <Text style={{ color: colors.muted }}>
          {role === "professor" ? "Signing up as a professor." : "Signing up as a student."} We confirm your {domains?.length ? domains.map((d) => `@${d}`).join(" or ") : "university"} email with a code.
        </Text>
        <View style={{ flexDirection: "row", gap: space.md }}>
          <View style={{ flex: 1 }}>
            <Field label="First name" value={firstName} onChangeText={setFirstName} autoComplete="given-name" textContentType="givenName" autoCapitalize="words" placeholder="Maya" />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="Last name" value={lastName} onChangeText={setLastName} autoComplete="family-name" textContentType="familyName" autoCapitalize="words" placeholder="Torres" />
          </View>
        </View>
        <Field
          label="University email"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          autoComplete="email"
          placeholder={domains?.[0] ? `you@${domains[0]}` : "you@university.edu"}
        />
        {/* The university comes from the address: shown for confirmation, never typed. */}
        {university ? (
          <View style={styles.university} accessible accessibilityLabel={`Your university: ${university.name}`} testID="signup-university">
            <Icon name="checkmark-circle" sf="checkmark.seal.fill" size={18} color={colors.brand} />
            <View style={{ flex: 1 }}>
              <Text style={styles.universityLabel}>Your university</Text>
              <Text style={styles.universityName}>{university.name}</Text>
            </View>
          </View>
        ) : null}
        <PasswordField label="Password" value={password} onChangeText={setPassword} autoComplete="new-password" placeholder="At least 8 characters" onSubmitEditing={() => void createAccount()} />
        {error ? <Text style={{ color: colors.red }}>{error}</Text> : null}
        <Button title="Create account" size="large" onPress={() => void createAccount()} loading={busy} testID="signup-create" />
        <Button title="Back" variant="ghost" onPress={() => go("role")} />
        {legal}
        {logIn}
      </>
    );
  } else if (stage === "code") {
    body = (
      <>
        {stepCount("account")}
        <Text style={{ ...textStyle.title1, color: colors.text }}>Enter your code</Text>
        <Text style={{ color: colors.muted, fontSize: 16 }}>We sent a code to {email}. Enter it here to confirm your address.</Text>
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
          testID="signup-code"
        />
        {error ? <Text style={{ color: colors.red }}>{error}</Text> : null}
        {note ? <Text style={{ color: colors.muted }}>{note}</Text> : null}
        <Button title="Confirm" size="large" onPress={() => void confirm()} loading={busy} />
        <Button title="Send a new code" variant="secondary" onPress={() => void sendAgain()} disabled={busy} />
        <Button title="Start again" variant="ghost" onPress={() => go("account")} disabled={busy} />
        {logIn}
      </>
    );
  } else {
    body = (
      <>
        <Text style={{ ...textStyle.title1, color: colors.text }}>Register your organization</Text>
        <OrganizationSignUpForm
          onDone={(sentTo) => {
            setEmail(sentTo);
            go("organization-sent");
          }}
        />
        <Button title="A student or a professor? Sign up here" variant="ghost" onPress={() => go("role")} />
        {legal}
        {logIn}
      </>
    );
  }

  return (
    // The password sits in the lower half of the account step: the list brings the focused field above the keyboard.
    <Screen scroll keyboardInsets>
      <View style={{ gap: 16, paddingTop: 12 }}>
        {body}
        <AuthLinks />
        <View style={{ height: 24 }} />
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  step: { ...textStyle.footnote, fontWeight: "600", color: colors.muted },
  choice: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg, backgroundColor: colors.card, borderRadius: radius.lg, borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  choiceIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.brandSoft, alignItems: "center", justifyContent: "center" },
  choiceTitle: { fontSize: 17, fontWeight: "700", color: colors.text },
  choiceBody: { fontSize: 14, color: colors.muted },
  university: { flexDirection: "row", alignItems: "center", gap: space.sm, padding: space.md, backgroundColor: colors.brandSoft, borderRadius: radius.md, borderCurve: "continuous" },
  universityLabel: { fontSize: 12, fontWeight: "600", color: colors.muted },
  universityName: { fontSize: 15, fontWeight: "700", color: colors.text },
}));
