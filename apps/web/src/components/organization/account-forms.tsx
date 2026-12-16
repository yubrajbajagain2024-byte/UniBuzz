"use client";

import { useActionState, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  contactEmailLine,
  handoverWaitsFor,
  ORGANIZATION_ADDRESS_MAX,
  ORGANIZATION_DESCRIPTION_MAX,
  ORGANIZATION_KINDS,
  ORGANIZATION_NAME_MAX,
  ORGANIZATION_PHONE_MAX,
  ORGANIZATION_EMAIL_COPY,
  ORGANIZATION_ORBIT_READ_ONLY,
  type BusinessHours,
  type EventPersonSummary,
  type Organization,
  type OrganizationNextOwner,
  type OrganizationSignUpDraft,
} from "@apartment-book/shared";
import {
  confirmOrganizationEmailAction,
  handOverOrganizationAction,
  requestOrganizationEmailAction,
  saveOrganizationDetailsAction,
  setOrganizationOwnerAction,
  showSignInEmailOnProfileAction,
  withdrawOrganizationHandoverAction,
} from "@/lib/actions/organization";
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
          <Field label="Phone" htmlFor="phone" error={err?.phone}>
            <Input id="phone" name="phone" type="tel" maxLength={ORGANIZATION_PHONE_MAX} defaultValue={first("phone", organization?.phone, draft?.phone)} />
          </Field>
          <Field label="Location" htmlFor="address" error={err?.address} hint="A building, room or address." className="sm:col-span-2">
            <Input id="address" name="address" maxLength={ORGANIZATION_ADDRESS_MAX} defaultValue={first("address", organization?.address, draft?.address)} />
          </Field>
          {/* On a row of its own, its hint being long. Keyed by the saved value: when it changes elsewhere on the page (the sign-in email's section), the field shows it, so a later save does not put the old one back. */}
          <Field label={ORGANIZATION_EMAIL_COPY.contactLabel} htmlFor="contactEmail" error={err?.contactEmail} hint={ORGANIZATION_EMAIL_COPY.contactHint} className="sm:col-span-2">
            <Input id="contactEmail" name="contactEmail" type="email" key={organization?.contact_email ?? ""} defaultValue={first("contactEmail", organization?.contact_email)} />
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

/**
 * A verified organization's owner, and handing the account to someone else: the person named and the owner in place
 * are both asked, and the owner stays who it was (on the profile, on every event) until both agreed. UniBuzz staff
 * agree for an owner who cannot be reached. One request at a time, once an hour; it can be taken back until it happens.
 */
export function OrganizationHandoverForm({ owner, next }: { owner: EventPersonSummary | null; next: OrganizationNextOwner | null }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(handOverOrganizationAction, null);
  const [withdrawing, startWithdraw] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const withdraw = () =>
    startWithdraw(async () => {
      setError(null);
      const result = await withdrawOrganizationHandoverAction();
      if (result.error) setError(result.error);
      else router.refresh();
    });
  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-200" data-testid="organization-handover">
      <h2 className="text-lg font-semibold">Account owner</h2>
      {owner ? (
        <p className="text-sm text-gray-700">
          Run by <span className="font-semibold">{owner.full_name || `@${owner.username}`}</span> (@{owner.username}). Their name is shown on your profile and on every event you post.
        </p>
      ) : (
        <p className="text-sm text-gray-700">Your owner&apos;s UniBuzz account is gone. Name the person who runs this account now; UniBuzz staff agree in the old owner&apos;s place.</p>
      )}
      {next ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200" data-testid="organization-handover-pending">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p>
              You asked <span className="font-semibold">@{next.username}</span> to take the account over. Two people must agree, and nothing changes until both have.
            </p>
            <ul className="text-xs" data-testid="organization-handover-answers">
              <li>
                @{next.username}: {next.accepted ? "accepted" : "has not answered yet"}
              </li>
              <li>
                {owner ? `@${owner.username}, your owner` : "Your owner"}: {next.released ? "agreed" : "has not agreed yet"}
              </li>
            </ul>
            {handoverWaitsFor(next) === "current" || !owner ? (
              <p className="text-xs">
                If your owner cannot be reached, write to <Link href="/support" className="font-semibold underline">UniBuzz support</Link>: staff can agree in their place.
              </p>
            ) : null}
          </div>
          <Button variant="secondary" size="sm" onClick={withdraw} loading={withdrawing}>
            Take it back
          </Button>
        </div>
      ) : (
        <form action={action} className="flex flex-col gap-3">
          <p className="text-sm text-gray-600">
            To hand the account to someone else, name a verified student or staff member with a UniBuzz account. They replace the owner once they and your owner have both agreed; UniBuzz staff agree for an owner who cannot
            be reached.
          </p>
          <FormMessage error={state?.error} success={state?.success} />
          <div className="flex flex-wrap items-end gap-3">
            <Field label="New owner's UniBuzz username" htmlFor="handover-owner" className="min-w-0 flex-1">
              <Input id="handover-owner" name="owner" required autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="@username" defaultValue={state?.values?.owner ?? ""} />
            </Field>
            <Button type="submit" loading={pending}>
              Ask them
            </Button>
          </div>
        </form>
      )}
      {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
    </section>
  );
}

