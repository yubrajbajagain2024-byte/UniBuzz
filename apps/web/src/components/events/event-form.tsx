"use client";

import { useActionState } from "react";
import { EVENT_CATEGORIES, EVENT_DESCRIPTION_MAX, EVENT_LOCATION_MAX, EVENT_TITLE_MAX } from "@apartment-book/shared";
import { createEventAction } from "@/lib/actions/events";
import { Button } from "@/components/ui/button";
import { Field, FormMessage } from "@/components/ui/field";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/input";

/**
 * The website's event form. `postingAs` is set for an organization account (its events are its organization's, so
 * there is nothing to choose); a student chooses between their own, unofficial event and an organization they belong to.
 * Times are typed on the campus's clock and read so by the server.
 */
export function EventForm({ postingAs, organizations, campus }: { postingAs: string | null; organizations: { id: string; name: string; verified: boolean }[]; campus: string | null }) {
  const [state, action, pending] = useActionState(createEventAction, null);
  const err = state?.fieldErrors;
  const value = (key: string) => state?.values?.[key] ?? "";

  return (
    <form action={action} className="flex flex-col gap-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-200" data-testid="event-form">
      <FormMessage error={state?.error} />
      {postingAs === null && organizations.length > 0 ? (
        <Field label="Post as" htmlFor="organizationId" error={err?.organizationId} hint="An organization's events are official once UniBuzz staff verified it.">
          <Select id="organizationId" name="organizationId" defaultValue={value("organizationId")}>
            <option value="">Myself (unofficial)</option>
            {organizations.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
                {o.verified ? "" : " (awaiting verification)"}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      <Field label="Title" htmlFor="title" error={err?.title} required>
        <Input id="title" name="title" required minLength={3} maxLength={EVENT_TITLE_MAX} defaultValue={value("title")} />
      </Field>
      <Field label="Category" htmlFor="category" error={err?.category} required>
        <Select id="category" name="category" required defaultValue={value("category") || "social"}>
          {EVENT_CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Starts" htmlFor="startsAt" error={err?.startsAt} hint={campus ? `On ${campus}'s clock.` : undefined} required>
          <Input id="startsAt" name="startsAt" type="datetime-local" required defaultValue={value("startsAt")} />
        </Field>
        <Field label="Ends (optional)" htmlFor="endsAt" error={err?.endsAt}>
          <Input id="endsAt" name="endsAt" type="datetime-local" defaultValue={value("endsAt")} />
        </Field>
      </div>
      <Checkbox name="allDay" label="All day" defaultChecked={value("allDay") === "on"} />
      <Field label="Where" htmlFor="location" error={err?.location}>
        <Input id="location" name="location" maxLength={EVENT_LOCATION_MAX} defaultValue={value("location")} placeholder="A building, room or address" />
      </Field>
      <Field label="About this event" htmlFor="description" error={err?.description}>
        <Textarea id="description" name="description" rows={5} maxLength={EVENT_DESCRIPTION_MAX} defaultValue={value("description")} />
      </Field>
      <Field label="Registration link (optional)" htmlFor="registrationUrl" error={err?.registrationUrl}>
        <Input id="registrationUrl" name="registrationUrl" type="url" inputMode="url" placeholder="https://" defaultValue={value("registrationUrl")} />
      </Field>
      <p className="text-xs text-gray-500">Events follow the Community Guidelines. Add a picture, or edit the event later, in the UniBuzz app.</p>
      <div className="flex justify-end">
        <Button type="submit" size="lg" loading={pending}>
          Post event
        </Button>
      </div>
    </form>
  );
}
