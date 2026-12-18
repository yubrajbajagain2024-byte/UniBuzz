import Link from "next/link";
import { Suspense } from "react";
import { Search } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { APP_NAME, getTotalUnread, getUnreadNotificationCount, isOrganizationRole, usesBuzz } from "@apartment-book/shared";
import { getCurrentProfile, getCurrentUser, getOrganizationAccountState } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { LinkButton } from "@/components/ui/button";
import { BottomNav } from "./bottom-nav";
import { CreateMenu, UserMenu } from "./menus";
import { NavTabs } from "./nav-tabs";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { SearchBox } from "./search-box";

export async function Navbar() {
  const user = await getCurrentUser();
  const profile = user ? await getCurrentProfile() : null;
  let unread = 0;
  let unreadNotifications = 0;
  if (user) {
    const supabase = await createClient();
    [unread, unreadNotifications] = await Promise.all([
      getTotalUnread(supabase).catch(() => 0),
      getUnreadNotificationCount(supabase).catch(() => 0),
    ]);
  }
  const displayName = profile?.full_name || user?.email?.split("@")[0] || "You";
  // An organization account uses everything but the listings (Explore): no tab, and no listing in Create.
  const organization = isOrganizationRole(profile?.role);
  const explore = !organization;
  // Nor Buzz, which a member who signed up as a professor does not have either; and an organization registered with
  // an address outside its university reads Orbit and creates events alone.
  const buzz = usesBuzz(profile?.role, profile?.academic_role);
  const orbit = !organization || (await getOrganizationAccountState().catch(() => null))?.orbit === true;

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-gray-200 bg-white shadow-sm">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-3 px-3 sm:px-4">
          <div className="flex min-w-0 flex-1 items-center gap-3 md:flex-none md:basis-72 2xl:basis-[30rem]">
            <Link href="/" className="flex shrink-0 items-center gap-2 text-brand-600" aria-label={APP_NAME}>
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-600 bg-aurora text-white">
                <BrandMark id="nav" className="h-7 w-7" />
              </span>
              <span className="hidden text-xl font-bold 2xl:inline">{APP_NAME}</span>
            </Link>
            <Suspense fallback={null}>
              {/* Phones get a magnifier in the right-hand group instead (TikTok style): four 40px buttons left this box about 100px wide. */}
              <SearchBox className="hidden min-w-0 flex-1 md:block md:w-56 md:flex-none 2xl:w-64" />
            </Suspense>
          </div>

          <div className="hidden flex-1 justify-center md:flex">
            <NavTabs unread={unread} userId={user?.id ?? null} explore={explore} />
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2 md:basis-72 2xl:basis-[30rem]">
            <Link href="/search" aria-label="Search" className="flex h-10 w-10 items-center justify-center rounded-full bg-gray-200 text-gray-800 transition-[background-color,scale] duration-150 hover:bg-gray-300 motion-safe:active:scale-95 md:hidden">
              <Search className="h-5 w-5" />
            </Link>
            {user ? (
              <>
                <CreateMenu explore={explore} buzz={buzz} orbit={orbit} />
                <NotificationBell userId={user.id} initialCount={unreadNotifications} />
                <UserMenu userId={user.id} name={displayName} avatarUrl={profile?.avatar_url ?? null} />
              </>
            ) : (
              <>
                <LinkButton href="/login" variant="ghost" size="sm">
                  Log in
                </LinkButton>
                <LinkButton href="/signup" size="sm">
                  Sign up
                </LinkButton>
              </>
            )}
          </div>
        </div>
      </header>
      <BottomNav unread={unread} userId={user?.id ?? null} explore={explore} />
    </>
  );
}
