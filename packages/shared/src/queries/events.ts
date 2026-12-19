import type { EventCategory } from "../constants";
import { EVENTS_PAGE_SIZE, FOR_YOU_EVENTS_POOL } from "../constants";
import { affinityFrom, unendedEventStarts, type EventOrganizationSummary, type EventPersonSummary, type EventSummary, type ForYouContext } from "../events";
import { authErrorMessage } from "../auth";
import { organizationProgressMetadata, type OrganizationStep } from "../organization-signup";
import type {
  OrganizationAccountAccess,
  OrganizationAccountApproveResult,
  OrganizationAccountCodeResult,
  OrganizationAccountToOpen,
  OwnerUnableCause,
  OwnershipTransferResult,
  OwnershipTransferStep,
} from "../organization-transfer";
import type { EventFormInput, OrganizationDetailsInput, OrganizationFormInput } from "../schemas/events";
import type { Client, Organization, ProfileSummary } from "../types/models";
import { confirmPasswordAgain } from "./auth";
import { isMissingRelation } from "./profile-page";

const PERSON = "id, full_name, username, avatar_url";
/**
 * An event with who it is from (migration 82): its organization and the person who answers for it, or the student who
 * posted it. Every join is named by its foreign key: an organization points at two profiles (its account and its
 * owner) and at more through its members, so PostgREST cannot pick one unaided.
 */
const EVENT_SELECT =
  `id, university_id, organization_id, feed_id, title, description, starts_at, ends_at, all_day, location, category, image_url, registration_url, source, status, save_count, click_count, created_by, created_at, author_id, organization:organizations!events_organization_id_fkey(id, name, kind, avatar_url, verified, account_id, owner_status, owner:profiles!organizations_owner_id_fkey(${PERSON})), author:profiles!events_author_id_fkey(${PERSON})`;

