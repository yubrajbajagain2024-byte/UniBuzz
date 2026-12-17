"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  academicProblem,
  academicRoleOf,
  academicSchema,
  addProfileClass,
  backgroundProblem,
  backgroundSchema,
  classCodeProblem,
  classTitleFromCatalog,
  confirmSignUp,
  courseTerms,
  createAccountSchema,
  finishOnboarding,
  flattenZodError,
  getAllowedEmailDomains,
  getProfile,
  getTermSystem,
  nextWelcomeStep,
  normalizeClassCode,
  optionalUrl,
  removeProfileClass,
  resendSignUpCode,
  saveBackground,
  searchCourseCatalog,
  setAcademicRole,
  SIGN_UP_CODE_AGAIN,
  signUpMember,
  updateProfileSettings,
  type CatalogCourse,
  type FieldErrors,
  type ProfileClass,
  type WelcomeStep,
} from "@apartment-book/shared";
import { requireUser } from "@/lib/auth";
import { getSiteUrl } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { errorMessage, formToObject } from "@/lib/utils";
import { formValues, type FormState } from "./types";

/*
 * The sign-up flow (migration 84; packages/shared/src/onboarding.ts has its rules and words). The account is made on
 * /signup and its address confirmed with the code from the email; the steps after it are the pages under /welcome,
 * each saved here and each skippable, so every action that saves a step ends by opening the next one.
 */

const FIX_FIELDS = "Please fix the highlighted fields.";
/** Where the flow starts once the account exists, and where the confirmation email's link lands. */
const WELCOME_PATH = "/welcome";

function stepPath(step: WelcomeStep): string {
  return `${WELCOME_PATH}/${step}`;
}

/** After a step is saved: the next one, or Home after the last. */
function afterStep(step: WelcomeStep): string {
  const next = nextWelcomeStep(step);
  return next ? stepPath(next) : "/";
}

// -----------------------------------------------------------------------------
// The account, and its email code
// -----------------------------------------------------------------------------
/** The account step's state: errors like any form, and once the account is made, the address its code went to. */
export type SignUpState = {
  error?: string;
  success?: string;
  fieldErrors?: FieldErrors;
  values?: Record<string, string>;
  confirm?: { email: string };
} | null;

/**
 * Makes a student's or a professor's account from the role and account steps. Where the project confirms addresses,
 * the form goes on to ask for the emailed code; otherwise the account is signed in at once and the flow continues.
 */
export async function signUpMemberAction(_prev: SignUpState, formData: FormData): Promise<SignUpState> {
  const values = formValues(formData);
  delete values.password;
  const supabase = await createClient();
  const domains = await getAllowedEmailDomains(supabase).catch(() => [] as string[]);
  const parsed = createAccountSchema(domains).safeParse(formToObject(formData));
  if (!parsed.success) return { error: FIX_FIELDS, fieldErrors: flattenZodError(parsed.error).fieldErrors, values };
  let signedIn = false;
  try {
    const result = await signUpMember(supabase, parsed.data, `${getSiteUrl()}/auth/callback?next=${encodeURIComponent(WELCOME_PATH)}`);
    signedIn = result.status === "signed-in";
  } catch (error) {
    return { error: errorMessage(error), values };
  }
  if (signedIn) redirect(WELCOME_PATH);
  return { confirm: { email: parsed.data.email } };
}

/** Enters the code from the confirmation email: the address is confirmed, the person signed in, and the flow goes on. */
export async function confirmSignUpAction(_prev: SignUpState, formData: FormData): Promise<SignUpState> {
  const email = String(formData.get("email") ?? "");
  try {
    await confirmSignUp(await createClient(), email, String(formData.get("code") ?? ""));
  } catch (error) {
    return { confirm: { email }, error: errorMessage(error) };
  }
  redirect(WELCOME_PATH);
}

/** Sends the code again. Supabase limits how often; its refusal is said in words. */
export async function resendSignUpCodeAction(_prev: SignUpState, formData: FormData): Promise<SignUpState> {
  const email = String(formData.get("email") ?? "");
  try {
    await resendSignUpCode(await createClient(), email, `${getSiteUrl()}/auth/callback?next=${encodeURIComponent(WELCOME_PATH)}`);
  } catch (error) {
    return { confirm: { email }, error: errorMessage(error) };
  }
  return { confirm: { email }, success: SIGN_UP_CODE_AGAIN };
}

// -----------------------------------------------------------------------------
// The steps
// -----------------------------------------------------------------------------
/** Student or professor, for an account whose flow is still open (one made with Google carries no form). */
export async function setAcademicRoleAction(formData: FormData): Promise<void> {
  await requireUser(stepPath("academic"));
  const role = academicRoleOf(String(formData.get("role") ?? ""));
  // Refused once the flow is finished: the page then shows the role that is kept.
  await setAcademicRole(await createClient(), role).catch(() => undefined);
  revalidatePath(WELCOME_PATH, "layout");
  redirect(stepPath("academic"));
}

