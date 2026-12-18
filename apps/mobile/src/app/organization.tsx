import { OrganizationAccountPanel } from "@/components/organization/organization-account-panel";
import { EmptyState } from "@/components/ui";
import { useOrganizationAccount } from "@/lib/organization-account";

/**
 * "Organization details": where an organization account changes its details, its owner, its sign-in email, its photo
 * and its hours (Settings, and Edit on its profile, open it; so does the notification an organization gets when its
 * owner answers or staff decide, and "Edit details" on the screen a closed account waits on). A closed account sees
 * its sign-up's steps or that waiting screen in place of the tabs (app/(tabs)/_layout.tsx). Anyone else has nothing here.
 */
export default function OrganizationAccountScreen() {
  const { isOrganization } = useOrganizationAccount();
  if (!isOrganization) return <EmptyState icon="business-outline" title="This page is for organization accounts" body="Clubs, departments and the university manage their details here." />;
  return <OrganizationAccountPanel />;
}
