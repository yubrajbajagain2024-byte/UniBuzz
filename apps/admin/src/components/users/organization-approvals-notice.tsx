import Link from "next/link";
import { ArrowRight, BadgeCheck } from "lucide-react";
import { plural } from "@/lib/utils";

/** Where organizations are reviewed, for everyone who may open Users (a campus admin has no Support page). */
export const ORGANIZATION_APPROVALS_HREF = "/organizations?show=awaiting";

/**
 * On the Users page while an organization is not approved yet: an organization that signs up shows among the people
 * as an account like any other, and nothing on an account approves it, so staff who look for its approval here are
 * told how many wait, how many of them are theirs to decide now, and where that is done.
 */
export function OrganizationApprovalsNotice({ unapproved, ready }: { unapproved: number; ready: number }) {
  if (unapproved <= 0) return null;
  return (
    <Link
      href={ORGANIZATION_APPROVALS_HREF}
      prefetch={false}
      className="flex items-center gap-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200 hover:bg-amber-100"
      data-testid="organization-approvals-notice"
    >
      <BadgeCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="font-semibold">{plural(unapproved, "organization")} not approved yet</span>
        {ready > 0 ? `, ${ready} ready for your decision` : ", waiting on the organization or its owner"}. An organization that signed up is verified or declined there, not by its account in this list.
      </span>
      <span className="inline-flex shrink-0 items-center gap-1 font-semibold">
        Review
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </span>
    </Link>
  );
}
