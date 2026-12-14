import { Pressable, StyleSheet, Text, View } from "react-native";
import { Image } from "@/components/image";
import { useRouter } from "expo-router";
import { formatPrice, ITEM_CONDITIONS, labelFor, photosFor, timeAgo, type ItemWithSeller } from "@apartment-book/shared";
import { radius } from "@/lib/theme";
import { makeStyles } from "@/lib/theme-provider";

/** Marketplace grid tile: square photo, price, title. */
export function ItemTile({ item }: { item: ItemWithSeller }) {
  const styles = useStyles();
  const router = useRouter();
  const photo = photosFor(item.images, item.image_meta)[0];
  return (
    <Pressable style={styles.tile} onPress={() => router.push({ pathname: "/marketplace/[id]", params: { id: item.id } })} accessibilityLabel={item.title}>
      <View style={styles.photo}>
        {photo ? <Image source={{ uri: photo.url }} placeholder={photo.blur ? { uri: photo.blur } : undefined} placeholderContentFit="cover" style={StyleSheet.absoluteFill} contentFit="cover" transition={200} /> : null}
        <View style={styles.price}>
          <Text style={styles.priceText}>{item.price === 0 ? "Free" : formatPrice(item.price, item.currency)}</Text>
        </View>
      </View>
      <View style={{ padding: 8, gap: 2 }}>
        <Text style={styles.title} numberOfLines={2}>
          {item.title}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {labelFor(ITEM_CONDITIONS, item.condition)} · {item.pickup_location || item.university?.name || (item.seller?.full_name ?? "Anonymous")}
        </Text>
        <Text style={styles.time}>{timeAgo(item.created_at)}</Text>
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  tile: { flex: 1, maxWidth: "49%", backgroundColor: colors.card, borderRadius: radius.md, borderCurve: "continuous", overflow: "hidden", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  photo: { aspectRatio: 1, backgroundColor: colors.border },
  price: { position: "absolute", left: 8, bottom: 8, backgroundColor: colors.mediaPill, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  priceText: { color: colors.onMedia, fontWeight: "700", fontSize: 13 },
  title: { fontSize: 14, fontWeight: "600", color: colors.text },
  meta: { fontSize: 12, color: colors.muted },
  time: { fontSize: 12, color: colors.faint },
}));
