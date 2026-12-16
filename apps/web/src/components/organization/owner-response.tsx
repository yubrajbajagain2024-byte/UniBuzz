"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { respondOrganizationHandoverAction, respondOrganizationOwnershipAction } from "@/lib/actions/organization";
import { Button } from "@/components/ui/button";

/**
 * For the person an organization named as its owner: Accept or Decline while they are asked; Step down afterwards
 * (asked twice, since the organization is unverified, and its events wait, until another owner accepts).
 *
 * A hand-over asks two people, each here: "handover" is the person asked to take the account, "release" the owner in
 * place, who agrees to hand it over or keeps it. It happens once both agreed; `answered` says this person already has,
 * and `other` names the other one.
 */
export function OwnerResponse({
  organizationId,
  name,
  status,
  answered = false,
  other,
}: {
  organizationId: string;
  name: string;
  status: "invited" | "accepted" | "handover" | "release";
  answered?: boolean;
  other?: string | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const answer = (accept: boolean) =>
    start(async () => {
      setError(null);
      const result = await (status === "handover" || status === "release" ? respondOrganizationHandoverAction : respondOrganizationOwnershipAction)(organizationId, accept);
      if (result.error) setError(result.error);
      else {
        setConfirming(false);
        router.refresh();
      }
    });

  if (status === "release") {
    return (
      <div className="flex flex-col gap-3 rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200" data-testid="owner-release">
        <p className="text-sm text-gray-900">
          <span className="font-semibold">
            {name} asks to hand its account to {other ? `@${other}` : "someone else"}.
          </span>{" "}
          {answered
            ? "You agreed. It changes hands once they accept too; until then you are still its owner."
            : "Nothing changes unless you agree. Accept only if they now run this organization: their name replaces yours on its profile and on every event it posts."}
        </p>
        {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
        <div className="flex gap-2">
          {answered ? null : (
            <Button onClick={() => answer(true)} loading={pending} data-testid="owner-release-accept">
              Hand it over
            </Button>
          )}
          <Button variant="secondary" onClick={() => answer(false)} disabled={pending} data-testid="owner-release-decline">
            {answered ? "Keep the account after all" : "Keep the account"}
          </Button>
        </div>
      </div>
    );
  }

  if (status === "handover" && answered) {
    return (
      <div className="flex flex-col gap-3 rounded-2xl bg-brand-50 p-4 ring-1 ring-brand-100" data-testid="owner-handover-waiting">
        <p className="text-sm text-gray-900">
          <span className="font-semibold">You accepted {name}&apos;s account.</span> It becomes yours once its owner agrees too, or UniBuzz staff do for an owner who cannot be reached.
        </p>
        {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => answer(false)} loading={pending} data-testid="owner-decline">
            Decline after all
          </Button>
        </div>
      </div>
    );
  }

  if (status === "invited" || status === "handover") {
    return (
      <div className="flex flex-col gap-3 rounded-2xl bg-brand-50 p-4 ring-1 ring-brand-100" data-testid={status === "handover" ? "owner-handover" : "owner-invitation"}>
        <p className="text-sm text-gray-900">
          <span className="font-semibold">{status === "handover" ? `${name} asks you to take its account over.` : `${name} named you as its account owner.`}</span>{" "}
          {status === "handover"
            ? "Accept only if you now run this organization on UniBuzz: once its owner agrees too, your name replaces theirs on its profile and on every event it posts, and you answer for what it does."
            : "Accept only if you run this organization on UniBuzz: your name is shown on its profile and on every event it posts, and you answer for what it does."}
        </p>
        {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
        <div className="flex gap-2">
          <Button onClick={() => answer(true)} loading={pending} data-testid="owner-accept">
            Accept
          </Button>
          <Button variant="secondary" onClick={() => answer(false)} disabled={pending} data-testid="owner-decline">
            Decline
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 text-xs text-gray-500" data-testid="owner-accepted">
      {confirming ? (
        <div className="flex flex-col gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200">
          <p>Step down as the owner of {name}? It is unverified, and its events are hidden, until another owner accepts and UniBuzz staff approve it again.</p>
          {error ? <p role="alert" className="text-red-600">{error}</p> : null}
          <div className="flex gap-2">
            <Button variant="danger" size="sm" onClick={() => answer(false)} loading={pending} data-testid="owner-step-down-confirm">
              Step down
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setConfirming(false)} disabled={pending}>
              Stay
            </Button>
          </div>
        </div>
      ) : (
        <p>
          You are this organization&apos;s account owner.{" "}
          <button type="button" onClick={() => setConfirming(true)} className="font-semibold text-gray-700 underline-offset-2 hover:underline" data-testid="owner-step-down">
            Step down
          </button>
        </p>
      )}
    </div>
  );
}
