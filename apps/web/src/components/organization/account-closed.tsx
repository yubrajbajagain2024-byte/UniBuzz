"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";
import { formatAccountCode, organizationAccountClosed, type OrganizationAccountAccess } from "@apartment-book/shared";
import { organizationAccountCodeAction, type AccountCodeActionResult } from "@/lib/actions/organization";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

/**
 * What an organization account sees in place of everything else while its session is closed (migration 89): after
 * its owner changed, until the owner approved a new password for it; after its password changed since; and in a
 * session that did not type the approved password. It says why and what to do, takes the account's password, and
 * shows the code the owner enters in their own account. The database decides all of it; the words are the shared ones.
 */
export function OrganizationAccountClosed({ access }: { access: OrganizationAccountAccess }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [password, setPassword] = useState("");
  const [said, setSaid] = useState<AccountCodeActionResult | null>(null);
  const copy = organizationAccountClosed(access);
  const submit = () =>
    start(async () => {
      const result = await organizationAccountCodeAction(password);
      setSaid(result);
      setPassword("");
      router.refresh();
    });
  return (
    <section className="flex flex-col gap-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-amber-200" data-testid="organization-account-closed" data-why={access.why}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
          <Lock className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{copy.title}</h2>
          <p className="text-sm text-gray-700">{copy.body}</p>
        </div>
      </div>
      {copy.steps.length > 0 ? (
        <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-gray-700" data-testid="organization-account-closed-steps">
          {copy.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      ) : null}
      {copy.action ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Field label="This account's password" htmlFor="account-closed-password" className="min-w-0 flex-1">
            <Input id="account-closed-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Button type="submit" loading={pending} disabled={!password} data-testid="organization-account-closed-submit">
            {copy.button}
          </Button>
        </form>
      ) : null}
      {said?.code ? (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-center font-mono text-3xl font-semibold tracking-widest text-gray-900 ring-1 ring-amber-200" data-testid="organization-account-code" aria-label={`Code: ${said.code.split("").join(" ")}`}>
          {formatAccountCode(said.code)}
        </p>
      ) : null}
      {said ? (
        <p role={said.ok ? "status" : "alert"} className={said.ok ? "text-sm text-green-700" : "text-sm text-red-600"} data-testid="organization-account-closed-said">
          {said.message}
        </p>
      ) : null}
    </section>
  );
}
