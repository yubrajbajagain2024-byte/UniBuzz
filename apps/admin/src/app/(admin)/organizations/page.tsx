import type { Metadata } from "next";
import Link from "next/link";
import { Search, Users } from "lucide-react";
import { requireStaff } from "@/lib/admin";
import { fetchConsoleOrganizations, maybeDeployed } from "@/lib/console/server";
import { cn, firstParam, plural } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SetupNotice } from "@/components/ui/setup-notice";
import { EmptyBox } from "@/components/console/parts";
import { OrganizationRow } from "@/components/content/organization-row";
import { PageHeader } from "@/components/shell/page-header";
import { SectionTabs } from "@/components/shell/section-tabs";

export const metadata: Metadata = { title: "Organizations" };

/** What each choice asks the database for. "Awaiting" is Support's list; the rest is only here. */
const SHOWS = [
  { value: "", label: "All", filter: {} },
  { value: "awaiting", label: "Awaiting verification", filter: { verified: false, status: "active" } },
  { value: "verified", label: "Verified", filter: { verified: true, status: "active" } },
  { value: "hidden", label: "Hidden", filter: { status: "hidden" } },
] as const;
/** The database hands back this many at most (events_console_organizations): past it, the search narrows the list. */
const LIMIT = 200;

/**
 * Every organization, whatever its standing: the clubs, departments and university offices on the campuses this
 * member of staff answers for (a campus admin sees their own campuses only; the database decides). Verify or
 * unverify one, hide it, or restore one that was hidden. Each button is checked again on the server (the
 * permission, the second factor) and written to the audit log by the database, with the note beside it.
 */
export default async function OrganizationsPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  await requireStaff("/organizations", { permission: "content.view" });
  const params = await searchParams;
  const raw = firstParam(params.show) ?? "";
  const show = SHOWS.find((s) => s.value === raw) ?? SHOWS[0];
  const q = (firstParam(params.q) ?? "").trim().slice(0, 100);
  const list = await maybeDeployed(fetchConsoleOrganizations({ ...show.filter, q: q || undefined }));
  const href = (value: string) => {
    const query = new URLSearchParams({ ...(value ? { show: value } : {}), ...(q ? { q } : {}) }).toString();
    return query ? `/organizations?${query}` : "/organizations";
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Organizations"
        description="Clubs, departments and university offices. Verifying one publishes its pending events; hiding one takes its page off the app, and for an organization with its own sign-in its profile, posts, Reels, Stories and comments too, until it is restored."
      />
      <SectionTabs section="content" />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <nav aria-label="Organization standing" className="flex flex-wrap gap-2">
          {SHOWS.map((s) => (
            <Link
              key={s.value}
              href={href(s.value)}
              prefetch={false}
              aria-current={s.value === show.value ? "page" : undefined}
              className={cn(
                "inline-flex h-8 items-center gap-1 rounded-full px-3 text-sm font-medium ring-1 ring-inset",
                s.value === show.value ? "bg-gray-900 text-white ring-gray-900" : "bg-white text-gray-700 ring-gray-300 hover:bg-gray-50",
              )}
            >
              {s.label}
            </Link>
          ))}
        </nav>
        <form action="/organizations" className="flex gap-2">
          {show.value ? <input type="hidden" name="show" value={show.value} /> : null}
          <Input name="q" defaultValue={q} placeholder="Search names" aria-label="Search organizations" className="h-9 w-56" />
          <Button type="submit" variant="outline" size="sm" aria-label="Search">
            <Search className="h-4 w-4" aria-hidden="true" />
          </Button>
        </form>
      </div>
      {list === null ? (
        <SetupNotice migration="20261113000000_events" what="Organizations" />
      ) : list.length === 0 ? (
        <Card>
          <CardBody>
            <EmptyBox icon={Users} title={q ? `No organization matches "${q}".` : "No organization here."} description={show.value || q ? "Another choice above, or a shorter search, may find it." : "An organization appears here once a student creates one or one signs up."} />
          </CardBody>
        </Card>
      ) : (
        <Card>
          <p className="border-b border-gray-100 px-5 py-3 text-xs text-gray-600" data-testid="organizations-count">
            {list.length >= LIMIT ? `The first ${LIMIT} organizations. Search by name to find one that is not listed.` : plural(list.length, "organization")}
          </p>
          <ul className="divide-y divide-gray-100">
            {list.map((o) => (
              <OrganizationRow key={o.id} o={o} />
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
