"use client";

import { useActionState, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  contactEmailLine,
  ORGANIZATION_ADDRESS_MAX,
  ORGANIZATION_DESCRIPTION_MAX,
  ORGANIZATION_KINDS,
  ORGANIZATION_NAME_MAX,
  ORGANIZATION_PHONE_MAX,
  ORGANIZATION_EMAIL_COPY,
  ORGANIZATION_EMAIL_HELD,
  ORGANIZATION_ORBIT_READ_ONLY,
  OWNERSHIP_TRANSFER_INTRO,
  OWNERSHIP_TRANSFER_STEPS,
  ownershipStepNote,
  ownershipStepState,
  type BusinessHours,
  type EventPersonSummary,
  type Organization,
  type OrganizationNextOwner,
  type OrganizationSignUpDraft,
} from "@apartment-book/shared";
import {
  confirmOrganizationEmailAction,
  confirmTransferCodeAction,
  handOverOrganizationAction,
  requestOrganizationEmailAction,
  saveOrganizationDetailsAction,
  sendTransferCodeAction,
  setOrganizationOwnerAction,
  showSignInEmailOnProfileAction,
  withdrawOrganizationHandoverAction,
  type TransferActionResult,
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
 * A verified organization's owner, and changing it (migration 89). The owner stays who it was, on the profile and on
 * every event, until three confirmations are done in order: the owner in place approves with their password (UniBuzz
 * staff only for an owner who cannot), this account confirms a code emailed to its sign-in address, and the person
 * named accepts. One request at a time, one an hour, ending by itself after 48 hours; it can be cancelled until it
 * happens. This account does the second step here: it asks for the code and types it. `endsIn` is worded by the page.
 */
export function OrganizationHandoverForm({ owner, next, endsIn }: { owner: EventPersonSummary | null; next: OrganizationNextOwner | null; endsIn: string | null }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(handOverOrganizationAction, null);
  const [busy, start] = useTransition();
  const [said, setSaid] = useState<TransferActionResult | null>(null);
  const [code, setCode] = useState("");
  const run = (step: () => Promise<TransferActionResult>, done?: () => void) =>
    start(async () => {
      const result = await step();
      setSaid(result);
      if (result.ok) done?.();
      router.refresh();
    });
  const cancel = () =>
    start(async () => {
      const result = await withdrawOrganizationHandoverAction();
      setSaid(result.error ? { ok: false, message: result.error } : { ok: true, message: "The request was cancelled. Nothing changed." });
      router.refresh();
    });
  const people = { owner: owner ? `@${owner.username}` : null, newOwner: next ? `@${next.username}` : "" };
  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-200" data-testid="organization-handover">
      <h2 className="text-lg font-semibold">Account owner</h2>
      {owner ? (
        <p className="text-sm text-gray-700">
          Run by <span className="font-semibold">{owner.full_name || `@${owner.username}`}</span> (@{owner.username}). Their name is shown on your profile and on every event you post.
        </p>
      ) : (
        <p className="text-sm text-gray-700">Your owner&apos;s UniBuzz account is gone. Name the person who runs this account now; UniBuzz staff approve in the old owner&apos;s place.</p>
      )}
      {next ? (
        <div className="flex flex-col gap-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200" data-testid="organization-handover-pending" data-step={next.step ?? "owner"}>
          <p>
            You asked to make <span className="font-semibold">@{next.username}</span> this account&apos;s owner. Nothing changes until all three steps are done. {endsIn}
          </p>
          <ol className="flex flex-col gap-2" data-testid="organization-handover-steps">
            {OWNERSHIP_TRANSFER_STEPS.map(({ step, title }, i) => {
              const standing = ownershipStepState(next.step, step);
              return (
                <li key={step} className="flex flex-col gap-1 rounded-lg bg-white/70 p-2" data-step={step} data-state={standing}>
                  <p className="font-semibold">
                    {i + 1}. {title} <span className="font-normal text-amber-800">· {standing === "done" ? "done" : standing === "now" ? "now" : "next"}</span>
                  </p>
                  <p className="text-xs">{ownershipStepNote(step, next, people)}</p>
                  {step === "owner" && standing === "now" && next.owner_unable ? (
                    <p className="text-xs">
                      <Link href="/support" className="font-semibold underline">
                        Write to UniBuzz support
                      </Link>
                    </p>
                  ) : null}
                  {step === "code" && standing === "now" ? (
                    <div className="flex flex-col gap-2">
                      <div className="flex flex-wrap items-end gap-2">
                        {next.code_requested_at ? (
                          <>
                            <Field label="Code from the email" htmlFor="transfer-code" className="min-w-0 flex-1">
                              <Input id="transfer-code" inputMode="numeric" autoComplete="one-time-code" placeholder="12345678" maxLength={12} value={code} onChange={(e) => setCode(e.target.value)} />
                            </Field>
                            <Button type="button" size="sm" disabled={busy || code.replace(/\s+/g, "").length < 6} onClick={() => run(() => confirmTransferCodeAction(code), () => setCode(""))} data-testid="transfer-code-confirm">
                              Confirm code
                            </Button>
                          </>
                        ) : null}
                        <Button type="button" variant="secondary" size="sm" disabled={busy || next.codes_left === 0} onClick={() => run(sendTransferCodeAction)} data-testid="transfer-code-send">
                          {next.code_requested_at ? "Send another code" : "Email me the code"}
                        </Button>
                      </div>
                      <p className="text-xs" data-testid="transfer-code-left">
                        {next.codes_left ?? 0} {next.codes_left === 1 ? "code" : "codes"} left to ask for, {next.tries_left ?? 0} {next.tries_left === 1 ? "try" : "tries"} left. A code is good for ten minutes.
                      </p>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
          <div>
            <Button type="button" variant="secondary" size="sm" onClick={cancel} disabled={busy} data-testid="transfer-cancel">
              Cancel the request
            </Button>
          </div>
        </div>
      ) : (
        <form action={action} className="flex flex-col gap-3">
          <p className="text-sm text-gray-600">{OWNERSHIP_TRANSFER_INTRO}</p>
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
      {said ? (
        <p role={said.ok ? "status" : "alert"} className={said.ok ? "text-sm text-green-700" : "text-sm text-red-600"} data-testid="transfer-said">
          {said.message}
        </p>
      ) : null}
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
export function OrganizationEmailForm({
  email,
  contactEmail,
  orbit,
  pendingEmail,
  domain,
  held = false,
}: {
  email: string;
  contactEmail: string | null;
  orbit: boolean;
  pendingEmail: string | null;
  domain: string | null;
  /** A change of owner waits (migration 89): its code goes to this address, so the address stays until that ends. */
  held?: boolean;
}) {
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
      {held ? (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200" data-testid="organization-email-held">
          {ORGANIZATION_EMAIL_HELD}
        </p>
      ) : null}
      <form action={ask} className={held ? "hidden" : "flex flex-col gap-3"}>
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
      {pending && !held ? (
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
