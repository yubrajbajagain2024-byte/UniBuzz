"use server";

import { revalidatePath } from "next/cache";
import {
  acceptOwnershipTransfer,
  approveOrganizationAccountPassword,
  approveOwnershipTransfer,
  cancelOwnershipTransfer,
  confirmEmailChange,
  confirmOwnershipTransferCode,
  confirmPasswordAgain,
  contactEmailIsStale,
  flattenZodError,
  getOrganizationAccount,
  organizationAccountApproveMessage,
  organizationAccountCodeMessage,
  organizationDetailsSchema,
  ownershipTransferMessage,
  requestEmailChange,
  requestOrganizationAccountCode,
  requestOwnershipTransferCode,
  respondToOrganizationOwnership,
  saveOrganizationAccount,
  setOrganizationAccountOwner,
  startOwnershipTransfer,
  universityIdForEmail,
  withdrawOrganizationHandover,
  type FieldErrors,
  type OwnershipTransferResult,
} from "@apartment-book/shared";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { errorMessage, formToObject } from "@/lib/utils";

export type OrganizationFormState = { error?: string; success?: string; fieldErrors?: FieldErrors; values?: Record<string, string> } | null;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The hours editor sends JSON in one field: "" or nothing leaves the hours as they are, "null" takes them off. */
function hoursFrom(raw: FormDataEntryValue | null): unknown {
  if (raw === null || raw === "") return undefined;
  if (raw === "null") return null;
  try {
    return JSON.parse(String(raw));
  } catch {
    return raw;
  }
}

/**
 * An organization account saves its details (migration 82): its first save makes the organization when the sign-up
 * could not. The database checks them again and keeps what is not the account's to set (verified, its owner).
 */
export async function saveOrganizationDetailsAction(_prev: OrganizationFormState, formData: FormData): Promise<OrganizationFormState> {
  const values: Record<string, string> = {};
  for (const key of ["name", "kind", "universityId", "description", "website", "contactEmail", "phone", "address", "services"]) values[key] = String(formData.get(key) ?? "");
  if (!(await getCurrentUser())) return { error: "Log in again to save your details.", values };
  const parsed = organizationDetailsSchema.safeParse({ ...formToObject(formData), hours: hoursFrom(formData.get("hours")) });
  if (!parsed.success) {
    return { error: "Please fix the highlighted fields.", fieldErrors: flattenZodError(parsed.error).fieldErrors, values };
  }
  try {
    // Every field of the form is sent, so an emptied one is cleared: the keys are all present for the query.
    await saveOrganizationAccount(await createClient(), {
      name: parsed.data.name,
      kind: parsed.data.kind,
      description: parsed.data.description,
      website: parsed.data.website,
      avatarUrl: parsed.data.avatarUrl,
      contactEmail: parsed.data.contactEmail,
      phone: parsed.data.phone,
      address: parsed.data.address,
      services: parsed.data.services ?? [],
      hours: parsed.data.hours,
      universityId: parsed.data.universityId,
    });
  } catch (error) {
    return { error: errorMessage(error), values };
  }
  revalidatePath("/organization");
  revalidatePath("/profile/me");
  return { success: "Saved." };
}

/** The account names the verified student or staff member who answers for it; they are told and asked to accept. */
export async function setOrganizationOwnerAction(_prev: OrganizationFormState, formData: FormData): Promise<OrganizationFormState> {
  const username = String(formData.get("owner") ?? "").trim().replace(/^@+/, "");
  const values = { owner: username };
  if (username.length < 2) return { error: "Enter the owner's UniBuzz username.", values };
  if (!(await getCurrentUser())) return { error: "Log in again to name an owner.", values };
  try {
    await setOrganizationAccountOwner(await createClient(), username);
  } catch (error) {
    return { error: errorMessage(error), values };
  }
  revalidatePath("/organization");
  return { success: `We asked @${username} to accept.` };
}

/**
 * A verified organization asks to change its owner (migration 89). The owner stays who it was until three
 * confirmations are done, in order: the owner in place approves with their password (UniBuzz staff only for an owner
 * who cannot), the organization confirms a code emailed to its sign-in address, and the person named accepts.
 */
export async function handOverOrganizationAction(_prev: OrganizationFormState, formData: FormData): Promise<OrganizationFormState> {
  const username = String(formData.get("owner") ?? "").trim().replace(/^@+/, "");
  const values = { owner: username };
  if (username.length < 2) return { error: "Enter their UniBuzz username.", values };
  if (!(await getCurrentUser())) return { error: "Log in again to change the owner.", values };
  try {
    await setOrganizationAccountOwner(await createClient(), username);
  } catch (error) {
    return { error: errorMessage(error), values };
  }
  revalidatePath("/organization");
  return { success: "Asked. Nothing changes until all three steps below are done." };
}

/** What a step of a change of owner answered, in words: `ok` is false when what was asked did not happen. */
export type TransferActionResult = { ok: boolean; message: string };

