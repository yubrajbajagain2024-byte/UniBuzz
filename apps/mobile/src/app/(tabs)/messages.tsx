import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, BackHandler, Keyboard, Platform, Pressable, RefreshControl, StyleSheet, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance, type TextInputInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect, useIsFocused, useRouter } from "expo-router";
import { listConversations, listFriends, markConversationRead, markConversationsRead, MUTE_DURATIONS, muteLabel, type ConversationSummary, type MessageWithSender, type MuteDuration, type MuteScope, type ProfileSummary } from "@apartment-book/shared";
import { useActionSheet, type SheetOption } from "@/components/action-sheet";
import { INBOX_HEADER_HEIGHT, INBOX_PAGES, InboxHeader, InboxSearchField, NewChatButton } from "@/components/messages/inbox-header";
import { InboxMessageRow, InboxNote, InboxRow, InboxSectionHeader } from "@/components/messages/inbox-row";
import { inInbox, matchConversations, useMessageSearch, useNow, useUsernames, type InboxFilter, type InboxPage } from "@/components/messages/inbox-utils";
import { InboxOnlineFriends, useOpenFriendChat } from "@/components/messages/online-friends";
import { Button, EmptyState, ErrorBanner, Loading, useAppearingCells } from "@/components/ui";
import { hapticTap, refreshWithHaptic } from "@/lib/haptics";
import { useQuery } from "@/lib/hooks";
import { conversationKey, warmChat } from "@/lib/chat-warm";
import { remember } from "@/lib/query-cache";
import { useIsOrganizationAccount } from "@/lib/organization-account";
import { useSession } from "@/lib/session";
import { AnimatedFlatList, listInset, useCollapsingHeader } from "@/lib/collapsing-header";
import { supabase } from "@/lib/supabase";
import { useTabBarInset } from "@/lib/tab-bar";
import { radius, space } from "@/lib/theme";
import { makeStyles, useColors } from "@/lib/theme-provider";
import { useMessageRequests } from "@/lib/use-message-requests";
import { useMutes } from "@/lib/use-mutes";
import { reportMessagesRead } from "@/lib/use-unread";
import { useTabReselect } from "@/lib/tab-reselect";
import { Icon } from "@/components/icon";

/** One line of a list: a chat, or while searching also section titles, found messages and status lines. */
type Item =
  | { key: string; type: "chat"; conversation: ConversationSummary }
  | { key: string; type: "header"; title: string }
  | { key: string; type: "message"; message: MessageWithSender; conversation: ConversationSummary | null }
  | { key: string; type: "more"; count: number }
  | { key: string; type: "searching" }
  | { key: string; type: "failed" };

const NO_CHATS: ConversationSummary[] = [];
const NO_FRIENDS: ProfileSummary[] = [];
/** While searching, this many chats show above the messages until "Show all" is tapped. */
const CHAT_MATCHES = 5;
const ORDER = INBOX_PAGES.map((p) => p.value);
/** A page change waits until the pager is this share of a page past the halfway point, so a finger resting on the line cannot flip it back and forth. */
const MARGIN = 0.02;
/** Where each page's list starts, under the header (see listInset): the same for both, the header being one. */
const INSET = listInset(INBOX_HEADER_HEIGHT);
const AT_TOP: Record<InboxPage, number> = { chats: 0, groups: 0 };

/**
 * The Messages tab (between Explore and Profile in the bottom bar): its own header (the big "Messages" title with Home's
 * magnifier, Chats | Groups, a search box with the new-message pencil beside it and the All | Unread | Requests pills), then the two pages side by side
 * in a pager like Home's. The header scrolls away with the list on screen as if it were part of it, and comes back as
 * the list returns to its top; only the bottom bar stays. The pages: your direct chats and your group chats, newest first, a swipe or a tap on a label moving
 * between them silently, as on Home. Requests, a pill on Chats, holds the direct chats people you do not
 * follow started with you, until you reply (see useMessageRequests); the Messages tab's unread count counts them too.
 * Above the chats, right under the pills, Messenger's row of your friends who are online now (a tap opens your chat with
 * them) scrolls away with the list. Typing searches the page on screen by name, @username or group title, and below the
 * chats the words of every message you can read there; a found message opens its chat at that message. The lists follow
 * new messages live, and the row follows who comes online or goes offline. While Unread is chosen and lists something, a
 * "Mark all as read" pill floats above the bottom bar, as in GroupMe: one tap marks every chat it lists read in one call
 * (migration 27), the counts and the Messages badge clearing at once; a long press on a row still marks that one chat.
 */
