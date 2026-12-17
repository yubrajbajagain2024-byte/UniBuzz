import Link from "next/link";
import { organizationOrbitLabel, organizationReviewStep, type OrganizationReviewStep } from "@apartment-book/shared";
import type { ConsoleOrganization } from "@/lib/console/ops-types";
import { cn, plural } from "@/lib/utils";
import { Time } from "@/components/common/time";
import { Pill } from "@/components/console/parts";
import { OrganizationReview } from "@/components/support/organization-review";

/** Whether students see it: an organization with its own sign-in is open once verified, not hidden, and its owner accepted. */
export function organizationOpen(o: Pick<ConsoleOrganization, "verified" | "status" | "account_id" | "owner_status">): boolean {
  return o.verified && o.status === "active" && (!o.account_id || o.owner_status === "accepted");
}

/** The colours of a registration's step: amber is the staff's own move, blue someone else's, red a decline. */
const STEP_TONES: Record<OrganizationReviewStep["state"], string> = {
  decide: "bg-amber-50 text-amber-900 ring-amber-200",
  waiting: "bg-brand-50 text-brand-800 ring-brand-200",
  hidden: "bg-red-50 text-red-900 ring-red-200",
  approved: "bg-green-50 text-green-900 ring-green-200",
};

/**
 * One organization as staff see it: its standing, its campus, who signs in and who answers for it, whose move its
 * registration waits for, and the buttons (Verify or Unverify, Hide or Restore, with a note for the audit log).
 * Support lists the ones asking to be verified (`waiting`); Organizations lists them all; an organization account's
 * page under Users shows its own. The account and the owner each link to their page under Users.
 */
export function OrganizationRow({ o, waiting = false }: { o: ConsoleOrganization; waiting?: boolean }) {
  const open = organizationOpen(o);
  const step = organizationReviewStep(o);
  return (
    <li className="flex flex-col gap-2 px-5 py-4" data-testid="organization-row" data-organization={o.id}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-gray-900">{o.name}</span>
        <Pill tone={o.verified ? "green" : "amber"}>{o.verified ? "verified" : "unverified"}</Pill>
        {o.status === "hidden" ? <Pill tone="red">hidden</Pill> : null}
        <Pill tone="gray">{o.kind}</Pill>
        {/* What students get: with its own sign-in, its profile and everything it posted show only while it is open. */}
        {waiting ? null : <Pill tone={open ? "green" : "gray"} title={open ? "Students see its page, profile and posts." : "Students do not see it."}>{open ? "open to students" : "closed to students"}</Pill>}
        <span className="ml-auto text-xs text-gray-500">
          {waiting ? "asked" : "created"} <Time iso={o.created_at} />
        </span>
      </div>
      {o.description ? <p className="text-sm text-gray-700">{o.description}</p> : null}
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-gray-600">
        <span>{o.university_name}</span>
        {o.creator_username ? <span>created by @{o.creator_username}</span> : null}
        <span>{plural(o.members, "member")}</span>
        <span>
          {plural(o.events, "event")}
          {o.verified ? "" : " pending"}
        </span>
        {waiting ? null : <span>{plural(o.follower_count, "follower")}</span>}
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
            <span className="font-semibold">Account</span>{" "}
            <Link href={`/users/${o.account_id}`} prefetch={false} className="text-brand-700 hover:underline">
              {o.account_email ?? "unknown address"}
            </Link>
            {o.account_confirmed ? "" : " (not confirmed)"} <Pill tone={o.account_orbit ? "green" : "amber"}>{organizationOrbitLabel(o.account_orbit === true)}</Pill>
          </span>
          {o.next_owner_username ? <span>Hand-over to @{o.next_owner_username} waiting</span> : null}
          <span>
            <span className="font-semibold">Owner</span>{" "}
            {o.owner_username && o.owner_id ? (
              <Link href={`/users/${o.owner_id}`} prefetch={false} className="text-brand-700 hover:underline">
                {o.owner_name || "unnamed"} @{o.owner_username}
              </Link>
            ) : (
              "none named"
            )}{" "}
            <Pill tone={o.owner_status === "accepted" ? "green" : o.owner_status === "declined" ? "red" : "amber"}>{o.owner_status ?? "none"}</Pill>
          </span>
          {o.contact_email ? <span>{o.contact_email}</span> : null}
          {o.phone ? <span>{o.phone}</span> : null}
          {o.address ? <span>{o.address}</span> : null}
          {o.services?.length ? <span>Services: {o.services.join(", ")}</span> : null}
        </div>
      ) : null}
      {/* Whose move it is. An approved organization needs no telling: its pills above say it is open. */}
      {step.state === "approved" ? null : (
        <p className={cn("rounded-lg px-3 py-2 text-xs ring-1 ring-inset", STEP_TONES[step.state])} data-testid="organization-review-step" data-state={step.state}>
          <span className="font-semibold">{step.title}.</span> {step.detail}
        </p>
      )}
      {/* Keyed by its standing: once a button has answered and the list is read again, the row offers the next ones. */}
      <OrganizationReview
        key={`${o.verified}:${o.status}`}
        id={o.id}
        name={o.name}
        verified={o.verified}
        status={o.status}
        ownerPending={Boolean(o.account_id) && o.owner_status !== "accepted"}
        takesContent={open && Boolean(o.account_id)}
      />
    </li>
  );
}
