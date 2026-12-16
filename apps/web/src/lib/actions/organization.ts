"use server";

import { revalidatePath } from "next/cache";
import { flattenZodError, organizationDetailsSchema, respondToOrganizationOwnership, saveOrganizationAccount, setOrganizationAccountOwner, type FieldErrors } from "@apartment-book/shared";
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

/** The person an organization named accepts, declines, or later steps down. */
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
