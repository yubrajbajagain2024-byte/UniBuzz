import { cache } from "react";
import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { getOrganizationAccount, getProfile, isOrganizationRole, usesBuzz, type AccessNoticeKey, type OrganizationAccountState, type ProfileWithUniversity } from "@apartment-book/shared";
import { createClient } from "@/lib/supabase/server";

/** The signed-in auth user, or null. Cached per request. */
export const getCurrentUser = cache(async (): Promise<User | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
});

/**
 * The signed-in user's id from the session's token, checked against the project's signing keys: the same check the
 * proxy makes and the database makes before answering a query, so the two never disagree (and send a page back and
 * forth between them). Null when signed out or the session has ended. Cached per request.
 */
export const getSignedInUserId = cache(async (): Promise<string | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  return data?.claims?.sub ?? null;
});

/** The signed-in user's profile row (with university), or null. Cached per request. */
export const getCurrentProfile = cache(async (): Promise<ProfileWithUniversity | null> => {
  const user = await getCurrentUser();
  if (!user) return null;
  const supabase = await createClient();
  return getProfile(supabase, user.id);
});

/** Where an organization account finishes its details, names its owner and waits for approval (migration 82). */
export const ORGANIZATION_ACCOUNT_PATH = "/organization";

/**
 * An organization account's own state (its organization, its owner, whether it is open), or null for anyone else.
 * Cached per request. Reading it is also what sends the named owner their invitation the first time the account signs in.
 */
export const getOrganizationAccountState = cache(async (): Promise<OrganizationAccountState | null> => {
  const profile = await getCurrentProfile();
  if (!profile || !isOrganizationRole(profile.role)) return null;
  return getOrganizationAccount(await createClient());
});

/**
 * The listings (apartments, roommates, the Marketplace) are not for organization accounts, and neither is Buzz: the
 * database shows them none and takes none from them, so their pages send such an account home instead of showing an
 * empty Explore or a Buzz that "didn't load". Home says why (`?notice=`): it is a choice, not a fault. Buzz's own
 * pages ask `refuseAccountWithoutBuzz()` below, which also knows a member who signed up as a professor.
 */
export async function refuseOrganizationAccount(notice: Extract<AccessNoticeKey, "explore" | "buzz"> = "explore"): Promise<void> {
  const profile = await getCurrentProfile();
  if (profile && isOrganizationRole(profile.role)) redirect(`/?notice=${notice}`);
}

/**
 * Buzz is students' own: an account that has none (an organization's, a business's, a member who signed up as a
 * professor; `usesBuzz`) is sent home from Buzz's pages, where it is told so in its own words. The database refuses
 * the same accounts (migrations 83 and 85); this keeps them from a Buzz that "didn't load".
 */
export async function refuseAccountWithoutBuzz(): Promise<void> {
  const profile = await getCurrentProfile();
  if (profile && !usesBuzz(profile.role, profile.academic_role)) redirect("/?notice=buzz");
}

/**
 * Posting on Orbit takes a university address: an organization registered with another one reads Orbit and posts
 * events (the database refuses the rest), so the pages that make a post or a Reel send it to its account page, where
 * it changes the address.
 */
export async function refuseReadingOrganization(): Promise<void> {
  const account = await getOrganizationAccountState();
  if (account && !account.orbit) redirect(`${ORGANIZATION_ACCOUNT_PATH}#email`);
}

/** Redirects to the login page (remembering where to come back to) when signed out. */
export async function requireUser(nextPath = "/"): Promise<User> {
  const user = await getCurrentUser();
  // A token that still checks out with no user behind it: the session was ended on the server. The login page would
  // send it straight back here (the proxy goes by the token), so it goes where the session can be forgotten first.
  if (!user) redirect((await getSignedInUserId()) ? sessionEndedPath(nextPath) : `/login?next=${encodeURIComponent(nextPath)}`);
  return user;
}

/** The address that forgets a session Supabase Auth no longer knows, then shows the login page (app/auth/ended). */
export function sessionEndedPath(nextPath = "/"): string {
  return nextPath === "/" ? "/auth/ended" : `/auth/ended?next=${encodeURIComponent(nextPath)}`;
}
