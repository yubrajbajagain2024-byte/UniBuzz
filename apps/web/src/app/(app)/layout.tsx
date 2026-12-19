import { redirect } from "next/navigation";
import { isBusinessRole, isOrganizationRole } from "@apartment-book/shared";
import { getCurrentProfile, getCurrentUser, getOrganizationAccountState, getSignedInUserId, ORGANIZATION_ACCOUNT_PATH, sessionEndedPath } from "@/lib/auth";
import { getBusinessSiteUrl } from "@/lib/env";
import { Navbar } from "@/components/layout/navbar";
import { ChatDock, ChatDockProvider } from "@/components/messages/chat-dock";
import { PresenceProvider } from "@/components/presence/presence-provider";
import { ViewerAccessProvider } from "@/components/layout/viewer-access";
import { ContentAvailabilityWatch } from "@/components/layout/content-availability";
import { SignedOutWatch } from "@/components/auth/signed-out-watch";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Every page here is for signed-in students only (migration 79). The proxy already sends a signed-out visitor to the
  // login page with the page they asked for; this checks again on the server, in case a request ever gets past it.
  if (!(await getSignedInUserId())) redirect("/login");
  const profile = await getCurrentProfile();
  // The token checks out, but Supabase Auth no longer knows the session (ended on the server: an organization's
  // account after its owner changed, a deleted account): forget it in this browser, then the login page.
  if (!profile && !(await getCurrentUser())) redirect(sessionEndedPath());
  // A business account has no place on the student side: its home is the portal.
  if (profile && isBusinessRole(profile.role)) redirect(getBusinessSiteUrl());
  // An organization account opens once its owner accepted and staff approved it (migration 82). Until then the
  // database answers it nothing here, so it waits on its own page, outside this layout.
  // Whether it posts and interacts on Orbit, or only reads it (its sign-in email decides): the like and comment
  // buttons ask this, so a reading organization is told why instead of being refused by the database.
  let orbit = true;
  if (profile && isOrganizationRole(profile.role)) {
    const account = await getOrganizationAccountState();
    if (!account?.open) redirect(ORGANIZATION_ACCOUNT_PATH);
    orbit = account.orbit === true;
  }
  // A new student or professor finishes the sign-up flow first (migration 84): the steps after the account are at
  // /welcome, outside this layout. Null means the flow is still open; "Finish later" there closes it. An account from
  // before the flow carries a date, and a database without the column answers undefined, so neither is sent away.
  if (profile && !isOrganizationRole(profile.role) && profile.onboarded_at === null) redirect("/welcome");
  const userId = profile?.id ?? null;
  const me = profile ? { id: profile.id, full_name: profile.full_name, avatar_url: profile.avatar_url, show_active_status: profile.show_active_status } : null;
  return (
    <PresenceProvider me={me}>
      <ChatDockProvider userId={userId}>
        <SignedOutWatch />
        {/* One push when an organization account closes or opens again: its content leaves the pages that are open. */}
        <ContentAvailabilityWatch userId={userId} />
        <ViewerAccessProvider orbit={orbit}>
          <Navbar />
          <main className="mx-auto w-full max-w-7xl flex-1 px-3 pb-24 pt-4 sm:px-4 md:pb-8">{children}</main>
          <ChatDock userId={userId} />
        </ViewerAccessProvider>
      </ChatDockProvider>
    </PresenceProvider>
  );
}
