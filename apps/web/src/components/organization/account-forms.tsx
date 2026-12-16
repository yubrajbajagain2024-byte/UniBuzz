"use client";

import { useActionState } from "react";
import {
  ORGANIZATION_ADDRESS_MAX,
  ORGANIZATION_DESCRIPTION_MAX,
  ORGANIZATION_KINDS,
  ORGANIZATION_NAME_MAX,
  ORGANIZATION_PHONE_MAX,
  type BusinessHours,
  type Organization,
  type OrganizationSignUpDraft,
} from "@apartment-book/shared";
import { saveOrganizationDetailsAction, setOrganizationOwnerAction } from "@/lib/actions/organization";
import { AvatarUploader } from "@/components/common/avatar-uploader";
import { HoursEditor } from "@/components/business/hours-editor";
import { Button } from "@/components/ui/button";
import { Field, FormMessage } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";

/**
 * What an organization says about itself. Before its organization exists the form starts from what the sign-up typed
 * and asks for the campus; once staff verified it, its name and type are theirs to change, so they are shown, not edited.
 */
export function OrganizationDetailsForm({
  userId,
  organization,
  draft,
  campuses,
  hours,
}: {
  userId: string;
  organization: Organization | null;
  draft: OrganizationSignUpDraft | null;
  campuses: { id: string; name: string }[];
  hours: BusinessHours | null;
}) {
  const [state, action, pending] = useActionState(saveOrganizationDetailsAction, null);
  const err = state?.fieldErrors;
  const first = (key: string, saved: string | null | undefined, typed?: string | null) => state?.values?.[key] ?? saved ?? typed ?? "";
  const locked = organization?.verified === true;
  const name = first("name", organization?.name, draft?.name);
  const kind = first("kind", organization?.kind, draft?.kind) || "organization";
  const services = state?.values?.services ?? (organization ? organization.services : (draft?.services ?? [])).join("\n");

  return (
    <form action={action} className="flex flex-col gap-4" data-testid="organization-details">
      <section className="flex flex-col gap-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-200">
        <h2 className="text-lg font-semibold">Organization details</h2>
        <FormMessage error={state?.error} success={state?.success} />
        <AvatarUploader name="avatarUrl" userId={userId} initialUrl={organization?.avatar_url ?? null} displayName={name || "Organization"} />
        {locked ? (
          <>
            <input type="hidden" name="name" value={name} />
            <input type="hidden" name="kind" value={kind} />
            <p className="text-sm text-gray-600">
              <span className="font-semibold text-gray-900">{name}</span> is verified: UniBuzz staff change its name and type.
            </p>
          </>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Organization name" htmlFor="name" error={err?.name} required>
              <Input id="name" name="name" required minLength={2} maxLength={ORGANIZATION_NAME_MAX} defaultValue={name} />
            </Field>
            <Field label="Type" htmlFor="kind" error={err?.kind} required>
              <Select id="kind" name="kind" required defaultValue={kind}>
                {ORGANIZATION_KINDS.map((k) => (
                  <option key={k.value} value={k.value}>
                    {k.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        )}
        {organization ? null : (
          <Field label="Campus" htmlFor="universityId" error={err?.universityId} required>
            <Select id="universityId" name="universityId" required defaultValue={state?.values?.universityId ?? draft?.university_id ?? (campuses.length === 1 ? campuses[0]!.id : "")}>
              {campuses.length === 1 ? null : <option value="">Choose a campus</option>}
              {campuses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="About" htmlFor="description" error={err?.description}>
          <Textarea id="description" name="description" rows={4} maxLength={ORGANIZATION_DESCRIPTION_MAX} defaultValue={first("description", organization?.description, draft?.about)} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Website" htmlFor="website" error={err?.website} hint="Starting with https://">
            <Input id="website" name="website" type="url" inputMode="url" placeholder="https://" defaultValue={first("website", organization?.website, draft?.website)} />
          </Field>
          <Field label="Contact email" htmlFor="contactEmail" error={err?.contactEmail} hint="Shown on your profile. Leave empty to show none.">
            <Input id="contactEmail" name="contactEmail" type="email" defaultValue={first("contactEmail", organization?.contact_email)} />
          </Field>
          <Field label="Phone" htmlFor="phone" error={err?.phone}>
            <Input id="phone" name="phone" type="tel" maxLength={ORGANIZATION_PHONE_MAX} defaultValue={first("phone", organization?.phone, draft?.phone)} />
          </Field>
          <Field label="Location" htmlFor="address" error={err?.address} hint="A building, room or address.">
            <Input id="address" name="address" maxLength={ORGANIZATION_ADDRESS_MAX} defaultValue={first("address", organization?.address, draft?.address)} />
          </Field>
        </div>
        <Field label="Services (optional)" htmlFor="services" error={err?.services} hint="One a line: what students can come to you for.">
          <Textarea id="services" name="services" rows={4} className="min-h-20" defaultValue={services} />
        </Field>
      </section>

      {/* The hours editor is the business portal's, drawn in the portal's own colours: its surface is set here. */}
      <div data-surface="business" className="rounded-[22px] !bg-transparent">
        <HoursEditor initial={hours} error={err?.hours} />
      </div>

      <div className="flex justify-end">
        <Button type="submit" size="lg" loading={pending}>
          Save details
        </Button>
      </div>
    </form>
  );
}

/** Naming the person who answers for the account: possible until staff verified the organization. */
export function OrganizationOwnerForm({ current, status }: { current: string | null; status: string }) {
  const [state, action, pending] = useActionState(setOrganizationOwnerAction, null);
  return (
    <form action={action} className="flex flex-col gap-3 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-200" data-testid="organization-owner">
      <h2 className="text-lg font-semibold">Account owner</h2>
      <p className="text-sm text-gray-600">A verified student or staff member with a UniBuzz account. Their name is shown on your profile and on every event you post.</p>
      <FormMessage error={state?.error} success={state?.success} />
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Owner's UniBuzz username" htmlFor="owner" className="min-w-0 flex-1">
          <Input id="owner" name="owner" required autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="@username" defaultValue={state?.values?.owner ?? (status === "declined" ? "" : (current ?? ""))} />
        </Field>
        <Button type="submit" loading={pending}>
          {current && status !== "declined" ? "Change owner" : "Ask them"}
        </Button>
      </div>
    </form>
  );
}
