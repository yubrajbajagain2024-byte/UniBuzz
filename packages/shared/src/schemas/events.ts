import { z } from "zod";
import {
  EVENT_CATEGORY_VALUES,
  EVENT_DESCRIPTION_MAX,
  EVENT_LOCATION_MAX,
  EVENT_TITLE_MAX,
  ORGANIZATION_ADDRESS_MAX,
  ORGANIZATION_DESCRIPTION_MAX,
  ORGANIZATION_KIND_VALUES,
  ORGANIZATION_NAME_MAX,
  ORGANIZATION_PHONE_MAX,
  ORGANIZATION_SERVICE_MAX,
  ORGANIZATION_SERVICES_MAX,
} from "../constants";
import { PASSWORD_MAX, PASSWORD_MIN } from "../auth";
import { businessHoursSchema } from "./hours";
import { formBoolean, optionalText, optionalUrl } from "./common";

const emptyToUndefined = (value: unknown) => (typeof value === "string" && value.trim() === "" ? undefined : value);
/** An ISO instant from the app's date pickers or a datetime-local input. */
const instant = z.preprocess(
  (v) => (typeof v === "string" && v.trim() !== "" ? new Date(v).toISOString() : v),
  z.string().refine((s) => Number.isFinite(Date.parse(s)), "Pick a date and time"),
);
const optionalInstant = z.preprocess(emptyToUndefined, instant.optional());
/** An https link only: the organization's website shows on its page, and a plain http one would be a mixed-content warning. */
const optionalHttpsUrl = z.preprocess(emptyToUndefined, z.url({ protocol: /^https$/, error: "Enter a link starting with https://" }).max(500).optional());

/**
 * An event someone publishes or edits (the database stamps the campus, the author, the source and the status). With an
 * organization it is that organization's; without one it is the student's own, unofficial (migration 82). An
 * organization account leaves it out too: the database knows its organization.
 */
export const eventFormSchema = z
  .object({
    organizationId: z.preprocess(emptyToUndefined, z.uuid({ error: "Pick the organization this event is for" }).optional()),
    title: z.string().trim().min(3, "Give the event a title").max(EVENT_TITLE_MAX),
    description: optionalText(EVENT_DESCRIPTION_MAX),
    startsAt: instant,
    endsAt: optionalInstant,
    allDay: formBoolean,
    location: optionalText(EVENT_LOCATION_MAX),
    category: z.enum(EVENT_CATEGORY_VALUES, { error: "Pick a category" }),
    imageUrl: optionalUrl,
    registrationUrl: optionalUrl,
    cancelled: formBoolean.optional(),
  })
  .refine((v) => !v.endsAt || Date.parse(v.endsAt) > Date.parse(v.startsAt), { message: "The event must end after it starts", path: ["endsAt"] });
export type EventFormInput = z.infer<typeof eventFormSchema>;

export const organizationFormSchema = z.object({
  name: z.string().trim().min(2, "Give the organization its name").max(ORGANIZATION_NAME_MAX),
  kind: z.enum(ORGANIZATION_KIND_VALUES, { error: "Pick what kind of organization this is" }),
  description: optionalText(ORGANIZATION_DESCRIPTION_MAX),
  website: optionalHttpsUrl,
  avatarUrl: optionalUrl,
});
export type OrganizationFormInput = z.infer<typeof organizationFormSchema>;

/** A username as people type it: with or without the @. */
const ownerUsername = z.string().trim().transform((v) => v.replace(/^@+/, "")).pipe(z.string().min(2, "Enter your owner's UniBuzz username").max(40));
/** Services as a form sends them: one a line (or a list already), trimmed, without blanks or repeats. */
const services = z.preprocess(
  (v) => (typeof v === "string" ? v.split(/\r?\n|,/) : v),
  z.array(z.string()).transform((list) => [...new Set(list.map((s) => s.trim().slice(0, ORGANIZATION_SERVICE_MAX)).filter(Boolean))].slice(0, ORGANIZATION_SERVICES_MAX)),
);
const optionalEmail = z.preprocess(emptyToUndefined, z.email("Enter a valid email address").max(320).optional());

