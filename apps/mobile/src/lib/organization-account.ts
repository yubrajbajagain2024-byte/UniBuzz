import { useCallback, useEffect, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { getOrganizationAccount, isOrganizationRole, type OrganizationAccountState } from "@apartment-book/shared";
import { errorText } from "./hooks";
import { useSession } from "./session";
import { supabase } from "./supabase";

/**
 * An organization account's own state (migration 82), kept once for the whole app: its organization, the owner it
 * named, and whether the account is open (the owner accepted and staff verified the organization). The tabs' layout
 * loads it (useOrganizationAccountGate) and shows the waiting screen until it is open; the screens that only need to
 * know read it here. Reading it on the server is also what tells the named owner, the first time the account signs in.
 */
type Snapshot = { userId: string | null; state: OrganizationAccountState | null; error: string | null; loaded: boolean };
const EMPTY: Snapshot = { userId: null, state: null, error: null, loaded: false };
let snapshot: Snapshot = EMPTY;
let round = 0;
const listeners = new Set<() => void>();

function set(next: Snapshot) {
  snapshot = next;
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Reads the state again. A failed read keeps what was known about this account, with the error beside it. */
export async function loadOrganizationAccount(userId: string): Promise<void> {
  const id = ++round;
  if (snapshot.userId !== userId) set({ userId, state: null, error: null, loaded: false });
  try {
    const state = await getOrganizationAccount(supabase);
    if (id === round) set({ userId, state, error: null, loaded: true });
  } catch (e) {
    if (id === round) set({ ...snapshot, userId, error: errorText(e), loaded: true });
  }
}

/**
 * Whether the signed-in account is an organization's. The profile says so; until it has loaded, the sign-up's own
 * mark on the session does (so an organization never sees a student screen first, and a student never waits).
 */
export function useIsOrganizationAccount(): boolean {
  const { user, profile } = useSession();
  if (profile) return isOrganizationRole(profile.role);
  return (user?.user_metadata as { account_type?: unknown } | undefined)?.account_type === "organization";
}

/** The account's state as last read (null for a student, and until the first read). */
export function useOrganizationAccount(): { isOrganization: boolean; state: OrganizationAccountState | null; loaded: boolean; error: string | null; refresh: () => Promise<void> } {
  const { user } = useSession();
  const isOrganization = useIsOrganizationAccount();
  const userId = isOrganization ? (user?.id ?? null) : null;
  const snap = useSyncExternalStore(subscribe, () => snapshot);
  const mine = userId !== null && snap.userId === userId;
  const refresh = useCallback(async () => {
    if (userId) await loadOrganizationAccount(userId);
  }, [userId]);
  return { isOrganization, state: mine ? snap.state : null, loaded: mine && snap.loaded, error: mine ? snap.error : null, refresh };
}

/**
 * For the tabs' layout alone: loads the state when an organization account signs in and again whenever the app comes
 * back to the foreground (the owner may have accepted, or staff approved, meanwhile).
 */
export function useOrganizationAccountGate() {
  const account = useOrganizationAccount();
  const { user } = useSession();
  const userId = account.isOrganization ? (user?.id ?? null) : null;
  useEffect(() => {
    if (!userId) return;
    void loadOrganizationAccount(userId);
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") void loadOrganizationAccount(userId);
    });
    return () => sub.remove();
  }, [userId]);
  return account;
}
