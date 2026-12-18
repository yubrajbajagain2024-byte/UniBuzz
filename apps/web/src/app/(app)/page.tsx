import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ACCESS_NOTICES,
  accessNoticeKey,
  accountAccess,
  buzzNoticeBody,
  DEFAULT_HOME_SECTION,
  exploreNoticeBody,
  finishProfilePrompt,
  getOnboardingState,
  HOME_SECTIONS,
  isOrganizationRole,
  ONBOARDING_DONE,
  ORGANIZATION_ORBIT_READ_ONLY,
  usesBuzz,
  type HomeSection,
} from "@apartment-book/shared";
import { getCurrentProfile, getCurrentUser, getOrganizationAccountState, ORGANIZATION_ACCOUNT_PATH } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { cn, firstParam } from "@/lib/utils";
import { FinishProfilePrompt } from "@/components/welcome/finish-profile-prompt";
import { HomeTabs } from "@/components/home/home-tabs";
import { HomeSwipe } from "@/components/home/home-swipe";
import { ForYouFeed } from "@/components/home/for-you-feed";
import { loadForYouSection } from "@/components/home/for-you-section.server";
import { PostsFeed } from "@/components/home/posts-feed";
import { loadPostsSection } from "@/components/home/posts-section.server";
import { ReelsFeed } from "@/components/home/reels-feed";
import { loadReelsSection } from "@/components/home/reels-section.server";
import { BuzzFeed } from "@/components/home/buzz-feed";
import { loadBuzzSection } from "@/components/home/buzz-section.server";

type SearchParams = { [key: string]: string | string[] | undefined };

/** The landing tab is the site's Home in the browser tab; the others go by their own name. */
const TITLES: Record<HomeSection, string> = { foryou: "Home", buzz: "Buzz", posts: "Posts", reels: "Reels" };

function sectionFrom(params: SearchParams): HomeSection {
  const tab = firstParam(params.tab);
  return HOME_SECTIONS.find((s) => s.value === tab)?.value ?? DEFAULT_HOME_SECTION;
}

export async function generateMetadata({ searchParams }: { searchParams: Promise<SearchParams> }): Promise<Metadata> {
  return { title: TITLES[sectionFrom(await searchParams)] };
}

/** Home: For you | Buzz | Reels in the tab row, plus Posts at /?tab=posts without a tab of its own. The apartment listings moved to /apartments. */
export default async function HomePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const section = sectionFrom(params);
  // Someone browsing every campus stays on "All universities" when they change tab.
  const all = firstParam(params.university) === "all";
  const [user, profile, supabase] = await Promise.all([getCurrentUser(), getCurrentProfile(), createClient()]);
  // Buzz is students' own: an organization account and a member who signed up as a professor have no Buzz tab, and
  // its address shows Home instead.
  const buzz = usesBuzz(profile?.role, profile?.academic_role);
  if (section === "buzz" && !buzz) redirect("/?notice=buzz");
  // An organization registered with an address outside its university reads Orbit: say so once, with the way out.
  const account = await getOrganizationAccountState().catch(() => null);
  const reading = account?.orbit === false;
  // Sent here from a page this account is kept out of on purpose (Buzz, Explore): say which and why. Only an account
  // that is in fact kept out is told, so the address alone shows nothing to a student.
  const access = accountAccess(profile?.role, account?.orbit, profile?.academic_role);
  const asked = accessNoticeKey(firstParam(params.notice));
  const notice = asked && asked !== "orbit" && !access[asked] ? asked : null;
  // Someone who skipped a step of the sign-up flow is asked once on Home to finish their profile (migration 84), with
  // the step to open; the prompt can be put away. An organization account has no such steps.
  const prompt =
    section === DEFAULT_HOME_SECTION && profile && !isOrganizationRole(profile.role)
      ? finishProfilePrompt(await getOnboardingState(supabase).catch(() => ONBOARDING_DONE), profile)
      : null;

  return (
    <div className="-mt-4 flex w-full flex-col gap-1 sm:mt-0 sm:gap-4">
      <HomeTabs active={section} all={all} buzz={buzz} />
      {notice ? (
        <p role="status" className="mx-auto w-full max-w-[500px] rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700" data-testid="access-notice" data-notice={notice}>
          <span className="font-semibold text-gray-900">{ACCESS_NOTICES[notice].title}.</span> {notice === "explore" ? exploreNoticeBody(access.orbit) : buzzNoticeBody(profile?.academic_role)}
        </p>
      ) : null}
      {prompt && profile ? <FinishProfilePrompt userId={profile.id} title={prompt.title} body={prompt.body} href={`/welcome/${prompt.step}`} /> : null}
      {reading ? (
        <p className="mx-auto w-full max-w-[500px] rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="orbit-read-only">
          {ORGANIZATION_ORBIT_READ_ONLY}{" "}
          <Link href={`${ORGANIZATION_ACCOUNT_PATH}#email`} className="font-semibold underline">
            Change email
          </Link>
        </p>
      ) : null}
      {/* For you, Posts and Buzz are one 500px column; Reels gets a little more room for its previous / next buttons. */}
      <div className={cn("mx-auto w-full", section === "reels" ? "max-w-[640px]" : "max-w-[500px]")}>
        {/* On a touch screen, swiping the section sideways moves to the tab next to it. */}
        <HomeSwipe section={section} all={all} buzz={buzz}>
          <HomeSectionBody section={section} load={{ supabase, user, profile, params }} />
        </HomeSwipe>
      </div>
    </div>
  );
}

async function HomeSectionBody({
  section,
  load,
}: {
  section: HomeSection;
  load: { supabase: Awaited<ReturnType<typeof createClient>>; user: Awaited<ReturnType<typeof getCurrentUser>>; profile: Awaited<ReturnType<typeof getCurrentProfile>>; params: SearchParams };
}) {
  const { supabase, user, profile, params } = load;
  // Every feed keeps its own list once mounted, so the key remounts it when the campus (or another filter) changes and it starts from page one again.
  switch (section) {
    case "foryou": {
      const props = await loadForYouSection(supabase, user, profile, params);
      return <ForYouFeed key={props.filters.universityId ?? "all"} {...props} />;
    }
    case "buzz": {
      const props = await loadBuzzSection(supabase, user, profile, params);
      return <BuzzFeed key={JSON.stringify(props.filters)} {...props} />;
    }
    case "posts": {
      const props = await loadPostsSection(supabase, user, profile, params);
      return <PostsFeed key={JSON.stringify(props.filters)} {...props} />;
    }
    case "reels": {
      const props = await loadReelsSection(supabase, user, profile, params);
      return <ReelsFeed key={props.universityId ?? "all"} {...props} />;
    }
  }
}
