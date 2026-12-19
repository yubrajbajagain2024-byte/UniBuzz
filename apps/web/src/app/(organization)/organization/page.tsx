import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Check, Clock, CircleAlert } from "lucide-react";
import { isOrganizationRole, listUniversities, organizationKindLabel, ownershipEndsIn, parseBusinessHours } from "@apartment-book/shared";
import { getCurrentProfile, getOrganizationAccountState, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { cn, requestNow } from "@/lib/utils";
import { OrganizationAccountClosed } from "@/components/organization/account-closed";
import { OrganizationDetailsForm, OrganizationEmailForm, OrganizationHandoverForm, OrganizationOwnerForm } from "@/components/organization/account-forms";

export const metadata: Metadata = { title: "Your organization" };

type StepState = "done" | "waiting" | "todo";
function Step({ state, title, children }: { state: StepState; title: string; children: React.ReactNode }) {
  const Icon = state === "done" ? Check : state === "waiting" ? Clock : CircleAlert;
  return (
    <li className="flex gap-3" data-state={state}>
      <span className={cn("mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full", state === "done" ? "bg-green-100 text-green-700" : state === "waiting" ? "bg-amber-100 text-amber-700" : "bg-gray-200 text-gray-600")}>
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-gray-900">{title}</p>
        <p className="text-sm text-gray-600">{children}</p>
      </div>
    </li>
  );
}

/**
 * An organization account's own page (migration 82): where it stands (its details, the owner it named, staff's
 * approval), and the forms for its details and its owner. A closed account sees only this; an open one edits its
 * profile here, since its profile is its organization's. A session closed after a change of owner (migration 89) sees
 * why and how the account opens, and no form: the database would refuse each of them.
 */
export default async function OrganizationAccountPage() {
  const user = await requireUser("/organization");
  const profile = await getCurrentProfile();
  if (!profile || !isOrganizationRole(profile.role)) redirect("/");
  const account = await getOrganizationAccountState();
  const org = account?.organization ?? null;
  if (account?.access?.shut) {
    return (
      <div className="flex flex-col gap-5" data-testid="organization-account">
        <div>
          <h1 className="text-2xl font-bold">{org?.name ?? "Your organization"}</h1>
          <p className="text-sm text-gray-600">Signed in as {user.email}</p>
        </div>
        <OrganizationAccountClosed access={account.access} />
      </div>
    );
  }
  const owner = account?.owner ?? null;
  const ownerStatus = org?.owner_status ?? "none";
  // The campus is chosen only while there is no organization yet (a sign-up that named none, or a name already taken).
  const universities = (await listUniversities(await createClient()).catch(() => [])).filter((u) => u.email_domain);
  const campuses = org ? [] : universities.map((u) => ({ id: u.id, name: u.name }));
  // The domain an address must have to open Orbit to the organization: its own campus's.
  const domain = universities.find((u) => u.id === (org?.university_id ?? profile.university_id))?.email_domain ?? null;

  return (
    <div className="flex flex-col gap-5" data-testid="organization-account">
      <div>
        <h1 className="text-2xl font-bold">{org?.name ?? "Your organization"}</h1>
        <p className="text-sm text-gray-600">{org ? `${organizationKindLabel(org.kind)} · signed in as ${user.email}` : `Signed in as ${user.email}`}</p>
      </div>

      {account?.open ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-green-50 p-4 ring-1 ring-green-200" data-testid="organization-open">
          <p className="text-sm text-green-900">
            <span className="font-semibold">Your account is open.</span> Your events show under Official in Events, with your organization and its owner on each.
            {account.orbit ? "" : " On Orbit you read; a university email lets you post and interact there too."}
          </p>
          <div className="flex gap-2">
            <Link href="/profile/me" className="rounded-lg bg-white px-3 py-2 text-sm font-semibold text-gray-900 ring-1 ring-gray-200 hover:bg-gray-50">
              View profile
            </Link>
            <Link href="/" className="rounded-lg bg-brand-600 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-700">
              Go to UniBuzz
            </Link>
          </div>
        </div>
      ) : (
        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-200" data-testid="organization-waiting">
          <h2 className="text-lg font-semibold">Your account opens in three steps</h2>
          <ol className="mt-3 flex flex-col gap-3">
            <Step state={org ? "done" : "todo"} title="Your organization's details">
              {org ? "Saved. You can change them below." : "We could not keep the details from your sign-up (another organization on the campus may have the name). Finish them below."}
            </Step>
            <Step state={ownerStatus === "accepted" ? "done" : ownerStatus === "invited" ? "waiting" : "todo"} title="Your owner accepts">
              {ownerStatus === "accepted" && owner
                ? `${owner.full_name || `@${owner.username}`} (@${owner.username}) answers for this account.`
                : ownerStatus === "invited" && owner
                  ? `We asked @${owner.username}. They accept from their UniBuzz notifications.`
                  : ownerStatus === "declined"
                    ? "The person you named declined. Name another verified student or staff member below."
                    : "Name a verified student or staff member who already has a UniBuzz account."}
            </Step>
            <Step state={org?.verified ? "done" : ownerStatus === "accepted" ? "waiting" : "todo"} title="UniBuzz staff approve your organization">
              {org?.verified ? "Approved." : ownerStatus === "accepted" ? "In review. You are told here and by notification when it is approved." : "Staff review it once your owner accepted."}
            </Step>
          </ol>
        </section>
      )}

      {org && !org.verified ? <OrganizationOwnerForm current={owner?.username ?? null} status={ownerStatus} /> : null}
      {org?.verified && org.owner_status === "accepted" ? (
        <OrganizationHandoverForm owner={owner ?? null} next={account?.next_owner ?? null} endsIn={ownershipEndsIn(account?.next_owner?.expires_at, requestNow())} />
      ) : null}
      {org && user.email ? (
        <OrganizationEmailForm
          email={user.email}
          contactEmail={org.contact_email ?? null}
          orbit={account?.orbit === true}
          pendingEmail={user.new_email ?? null}
          domain={domain}
          held={Boolean(account?.next_owner)}
        />
      ) : null}

      <OrganizationDetailsForm
        userId={user.id}
        organization={org}
        draft={account?.signup ?? null}
        campuses={campuses}
        hours={org ? parseBusinessHours(org.hours) : null}
      />
    </div>
  );
}
