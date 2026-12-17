import Link from "next/link";
import { BadgeCheck } from "lucide-react";
import { eventHost, type EventSummary } from "@apartment-book/shared";
import { cn } from "@/lib/utils";
import { Avatar } from "@/components/ui/avatar";

/**
 * Who an event is from (migration 82), on its card and its page: the organization and the person who runs its account,
 * or the student who posted it, each a link to its profile; a campus calendar's event says so. `size="page"` is the
 * event page's fuller block, with pictures.
 */
export function EventHostLine({ event, size = "card", className }: { event: Pick<EventSummary, "source" | "organization" | "author">; size?: "card" | "page"; className?: string }) {
  const host = eventHost(event);
  if (host.kind === "calendar") return <span className={className}>{host.name}</span>;

  if (size === "page") {
    const person = host.kind === "organization" ? host.runBy : null;
    return (
      <div className={cn("flex flex-col gap-2", className)} data-testid="event-host">
        <Link href={host.path} className="flex items-center gap-3 rounded-xl px-1 py-1 hover:bg-gray-50">
          <Avatar name={host.name} src={host.avatar_url} size="md" />
          <span className="min-w-0">
            <span className="block text-xs text-gray-500">{host.kind === "organization" ? "Posted by" : "Posted by a student · unofficial"}</span>
            <span className="flex items-center gap-1 text-sm font-semibold text-gray-900">
              <span className="truncate">{host.name}</span>
              {host.kind === "organization" && host.verified ? <BadgeCheck className="h-4 w-4 shrink-0 text-brand-600" aria-label="Verified organization" /> : null}
              {host.kind === "student" ? <span className="truncate font-normal text-gray-500">@{host.person.username}</span> : null}
            </span>
          </span>
        </Link>
        {person ? (
          <Link href={`/profile/${person.id}`} className="flex items-center gap-3 rounded-xl px-1 py-1 hover:bg-gray-50" data-testid="event-run-by">
            <Avatar name={person.full_name} src={person.avatar_url} size="sm" />
            <span className="min-w-0 text-sm text-gray-700">
              Account run by <span className="font-semibold text-gray-900">{person.full_name || `@${person.username}`}</span> <span className="text-gray-500">@{person.username}</span>
            </span>
          </Link>
        ) : null}
      </div>
    );
  }

  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1", className)} data-testid="event-host">
      <Link href={host.path} className="inline-flex min-w-0 items-center gap-1 font-medium text-gray-800 hover:underline">
        <span className="truncate">{host.name}</span>
        {host.kind === "organization" && host.verified ? <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-brand-600" aria-label="Verified organization" /> : null}
      </Link>
      {host.kind === "organization" && host.runBy ? (
        <span className="truncate text-gray-500">
          · run by{" "}
          <Link href={`/profile/${host.runBy.id}`} className="hover:underline">
            @{host.runBy.username}
          </Link>
        </span>
      ) : null}
      {host.kind === "student" ? <span className="truncate text-gray-500">@{host.person.username}</span> : null}
    </span>
  );
}
