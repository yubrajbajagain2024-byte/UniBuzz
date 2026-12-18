import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, View, useWindowDimensions, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollView, type ScrollViewInstance } from "react-native";
import { useIsFocused } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BuzzSection } from "@/components/home/buzz-section";
import { ForYouSection } from "@/components/home/for-you-section";
import { createOverVideoStore, HOME_TOP_BAR_HEIGHT, HomeTopTabs, useOverVideo, type OverVideoStore } from "@/components/home/home-top-tabs";
import { APP_HOME_START, APP_HOME_TABS, type AppHomeSection } from "@/lib/home-tabs";
import { useCollapsingHeader } from "@/lib/collapsing-header";
import { tabBarInset } from "@/lib/tab-bar";
import { useCollapseOnScroll } from "@/lib/tab-bar-collapse";
import { followOffset, handOverTarget, SectionPagerContext, type SectionPager } from "@/lib/section-pager";
import { OpeningBandContext } from "@/lib/viewer-chrome";
import { onHomeSectionRequest, takeHomeSection } from "@/lib/home-section";
import { useAccountAccess } from "@/lib/account-access";
import { useAppTheme } from "@/lib/theme-provider";

/** The pages, in the order of the tabs. A section with no page here (Posts, Reels) has index -1 and nothing below reaches it. */
const ORDER = APP_HOME_TABS.map((s) => s.value);
const START = Math.max(0, ORDER.indexOf(APP_HOME_START));
const LAST = ORDER.length - 1;
const POSTS = ORDER.indexOf("posts");
const FOR_YOU = ORDER.indexOf("foryou");
const BUZZ = ORDER.indexOf("buzz");
/**
 * The full-screen video page, the one page the top bar goes white and see-through over: Reels, which has no tab in the
 * app (-1), so today no page is. Orbit was that page between 2026-11-21 and 2026-11-24; it is the card feed again.
 */
const REELS = ORDER.indexOf("reels");
/** Closer to a page than this share of a page, the pager counts as resting on it. */
const ON_PAGE = 0.01;
/** Changes of page wait until the pager is this share of a page past the halfway point, so a finger resting on the line cannot buzz back and forth. */
const MARGIN = 0.02;
/** No scroll event for this long, finger up and resting on a page: the pager has stopped, whether or not a momentum-end event comes (the web; Android after a label tap's scroll; a release without a fling). */
const SETTLE_MS = 150;
/** A label tap's scroll takes about a third of a second; one that has not reached its page after this long was lost (another tap, a layout change) and the pager settles where it is. */
const TAP_GIVE_UP_MS = 1000;

const toPage = (pos: number) => Math.min(LAST, Math.max(0, Math.round(pos)));

/**
 * Runs `task` once the JS thread is idle and returns a cancel function. requestIdleCallback where there is one (React
 * Native's new architecture, most browsers; InteractionManager is deprecated and no longer waits for anything), a short
 * timer elsewhere or if it is missing.
 */
function whenIdle(task: () => void): () => void {
  try {
    if (typeof requestIdleCallback === "function") {
      const id = requestIdleCallback(() => task());
      return () => cancelIdleCallback(id);
    }
  } catch {
    // Fall through to the timer.
  }
  const id = setTimeout(task, 50);
  return () => clearTimeout(id);
}

/** The clock and battery: light over full-screen video and in the dark theme. Its own component, so the flip halfway to that page re-renders only this and the top bar. */
const HomeStatusBar = memo(function HomeStatusBar({ overVideo, isDark }: { overVideo: OverVideoStore; isDark: boolean }) {
  const over = useOverVideo(overVideo);
  return <StatusBar style={over || isDark ? "light" : "dark"} />;
});

/**
 * Home: the two pages of APP_HOME_TABS (Orbit | Buzz) side by side in a horizontal pager under the floating
 * top bar, whose tabs sit along its left and whose three icons (Explore, Notifications, Search) sit at its right. Opens
 * on Orbit, the campus's posts and reels as a feed of cards under the story tray (ForYouSection, back as the landing page
 * on 2026-11-24 at the owner's request); a tap on a post's photo or video opens it full screen, TikTok's way, in the
 * viewer, where a swipe up goes on down the feed. Buzz is unchanged. Posts and Reels have no page here (Orbit carries
 * both, and Posts' Following filter is on the website's /?tab=posts). The full-screen Orbit of 2026-11-21 to 11-24
 * (OrbitSection, with its stories row) is kept, mounted nowhere.
 *
 * Swipes feel like X's: nothing in React changes while the finger drags or the page glides. The underline, the labels and
 * the bar's background follow the finger on the native driver (`scrollX`); the scroll listener only decides, without any
 * state, when the page under the finger changes (silently: moving between sections plays no haptic) and when the bar's
 * text turns white over full-screen video (a tiny store only the bar and the status bar read). The section itself (`index`: which page
 * is active, which videos play) is committed once the pager stops. The pages next to the one on screen are mounted
 * ahead of time, once the pager is still and the JS thread idle, so a swipe uncovers a page that has already rendered
 * and loaded.
 */