/**
 * The address the account signs in with, and changing it to the university's. With a university address the
 * organization posts and interacts on Orbit; with any other it reads Orbit and posts events. The change takes a code
 * from the email sent to the new address (and, where the project asks both, one from the current address too).
 *
 * It is not the address on the profile: that is the public contact email, in the details below, and the two never
 * follow each other. The section says which one the profile shows, and after a change that left the profile showing
 * the old sign-in address it offers the new one in its place.
 */
export function OrganizationEmailForm({ email, contactEmail, orbit, pendingEmail, domain }: { email: string; contactEmail: string | null; orbit: boolean; pendingEmail: string | null; domain: string | null }) {
  const router = useRouter();
  const [asked, ask, asking] = useActionState(requestOrganizationEmailAction, null);
  const [confirmed, confirm, confirming] = useActionState(confirmOrganizationEmailAction, null);
  const [showing, startShowing] = useTransition();
  const [shown, setShown] = useState<{ success?: string; error?: string } | null>(null);
  // Offered only right after the sign-in email changed, and only while the profile still shows the old one.
  const stale = Boolean(confirmed?.values?.staleContact) && !shown?.success;
  const showOnProfile = () =>
    startShowing(async () => {
      const result = await showSignInEmailOnProfileAction();
      setShown(result);
      if (result.success) router.refresh();
    });
  const pending = pendingEmail && !(confirmed?.success && !confirmed.values?.address) ? pendingEmail : null;
  // The code asked for first is the new address's; after it, the action names the other address when one is owed.
  const codeFor = confirmed?.values?.address || pending || "";
  return (
    <section id="email" className="flex scroll-mt-20 flex-col gap-3 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-200" data-testid="organization-email">
      <h2 className="text-lg font-semibold">{ORGANIZATION_EMAIL_COPY.signInTitle}</h2>
      <p className="text-sm text-gray-700">
        <span className="font-semibold">{email}</span>. {ORGANIZATION_EMAIL_COPY.signInNote}{" "}
        {orbit ? "A university address: your organization posts and interacts on Orbit like a student." : ORGANIZATION_ORBIT_READ_ONLY}
      </p>
      <p className="text-sm text-gray-600" data-testid="organization-contact-line">
        {contactEmailLine(contactEmail, email)}{" "}
        <a href="#contactEmail" className="font-medium text-brand-600 hover:underline">
          Change the public contact email
        </a>
      </p>
      {stale ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200" data-testid="organization-contact-stale">
          <p className="min-w-0 flex-1">
            Your profile still shows <span className="font-semibold">{confirmed?.values?.staleContact}</span>, the address you no longer sign in with.
          </p>
          <Button variant="secondary" size="sm" onClick={showOnProfile} loading={showing}>
            Show {email} instead
          </Button>
        </div>
      ) : null}
      {shown?.success ? <FormMessage success={shown.success} /> : shown?.error ? <FormMessage error={shown.error} /> : null}
      <form action={ask} className="flex flex-col gap-3">
        <FormMessage error={asked?.error} success={asked?.success} />
        <div className="flex flex-wrap items-end gap-3">
          <Field label={domain ? `New email (an address at ${domain})` : "New university email"} htmlFor="new-email" className="min-w-0 flex-1">
            <Input id="new-email" name="email" type="email" required autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder={domain ? `organization@${domain}` : "organization@university.edu"} defaultValue={asked?.values?.email ?? ""} />
          </Field>
          <Button type="submit" variant={pending ? "secondary" : "primary"} loading={asking}>
            {pending ? "Send a new code" : "Send code"}
          </Button>
        </div>
      </form>
      {pending ? (
        <form action={confirm} className="flex flex-col gap-3 rounded-xl bg-gray-50 p-3 ring-1 ring-gray-200" data-testid="organization-email-code">
          <p className="text-sm text-gray-700">
            Waiting for <span className="font-semibold">{pending}</span> to be confirmed. The new address takes effect once the code is entered.
          </p>
          <FormMessage error={confirmed?.error} success={confirmed?.success} />
          <div className="flex flex-wrap items-end gap-3">
            <Field label="The code was sent to" htmlFor="code-address">
              <Select id="code-address" name="address" defaultValue={codeFor} key={codeFor}>
                <option value={pending}>{pending} (new)</option>
                <option value={email}>{email} (current)</option>
              </Select>
            </Field>
            <Field label="Code" htmlFor="email-code" className="min-w-0 flex-1">
              <Input id="email-code" name="code" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,12}" placeholder="12345678" />
            </Field>
            <Button type="submit" loading={confirming}>
              Confirm
            </Button>
          </div>
        </form>
      ) : confirmed?.success ? (
        <FormMessage success={confirmed.success} />
      ) : null}
    </section>
  );
}
