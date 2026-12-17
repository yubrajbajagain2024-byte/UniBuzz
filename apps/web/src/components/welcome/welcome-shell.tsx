import Link from "next/link";
import type { ReactNode } from "react";
import { FLOW_STEP_COUNT, flowStepNumber, nextWelcomeStep, previousWelcomeStep, welcomeStepCopy, type AcademicRole, type WelcomeStep } from "@apartment-book/shared";
import { finishOnboardingAction } from "@/lib/actions/onboarding";
import { Button, LinkButton } from "@/components/ui/button";

/**
 * The frame every step of the flow after the account sits in: where the person is ("Step 4 of 6"; the two "to
 * follow" screens come after sign-up and say so), what the step asks, and the way out. While the flow is open that is
 * "Finish later", which ends it and opens Home (the prompt there asks for what was skipped); someone who came back
 * from the prompt gets "Close".
 */
export function WelcomeShell({ step, role, onboarded, children }: { step: WelcomeStep; role: AcademicRole; onboarded: boolean; children: ReactNode }) {
  const copy = welcomeStepCopy(step, role);
  const number = flowStepNumber(step);
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-5" data-testid="welcome-step" data-step={step}>
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">{number ? `Step ${number} of ${FLOW_STEP_COUNT}` : "You're in"}</p>
        {onboarded ? (
          <Link href="/" className="text-sm font-semibold text-gray-600 hover:text-gray-900 hover:underline">
            Close
          </Link>
        ) : (
          <form action={finishOnboardingAction}>
            <button type="submit" className="text-sm font-semibold text-gray-600 hover:text-gray-900 hover:underline" data-testid="welcome-finish-later">
              Finish later
            </button>
          </form>
        )}
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-200" role="progressbar" aria-label="Sign-up progress" aria-valuemin={1} aria-valuemax={FLOW_STEP_COUNT} aria-valuenow={number ?? FLOW_STEP_COUNT}>
        <div className="h-full rounded-full bg-brand-600 bg-aurora" style={{ width: `${((number ?? FLOW_STEP_COUNT) / FLOW_STEP_COUNT) * 100}%` }} />
      </div>
      <div>
        <h1 className="text-2xl font-bold text-gray-900">{copy.title}</h1>
        <p className="mt-1 text-sm text-gray-600">{copy.body}</p>
      </div>
      <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-200 sm:p-6">{children}</div>
    </div>
  );
}

/**
 * The foot of a step: Back, Skip and the step's own main button (`children`). Skip opens the next step and saves
 * nothing; on the last step it is not offered, since its main button ends the flow.
 */
export function StepFooter({ step, skip = true, children }: { step: WelcomeStep; skip?: boolean; children: ReactNode }) {
  const back = previousWelcomeStep(step);
  const next = nextWelcomeStep(step);
  return (
    <div className="mt-6 flex items-center justify-between gap-3">
      {back ? (
        <LinkButton href={`/welcome/${back}`} variant="ghost" size="md">
          Back
        </LinkButton>
      ) : (
        <span />
      )}
      <div className="flex items-center gap-2">
        {skip && next ? (
          <LinkButton href={`/welcome/${next}`} variant="ghost" size="md" data-testid="welcome-skip">
            Skip
          </LinkButton>
        ) : null}
        {children}
      </div>
    </div>
  );
}

/** The last step's main button: ends the flow (or, for someone who came back from the prompt, just closes it). */
export function FinishButton({ onboarded }: { onboarded: boolean }) {
  if (onboarded) {
    return (
      <LinkButton href="/" size="md">
        Done
      </LinkButton>
    );
  }
  return (
    <form action={finishOnboardingAction}>
      <Button type="submit" size="md" data-testid="welcome-finish">
        Finish
      </Button>
    </form>
  );
}
