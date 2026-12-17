import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { APP_NAME, isBusinessRole, isOrganizationRole } from "@apartment-book/shared";
import { getCurrentProfile, getSignedInUserId } from "@/lib/auth";
import { getBusinessSiteUrl } from "@/lib/env";
import { BrandMark } from "@/components/brand-mark";

export const metadata: Metadata = { title: "Welcome" };

/**
 * The sign-up flow's steps after the account exists (migration 84), outside the app's own layout: no navigation bar,
 * so the one thing on the page is the step. Signed in only (the proxy sends everyone else to Log in; checked again
 * here). A business or an organization account has no flow.
 */
export default async function WelcomeLayout({ children }: { children: React.ReactNode }) {
  if (!(await getSignedInUserId())) redirect("/login?next=%2Fwelcome");
  const profile = await getCurrentProfile();
  if (profile && isBusinessRole(profile.role)) redirect(getBusinessSiteUrl());
  if (profile && isOrganizationRole(profile.role)) redirect("/");
  return (
    <main className="flex flex-1 flex-col items-center px-4 py-8 sm:py-12">
      <div className="mb-8 flex items-center gap-2 text-xl font-bold text-brand-600">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 bg-aurora text-white">
          <BrandMark id="welcome" className="h-6 w-6" />
        </span>
        {APP_NAME}
      </div>
      {children}
    </main>
  );
}
