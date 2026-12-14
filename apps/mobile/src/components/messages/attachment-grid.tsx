import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Image } from "@/components/image";
import { formatDuration, type UploadStatus } from "@/lib/message-attachments";
import { textStyle } from "@/lib/theme";
import { makeStyles, useColors } from "@/lib/theme-provider";
import { VideoPoster } from "./attachment-thumb";
import { Icon } from "@/components/icon";
import { GlassBackdrop } from "@/components/glass";

/** One photo or video of a message, ready to draw: `uri` is a local file or a signed URL (null until signed). */
export type GridMedia = {
  key: string;
  kind: "image" | "video";
  uri: string | null;
  /** The storage path: keeps the cached picture when the signed URL changes. */
  cacheKey?: string;
  width?: number | null;
  height?: number | null;
  /** Seconds. */
  duration?: number | null;
  /** Set while the message is being sent from this device. */
  status?: UploadStatus;
  /** The file could not be signed (deleted with its sender's account, or out of reach): drawn as "Unavailable". */
  missing?: boolean;
};

const GAP = 2;
/** The block's corner: the same as a shared post's and a Snap's in the chat. */
const RADIUS = 18;
/** The glass play button on a video, and the glass pill with its length. */
const PLAY = 48;
const PILL = 22;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * A message's photos and videos as one rounded block, like X: one keeps its shape, two sit side by side, three are a
 * tall one and two squares, four or more a 2×2 grid whose last square says "+N". A hairline edge keeps a white photo
 * from melting into a white screen; a video carries a glass play button and a glass pill with its length. Tapping one
 * opens it at that index, full screen (a video with its sound on).
 */
export function AttachmentGrid({ media, width, onOpen, onLongPress }: { media: GridMedia[]; width: number; onOpen: (index: number) => void; onLongPress?: () => void }) {
  const styles = useStyles();
  const count = media.length;
  if (count === 0) return null;
  const tile = (i: number, w: number, h: number, more = 0) => <Tile key={media[i].key} item={media[i]} index={i} total={count} width={w} height={h} more={more} onOpen={onOpen} onLongPress={onLongPress} />;
  if (count === 1) {
    const only = media[0];
    const ratio = only.width && only.height ? clamp(only.width / only.height, 0.65, 1.8) : only.kind === "video" ? 16 / 9 : 1;
    return (
      <View style={[styles.block, { width }]}>
        {tile(0, width, Math.round(width / ratio))}
        <Edge />
      </View>
    );
  }
  const half = Math.floor((width - GAP) / 2);
  if (count === 2) {
    const h = Math.round(half * 1.3);
    return (
      <View style={[styles.block, styles.row, { width: half * 2 + GAP }]}>
        {tile(0, half, h)}
        {tile(1, half, h)}
        <Edge />
      </View>
    );
  }
  if (count === 3) {
    return (
      <View style={[styles.block, styles.row, { width: half * 2 + GAP }]}>
        {tile(0, half, half * 2 + GAP)}
        <View style={styles.column}>
          {tile(1, half, half)}
          {tile(2, half, half)}
        </View>
        <Edge />
      </View>
    );
  }
  return (
    <View style={[styles.block, styles.column, { width: half * 2 + GAP }]}>
      <View style={styles.row}>
        {tile(0, half, half)}
        {tile(1, half, half)}
      </View>
      <View style={styles.row}>
        {tile(2, half, half)}
        {tile(3, half, half, count - 4)}
      </View>
      <Edge />
    </View>
  );
}

/** The block's hairline edge, drawn over its pictures and following its rounded corners. */
function Edge() {
  const styles = useStyles();
  return <View style={[styles.edge, { pointerEvents: "none" }]} />;
}

function Tile({
  item,
  index,
  total,
  width,
  height,
  more,
  onOpen,
  onLongPress,
}: {
  item: GridMedia;
  index: number;
  total: number;
  width: number;
  height: number;
  more: number;
  onOpen: (index: number) => void;
  onLongPress?: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  const video = item.kind === "video";
  const duration = video ? formatDuration(item.duration) : "";
  const busy = item.status !== undefined && item.status !== "done";
  const label = `${video ? "Video" : "Photo"} ${index + 1} of ${total}${duration ? `, ${duration}` : ""}${more > 0 ? `, and ${more} more` : ""}`;
  return (
    <Pressable
      onPress={() => onOpen(index)}
      onLongPress={onLongPress}
      disabled={!item.uri}
      accessibilityRole="imagebutton"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.tile, { width, height }, pressed && { opacity: 0.85 }]}
    >
      {item.missing ? (
        <View style={[styles.center, styles.missing, { pointerEvents: "none" }]}>
          <Icon name={video ? "videocam-off-outline" : "image-outline"} size={26} color={colors.faint} />
          <Text style={styles.missingText}>Unavailable</Text>
        </View>
      ) : video ? (
        <VideoPoster cacheKey={item.cacheKey ?? item.key} uri={item.uri} style={StyleSheet.absoluteFill} />
      ) : item.uri ? (
        <Image source={{ uri: item.uri, cacheKey: item.cacheKey }} recyclingKey={item.key} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
      ) : null}
      {video && !busy && !item.missing ? (
        <View style={[styles.center, { pointerEvents: "none" }]}>
          <View style={styles.play}>
            <GlassBackdrop variant="media" radius={PLAY / 2} />
            <Icon name="play" sf="play.fill" size={21} color={colors.onMedia} style={{ marginLeft: 3 }} />
          </View>
        </View>
      ) : null}
      {video && duration && !item.missing ? (
        <View style={[styles.duration, { pointerEvents: "none" }]}>
          <GlassBackdrop variant="media" radius={PILL / 2} />
          <Icon name="videocam" sf="video.fill" size={11} color={colors.onMedia} />
          {/* Over the picture: it grows with the text size only so far, or it would cover the tile. */}
          <Text style={styles.durationText} maxFontSizeMultiplier={1.4}>
            {duration}
          </Text>
        </View>
      ) : null}
      {more > 0 ? (
        <View style={[styles.center, styles.scrim, { pointerEvents: "none" }]}>
          <Text style={styles.more} maxFontSizeMultiplier={1.4}>
            +{more}
          </Text>
        </View>
      ) : null}
      {busy ? (
        <View style={[styles.center, styles.scrim, { pointerEvents: "none" }]}>
          {item.status === "uploading" ? <ActivityIndicator color={colors.onMedia} /> : item.status === "failed" ? <Icon name="alert-circle" size={28} color={colors.onMedia} /> : null}
        </View>
      ) : null}
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  block: { borderRadius: RADIUS, borderCurve: "continuous", overflow: "hidden", gap: GAP },
  edge: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, borderRadius: RADIUS, borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.mediaEdge },
  row: { flexDirection: "row", gap: GAP },
  column: { gap: GAP },
  tile: { backgroundColor: colors.skeleton, overflow: "hidden" },
  center: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center" },
  missing: { gap: 6, backgroundColor: colors.input },
  missingText: { fontSize: 12, fontWeight: "600", color: colors.faint },
  scrim: { backgroundColor: colors.mediaScrim },
  play: { width: PLAY, height: PLAY, borderRadius: PLAY / 2, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  duration: { position: "absolute", left: 8, bottom: 8, minHeight: PILL, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, borderRadius: PILL / 2, overflow: "hidden" },
  durationText: { color: colors.onMedia, fontSize: 11, fontWeight: "700", fontVariant: ["tabular-nums"] },
  more: { color: colors.onMedia, ...textStyle.title2 },
}));