const answered = (result: OwnershipTransferResult): TransferActionResult => {
  const said = ownershipTransferMessage(result);
  return { ok: said.ok, message: said.text };
};
const refused = (error: unknown): TransferActionResult => ({ ok: false, message: errorMessage(error) });

/** Step 2, asking: the organization account has a code emailed to its sign-in address (counted by the database first). */
export async function sendTransferCodeAction(): Promise<TransferActionResult> {
  if (!(await getCurrentUser())) return { ok: false, message: "Log in again." };
  try {
    const result = await requestOwnershipTransferCode(await createClient());
    revalidatePath("/organization");
    return answered(result);
  } catch (error) {
    revalidatePath("/organization");
    return refused(error);
  }
}

/** Step 2, answering: the organization account types the code. The database counts a wrong one, and ends the request at the fifth. */
export async function confirmTransferCodeAction(code: string): Promise<TransferActionResult> {
  if (!(await getCurrentUser())) return { ok: false, message: "Log in again." };
  const typed = String(code ?? "").replace(/\s+/g, "");
  if (!/^\d{6,10}$/.test(typed)) return { ok: false, message: "Enter the code from the email: digits only." };
  try {
    const result = await confirmOwnershipTransferCode(await createClient(), typed);
    revalidatePath("/organization");
    return answered(result);
  } catch (error) {
    return refused(error);
  }
}

/**
 * Step 1: the owner in place approves, with their password typed again. The password signs this session in again
 * first, which is what the database reads; a wrong one changes nothing.
 */
export async function approveOwnershipTransferAction(organizationId: string, password: string): Promise<TransferActionResult> {
  if (!(await getCurrentUser())) return { ok: false, message: "Log in to answer." };
  if (!UUID.test(organizationId)) return { ok: false, message: "That organization is not available." };
  try {
    const supabase = await createClient();
    await confirmPasswordAgain(supabase, String(password ?? ""));
    const result = await approveOwnershipTransfer(supabase, organizationId);
    revalidatePath(`/organizations/${organizationId}`);
    return answered(result);
  } catch (error) {
    return refused(error);
  }
}

/** The owner asks from their own account, with their password typed again: the request, and their approval of it. */
export async function startOwnershipTransferAction(organizationId: string, username: string, password: string): Promise<TransferActionResult> {
  if (!(await getCurrentUser())) return { ok: false, message: "Log in to change the owner." };
  if (!UUID.test(organizationId)) return { ok: false, message: "That organization is not available." };
  const name = String(username ?? "").trim().replace(/^@+/, "");
  if (name.length < 2) return { ok: false, message: "Enter their UniBuzz username." };
  try {
    const supabase = await createClient();
    await confirmPasswordAgain(supabase, String(password ?? ""));
    const result = await startOwnershipTransfer(supabase, organizationId, name);
    revalidatePath(`/organizations/${organizationId}`);
    return answered(result);
  } catch (error) {
    return refused(error);
  }
}

/** Step 3: the person asked accepts, and the organization changes hands. */
export async function acceptOwnershipTransferAction(organizationId: string): Promise<TransferActionResult> {
  if (!(await getCurrentUser())) return { ok: false, message: "Log in to answer." };
  if (!UUID.test(organizationId)) return { ok: false, message: "That organization is not available." };
  try {
    const result = await acceptOwnershipTransfer(await createClient(), organizationId);
    revalidatePath(`/organizations/${organizationId}`);
    revalidatePath("/events");
    return answered(result);
  } catch (error) {
    return refused(error);
  }
}

/** The owner in place or the person asked cancels a request that has not happened. */
export async function cancelOwnershipTransferAction(organizationId: string): Promise<TransferActionResult> {
  if (!(await getCurrentUser())) return { ok: false, message: "Log in to answer." };
  if (!UUID.test(organizationId)) return { ok: false, message: "That organization is not available." };
  try {
    const result = await cancelOwnershipTransfer(await createClient(), organizationId);
    revalidatePath(`/organizations/${organizationId}`);
    return answered(result);
  } catch (error) {
    return refused(error);
  }
}

export type AccountCodeActionResult = TransferActionResult & { code?: string; open?: boolean };

/**
 * A closed organization account (its owner changed, or its password did since) asks for the code its owner approves
 * the password with. The password signs this session in again first, which is what the database reads; a wrong one
 * changes nothing. `open` says the session is the account again, so the page is read anew.
 */
export async function organizationAccountCodeAction(password: string): Promise<AccountCodeActionResult> {
  if (!(await getCurrentUser())) return { ok: false, message: "Log in again." };
  try {
    const result = await requestOrganizationAccountCode(await createClient(), String(password ?? ""));
    revalidatePath("/organization");
    const said = organizationAccountCodeMessage(result);
    return { ok: said.ok, message: said.text, code: result.status === "code" ? result.code : undefined, open: result.status === "open" };
  } catch (error) {
    return refused(error);
  }
}

