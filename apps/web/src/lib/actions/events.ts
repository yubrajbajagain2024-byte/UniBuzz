"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createEvent, deleteEvent, eventFormSchema, eventPath, flattenZodError, getUniversityTimeZone, recordEventClick, toggleEventSave, toggleOrganizationFollow, wallTimeToUtc, type FieldErrors } from "@apartment-book/shared";
import { getCurrentProfile, getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { errorMessage, formToObject } from "@/lib/utils";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Bookmark an event or take the bookmark back; the Events pages and the event's own page are server-rendered, so they re-render. */
export async function toggleEventSaveAction(eventId: string): Promise<{ saved: boolean; error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { saved: false, error: "Log in to save events." };
  if (!UUID.test(eventId)) return { saved: false, error: "That event is not available." };
  try {
    const saved = await toggleEventSave(await createClient(), user.id, eventId);
    revalidatePath("/events");
    revalidatePath("/events/saved");
    revalidatePath(`/events/${eventId}`);
    return { saved };
  } catch {
    return { saved: false, error: "Could not update your saved events." };
  }
}

/** Follow an organization or stop; the For you ranking reads follows, so the Events pages re-render. */
export async function toggleOrganizationFollowAction(organizationId: string): Promise<{ following: boolean; error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { following: false, error: "Log in to follow organizations." };
  if (!UUID.test(organizationId)) return { following: false, error: "That organization is not available." };
  try {
    const following = await toggleOrganizationFollow(await createClient(), user.id, organizationId);
    revalidatePath("/events");
    revalidatePath(`/organizations/${organizationId}`);
    return { following };
  } catch {
    return { following: false, error: "Could not update the follow." };
  }
}

/** Counts an open, a registration tap or a share for the ranking; signed out it counts nothing, and it never fails the page. */
export async function recordEventClickAction(eventId: string, kind: "open" | "register" | "share"): Promise<void> {
  const user = await getCurrentUser();
  if (!user || !UUID.test(eventId)) return;
  await recordEventClick(await createClient(), eventId, kind);
}

export type EventFormState = { error?: string; fieldErrors?: FieldErrors; values?: Record<string, string> } | null;

/**
 * A date and time as a datetime-local input sends it ("2026-12-20T18:30"), read on the campus's clock: the server's
 * own zone (UTC) would put every event hours off. Anything else goes on unchanged for the schema to refuse.
 */
function campusInstant(raw: string, timeZone: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(raw);
  if (!m) return raw;
  const [year, month, day, hour, minute] = m.slice(1).map(Number) as [number, number, number, number, number];
  return new Date(wallTimeToUtc({ year, month, day, hour, minute, second: 0 }, timeZone)).toISOString();
}

/**
 * Posts an event (migration 82). With an organization chosen it is that organization's; without one the database
 * decides: an organization account's event is its organization's and official, a student's is their own and
 * unofficial, on their verified campus, five a day at most. Times are the campus's.
 */
export async function createEventAction(_prev: EventFormState, formData: FormData): Promise<EventFormState> {
  const values: Record<string, string> = {};
  for (const key of ["organizationId", "title", "category", "startsAt", "endsAt", "allDay", "location", "description", "registrationUrl"]) values[key] = String(formData.get(key) ?? "");
  const [user, profile] = await Promise.all([getCurrentUser(), getCurrentProfile()]);
  if (!user) return { error: "Log in to post an event.", values };
  const supabase = await createClient();
  const timeZone = (await getUniversityTimeZone(supabase, profile?.university_id)) ?? "America/Chicago";
  const raw = formToObject(formData);
  const parsed = eventFormSchema.safeParse({
    ...raw,
    startsAt: values.startsAt ? campusInstant(values.startsAt, timeZone) : "",
    endsAt: values.endsAt ? campusInstant(values.endsAt, timeZone) : "",
  });
  if (!parsed.success) {
    return { error: "Please fix the highlighted fields.", fieldErrors: flattenZodError(parsed.error).fieldErrors, values };
  }
  let id: string;
  try {
    id = (await createEvent(supabase, parsed.data)).id;
  } catch (error) {
    const message = errorMessage(error);
    // A campus is proved by a university address (or, for an organization, by staff): the database's refusal is a policy name.
    return { error: /row-level security/i.test(message) ? "Events are posted by verified students and approved organizations. Check that your account is verified on your campus." : message, values };
  }
  revalidatePath("/events");
  redirect(eventPath(id));
}

/** The author of a student's event, or an organization's own people, take an event down. */
export async function deleteEventAction(eventId: string): Promise<{ error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { error: "Log in to delete an event." };
  if (!UUID.test(eventId)) return { error: "That event is not available." };
  try {
    await deleteEvent(await createClient(), { id: eventId, image_url: null }, user.id);
  } catch (error) {
    return { error: errorMessage(error) };
  }
  revalidatePath("/events");
  redirect("/events?view=unofficial");
}
