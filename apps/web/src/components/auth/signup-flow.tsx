"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { BadgeCheck, BookOpen, GraduationCap, type LucideIcon } from "lucide-react";
import { ACADEMIC_ROLE_OPTIONS, FLOW_STEP_COUNT, flowStepNumber, SIGN_UP_CODE_HINT, SIGN_UP_CODE_SENT, universityForEmail, type AcademicRole } from "@apartment-book/shared";
import { confirmSignUpAction, resendSignUpCodeAction, signUpMemberAction } from "@/lib/actions/onboarding";
import { Divider, GoogleButton } from "@/components/auth/auth-forms";
import { Button } from "@/components/ui/button";
import { Field, FormMessage } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";

/** What the account step needs of a university: enough to name the one an email belongs to. */
export type SignupUniversity = { id: string; name: string; email_domain: string | null };

const ROLE_ICONS: Record<AcademicRole, LucideIcon> = { student: GraduationCap, professor: BookOpen };

/** "Step 2 of 6": the flow counts the same steps on every screen (flowStepNumber). */
export function StepCount({ step }: { step: "role" | "account" }) {
  return (
    <p className="mb-2 text-center text-xs font-semibold uppercase tracking-wide text-gray-500" data-testid="signup-step">
      Step {flowStepNumber(step)} of {FLOW_STEP_COUNT}
    </p>
  );
}

/**
 * Step 1: who is signing up. Two links, so each role's account step has its own address and Back returns here. An
 * organization (a club, a department, the university) registers on its own form, linked underneath.
 */
