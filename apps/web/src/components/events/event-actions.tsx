"use client";

import { useState, useTransition } from "react";
import { Flag, Trash2 } from "lucide-react";
import { deleteEventAction } from "@/lib/actions/events";
import { buttonClasses } from "@/components/ui/button";
import { ReportMenu } from "@/components/common/report-block";

/** Report an event (migration 82 files it with Trust & Safety like a post): the reasons open under the button. */
export function EventReport({ eventId }: { eventId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-2" data-testid="event-report">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="inline-flex items-center gap-1.5 self-start rounded-lg px-2 py-1 text-xs font-medium text-gray-500 hover:bg-gray-100 hover:text-gray-800">
        <Flag className="h-3.5 w-3.5" aria-hidden="true" /> Report this event
      </button>
      {open ? <ReportMenu targetType="event" targetId={eventId} onDone={() => setOpen(false)} className="rounded-xl bg-white p-2 shadow-sm ring-1 ring-gray-200" /> : null}
    </div>
  );
}

/** Delete, for the student who posted the event or the organization account it belongs to; asked twice. */
export function EventDelete({ eventId }: { eventId: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (!window.confirm("Delete this event? It is removed for everyone.")) return;
          start(async () => {
            const result = await deleteEventAction(eventId);
            if (result?.error) setError(result.error);
          });
        }}
        className={buttonClasses({ variant: "outline", size: "sm", className: "text-red-700" })}
        data-testid="event-delete"
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete
      </button>
      {error ? <p role="alert" className="text-xs text-red-600">{error}</p> : null}
    </div>
  );
}