/** Studies: the major (a professor's department) and, for a student, the class year and the year they started. */
export async function saveAcademicAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser(stepPath("academic"));
  const supabase = await createClient();
  const parsed = academicSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { error: FIX_FIELDS, fieldErrors: flattenZodError(parsed.error).fieldErrors, values: formValues(formData) };
  const role = academicRoleOf(await getProfile(supabase, user.id).catch(() => null));
  const graduationYear = role === "professor" ? null : (parsed.data.graduationYear ?? null);
  const startYear = role === "professor" ? null : (parsed.data.startYear ?? null);
  const problem = academicProblem({ role, graduationYear, startYear });
  if (problem) return { error: problem, values: formValues(formData) };
  try {
    await updateProfileSettings(supabase, user.id, { program: parsed.data.program ?? null, graduationYear, startYear });
  } catch (error) {
    return { error: errorMessage(error), values: formValues(formData) };
  }
  revalidatePath("/", "layout");
  redirect(afterStep("academic"));
}

/** The picker's search in the caller's own university's catalog. Never fails the page: nothing found is an empty list. */
export async function searchCoursesAction(query: string): Promise<CatalogCourse[]> {
  await requireUser(stepPath("courses"));
  return searchCourseCatalog(await createClient(), String(query ?? ""), 12).catch(() => []);
}

/**
 * Adds a course to one of the terms the picker offers. From the catalog it carries the catalog's own code and title;
 * typed (a university with no catalog yet), the code is checked like any class's.
 */
export async function addCourseAction(input: { term: string; code: string; title?: string | null }): Promise<{ added?: ProfileClass; error?: string }> {
  const user = await requireUser(stepPath("courses"));
  const supabase = await createClient();
  const profile = await getProfile(supabase, user.id).catch(() => null);
  const terms = courseTerms(await getTermSystem(supabase, profile?.university_id));
  if (!terms.includes(input.term)) return { error: "Choose one of the terms offered." };
  const problem = classCodeProblem(String(input.code ?? ""));
  if (problem) return { error: problem };
  try {
    const added = await addProfileClass(supabase, user.id, { term: input.term, code: normalizeClassCode(input.code), title: input.title ? classTitleFromCatalog(input.title) : null });
    revalidatePath(`/profile/${user.id}`);
    return { added };
  } catch (error) {
    return { error: errorMessage(error, "Could not add that course.") };
  }
}

export async function removeCourseAction(id: string): Promise<{ error?: string }> {
  const user = await requireUser(stepPath("courses"));
  try {
    await removeProfileClass(await createClient(), String(id));
    revalidatePath(`/profile/${user.id}`);
    return {};
  } catch (error) {
    return { error: errorMessage(error, "Could not remove that course.") };
  }
}

/** Hometown and high school, each with its own switch: shown on the profile, or (the default) for suggestions only. */
export async function saveBackgroundAction(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser(stepPath("background"));
  const parsed = backgroundSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { error: FIX_FIELDS, fieldErrors: flattenZodError(parsed.error).fieldErrors, values: formValues(formData) };
  const fieldErrors: FieldErrors = {};
  const school = backgroundProblem("highSchool", parsed.data.highSchool ?? "");
  const town = backgroundProblem("hometown", parsed.data.hometown ?? "");
  if (school) fieldErrors.highSchool = [school];
  if (town) fieldErrors.hometown = [town];
  if (school || town) return { error: FIX_FIELDS, fieldErrors, values: formValues(formData) };
  try {
    await saveBackground(await createClient(), {
      highSchool: parsed.data.highSchool ?? null,
      hometown: parsed.data.hometown ?? null,
      highSchoolVisible: parsed.data.highSchoolVisible,
      hometownVisible: parsed.data.hometownVisible,
    });
  } catch (error) {
    return { error: errorMessage(error), values: formValues(formData) };
  }
  revalidatePath("/", "layout");
  redirect(afterStep("background"));
}

/** The profile step: a photo and a bio, both skippable. Only these two fields are written. */
export async function saveProfileStepAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser(stepPath("profile"));
  const bio = String(formData.get("bio") ?? "").trim();
  if (bio.length > 600) return { error: FIX_FIELDS, fieldErrors: { bio: ["Keep your bio to 600 characters."] }, values: formValues(formData) };
  const avatar = optionalUrl.safeParse(formData.get("avatarUrl") ?? "");
  if (!avatar.success) return { error: "That photo could not be used. Upload it again.", values: formValues(formData) };
  try {
    await updateProfileSettings(await createClient(), user.id, { bio: bio || null, avatarUrl: avatar.data ?? null });
  } catch (error) {
    return { error: errorMessage(error), values: formValues(formData) };
  }
  revalidatePath("/", "layout");
  redirect(afterStep("profile"));
}

/** The end of the flow, and "Finish later" on any step: Home opens from here on, and the prompt asks for what was skipped. */
export async function finishOnboardingAction(): Promise<void> {
  await requireUser(WELCOME_PATH);
  await finishOnboarding(await createClient());
  revalidatePath("/", "layout");
  redirect("/");
}
