import { notFound } from "next/navigation";
import {
  academicRoleOf,
  classYearOptions,
  getMyBackground,
  groupClassesByTerm,
  isWelcomeStep,
  listOrganizationsToFollow,
  listPeopleToFollow,
  listProfileClasses,
  NO_BACKGROUND,
  pickableTerms,
  searchCourseCatalog,
  sectionVisibilityOf,
  signupClassesNote,
  startYearOptions,
} from "@apartment-book/shared";
import { getCurrentProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { AcademicStep } from "@/components/welcome/academic-step";
import { BackgroundStep } from "@/components/welcome/background-step";
import { CoursesStep } from "@/components/welcome/courses-step";
import { OrganizationsStep, PeopleStep } from "@/components/welcome/follow-steps";
import { ProfileStep } from "@/components/welcome/profile-step";
import { WelcomeShell } from "@/components/welcome/welcome-shell";

/**
 * One step of the flow: studies, courses, background, profile, then people and organizations to follow
 * (WELCOME_STEPS). Each is its own address, so Back, Skip and a reload all work, and the "finish your profile" prompt
 * can open the step that was skipped. Every step shows what is saved already; none is required.
 */
export default async function WelcomeStepPage({ params }: { params: Promise<{ step: string }> }) {
  const { step } = await params;
  if (!isWelcomeStep(step)) notFound();
  const profile = await getCurrentProfile();
  if (!profile) notFound();
  const supabase = await createClient();
  const role = academicRoleOf(profile);
  // Only an account whose flow is open has no time yet; a database from before migration 84 has no such column.
  const onboarded = profile.onboarded_at !== null;
  const universityName = profile.university?.name ?? null;

  let body: React.ReactNode;
  switch (step) {
    case "academic":
      body = (
        <AcademicStep
          role={role}
          canChangeRole={!onboarded}
          program={profile.program}
          graduationYear={profile.graduation_year}
          startYear={profile.start_year ?? null}
          classYears={classYearOptions()}
          startYears={startYearOptions()}
        />
      );
      break;
    case "courses": {
      // The Classes tab's own form, list and semesters (profile/[id]/page.tsx). An empty search lists the catalog's
      // start: nothing back means the university has no catalog yet, and the form stands alone.
      const now = new Date();
      const [classes, catalog] = await Promise.all([listProfileClasses(supabase, profile.id).catch(() => []), searchCourseCatalog(supabase, "", 1).catch(() => [])]);
      body = <CoursesStep role={role} groups={groupClassesByTerm(classes, now)} terms={pickableTerms(now)} hasCatalog={catalog.length > 0} sees={signupClassesNote(sectionVisibilityOf(profile, "classes"))} />;
      break;
    }
    case "background":
      body = <BackgroundStep background={await getMyBackground(supabase).catch(() => NO_BACKGROUND)} />;
      break;
    case "profile":
      body = <ProfileStep userId={profile.id} fullName={profile.full_name} avatarUrl={profile.avatar_url} bio={profile.bio} />;
      break;
    case "people":
      body = <PeopleStep people={await listPeopleToFollow(supabase, 30).catch(() => [])} universityName={universityName} />;
      break;
    case "organizations":
      body = (
        <OrganizationsStep
          organizations={await listOrganizationsToFollow(supabase, 20).catch(() => [])}
          me={{ program: profile.program, graduationYear: profile.graduation_year, academicRole: role }}
          universityName={universityName}
          onboarded={onboarded}
        />
      );
      break;
  }

  return (
    <WelcomeShell step={step} role={role} onboarded={onboarded}>
      {body}
    </WelcomeShell>
  );
}
