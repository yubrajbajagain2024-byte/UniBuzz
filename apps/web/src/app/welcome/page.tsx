import { notFound, redirect } from "next/navigation";
import { academicRoleOf, ACADEMIC_ROLES, setAcademicRole, type AcademicRole } from "@apartment-book/shared";
import { getCurrentProfile, getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { firstParam } from "@/lib/utils";

/** How long after a provider sign-up the role in the address is still taken as that sign-up's own choice. */
const ROLE_FROM_ADDRESS_MS = 15 * 60 * 1000;

/**
 * Where the flow starts once the account exists: the confirmation code, the email's link and a Google sign-in all
 * land here, and it opens the first step. A Google sign-up carries no form, so the role chosen on /signup arrives in
 * the address (?role=): it is kept while the flow is still open, which is the only time the database takes it, and
 * only for an account a provider made in the last minutes, so a link someone else wrote cannot change what a person
 * said they are. Anyone can still change it themselves on the first step.
 */
export default async function WelcomePage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const params = await searchParams;
  const profile = await getCurrentProfile();
  if (!profile) notFound();
  const asked = firstParam(params.role);
  const user = await getCurrentUser();
  const justMadeByProvider = Boolean(user && user.app_metadata?.provider && user.app_metadata.provider !== "email" && Date.now() - new Date(user.created_at).getTime() < ROLE_FROM_ADDRESS_MS);
  if (justMadeByProvider && profile.onboarded_at === null && (ACADEMIC_ROLES as readonly string[]).includes(asked ?? "") && academicRoleOf(profile) !== asked) {
    await setAcademicRole(await createClient(), asked as AcademicRole).catch(() => undefined);
  }
  redirect("/welcome/academic");
}