export default function MessagesScreen() {
  // Rows fade in once as they first arrive (not when scrolled back into view).
  const appearCells = useAppearingCells();
  const styles = useStyles();
  const tabBar = useTabBarInset();
  const colors = useColors();
  const router = useRouter();
  const showSheet = useActionSheet();
  const focused = useIsFocused();
  const { width } = useWindowDimensions();
  const { user, loading: sessionLoading } = useSession();
  // An organization account answers people who wrote to it first (migration 82): it has no new-message pencil.
  const repliesOnly = useIsOrganizationAccount();
  const mutes = useMutes(user?.id ?? null);
  const userId = user?.id ?? null;
  const { data, error, loading, refresh, setData } = useQuery(() => (userId ? listConversations(supabase, userId) : Promise.resolve(NO_CHATS)), [userId]);
  const { data: friends, refresh: refreshFriends } = useQuery(() => (userId ? listFriends(supabase) : Promise.resolve(NO_FRIENDS)), [userId]);
  const { openingFriend, openFriend } = useOpenFriendChat();
  const [page, setPage] = useState<InboxPage>("chats");
  const pageRef = useRef<InboxPage>("chats");
  const [filter, setFilter] = useState<InboxFilter>("all");
  const [text, setText] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [allChatMatches, setAllChatMatches] = useState(false);
  const [pulling, setPulling] = useState(false);
  /** Whether Chats has scrolled down at all (the online row holds still meanwhile: InboxOnlineFriends). */
  const [chatsScrolled, setChatsScrolled] = useState(false);
  const insets = useSafeAreaInsets();
  /** The pages' height, under the status bar: every list is at least this tall, so even a short one can scroll the header away. */
  const [bodyHeight, setBodyHeight] = useState(0);
  const inputRef = useRef<TextInputInstance>(null);
  const now = useNow(focused);
  const query = text.trim();
  const searching = Boolean(userId) && query.length > 0;
  const searchingRef = useRef(searching);
  searchingRef.current = searching;

  // ---- The header scrolls with the list on screen, as if part of it (lib/collapsing-header.ts, `withList`), and holds
  // still during a search, its field in use. The bottom bar stays whole however the lists scroll: only it stays put (the
  // owner's choice, 2026-11-02; lib/tab-bar-collapse.ts).
  /** How far each page's list is from its top: from its own scrolling, and from alignPages. */
  const fromTops = useRef({ ...AT_TOP });
  const onFollowedScroll = useCallback((fromTop: number) => {
    fromTops.current[pageRef.current] = fromTop;
    if (pageRef.current === "chats") setChatsScrolled(fromTop > 0);
  }, []);
  const { translateY: headerShift, select: followPage, onScroll: onPageScroll, scrollValue } = useCollapsingHeader(ORDER.length, INBOX_HEADER_HEIGHT, 0, onFollowedScroll, { withList: true });

  // ---- The pager: Chats | Groups side by side, as on Home. The underline follows the finger on the native driver (scrollX);
  // the page is committed when the pager crosses the halfway point or when a label is tapped.
  const pager = useRef<ScrollViewInstance>(null);
  /** Each page's list, so tapping Messages again scrolls the page on screen back to the top, as on every iOS tab. */
  const listRefs = useRef<Partial<Record<InboxPage, { scrollToOffset: (p: { offset: number; animated?: boolean }) => void } | null>>>({});
  useTabReselect(() => listRefs.current[page]?.scrollToOffset({ offset: INSET.topOffset, animated: true }));
  const scrollX = useRef(new Animated.Value(0)).current;
  /** The page under the finger, by the halfway rule. */
  const under = useRef(0);
  /** Page a label tap is scrolling to; until it gets there the scroll is not a swipe. */
  const target = useRef<number | null>(null);
  /** False until the pager has been placed at the current width, so the first layout cannot change the page. */
  const ready = useRef(false);
  const initialOffset = useRef({ x: 0, y: 0 });
  const show = useCallback(
    (i: number) => {
      const next = ORDER[i];
      if (!next || next === pageRef.current) return;
      pageRef.current = next;
      setPage(next);
      followPage(searchingRef.current ? -1 : i);
    },
    [followPage],
  );
  /**
   * Before the other page comes into view (a swipe starts, a label is tapped), its list is moved to where the header is
   * now, so the header never jumps as the pages change: as far down as this one while the header is still in view, and
   * at least the header's height once it has gone (a list already further down keeps its place).
   */
  const alignPages = useCallback(() => {
    if (searchingRef.current) return;
    const gone = Math.min(fromTops.current[pageRef.current], INBOX_HEADER_HEIGHT);
    for (const p of ORDER) {
      if (p === pageRef.current) continue;
      const y = fromTops.current[p];
      if (gone >= INBOX_HEADER_HEIGHT ? y >= INBOX_HEADER_HEIGHT : Math.abs(y - gone) < 0.5) continue;
      fromTops.current[p] = gone;
      listRefs.current[p]?.scrollToOffset({ offset: INSET.topOffset + gone, animated: false });
    }
  }, []);
  const place = useCallback(() => {
    if (width <= 0) return;
    pager.current?.scrollTo({ x: ORDER.indexOf(pageRef.current) * width, animated: false });
    ready.current = true;
  }, [width]);
  useEffect(() => {
    ready.current = false;
  }, [width]);
  const selectPage = useCallback(
    (next: InboxPage) => {
      const i = ORDER.indexOf(next);
      if (i < 0 || next === pageRef.current) return;
      alignPages();
      target.current = i;
      under.current = i;
      show(i);
      pager.current?.scrollTo({ x: i * width, animated: true });
    },
    [alignPages, show, width],
  );
  const onPagerScroll = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], {
        useNativeDriver: true,
        listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
          if (width <= 0 || !ready.current) return;
          const pos = e.nativeEvent.contentOffset.x / width;
          if (target.current !== null) {
            if (Math.abs(pos - target.current) < MARGIN) target.current = null;
            return;
          }
          // A swipe: the page under the finger changes halfway across.
          if (Math.abs(pos - under.current) > 0.5 + MARGIN) {
            const i = Math.min(ORDER.length - 1, Math.max(0, Math.round(pos)));
            if (i !== under.current) {
              under.current = i;
              show(i);
            }
          }
        },
      }),
    [scrollX, show, width],
  );
  const onSettled = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      target.current = null;
      if (width <= 0) return;
      const i = Math.min(ORDER.length - 1, Math.max(0, Math.round(e.nativeEvent.contentOffset.x / width)));
      under.current = i;
      show(i);
    },
    [show, width],
  );

  useFocusEffect(
    useCallback(() => {
      if (!userId) return;
      void refresh();
      void refreshFriends();
    }, [userId, refresh, refreshFriends]),
  );
  useEffect(() => {
    if (!userId) return;
    const channel = supabase
      .channel(`chats:${userId}:${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "conversations" }, () => void refresh())
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, () => void refresh())
      // Read on another screen or device: the counts and badges follow at once.
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "conversation_members", filter: `user_id=eq.${userId}` }, () => void refresh())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, refresh]);

  const conversations = data ?? NO_CHATS;
  // Every chat the inbox shows is handed to the chat screen (chat-warm's conversationKey), so opening one is instant.
  useEffect(() => {
    if (!userId) return;
    for (const c of conversations) remember(conversationKey(userId, c.id), c);
  }, [conversations, userId]);
  /** A finger on a row: its newest messages start loading before the chat opens. */
  const warmRow = useCallback((c: ConversationSummary) => warmChat(userId ?? "", c.id), [userId]);
  const { requestIds } = useMessageRequests(conversations, userId);
  const requestCount = useMemo(() => conversations.filter((c) => requestIds.has(c.id)).length, [conversations, requestIds]);
  const messageSearch = useMessageSearch(text, Boolean(userId));

  // Handles are never shown here, only searched: a chat still turns up when its person is typed as @username.
  const handleIds = useMemo(() => conversations.flatMap((c) => (c.type !== "group" || searching ? c.otherMembers.map((m) => m.id) : [])), [conversations, searching]);
  const usernameOf = useUsernames(handleIds);

  const byId = useMemo(() => new Map(conversations.map((c) => [c.id, c])), [conversations]);
  // The Unread pill's count: the chats with unread messages on the page on screen (requests not counted; they have their own pill).
  const unreadChats = useMemo(() => conversations.filter((c) => inInbox(c, page, "unread", requestIds)).length, [conversations, page, requestIds]);
  // The red badges on Chats and Groups: unread messages in each (requests included), adding up to the Messages tab's badge.
  const pageUnread = useMemo(() => {
    let chats = 0;
    let groups = 0;
    for (const c of conversations) {
      if (c.type === "group") groups += c.unreadCount;
      else chats += c.unreadCount;
    }
    return { chats, groups };
  }, [conversations]);
  useEffect(() => setAllChatMatches(false), [query]);
  // Groups has no Requests pill: moving there with it chosen shows every group.
  const filterOn = useCallback((p: InboxPage): InboxFilter => (p === "groups" && filter === "requests" ? "all" : filter), [filter]);

  // "Mark all as read": the chats the Unread pill lists on the page on screen (requests keep their counts) read at once,
  // the rows and the badge first and the server behind them; should the call fail, the list is read again and tells the truth.
  const showMarkAll = !searching && filterOn(page) === "unread" && unreadChats > 0;
  const markAllRead = useCallback(() => {
    const chats = conversations.filter((c) => inInbox(c, page, "unread", requestIds));
    if (chats.length === 0) return;
    hapticTap();
    const ids = new Set(chats.map((c) => c.id));
    setData((prev) => prev?.map((c) => (ids.has(c.id) ? { ...c, unreadCount: 0 } : c)) ?? prev);
    reportMessagesRead(chats.reduce((n, c) => n + c.unreadCount, 0));
    markConversationsRead(supabase, [...ids]).catch(() => void refresh());
  }, [conversations, page, requestIds, setData, refresh]);

  /** What page `p` lists right now: its chats under the pill, or the search's chats and messages among them. */
  const itemsFor = useCallback(
    (p: InboxPage): Item[] => {
      const f = filterOn(p);
      const visible = conversations.filter((c) => inInbox(c, p, f, requestIds));
      if (!searching) return visible.map((c) => ({ key: c.id, type: "chat", conversation: c }));
      const out: Item[] = [];
      const chatMatches = matchConversations(visible, query, usernameOf);
      if (chatMatches.length > 0) {
        out.push({ key: "chats", type: "header", title: p === "groups" ? "Groups" : "Chats" });
        const shown = allChatMatches ? chatMatches : chatMatches.slice(0, CHAT_MATCHES);
        for (const c of shown) out.push({ key: `chat-${c.id}`, type: "chat", conversation: c });
        if (shown.length < chatMatches.length) out.push({ key: "more", type: "more", count: chatMatches.length });
      }
      // A message from a chat this list does not know only shows under Chats, All.
      const messageMatches = messageSearch.rows.filter((m) => {
        const c = byId.get(m.conversation_id);
        return c ? inInbox(c, p, f, requestIds) : p === "chats" && f === "all";
      });
      if (messageMatches.length > 0) {
        out.push({ key: "messages", type: "header", title: "Messages" });
        for (const m of messageMatches) out.push({ key: `message-${m.id}`, type: "message", message: m, conversation: byId.get(m.conversation_id) ?? null });
      }
      if (messageSearch.loading) {
        if (out.length > 0) out.push({ key: "searching", type: "searching" });
      } else if (messageSearch.failed) out.push({ key: "failed", type: "failed" });
      return out;
    },
    [filterOn, conversations, requestIds, searching, query, usernameOf, allChatMatches, messageSearch.rows, messageSearch.loading, messageSearch.failed, byId],
  );
  const lists = useMemo(() => ORDER.map(itemsFor), [itemsFor]);

  // A new list (a search, another pill) starts at its top, and the header with it; during a search the header holds still.
  const listKey = searching ? "search" : filter;
  useEffect(() => {
    ORDER.forEach((_, i) => scrollValue(i).setValue(INSET.topOffset));
    fromTops.current = { ...AT_TOP };
    setChatsScrolled(false);
    followPage(searching ? -1 : ORDER.indexOf(pageRef.current));
  }, [listKey, searching, scrollValue, followPage]);

  const onPull = useCallback(async () => {
    setPulling(true);
    try {
      await Promise.all([refresh(), refreshFriends()]);
    } finally {
      setPulling(false);
    }
  }, [refresh, refreshFriends]);

  const cancelSearch = useCallback(() => {
    setText("");
    inputRef.current?.blur();
    Keyboard.dismiss();
  }, []);
  // Android's back button leaves the search before it leaves the tab (there is no such button on iOS or the web).
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "android" || (!searching && !searchFocused)) return;
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        cancelSearch();
        return true;
      });
      return () => sub.remove();
    }, [searching, searchFocused, cancelSearch]),
  );

  const openChat = useCallback(
    (c: ConversationSummary) => {
      Keyboard.dismiss();
      router.push({ pathname: "/messages/[id]", params: { id: c.id } });
    },
    [router],
  );
  const openMessage = useCallback(
    (m: MessageWithSender) => {
      Keyboard.dismiss();
      router.push({ pathname: "/messages/[id]", params: { id: m.conversation_id, at: m.id } });
    },
    [router],
  );
  const newChat = useCallback(() => router.push("/messages/new"), [router]);

  const chatMenu = useCallback(
    (c: ConversationSummary) => {
      hapticTap();
      const options: SheetOption[] = [];
      if (c.unreadCount > 0) {
        options.push({
          label: "Mark as read",
          icon: "checkmark-done-outline",
          onPress: () => {
            setData((prev) => prev?.map((x) => (x.id === c.id ? { ...x, unreadCount: 0 } : x)) ?? prev);
            markConversationRead(supabase, c.id).catch(() => void refresh());
          },
        });
      }
      const other = c.type === "group" ? undefined : c.otherMembers[0];
      if (other) options.push({ label: "View profile", icon: "person-circle-outline", onPress: () => router.push({ pathname: "/profile/[id]", params: { id: other.id } }) });
      options.push({ label: "Chat info", icon: "information-circle-outline", onPress: () => router.push({ pathname: "/messages/info/[id]", params: { id: c.id } }) });
      // Muting: a person's messages everywhere (a direct chat), this group, or every group chat; a second sheet asks how long.
      const pickDuration = (scope: MuteScope, targetId: string | null, title: string) =>
        showSheet(
          MUTE_DURATIONS.map((d) => ({ label: d.label, icon: d.value === "forever" ? "notifications-off-outline" : "time-outline", onPress: () => void mutes.mute(scope, targetId, d.value as MuteDuration) })),
          title,
        );
      const scope: MuteScope = other ? "user" : "conversation";
      const target = other ? other.id : c.id;
      const own = mutes.find(scope, target);
      if (own) options.push({ label: `Unmute (${muteLabel(own)?.toLowerCase() ?? "muted"})`, icon: "notifications-outline", onPress: () => void mutes.unmute(scope, target) });
      else options.push({ label: other ? `Mute ${other.full_name.split(" ")[0]}` : "Mute this group", icon: "notifications-off-outline", onPress: () => pickDuration(scope, target, other ? `Mute ${other.full_name} for` : `Mute ${c.title} for`) });
      if (c.type === "group") {
        const all = mutes.find("all_groups");
        if (all) options.push({ label: `Unmute all group chats (${muteLabel(all)?.toLowerCase() ?? "muted"})`, icon: "notifications-outline", onPress: () => void mutes.unmute("all_groups") });
        else options.push({ label: "Mute all group chats", icon: "notifications-off-outline", onPress: () => pickDuration("all_groups", null, "Mute all group chats for") });
      }
      showSheet(options, c.title);
    },
    [router, setData, refresh, showSheet, mutes],
  );

  if (!sessionLoading && !user) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <InboxHeader signedIn={false} page="chats" onPage={selectPage} scrollX={scrollX} pageWidth={width} requestCount={0} filter="all" unreadChats={0} onFilter={setFilter} />
        <EmptyState icon="chatbubbles-outline" title="Log in to see your messages" action={<Button title="Log in" onPress={() => router.push("/(auth)/login")} />} />
      </View>
    );
  }

  const renderItem = ({ item }: { item: Item }) => {
    switch (item.type) {
      case "chat": {
        const c = item.conversation;
        return <InboxRow conversation={c} muted={mutes.mutedFor(c)} now={now} onOpen={openChat} onWarm={warmRow} onMenu={chatMenu} />;
      }
      case "header":
        return <InboxSectionHeader title={item.title} />;
      case "message":
        return <InboxMessageRow message={item.message} conversation={item.conversation} query={messageSearch.query} me={userId} now={now} onOpen={openMessage} />;
      case "more":
        return <InboxNote action={`Show all ${item.count} chats`} onAction={() => setAllChatMatches(true)} />;
      case "searching":
        return <InboxNote loading />;
      case "failed":
        return <InboxNote text="Couldn't search your messages." action="Try again" onAction={messageSearch.retry} />;
      default:
        return null;
    }
  };

  function empty(p: InboxPage) {
    const f = filterOn(p);
    const everything = p === "chats" && f === "all";
    const showAll = () => {
      selectPage("chats");
      setFilter("all");
    };
    if (searching) {
      if (messageSearch.loading || (loading && !data)) return <InboxNote loading />;
      const scope = f === "requests" ? "message requests" : p === "groups" ? (f === "unread" ? "unread group chats" : "group chats") : "unread chats";
      return (
        <View style={styles.searchEmpty}>
          <EmptyState icon="search-outline" title={`No results for “${query}”`} body={everything ? "Try another name, @username or word." : `Nothing in your ${scope} matches.`} action={everything ? undefined : <Button title="Search all chats" variant="secondary" onPress={showAll} />} />
        </View>
      );
    }
    if (loading && !data) return <Loading />;
    if (error && !data)
      return (
        <View style={styles.pad}>
          <ErrorBanner message={error} onRetry={() => void refresh()} />
        </View>
      );
    if (f === "requests") return <EmptyState icon="mail-outline" title="No message requests" body="When someone you don't follow messages you, their chat shows up here. Reply to move it to All." />;
    if (f === "unread") return <EmptyState icon="mail-open-outline" title="You're all caught up" body={p === "groups" ? "Group chats with messages you haven't read show up here." : "Chats with messages you haven't read show up here."} action={<Button title="Show all" variant="secondary" onPress={() => setFilter("all")} />} />;
    if (repliesOnly) return <EmptyState icon="chatbubbles-outline" title="No chats yet" body={p === "groups" ? "Organization accounts are not added to group chats." : "People who message your organization show up here. Organizations reply to people who message them first."} />;
    if (p === "groups") return <EmptyState icon="people-outline" title="No group chats" body="Group chats you're in show up here." action={<Button title="Start a chat" onPress={newChat} />} />;
    return <EmptyState icon="chatbubbles-outline" title="No chats yet" body="Message someone from a post, or start a new chat." action={<Button title="Start a chat" onPress={newChat} />} />;
  }

  const placeholder = page === "groups" ? "Search groups" : filter === "requests" ? "Search requests" : "Search chats";

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.body} onLayout={(e) => setBodyHeight(Math.round(e.nativeEvent.layout.height))}>
        {!user ? (
          <Loading />
        ) : (
          <Animated.ScrollView
            ref={pager}
            horizontal
            pagingEnabled
            bounces={false}
            overScrollMode="never"
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentOffset={initialOffset.current}
            scrollEventThrottle={16}
            onContentSizeChange={place}
            onScrollBeginDrag={() => {
              target.current = null;
              alignPages();
            }}
            onScroll={onPagerScroll}
            onMomentumScrollEnd={onSettled}
            style={{ flex: 1 }}
          >
            {ORDER.map((p, i) => (
              <View key={p} style={{ width, flex: 1 }}>
                <AnimatedFlatList
                  ref={(el) => {
                    listRefs.current[p] = el;
                  }}
                  key={`${p}:${listKey}`}
                  data={lists[i]}
                  keyExtractor={(item) => item.key}
                  CellRendererComponent={appearCells}
                  renderItem={renderItem}
                  {...INSET.list}
                  onScroll={onPageScroll(i)}
                  scrollEventThrottle={16}
                  keyboardShouldPersistTaps="handled"
                  keyboardDismissMode="on-drag"
                  automaticallyAdjustKeyboardInsets
                  // At least the page's height under the header, so even a short list scrolls the header away; an empty
                  // one keeps its message in the middle of what the header leaves in view.
                  contentContainerStyle={
                    searching
                      ? [styles.searchContent, { paddingTop: INSET.paddingTop, paddingBottom: space.xl + tabBar }]
                      : [styles.listContent, { paddingTop: INSET.paddingTop, paddingBottom: 96 + tabBar + (lists[i]!.length === 0 ? INBOX_HEADER_HEIGHT : 0), minHeight: bodyHeight + INSET.paddingTop }]
                  }
                  refreshControl={searching ? undefined : <RefreshControl refreshing={pulling} onRefresh={refreshWithHaptic(onPull)} progressViewOffset={INSET.progressViewOffset} tintColor={colors.muted} colors={[colors.brand]} progressBackgroundColor={colors.elevated} />}
                  ListHeaderComponent={
                    searching ? undefined : p === "chats" && filterOn(p) === "requests" ? (
                      requestCount > 0 ? <InboxNote text="From people you don't follow. Reply to move a chat to All." /> : undefined
                    ) : p === "chats" ? (
                      <InboxOnlineFriends friends={friends ?? NO_FRIENDS} me={userId} scrolled={chatsScrolled} opening={openingFriend} onOpen={openFriend} />
                    ) : undefined
                  }
                  ListEmptyComponent={empty(p)}
                />
              </View>
            ))}
          </Animated.ScrollView>
        )}
        {/* Over the lists, moving with the one on screen; a drag on its plain parts reaches the list below (InboxHeader),
            except during a search, when results pass under it. */}
        <Animated.View pointerEvents={searching ? "auto" : "box-none"} style={[styles.header, { transform: [{ translateY: headerShift }] }]}>
          <InboxHeader signedIn={Boolean(user)} page={page} onPage={selectPage} scrollX={scrollX} pageWidth={width} requestCount={requestCount} filter={filter} unreadChats={unreadChats} pageUnread={pageUnread} onFilter={setFilter}>
            {user ? <InboxSearchField value={text} onChangeText={setText} placeholder={placeholder} inputRef={inputRef} onFocusChange={setSearchFocused} showCancel={searchFocused || text.length > 0} onCancel={cancelSearch} accessibilityLabel="Search chats and messages" accessory={repliesOnly ? undefined : <NewChatButton onPress={newChat} />} /> : null}
          </InboxHeader>
        </Animated.View>
      </View>
      {user && showMarkAll ? (
        <View pointerEvents="box-none" style={[styles.markAllWrap, { bottom: tabBar + space.lg }]}>
          <Pressable onPress={markAllRead} accessibilityRole="button" accessibilityLabel="Mark all as read" style={({ pressed }) => [styles.markAll, pressed && { opacity: 0.75 }]}>
            <Icon name="checkmark-done-outline" size={18} color={colors.text} />
            <Text style={styles.markAllText}>Mark all as read</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.bg },
  // The pages and the header over them, below the status bar: the header and the lists pass out of sight at its edge.
  body: { flex: 1, overflow: "hidden" },
  header: { position: "absolute", top: 0, left: 0, right: 0, zIndex: 2 },
  listContent: { flexGrow: 1, paddingBottom: 96 },
  searchContent: { paddingBottom: space.xl },
  searchEmpty: { paddingTop: space.xl },
  pad: { padding: space.lg },
  // The pill floats over the list, centred above the bottom bar; the list keeps room under it (its bottom padding).
  markAllWrap: { position: "absolute", left: 0, right: 0, alignItems: "center", zIndex: 2 },
  // A solid capsule floating over the list (no see-through), lifted by a soft shadow and, on black, a hairline.
  markAll: { flexDirection: "row", alignItems: "center", gap: 8, height: 44, paddingHorizontal: 20, borderRadius: 22, backgroundColor: colors.elevated, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, shadowColor: colors.shadow, shadowOpacity: 0.16, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 4 },
  markAllText: { fontSize: 15, fontWeight: "600", color: colors.text },
}));