export function RoleStep() {
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col gap-3" data-testid="signup-roles">
        {ACADEMIC_ROLE_OPTIONS.map((option) => {
          const Icon = ROLE_ICONS[option.value];
          return (
            <li key={option.value}>
              <Link
                href={`/signup?role=${option.value}`}
                className="flex items-center gap-4 rounded-xl border border-gray-200 bg-white p-4 transition-colors hover:border-brand-400 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                data-testid={`signup-role-${option.value}`}
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="text-base font-semibold text-gray-900">{option.label}</span>
                  <span className="text-sm text-gray-600">{option.description}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <nav aria-label="Other account types" className="text-center text-sm text-gray-600" data-testid="signup-kind">
        A club, a department or the university?{" "}
        <Link href="/signup?as=organization" className="font-semibold text-brand-600 hover:underline">
          Register an organization
        </Link>
      </nav>
      <p className="text-center text-sm text-gray-600">
        Already have an account?{" "}
        <Link href="/login" className="font-semibold text-brand-600 hover:underline">
          Log in
        </Link>
      </p>
    </div>
  );
}

/**
 * Step 2: the account. First and last name, the university email and a password; the university is read from the
 * email's domain and shown for confirmation, never asked for. Once the account is made the form asks for the code the
 * confirmation email carries (CodeStep).
 */
export function AccountStep({ role, universities, domains }: { role: AcademicRole; universities: SignupUniversity[]; domains: string[] }) {
  const [state, action, pending] = useActionState(signUpMemberAction, null);
  const [email, setEmail] = useState("");
  // What the person sees typed: the box's own value while they type, what was sent after a refused submit.
  const typed = email || state?.values?.email || "";
  const university = universityForEmail(universities, typed);
  const emailHint = domains.length === 1 ? `Use your @${domains[0]} email address.` : domains.length > 1 ? `Use your university email (${domains.map((d) => `@${d}`).join(", ")}).` : "Use the email your university gave you.";

  if (state?.confirm) return <CodeStep email={state.confirm.email} universityName={universityForEmail(universities, state.confirm.email)?.name ?? null} role={role} />;

  return (
    <div className="flex flex-col gap-4">
      <form action={action} className="flex flex-col gap-4" data-testid="signup-account">
        <input type="hidden" name="role" value={role} />
        <FormMessage error={state?.error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="First name" htmlFor="firstName" error={state?.fieldErrors?.firstName}>
            <Input id="firstName" name="firstName" autoComplete="given-name" required maxLength={40} defaultValue={state?.values?.firstName} />
          </Field>
          <Field label="Last name" htmlFor="lastName" error={state?.fieldErrors?.lastName}>
            <Input id="lastName" name="lastName" autoComplete="family-name" required maxLength={40} defaultValue={state?.values?.lastName} />
          </Field>
        </div>
        <Field label="University email" htmlFor="email" error={state?.fieldErrors?.email} hint={university ? undefined : emailHint}>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            defaultValue={state?.values?.email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={domains[0] ? `you@${domains[0]}` : "you@university.edu"}
            aria-describedby={university ? "signup-university" : undefined}
          />
          {university && !state?.fieldErrors?.email ? (
            <p id="signup-university" role="status" className="flex items-center gap-1.5 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-800" data-testid="signup-university">
              <BadgeCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Your university: <span className="font-semibold">{university.name}</span>
              </span>
            </p>
          ) : null}
        </Field>
        <Field label="Password" htmlFor="password" error={state?.fieldErrors?.password} hint="At least 8 characters.">
          <PasswordInput id="password" name="password" autoComplete="new-password" required minLength={8} />
        </Field>
        <Button type="submit" size="lg" loading={pending}>
          Create account
        </Button>
      </form>
      <Divider />
      {/* Google carries no form: the role chosen here travels in the address the sign-in comes back to. */}
      <GoogleButton next={`/welcome?role=${role}`} />
      <p className="text-center text-sm text-gray-600">
        <Link href="/signup" className="font-semibold text-brand-600 hover:underline">
          Back
        </Link>
        {" · "}
        Already have an account?{" "}
        <Link href="/login" className="font-semibold text-brand-600 hover:underline">
          Log in
        </Link>
      </p>
    </div>
  );
}

/**
 * The email code: entered here, the address is confirmed and the flow goes on signed in. The email's link confirms the
 * same way, for a project whose email carries no code yet and for someone who opens it on another device.
 */
function CodeStep({ email, universityName, role }: { email: string; universityName: string | null; role: AcademicRole }) {
  const [state, confirm, confirming] = useActionState(confirmSignUpAction, null);
  const [resent, resend, resending] = useActionState(resendSignUpCodeAction, null);
  // The newer of the two answers is the one shown.
  const error = state?.error ?? resent?.error;
  return (
    <div className="flex flex-col gap-4" data-testid="signup-code">
      <div className="text-center">
        <h2 className="text-lg font-semibold text-gray-900">Check your email</h2>
        <p className="mt-1 text-sm text-gray-600">
          {SIGN_UP_CODE_SENT} It went to <span className="font-medium text-gray-900">{email}</span>
          {universityName ? (
            <>
              {" "}
              at <span className="font-medium text-gray-900">{universityName}</span>
            </>
          ) : null}
          .
        </p>
      </div>
      <FormMessage error={error} success={error ? undefined : resent?.success} />
      <form action={confirm} className="flex flex-col gap-4">
        <input type="hidden" name="email" value={email} />
        <Field label="Code" htmlFor="code" hint={SIGN_UP_CODE_HINT}>
          <Input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]*" maxLength={12} required autoFocus className="text-center text-lg tracking-[0.3em]" />
        </Field>
        <Button type="submit" size="lg" loading={confirming}>
          Confirm email
        </Button>
      </form>
      <form action={resend} className="flex justify-center">
        <input type="hidden" name="email" value={email} />
        <Button type="submit" variant="ghost" size="sm" loading={resending}>
          Send a new code
        </Button>
      </form>
      <p className="text-center text-sm text-gray-600">
        Wrong address?{" "}
        <Link href={`/signup?role=${role}`} className="font-semibold text-brand-600 hover:underline">
          Start again
        </Link>
        {" · "}
        <Link href="/login?next=%2Fwelcome" className="font-semibold text-brand-600 hover:underline">
          Log in
        </Link>
      </p>
    </div>
  );
}
