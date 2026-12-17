import { type ReactNode } from "react";
import { ActivityIndicator, Animated, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import type { Ionicons } from "@expo/vector-icons";
import { classYear, compactCount, isProfessor, PROFESSOR_LABEL, type FollowStats, type ProfileWithUniversity } from "@apartment-book/shared";
import { Avatar } from "@/components/avatar";
import { auroraGradient, radius, space, textStyle } from "@/lib/theme";
import { makeStyles, useColors } from "@/lib/theme-provider";
import { Icon } from "@/components/icon";
import { GlassIconButton } from "@/components/glass";

/** Height of the pills beside the photo (Edit profile, Follow, Message…) and of the round Share button. */
export const PROFILE_BUTTON_HEIGHT = 40;
/** The row of round buttons floating at the top of a profile, under the status bar: Back or Find friends, the menu. */
export const PROFILE_BAR_ROW_HEIGHT = 44;
/** How much of the cover shows under the status bar. */
const COVER_HEIGHT = 112;
const AVATAR_SIZE = 84;
/**
 * The ring the photo wears where it hangs over the cover's bottom edge: an aurora band, then a gap in the screen's
 * colour, then the photo. The whole stays AVATAR_OUTER across, so nothing around it moves.
 */
const AVATAR_RING = 3;
const AVATAR_GAP = 2.5;
const AVATAR_OUTER = AVATAR_SIZE + AVATAR_RING * 2;
const AVATAR_PHOTO = AVATAR_SIZE - AVATAR_GAP * 2;
/** How far the photo hangs over the cover's bottom edge. */
const AVATAR_OVERLAP = 42;
const COVER_BUTTON = 38;

/** The @handle, when the profile has one (profiles read before the username column existed have none). */
export function profileHandle(profile: ProfileWithUniversity): string | null {
  const name: unknown = profile.username;
  return typeof name === "string" && name.trim() ? name.trim() : null;
}

export type CoverAction = { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void };

/**
 * A translucent round button floating on the cover: Back or Find friends at the left, the menu (a gear) or More at the
 * right. The same fill over the cover and, once the cover has scrolled away, over the bar.
 */
export function CoverButton({ icon, label, onPress }: CoverAction) {
  // Liquid Glass over the cover, as the system draws bar buttons over content; Back stays silent, the others tap.
  return <GlassIconButton icon={icon} label={label} onPress={onPress} variant="bar" size={COVER_BUTTON} iconSize={21} haptic={label === "Back" ? false : "tap"} />;
}

/**
 * The bar that floats over the top of a profile, under the status bar: the round buttons at its ends (`left` for Back on a
 * stacked profile or Find friends on your own tab; `right` for the menu and More) sit straight on the cover, and the bar's
 * own background and the person's name fade in (`opacity`, from the pager, on the UI thread) as the cover scrolls away,
 * so the tabs row that sticks under it has an opaque bar above it. Only the buttons take touches: a drag or a tap anywhere
 * else goes through to the page.
 */
export function ProfileFloatingBar({ topInset, name, left, right, opacity }: { topInset: number; name: string; left?: CoverAction | null; right?: CoverAction[]; opacity: Animated.AnimatedInterpolation<number> | number }) {
  const styles = useStyles();
  return (
    <View pointerEvents="box-none" style={[styles.floatBar, { height: topInset + PROFILE_BAR_ROW_HEIGHT }]}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.floatBg, { opacity }]} />
      <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.floatTitle, { top: topInset, opacity }]}>
        <Text style={styles.floatName} numberOfLines={1}>
          {name}
        </Text>
      </Animated.View>
      <View pointerEvents="box-none" style={[styles.floatRow, { top: topInset }]}>
        {left ? <CoverButton {...left} /> : <View style={styles.coverButtonSpace} />}
        <View pointerEvents="none" style={{ flex: 1 }} />
        {(right ?? []).map((action) => (
          <CoverButton key={action.label} {...action} />
        ))}
      </View>
    </View>
  );
}

/** A grey pill beside the photo: Edit profile, Message. */
export function HeaderButton({ title, onPress, disabled, style }: { title: string; onPress: () => void; disabled?: boolean; style?: StyleProp<ViewStyle> }) {
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled: Boolean(disabled) }} style={({ pressed }) => [styles.button, { opacity: disabled ? 0.5 : pressed ? 0.7 : 1 }, style]}>
      <Text style={styles.buttonText} numberOfLines={1}>
        {title}
      </Text>
    </Pressable>
  );
}

