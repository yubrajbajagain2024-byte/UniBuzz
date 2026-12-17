import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { authErrorMessage, SIGN_IN_COPY, signInSchema } from "@apartment-book/shared";
import { AuthLinks } from "@/components/auth-links";
import { Button, Field, PasswordField, Screen } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { textStyle } from "@/lib/theme";
import { useColors } from "@/lib/theme-provider";

export default function LoginScreen() {
  const colors = useColors();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const parsed = signInSchema.safeParse({ email, password });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check your details");
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.signInWithPassword(parsed.data);
    setBusy(false);
    if (err) return setError(authErrorMessage(err.message));
    // Nothing to do here: the session flips the root layout's guards, which take the student Home (app/_layout.tsx).
  }

  return (
    <Screen scroll>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ gap: 16, paddingTop: 12 }}>
        <Text style={{ ...textStyle.title1, color: colors.text }}>Welcome back</Text>
        <Text style={{ color: colors.muted }}>{SIGN_IN_COPY.lead}</Text>
        <Field label={SIGN_IN_COPY.emailLabel} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" textContentType="emailAddress" placeholder="you@txstate.edu" />
        <PasswordField label="Password" value={password} onChangeText={setPassword} autoComplete="password" textContentType="password" placeholder="••••••••" onSubmitEditing={submit} />
        {error ? <Text style={{ color: colors.red }}>{error}</Text> : null}
        <Button title="Log in" size="large" onPress={submit} loading={busy} />
        <Pressable onPress={() => router.replace("/(auth)/signup")}>
          <Text style={{ textAlign: "center", color: colors.brand, fontWeight: "600" }}>New here? Create an account</Text>
        </Pressable>
        <Pressable onPress={() => router.push({ pathname: "/(auth)/forgot-password", params: email.trim() ? { email: email.trim() } : {} })} accessibilityRole="button">
          <Text style={{ textAlign: "center", color: colors.muted }}>Forgot password?</Text>
        </Pressable>
        <AuthLinks />
        <View style={{ height: 24 }} />
      </KeyboardAvoidingView>
    </Screen>
  );
}
