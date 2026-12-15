import { redirect } from "next/navigation";
import { isBusinessRole } from "@apartment-book/shared";
import { getCurrentProfile, getSignedInUserId } from "@/lib/auth";
import { getBusinessSiteUrl } from "@/lib/env";
import { Navbar } from "@/components/layout/navbar";
import { ChatDock, ChatDockProvider } from "@/components/messages/chat-dock";
import { PresenceProvider } from "@/components/presence/presence-provider";
import { SignedOutWatch } from "@/components/auth/signed-out-watch";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Every page here is for signed-in students only (migration 79). The proxy already sends a signed-out visitor to the
  // login page with the page they asked for; this checks again on the server, in case a request ever gets past it.
  if (!(await getSignedInUserId())) redirect("/login");
  const profile = await getCurrentProfile();
  // A business account has no place on the student side: its home is the portal.
  if (profile && isBusinessRole(profile.role)) redirect(getBusinessSiteUrl());
  const userId = profile?.id ?? null;
  const me = profile ? { id: profile.id, full_name: profile.full_name, avatar_url: profile.avatar_url, show_active_status: profile.show_active_status } : null;
  return (
    <PresenceProvider me={me}>
      <ChatDockProvider userId={userId}>
        <SignedOutWatch />
        <Navbar />
        <main className="mx-auto w-full max-w-7xl flex-1 px-3 pb-24 pt-4 sm:px-4 md:pb-8">{children}</main>
        <ChatDock userId={userId} />
      </ChatDockProvider>
    </PresenceProvider>
  );
}
