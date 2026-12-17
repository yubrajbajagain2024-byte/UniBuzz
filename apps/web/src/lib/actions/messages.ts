"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  startListingInquiry,
  addGroupMembers,
  createGroupConversation,
  flattenZodError,
  getOrCreateDirectConversation,
  groupSchema,
  isClosedAccountRefusal,
  leaveConversation,
  listFriends,
  recordContact,
  renameGroup,
  startBusinessInquiry,
  startListingConversation,
  sendSharedPost,
  sharedPostOf,
  unavailableSentence,
  type ShareFailure,
  type SharedPost,
} from "@apartment-book/shared";
import { getCurrentUser, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { errorMessage } from "@/lib/utils";
import type { FormState } from "./types";

/** "Message" button on listings and profiles: opens (or creates) the 1:1 chat. */
export async function startDirectConversationAction(formData: FormData): Promise<void> {
  const otherUserId = String(formData.get("userId") ?? "");
  const prefill = String(formData.get("prefill") ?? "").slice(0, 300);
  const returnTo = String(formData.get("returnTo") ?? "/");
  const user = await requireUser(returnTo);
  const targetType = String(formData.get("targetType") ?? "");
  const targetId = String(formData.get("targetId") ?? "");
  // An anonymous listing names nobody: the database opens the chat with its poster and keeps them hidden there.
  const anonymous = formData.get("anonymous") === "1" && (targetType === "roommate" || targetType === "item") && Boolean(targetId);
  if (!anonymous && (!otherUserId || otherUserId === user.id)) redirect(returnTo);

  const supabase = await createClient();
  // A listing from the business portal opens the business's inquiry chat (the whole team answers), not a chat with one person.
  const businessId = String(formData.get("businessId") ?? "") || null;
  let conversationId: string;
  try {
    conversationId = anonymous
      ? await startListingInquiry(supabase, targetType as "roommate" | "item", targetId)
      : businessId && targetType === "apartment" && targetId
        ? await startListingConversation(supabase, { targetType, targetId, posterId: otherUserId, businessId })
        : await getOrCreateDirectConversation(supabase, otherUserId);
  } catch (error) {
    // An organization account that closed while its Message button was on the page: said as the account going.
    redirect(`${returnTo}?error=${encodeURIComponent(isClosedAccountRefusal(error) ? unavailableSentence("account") : errorMessage(error))}`);
  }
  // Count this as a contact on the listing (owner stats). Never blocks the chat.
  if ((targetType === "apartment" || targetType === "item" || targetType === "roommate") && targetId) {
    await recordContact(supabase, targetType, targetId).catch(() => {});
  }
  const query = prefill ? `?prefill=${encodeURIComponent(prefill)}` : "";
  redirect(`/messages/${conversationId}${query}`);
}

/** "Message" on a deal: the business's inquiry chat, with the whole team, prefilled with what the student asks about. */
export async function startDealInquiryAction(formData: FormData): Promise<void> {
  const dealId = String(formData.get("dealId") ?? "");
  const prefill = String(formData.get("prefill") ?? "").slice(0, 300);
  await requireUser("/deals");
  let conversationId: string;
  try {
    conversationId = await startBusinessInquiry(await createClient(), "deal", dealId);
  } catch (error) {
    redirect(`/deals?error=${encodeURIComponent(errorMessage(error))}`);
  }
  redirect(`/messages/${conversationId}${prefill ? `?prefill=${encodeURIComponent(prefill)}` : ""}`);
}

/**
 * Desktop chat dock: open (or create) the 1:1 chat, or a business listing's inquiry chat, and return its id instead of
 * navigating. Records the listing contact like the redirecting version.
 */
export async function openDirectConversationAction(
  otherUserId: string,
  target?: { type: "apartment" | "item" | "roommate"; id: string } | null,
  businessId?: string | null,
  anonymous = false,
): Promise<{ conversationId?: string; error?: string; gone?: boolean }> {
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in to send messages" };
  const inquiry = anonymous && target && (target.type === "roommate" || target.type === "item") ? (target as { type: "roommate" | "item"; id: string }) : null;
  if (!inquiry && (!otherUserId || otherUserId === user.id)) return { error: "Invalid user" };
  try {
    const supabase = await createClient();
    const conversationId = inquiry
      ? await startListingInquiry(supabase, inquiry.type, inquiry.id)
      : businessId && target?.type === "apartment"
        ? await startListingConversation(supabase, { targetType: "apartment", targetId: target.id, posterId: otherUserId, businessId })
        : await getOrCreateDirectConversation(supabase, otherUserId);
    if (target) await recordContact(supabase, target.type, target.id).catch(() => {});
    return { conversationId };
  } catch (error) {
    // `gone`: the account closed while its button was on the page (migration 82), which the button says in those words.
    return { error: errorMessage(error), gone: isClosedAccountRefusal(error) };
  }
}

/** New conversation page: one person -> direct chat, several -> group. */
export async function createConversationAction(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser("/messages/new");
  const memberIds = formData.getAll("memberIds").filter((v): v is string => typeof v === "string" && v.length > 0);
  const name = String(formData.get("name") ?? "").trim();
  const supabase = await createClient();

  if (memberIds.length === 0) return { error: "Pick at least one person to message." };

  let conversationId: string;
  try {
    if (memberIds.length === 1 && !name) {
      conversationId = await getOrCreateDirectConversation(supabase, memberIds[0]);
    } else {
      const parsed = groupSchema.safeParse({ name, memberIds });
      if (!parsed.success) {
        return { error: "Please fix the highlighted fields.", fieldErrors: flattenZodError(parsed.error).fieldErrors, values: { name } };
      }
      conversationId = await createGroupConversation(supabase, parsed.data.name, parsed.data.memberIds);
    }
  } catch (error) {
    return { error: errorMessage(error), values: { name } };
  }

  revalidatePath("/messages", "layout");
  redirect(`/messages/${conversationId}`);
}

export async function addMembersAction(conversationId: string, memberIds: string[]): Promise<{ error?: string }> {
  await requireUser(`/messages/${conversationId}`);
  try {
    const supabase = await createClient();
    await addGroupMembers(supabase, conversationId, memberIds);
    revalidatePath("/messages", "layout");
    return {};
  } catch (error) {
    return { error: errorMessage(error) };
  }
}

export async function renameGroupAction(conversationId: string, name: string): Promise<{ error?: string }> {
  await requireUser(`/messages/${conversationId}`);
  const trimmed = name.trim();
  if (trimmed.length < 2) return { error: "Group name is too short." };
  try {
    const supabase = await createClient();
    await renameGroup(supabase, conversationId, trimmed.slice(0, 80));
    revalidatePath("/messages", "layout");
    return {};
  } catch (error) {
    return { error: errorMessage(error) };
  }
}

export async function leaveGroupAction(conversationId: string): Promise<void> {
  const user = await requireUser("/messages");
  const supabase = await createClient();
  await leaveConversation(supabase, conversationId, user.id);
  revalidatePath("/messages", "layout");
  redirect("/messages");
}

const recipientsSchema = z.array(z.uuid()).min(1).max(20);
const NOTE_MAX = 500;

/**
 * The share sheet's Send: the post, reel or listing snapshot goes to each picked friend as a direct message, with the
 * note (if any) as its text. Only friends (people you follow who follow you back) are accepted; anyone else in the
 * list is reported back in `failed` without a message being sent. `reasons` says why each one failed, as the database
 * answered (shareFailureOf), so the dialog never guesses.
 */
export async function sendSharedPostAction(recipientIds: string[], sharedPost: SharedPost, note: string): Promise<{ sent: string[]; failed: string[]; reasons: Record<string, ShareFailure>; error?: string }> {
  const nothing = { sent: [] as string[], failed: [] as string[], reasons: {} as Record<string, ShareFailure> };
  const user = await getCurrentUser();
  if (!user) return { ...nothing, error: "Log in to share with friends" };
  const recipients = recipientsSchema.safeParse(recipientIds);
  if (!recipients.success) return { ...nothing, error: "Pick between 1 and 20 friends." };
  const shared = sharedPostOf(sharedPost);
  if (!shared) return { ...nothing, error: "This can't be shared." };
  const text = (typeof note === "string" ? note : "").trim().slice(0, NOTE_MAX);
  try {
    const supabase = await createClient();
    const friends = new Set((await listFriends(supabase)).map((f) => f.id));
    const ids = [...new Set(recipients.data)].filter((id) => id !== user.id);
    const result = await sendSharedPost(supabase, { senderId: user.id, recipientIds: ids.filter((id) => friends.has(id)), sharedPost: shared, note: text });
    const strangers = ids.filter((id) => !friends.has(id));
    const reasons = { ...result.reasons };
    for (const id of strangers) reasons[id] = { kind: "other", message: "Only friends (people you follow who follow you back) can be sent shares." };
    return { sent: result.sent, failed: [...result.failed, ...strangers], reasons };
  } catch (error) {
    return { ...nothing, error: errorMessage(error) };
  }
}