export default function HomeScreen() {
  const { width, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const { colors, isDark } = useAppTheme();
  const pager = useRef<ScrollViewInstance>(null);
  /**
   * Buzz is students' own: for an organization account, and for a member who signed up as a professor, the pager stays
   * on Orbit (it does not scroll, the Buzz page is never filled, and the top bar shows no Buzz label), so nothing of
   * Buzz is asked of the server.
   */
  const noBuzz = !useAccountAccess().access.buzz;
  /** The section on screen: committed once the pager stops (at once for `jump`), never in the middle of a move. */
  const [index, setIndex] = useState(START);
  const indexRef = useRef(START);
  /** Pages mounted so far (they stay mounted): the first one, then its neighbours ahead of time. */
  const [mounted, setMounted] = useState<ReadonlySet<number>>(() => new Set([START]));
  const mountedRef = useRef(mounted);
  /** Which way the last move went (+1 right, -1 left): the neighbour on that side is mounted first. */
  const heading = useRef(1);
  /** The page under the finger: it changes at the halfway point of a swipe. */
  const under = useRef(START);
  /** Page a label tap is scrolling to, and when it was tapped; until it gets there, the scroll is not a swipe and does not settle. */
  const target = useRef<number | null>(null);
  const tappedAt = useRef(0);
  /** The finger is on the pager. */
  const dragging = useRef(false);
  /** A photo carousel's swipe the pager follows (see sectionPagers): the page it started on, or null. */
  const handOver = useRef<number | null>(null);
  /** The finger is on the pager or the page is still gliding (a swipe's momentum, a label tap's scroll): nothing is mounted now. */
  const moving = useRef(false);
  /** The pager's offset in the last scroll event. */
  const lastX = useRef(START * width);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelPrefetch = useRef<(() => void) | null>(null);
  /**
   * The width the pager was last placed at (0 = not yet). Scroll events and settles count only once the pager has been put
   * on its page at the current width, so the first layout or a rotation cannot change the page by accident. A width, not a
   * flag reset by an effect: an effect can run after the first layout and would leave the pager ignored for good.
   */
  const placedWidth = useRef(0);
  /** Same object on every render: a new one would send the pager back to the starting page. */
  const initialOffset = useRef({ x: START * width, y: 0 });
  /** The pager's offset, kept up to date on the native side so the underline, the labels and the bar's background follow the finger. */
  const scrollX = useRef(new Animated.Value(START * width)).current;
  /** The top bar's white look over full-screen video: flipped by the scroll listener halfway in or out of that page (none today: see REELS), read only by the bar and the status bar. */
  const [overVideo] = useState(() => createOverVideoStore(START === REELS));
  /** Whether the page under the finger is Posts, flipped halfway like overVideo: the bar's "Following" title reads it. */
  const [onPosts] = useState(() => createOverVideoStore(START === POSTS));
  const [barHeight, setBarHeight] = useState(insets.top + HOME_TOP_BAR_HEIGHT);
  /**
   * The bottom bar collapses to its Home button on a flick down Orbit or Buzz and comes back as it scrolls back, like
   * Reddit's (lib/tab-bar-collapse.ts). Another section, or leaving Home, brings the whole bar back.
   */
  const feedOn = focused && (ORDER[index] === "foryou" || ORDER[index] === "buzz");
  const trackTabBar = useCollapseOnScroll(feedOn);
  /** The bar slides away as the page on screen scrolls down and back as soon as it scrolls up (Instagram): Orbit and Buzz each feed it their scroll; full-screen video would never move it. */
  const { translateY: barShift, select: followPage, reveal: revealBar, onScroll: onPageScroll, scrollValue, hidden: barHidden } = useCollapsingHeader(ORDER.length, barHeight, START === REELS ? -1 : START, trackTabBar);
  /**
   * Between the top bar (as far as it has slid away) and the floating tab bar: what a tapped picture zooms open from. Up
   * to the screen's top edge once the bar has gone: nothing but a soft shade is drawn over the feed under the status bar.
   */
  const openingBand = useCallback(() => ({ top: Math.max(0, barHeight - barHidden()), bottom: windowHeight - tabBarInset(insets) }), [barHeight, barHidden, windowHeight, insets]);
  const [pageHeight, setPageHeight] = useState(0);

  const section: AppHomeSection = ORDER[index] ?? APP_HOME_START;

  /** Mounts the pages that are not mounted yet, in one commit; nothing at all when they already are. */
  const mount = useCallback((pages: number[]) => {
    const add = pages.filter((p) => p >= 0 && p <= LAST && !mountedRef.current.has(p));
    if (add.length === 0) return;
    const next = new Set(mountedRef.current);
    for (const p of add) next.add(p);
    mountedRef.current = next;
    setMounted(next);
  }, []);

  /** Once the pager is still and the JS thread idle, mounts one missing neighbour of the page on screen. Every commit asks again (the effect below), so they come one at a time. */
  const prefetch = useCallback(() => {
    cancelPrefetch.current?.();
    cancelPrefetch.current = whenIdle(() => {
      cancelPrefetch.current = null;
      // Never under a moving pager: the settle that ends the move asks again.
      if (moving.current || settleTimer.current) return;
      const i = indexRef.current;
      const next = [i + heading.current, i - heading.current].find((p) => p >= 0 && p <= LAST && !mountedRef.current.has(p));
      if (next !== undefined) mount([next]);
    });
  }, [mount]);
  const stopPrefetch = useCallback(() => {
    cancelPrefetch.current?.();
    cancelPrefetch.current = null;
  }, []);
  useEffect(() => {
    prefetch();
  }, [index, mounted, prefetch]);

  /** Page i becomes the section on screen: the one React commit of a move. */
  const commit = useCallback(
    (i: number) => {
      under.current = i;
      overVideo.set(i === REELS);
      onPosts.set(i === POSTS);
      followPage(i === REELS ? -1 : i);
      // A page uncovered before it was mounted (a very fast double swipe) mounts now, in the same commit.
      mount([i]);
      if (i === indexRef.current) return;
      heading.current = i > indexRef.current ? 1 : -1;
      indexRef.current = i;
      setIndex(i);
    },
    [mount, overVideo, onPosts, followPage],
  );

  const stopSettleTimer = useCallback(() => {
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = null;
  }, []);

  /** The pager stopped at offset x: commit the page there, then let the neighbours mount. Calling it twice for one stop is harmless. */
  const settle = useCallback(
    (x: number) => {
      stopSettleTimer();
      if (width <= 0 || placedWidth.current !== width) return;
      target.current = null;
      moving.current = false;
      commit(toPage(x / width));
      prefetch();
    },
    [commit, prefetch, stopSettleTimer, width],
  );

  /** A label tap's scroll is still on its way to its page: it passes other pages, and one replaced by a second tap can stop short. */
  const tapUnderway = useCallback((pos: number) => target.current !== null && Math.abs(pos - target.current) > ON_PAGE && Date.now() - tappedAt.current < TAP_GIVE_UP_MS, []);

  /** For a stop that sends no momentum-end event: armed again by every scroll event, it settles once the pager has rested on a page for a moment with the finger up. */
  const armSettleTimer: () => void = useCallback(() => {
    stopSettleTimer();
    settleTimer.current = setTimeout(() => {
      settleTimer.current = null;
      if (dragging.current || handOver.current !== null || width <= 0) return;
      const pos = lastX.current / width;
      // Still between pages: the next scroll event arms the timer again.
      if (Math.abs(pos - Math.round(pos)) > ON_PAGE) return;
      if (tapUnderway(pos)) armSettleTimer();
      else settle(lastX.current);
    }, SETTLE_MS);
  }, [settle, stopSettleTimer, tapUnderway, width]);
  useEffect(
    () => () => {
      stopPrefetch();
      stopSettleTimer();
    },
    [stopPrefetch, stopSettleTimer],
  );

  // Keep the current page in place when the pager is first laid out and when the screen width changes.
  const place = useCallback(() => {
    if (width <= 0) return;
    lastX.current = indexRef.current * width;
    pager.current?.scrollTo({ x: indexRef.current * width, animated: false });
    placedWidth.current = width;
  }, [width]);

  // Another screen asked for a section (for example "Reels" right after posting a reel): jump there without animation. A
  // section without a page of its own (Posts, Reels) is carried by Orbit, so that is where it lands.
  const jump = useCallback(() => {
    const wanted = takeHomeSection();
    if (!wanted) return;
    const i = ORDER.indexOf(wanted) >= 0 && !(noBuzz && wanted === "buzz") ? ORDER.indexOf(wanted) : START;
    target.current = null;
    moving.current = false;
    stopSettleTimer();
    revealBar();
    commit(i);
    lastX.current = i * width;
    pager.current?.scrollTo({ x: i * width, animated: false });
  }, [commit, noBuzz, revealBar, stopSettleTimer, width]);
  useEffect(() => {
    if (!focused) return;
    jump();
    return onHomeSectionRequest(jump);
  }, [focused, jump]);
  // An account found to have no Buzz once its profile arrived (a moment after the first paint) is brought back to Orbit
  // if it had reached the Buzz page meanwhile: that page is empty for it, and the pager no longer scrolls.
  useEffect(() => {
    if (!noBuzz || ORDER[indexRef.current] !== "buzz") return;
    target.current = null;
    moving.current = false;
    stopSettleTimer();
    commit(START);
    lastX.current = START * width;
    pager.current?.scrollTo({ x: START * width, animated: false });
  }, [commit, noBuzz, stopSettleTimer, width]);

  /** A label tap (or the feed menu's Following, which goes to Posts): the section is committed when the scroll ends. */
  const select = useCallback(
    (s: AppHomeSection) => {
      const i = ORDER.indexOf(s);
      if (i < 0 || i === (target.current ?? under.current) || (noBuzz && s === "buzz")) return;
      revealBar();
      if (width <= 0) return commit(i);
      target.current = i;
      tappedAt.current = Date.now();
      moving.current = true;
      stopPrefetch();
      pager.current?.scrollTo({ x: i * width, animated: true });
      // iOS ends the scroll with onMomentumScrollEnd; elsewhere the timer settles it once the pager rests on the page.
      armSettleTimer();
    },
    [armSettleTimer, commit, noBuzz, revealBar, stopPrefetch, width],
  );
  const onBarLayout = useCallback((e: LayoutChangeEvent) => setBarHeight(Math.round(e.nativeEvent.layout.height)), []);

  /**
   * A swipe a photo carousel on page `from` took past its last photo (or first): the pager follows the finger, as if the
   * swipe had started on it, never further than the page beside (lib/section-pager.ts). A swipe the pager has itself
   * is left alone.
   */
  const followCarousel = (from: number, dx: number) => {
    if (dragging.current || width <= 0) return;
    if (handOver.current === null) {
      // What a drag's start does (onBeginDrag), for a drag the pager itself never saw begin.
      handOver.current = from;
      moving.current = true;
      target.current = null;
      under.current = from;
      stopSettleTimer();
      stopPrefetch();
      revealBar();
    }
    const x = followOffset(handOver.current, dx, width, LAST);
    lastX.current = x;
    pager.current?.scrollTo({ x, animated: false });
  };
  /** That swipe let go: the pager glides on to the section beside, or back, as after a label tap, and settles there. */
  const releaseCarousel = (dx: number, vx: number) => {
    const from = handOver.current;
    handOver.current = null;
    if (from === null || width <= 0) return;
    const to = handOverTarget(from, dx, vx, width, LAST);
    target.current = to;
    tappedAt.current = Date.now();
    moving.current = true;
    pager.current?.scrollTo({ x: to * width, animated: true });
    armSettleTimer();
  };
  const carouselRef = useRef({ follow: followCarousel, release: releaseCarousel });
  carouselRef.current = { follow: followCarousel, release: releaseCarousel };
  /**
   * What each page's photo carousels see of the pager: one value per page, the same for good, so no page re-renders for
   * it. Never past For you or Reels, so a swipe never reaches another tab.
   */
  const sectionPagers = useMemo<SectionPager[]>(
    () =>
      ORDER.map((_, i) => ({
        follow: (dx: number) => carouselRef.current.follow(i, dx),
        release: (dx: number, vx: number) => carouselRef.current.release(dx, vx),
      })),
    [],
  );

  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (width <= 0 || placedWidth.current !== width) return;
      const x = e.nativeEvent.contentOffset.x;
      lastX.current = x;
      const pos = x / width;
      // The bar's text turns white over full-screen video at the halfway point, whoever moves the pager: a tiny store,
      // only the bar re-renders. (With no such page, REELS is -1 and the bar always keeps its own colours.)
      const fromReels = REELS >= 0 ? Math.abs(pos - REELS) : Infinity;
      if (fromReels < 0.5 - MARGIN) overVideo.set(true);
      else if (fromReels > 0.5 + MARGIN) overVideo.set(false);
      const fromPosts = Math.abs(pos - POSTS);
      if (fromPosts < 0.5 - MARGIN) onPosts.set(true);
      else if (fromPosts > 0.5 + MARGIN) onPosts.set(false);
      // A swipe (not a label tap's scroll): note the page under the finger once it changes, halfway across. No state.
      if (target.current === null && Math.abs(pos - under.current) > 0.5 + MARGIN) {
        const page = toPage(pos);
        if (page !== under.current) under.current = page;
      }
      armSettleTimer();
    },
    [armSettleTimer, overVideo, onPosts, width],
  );
  // One handler for both jobs: scrollX follows the finger on the UI thread, the tracking above runs as its listener.
  const onPagerScroll = useMemo(() => Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: true, listener: onScroll }), [onScroll, scrollX]);

  const onBeginDrag = useCallback(() => {
    dragging.current = true;
    moving.current = true;
    stopSettleTimer();
    stopPrefetch();
    // The labels come back for the swipe, wherever the page had scrolled them.
    revealBar();
    if (target.current !== null && width > 0) {
      // The finger caught a label tap's scroll: from here on it is a swipe, counted from the page under the finger now.
      target.current = null;
      under.current = toPage(lastX.current / width);
    }
  }, [revealBar, stopPrefetch, stopSettleTimer, width]);

  const onEndDrag = useCallback(() => {
    dragging.current = false;
    // A release without a fling sends no momentum events: the timer settles the pager then.
    armSettleTimer();
  }, [armSettleTimer]);

  // Ends a swipe's glide, a label tap's scroll (iOS) and a jump; never acted on while a finger holds the pager.
  const onMomentumEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (dragging.current || handOver.current !== null || width <= 0) return;
      const x = e.nativeEvent.contentOffset.x;
      // A tap's scroll cut short by a second tap: the timer waits for the one that reaches its page.
      if (tapUnderway(x / width)) armSettleTimer();
      else settle(x);
    },
    [armSettleTimer, settle, tapUnderway, width],
  );

  const page = pageHeight > 0 ? { width, height: pageHeight } : { width, flex: 1 };
  const orbitOn = focused && section === "foryou";
  const buzzOn = focused && section === "buzz";
  // Each page keeps its element while its own props stay the same, so a settle re-renders the section that was left and
  // the one that was reached, not both.
  const orbit = useMemo(() => <ForYouSection active={orbitOn} topInset={barHeight} onScroll={onPageScroll(FOR_YOU)} />, [orbitOn, barHeight, onPageScroll]);
  const buzzScroll = useMemo(() => ({ onScroll: onPageScroll(BUZZ), scrollY: scrollValue(BUZZ), barShift }), [onPageScroll, scrollValue, barShift]);
  const buzz = useMemo(() => <BuzzSection active={buzzOn} topInset={barHeight} scroll={buzzScroll} />, [buzzOn, barHeight, buzzScroll]);
  // Posts and Reels have no page here: Orbit carries both (see lib/home-tabs.ts).
  const content: Record<AppHomeSection, ReactNode> = { foryou: orbit, buzz: noBuzz ? null : buzz, posts: null, reels: null };

  return (
    <View style={{ flex: 1, backgroundColor: section === "reels" ? colors.mediaBg : colors.bg }}>
      {focused ? <HomeStatusBar overVideo={overVideo} isDark={isDark} /> : null}
      <OpeningBandContext.Provider value={openingBand}>
      <View style={{ flex: 1 }} onLayout={(e) => setPageHeight(Math.round(e.nativeEvent.layout.height))}>
        <Animated.ScrollView
          ref={pager}
          horizontal
          pagingEnabled
          scrollEnabled={!noBuzz}
          bounces={false}
          overScrollMode="never"
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentOffset={initialOffset.current}
          scrollEventThrottle={16}
          onContentSizeChange={place}
          onScrollBeginDrag={onBeginDrag}
          onScrollEndDrag={onEndDrag}
          onScroll={onPagerScroll}
          onMomentumScrollEnd={onMomentumEnd}
          style={{ flex: 1 }}
        >
          {ORDER.map((s, i) => (
            // A page not mounted yet is just its background, so one uncovered early (a very fast double swipe) is never a hole.
            <View key={s} style={[page, { backgroundColor: s === "reels" ? colors.mediaBg : colors.bg }]}>
              {mounted.has(i) ? <SectionPagerContext.Provider value={sectionPagers[i]!}>{content[s]}</SectionPagerContext.Provider> : null}
            </View>
          ))}
        </Animated.ScrollView>
      </View>
      </OpeningBandContext.Provider>
      <HomeTopTabs section={section} onSelect={select} overVideo={overVideo} onPosts={onPosts} scrollX={scrollX} pageWidth={width} onLayout={onBarLayout} translateY={barShift} />
    </View>
  );
}