/** The owner approves the organization account's password from their own account: its code, and their own password typed again. */
export async function approveOrganizationAccountAction(organizationId: string, code: string, password: string): Promise<TransferActionResult> {
  if (!(await getCurrentUser())) return { ok: false, message: "Log in to open the account." };
  if (!UUID.test(organizationId)) return { ok: false, message: "That organization is not available." };
  const typed = String(code ?? "").replace(/\s+/g, "");
  if (!/^\d{8}$/.test(typed)) return { ok: false, message: "Enter the eight digits the organization's account shows." };
  try {
    const result = await approveOrganizationAccountPassword(await createClient(), organizationId, typed, String(password ?? ""));
    revalidatePath(`/organizations/${organizationId}`);
    const said = organizationAccountApproveMessage(result);
    return { ok: said.ok, message: said.text };
  } catch (error) {
    return refused(error);
  }
}

/** The account cancels a change of owner that has not happened yet. */
export async function withdrawOrganizationHandoverAction(): Promise<{ error?: string }> {
  if (!(await getCurrentUser())) return { error: "Log in again." };
  try {
    await withdrawOrganizationHandover(await createClient());
  } catch (error) {
    return { error: errorMessage(error) };
  }
  revalidatePath("/organization");
  return {};
}

export type OrganizationEmailState = { error?: string; success?: string; values?: Record<string, string> } | null;

/**
 * The account asks to be registered with its university's address (which opens Orbit to it). Supabase Auth emails a
 * code to the new address, and where the project asks both sides, another to the current one; nothing changes until
 * the code is entered (confirmOrganizationEmailAction). Only an address at the organization's own campus is taken:
 * that is the address that proves the campus, as a student's does.
 */
export async function requestOrganizationEmailAction(_prev: OrganizationEmailState, formData: FormData): Promise<OrganizationEmailState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const values = { email };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Enter the new email address.", values };
  const user = await getCurrentUser();
  if (!user) return { error: "Log in again to change the email.", values };
  if (email === user.email?.toLowerCase()) return { error: "That is the address you are registered with.", values };
  try {
    const supabase = await createClient();
    const account = await getOrganizationAccount(supabase);
    if (!account?.organization) return { error: "Finish your organization's details first.", values };
    if ((await universityIdForEmail(supabase, email)) !== account.organization.university_id) {
      return { error: "Use an address at your own university's domain.", values };
    }
    await requestEmailChange(supabase, email);
  } catch (error) {
    return { error: errorMessage(error), values };
  }
  revalidatePath("/organization");
  return { success: `We sent a code to ${email}. Enter it below.` };
}

/** Enters a code from the change's emails; the new address is in force once every code asked for was entered. */
export async function confirmOrganizationEmailAction(_prev: OrganizationEmailState, formData: FormData): Promise<OrganizationEmailState> {
  const address = String(formData.get("address") ?? "").trim().toLowerCase();
  const code = String(formData.get("code") ?? "").trim();
  const values = { address };
  if (!address || !code) return { error: "Enter the code from the email.", values };
  const before = await getCurrentUser();
  if (!before) return { error: "Log in again to confirm the email.", values };
  try {
    const supabase = await createClient();
    const state = await confirmEmailChange(supabase, address, code);
    revalidatePath("/organization");
    revalidatePath("/");
    if (state.pending) {
      const other = address === state.pending.toLowerCase() ? state.email : state.pending;
      return { success: `One more step: enter the code we sent to ${other}.`, values: { address: other ?? "" } };
    }
    // The profile's contact email is a field of its own and does not follow: when it still shows the address the
    // account has just stopped signing in with, the form offers the new one in its place.
    const contact = (await getOrganizationAccount(supabase).catch(() => null))?.organization?.contact_email ?? null;
    const success = `Your organization now signs in with ${state.email}.`;
    return contactEmailIsStale(contact, before.email, state.email) ? { success, values: { staleContact: contact ?? "" } } : { success };
  } catch (error) {
    return { error: errorMessage(error), values };
  }
}

/**
 * Shows the sign-in email on the profile as its contact email: offered after the sign-in email changed and the
 * profile was left showing the old one. Only that one field changes.
 */
export async function showSignInEmailOnProfileAction(): Promise<{ success?: string; error?: string }> {
  const user = await getCurrentUser();
  if (!user?.email) return { error: "Log in again to change the contact email." };
  try {
    await saveOrganizationAccount(await createClient(), { contactEmail: user.email });
  } catch (error) {
    return { error: errorMessage(error) };
  }
  revalidatePath("/organization");
  revalidatePath("/profile/me");
  return { success: `Your profile now shows ${user.email}.` };
}

/** The person an organization named as its owner accepts, declines, or later steps down. */
export async function respondOrganizationOwnershipAction(organizationId: string, accept: boolean): Promise<{ status?: string; error?: string }> {
  if (!(await getCurrentUser())) return { error: "Log in to answer." };
  if (!UUID.test(organizationId)) return { error: "That organization is not available." };
  try {
    const status = await respondToOrganizationOwnership(await createClient(), organizationId, accept);
    revalidatePath(`/organizations/${organizationId}`);
    revalidatePath("/events");
    return { status };
  } catch (error) {
    return { error: errorMessage(error) };
  }
}
