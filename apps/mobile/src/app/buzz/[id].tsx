import { Stack, useLocalSearchParams } from "expo-router";
import { AccessNotice } from "@/components/access-notice";
import { BuzzThreadScreen } from "@/components/buzz/thread-screen";
import { useAccountAccess } from "@/lib/account-access";
import { phosphor } from "@/lib/palette";

/**
 * /buzz/<id>: one anonymous thread (the same address the website and Buzz notifications use); /buzz/<id>?reply=<reply id>
 * opens it at that reply (a feed card's "Top reply"). Buzz is students' own (migration 83): an organization's account
 * that follows such a link is told so, and nothing of Buzz is asked of the server.
 */
export default function BuzzThreadRoute() {
  const { id, reply } = useLocalSearchParams<{ id: string; reply?: string }>();
  const { access } = useAccountAccess();
  if (!access.buzz) {
    return (
      <>
        <Stack.Screen options={{ headerShown: false }} />
        <AccessNotice notice="buzz" />
      </>
    );
  }
  return (
    <>
      <Stack.Screen options={{ headerShown: false, contentStyle: { backgroundColor: phosphor.canvas } }} />
      <BuzzThreadScreen key={id} threadId={id} replyId={reply ?? null} />
    </>
  );
}
