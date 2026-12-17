import { useRouter } from "expo-router";
import { classYear, isOrganizationRole, majorAbbreviation, profileStudyLine, type WelcomeStep } from "@apartment-book/shared";
import { SettingsInfoRow, SettingsPage, SettingsRow, SettingsSection } from "@/components/settings/settings-ui";
import { useSession } from "@/lib/session";

/**
 * Settings → Account & Profile: your profile (name, username, photo, bio), your school (the university your email
 * verifies, your major and class year), and your account: the email you sign in with, and Account Management. An
 * organization account (migration 82) has its organization's details instead of a student's profile and school: its
 * name, picture and words are the organization's, so only the @username is left to Edit profile.
 */
export default function AccountSettingsScreen() {
  const router = useRouter();
  const { user, profile } = useSession();
  const study = [majorAbbreviation(profile?.program), classYear(profile?.graduation_year)].filter(Boolean).join(" ");
  const line = profile ? profileStudyLine(profile) : null;
  const openStep = (step: WelcomeStep) => router.push({ pathname: "/welcome", params: { step } } as never);
  if (isOrganizationRole(profile?.role)) {
    return (
      <SettingsPage>
        <SettingsSection footer="Your profile shows your organization's name, picture and words. Classes and listings are not part of an organization account.">
          <SettingsRow title="Organization details" subtitle="Name, picture, about, contact, services and owner" onPress={() => router.push("/organization" as never)} />
          <SettingsRow title="Username" value={profile?.username ? `@${profile.username}` : null} onPress={() => router.push("/settings/edit-profile")} />
        </SettingsSection>
        <SettingsSection title="Account">
          <SettingsInfoRow title="Email" value={user?.email ?? null} />
          <SettingsInfoRow title="Campus" value={profile?.university?.name ?? null} />
          <SettingsRow title="Account Management" onPress={() => router.push("/settings/account-management")} accessibilityHint="Delete your account" />
        </SettingsSection>
      </SettingsPage>
    );
  }
  return (
    <SettingsPage>
      <SettingsSection>
        <SettingsRow title="Edit profile" subtitle="Name, username, photo and bio" onPress={() => router.push("/settings/edit-profile")} />
      </SettingsSection>
      <SettingsSection title="School" footer={line ? `Under your name: ${line}` : "Your major, class year and university show under your name, like CS ’28 @ Texas State University."}>
        <SettingsRow title="University" value={profile?.university?.name ?? "Not set"} onPress={() => router.push("/settings/university")} />
        <SettingsRow title="Major & class year" value={study || "Not set"} onPress={() => router.push("/settings/study")} />
      </SettingsSection>
      {/* The sign-up flow's steps stay open afterwards (migration 84; app/welcome.tsx). Hometown and high school are
          set only there, each with the choice of showing it on the profile or keeping it to suggestions. */}
      <SettingsSection title="More about you" footer="Your hometown and high school are used for suggestions only unless you choose to show them on your profile.">
        <SettingsRow title="Courses" subtitle="This term and next, from your university's catalog" onPress={() => openStep("courses")} />
        <SettingsRow title="Hometown & high school" subtitle="And who sees them" onPress={() => openStep("background")} />
        <SettingsRow title="People to follow" onPress={() => openStep("people")} />
        <SettingsRow title="Organizations to follow" onPress={() => openStep("organizations")} />
      </SettingsSection>
      <SettingsSection title="Account">
        <SettingsInfoRow title="Email" value={user?.email ?? null} />
        <SettingsRow title="Account Management" onPress={() => router.push("/settings/account-management")} accessibilityHint="Delete your account" />
      </SettingsSection>
    </SettingsPage>
  );
}
