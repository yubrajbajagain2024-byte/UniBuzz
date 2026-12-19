import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { formatAccountCode, organizationAccountClosed, organizationAccountCodeMessage, requestOrganizationAccountCode, type OrganizationAccountAccess } from "@apartment-book/shared";
import { Icon } from "@/components/icon";
import { Button, ErrorBanner, PasswordField } from "@/components/ui";
import { hapticSuccess } from "@/lib/haptics";
import { errorText } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { radius, space, textStyle } from "@/lib/theme";
import { makeStyles, useColors } from "@/lib/theme-provider";

/**
 * What an organization account sees in place of the tabs while its session is closed (migration 89): after its owner
 * changed, until the owner approved a new password for it; after its password changed since; and in a session that
 * did not type the approved password. It says why and what to do, takes the account's password (which goes to
 * Supabase Auth, never to the database), and shows the code the owner enters in their own account. The database
 * decides all of it; the words are packages/shared's (organizationAccountClosed()), the same as the website's.
 */
export function OrganizationShutScreen({ access, name, error, refresh }: { access: OrganizationAccountAccess; name: string | null; error: string | null; refresh: () => Promise<void> }) {
  const styles = useStyles();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { signOut } = useSession();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const copy = organizationAccountClosed(access);

  async function submit() {
    setBusy(true);
    try {
      const result = await requestOrganizationAccountCode(supabase, password);
      setCode(result.status === "code" ? (result.code ?? null) : null);
      setSaid(organizationAccountCodeMessage(result));
      if (result.status === "code" || result.status === "open") hapticSuccess();
      await refresh();
    } catch (e) {
      setSaid({ ok: false, text: errorText(e) });
    } finally {
      setPassword("");
      setBusy(false);
    }
  }
  async function check() {
    setChecking(true);
    await refresh();
    setChecking(false);
  }

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 24, paddingTop: space.xl * 2, paddingBottom: insets.bottom + 32, gap: 24 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        testID="organization-account-closed"
      >
        <View style={styles.head}>
          <View style={styles.mark}>
            <Icon name="lock-closed-outline" sf="lock" size={28} color={colors.brand} />
          </View>
          {name ? <Text style={styles.name}>{name}</Text> : null}
          <Text style={styles.title} accessibilityRole="header" testID="organization-account-closed-title">
            {copy.title}
          </Text>
          <Text style={styles.lead}>{copy.body}</Text>
        </View>
        {error ? <ErrorBanner message={error} onRetry={() => void refresh()} /> : null}

        {copy.steps.length > 0 ? (
          <View style={styles.card}>
            {copy.steps.map((step, i) => (
              <Text key={step} style={styles.step}>
                <Text style={styles.stepNumber}>{i + 1}. </Text>
                {step}
              </Text>
            ))}
          </View>
        ) : null}

        {copy.action ? (
          <View style={{ gap: space.sm }}>
            <PasswordField label="This account's password" value={password} onChangeText={setPassword} textContentType="password" autoComplete="current-password" testID="organization-account-closed-password" />
            <Button title={copy.button ?? "Continue"} size="large" plain loading={busy} disabled={!password} onPress={() => void submit()} testID="organization-account-closed-submit" />
          </View>
        ) : null}

        {code ? (
          <View style={[styles.card, { alignItems: "center" }]} accessible accessibilityLabel={`Code: ${code.split("").join(" ")}`}>
            <Text style={styles.code} selectable testID="organization-account-code">
              {formatAccountCode(code)}
            </Text>
          </View>
        ) : null}
        {said ? (
          <Text style={[styles.said, { color: said.ok ? colors.successText : colors.red }]} accessibilityLiveRegion="polite" testID="organization-account-closed-said">
            {said.text}
          </Text>
        ) : null}

        <View style={{ gap: space.sm }}>
          <Button title="Check again" variant="secondary" size="large" loading={checking} onPress={() => void check()} testID="organization-account-closed-check" />
          <Button title="Log out" variant="ghost" onPress={() => void signOut()} testID="organization-logout" />
        </View>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.bg },
  head: { alignItems: "center", gap: space.md },
  mark: { width: 64, height: 64, borderRadius: 32, alignItems: "center", justifyContent: "center", backgroundColor: colors.brandSoft, marginBottom: space.xs },
  name: { ...textStyle.subheadline, color: colors.muted, textAlign: "center" },
  title: { ...textStyle.title2, color: colors.text, textAlign: "center" },
  lead: { ...textStyle.callout, color: colors.muted, textAlign: "center" },
  card: { padding: space.lg, gap: space.sm, backgroundColor: colors.card, borderRadius: radius.lg, borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  step: { ...textStyle.footnote, color: colors.text },
  stepNumber: { fontWeight: "600" },
  code: { ...textStyle.title1, fontVariant: ["tabular-nums"], letterSpacing: 4, color: colors.text },
  said: { ...textStyle.footnote, textAlign: "center" },
}));
