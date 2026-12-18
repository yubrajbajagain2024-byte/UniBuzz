import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { isOrganizationRole, listMyUniversityRequests, listUniversities, usesBuzz } from "@apartment-book/shared";
import { getCurrentProfile, ORGANIZATION_ACCOUNT_PATH, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { firstParam } from "@/lib/utils";
import { ProfileForm, RequestUniversityForm } from "@/components/profile/profile-form";
import { DeleteAccount } from "@/components/profile/delete-account";
import { BuzzSettingsLinks } from "@/components/buzz/settings-links";

export const metadata: Metadata = { title: "Profile settings" };

/** The flow's steps a person comes back to from Settings (WELCOME_STEPS; the bio and photo are on this page already). */
const MORE_ABOUT_YOU = [
  { href: "/welcome/academic", label: "Major, class year and the year you started" },
  { href: "/welcome/courses", label: "Courses this term and next" },
  { href: "/welcome/background", label: "Hometown and high school, and who sees them" },
  { href: "/welcome/people", label: "People to follow" },
  { href: "/welcome/organizations", label: "Organizations to follow" },
] as const;

export default async function ProfileSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  await requireUser("/settings/profile");
  const params = await searchParams;
  const welcome = firstParam(params.welcome) === "1";
  const supabase = await createClient();
  // The student's own university requests (migration 70); null where the database does not have them yet.
  const [profile, universities, requests] = await Promise.all([getCurrentProfile(), listUniversities(supabase), listMyUniversityRequests(supabase).catch(() => null)]);
  if (!profile) notFound();

  // An organization account's name, picture and about are its organization's (the database keeps them in step), and it
  // has no campus, program or classes of its own to set: its details have their own page.
  if (isOrganizationRole(profile.role)) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-4">
        <h1 className="text-2xl font-bold">Settings</h1>
        <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-200">
          <h2 className="text-lg font-semibold">Organization details</h2>
          <p className="mt-1 text-sm text-gray-600">Your profile shows what your organization says about itself: its name, picture, about, contact details, hours and services.</p>
          <Link href={ORGANIZATION_ACCOUNT_PATH} className="mt-3 inline-flex text-sm font-semibold text-brand-700 hover:underline">
            Edit organization details
          </Link>
        </div>
        {/* No Buzz links: an organization account has no Buzz. */}
        <DeleteAccount />
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <div>
        <h1 className="text-2xl font-bold">{welcome ? `Welcome, ${profile.full_name.split(" ")[0]}!` : "Profile settings"}</h1>
        <p className="text-sm text-gray-600">
          {welcome ? "Pick your university to join its community: its students, posts and Buzz, plus housing and items near campus." : "Update how other students see you."}
        </p>
      </div>
      <ProfileForm profile={profile} universities={universities} welcome={welcome} />
      {/* The sign-up flow's steps stay open afterwards (migration 84): each is its own page under /welcome. Hometown and
          high school are set only there, with the choice of showing each on the profile or keeping it to suggestions. */}
      {welcome ? null : (
        <nav className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-200" aria-label="More about you" data-testid="settings-welcome-steps">
          <h2 className="text-lg font-semibold">More about you</h2>
          <p className="mt-1 text-sm text-gray-600">What you skipped when you signed up, and the suggestions that come from it.</p>
          <ul className="mt-3 flex flex-col gap-2 text-sm font-semibold text-brand-700">
            {MORE_ABOUT_YOU.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="hover:underline">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {/* No Buzz links for a member who signed up as a professor: Buzz is students' own. */}
      {welcome || !usesBuzz(profile.role, profile.academic_role) ? null : <BuzzSettingsLinks />}
      <RequestUniversityForm requests={requests} />
      <DeleteAccount />
    </div>
  );
}
