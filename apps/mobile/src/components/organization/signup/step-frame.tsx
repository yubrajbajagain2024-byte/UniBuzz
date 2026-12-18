import { useEffect, useRef, type ReactNode } from "react";
import { Animated, Easing, Pressable, Text, View } from "react-native";
import Reanimated, { FadeInLeft, FadeInRight } from "react-native-reanimated";
import { ORGANIZATION_STEP_COUNT, organizationStepNumber, type OrganizationStep } from "@apartment-book/shared";
import { Icon } from "@/components/icon";
import { useReduceMotion } from "@/lib/accessibility";
import { motion, space, textStyle } from "@/lib/theme";
import { makeStyles, useColors } from "@/lib/theme-provider";

/** Room between a step's blocks: the heading, the fields, the action. One measure, so every step breathes alike. */
export const STEP_GAP = 28;

/**
 * The frame every step of an organization's sign-up sits in, signed out and signed in: a top row with Back (where
 * there is a step to go back to), "Step 3 of 6" and one quiet action at its end; the progress under it, which glides
 * to the step's share; then the step's title, the line under it, its content and its buttons. A step's content slides
 * in from the side it comes from (forwards from the right, back from the left) and nothing moves under Reduce Motion.
 * Calm on purpose: white space, one accent colour, no gradients.
 */
export function StepFrame({
  step,
  title,
  body,
  children,
  footer,
  onBack,
  trailing,
  direction = "forward",
  contentKey,
}: {
  step: OrganizationStep;
  title: string;
  body: string;
  children: ReactNode;
  /** The step's buttons, under its content. */
  footer?: ReactNode;
  onBack?: () => void;
  /** The top row's one action ("Log out", "Log in"). */
  trailing?: { label: string; onPress: () => void; testID?: string };
  direction?: "forward" | "back";
  /** What the entering motion is keyed by, when one step shows two screens in turn (the address, then its code). */
  contentKey?: string;
}) {
  const styles = useStyles();
  const colors = useColors();
  const reduce = useReduceMotion();
  const number = organizationStepNumber(step);
  const share = number / ORGANIZATION_STEP_COUNT;
  const fill = useRef(new Animated.Value(share)).current;
  useEffect(() => {
    if (reduce) fill.setValue(share);
    else Animated.timing(fill, { toValue: share, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [fill, share, reduce]);
  const entering = reduce ? undefined : (direction === "back" ? FadeInLeft : FadeInRight).duration(motion.base + 40);

  return (
    <View style={styles.frame}>
      <View style={styles.top}>
        {onBack ? (
          <Pressable onPress={onBack} hitSlop={6} accessibilityRole="button" accessibilityLabel="Back" testID="organization-step-back" style={({ pressed }) => [styles.back, pressed && { opacity: 0.6 }]}>
            <Icon name="chevron-back" sf="chevron.left" size={20} weight="semibold" color={colors.text} />
          </Pressable>
        ) : (
          <View style={styles.backSpace} />
        )}
        <Text style={styles.count} accessibilityRole="text" testID="organization-step-count">
          Step {number} of {ORGANIZATION_STEP_COUNT}
        </Text>
        {trailing ? (
          <Pressable onPress={trailing.onPress} hitSlop={8} accessibilityRole="button" testID={trailing.testID} style={({ pressed }) => [styles.trailing, pressed && { opacity: 0.6 }]}>
            <Text style={styles.trailingText}>{trailing.label}</Text>
          </Pressable>
        ) : (
          <View style={styles.backSpace} />
        )}
      </View>
      <View style={styles.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: ORGANIZATION_STEP_COUNT, now: number }}>
        <Animated.View style={[styles.fill, { width: fill.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }) }]} />
      </View>
      <Reanimated.View key={contentKey ?? step} entering={entering} style={styles.content}>
        <View style={{ gap: space.sm }}>
          <Text style={styles.title} accessibilityRole="header">
            {title}
          </Text>
          <Text style={styles.body}>{body}</Text>
        </View>
        {children}
        {footer ? <View style={styles.footer}>{footer}</View> : null}
      </Reanimated.View>
    </View>
  );
}

/** A quiet line of small print under a field or a button. */
export function StepNote({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "error" }) {
  const styles = useStyles();
  const colors = useColors();
  return <Text style={[styles.note, tone === "error" && { color: colors.red }]}>{children}</Text>;
}

const useStyles = makeStyles((colors) => ({
  frame: { gap: space.lg },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44 },
  back: { width: 44, height: 44, marginLeft: -10, alignItems: "center", justifyContent: "center", borderRadius: 22 },
  backSpace: { width: 34, height: 44 },
  count: { ...textStyle.footnote, fontWeight: "600", color: colors.muted },
  trailing: { minHeight: 44, minWidth: 34, alignItems: "flex-end", justifyContent: "center" },
  trailingText: { ...textStyle.subheadline, fontWeight: "600", color: colors.brand },
  track: { height: 4, borderRadius: 2, backgroundColor: colors.border, overflow: "hidden" },
  fill: { height: 4, borderRadius: 2, backgroundColor: colors.brand },
  content: { gap: STEP_GAP, paddingTop: space.md },
  title: { ...textStyle.title1, color: colors.text },
  body: { ...textStyle.callout, color: colors.muted },
  footer: { gap: space.sm, paddingTop: space.xs },
  note: { ...textStyle.footnote, color: colors.muted },
}));