/** The round grey button beside the pills: Share profile on your own profile. */
export function HeaderIconButton({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [styles.button, styles.round, pressed && { opacity: 0.7 }]}>
      <Icon name={icon} size={20} color={colors.text} />
    </Pressable>
  );
}

/**
 * The top of a profile: the cover band (a soft gradient under the status bar), the round photo hanging over its bottom
 * edge (yours with a blue "+" to change it) with the buttons (`actions`) beside it, then in this order: the full name (on
 * your own tab, with a chevron: the account sheet), "@username" with a QR icon, the university in bold with the major and
 * the class year under it ("Computer Science · ’28", no labels), the bio, and a rounded card with Posts | Followers |
 * Following | Likes. A line with nothing to say is left out. `topInset` is the status bar's height, which the cover
 * runs under. The owner's chosen layout (2026-10-31), its university, major and year restyled at his choice (2026-11-15).
 * `extra` goes between the bio and the numbers: an organization account's panel (who runs it, how to reach it).
 */
export function ProfileHeader({
  profile,
  own,
  follow,
  likes,
  posts,
  topInset,
  onOpenFollows,
  onShowQr,
  onChangePhoto,
  changingPhoto,
  onAccount,
  actions,
  extra,
  background,
}: {
  profile: ProfileWithUniversity;
  own: boolean;
  follow: FollowStats;
  likes: number;
  posts: number;
  topInset: number;
  onOpenFollows: (kind: "followers" | "following") => void;
  onShowQr: () => void;
  onChangePhoto?: () => void;
  changingPhoto?: boolean;
  /** Your own tab: the name opens the account sheet (the signed-in email, Log out). */
  onAccount?: () => void;
  actions: ReactNode;
  extra?: ReactNode;
  /**
   * "From Austin, TX · Westlake High School": the hometown and high school this person chose to show (migration 84).
   * Both are for suggestions only until their owner turns one on, so most profiles have no such line.
   */
  background?: string | null;
}) {
  const styles = useStyles();
  const colors = useColors();
  const handle = profileHandle(profile);
  const school = profile.university?.name?.trim() || null;
  // A professor (migration 84) has a department and no class year: "Professor (self-reported) · Computer Science". The
  // role is the person's own word, and is shown as that (PROFESSOR_LABEL).
  const professor = isProfessor(profile);
  const field = profile.program?.trim() || null;
  const major = professor ? [PROFESSOR_LABEL, field].filter(Boolean).join(" \u00b7 ") : field;
  const year = professor ? null : classYear(profile.graduation_year);
  // Read out as one line: "Texas State University, Computer Science, class of 2028".
  const spoken = [school, professor ? PROFESSOR_LABEL : null, field, year ? `class of ${profile.graduation_year}` : null].filter(Boolean).join(", ");
  // No fade-in: every profile tab draws its own copy of this header, and a copy appearing mid-swipe must match the others at once.
  const photo = <Avatar transition={0} name={profile.full_name} url={profile.avatar_url} size={AVATAR_PHOTO} userId={own ? undefined : profile.id} online={own ? false : undefined} />;
  const name = (
    <Text style={styles.name} numberOfLines={2} accessibilityRole={onAccount ? undefined : "header"}>
      {profile.full_name}
    </Text>
  );
  return (
    <View style={styles.header}>
      <View style={[styles.cover, { height: topInset + COVER_HEIGHT }]} pointerEvents="none">
        <View style={[StyleSheet.absoluteFill, styles.coverBase]} />
        <View style={[StyleSheet.absoluteFill, styles.coverGlowA]} />
        <View style={[StyleSheet.absoluteFill, styles.coverGlowB]} />
      </View>

      <View style={styles.headRow}>
        <View style={styles.avatarRing}>
          <View style={styles.avatarGap}>
            {own && onChangePhoto ? (
              <Pressable onPress={onChangePhoto} disabled={changingPhoto} accessibilityRole="button" accessibilityLabel="Change profile photo" accessibilityState={{ busy: Boolean(changingPhoto) }} style={({ pressed }) => pressed && { opacity: 0.85 }}>
                {photo}
                {changingPhoto ? (
                  <View style={styles.photoBusy}>
                    <ActivityIndicator color={colors.onMedia} />
                  </View>
                ) : null}
                <View style={styles.plus}>
                  <Icon name="add" size={16} color={colors.onBrand} />
                </View>
              </Pressable>
            ) : (
              photo
            )}
          </View>
        </View>
        <View style={styles.actions}>{actions}</View>
      </View>

      <View style={styles.info}>
        {onAccount ? (
          <Pressable onPress={onAccount} hitSlop={6} accessibilityRole="button" accessibilityLabel={`${profile.full_name}, account options`} style={({ pressed }) => [styles.nameRow, pressed && { opacity: 0.6 }]}>
            {name}
            <Icon name="chevron-down" size={16} color={colors.muted} style={styles.nameChevron} />
          </Pressable>
        ) : (
          <View style={styles.nameRow}>{name}</View>
        )}
        {handle ? (
          <View style={styles.handleRow}>
            <Text style={styles.handle} numberOfLines={1}>
              @{handle}
            </Text>
            <Pressable onPress={onShowQr} hitSlop={10} accessibilityRole="button" accessibilityLabel="Show profile QR code" style={({ pressed }) => pressed && { opacity: 0.6 }}>
              <Icon name="qr-code-outline" size={14} color={colors.muted} />
            </Pressable>
          </View>
        ) : null}

        {school || major || year ? (
          <View style={styles.study} accessible accessibilityLabel={spoken}>
            {school ? (
              <Text style={styles.school} numberOfLines={2}>
                {school}
              </Text>
            ) : null}
            {major || year ? (
              <Text style={styles.studyLine} numberOfLines={2}>
                {major}
                {major && year ? <Text style={styles.studyDot}>{"  \u00b7  "}</Text> : null}
                {year ? <Text style={styles.studyYear}>{year}</Text> : null}
              </Text>
            ) : null}
          </View>
        ) : null}

        {profile.bio ? <Text style={styles.bio}>{profile.bio}</Text> : null}
        {background ? (
          <Text style={styles.background} numberOfLines={2}>
            {background}
          </Text>
        ) : null}
        {extra}

        <View style={styles.stats}>
          <Stat n={posts} label={posts === 1 ? "Post" : "Posts"} />
          <Stat n={follow.followers} label={follow.followers === 1 ? "Follower" : "Followers"} onPress={() => onOpenFollows("followers")} />
          <Stat n={follow.following} label="Following" onPress={() => onOpenFollows("following")} />
          <Stat n={likes} label={likes === 1 ? "Like" : "Likes"} />
        </View>
      </View>
    </View>
  );
}

