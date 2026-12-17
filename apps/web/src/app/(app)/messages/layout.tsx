import { accountAccess, listConversations, messagesEmptyText } from "@apartment-book/shared";
import { getCurrentProfile, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ConversationList } from "@/components/messages/conversation-list";
import { MessagesPathsProvider } from "@/components/messages/messages-paths";
import { MessagesShell } from "@/components/messages/messages-shell";

export default async function MessagesLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser("/messages");
  const conversations = await listConversations(await createClient(), user.id);
  // An organization answers the people who write to it and starts no conversation (the database refuses one): its list
  // has no "New message", and when empty it does not tell it to message a listing's owner or to start a chat.
  const role = (await getCurrentProfile())?.role;
  const shell = (
    <MessagesShell list={<ConversationList conversations={conversations} currentUserId={user.id} />}>
      {children}
    </MessagesShell>
  );
  if (accountAccess(role).startsChats) return shell;
  // The student site's Messages, without "new chat" (the provider's value is plain data: it crosses to the client).
  return <MessagesPathsProvider value={{ base: "/messages", newChat: null, profile: "/profile", emptyText: messagesEmptyText(role), audience: "student" }}>{shell}</MessagesPathsProvider>;
}
