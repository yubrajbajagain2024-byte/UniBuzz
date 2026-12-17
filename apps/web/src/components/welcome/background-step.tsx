"use client";

import { useActionState } from "react";
import { BACKGROUND_MAX, BACKGROUND_VISIBILITY, type Background } from "@apartment-book/shared";
import { saveBackgroundAction } from "@/lib/actions/onboarding";
import { Button } from "@/components/ui/button";
import { Field, FormMessage } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { StepFooter } from "./welcome-shell";

/** The two choices for one field. "Suggestions only" is checked unless the person chose to show it. */
function VisibilityChoice({ name, shown, label }: { name: string; shown: boolean; label: string }) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="sr-only">{label}</legend>
      {(["hidden", "shown"] as const).map((choice) => (
        <label key={choice} className="flex cursor-pointer items-start gap-2 text-sm text-gray-800">
          <input type="radio" name={name} value={choice === "shown" ? "on" : "off"} defaultChecked={(choice === "shown") === shown} className="mt-0.5 h-4 w-4 border-gray-300 text-brand-600 focus:ring-brand-500" />
          <span>
            <span className="font-medium">{BACKGROUND_VISIBILITY[choice].label}</span>
            <span className="block text-xs text-gray-500">{BACKGROUND_VISIBILITY[choice].description}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/**
 * Step 5: hometown and high school, both optional and both personal. Each has its own choice, "Suggestions only" (the
 * default) or "Show on my profile": the database holds the two apart from the profile and hands out only what is
 * shown (migration 84).
 */
export function BackgroundStep({ background }: { background: Background }) {
  const [state, action, pending] = useActionState(saveBackgroundAction, null);
  const v = state?.values;
  const shown = (key: "hometownVisible" | "highSchoolVisible") => (v ? v[key] === "on" : background[key]);
  return (
    <form action={action} className="flex flex-col gap-6">
      <FormMessage error={state?.error} />
      <div className="flex flex-col gap-3">
        <Field label="Hometown (optional)" htmlFor="hometown" error={state?.fieldErrors?.hometown} hint="City and state, or city and country.">
          <Input id="hometown" name="hometown" maxLength={BACKGROUND_MAX} autoComplete="off" defaultValue={v?.hometown ?? background.hometown ?? ""} placeholder="Austin, TX" />
        </Field>
        <VisibilityChoice key={`town:${shown("hometownVisible")}`} name="hometownVisible" shown={shown("hometownVisible")} label="Who sees your hometown" />
      </div>
      <div className="flex flex-col gap-3">
        <Field label="High school (optional)" htmlFor="highSchool" error={state?.fieldErrors?.highSchool}>
          <Input id="highSchool" name="highSchool" maxLength={BACKGROUND_MAX} autoComplete="off" defaultValue={v?.highSchool ?? background.highSchool ?? ""} placeholder="Westlake High School" />
        </Field>
        <VisibilityChoice key={`school:${shown("highSchoolVisible")}`} name="highSchoolVisible" shown={shown("highSchoolVisible")} label="Who sees your high school" />
      </div>
      <StepFooter step="background">
        <Button type="submit" loading={pending} data-testid="welcome-continue">
          Continue
        </Button>
      </StepFooter>
    </form>
  );
}
