import { authErrorMessage, CODE_REFUSED } from "../auth";
import {
  academicRoleOf,
  NO_BACKGROUND,
  ONBOARDING_DONE,
  parseOnboardingState,
  signUpCode,
  signUpMetadata,
  termSystemOf,
  type AcademicRole,
  type Background,
  type FollowSuggestion,
  type OnboardingState,
  type OrganizationSuggestion,
  type ShownBackground,
  type TermSystem,
} from "../onboarding";
import { organizationStartMetadata, type OrganizationStartInput } from "../schemas/events";
import type { Client } from "../types/models";
import type { Database } from "../types/database";
import { isMissingInDatabase } from "./profile-page";

/*
 * The sign-up flow's reads and writes (migration 84; ../onboarding.ts has its rules and words). A database from
 * before the migration answers "no such function" or "no such column": the reads then say what an account from before
 * the flow would get (nothing to finish, nothing to suggest), so a page never fails on it.
 */

/** What the database's own refusals read as: its message is written for people already. */
function readable(error: { message?: string } | null | undefined, fallback: string): Error {
  return new Error(error?.message?.trim() || fallback);
}

// -----------------------------------------------------------------------------
// The account
// -----------------------------------------------------------------------------
/** "Database error saving new user" is what Supabase Auth answers when the email domain trigger refuses a sign-up. */
export const UNIVERSITY_EMAIL_REQUIRED = "Only university email addresses can join. Use the address your university gave you.";
export const ACCOUNT_EXISTS = "An account with this email already exists. Try logging in instead.";

export type SignUpResult =
  /** The account is made and signed in (a project that does not confirm addresses). */
  | { status: "signed-in" }
  /** A code (and a link) went to the address: confirmSignUp enters it. */
  | { status: "confirm"; email: string };

/**
 * Makes a student's or a professor's account. The role and the name travel as the account's metadata, from which the
 * database makes the profile. Where the project confirms addresses, Supabase emails a code and a link that lands on
 * `emailRedirectTo`; nothing is signed in until one of them is used. Errors come back in the person's words.
 */
export async function signUpMember(
  supabase: Client,
  input: { firstName: string; lastName: string; email: string; password: string; role: AcademicRole },
  emailRedirectTo: string,
): Promise<SignUpResult> {
  const { data, error } = await supabase.auth.signUp({ email: input.email, password: input.password, options: { data: signUpMetadata(input), emailRedirectTo } });
  if (error) throw new Error(/database error saving new user/i.test(error.message) ? UNIVERSITY_EMAIL_REQUIRED : authErrorMessage(error.message));
  // Where addresses are confirmed, Supabase answers a sign-up for a registered address with a user that has no identities.
  if (data.user && data.user.identities && data.user.identities.length === 0) throw new Error(ACCOUNT_EXISTS);
  return data.session ? { status: "signed-in" } : { status: "confirm", email: input.email };
}

export const ORGANIZATION_SIGN_UP_REFUSED = "We could not create this account. Check the details and try again.";

/**
 * Makes an organization's account from the first two steps of its sign-up: its name, kind and campus travel as the
 * account's metadata, from which the database makes the profile and the organization, with no owner yet (the stepped
 * sign-up asks for one signed in, and tells them at Submit). The address is confirmed as a student's is: a code and a
 * link, and confirmSignUp enters the code.
 */
export async function signUpOrganization(supabase: Client, input: OrganizationStartInput, emailRedirectTo: string): Promise<SignUpResult> {
  const { data, error } = await supabase.auth.signUp({ email: input.email, password: input.password, options: { data: organizationStartMetadata(input), emailRedirectTo } });
  if (error) throw new Error(/database error saving new user/i.test(error.message) ? ORGANIZATION_SIGN_UP_REFUSED : authErrorMessage(error.message));
  if (data.user && data.user.identities && data.user.identities.length === 0) throw new Error(ACCOUNT_EXISTS);
  return data.session ? { status: "signed-in" } : { status: "confirm", email: input.email };
}

