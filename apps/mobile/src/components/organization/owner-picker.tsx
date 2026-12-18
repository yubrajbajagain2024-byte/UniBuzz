import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Keyboard, Pressable, StyleSheet, Text, TextInput, View, type TextInputInstance } from "react-native";
import { APP_NAME, isOwnerSearchLimit, OWNER_SEARCH_MIN, ownerUsernameOf, searchOrganizationOwners, type EventPersonSummary } from "@apartment-book/shared";
import { Avatar } from "@/components/avatar";
import { Icon } from "@/components/icon";
import { hapticSelect } from "@/lib/haptics";
import { errorText } from "@/lib/hooks";
import { supabase } from "@/lib/supabase";
import { radius, space, textStyle } from "@/lib/theme";
import { makeStyles, useAppTheme } from "@/lib/theme-provider";

/** How long typing rests before a search is sent: each one counts towards the account's thirty an hour. */
const SEARCH_PAUSE_MS = 350;

/**
 * The person an organization names as its owner. A person typed as a username the search could not show (a database
 * without the search) has no id: they are checked when the invitation is sent.
 */
export type OwnerPick = EventPersonSummary;

type Found = { state: "idle" } | { state: "searching" } | { state: "results"; people: EventPersonSummary[] } | { state: "unavailable" } | { state: "error"; message: string; limit: boolean };

