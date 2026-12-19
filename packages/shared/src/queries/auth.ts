import type { Client } from "../types/models";
import { authErrorMessage, CODE_REFUSED, PASSWORD_AGAIN_REFUSED, RESET_LINK_EXPIRED, type RecoveryLanding } from "../auth";

/*
 * Password recovery through Supabase Auth (see ../auth.ts for how the pieces fit). Every error comes back in the
 * person's words (authErrorMessage), never as Supabase's own.
 */

/**
 * Asks Supabase to email a recovery link that lands on `redirectTo` (resetPasswordUrl). Supabase answers the same for
 * an unknown email as for a known one, so nothing here learns whether an account exists. The client must use the
 * implicit flow (the app's does; the website makes one for this call), or the link works only in the browser that asked.
 */
export async function requestPasswordReset(supabase: Client, email: string, redirectTo: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
  if (error) throw new Error(authErrorMessage(error.message));
}

/** Enters the session a recovery link carried, so the new password can be set. A refused session means the link is stale. */
export async function enterRecoverySession(supabase: Client, landing: Extract<RecoveryLanding, { kind: "session" }>): Promise<void> {
  const { error } = await supabase.auth.setSession({ access_token: landing.accessToken, refresh_token: landing.refreshToken });
  if (error) throw new Error(RESET_LINK_EXPIRED);
}

/** Sets the signed-in person's password (after a recovery link, or from Settings). Supabase refuses the old one again. */
export async function setNewPassword(supabase: Client, password: string): Promise<void> {
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw new Error(authErrorMessage(error.message));
}

/**
 * The signed-in person types their password again, before something that must be theirs to do (approving a change of
 * an organization's owner: migration 89). It signs in again with the account's own address, so the new session's
 * token says the password was given just now, which is what the database reads. A wrong password changes nothing: the
 * session in place stays.
 */
export async function confirmPasswordAgain(supabase: Client, password: string): Promise<void> {
  const { data, error } = await supabase.auth.getUser();
  const email = data.user?.email;
  if (error || !email) throw new Error("Log in again to continue.");
  if (!password) throw new Error(PASSWORD_AGAIN_REFUSED);
  const signedIn = await supabase.auth.signInWithPassword({ email, password });
  if (signedIn.error) {
    throw new Error(signedIn.error.code === "invalid_credentials" || /invalid login credentials/i.test(signedIn.error.message) ? PASSWORD_AGAIN_REFUSED : authErrorMessage(signedIn.error.message));
  }
}

/*
 * Changing the address an account is registered with (an organization moving to its university's address, which
 * opens Orbit to it: migration 82). Supabase Auth emails a code to the new address and, where the project asks both
 * sides to agree ("secure email change"), another to the current one; auth.users.email changes only once every code
 * asked for was entered. The email's template must print the code ({{ .Token }}):
 * docs/technical-reference.md, "Organization accounts".
 */

/** Where a change of address stands: the address in force, and the new one while a code is still owed. */
export type EmailChangeState = { email: string | null; pending: string | null };

async function emailChangeState(supabase: Client): Promise<EmailChangeState> {
  const { data, error } = await supabase.auth.getUser();
  if (error) throw new Error(authErrorMessage(error.message));
  return { email: data.user?.email ?? null, pending: data.user?.new_email ?? null };
}

/**
 * Asks for the change: Supabase sends the code(s). Nothing changes until confirmEmailChange. The apps offer an
 * organization an address at its own campus's domain only, and check first; the database itself refuses one change,
 * a university address back to another kind (organization_email_guard(), migration 82). How Supabase Auth words
 * that refusal has not been seen on a real project: the apps never ask for it.
 */
export async function requestEmailChange(supabase: Client, email: string): Promise<EmailChangeState> {
  const { error } = await supabase.auth.updateUser({ email: email.trim().toLowerCase() });
  if (error) throw new Error(authErrorMessage(error.message));
  return emailChangeState(supabase);
}

/**
 * Enters the code sent to `address` (the new address, or the current one when the project asks both). Returns where
 * the change stands: `pending` null means the new address is in force; still set, the other address's code is owed.
 */
export async function confirmEmailChange(supabase: Client, address: string, code: string): Promise<EmailChangeState> {
  const token = code.replace(/\s+/g, "");
  if (!/^\d{6,10}$/.test(token)) throw new Error(CODE_REFUSED);
  const { error } = await supabase.auth.verifyOtp({ email: address.trim().toLowerCase(), token, type: "email_change" });
  if (error) throw new Error(/expired|invalid/i.test(error.message) ? CODE_REFUSED : authErrorMessage(error.message));
  // The session Supabase answers with carries the new address; refresh so the next read and the JWT agree.
  await supabase.auth.refreshSession().catch(() => undefined);
  return emailChangeState(supabase);
}

/** Where a change stands now (after a reload, to offer the code field again). */
export async function getEmailChangeState(supabase: Client): Promise<EmailChangeState> {
  return emailChangeState(supabase);
}
