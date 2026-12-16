"use client";

import { useState, useTransition } from "react";
import { decideOrganizationHandoverAction } from "@/lib/console/staff-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * An organization's hand-over that is waiting: agree in place of an owner who cannot be reached (the person asked still
 * has to accept), or refuse it; an optional note for the audit row. `released`: the owner's side has agreed already,
 * so only Refuse is left.
 */
export function HandoverReview({ id, released }: { id: string; released: boolean }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function act(approve: boolean) {
    setError(null);
    start(async () => {
      const res = await decideOrganizationHandoverAction({ id, approve, note });
      if (!res.ok) setError(res.error);
      else setDone(!approve ? "Refused · the owner stays the same" : res.data.status === "handed_over" ? "Approved · the account has its new owner" : "Approved · waiting for the person asked to accept");
    });
  }

  if (done) return <span className="text-sm text-green-700">{done}</span>;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note for the audit log (optional)" className="h-8 min-w-48 flex-1 text-xs" maxLength={2000} />
        {released ? null : (
          <Button type="button" size="sm" disabled={pending} title="Agree in place of an owner who cannot be reached. The person asked still has to accept." onClick={() => act(true)}>
            Approve for the owner
          </Button>
        )}
        <Button type="button" variant="ghost" size="sm" className="text-red-600 hover:bg-red-50" disabled={pending} onClick={() => act(false)}>
          Refuse
        </Button>
      </div>
      {error ? <p className="text-xs text-red-600">{error}</p> : null}
    </div>
  );
}
