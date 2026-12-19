"use client";

import { useState, useTransition } from "react";
import { OWNERSHIP_TRANSFER_LIMITS } from "@apartment-book/shared";
import { decideOrganizationHandoverAction } from "@/lib/console/staff-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * An organization's change of owner that is waiting (migration 89). Staff approve its first step only in the place of
 * an owner who cannot approve (`mayApprove`: the account deleted, deactivated or no longer verified), and only with
 * the reason written here: it is kept with the request and in the audit log, and the database refuses an approval
 * without one. The organization's code and the new owner's acceptance still follow. Staff may end any request; a note
 * is optional for that.
 */
export function HandoverReview({ id, mayApprove }: { id: string; mayApprove: boolean }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const reasonGiven = note.trim().length >= OWNERSHIP_TRANSFER_LIMITS.reasonMin;

  function act(approve: boolean) {
    setError(null);
    start(async () => {
      const res = await decideOrganizationHandoverAction({ id, approve, note });
      if (!res.ok) setError(res.error);
      else if (res.data.status === "expired" || res.data.status === "voided") setDone("This request had already ended · nothing changed");
      else setDone(approve ? "Approved in the owner's place · the organization confirms its code next" : "Ended · the owner stays the same");
    });
  }

  if (done) return <span className="text-sm text-green-700">{done}</span>;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={mayApprove ? "Reason for approving in the owner's place (required, kept in the audit log)" : "Note for the audit log (optional)"}
          className="h-8 min-w-48 flex-1 text-xs"
          maxLength={500}
        />
        {mayApprove ? (
          <Button
            type="button"
            size="sm"
            disabled={pending || !reasonGiven}
            title={reasonGiven ? "Approve in the owner's place. The organization's code and the new owner's acceptance still follow." : "Write the reason first."}
            onClick={() => act(true)}
            data-testid="organization-handover-approve"
          >
            Approve in the owner&apos;s place
          </Button>
        ) : null}
        <Button type="button" variant="ghost" size="sm" className="text-red-600 hover:bg-red-50" disabled={pending} onClick={() => act(false)} data-testid="organization-handover-end">
          End the request
        </Button>
      </div>
      {error ? <p className="text-xs text-red-600">{error}</p> : null}
    </div>
  );
}
