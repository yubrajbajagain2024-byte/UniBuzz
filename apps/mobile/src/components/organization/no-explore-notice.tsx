import { exploreNoticeBody } from "@apartment-book/shared";
import { AccessNotice } from "@/components/access-notice";
import { useAccountAccess } from "@/lib/account-access";

/**
 * What an organization account finds where Explore would be (housing, roommates, the Marketplace and their create
 * flows): organization accounts do not use listings (migration 82; the database refuses them too), so a link that
 * lands here says so and offers the way back instead of an empty list. What it is told to do instead follows what
 * its address opens: one that only reads Orbit is not told to post or share Stories.
 */
export function NoExploreNotice() {
  const { access } = useAccountAccess();
  return <AccessNotice notice="explore" body={exploreNoticeBody(access.orbit)} />;
}
