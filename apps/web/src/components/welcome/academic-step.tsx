"use client";

import { useActionState } from "react";
import { ACADEMIC_ROLE_OPTIONS, COMMON_MAJORS, type AcademicRole } from "@apartment-book/shared";
import { saveAcademicAction, setAcademicRoleAction } from "@/lib/actions/onboarding";
import { Button } from "@/components/ui/button";
import { Field, FormMessage } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { StepFooter } from "./welcome-shell";

/**
 * Step 3: studies. A student's major, class year (the year they expect to graduate) and, if they like, the year they
 * started; a professor's department and nothing else. Majors are offered while typing so the same major is written
 * the same way, which is what matching people by it rests on. While the flow is open the role can still be put right
 * here (an account made with Google never chose one).
 */
export function AcademicStep({
  role,
  canChangeRole,
  program,
  graduationYear,
  startYear,
  classYears,
  startYears,
}: {
  role: AcademicRole;
  canChangeRole: boolean;
  program: string | null;
  graduationYear: number | null;
  startYear: number | null;
  classYears: number[];
  startYears: number[];
}) {
  const [state, action, pending] = useActionState(saveAcademicAction, null);
  const v = state?.values;
  const professor = role === "professor";
  const other = ACADEMIC_ROLE_OPTIONS.find((o) => o.value !== role)!;
  // A year saved earlier that the list does not offer stays choosable, so opening the step never changes it.
  const withSaved = (years: number[], saved: number | null) => (saved !== null && !years.includes(saved) ? [...years, saved].sort((a, b) => a - b) : years);
  const classValue = v?.graduationYear ?? (graduationYear ?? "").toString();
  const startValue = v?.startYear ?? (startYear ?? "").toString();
  return (
    <div className="flex flex-col gap-4">
      {canChangeRole ? (
        <form action={setAcademicRoleAction} className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-700" data-testid="welcome-role">
          <span>
            You&apos;re signing up as a <span className="font-semibold text-gray-900">{professor ? "professor" : "student"}</span>.
          </span>
          <input type="hidden" name="role" value={other.value} />
          <button type="submit" className="font-semibold text-brand-700 hover:underline">
            I&apos;m a {other.label.toLowerCase()}
          </button>
        </form>
      ) : null}
      <form action={action} className="flex flex-col gap-4">
        <FormMessage error={state?.error} />
        <Field label={professor ? "Department" : "Major"} htmlFor="program" error={state?.fieldErrors?.program} hint={professor ? "The department you teach in." : "Pick one from the list, or type your own."}>
          <Input id="program" name="program" list="welcome-majors" maxLength={120} autoComplete="off" defaultValue={v?.program ?? program ?? ""} placeholder="Computer Science" />
          <datalist id="welcome-majors">
            {COMMON_MAJORS.map((major) => (
              <option key={major} value={major} />
            ))}
          </datalist>
        </Field>
        {professor ? null : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Class of" htmlFor="graduationYear" error={state?.fieldErrors?.graduationYear} hint="The year you expect to graduate.">
              <Select key={`class:${classValue}`} id="graduationYear" name="graduationYear" defaultValue={classValue}>
                <option value="">Choose a year</option>
                {withSaved(classYears, graduationYear).map((year) => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Year you started (optional)" htmlFor="startYear" error={state?.fieldErrors?.startYear}>
              <Select key={`start:${startValue}`} id="startYear" name="startYear" defaultValue={startValue}>
                <option value="">Not set</option>
                {withSaved(startYears, startYear).map((year) => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        )}
        <StepFooter step="academic">
          <Button type="submit" loading={pending} data-testid="welcome-continue">
            Continue
          </Button>
        </StepFooter>
      </form>
    </div>
  );
}
