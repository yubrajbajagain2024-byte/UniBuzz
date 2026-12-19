import "server-only";
import { staffFetch } from "./server";

/**
 * The Events page of the staff console reads the events_console_* functions (migration 61): staff only, moderators and
 * admins alike, through staffFetch (non-staff: not found). The shapes are the functions' JSON, snake_case as the rows.
 */

export interface ConsoleEventsCounts {
  organizations_pending: number;
  feeds_failing: number;
  events_upcoming: number;
}

export interface ConsoleFeed {
  id: string;
  university_id: string;
  university_name: string;
  organization_id: string | null;
  organization_name: string | null;
  name: string;
  url: string;
  kind: "ics" | "rss";
  enabled: boolean;
  default_category: string;
  last_synced_at: string | null;
  last_status: "ok" | "unchanged" | "error" | null;
  last_error: string | null;
  items_seen: number;
  created_at: string;
  updated_at: string;
  /** Scheduled or cancelled events of this feed still ahead. */
  upcoming: number;
}

export interface ConsoleOrganization {
  id: string;
  university_id: string;
  university_name: string;
  name: string;
  kind: string;
  description: string | null;
  avatar_url: string | null;
  website: string | null;
  verified: boolean;
  verified_at: string | null;
  status: "active" | "hidden";
  follower_count: number;
  created_at: string;
  created_by: string | null;
  creator_username: string | null;
  members: number;
  events: number;
  /**
   * An organization with its own sign-in (migration 82; absent on a database before it): the account, the address it
   * signs in with, its contact details, and the verified student or staff member it named, who must accept before
   * the organization can be verified.
   */
  account_id?: string | null;
  account_username?: string | null;
  account_email?: string | null;
  account_confirmed?: boolean | null;
  contact_email?: string | null;
  phone?: string | null;
  address?: string | null;
  services?: string[];
  owner_id?: string | null;
  owner_status?: "none" | "invited" | "accepted" | "declined";
  owner_username?: string | null;
  owner_name?: string | null;
  /** Whether the account posts on Orbit (registered with a confirmed address at its campus's domain) or only reads it. */
  account_orbit?: boolean | null;
  /** Who a verified organization asked to become its owner, while that request waits (migration 89). */
  next_owner_username?: string | null;
  /** Kept from migration 82: the person asked never accepts before the last step now, so this is always false. */
  handover_accepted?: boolean | null;
  /** Whether the owner's side approved: the owner themselves, or staff in their place (`handover_approved_as`). */
  handover_released?: boolean | null;
  /** The confirmation the request waits for, when it ends, and who started it. */
  handover_step?: "owner" | "code" | "new_owner" | null;
  handover_expires_at?: string | null;
  handover_started_as?: "account" | "owner" | null;
  handover_approved_as?: "owner" | "staff" | null;
  /** Why the owner cannot approve, when they cannot: the one case staff approve for, with a written reason. */
  handover_owner_unable?: "deleted" | "deactivated" | "unverified" | null;
}

export interface ConsoleEvent {
  id: string;
  title: string;
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
  location: string | null;
  category: string;
  image_url: string | null;
  registration_url: string | null;
  source: "feed" | "organization" | "student";
  /** The student who posted it (source "student", migration 82). */
  author_id?: string | null;
  author_username?: string | null;
  author_name?: string | null;
  status: "scheduled" | "cancelled" | "pending" | "hidden";
  save_count: number;
  click_count: number;
  created_at: string;
  updated_at: string;
  university_id: string;
  university_name: string;
  organization_id: string | null;
  organization_name: string | null;
  organization_verified: boolean | null;
  feed_id: string | null;
  feed_name: string | null;
}

export interface ConsoleEventsFilter {
  status?: string;
  source?: string;
  q?: string;
  university_id?: string;
  offset?: number;
  limit?: number;
  /** Default true: events still ahead (or ended within a day). */
  upcoming?: boolean;
}

export const fetchEventsCounts = () => staffFetch<ConsoleEventsCounts>("events_console_counts");
export const fetchEventFeeds = () => staffFetch<ConsoleFeed[]>("events_console_feeds");
export const fetchConsoleOrganizations = (filter: { verified?: boolean; status?: string; q?: string } = {}) => staffFetch<ConsoleOrganization[]>("events_console_organizations", { p_filter: filter });
export const fetchConsoleEvents = (filter: ConsoleEventsFilter = {}) => staffFetch<{ items: ConsoleEvent[]; total: number }>("events_console_events", { p_filter: filter });
