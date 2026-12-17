import type { Metadata } from "next";
import Link from "next/link";
import { ACADEMIC_ROLES, getAllowedEmailDomains, listUniversities, type AcademicRole } from "@apartment-book/shared";
import { AccountStep, RoleStep, StepCount } from "@/components/auth/signup-flow";
import { OrganizationSignupForm } from "@/components/auth/organization-signup-form";
import { createClient } from "@/lib/supabase/server";
import { firstParam } from "@/lib/utils";

export const metadata: Metadata = { title: "Sign up" };

/**
 * Sign-up, as a short flow (migration 84): /signup asks who is signing up (step 1), /signup?role=student or
 * ?role=professor makes the account and confirms its email with a code (step 2), and the steps after it are the
 * pages under /welcome, signed in. An organization, a department or the university registers on its own form
 * (/signup?as=organization, migration 82).
 */
export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const supabase = await createClient();
  const universities = (await listUniversities(supabase).catch(() => [])).filter((u) => u.email_domain).map((u) => ({ id: u.id, name: u.name, email_domain: u.email_domain }));

  // Any address, with the campus it belongs to.
  if (firstParam(params.as) === "organization") {
    return (
      <>
        <h1 className="mb-2 text-center text-2xl font-bold">Register your organization</h1>
        <p className="mb-6 text-center text-sm text-gray-600">For clubs, organizations, departments and the university. A verified student or staff member answers for the account, and UniBuzz staff approve it before it opens.</p>
        <OrganizationSignupForm campuses={universities.map((u) => ({ id: u.id, name: u.name }))} />
        <nav aria-label="Other account types" className="mt-4 text-center text-sm text-gray-600" data-testid="signup-kind">
          A student or a professor?{" "}
          <Link href="/signup" className="font-semibold text-brand-600 hover:underline">
            Sign up here
          </Link>
        </nav>
      </>
    );
  }

  const asked = firstParam(params.role);
  const role = (ACADEMIC_ROLES as readonly string[]).includes(asked ?? "") ? (asked as AcademicRole) : null;
  if (!role) {
    return (
      <>
        <StepCount step="role" />
        <h1 className="mb-2 text-center text-2xl font-bold">Join UniBuzz</h1>
        <p className="mb-6 text-center text-sm text-gray-600">Every member is verified by their university email. First, are you a student or a professor?</p>
        <RoleStep />
      </>
    );
  }

  const domains = await getAllowedEmailDomains(supabase).catch(() => [] as string[]);
  return (
    <>
      <StepCount step="account" />
      <h1 className="mb-2 text-center text-2xl font-bold">Create your account</h1>
      <p className="mb-6 text-center text-sm text-gray-600">
        {role === "professor" ? "Signing up as a professor." : "Signing up as a student."} We confirm your university email with a code.
      </p>
      <AccountStep role={role} universities={universities} domains={domains} />
    </>
  );
}