/**
 * Enters the code from the confirmation email: the address is confirmed and the person is signed in. The project's
 * "Confirm signup" email must print the code ({{ .Token }}); its link confirms the same way without this call.
 */
export async function confirmSignUp(supabase: Client, email: string, typed: string): Promise<void> {
  const token = signUpCode(typed);
  if (!token) throw new Error(CODE_REFUSED);
  const { error } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token, type: "email" });
  if (error) throw new Error(/expired|invalid/i.test(error.message) ? CODE_REFUSED : authErrorMessage(error.message));
}

/** Sends the confirmation email again (a new code; the older one stops working). Supabase limits how often. */
export async function resendSignUpCode(supabase: Client, email: string, emailRedirectTo: string): Promise<void> {
  const { error } = await supabase.auth.resend({ type: "signup", email: email.trim().toLowerCase(), options: { emailRedirectTo } });
  if (error) throw new Error(authErrorMessage(error.message));
}

// -----------------------------------------------------------------------------
// The flow's state
// -----------------------------------------------------------------------------
/** Whether the caller's flow is finished and which steps they left empty. */
export async function getOnboardingState(supabase: Client): Promise<OnboardingState> {
  const { data, error } = await supabase.rpc("onboarding_state");
  if (error) {
    if (isMissingInDatabase(error)) return ONBOARDING_DONE;
    throw error;
  }
  return parseOnboardingState(data);
}

/** Says which the caller is, while their flow is open (an account made without the form: Google sign-in). */
export async function setAcademicRole(supabase: Client, role: AcademicRole): Promise<AcademicRole> {
  const { data, error } = await supabase.rpc("set_academic_role", { p_role: role });
  if (error) throw readable(error, "Could not save that. Try again.");
  return academicRoleOf(data);
}

/** The end of the flow, or "Finish later": from here on the apps open Home. Finishing twice changes nothing. */
export async function finishOnboarding(supabase: Client): Promise<void> {
  const { error } = await supabase.rpc("finish_onboarding");
  if (error && !isMissingInDatabase(error)) throw error;
}

// -----------------------------------------------------------------------------
// Hometown and high school
// -----------------------------------------------------------------------------
function backgroundFrom(value: unknown): Background {
  if (typeof value !== "object" || value === null) return NO_BACKGROUND;
  const v = value as { high_school?: unknown; hometown?: unknown; high_school_visible?: unknown; hometown_visible?: unknown };
  return {
    highSchool: typeof v.high_school === "string" ? v.high_school : null,
    hometown: typeof v.hometown === "string" ? v.hometown : null,
    highSchoolVisible: v.high_school_visible === true,
    hometownVisible: v.hometown_visible === true,
  };
}

/** The caller's own hometown and high school, with whether each shows on their profile. */
export async function getMyBackground(supabase: Client): Promise<Background> {
  const { data, error } = await supabase.rpc("my_background");
  if (error) {
    if (isMissingInDatabase(error)) return NO_BACKGROUND;
    throw error;
  }
  return backgroundFrom(data);
}

/** Saves the caller's own. A blank field is none, and a field shows on the profile only when its switch says so. */
export async function saveBackground(supabase: Client, input: Background): Promise<Background> {
  const { data, error } = await supabase.rpc("set_background", {
    p_high_school: input.highSchool?.trim() || null,
    p_hometown: input.hometown?.trim() || null,
    p_high_school_visible: input.highSchoolVisible === true,
    p_hometown_visible: input.hometownVisible === true,
  });
  if (error) throw readable(error, "Could not save that. Try again.");
  return backgroundFrom(data);
}

/** What someone's profile shows of their background: only the fields they switched on (their own: both). */
export async function getShownBackground(supabase: Client, userId: string): Promise<ShownBackground> {
  const { data, error } = await supabase.rpc("shown_background", { p_user: userId });
  if (error) return { highSchool: null, hometown: null };
  const b = backgroundFrom(data);
  return { highSchool: b.highSchool, hometown: b.hometown };
}

