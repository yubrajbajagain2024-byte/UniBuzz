import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BadgeCheck, Building2, Inbox, Scale } from "lucide-react";
import { organizationOrbitLabel } from "@apartment-book/shared";
import { requireStaff, hasRole } from "@/lib/admin";
import { fetchBusinessOpsOverview, fetchConsoleOrganizations, fetchQueueCounts, hasBusinessRole, maybeDeployed } from "@/lib/console/server";
import { plural } from "@/lib/utils";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { SetupNotice } from "@/components/ui/setup-notice";
import { Time } from "@/components/common/time";
import { EmptyBox, Pill } from "@/components/console/parts";
import { StatCard } from "@/components/overview/stat-card";
import { HandoverReview } from "@/components/support/handover-review";
import { OrganizationReview } from "@/components/support/organization-review";
import { PageHeader } from "@/components/shell/page-header";
import { SectionTabs } from "@/components/shell/section-tabs";

export const metadata: Metadata = { title: "Support" };

/**
 * What people are waiting on the team for: organizations asking to be verified (their events stay pending until
 * then), organizations handing their account to someone else (staff agree in place of an owner who cannot be
 * reached), businesses asking to be reviewed (admins, under Business), and appeals (Moderation). There is no ticket
 * system: a student reaches the team through reports and appeals, a business through its application and its ads.
 */
export default async function SupportPage() {
  const access = await requireStaff("/support", { permission: "support.view" });
  const admin = hasRole(access, "admin");
  const [organizations, handovers, counts, business] = await Promise.all([
    maybeDeployed(fetchConsoleOrganizations({ verified: false, status: "active" })),
    // A database without migration 82 ignores the filter and lists every organization: only those naming someone count.
    maybeDeployed(fetchConsoleOrganizations({ handover: true })).then((list) => (list ?? []).filter((o) => o.next_owner_username)),
    maybeDeployed(fetchQueueCounts()),
    admin && (await hasBusinessRole()) ? maybeDeployed(fetchBusinessOpsOverview()) : Promise.resolve(null),
  ]);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Support" description="Requests waiting on the team. Organizations are verified here; businesses under Business; appeals under Moderation." />
      <SectionTabs section="support" counts={{ "/support": organizations?.length ?? null, "/appeals": counts?.appeals ?? null }} />

      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Organizations awaiting verification" value={organizations?.length ?? "–"} hint="their events stay pending until then" icon={BadgeCheck} tone={organizations?.length ? "amber" : "green"} />
        <StatCard label="Open appeals" value={counts?.appeals ?? "–"} hint="against sanctions" href="/appeals" icon={Scale} tone={counts?.appeals ? "amber" : "green"} />
        {business ? (
          <StatCard label="Businesses awaiting review" value={business.businesses.pending} hint={`${plural(business.ads.inReview, "ad")} in review`} href="/business/advertisers?status=pending" icon={Building2} tone={business.businesses.pending ? "amber" : "green"} />
        ) : (
          <StatCard label="Businesses awaiting review" value="–" hint={admin ? "needs the UniBuzz admin role on your account" : "admins only"} icon={Building2} />
        )}
      </div>

      {handovers.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Organizations handing their account over</CardTitle>
          </CardHeader>
          <ul className="divide-y divide-gray-100">
            {handovers.map((o) => (
              <li key={o.id} className="flex flex-col gap-2 px-5 py-4" data-testid="organization-handover-row">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-gray-900">{o.name}</span>
                  <Pill tone="gray">{o.kind}</Pill>
                  <span className="text-xs text-gray-600">{o.university_name}</span>
                </div>
                <p className="text-xs text-gray-700">
                  From {o.owner_username ? `${o.owner_name || "unnamed"} @${o.owner_username}` : "an owner whose account is gone"} to @{o.next_owner_username}. Two people must agree: @{o.next_owner_username}{" "}
                  <Pill tone={o.handover_accepted ? "green" : "amber"}>{o.handover_accepted ? "accepted" : "has not answered"}</Pill> and the owner{" "}
                  <Pill tone={o.handover_released ? "green" : "amber"}>{o.handover_released ? "agreed" : "has not agreed"}</Pill>
                </p>
                <p className="text-xs text-gray-500">Approve only when the owner cannot be reached (graduated, the account lost, gone) and the organization has shown who runs it now.</p>
                <HandoverReview id={o.id} released={Boolean(o.handover_released)} />
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="flex items-center justify-between gap-3">
          <CardTitle>Organizations asking to be verified</CardTitle>
          <Link href="/events" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-600 hover:underline">
            Events
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </CardHeader>
        {organizations === null ? (
          <CardBody>
            <SetupNotice migration="20261113000000_events" what="Organizations" />
          </CardBody>
        ) : organizations.length === 0 ? (
          <CardBody>
            <EmptyBox icon={Inbox} title="No organization is waiting." description="A student who creates an organization in the app lands here until a staff member verifies it." />
          </CardBody>
        ) : (
          <ul className="divide-y divide-gray-100">
            {organizations.map((o) => (
              <li key={o.id} className="flex flex-col gap-2 px-5 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-gray-900">{o.name}</span>
                  <Pill tone="amber">unverified</Pill>
                  <Pill tone="gray">{o.kind}</Pill>
                  <span className="ml-auto text-xs text-gray-500">
                    asked <Time iso={o.created_at} />
                  </span>
                </div>
                {o.description ? <p className="text-sm text-gray-700">{o.description}</p> : null}
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-gray-600">
                  <span>{o.university_name}</span>
                  {o.creator_username ? <span>created by @{o.creator_username}</span> : null}
                  <span>{plural(o.members, "member")}</span>
                  <span>{plural(o.events, "event")} pending</span>
                  {o.website ? (
                    <a href={o.website} target="_blank" rel="noreferrer" className="text-brand-600 hover:underline">
                      website
                    </a>
                  ) : null}
                </div>
                {/* An organization with its own sign-in (migration 82): who signs in, how to reach it, and the owner it named. */}
                {o.account_id ? (
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-700">
                    <span>
                      <span className="font-semibold">Account</span> {o.account_email ?? "unknown address"}
                      {o.account_confirmed ? "" : " (not confirmed)"}{" "}
                      <Pill tone={o.account_orbit ? "green" : "amber"}>{organizationOrbitLabel(o.account_orbit === true)}</Pill>
                    </span>
                    {o.next_owner_username ? <span>Hand-over to @{o.next_owner_username} waiting</span> : null}
                    <span>
                      <span className="font-semibold">Owner</span> {o.owner_username ? `${o.owner_name || "unnamed"} @${o.owner_username}` : "none named"}{" "}
                      <Pill tone={o.owner_status === "accepted" ? "green" : o.owner_status === "declined" ? "red" : "amber"}>{o.owner_status ?? "none"}</Pill>
                    </span>
                    {o.contact_email ? <span>{o.contact_email}</span> : null}
                    {o.phone ? <span>{o.phone}</span> : null}
                    {o.address ? <span>{o.address}</span> : null}
                    {o.services?.length ? <span>Services: {o.services.join(", ")}</span> : null}
                  </div>
                ) : null}
                <OrganizationReview id={o.id} verified={o.verified} status={o.status} ownerPending={Boolean(o.account_id) && o.owner_status !== "accepted"} />
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
