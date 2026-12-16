import Link from "next/link";
import { ExternalLink, Mail, MapPin, Phone } from "lucide-react";
import { businessHoursStatus, parseBusinessHours, type OrganizationWithOwner } from "@apartment-book/shared";
import { Avatar } from "@/components/ui/avatar";
import { BusinessHoursPanel } from "@/components/business-profile/business-hours";

/**
 * What an organization says about itself beyond its name and about (migration 82), on its profile and on its page:
 * the person who answers for it, how to reach it, where it is, its hours and its services. The owner shows only once
 * they accepted: naming someone is not their agreement. Renders nothing when there is nothing to say.
 */
export function OrganizationInfo({ organization: org, nowMs, className }: { organization: OrganizationWithOwner; nowMs: number; className?: string }) {
  const owner = org.owner_status === "accepted" ? org.owner : null;
  const hours = parseBusinessHours(org.hours);
  const website = org.website ? org.website.replace(/^https:\/\//, "").replace(/\/$/, "") : null;
  if (!owner && !website && !org.contact_email && !org.phone && !org.address && !hours && org.services.length === 0) return null;

  return (
    <section className={className} aria-label="About this organization" data-testid="organization-info">
      <div className="flex flex-col gap-3 text-left">
        {owner ? (
          <Link href={`/profile/${owner.id}`} className="flex items-center gap-3 rounded-xl bg-gray-50 px-3.5 py-2.5 ring-1 ring-gray-200 hover:bg-gray-100" data-testid="organization-owner-line">
            <Avatar name={owner.full_name} src={owner.avatar_url} size="sm" />
            <span className="min-w-0">
              <span className="block text-xs text-gray-500">Run by</span>
              <span className="block truncate text-sm font-semibold text-gray-900">
                {owner.full_name || `@${owner.username}`} <span className="font-normal text-gray-500">@{owner.username}</span>
              </span>
            </span>
          </Link>
        ) : null}
        {website || org.contact_email || org.phone || org.address ? (
          <ul className="flex flex-col gap-1.5 text-sm text-gray-800">
            {org.website && website ? (
              <li>
                <a href={org.website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-brand-700 hover:underline">
                  <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" /> <span className="break-all">{website}</span>
                </a>
              </li>
            ) : null}
            {org.contact_email ? (
              <li>
                <a href={`mailto:${org.contact_email}`} className="inline-flex items-center gap-2 text-brand-700 hover:underline">
                  <Mail className="h-4 w-4 shrink-0" aria-hidden="true" /> <span className="break-all">{org.contact_email}</span>
                </a>
              </li>
            ) : null}
            {org.phone ? (
              <li>
                <a href={`tel:${org.phone.replace(/[^+\d]/g, "")}`} className="inline-flex items-center gap-2 text-brand-700 hover:underline">
                  <Phone className="h-4 w-4 shrink-0" aria-hidden="true" /> {org.phone}
                </a>
              </li>
            ) : null}
            {org.address ? (
              <li className="flex items-start gap-2">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gray-500" aria-hidden="true" /> <span className="break-words">{org.address}</span>
              </li>
            ) : null}
          </ul>
        ) : null}
        {hours ? <BusinessHoursPanel hours={hours} initial={businessHoursStatus(hours, new Date(nowMs))} /> : null}
        {org.services.length > 0 ? (
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Services</h3>
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {org.services.map((s) => (
                <li key={s} className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-800">
                  {s}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </section>
  );
}