// -----------------------------------------------------------------------------
// The course catalog
// -----------------------------------------------------------------------------
export type CatalogCourse = Pick<Database["public"]["Tables"]["course_catalog"]["Row"], "id" | "code" | "title">;

/**
 * Courses of the caller's own university matching what was typed, by code ("cs 33", "cs33") or by title. An empty
 * search lists the catalog's start; nothing back for it means the university has no catalog yet (a class is then typed).
 */
export async function searchCourseCatalog(supabase: Client, query: string, limit: number = 20): Promise<CatalogCourse[]> {
  const { data, error } = await supabase.rpc("course_catalog_search", { p_q: query.slice(0, 80), p_limit: limit });
  if (error) {
    if (isMissingInDatabase(error)) return [];
    throw error;
  }
  return (data ?? []).map((c) => ({ id: c.id, code: c.code, title: c.title }));
}

/** Which terms a university has; a semester school when it is unknown or the database predates the column. */
export async function getTermSystem(supabase: Client, universityId: string | null | undefined): Promise<TermSystem> {
  if (!universityId) return "semester";
  const { data, error } = await supabase.from("universities").select("term_system").eq("id", universityId).maybeSingle();
  if (error || !data) return "semester";
  return termSystemOf((data as { term_system?: unknown }).term_system);
}

// -----------------------------------------------------------------------------
// People and organizations to follow
// -----------------------------------------------------------------------------
/**
 * People on the caller's campus they do not follow yet, ranked by what they share: class year, major, courses, high
 * school, hometown. Each row says why only as far as the caller may already see (followReason puts it in words).
 */
export async function listPeopleToFollow(supabase: Client, limit: number = 30): Promise<FollowSuggestion[]> {
  const { data, error } = await supabase.rpc("people_to_follow", { p_limit: limit });
  if (error) {
    if (isMissingInDatabase(error)) return [];
    throw error;
  }
  return (data ?? []).map((r) => ({
    id: r.id,
    fullName: r.full_name,
    avatarUrl: r.avatar_url,
    username: r.username,
    academicRole: academicRoleOf(r.academic_role),
    program: r.program,
    graduationYear: r.graduation_year,
    sameClass: r.same_class === true,
    sameMajor: r.same_major === true,
    sharedCourses: Number(r.shared_courses ?? 0),
    courseCodes: r.course_codes ?? [],
    sameHighSchool: r.same_high_school === true,
    highSchool: r.high_school,
    sameHometown: r.same_hometown === true,
    hometown: r.hometown,
  }));
}

const ORGANIZATION_REASONS = new Set(["major", "class", "hometown", "high_school"]);

/** The caller's campus's organizations they do not follow yet: those matching their major first, then class year and background. */
export async function listOrganizationsToFollow(supabase: Client, limit: number = 20): Promise<OrganizationSuggestion[]> {
  const { data, error } = await supabase.rpc("organizations_to_follow", { p_limit: limit });
  if (error) {
    if (isMissingInDatabase(error)) return [];
    throw error;
  }
  return (data ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    description: r.description,
    avatarUrl: r.avatar_url,
    verified: r.verified === true,
    followerCount: Number(r.follower_count ?? 0),
    reason: r.reason && ORGANIZATION_REASONS.has(r.reason) ? (r.reason as OrganizationSuggestion["reason"]) : null,
  }));
}

/** Follows an organization; following it already is not an error (two taps in a row, two devices). */
export async function followOrganization(supabase: Client, userId: string, organizationId: string): Promise<void> {
  const { error } = await supabase.from("organization_follows").insert({ user_id: userId, organization_id: organizationId });
  if (error && error.code !== "23505") throw error;
}

export async function unfollowOrganization(supabase: Client, userId: string, organizationId: string): Promise<void> {
  const { error } = await supabase.from("organization_follows").delete().eq("user_id", userId).eq("organization_id", organizationId);
  if (error) throw error;
}
