import type { Client } from "../types/models";
import { MESSAGE_MEDIA_BUCKET } from "../message-media";
import { getMyStaffAccess } from "./admin";

export type ReportTargetType = "apartment" | "item" | "roommate" | "profile" | "message" | "comment" | "post" | "buzz" | "buzz_comment" | "story" | "event";
export type ReportReason = "spam" | "scam" | "harassment" | "inappropriate" | "other";

export const REPORT_REASONS: { value: ReportReason; label: string }[] = [
  { value: "spam", label: "Spam or misleading" },
  { value: "scam", label: "Scam or fraud" },
  { value: "harassment", label: "Harassment or bullying" },
  { value: "inappropriate", label: "Inappropriate content" },
  { value: "other", label: "Something else" },
];

/** File a report about a post, comment, message or person. Reports are reviewed by the team. */
export async function reportContent(supabase: Client, userId: string, input: { targetType: ReportTargetType; targetId: string; reason: ReportReason; details?: string | null }): Promise<void> {
  const { error } = await supabase.from("reports").insert({
    reporter_id: userId,
    target_type: input.targetType,
    target_id: input.targetId,
    reason: input.reason,
    details: input.details?.trim() ? input.details.trim().slice(0, 1000) : null,
  });
  if (error) throw error;
}

const blocksListeners = new Set<() => void>();

/**
 * Hear about blocks and unblocks made on this device (the presence store then leaves the right people out of who is
 * online). Returns the unsubscribe.
 */
export function onBlocksChanged(listener: () => void): () => void {
  blocksListeners.add(listener);
  return () => {
    blocksListeners.delete(listener);
  };
}

/** Tell onBlocksChanged() listeners; blockUser() and unblockUser() do, and so should a block made on the server. */
export function notifyBlocksChanged(): void {
  for (const listener of [...blocksListeners]) listener();
}

/** Block someone: their posts and comments vanish for you, and neither of you can message the other. */
export async function blockUser(supabase: Client, userId: string, blockedId: string): Promise<void> {
  const { error } = await supabase.from("blocks").upsert({ blocker_id: userId, blocked_id: blockedId }, { onConflict: "blocker_id,blocked_id", ignoreDuplicates: true });
  if (error) throw error;
  notifyBlocksChanged();
}

export async function unblockUser(supabase: Client, userId: string, blockedId: string): Promise<void> {
  const { error } = await supabase.from("blocks").delete().match({ blocker_id: userId, blocked_id: blockedId });
  if (error) throw error;
  notifyBlocksChanged();
}

/** Ids of the people I have blocked. */
export async function listBlockedIds(supabase: Client, userId: string): Promise<string[]> {
  const { data, error } = await supabase.from("blocks").select("blocked_id").eq("blocker_id", userId);
  if (error) throw error;
  return (data ?? []).map((r) => r.blocked_id);
}

/** The people I have blocked, for Settings → Blocked accounts: their names and photos, newest block first. */
export async function listBlockedPeople(supabase: Client, userId: string): Promise<{ id: string; full_name: string; avatar_url: string | null; username: string | null }[]> {
  const { data, error } = await supabase.from("blocks").select("blocked_id, created_at").eq("blocker_id", userId).order("created_at", { ascending: false });
  if (error) throw error;
  const ids = (data ?? []).map((r) => r.blocked_id);
  if (ids.length === 0) return [];
  const { data: people, error: peopleError } = await supabase.from("profiles").select("id, full_name, avatar_url, username").in("id", ids);
  if (peopleError) throw peopleError;
  const byId = new Map((people ?? []).map((p) => [p.id, p as { id: string; full_name: string; avatar_url: string | null; username: string | null }]));
  // Someone whose profile cannot be read any more (a deleted account) is left out: there is nothing to unblock.
  return ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
}

export async function isBlocked(supabase: Client, userId: string, otherId: string): Promise<boolean> {
  const { data, error } = await supabase.from("blocks").select("blocked_id").eq("blocker_id", userId).eq("blocked_id", otherId).maybeSingle();
  if (error) throw error;
  return data !== null;
}

// Posts' and stories' photos also go with their rows (migrations 59 and 60); listing them here covers a database without that.
const UPLOAD_KINDS = ["apartments", "items", "roommates", "avatars", "messages", "posts", "stories", "events", "organizations"] as const;

/** Best-effort removal of every file the user uploaded (their own folders only, per storage policies). */
async function removeMyUploads(supabase: Client, userId: string): Promise<void> {
  const bucket = supabase.storage.from("uploads");
  for (const kind of UPLOAD_KINDS) {
    const { data } = await bucket.list(`${kind}/${userId}`, { limit: 1000 });
    const paths = (data ?? []).filter((f) => f.name && !f.name.endsWith("/")).map((f) => `${kind}/${userId}/${f.name}`);
    if (paths.length > 0) await bucket.remove(paths);
  }
}

/**
 * Best-effort removal of every file the user attached in chats: their own folder ({chat}/{userId}/...) of each chat folder
 * they can still see in the private message-media bucket (the storage policies let uploaders read and delete their own
 * files, even in chats they have left). Without this, the other people in a chat could keep opening them.
 */
async function removeMyMessageMedia(supabase: Client, userId: string): Promise<void> {
  const bucket = supabase.storage.from(MESSAGE_MEDIA_BUCKET);
  const PAGE = 1000;
  for (let chatOffset = 0; ; chatOffset += PAGE) {
    const { data: chats } = await bucket.list("", { limit: PAGE, offset: chatOffset });
    // Folders come back without an id.
    for (const chat of chats ?? []) {
      if (!chat.name || chat.id) continue;
      for (;;) {
        // Each removal shrinks the folder, so the first page is read again until it comes back empty.
        const { data: files } = await bucket.list(`${chat.name}/${userId}`, { limit: PAGE });
        const paths = (files ?? []).filter((f) => f.id && f.name).map((f) => `${chat.name}/${userId}/${f.name}`);
        if (paths.length === 0) break;
        const { error } = await bucket.remove(paths);
        if (error) break;
      }
    }
    if (!chats || chats.length < PAGE) break;
  }
}

/** Shown to the only owner of the staff who tries to delete their account (the database refuses it too, with the same meaning). */
export const LAST_OWNER_DELETE_MESSAGE = "You are the only owner on the UniBuzz staff. Make someone else an owner in the UniBuzz Master Admin Portal before deleting your account.";

/**
 * Permanently delete the signed-in user's account, their uploads and everything they posted. Sign out afterwards.
 * Staff accounts are checked first: the database refuses to delete the only owner and asks staff for a verified
 * second factor (CampConnect Admin's migration 15, live), and that refusal must come before any upload is removed.
 */
export async function deleteMyAccount(supabase: Client): Promise<void> {
  const staff = await getMyStaffAccess(supabase).catch(() => null);
  if (staff) {
    if (!staff.mfaVerified) throw new Error("Two-factor authentication required");
    if (staff.lastOwner) throw new Error(LAST_OWNER_DELETE_MESSAGE);
  }
  const { data } = await supabase.auth.getUser();
  if (data.user) {
    await removeMyUploads(supabase, data.user.id).catch(() => {});
    await removeMyMessageMedia(supabase, data.user.id).catch(() => {});
  }
  const { error } = await supabase.rpc("delete_my_account");
  if (error) throw error;
}
