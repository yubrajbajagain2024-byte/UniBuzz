import { useRouter } from "expo-router";
import Constants from "expo-constants";
import { APP_NAME, SUPPORT_PATH } from "@apartment-book/shared";
import { SettingsPage, SettingsRow, SettingsSection } from "@/components/settings/settings-ui";
import { openSitePage } from "@/lib/site-pages";

/**
 * Settings → About & Support: help (the website's Help & Support page, your account's standing and appeals, how Buzz
 * anonymity works, the Community Guidelines), the legal pages (Privacy Policy, Terms of Service), and the app's version.
 */
export default function AboutSettingsScreen() {
  const router = useRouter();
  const version = Constants.expoConfig?.version;
  return (
    <SettingsPage>
      <SettingsSection title="Help">
        <SettingsRow title="Help & Support" external onPress={() => openSitePage(SUPPORT_PATH)} />
        <SettingsRow title="Account status and appeals" onPress={() => router.push("/settings/account-status" as never)} />
        <SettingsRow title="How Buzz anonymity works" onPress={() => router.push("/settings/buzz-anonymity" as never)} />
        <SettingsRow title="Community Guidelines" external onPress={() => openSitePage("/guidelines")} />
      </SettingsSection>
      <SettingsSection title="Legal" footer={version ? `${APP_NAME} ${version}` : undefined}>
        <SettingsRow title="Privacy Policy" external onPress={() => openSitePage("/privacy")} />
        <SettingsRow title="Terms of Service" external onPress={() => openSitePage("/terms")} />
      </SettingsSection>
    </SettingsPage>
  );
}
