"use client";

import { useActionState } from "react";
import { saveProfileStepAction } from "@/lib/actions/onboarding";
import { AvatarUploader } from "@/components/common/avatar-uploader";
import { Button } from "@/components/ui/button";
import { Field, FormMessage } from "@/components/ui/field";
import { Textarea } from "@/components/ui/input";
import { StepFooter } from "./welcome-shell";

/** Step 6: a photo and a bio. Both can be skipped; this is the last step that asks anything. */
export function ProfileStep({ userId, fullName, avatarUrl, bio }: { userId: string; fullName: string; avatarUrl: string | null; bio: string | null }) {
  const [state, action, pending] = useActionState(saveProfileStepAction, null);
  return (
    <form action={action} className="flex flex-col gap-5">
      <FormMessage error={state?.error} />
      <AvatarUploader name="avatarUrl" userId={userId} initialUrl={avatarUrl} displayName={fullName} />
      <Field label="Bio (optional)" htmlFor="bio" error={state?.fieldErrors?.bio} hint="A few words about you.">
        <Textarea id="bio" name="bio" maxLength={600} defaultValue={state?.values?.bio ?? bio ?? ""} />
      </Field>
      <StepFooter step="profile">
        <Button type="submit" loading={pending} data-testid="welcome-continue">
          Continue
        </Button>
      </StepFooter>
    </form>
  );
}
