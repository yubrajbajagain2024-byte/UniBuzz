"use client";

import { useActionState } from "react";
import Link from "next/link";
import { ORGANIZATION_ADDRESS_MAX, ORGANIZATION_DESCRIPTION_MAX, ORGANIZATION_KINDS, ORGANIZATION_NAME_MAX, ORGANIZATION_PHONE_MAX } from "@apartment-book/shared";
import { signUpOrganizationAction } from "@/lib/actions/auth";
import { Button } from "@/components/ui/button";
import { Field, FormMessage } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";

/**
 * The organization sign-up (migration 82): what the organization is, how to reach it, and the UniBuzz username of the
 * verified student or staff member who answers for it. That person is asked once the email address is confirmed and
 * the account signs in; UniBuzz staff approve the organization after they accept. Hours are added after signing in.
 */
export function OrganizationSignupForm({ campuses }: { campuses: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(signUpOrganizationAction, null);
  const value = (key: string) => state?.values?.[key] ?? "";
  const err = state?.fieldErrors;

  if (state?.success) {
    return (
      <div className="flex flex-col gap-4">
        <FormMessage success={state.success} />
        <p className="text-sm text-gray-600">After you confirm the address and log in, we ask the owner you named to accept. UniBuzz staff then review your organization, and your account opens when they approve it.</p>
        <p className="text-center text-sm text-gray-600">
          Already confirmed?{" "}
          <Link href="/login?next=%2Forganization" className="font-semibold text-brand-600 hover:underline">
            Log in
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <form action={action} className="flex flex-col gap-4" data-testid="organization-signup">
        <FormMessage error={state?.error} />
        <Field label="Organization name" htmlFor="name" error={err?.name} required>
          <Input id="name" name="name" required minLength={2} maxLength={ORGANIZATION_NAME_MAX} autoComplete="organization" defaultValue={value("name")} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Type" htmlFor="kind" error={err?.kind} required>
            <Select id="kind" name="kind" required defaultValue={value("kind") || "organization"}>
              {ORGANIZATION_KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Campus" htmlFor="universityId" error={err?.universityId} required>
            <Select id="universityId" name="universityId" required defaultValue={value("universityId") || (campuses.length === 1 ? campuses[0]!.id : "")}>
              {campuses.length === 1 ? null : <option value="">Choose a campus</option>}
              {campuses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Official email" htmlFor="email" error={err?.email} hint="The address the organization signs in with. Any address works, Gmail and Outlook included." required>
          <Input id="email" name="email" type="email" autoComplete="email" required defaultValue={value("email")} />
        </Field>
        <Field label="Password" htmlFor="password" error={err?.password} hint="At least 8 characters." required>
          <PasswordInput id="password" name="password" autoComplete="new-password" required minLength={8} />
        </Field>
        <Field label="Account owner's UniBuzz username" htmlFor="owner" error={err?.owner} hint="A verified student or staff member who already has a UniBuzz account. They are asked to accept, and are shown on your profile and events." required>
          <Input id="owner" name="owner" required autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="@username" defaultValue={value("owner")} />
        </Field>
        <Field label="Website" htmlFor="website" error={err?.website} hint="Starting with https://">
          <Input id="website" name="website" type="url" inputMode="url" placeholder="https://" defaultValue={value("website")} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Phone" htmlFor="phone" error={err?.phone}>
            <Input id="phone" name="phone" type="tel" autoComplete="tel" maxLength={ORGANIZATION_PHONE_MAX} defaultValue={value("phone")} />
          </Field>
          <Field label="Location" htmlFor="address" error={err?.address} hint="A building, room or address.">
            <Input id="address" name="address" autoComplete="street-address" maxLength={ORGANIZATION_ADDRESS_MAX} defaultValue={value("address")} />
          </Field>
        </div>
        <Field label="About" htmlFor="description" error={err?.description}>
          <Textarea id="description" name="description" rows={3} maxLength={ORGANIZATION_DESCRIPTION_MAX} defaultValue={value("description")} />
        </Field>
        <Field label="Services (optional)" htmlFor="services" error={err?.services} hint="One a line: what students can come to you for. Opening hours are added after you sign in.">
          <Textarea id="services" name="services" rows={3} className="min-h-20" defaultValue={value("services")} />
        </Field>
        <Button type="submit" size="lg" loading={pending}>
          Register organization
        </Button>
      </form>
      <p className="text-center text-sm text-gray-600">
        Already have an account?{" "}
        <Link href="/login" className="font-semibold text-brand-600 hover:underline">
          Log in
        </Link>
      </p>
    </div>
  );
}
