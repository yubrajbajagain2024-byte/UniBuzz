import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BadgeCheck, Building2, Inbox, Scale } from "lucide-react";
import { organizationReviewStep, ownershipStaffLine } from "@apartment-book/shared";
import { requireStaff, hasRole } from "@/lib/admin";
import { fetchBusinessOpsOverview, fetchConsoleOrganizations, fetchQueueCounts, hasBusinessRole, maybeDeployed } from "@/lib/console/server";
import { plural } from "@/lib/utils";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { SetupNotice } from "@/components/ui/setup-notice";
import { EmptyBox, Pill } from "@/components/console/parts";
import { StatCard } from "@/components/overview/stat-card";
import { HandoverReview } from "@/components/support/handover-review";
import { OrganizationRow } from "@/components/content/organization-row";
import { PageHeader } from "@/components/shell/page-header";
import { SectionTabs } from "@/components/shell/section-tabs";

export const metadata: Metadata = { title: "Support" };

/**
 * What people are waiting on the team for: organizations asking to be verified (an organization that signed up for
 * its own account, whose account stays closed until then, and one a student made, whose events stay pending; those
 * staff can decide now come first, and each row says whose move it is), organizations handing their account to
 * someone else (staff agree in place of an owner who cannot be reached), businesses asking to be reviewed (admins,
 * under Business), and appeals (Moderation). There is no ticket system: a student reaches the team through reports
 * and appeals, a business through its application and its ads.
 */
export default async function SupportPage() {
  const access = await requireStaff("/support", { permission: "support.view" });
  const admin = hasRole(access, "admin");
  const [asking, handovers, counts, business] = await Promise.all([
    maybeDeployed(fetchConsoleOrganizations({ verified: false, status: "active" })),
    // A database without migration 82 ignores the filter and lists every organization: only those naming someone count.
    maybeDeployed(fetchConsoleOrganizations({ handover: true })).then((list) => (list ?? []).filter((o) => o.next_owner_username)),
    maybeDeployed(fetchQueueCounts()),
    admin && (await hasBusinessRole()) ? maybeDeployed(fetchBusinessOpsOverview()) : Promise.resolve(null),
  ]);
  // Those staff can decide now first; the rest wait for the organization or the owner it named (the sort keeps the
  // database's order, newest first, inside each group).
  const ready = (o: NonNullable<typeof asking>[number]) => organizationReviewStep(o).state === "decide";
  const organizations = asking ? [...asking].sort((a, b) => Number(ready(b)) - Number(ready(a))) : null;
  const readyCount = organizations?.filter(ready).length ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Support" description="Requests waiting on the team. Organizations that signed up are approved (verified) or declined here; businesses under Business; appeals under Moderation." />
      <SectionTabs section="support" counts={{ "/support": organizations?.length ?? null, "/appeals": counts?.appeals ?? null }} />

      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard
          label="Organizations awaiting verification"
          value={organizations?.length ?? "–"}
          hint={organizations?.length ? `${readyCount} ready for your decision · ${organizations.length - readyCount} waiting on the organization or its owner` : "their account and events stay closed until then"}
          icon={BadgeCheck}
          tone={readyCount ? "amber" : organizations?.length ? "brand" : "green"}
        />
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
            <CardTitle>Organizations changing their owner</CardTitle>
          </CardHeader>
          <ul className="divide-y divide-gray-100">
            {handovers.map((o) => (
              <li key={o.id} className="flex flex-col gap-2 px-5 py-4" data-testid="organization-handover-row">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-gray-900">{o.name}</span>
                  <Pill tone="gray">{o.kind}</Pill>
                  <span className="text-xs text-gray-600">{o.university_name}</span>
                </div>
                <p className="text-xs text-gray-700" data-step={o.handover_step ?? "owner"}>
                  From {o.owner_username ? `${o.owner_name || "unnamed"} @${o.owner_username}` : "an owner whose account is gone"}. {ownershipStaffLine(o)?.text}{" "}
                  <Pill tone={o.handover_owner_unable ? "amber" : "gray"}>{o.handover_owner_unable ? `owner: ${o.handover_owner_unable}` : "owner can approve"}</Pill>
                </p>
                <p className="text-xs text-gray-500">
                  It takes three confirmations: the owner&apos;s approval with their password, a code emailed to the organization&apos;s sign-in address, and the new owner&apos;s acceptance. Approve the first only for an owner
                  whose account is deleted, deactivated or no longer verified, once the organization has shown who runs it now; the reason you write is kept in the audit log.
                </p>
                <HandoverReview id={o.id} mayApprove={ownershipStaffLine(o)?.mayApprove === true} />
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="flex items-center justify-between gap-3">
          <CardTitle>Organizations asking to be verified</CardTitle>
          {/* Every organization, with Hide and Restore: under Content, for whoever may open it. */}
          <Link href="/organizations" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-600 hover:underline">
            All organizations
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </CardHeader>
        {organizations === null ? (
          <CardBody>
            <SetupNotice migration="20261113000000_events" what="Organizations" />
          </CardBody>
        ) : organizations.length === 0 ? (
          <CardBody>
            <EmptyBox icon={Inbox} title="No organization is waiting." description="An organization that signs up for its own account, or one a student creates in the app, lands here until a staff member verifies it." />
          </CardBody>
        ) : (
          <ul className="divide-y divide-gray-100">
            {organizations.map((o) => (
              <OrganizationRow key={o.id} o={o} waiting />
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