/**
 * What an organization says about itself (migration 82): on its sign-up, and when it edits its details. Hours follow
 * the business hours format (migration 57) and are optional, like the services.
 */
export const organizationDetailsSchema = z.object({
  name: z.string().trim().min(2, "Give the organization its name").max(ORGANIZATION_NAME_MAX),
  kind: z.enum(ORGANIZATION_KIND_VALUES, { error: "Pick what kind of organization this is" }),
  description: optionalText(ORGANIZATION_DESCRIPTION_MAX),
  website: optionalHttpsUrl,
  contactEmail: optionalEmail,
  phone: optionalText(ORGANIZATION_PHONE_MAX),
  address: optionalText(ORGANIZATION_ADDRESS_MAX),
  services: services.optional(),
  hours: businessHoursSchema.nullable().optional(),
  avatarUrl: optionalUrl,
  /** Only while the organization has not been made yet (a sign-up that named no campus). */
  universityId: z.preprocess(emptyToUndefined, z.uuid().optional()),
});
export type OrganizationDetailsInput = z.infer<typeof organizationDetailsSchema>;

/**
 * The organization sign-up, beside the student one: any address (a club may have only a Gmail or Outlook mailbox), the
 * campus it belongs to, its details, and the UniBuzz username of the verified student or staff member who answers for
 * it. That person is asked to accept, and staff approve the organization before its account opens.
 */
const signInEmail = z.string().trim().toLowerCase().pipe(z.email("Enter the organization's email address").max(320));
const newPassword = z.string().min(PASSWORD_MIN, `Password must be at least ${PASSWORD_MIN} characters`).max(PASSWORD_MAX);
const campus = z.uuid({ error: "Pick your campus" });

export const organizationSignUpSchema = organizationDetailsSchema
  .omit({ avatarUrl: true, hours: true, contactEmail: true })
  .extend({ email: signInEmail, password: newPassword, universityId: campus, owner: ownerUsername });
export type OrganizationSignUpInput = z.infer<typeof organizationSignUpSchema>;

/**
 * The sign-up in steps (the app; packages/shared/src/organization-signup.ts has the steps and their words). Its first
 * step is the name, the kind and the campus; its second the address the account signs in with and a password. The
 * account is made from those alone: the owner and the rest are added signed in, a step at a time.
 */
export const organizationNameStepSchema = organizationDetailsSchema.pick({ name: true, kind: true }).extend({ universityId: campus });
export type OrganizationNameStepInput = z.infer<typeof organizationNameStepSchema>;
export const organizationEmailStepSchema = z.object({ email: signInEmail, password: newPassword });
export const organizationStartSchema = organizationNameStepSchema.extend({ email: signInEmail, password: newPassword });
export type OrganizationStartInput = z.infer<typeof organizationStartSchema>;
/** The step that asks what the profile says and how to reach the organization: every field optional. */
export const organizationProfileStepSchema = organizationDetailsSchema.pick({ description: true, website: true, contactEmail: true, phone: true, address: true, services: true });

/** What the stepped sign-up hands Supabase Auth with the account: who it is and its campus, and no owner yet. */
export function organizationStartMetadata(input: Pick<OrganizationStartInput, "name" | "kind" | "universityId">): Record<string, unknown> {
  return {
    full_name: input.name,
    account_type: "organization",
    organization_name: input.name,
    organization_kind: input.kind,
    organization_university_id: input.universityId,
  };
}

/** The sign-up's values as Supabase Auth keeps them (the user's metadata), which the database's sign-up trigger reads. */
export function organizationSignUpMetadata(input: OrganizationSignUpInput): Record<string, unknown> {
  return {
    full_name: input.name,
    account_type: "organization",
    organization_name: input.name,
    organization_kind: input.kind,
    organization_about: input.description ?? "",
    organization_website: input.website ?? "",
    organization_phone: input.phone ?? "",
    organization_address: input.address ?? "",
    organization_services: input.services ?? [],
    organization_owner: input.owner,
    organization_university_id: input.universityId,
  };
}
