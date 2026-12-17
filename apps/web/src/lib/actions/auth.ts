"use server";

import { redirect } from "next/navigation";
import { authErrorMessage, createSignUpSchema, flattenZodError, getAllowedEmailDomains, newPasswordSchema, organizationSignUpMetadata, organizationSignUpSchema, PASSWORD_CHANGED, requestPasswordReset, RESET_REQUESTED, resetPasswordUrl, resetRequestSchema, setNewPassword, signInSchema, type FieldErrors } from "@apartment-book/shared";
import { getSiteUrl } from "@/lib/env";
import { createRecoveryClient } from "@/lib/supabase/recovery";
import { createClient } from "@/lib/supabase/server";
import { errorMessage, formToObject, safeNextPath } from "@/lib/utils";

export type AuthState = {
  error?: string;
  success?: string;
  fieldErrors?: FieldErrors;
  values?: Record<string, string>;
} | null;

function stringValues(formData: FormData, keys: string[]): Record<string, string> {
  const values: Record<string, string> = {};
  for (const key of keys) values[key] = String(formData.get(key) ?? "");
  return values;
}

/**
 * Supabase Auth's answers in the person's words: "Database error saving new user" is what it returns when the email
 * domain trigger rejects a sign-up; the rest (a wrong password, an unconfirmed email, a rate limit) is authErrorMessage's.
 */
export async function friendlyAuthError(message: string): Promise<string> {
  if (/database error saving new user/i.test(message)) {
    return "Only verified university email addresses can join. Please use your @txstate.edu email.";
  }
  return authErrorMessage(message);
}

export async function signUpAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const values = stringValues(formData, ["fullName", "email"]);
  const supabase = await createClient();
  const domains = await getAllowedEmailDomains(supabase).catch(() => [] as string[]);
  const parsed = createSignUpSchema(domains).safeParse(formToObject(formData));
  if (!parsed.success) {
    return { error: "Please fix the highlighted fields.", fieldErrors: flattenZodError(parsed.error).fieldErrors, values };
  }
  const next = safeNextPath(String(formData.get("next") ?? ""), "/settings/profile?welcome=1");
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { full_name: parsed.data.fullName },
      emailRedirectTo: `${getSiteUrl()}/auth/callback?next=${encodeURIComponent(next)}`,
    },
  });

  if (error) return { error: await friendlyAuthError(error.message), values };

  // When email confirmation is on, Supabase returns a user with no identities
  // for an address that is already registered.
  if (data.user && data.user.identities && data.user.identities.length === 0) {
    return { error: "An account with this email already exists. Try logging in instead.", values };
  }

  if (data.session) redirect(next);

  return {
    success: `We sent a confirmation link to ${parsed.data.email}. Open it to activate your account.`,
  };
}

/**
 * The organization sign-up (migration 82). Any address is taken: the form's values travel as the account's metadata,
 * from which the database makes the organization and notes the owner it named. Nobody is told until the address is
 * confirmed and the account signs in, so a sign-up with someone else's address invites no one.
 */
export async function signUpOrganizationAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const values = stringValues(formData, ["name", "kind", "universityId", "email", "owner", "website", "phone", "address", "description", "services"]);
  const parsed = organizationSignUpSchema.safeParse(formToObject(formData));
  if (!parsed.success) {
    return { error: "Please fix the highlighted fields.", fieldErrors: flattenZodError(parsed.error).fieldErrors, values };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: organizationSignUpMetadata(parsed.data),
      emailRedirectTo: `${getSiteUrl()}/auth/callback?next=${encodeURIComponent("/organization")}`,
    },
  });
  if (error) return { error: authErrorMessage(error.message), values };
  if (data.user && data.user.identities && data.user.identities.length === 0) {
    return { error: "An account with this email already exists. Try logging in instead.", values };
  }
  if (data.session) redirect("/organization");
  return { success: `We sent a confirmation link to ${parsed.data.email}. Open it to activate your organization's account.` };
}

export async function signInAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const values = stringValues(formData, ["email"]);
  const parsed = signInSchema.safeParse(formToObject(formData));
  if (!parsed.success) {
    return { error: "Please fix the highlighted fields.", fieldErrors: flattenZodError(parsed.error).fieldErrors, values };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });
  if (error) return { error: authErrorMessage(error.message), values };

  redirect(safeNextPath(String(formData.get("next") ?? "")));
}

/**
 * "Forgot password?": asks Supabase for a recovery email whose link lands on /reset-password (the implicit flow, so the
 * link opens in any browser: lib/supabase/recovery.ts). The reply never says whether an account exists.
 */
export async function requestPasswordResetAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const values = stringValues(formData, ["email"]);
  const parsed = resetRequestSchema.safeParse(formToObject(formData));
  if (!parsed.success) {
    return { error: "Please fix the highlighted fields.", fieldErrors: flattenZodError(parsed.error).fieldErrors, values };
  }
  try {
    await requestPasswordReset(createRecoveryClient(), parsed.data.email, resetPasswordUrl(getSiteUrl()));
  } catch (error) {
    return { error: errorMessage(error), values };
  }
  return { success: RESET_REQUESTED };
}

/** "Choose a new password", in the session a recovery link entered (or the signed-in person's own). */
export async function updatePasswordAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = newPasswordSchema.safeParse(formToObject(formData));
  if (!parsed.success) {
    return { error: "Please fix the highlighted fields.", fieldErrors: flattenZodError(parsed.error).fieldErrors };
  }
  try {
    await setNewPassword(await createClient(), parsed.data.password);
  } catch (error) {
    return { error: errorMessage(error) };
  }
  return { success: PASSWORD_CHANGED };
}

export async function signInWithGoogleAction(formData: FormData): Promise<void> {
  const next = safeNextPath(String(formData.get("next") ?? ""));
  const supabase = await createClient();
  const domains = await getAllowedEmailDomains(supabase).catch(() => [] as string[]);
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${getSiteUrl()}/auth/callback?next=${encodeURIComponent(next)}`,
      // Ask Google to show only accounts from the university domain.
      queryParams: domains.length === 1 ? { hd: domains[0] } : undefined,
    },
  });
  if (error || !data.url) {
    redirect(`/login?error=${encodeURIComponent(errorMessage(error, "Google sign-in is not available."))}`);
  }
  redirect(data.url);
}

export async function signOutAction(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
