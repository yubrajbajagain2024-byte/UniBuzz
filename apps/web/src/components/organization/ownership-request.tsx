"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  OWNERSHIP_TRANSFER_OWNER_INTRO,
  organizationAccountToOpenCard,
  ownershipCardForNewOwner,
  ownershipCardForOwner,
  type OrganizationAccountToOpen,
  type OrganizationHandoverInvitation,
} from "@apartment-book/shared";
import {
  acceptOwnershipTransferAction,
  approveOrganizationAccountAction,
  approveOwnershipTransferAction,
  cancelOwnershipTransferAction,
  startOwnershipTransferAction,
  type TransferActionResult,
} from "@/lib/actions/organization";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

function Said({ said }: { said: TransferActionResult | null }) {
  if (!said) return null;
  return (
    <p role={said.ok ? "status" : "alert"} className={said.ok ? "text-sm text-green-700" : "text-sm text-red-600"} data-testid="transfer-said">
      {said.message}
    </p>
  );
}

/**
 * A change of owner (migration 89), for one of its two people on the organization's page. The owner in place
 * approves here with their password typed again: the first of three confirmations, and the only one they give. The
 * person asked accepts here, last, once the owner's side approved and the organization confirmed its code. Either
 * cancels it until it happens; an owner whose account cannot approve is told staff decide in their place, and is
 * offered nothing. What each reads, and what they can do, is the shared card's (packages/shared).
 */
export function OwnershipRequest({ organizationId, name, request, endsIn }: { organizationId: string; name: string; request: OrganizationHandoverInvitation; endsIn: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [said, setSaid] = useState<TransferActionResult | null>(null);
  const [password, setPassword] = useState("");
  const owner = request.side === "current";
  const card = owner ? ownershipCardForOwner(name, request, request.next_owner ? `@${request.next_owner.username}` : "someone else") : ownershipCardForNewOwner(name, request);
  const run = (step: () => Promise<TransferActionResult>) =>
    start(async () => {
      const result = await step();
      setSaid(result);
      setPassword("");
      router.refresh();
    });
  return (
    <div className={`flex flex-col gap-3 rounded-2xl p-4 ring-1 ${owner ? "bg-amber-50 ring-amber-200" : "bg-brand-50 ring-brand-100"}`} data-testid={owner ? "owner-release" : "owner-handover"} data-step={request.step ?? "owner"}>
      <p className="text-sm text-gray-900">
        <span className="font-semibold">{card.title}.</span> {card.body} {endsIn}
      </p>
      {card.action === "approve" ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => approveOwnershipTransferAction(organizationId, password));
          }}
        >
          <Field label="Your password" htmlFor="owner-release-password" className="min-w-0 flex-1">
            <Input id="owner-release-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Button type="submit" loading={pending} disabled={!password} data-testid="owner-release-accept">
            Approve
          </Button>
        </form>
      ) : null}
      <div className="flex gap-2">
        {card.action === "accept" ? (
          <Button onClick={() => run(() => acceptOwnershipTransferAction(organizationId))} loading={pending} data-testid="owner-accept">
            Accept
          </Button>
        ) : null}
        {card.canCancel ? (
          <Button variant="secondary" onClick={() => run(() => cancelOwnershipTransferAction(organizationId))} disabled={pending} data-testid={owner ? "owner-release-decline" : "owner-decline"}>
            {owner ? "Cancel the request" : "Decline"}
          </Button>
        ) : null}
      </div>
      <Said said={said} />
    </div>
  );
}

/**
 * For the owner, from their own account, while the organization's account is closed (migration 89): after they became
 * the owner, and after any later change of its password. The account opens with a password they approve here: the
 * code the account shows for that password, and their own password typed again. A password they did not set is one
 * they do not approve; the account then stays closed, and nothing of the organization's is lost.
 */
export function OrganizationAccountToOpenCard({ account }: { account: OrganizationAccountToOpen | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [said, setSaid] = useState<TransferActionResult | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  // Approved, the account waits no longer and the form goes with it. What was said stays: it is the owner's only word
  // that it worked and what to do next, and the page is refreshed in the same moment the answer arrives.
  if (!account) {
    return said?.ok ? (
      <div className="rounded-2xl bg-green-50 px-4 py-3 ring-1 ring-green-200" data-testid="organization-account-opened">
        <Said said={said} />
      </div>
    ) : null;
  }
  const card = organizationAccountToOpenCard(account);
  return (
    <form
      className="flex flex-col gap-3 rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200"
      data-testid="organization-account-to-open"
      data-why={account.why}
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const result = await approveOrganizationAccountAction(account.id, code, password);
          setSaid(result);
          setPassword("");
          if (result.ok) setCode("");
          router.refresh();
        });
      }}
    >
      <p className="text-sm text-gray-900">
        <span className="font-semibold">{card.title}.</span> {card.body}
      </p>
      <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-gray-800">
        {card.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Code from the organization's account" htmlFor="account-open-code" className="min-w-0 flex-1">
          <Input id="account-open-code" inputMode="numeric" autoComplete="off" placeholder="1234 5678" maxLength={12} required value={code} onChange={(e) => setCode(e.target.value)} />
        </Field>
        <Field label="Your password" htmlFor="account-open-password" className="min-w-0 flex-1">
          <Input id="account-open-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Button type="submit" loading={pending} disabled={!password || code.replace(/\s+/g, "").length !== 8} data-testid="organization-account-approve">
          Approve the password
        </Button>
      </div>
      <Said said={said} />
    </form>
  );
}

/**
 * For the owner of an open organization, from their own account: hand it to someone else. Asking takes their password
 * and is their approval; the organization's code and the new owner's acceptance follow. Folded away until asked for.
 */
export function OwnershipStart({ organizationId, name }: { organizationId: string; name: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [said, setSaid] = useState<TransferActionResult | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  if (!open) {
    return (
      <div className="flex flex-col gap-1 text-xs text-gray-500">
        <p>
          <button type="button" onClick={() => setOpen(true)} className="font-semibold text-gray-700 underline-offset-2 hover:underline" data-testid="owner-transfer-open">
            Hand {name} to someone else
          </button>
        </p>
        <Said said={said} />
      </div>
    );
  }
  return (
    <form
      className="flex flex-col gap-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200"
      data-testid="owner-transfer-start"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const result = await startOwnershipTransferAction(organizationId, username, password);
          setSaid(result);
          setPassword("");
          if (result.ok) {
            setOpen(false);
            setUsername("");
          }
          router.refresh();
        });
      }}
    >
      <p>{OWNERSHIP_TRANSFER_OWNER_INTRO}</p>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="New owner's UniBuzz username" htmlFor="owner-transfer-username" className="min-w-0 flex-1">
          <Input id="owner-transfer-username" required autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="@username" value={username} onChange={(e) => setUsername(e.target.value)} />
        </Field>
        <Field label="Your password" htmlFor="owner-transfer-password" className="min-w-0 flex-1">
          <Input id="owner-transfer-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" loading={pending} disabled={!password || username.trim().length < 2} data-testid="owner-transfer-ask">
          Ask them
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(false)} disabled={pending}>
          Not now
        </Button>
      </div>
      <Said said={said} />
    </form>
  );
}
