import { useCallback, useEffect, useMemo, useRef } from "react";
import { RefreshControl, Text, View, type FlatList } from "react-native";
import { EVENTS_PAGE_SIZE, eventDateRange, groupEventsByDay, listEvents, type EventSummary } from "@apartment-book/shared";
import { ErrorBanner, Loading, useAppearingCells } from "@/components/ui";
import { AnimatedFlatList, listInset } from "@/lib/collapsing-header";
import { savedEvents } from "@/lib/event-saves-store";
import { onEventsChanged } from "@/lib/events-changed";
import { refreshWithHaptic } from "@/lib/haptics";
import { useFeed, useKeepRows } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { useTabBarInset } from "@/lib/tab-bar";
import { useTabReselect } from "@/lib/tab-reselect";
import { useColors } from "@/lib/theme-provider";
import { EventCard, useToggleSavedEvent } from "./event-card";
import { useEventCards } from "./use-event-cards";
import { DayHeader, EventsEmpty, iso, RowGap, type EventsPageProps } from "./events-page";

type Row = { type: "day"; key: string; label: string } | { type: "event"; key: string; event: EventSummary };

/**
 * Official and Unofficial, the Events screen's second and third pages: what the campus has coming, in time order, under
 * one heading per day on the campus's clock, a page at a time from the database (the bar's date pill, the event types
 * picked in the filter sheet and the search narrow it). `official` picks the page: the campus's calendars and its
 * organizations, or the events students posted themselves (migration 82). The rows on screen stay while a new filter
 * loads, so the page never blinks white. An event published, edited or taken down on another screen is read again at
 * once (lib/events-changed.ts), so it is under its day on the way back.
 */
export function AllEventsSection({ official, active, topInset, onScroll, universityId, timeZone, q, dateFilter, categories }: EventsPageProps & { official: boolean }) {
  const colors = useColors();
  const { user } = useSession();
  const saved = savedEvents.useIds(user?.id ?? null);
  const toggleSave = useToggleSavedEvent();
  const feed = useFeed<EventSummary>(
    async (page) => {
      const range = eventDateRange(dateFilter, Date.now(), timeZone);
      const data = await listEvents(supabase, { universityId, official, from: iso(range.from), to: iso(range.to), categories, q: q || undefined, limit: EVENTS_PAGE_SIZE, offset: (page - 1) * EVENTS_PAGE_SIZE });
      // The database does not count: a short page is the last one.
      return { data, totalPages: data.length < EVENTS_PAGE_SIZE ? page : page + 1 };
    },
    [official, universityId, timeZone, q, dateFilter, categories],
  );
  useKeepRows("event", feed.items);
  const refreshFeed = feed.refresh;
  useEffect(() => onEventsChanged(refreshFeed), [refreshFeed]);
  const inset = useMemo(() => listInset(topInset), [topInset]);
  const listRef = useRef<FlatList<Row>>(null);
  const appearCells = useAppearingCells();
  const tabBar = useTabBarInset();
  useTabReselect(() => listRef.current?.scrollToOffset({ offset: inset.topOffset, animated: true }), active);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    for (const group of groupEventsByDay(feed.items, timeZone, Date.now())) {
      out.push({ type: "day", key: `day:${group.key}`, label: group.label });
      for (const e of group.events) out.push({ type: "event", key: e.id, event: e });
    }
    return out;
  }, [feed.items, timeZone]);
  // Like, comments and Going under each event (migration 69).
  const cards = useEventCards(feed.items, user?.id ?? null);
  const { engaged, engagementOf, goingOf, onComments } = cards;
  const renderItem = useCallback(
    ({ item }: { item: Row }) =>
      item.type === "day" ? (
        <DayHeader label={item.label} />
      ) : (
        <EventCard event={item.event} timeZone={timeZone} withDay={false} saved={saved.has(item.event.id)} onToggleSave={toggleSave} engaged={engaged} engagement={engagementOf(item.event.id)} going={goingOf(item.event.id)} onComments={onComments} />
      ),
    [timeZone, saved, toggleSave, engaged, engagementOf, goingOf, onComments],
  );
  const filtered = Boolean(q) || categories.length > 0 || dateFilter !== "any";

  return (
    <View style={{ flex: 1 }}>
      <AnimatedFlatList
        ref={listRef}
        data={rows}
        keyExtractor={(r) => r.key}
        {...inset.list}
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingBottom: 90 + tabBar, paddingTop: inset.paddingTop }}
        CellRendererComponent={appearCells}
        renderItem={renderItem}
        ItemSeparatorComponent={Gap}
        windowSize={9}
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        // The spinner only before the first result: a new filter keeps the last result (or "nothing here") until the new one
        // arrives, so a tap on Today no longer swaps it for a spinner and back (the owner saw it blink, 2026-11-25).
        ListEmptyComponent={feed.loading && feed.round === 0 ? <Loading /> : feed.error ? <View style={{ paddingHorizontal: 16 }}><ErrorBanner message={feed.error} onRetry={feed.refresh} /></View> : <EventsEmpty filtered={filtered} campus={Boolean(universityId)} unofficial={!official} />}
        ListFooterComponent={feed.items.length > 0 && feed.hasMore ? <Text style={{ textAlign: "center", color: colors.faint, padding: 12 }}>Loading more…</Text> : undefined}
        onEndReached={feed.loadMore}
        onEndReachedThreshold={0.6}
        refreshControl={<RefreshControl refreshing={feed.refreshing} onRefresh={refreshWithHaptic(feed.refresh)} progressViewOffset={inset.progressViewOffset} />}
      />
      {cards.sheet}
    </View>
  );
}

/** A gap between two event rows; a day heading brings its own room. */
function Gap({ leadingItem }: { leadingItem?: Row }) {
  return leadingItem?.type === "event" ? <RowGap /> : null;
}
