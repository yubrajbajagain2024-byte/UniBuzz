"use server";

import { revalidatePath } from "next/cache";
import { isClosedAccountRefusal, toggleSaved, type PostTargetType } from "@apartment-book/shared";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/** `gone`: the database refused the save because the post is no longer there for this person (migration 82). */
export async function toggleSavedAction(targetType: PostTargetType, targetId: string): Promise<{ saved: boolean; error?: string; gone?: boolean }> {
  const user = await getCurrentUser();
  if (!user) return { saved: false, error: "Log in to save listings." };
  try {
    const supabase = await createClient();
    const saved = await toggleSaved(supabase, user.id, targetType, targetId);
    revalidatePath("/saved");
    return { saved };
  } catch (error) {
    return { saved: false, error: "Could not update saved listings.", gone: isClosedAccountRefusal(error) };
  }
}
