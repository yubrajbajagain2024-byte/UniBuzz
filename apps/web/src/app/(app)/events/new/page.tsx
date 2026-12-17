import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { isOrganizationRole, listMyOrganizations, STUDENT_EVENTS_PER_DAY } from "@apartment-book/shared";
import { getCurrentProfile, getOrganizationAccountState, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { EventForm } from "@/components/events/event-form";

export const metadata: Metadata = { title: "Post an event" };

/**
 * Posting an event (migration 82). An organization account posts as its organization, official. A student posts their
 * own, unofficial, which shows at once under their name, or picks an organization they are a member of.
 */
export default async function NewEventPage() {
  const user = await requireUser("/events/new");
  const [profile, supabase] = await Promise.all([getCurrentProfile(), createClient()]);
  const organizationAccount = isOrganizationRole(profile?.role);
  const [account, mine] = await Promise.all([
    organizationAccount ? getOrganizationAccountState() : Promise.resolve(null),
    organizationAccount ? Promise.resolve([]) : listMyOrganizations(supabase, user.id).catch(() => []),
  ]);
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <Link href="/events" className="inline-flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900">
        <ArrowLeft className="h-4 w-4" /> Back to events
      </Link>
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Post an event</h1>
        <p className="text-sm text-gray-600">
          {organizationAccount
            ? `Posted as ${account?.organization?.name ?? "your organization"}: it shows under Official, with your organization and its owner.`
            : `Your own events show at once under Unofficial, with your name. Up to ${STUDENT_EVENTS_PER_DAY} a day.`}
        </p>
      </div>
      <EventForm
        postingAs={organizationAccount ? (account?.organization?.name ?? "Your organization") : null}
        organizations={mine.map((o) => ({ id: o.id, name: o.name, verified: o.verified }))}
        campus={profile?.university?.name ?? null}
      />
    </div>
  );
}
