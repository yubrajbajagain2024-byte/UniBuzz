"use server";

import { revalidatePath } from "next/cache";
import {
  confirmEmailChange,
  contactEmailIsStale,
  flattenZodError,
  getOrganizationAccount,
  organizationDetailsSchema,
  requestEmailChange,
  respondToOrganizationHandover,
  respondToOrganizationOwnership,
  saveOrganizationAccount,
  setOrganizationAccountOwner,
  universityIdForEmail,
  withdrawOrganizationHandover,
  type FieldErrors,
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
 * A verified organization hands its account to someone else: the person named and the owner in place are both asked,
 * and the owner stays who it was until both agreed (UniBuzz staff agree for an owner who cannot be reached).
 */
export async function handOverOrganizationAction(_prev: OrganizationFormState, formData: FormData): Promise<OrganizationFormState> {
  const username = String(formData.get("owner") ?? "").trim().replace(/^@+/, "");
  const values = { owner: username };
  if (username.length < 2) return { error: "Enter their UniBuzz username.", values };
  if (!(await getCurrentUser())) return { error: "Log in again to hand the account over.", values };
  try {
    await setOrganizationAccountOwner(await createClient(), username);
  } catch (error) {
    return { error: errorMessage(error), values };
  }
  revalidatePath("/organization");
  return { success: `We asked @${username} and your owner. Nothing changes until both have agreed.` };
}

/** The account takes back a hand-over that has not happened yet. */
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

/** One of a hand-over's two people (the person asked, or the owner in place) accepts or declines. */
export async function respondOrganizationHandoverAction(organizationId: string, accept: boolean): Promise<{ status?: string; error?: string }> {
  if (!(await getCurrentUser())) return { error: "Log in to answer." };
  if (!UUID.test(organizationId)) return { error: "That organization is not available." };
  try {
    const status = await respondToOrganizationHandover(await createClient(), organizationId, accept);
    revalidatePath(`/organizations/${organizationId}`);
    revalidatePath("/events");
    return { status };
  } catch (error) {
    return { error: errorMessage(error) };
  }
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