/** One person as the picker shows them: photo, name, @username. */
function PersonRow({ person, onPress, trailing, testID }: { person: EventPersonSummary; onPress?: () => void; trailing?: ReactNode; testID?: string }) {
  const styles = useStyles();
  const name = person.full_name || `@${person.username}`;
  const body = (
    <>
      <Avatar name={person.full_name || person.username} url={person.avatar_url} size={44} online={false} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={styles.name} numberOfLines={1}>
          {name}
        </Text>
        <Text style={styles.handle} numberOfLines={1}>
          @{person.username}
        </Text>
      </View>
      {trailing}
    </>
  );
  if (!onPress) return <View style={styles.person}>{body}</View>;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${name}, @${person.username}`} accessibilityHint="Chooses this person" testID={testID} style={({ pressed }) => [styles.person, pressed && styles.pressed]}>
      {body}
    </Pressable>
  );
}

/**
 * Finds the verified student or staff member who answers for an organization, by name or username, as the person
 * types (migration 87): each match shows its photo, name and @username, and a tap chooses it. Chosen, the person is
 * shown on a card with Change, so who was picked is seen before anything is sent. The search is the organization
 * account's own and is limited (thirty an hour): it waits for a pause in typing, never repeats a search it has the
 * answer to, and says so when the limit is reached. Where the database has no search, the username is taken as typed.
 */
export function OwnerPicker({
  value,
  onChange,
  initialQuery = "",
  excludeId,
  note,
  autoFocus = false,
}: {
  value: OwnerPick | null;
  onChange: (person: OwnerPick | null) => void;
  /** What the field starts with: a name the sign-up typed before the search existed. */
  initialQuery?: string;
  /** Someone the list leaves out: the owner in place, when the account is being handed over. */
  excludeId?: string | null;
  /** The line under the chosen person: what choosing them leads to. */
  note?: string;
  autoFocus?: boolean;
}) {
  const styles = useStyles();
  const { colors, isDark } = useAppTheme();
  const [query, setQuery] = useState(initialQuery);
  const [found, setFound] = useState<Found>({ state: "idle" });
  const answers = useRef(new Map<string, EventPersonSummary[]>());
  const round = useRef(0);
  const input = useRef<TextInputInstance>(null);
  const typed = ownerUsernameOf(query);

  useEffect(() => {
    if (value) return;
    const q = typed.toLowerCase();
    const id = ++round.current;
    if (q.length < OWNER_SEARCH_MIN) {
      setFound({ state: "idle" });
      return;
    }
    const kept = answers.current.get(q);
    if (kept) {
      setFound({ state: "results", people: kept });
      return;
    }
    setFound({ state: "searching" });
    const timer = setTimeout(() => {
      searchOrganizationOwners(supabase, q)
        .then((people) => {
          if (id !== round.current) return;
          if (people === null) return setFound({ state: "unavailable" });
          answers.current.set(q, people);
          setFound({ state: "results", people });
        })
        .catch((e: unknown) => {
          if (id === round.current) setFound({ state: "error", message: errorText(e, "Could not search. Check your connection and try again."), limit: isOwnerSearchLimit(e) });
        });
    }, SEARCH_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [typed, value]);

  function choose(person: OwnerPick) {
    hapticSelect();
    Keyboard.dismiss();
    onChange(person);
  }

  if (value) {
    return (
      <View style={{ gap: space.sm }}>
        <View style={styles.chosen} testID="owner-chosen">
          <PersonRow
            person={value}
            trailing={
              <Pressable
                onPress={() => {
                  onChange(null);
                  setQuery("");
                  setTimeout(() => input.current?.focus(), 50);
                }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Change the person chosen"
                testID="owner-change"
                style={({ pressed }) => [styles.change, pressed && { opacity: 0.6 }]}
              >
                <Text style={styles.changeText}>Change</Text>
              </Pressable>
            }
          />
        </View>
        {note ? <Text style={styles.hint}>{note}</Text> : null}
      </View>
    );
  }

  const people = found.state === "results" ? found.people.filter((p) => p.id !== excludeId) : [];
  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.search}>
        <Icon name="search" sf="magnifyingglass" size={18} color={colors.muted} />
        <TextInput
          ref={input}
          value={query}
          onChangeText={setQuery}
          placeholder="Search by name or username"
          placeholderTextColor={colors.faint}
          keyboardAppearance={isDark ? "dark" : "light"}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          autoFocus={autoFocus}
          returnKeyType="search"
          clearButtonMode="while-editing"
          accessibilityLabel="Search for the account owner by name or username"
          testID="owner-search"
          style={styles.searchInput}
        />
        {found.state === "searching" ? <ActivityIndicator color={colors.muted} /> : null}
      </View>

      {found.state === "idle" ? <Text style={styles.hint}>Type at least two letters. Only verified students and staff with a {APP_NAME} account can be found.</Text> : null}
      {found.state === "error" ? (
        <Text style={[styles.hint, { color: found.limit ? colors.warningText : colors.red }]} accessibilityRole="alert">
          {found.message}
        </Text>
      ) : null}
      {found.state === "results" && people.length === 0 ? (
        <Text style={styles.hint} testID="owner-none">
          Nobody matches “{typed}”. They need a {APP_NAME} account with a confirmed university email first.
        </Text>
      ) : null}
      {people.length > 0 ? (
        <View style={styles.list} testID="owner-results">
          {people.map((p, i) => (
            <View key={p.id} style={i > 0 ? styles.divider : null}>
              <PersonRow person={p} onPress={() => choose(p)} testID={`owner-result-${p.username}`} trailing={<Icon name="chevron-forward" sf="chevron.right" size={14} color={colors.faint} />} />
            </View>
          ))}
        </View>
      ) : null}
      {found.state === "unavailable" ? (
        <View style={{ gap: space.sm }}>
          <Text style={styles.hint}>Search is not available right now. Enter their exact {APP_NAME} username instead.</Text>
          <Pressable onPress={() => choose({ id: "", full_name: "", username: typed, avatar_url: null })} accessibilityRole="button" style={({ pressed }) => [styles.typed, pressed && styles.pressed]}>
            <Text style={styles.changeText}>Use @{typed}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  search: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: 50, paddingHorizontal: 14, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, borderCurve: "continuous" },
  searchInput: { flex: 1, fontSize: 17, color: colors.text, paddingVertical: 12 },
  hint: { ...textStyle.footnote, color: colors.muted },
  list: { backgroundColor: colors.card, borderRadius: radius.lg, borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, overflow: "hidden" },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  person: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 64, paddingHorizontal: 14, paddingVertical: 10 },
  pressed: { backgroundColor: colors.input },
  name: { ...textStyle.headline, color: colors.text },
  handle: { ...textStyle.subheadline, color: colors.muted },
  chosen: { backgroundColor: colors.card, borderRadius: radius.lg, borderCurve: "continuous", borderWidth: 1, borderColor: colors.brand },
  change: { minHeight: 44, justifyContent: "center", paddingLeft: space.sm },
  changeText: { ...textStyle.subheadline, fontWeight: "600", color: colors.brand },
  typed: { minHeight: 50, alignItems: "center", justifyContent: "center", borderRadius: radius.md, borderCurve: "continuous", borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
}));