/** Bold number over a grey word; Followers and Following open the owner's lists (anyone else's mutual friends). Read out as "243 Followers". */
function Stat({ n, label, onPress }: { n: number; label: string; onPress?: () => void }) {
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} disabled={!onPress} hitSlop={6} accessibilityRole={onPress ? "button" : "text"} accessibilityLabel={`${n} ${label}`} style={({ pressed }) => [styles.stat, pressed && { opacity: 0.6 }]}>
      <Text style={styles.statNumber} numberOfLines={1}>
        {compactCount(n)}
      </Text>
      <Text style={styles.statLabel} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  header: { backgroundColor: colors.bg },
  // The cover: a vertical fade from its top colour into the screen, with a violet glow from the top left and a teal one from
  // the top right, drawn as real gradients (no seams, no images to load).
  cover: { width: "100%", overflow: "hidden", backgroundColor: colors.coverTop },
  coverBase: { experimental_backgroundImage: `linear-gradient(180deg, ${colors.coverTop} 0%, ${colors.coverTop} 35%, ${colors.bg} 100%)` },
  coverGlowA: { experimental_backgroundImage: `linear-gradient(150deg, ${colors.coverGlowA} 0%, transparent 52%)` },
  coverGlowB: { experimental_backgroundImage: `linear-gradient(235deg, ${colors.coverGlowB} 0%, transparent 46%)` },
  // The floating bar over the cover: transparent until the cover scrolls away, then the screen's bar colour with a hairline.
  floatBar: { position: "absolute", top: 0, left: 0, right: 0 },
  floatBg: { backgroundColor: colors.bar, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  floatTitle: { position: "absolute", left: 60, right: 60, height: PROFILE_BAR_ROW_HEIGHT, alignItems: "center", justifyContent: "center" },
  floatName: { ...textStyle.headline, color: colors.text },
  floatRow: { position: "absolute", left: 0, right: 0, height: PROFILE_BAR_ROW_HEIGHT, flexDirection: "row", alignItems: "center", paddingHorizontal: 12, gap: 8 },
  coverButton: { width: COVER_BUTTON, height: COVER_BUTTON, borderRadius: COVER_BUTTON / 2, backgroundColor: colors.coverButton, alignItems: "center", justifyContent: "center" },
  coverButtonSpace: { width: COVER_BUTTON, height: COVER_BUTTON },
  // The photo hangs over the cover's bottom edge; the buttons sit beside it, level with its lower half.
  headRow: { flexDirection: "row", alignItems: "flex-end", paddingHorizontal: space.lg, marginTop: -AVATAR_OVERLAP, gap: space.md },
  avatarRing: { width: AVATAR_OUTER, height: AVATAR_OUTER, borderRadius: AVATAR_OUTER / 2, padding: AVATAR_RING, backgroundColor: colors.brand, experimental_backgroundImage: auroraGradient(colors.auroraGlow, 135) },
  avatarGap: { width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: AVATAR_SIZE / 2, padding: AVATAR_GAP, backgroundColor: colors.bg },
  photoBusy: { position: "absolute", top: 0, left: 0, width: AVATAR_PHOTO, height: AVATAR_PHOTO, borderRadius: AVATAR_PHOTO / 2, backgroundColor: colors.mediaScrim, alignItems: "center", justifyContent: "center" },
  // The ring is the screen's own colour (the profile sits on bg), cutting the badge out of the photo.
  plus: { position: "absolute", right: -2, bottom: -2, width: 26, height: 26, borderRadius: 13, backgroundColor: colors.brand, experimental_backgroundImage: auroraGradient(colors.aurora, 135), borderWidth: 2.5, borderColor: colors.bg, alignItems: "center", justifyContent: "center" },
  actions: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: space.sm, paddingBottom: 6 },
  button: { height: PROFILE_BUTTON_HEIGHT, borderRadius: radius.pill, backgroundColor: colors.input, alignItems: "center", justifyContent: "center", paddingHorizontal: 20, flexShrink: 1 },
  buttonText: { fontSize: 15, fontWeight: "700", color: colors.text },
  round: { width: PROFILE_BUTTON_HEIGHT, paddingHorizontal: 0, flexShrink: 0 },
  info: { paddingHorizontal: space.lg },
  nameRow: { marginTop: space.sm, flexDirection: "row", alignItems: "center", alignSelf: "flex-start", maxWidth: "100%" },
  name: { ...textStyle.title2, color: colors.text, flexShrink: 1 },
  nameChevron: { marginLeft: 4, marginTop: 3 },
  // Right under the name: the handle, small and grey, with the QR button.
  handleRow: { marginTop: 2, flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "100%" },
  handle: { fontSize: 14, color: colors.muted, flexShrink: 1 },
  // Under the handle: the university in bold, the major and the class year under it in grey (the year in the text
  // colour, a quiet dot between them), then the bio.
  study: { marginTop: 12, gap: 2 },
  school: { fontSize: 17, lineHeight: 22, fontWeight: "700", color: colors.text },
  studyLine: { fontSize: 15, lineHeight: 20, color: colors.muted },
  studyDot: { color: colors.faint },
  studyYear: { fontWeight: "600", color: colors.text },
  bio: { marginTop: 10, fontSize: 15, lineHeight: 21, color: colors.text },
  background: { marginTop: 6, fontSize: 14, lineHeight: 19, color: colors.muted },
  // The card with the numbers: a soft panel with four columns.
  stats: { marginTop: 14, flexDirection: "row", alignItems: "center", paddingVertical: 12, paddingHorizontal: 4, borderRadius: 18, backgroundColor: colors.panel },
  stat: { flex: 1, alignItems: "center", gap: 1, paddingHorizontal: 2 },
  statNumber: { fontSize: 17, fontWeight: "700", color: colors.text, fontVariant: ["tabular-nums"] },
  statLabel: { fontSize: 13, color: colors.muted },
}));
