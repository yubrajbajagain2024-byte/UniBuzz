import type { Metadata } from "next";
import Link from "next/link";
import { getAllowedEmailDomains, listUniversities } from "@apartment-book/shared";
import { SignupForm } from "@/components/auth/auth-forms";
import { OrganizationSignupForm } from "@/components/auth/organization-signup-form";
import { createClient } from "@/lib/supabase/server";
import { cn, firstParam, safeNextPath } from "@/lib/utils";

export const metadata: Metadata = { title: "Sign up" };

/** Student | Organization: two links, so each form has its own address (and a confirmation email can point at one). */
function AccountKind({ organization, next }: { organization: boolean; next: string }) {
  const tab = (active: boolean) => cn("flex-1 rounded-lg px-3 py-2 text-center text-sm font-semibold transition-colors", active ? "bg-white text-gray-900 shadow-sm" : "text-gray-600 hover:text-gray-900");
  const query = next === "/settings/profile?welcome=1" ? "" : `next=${encodeURIComponent(next)}`;
  return (
    <nav aria-label="Account type" className="mb-6 flex gap-1 rounded-xl bg-gray-100 p-1" data-testid="signup-kind">
      <Link href={`/signup${query ? `?${query}` : ""}`} className={tab(!organization)} aria-current={organization ? undefined : "page"}>
        Student
      </Link>
      <Link href="/signup?as=organization" className={tab(organization)} aria-current={organization ? "page" : undefined}>
        Organization
      </Link>
    </nav>
  );
}

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const next = safeNextPath(firstParam(params.next), "/settings/profile?welcome=1");
  const supabase = await createClient();

  // An organization, a department or the university itself (migration 82): any address, with the campus it belongs to.
  if (firstParam(params.as) === "organization") {
    const campuses = (await listUniversities(supabase).catch(() => [])).filter((u) => u.email_domain).map((u) => ({ id: u.id, name: u.name }));
    return (
      <>
        <h1 className="mb-2 text-center text-2xl font-bold">Register your organization</h1>
        <p className="mb-6 text-center text-sm text-gray-600">For clubs, organizations, departments and the university. A verified student or staff member answers for the account, and UniBuzz staff approve it before it opens.</p>
        <AccountKind organization next={next} />
        <OrganizationSignupForm campuses={campuses} />
      </>
    );
  }

  const domains = await getAllowedEmailDomains(supabase).catch(() => [] as string[]);
  return (
    <>
      <h1 className="mb-2 text-center text-2xl font-bold">Create your account</h1>
      {domains.length > 0 ? (
        <p className="mb-6 text-center text-sm text-gray-600">
          Every member is a verified student: sign up with your {domains.map((d) => `@${d}`).join(" or ")} email.
        </p>
      ) : (
        <div className="mb-6" />
      )}
      <AccountKind organization={false} next={next} />
      <SignupForm next={next} domains={domains} />
    </>
  );
}