type Joined<T> = T | T[] | null;
type OrganizationJoin = Omit<EventOrganizationSummary, "owner"> & { owner?: Joined<EventPersonSummary> };
type EventQueryRow = Omit<EventSummary, "organization" | "author" | "category" | "source" | "status"> & { category: string; source: string; status: string; organization: Joined<OrganizationJoin>; author?: Joined<EventPersonSummary> };
const first = <T,>(v: Joined<T> | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

function eventOf(row: EventQueryRow): EventSummary {
  const org = first(row.organization);
  return {
    ...row,
    organization: org ? { ...org, owner: first(org.owner) } : null,
    author: first(row.author),
    category: row.category as EventCategory,
    source: row.source as EventSummary["source"],
    status: row.status as EventSummary["status"],
  };
}

export type EventFilters = {
  universityId?: string | null;
  /**
   * ISO instants: events starting in [from, to), plus those still running at `from`: by their end, or without one for
   * as long as eventEndMs takes them to run (two hours; an all-day event its whole day).
   */
  from?: string;
  to?: string;
  category?: EventCategory | null;
  /** Any of these categories (the app's filter sheet picks several); with `category` too, both must match. */
  categories?: readonly EventCategory[];
  q?: string;
  organizationId?: string;
  /** True: only official events (a campus calendar's and organizations'). False: only students' own. Unset: both. */
  official?: boolean;
  /** True: only what people posted (organizations' and students' events), none of a calendar feed's. */
  posted?: boolean;
  /** Only this student's own events (their profile's list). */
  authorId?: string;
  limit?: number;
  offset?: number;
};

/**
 * Events in time order, as the database lets the caller see them (scheduled and cancelled ones for everyone, an
 * organization's pending ones for its members, hidden ones for staff). On a database without migration 61 there are none.
 */
/** What anyone reads when they act on Events (save, follow, interests) before the server has them (migration 61). */
export const EVENTS_NOT_READY = "Events need the latest server update. Try again once it's out.";

/**
 * A failed Events write, readable: a database without migration 61's tables answers "Could not find the table … in the
 * schema cache", which says nothing to a student, so it becomes EVENTS_NOT_READY. Any other error goes on as it is.
 */
export function eventsError(error: unknown): unknown {
  return isMissingRelation(error) ? new Error(EVENTS_NOT_READY) : error;
}

export async function listEvents(supabase: Client, filters: EventFilters = {}): Promise<EventSummary[]> {
  let query = supabase.from("events").select(EVENT_SELECT).order("starts_at", { ascending: true }).order("id", { ascending: true });
  if (filters.universityId) query = query.eq("university_id", filters.universityId);
  if (filters.from) {
    const running = [`starts_at.gte.${filters.from}`, `ends_at.gte.${filters.from}`];
    // An event without an end is still on for as long as its own page says so (eventEndMs): asked for here, or it
    // would leave every list as it starts, and an all-day event would not be listed on its own day.
    const fromMs = Date.parse(filters.from);
    if (Number.isFinite(fromMs)) {
      const open = unendedEventStarts(fromMs);
      running.push(`and(ends_at.is.null,all_day.is.false,starts_at.gt.${new Date(open.timed).toISOString()})`, `and(ends_at.is.null,all_day.is.true,starts_at.gt.${new Date(open.allDay).toISOString()})`);
    }
    query = query.or(running.join(","));
  }
  if (filters.to) query = query.lt("starts_at", filters.to);
  if (filters.category) query = query.eq("category", filters.category);
  if (filters.categories && filters.categories.length > 0) query = query.in("category", [...filters.categories]);
  if (filters.organizationId) query = query.eq("organization_id", filters.organizationId);
  if (filters.official === true) query = query.neq("source", "student");
  if (filters.official === false) query = query.eq("source", "student");
  if (filters.posted === true) query = query.neq("source", "feed");
  if (filters.authorId) query = query.eq("author_id", filters.authorId);
  const q = filters.q?.trim();
  if (q) query = query.textSearch("tsv", q, { type: "websearch", config: "simple" });
  const limit = filters.limit ?? EVENTS_PAGE_SIZE;
  const offset = filters.offset ?? 0;
  query = query.range(offset, offset + limit - 1);
  const { data, error } = await query;
  if (error) {
    if (isMissingRelation(error)) return [];
    throw eventsError(error);
  }
  return ((data ?? []) as unknown as EventQueryRow[]).map(eventOf);
}

/**
 * For you's pool, which rankEvents then orders: the campus's soonest official events, and beside them what people
 * posted, organizations and students alike, asked for on its own. One list by time filled up with the calendars'
 * events of the coming days, so an organization's event a few weeks out never reached the ranking, not even for the
 * people who follow it, and a student's event was not asked for at all (until 2026-12-17 For you was official events
 * only). The database decides what the reader may see, as in every list: an organization's pending event shows to its
 * own people alone. `filters` are the page's own (campus, dates, categories, search).
 */
export async function listForYouEvents(supabase: Client, filters: Omit<EventFilters, "official" | "posted" | "limit" | "offset"> = {}): Promise<EventSummary[]> {
  const [official, posted] = await Promise.all([listEvents(supabase, { ...filters, official: true, limit: FOR_YOU_EVENTS_POOL }), listEvents(supabase, { ...filters, posted: true, limit: FOR_YOU_EVENTS_POOL })]);
  const seen = new Set(official.map((e) => e.id));
  return [...official, ...posted.filter((e) => !seen.has(e.id))];
}

export async function getEvent(supabase: Client, id: string): Promise<EventSummary | null> {
  const { data, error } = await supabase.from("events").select(EVENT_SELECT).eq("id", id).maybeSingle();
  if (error) {
    if (isMissingRelation(error)) return null;
    throw eventsError(error);
  }
  return data ? eventOf(data as unknown as EventQueryRow) : null;
}

export async function getEventsByIds(supabase: Client, ids: string[]): Promise<EventSummary[]> {
  if (ids.length === 0) return [];
  const { data, error } = await supabase.from("events").select(EVENT_SELECT).in("id", ids);
  if (error) throw eventsError(error);
  const byId = new Map(((data ?? []) as unknown as EventQueryRow[]).map((r) => [r.id, eventOf(r)]));
  return ids.map((id) => byId.get(id)).filter((e): e is EventSummary => Boolean(e));
}

// --- Saved ---------------------------------------------------------------------------------------------------------------

export async function getSavedEventIds(supabase: Client, userId: string): Promise<Set<string>> {
  const { data, error } = await supabase.from("event_saves").select("event_id").eq("user_id", userId);
  if (error) {
    if (isMissingRelation(error)) return new Set();
    throw eventsError(error);
  }
  return new Set((data ?? []).map((r) => r.event_id));
}

/** The caller's saved events, the most recently saved first (an event that was deleted is simply gone). */
export async function listSavedEvents(supabase: Client, userId: string): Promise<EventSummary[]> {
  const { data, error } = await supabase.from("event_saves").select(`created_at, event:events!event_saves_event_id_fkey(${EVENT_SELECT})`).eq("user_id", userId).order("created_at", { ascending: false }).limit(200);
  if (error) {
    if (isMissingRelation(error)) return [];
    throw eventsError(error);
  }
  return ((data ?? []) as unknown as { event: EventQueryRow | EventQueryRow[] | null }[])
    .map((r) => (Array.isArray(r.event) ? r.event[0] : r.event))
    .filter((e): e is EventQueryRow => Boolean(e))
    .map(eventOf);
}

/** Toggle a bookmark; returns the new saved state. */
export async function toggleEventSave(supabase: Client, userId: string, eventId: string): Promise<boolean> {
  const { data, error } = await supabase.from("event_saves").select("event_id").eq("user_id", userId).eq("event_id", eventId).maybeSingle();
  if (error) throw eventsError(error);
  if (data) {
    const { error: e } = await supabase.from("event_saves").delete().eq("user_id", userId).eq("event_id", eventId);
    if (e) throw e;
    return false;
  }
  const { error: e } = await supabase.from("event_saves").insert({ user_id: userId, event_id: eventId });
  if (e) throw e;
  return true;
}

// --- Likes, comments and who is going (migration 69) --------------------------------------------------------------------

/** How many are going to an event and whether you are. */
export type EventGoing = { going: number; goingByMe: boolean };

/**
 * Whether this database has migration 69 (likes, comments and who is going on events). Before it the app leaves those
 * buttons out rather than offer what the server would refuse. One read that returns no rows.
 */
export async function eventEngagementReady(supabase: Client): Promise<boolean> {
  const { error } = await supabase.from("event_rsvps").select("event_id").limit(0);
  if (!error) return true;
  if (isMissingRelation(error)) return false;
  throw error;
}

/**
 * How many are going to each of a page of events (at most 200) and whether you are; ids it does not answer for come back
 * as nobody. The database counts only the rows you may read: an event you cannot see, people blocked either way.
 */
export async function getEventGoingMany(supabase: Client, eventIds: string[]): Promise<Record<string, EventGoing>> {
  const out: Record<string, EventGoing> = {};
  if (eventIds.length === 0) return out;
  const { data, error } = await supabase.rpc("event_going_many", { p_event_ids: eventIds.slice(0, 200) });
  if (error) throw eventsError(error);
  for (const row of data ?? []) out[row.event_id] = { going: Number(row.going), goingByMe: Boolean(row.going_by_me) };
  for (const id of eventIds) out[id] ??= { going: 0, goingByMe: false };
  return out;
}

/** Says you are going to an event (`going` true) or takes it back. Twice is once. */
export async function setEventGoing(supabase: Client, userId: string, eventId: string, going: boolean): Promise<void> {
  if (going) {
    const { error } = await supabase.from("event_rsvps").upsert({ event_id: eventId, user_id: userId }, { onConflict: "event_id,user_id", ignoreDuplicates: true });
    if (error) throw eventsError(error);
    return;
  }
  const { error } = await supabase.from("event_rsvps").delete().eq("event_id", eventId).eq("user_id", userId);
  if (error) throw eventsError(error);
}

/**
 * Who is going, the most recent first: everyone signed in who may see the event reads every name (the owner's choice,
 * 2026-11-25), less people blocked either way, whom the database leaves out.
 */
export async function listEventGoing(supabase: Client, eventId: string, limit = 60): Promise<ProfileSummary[]> {
  const { data, error } = await supabase
    .from("event_rsvps")
    .select("created_at, profile:profiles!event_rsvps_user_id_fkey(id, full_name, avatar_url)")
    .eq("event_id", eventId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw eventsError(error);
  const out: ProfileSummary[] = [];
  for (const row of (data ?? []) as { profile: ProfileSummary | ProfileSummary[] | null }[]) {
    const p = Array.isArray(row.profile) ? row.profile[0] : row.profile;
    if (p) out.push(p);
  }
  return out;
}

// --- Interests and For you ------------------------------------------------------------------------------------------------

export async function getEventInterests(supabase: Client, userId: string): Promise<EventCategory[]> {
  const { data, error } = await supabase.from("event_interests").select("category").eq("user_id", userId);
  if (error) {
    if (isMissingRelation(error)) return [];
    throw eventsError(error);
  }
  return (data ?? []).map((r) => r.category as EventCategory);
}

/** Replaces the caller's interests with these. */
export async function setEventInterests(supabase: Client, userId: string, categories: EventCategory[]): Promise<void> {
  const wanted = [...new Set(categories)];
  const { error: del } = await supabase.from("event_interests").delete().eq("user_id", userId);
  if (del) throw eventsError(del);
  if (wanted.length === 0) return;
  const { error } = await supabase.from("event_interests").insert(wanted.map((category) => ({ user_id: userId, category })));
  if (error) throw eventsError(error);
}

/**
 * What the For you ranking knows about the caller: picked interests, followed organizations, saved events, and the
 * categories of what they saved and opened before (their own rows only; the database lets nobody read anyone else's).
 */
export async function getForYouContext(supabase: Client, userId: string): Promise<ForYouContext> {
  const [interests, follows, saves, opened] = await Promise.all([
    getEventInterests(supabase, userId),
    supabase.from("organization_follows").select("organization_id").eq("user_id", userId),
    supabase.from("event_saves").select("event_id, event:events!event_saves_event_id_fkey(category)").eq("user_id", userId),
    supabase.from("event_engagement").select("event:events!event_engagement_event_id_fkey(category)").eq("user_id", userId).order("created_at", { ascending: false }).limit(200),
  ]);
  const categoryOf = (r: { event: { category: string } | { category: string }[] | null }) => (Array.isArray(r.event) ? r.event[0]?.category : r.event?.category);
  const history = [...((saves.data ?? []) as unknown as { event: { category: string } | null }[]), ...((opened.data ?? []) as unknown as { event: { category: string } | null }[])].map(categoryOf).filter((c): c is string => Boolean(c));
  return {
    interests,
    followedOrganizationIds: (follows.data ?? []).map((r) => r.organization_id),
    affinity: affinityFrom(history),
    savedIds: new Set(((saves.data ?? []) as unknown as { event_id: string }[]).map((r) => r.event_id)),
  };
}

/** Counts an open, a registration tap or a share, once a day per person; never fails the caller. */
export async function recordEventClick(supabase: Client, eventId: string, kind: "open" | "register" | "share" = "open"): Promise<void> {
  try {
    await supabase.rpc("record_event_click", { p_event: eventId, p_kind: kind });
  } catch {
    // Analytics only.
  }
}

// --- Organizations ------------------------------------------------------------------------------------------------------

export type OrganizationMemberWithProfile = { user_id: string; role: "owner" | "editor"; profile: { id: string; full_name: string; avatar_url: string | null; username: string } };
export type MyOrganization = Organization & { role: "owner" | "editor" };

export async function getOrganization(supabase: Client, id: string): Promise<Organization | null> {
  const { data, error } = await supabase.from("organizations").select("*").eq("id", id).maybeSingle();
  if (error) {
    if (isMissingRelation(error)) return null;
    throw eventsError(error);
  }
  return data;
}

/** Organizations on a campus (every campus without one), verified ones first, then by followers; `q` narrows by name. */
export async function listOrganizations(supabase: Client, opts: { universityId?: string | null; q?: string; limit?: number } = {}): Promise<Organization[]> {
  let query = supabase.from("organizations").select("*").eq("status", "active").order("verified", { ascending: false }).order("follower_count", { ascending: false }).order("name").limit(opts.limit ?? 50);
  if (opts.universityId) query = query.eq("university_id", opts.universityId);
  const q = opts.q?.trim();
  if (q) query = query.ilike("name", `%${q.replace(/[%_]/g, "")}%`);
  const { data, error } = await query;
  if (error) {
    if (isMissingRelation(error)) return [];
    throw eventsError(error);
  }
  return data ?? [];
}

export async function listOrganizationMembers(supabase: Client, organizationId: string): Promise<OrganizationMemberWithProfile[]> {
  const { data, error } = await supabase.from("organization_members").select("user_id, role, profile:profiles!organization_members_user_id_fkey(id, full_name, avatar_url, username)").eq("organization_id", organizationId).order("role").order("created_at");
  if (error) throw eventsError(error);
  return ((data ?? []) as unknown as { user_id: string; role: string; profile: OrganizationMemberWithProfile["profile"] | OrganizationMemberWithProfile["profile"][] | null }[])
    .map((r) => ({ user_id: r.user_id, role: r.role as "owner" | "editor", profile: Array.isArray(r.profile) ? r.profile[0] : r.profile }))
    .filter((r): r is OrganizationMemberWithProfile => Boolean(r.profile));
}

/** The organizations the caller belongs to, with their role: who they may publish events for. */
export async function listMyOrganizations(supabase: Client, userId: string): Promise<MyOrganization[]> {
  const { data, error } = await supabase.from("organization_members").select("role, organization:organizations!organization_members_organization_id_fkey(*)").eq("user_id", userId);
  if (error) {
    if (isMissingRelation(error)) return [];
    throw eventsError(error);
  }
  return ((data ?? []) as unknown as { role: string; organization: Organization | Organization[] | null }[])
    .map((r) => {
      const o = Array.isArray(r.organization) ? r.organization[0] : r.organization;
      return o ? { ...o, role: r.role as "owner" | "editor" } : null;
    })
    .filter((o): o is MyOrganization => o !== null)
    .sort((a, b) => a.name.localeCompare(b.name));
}

function organizationColumns(input: OrganizationFormInput) {
  return { name: input.name, kind: input.kind, description: input.description ?? null, website: input.website ?? null, avatar_url: input.avatarUrl ?? null };
}

/** A new organization: the database puts it on the caller's campus, unverified, with the caller as its owner. */
export async function createOrganization(supabase: Client, input: OrganizationFormInput): Promise<Organization> {
  const { data, error } = await supabase.from("organizations").insert(organizationColumns(input)).select("*").single();
  if (error) throw eventsError(error);
  return data;
}

export async function updateOrganization(supabase: Client, id: string, input: OrganizationFormInput): Promise<Organization> {
  const { data, error } = await supabase.from("organizations").update(organizationColumns(input)).eq("id", id).select("*").single();
  if (error) throw eventsError(error);
  return data;
}

export async function deleteOrganization(supabase: Client, id: string): Promise<void> {
  const { error } = await supabase.from("organizations").delete().eq("id", id);
  if (error) throw eventsError(error);
}

export async function addOrganizationMember(supabase: Client, organizationId: string, userId: string, role: "owner" | "editor" = "editor"): Promise<void> {
  const { error } = await supabase.from("organization_members").upsert({ organization_id: organizationId, user_id: userId, role }, { onConflict: "organization_id,user_id" });
  if (error) throw eventsError(error);
}

export async function removeOrganizationMember(supabase: Client, organizationId: string, userId: string): Promise<void> {
  const { error } = await supabase.from("organization_members").delete().eq("organization_id", organizationId).eq("user_id", userId);
  if (error) throw eventsError(error);
}

export async function listFollowedOrganizationIds(supabase: Client, userId: string): Promise<Set<string>> {
  const { data, error } = await supabase.from("organization_follows").select("organization_id").eq("user_id", userId);
  if (error) {
    if (isMissingRelation(error)) return new Set();
    throw eventsError(error);
  }
  return new Set((data ?? []).map((r) => r.organization_id));
}

/** Toggle a follow; returns the new state. */
export async function toggleOrganizationFollow(supabase: Client, userId: string, organizationId: string): Promise<boolean> {
  const { data, error } = await supabase.from("organization_follows").select("organization_id").eq("user_id", userId).eq("organization_id", organizationId).maybeSingle();
  if (error) throw eventsError(error);
  if (data) {
    const { error: e } = await supabase.from("organization_follows").delete().eq("user_id", userId).eq("organization_id", organizationId);
    if (e) throw e;
    return false;
  }
  const { error: e } = await supabase.from("organization_follows").insert({ user_id: userId, organization_id: organizationId });
  if (e) throw e;
  return true;
}

// --- Publishing ---------------------------------------------------------------------------------------------------------

function eventColumns(input: EventFormInput) {
  return {
    organization_id: input.organizationId ?? null,
    title: input.title,
    description: input.description ?? null,
    starts_at: input.startsAt,
    ends_at: input.endsAt ?? null,
    all_day: input.allDay,
    location: input.location ?? null,
    category: input.category,
    image_url: input.imageUrl ?? null,
    registration_url: input.registrationUrl ?? null,
    status: input.cancelled ? "cancelled" : "scheduled",
  };
}

/**
 * Publishes an event. With an organization it is that organization's (pending until staff verify the organization);
 * without one the database decides (migration 82): an organization account's event is its organization's, anyone
 * else's is their own, unofficial, and shows at once. The source sent here is only a starting value.
 */
export async function createEvent(supabase: Client, input: EventFormInput): Promise<EventSummary> {
  const { data, error } = await supabase.from("events").insert({ ...eventColumns(input), source: input.organizationId ? "organization" : "student" }).select(EVENT_SELECT).single();
  if (error) throw eventsError(error);
  return eventOf(data as unknown as EventQueryRow);
}

export async function updateEvent(supabase: Client, id: string, input: EventFormInput): Promise<EventSummary> {
  const { data, error } = await supabase.from("events").update(eventColumns(input)).eq("id", id).select(EVENT_SELECT).single();
  if (error) throw eventsError(error);
  return eventOf(data as unknown as EventQueryRow);
}

/** Deletes an event; its picture goes too when it is the caller's own upload (the bucket lets owners delete theirs). */
export async function deleteEvent(supabase: Client, event: Pick<EventSummary, "id" | "image_url">, userId: string | null): Promise<void> {
  const { error } = await supabase.from("events").delete().eq("id", event.id);
  if (error) throw eventsError(error);
  const path = event.image_url && userId ? /\/object\/public\/uploads\/(events\/[^/?#]+\/[^/?#]+)$/.exec(event.image_url)?.[1] : null;
  if (path && path.startsWith(`events/${userId}/`)) await supabase.storage.from("uploads").remove([path]).catch(() => undefined);
}

// --- Organization accounts (migration 82) ------------------------------------------------------------------------------

export type OrganizationOwnerStatus = "none" | "invited" | "accepted" | "declined";
/** An organization with the person who answers for it (shown once they accepted). */
export type OrganizationWithOwner = Organization & { owner: EventPersonSummary | null };

/** What an organization account typed at sign-up, kept for the form that finishes its details. */
export type OrganizationSignUpDraft = { name: string | null; kind: string | null; about: string | null; website: string | null; phone: string | null; address: string | null; owner: string | null; services: string[] | null; university_id: string | null };

/**
 * The person a verified organization asked to become its owner, while the request waits (migration 89). `step` is
 * the confirmation it waits for: the owner's approval, the organization's code, or this person's acceptance;
 * `released` says the owner's side approved (`approved_as`: themselves, or staff in their place), and
 * `owner_unable` why the owner cannot when they cannot. `codes_left` and `tries_left` are what is left of the
 * code's limits. `accepted` is always false: accepting is the last step, and the request is gone with it.
 */
export type OrganizationNextOwner = EventPersonSummary & {
  invited_at: string;
  accepted: boolean;
  released: boolean;
  step?: OwnershipTransferStep;
  expires_at?: string;
  started_as?: "account" | "owner";
  approved_as?: "owner" | "staff" | null;
  owner_unable?: OwnerUnableCause | null;
  code_requested_at?: string | null;
  codes_left?: number;
  tries_left?: number;
};

/**
 * An organization account's own state: its organization (null when the sign-up could not keep its details: a name
 * already taken on its campus, or no campus yet), the owner it named, and whether the account is open (the owner
 * accepted and staff verified the organization). `orbit` says whether it posts and interacts on Orbit (its account is
 * registered with a confirmed address at its campus's domain) or only reads it; `email` is that address; `next_owner`
 * is whoever it asked to take the account over. `access` is there once the organization changed its owner: whether
 * this session is closed until the owner approves the account's password (organization-transfer.ts), in which case
 * `open` is false whatever else holds. Null for any other account.
 */
export type OrganizationAccountState = {
  access?: OrganizationAccountAccess | null;
  organization: Organization | null;
  owner: EventPersonSummary | null;
  open: boolean;
  orbit: boolean;
  email: string | null;
  next_owner: OrganizationNextOwner | null;
  signup: OrganizationSignUpDraft | null;
};

/**
 * Reads the account's state. Reading it is also what tells the named owner, the first time the account signs in (only
 * a confirmed address signs in, so a sign-up nobody confirmed invites no one).
 */
export async function getOrganizationAccount(supabase: Client): Promise<OrganizationAccountState | null> {
  const { data, error } = await supabase.rpc("organization_account_open");
  if (error) throw error;
  return (data as unknown as OrganizationAccountState | null) ?? null;
}

/** The account makes its organization, or changes its details; only the keys given change. Returns the organization's id. */
export async function saveOrganizationAccount(supabase: Client, input: Partial<OrganizationDetailsInput>): Promise<string> {
  const p: Record<string, unknown> = {};
  if (input.name !== undefined) p.name = input.name;
  if (input.kind !== undefined) p.kind = input.kind;
  if ("description" in input) p.description = input.description ?? "";
  if ("website" in input) p.website = input.website ?? "";
  if ("avatarUrl" in input) p.avatar_url = input.avatarUrl ?? "";
  if ("contactEmail" in input) p.contact_email = input.contactEmail ?? null;
  if ("phone" in input) p.phone = input.phone ?? null;
  if ("address" in input) p.address = input.address ?? null;
  if ("services" in input) p.services = input.services ?? [];
  if (input.hours !== undefined) p.hours = input.hours;
  if (input.universityId) p.university_id = input.universityId;
  const { data, error } = await supabase.rpc("organization_account_save", { p: p as never });
  if (error) throw error;
  return data as string;
}

/**
 * The account names the verified student or staff member who answers for it. Before staff verified the organization
 * the name replaces the last one (unless that person accepted: they step down first). A verified organization asks
 * for a change of owner instead (migration 89): `next_owner_id` is the person asked, and the owner stays who it was
 * until the three confirmations are done (approveOwnershipTransfer, confirmOwnershipTransferCode,
 * acceptOwnershipTransfer). A second request while one waits is refused.
 */
export async function setOrganizationAccountOwner(supabase: Client, username: string): Promise<{ owner_id: string | null; owner_status: OrganizationOwnerStatus; next_owner_id: string | null }> {
  const { data, error } = await supabase.rpc("organization_account_set_owner", { p_username: username });
  if (error) throw error;
  return data as unknown as { owner_id: string | null; owner_status: OrganizationOwnerStatus; next_owner_id: string | null };
}

/** What a search asked too often is refused with (migration 87): shown as it is, and the field stops asking for a while. */
export function isOwnerSearchLimit(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { hint?: unknown }).hint === "owner_search_limit";
}

/** The fewest characters a search for an owner takes: the database finds nobody for fewer, so none is sent. */
export const OWNER_SEARCH_MIN = 2;

/**
 * The people an organization account could name as its owner whose username, or a word of whose name, starts with what
 * was typed: verified students and staff of its organization's own campus (a member of staff from elsewhere only for
 * their whole username), six at most, an exact username first (migration 87). An account without its organization yet
 * is refused: its campus is not settled. It is the one way a closed account sees anyone, and it is limited to thirty
 * searches an hour: a refusal for that reads true to isOwnerSearchLimit(). Null where the database has no search yet
 * (before migration 87): the form then takes the username as typed.
 */
export async function searchOrganizationOwners(supabase: Client, query: string): Promise<EventPersonSummary[] | null> {
  const q = query.trim().replace(/^@+/, "").trim();
  if (q.length < OWNER_SEARCH_MIN) return [];
  const { data, error } = await supabase.rpc("organization_owner_search", { p_query: q });
  if (error) {
    if (isMissingRelation(error) || error.code === "PGRST202" || error.code === "42883") return null;
    throw error;
  }
  return (data as unknown as EventPersonSummary[] | null) ?? [];
}

/**
 * Keeps where an organization's sign-up stands, in the account's own metadata: the step it reached and the person
 * picked as its owner (organization-signup.ts says why these two live there). Only the keys given are written.
 */
export async function saveOrganizationProgress(supabase: Client, progress: { step?: OrganizationStep; owner?: string | null }): Promise<void> {
  const { error } = await supabase.auth.updateUser({ data: organizationProgressMetadata(progress) });
  if (error) throw error;
}

/** The account cancels a change of owner that has not happened yet, whatever was confirmed so far. */
export async function withdrawOrganizationHandover(supabase: Client): Promise<void> {
  const { error } = await supabase.rpc("organization_account_set_owner", { p_username: "" });
  if (error) throw error;
}

/**
 * A change of owner the caller is one of the two people of: asked to become the owner (`side` "incoming"), or the
 * owner in place (`side` "current"). `step` is the confirmation it waits for, `can_act` whether the caller can do
 * their part right now (an owner whose account can approve; a person asked who may own an organization), and
 * `next_owner` the person asked. `id` is the organization's.
 */
export type OrganizationHandoverInvitation = {
  id: string;
  name: string;
  kind: string;
  avatar_url: string | null;
  invited_at: string;
  side: "incoming" | "current";
  accepted: boolean;
  released: boolean;
  step?: OwnershipTransferStep;
  expires_at?: string;
  started_as?: "account" | "owner";
  approved_as?: "owner" | "staff" | null;
  can_act?: boolean;
  next_owner: EventPersonSummary | null;
};

const transferResult = (data: unknown): OwnershipTransferResult => (data as OwnershipTransferResult | null) ?? { status: "none" };

/**
 * The owner asks, from their own account, to hand the organization to someone else (migration 89). It needs their
 * password typed again in the last ten minutes (confirmPasswordAgain; refused otherwise with a hint that reads true
 * to isPasswordNeededAgain) and is their approval too: the request then waits for the organization's code.
 */
export async function startOwnershipTransfer(supabase: Client, organizationId: string, username: string): Promise<OwnershipTransferResult> {
  const { data, error } = await supabase.rpc("organization_transfer_start", { p_org: organizationId, p_username: username });
  if (error) throw error;
  return transferResult(data);
}

/** Step 1: the owner in place approves a request the organization account made. It needs the password again, as above. */
export async function approveOwnershipTransfer(supabase: Client, organizationId: string): Promise<OwnershipTransferResult> {
  const { data, error } = await supabase.rpc("organization_transfer_approve", { p_org: organizationId });
  if (error) throw error;
  return transferResult(data);
}

/**
 * Step 2, asking: the organization account has a code emailed to the address it is registered with. The database
 * counts the request first (four a request, a minute apart); only when it answers "send" is Supabase Auth asked for
 * its reauthentication email, which carries the code. An email Auth refuses to send still used up the request.
 */
export async function requestOwnershipTransferCode(supabase: Client): Promise<OwnershipTransferResult> {
  const { data, error } = await supabase.rpc("organization_transfer_code_request");
  if (error) throw error;
  const result = transferResult(data);
  if (result.status === "send") {
    const sent = await supabase.auth.reauthenticate();
    if (sent.error) throw new Error(authErrorMessage(sent.error.message));
  }
  return result;
}

/** Step 2, answering: the organization account types the code. A wrong one is counted; the fifth ends the request. */
export async function confirmOwnershipTransferCode(supabase: Client, code: string): Promise<OwnershipTransferResult> {
  const { data, error } = await supabase.rpc("organization_transfer_code_confirm", { p_code: code.replace(/\s+/g, "") });
  if (error) throw error;
  return transferResult(data);
}

/**
 * Step 3: the person asked accepts, and the organization changes hands at once. Refused ("not_ready") until the
 * owner's side approved and the code was confirmed, and ("not_eligible", which ends the request) for an account that
 * is not a verified student or staff member in good standing at that moment.
 */
export async function acceptOwnershipTransfer(supabase: Client, organizationId: string): Promise<OwnershipTransferResult> {
  const { data, error } = await supabase.rpc("organization_transfer_accept", { p_org: organizationId });
  if (error) throw error;
  return transferResult(data);
}

/** The organization account, the owner in place or the person asked cancels a request that has not happened. */
export async function cancelOwnershipTransfer(supabase: Client, organizationId: string): Promise<OwnershipTransferResult> {
  const { data, error } = await supabase.rpc("organization_transfer_cancel", { p_org: organizationId });
  if (error) throw error;
  return transferResult(data);
}

/**
 * A closed organization account asks for the code its owner approves its password with (migration 89). The password
 * goes to Supabase Auth first (confirmPasswordAgain: the session then says it was typed just now, which is what the
 * database asks, and a wrong one stops here); the database never sees it. "open" means the session is the account
 * again: read the state anew.
 */
export async function requestOrganizationAccountCode(supabase: Client, password: string): Promise<OrganizationAccountCodeResult> {
  await confirmPasswordAgain(supabase, password);
  const { data, error } = await supabase.rpc("organization_account_code");
  if (error) throw error;
  return (data as unknown as OrganizationAccountCodeResult | null) ?? { status: "no_password" };
}

/**
 * The owner approves the organization account's password from their own account: the code the account showed, and
 * their own password typed again (confirmPasswordAgain, as for a change of owner). Every session of the account from
 * before the approval stops counting, so the account is logged in to once more.
 */
export async function approveOrganizationAccountPassword(supabase: Client, organizationId: string, code: string, password: string): Promise<OrganizationAccountApproveResult> {
  await confirmPasswordAgain(supabase, password);
  const { data, error } = await supabase.rpc("organization_account_approve", { p_org: organizationId, p_code: code.replace(/\s+/g, "") });
  if (error) throw error;
  return (data as unknown as OrganizationAccountApproveResult | null) ?? { status: "no_code" };
}

/** The organizations the caller owns whose account waits for them to approve its password. None before migration 89. */
export async function listOrganizationAccountsToOpen(supabase: Client): Promise<OrganizationAccountToOpen[]> {
  const { data, error } = await supabase.rpc("organization_accounts_to_open");
  if (error) {
    if (isMissingRelation(error) || error.code === "PGRST202" || error.code === "42883") return [];
    throw error;
  }
  return (data as unknown as OrganizationAccountToOpen[] | null) ?? [];
}

/** The changes of owner the caller has a part in, as the person asked or as the owner in place. */
export async function listHandoverInvitations(supabase: Client): Promise<OrganizationHandoverInvitation[]> {
  const { data, error } = await supabase.rpc("organization_handovers_mine");
  if (error) {
    // A database without migration 82 has no such function: nobody was asked.
    if (isMissingRelation(error) || error.code === "PGRST202" || error.code === "42883") return [];
    throw eventsError(error);
  }
  return (data as unknown as OrganizationHandoverInvitation[] | null) ?? [];
}

/**
 * The named owner accepts, declines, or later steps down (which unverifies the organization until another accepts,
 * and ends a change of owner that was waiting). A change of owner's people answer with the functions above.
 */
export async function respondToOrganizationOwnership(supabase: Client, organizationId: string, accept: boolean): Promise<OrganizationOwnerStatus> {
  const { data, error } = await supabase.rpc("organization_owner_respond", { p_org: organizationId, p_accept: accept });
  if (error) throw error;
  return (data as unknown as { owner_status: OrganizationOwnerStatus }).owner_status;
}

const ORGANIZATION_WITH_OWNER = `*, owner:profiles!organizations_owner_id_fkey(${PERSON})`;
function withOwner(row: Organization & { owner?: Joined<EventPersonSummary> }): OrganizationWithOwner {
  return { ...row, owner: first(row.owner) };
}

/** An organization with its owner, by its id (its page) or by its account (the account's profile). */
export async function getOrganizationWithOwner(supabase: Client, by: { id: string } | { accountId: string }): Promise<OrganizationWithOwner | null> {
  const query = supabase.from("organizations").select(ORGANIZATION_WITH_OWNER);
  const { data, error } = await ("id" in by ? query.eq("id", by.id) : query.eq("account_id", by.accountId)).maybeSingle();
  if (error) {
    if (isMissingRelation(error)) return null;
    throw eventsError(error);
  }
  return data ? withOwner(data as unknown as Organization & { owner?: Joined<EventPersonSummary> }) : null;
}

/** Organizations that named this person their owner and still wait for an answer (their notifications link here). */
export async function listOwnerInvitations(supabase: Client, userId: string): Promise<Organization[]> {
  const { data, error } = await supabase.from("organizations").select("*").eq("owner_id", userId).eq("owner_status", "invited").not("account_id", "is", null);
  if (error) {
    if (isMissingRelation(error)) return [];
    throw eventsError(error);
  }
  return data ?? [];
}
