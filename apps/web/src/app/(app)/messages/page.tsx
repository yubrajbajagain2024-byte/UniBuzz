import type { Metadata } from "next";
import { MessageCircle } from "lucide-react";
import { isOrganizationRole } from "@apartment-book/shared";
import { getCurrentProfile } from "@/lib/auth";
import { LinkButton } from "@/components/ui/button";

export const metadata: Metadata = { title: "Messages" };

export default async function MessagesIndexPage() {
  // An organization account has no "New message": it answers the people who write to it.
  const organization = isOrganizationRole((await getCurrentProfile())?.role);
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-gray-500">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-50 text-brand-600">
        <MessageCircle className="h-8 w-8" />
      </span>
      <p className="text-lg font-semibold text-gray-800">Your messages</p>
      <p className="max-w-xs text-sm">{organization ? "Students who message your organization appear here. Organizations reply; they do not write first." : "Pick a conversation on the left, or start a new chat with a student or a group."}</p>
      {organization ? null : <LinkButton href="/messages/new">New message</LinkButton>}
    </div>
  );
}
