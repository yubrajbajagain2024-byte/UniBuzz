import { useState } from "react";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import DateTimePicker, { type DateTimePickerEvent } from "@react-native-community/datetimepicker";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import {
  addHoursRange,
  addSpecialHoursDate,
  ALL_DAY_HOURS,
  businessHoursSchema,
  closesAfterMidnight,
  copyHoursDay,
  DEFAULT_DAY_HOURS,
  defaultBusinessHours,
  formatHoursClock,
  formatHoursDate,
  HOURS_DAY_LABELS,
  HOURS_DAYS,
  HOURS_TIMEZONES,
  HOURS_WEEKDAYS,
  hoursSummary,
  isAllDayHours,
  MAX_HOURS_RANGES,
  MAX_SPECIAL_HOURS,
  pruneSpecialHours,
  withHoursDay,
  type BusinessHours,
  type HoursRange,
  type SpecialHours,
} from "@apartment-book/shared";
import { Icon } from "@/components/icon";
import { hapticSelect } from "@/lib/haptics";
import { radius, space, textStyle } from "@/lib/theme";
import { makeStyles, useAppTheme, useColors } from "@/lib/theme-provider";

/** "HH:MM" as a Date today (for the picker) and back. */
function fromClock(clock: string): Date {
  const [h, m] = clock.split(":").map(Number);
  const d = new Date();
  d.setHours((h || 0) % 24, m || 0, 0, 0);
  return d;
}
const toClock = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
/** "YYYY-MM-DD" as a Date at local noon (for the picker) and back, so no time zone moves the day. */
const fromDay = (date: string) => new Date(`${date}T12:00:00`);
const toDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** A quiet text button inside the editor. */
function Link({ title, onPress, testID }: { title: string; onPress: () => void; testID?: string }) {
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" testID={testID} style={({ pressed }) => [styles.link, pressed && { opacity: 0.6 }]}>
      <Text style={styles.linkText}>{title}</Text>
    </Pressable>
  );
}

/**
 * One day's sets of hours: an opening and a closing time each (a tap opens the time wheel under them), more than one
 * for a break, or open around the clock. `id` names the day for the one wheel the editor keeps open at a time.
 */
function Ranges({ id, name, ranges, onChange, picking, setPicking }: { id: string; name: string; ranges: HoursRange[]; onChange: (r: HoursRange[]) => void; picking: string | null; setPicking: (key: string | null) => void }) {
  const styles = useStyles();
  const { colors, isDark } = useAppTheme();
  if (isAllDayHours(ranges)) {
    return (
      <View style={styles.allDay}>
        <Text style={styles.value}>Open 24 hours</Text>
        <Link title="Set hours" onPress={() => onChange(DEFAULT_DAY_HOURS)} />
      </View>
    );
  }
  const set = (i: number, patch: Partial<HoursRange>) => onChange(ranges.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <View style={{ gap: space.sm }}>
      {ranges.map((r, i) => {
        const openKey = `${id}:${i}:open`;
        const closeKey = `${id}:${i}:close`;
        const field = picking === openKey ? "open" : picking === closeKey ? "close" : null;
        const time = (which: "open" | "close", key: string) => (
          <Pressable
            onPress={() => {
              hapticSelect();
              setPicking(picking === key ? null : key);
            }}
            accessibilityRole="button"
            accessibilityLabel={`${name}: ${which === "open" ? "opens" : "closes"} at ${formatHoursClock(r[which])}`}
            accessibilityState={{ expanded: picking === key }}
            style={[styles.time, picking === key && styles.timeOn]}
          >
            <Text style={[styles.timeText, picking === key && { color: colors.brand }]}>{formatHoursClock(r[which])}</Text>
          </Pressable>
        );
        return (
          <View key={i} style={{ gap: 6 }}>
            <View style={styles.rangeRow}>
              {time("open", openKey)}
              <Text style={styles.dash}>–</Text>
              {time("close", closeKey)}
              {ranges.length > 1 ? (
                <Pressable
                  onPress={() => {
                    setPicking(null);
                    onChange(ranges.filter((_, j) => j !== i));
                  }}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove these hours on ${name}`}
                  style={({ pressed }) => [styles.removeRange, pressed && { opacity: 0.5 }]}
                >
                  <Icon name="close" sf="xmark" size={14} color={colors.muted} />
                </Pressable>
              ) : null}
            </View>
            {closesAfterMidnight(r) ? <Text style={styles.small}>Closes after midnight</Text> : null}
            {field ? (
              <DateTimePicker
                value={fromClock(r[field])}
                mode="time"
                minuteInterval={5}
                display={Platform.OS === "ios" ? "spinner" : "default"}
                themeVariant={isDark ? "dark" : "light"}
                onChange={(e: DateTimePickerEvent, date?: Date) => {
                  // Android closes its dialog itself and reports a dismissal as well as a choice; iOS keeps its wheel up until the time is tapped again.
                  if (Platform.OS === "android") setPicking(null);
                  if (e.type === "set" && date) set(i, { [field]: toClock(date) });
                }}
                style={styles.picker}
              />
            ) : null}
          </View>
        );
      })}
      <View style={styles.links}>
        {ranges.length < MAX_HOURS_RANGES ? (
          <Link
            title="Add hours"
            onPress={() => {
              setPicking(null);
              onChange(addHoursRange(ranges));
            }}
          />
        ) : null}
        <Link
          title="Open 24 hours"
          onPress={() => {
            setPicking(null);
            onChange(ALL_DAY_HOURS);
          }}
        />
      </View>
    </View>
  );
}

/**
 * The opening hours editor, in the app (it used to send people to the website): whether hours show at all, the time
 * zone, each weekday open with its times or closed, Monday's hours copied to the working week, and special dates
 * (a holiday closed, an event's own hours), which replace a date's usual hours. It opens as a sheet over the form and
 * hands the hours back on Done, checked by the same schema the database's rule mirrors; Cancel changes nothing. Null
 * means no hours on the profile.
 */
export function HoursEditorSheet({ visible, initial, onDone, onCancel }: { visible: boolean; initial: BusinessHours | null; onDone: (hours: BusinessHours | null) => void; onCancel: () => void }) {
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onCancel}>
      {/* A modal is a window of its own: it needs its own safe area, and starts from the hours as they are each time it opens. */}
      <SafeAreaProvider>{visible ? <Editor initial={initial} onDone={onDone} onCancel={onCancel} /> : null}</SafeAreaProvider>
    </Modal>
  );
}

function Editor({ initial, onDone, onCancel }: { initial: BusinessHours | null; onDone: (hours: BusinessHours | null) => void; onCancel: () => void }) {
  const styles = useStyles();
  const { colors, isDark } = useAppTheme();
  const [enabled, setEnabled] = useState(initial !== null);
  const [hours, setHours] = useState<BusinessHours>(initial ?? defaultBusinessHours());
  const [picking, setPicking] = useState<string | null>(null);
  const [zones, setZones] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const zone = HOURS_TIMEZONES.find((t) => t.value === hours.timezone)?.label ?? hours.timezone;
  const setSpecial = (i: number, patch: Partial<SpecialHours>) => setHours((h) => ({ ...h, special: h.special.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));

  function done() {
    if (!enabled) return onDone(null);
    const parsed = businessHoursSchema.safeParse(pruneSpecialHours(hours, new Date()));
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check the hours.");
    onDone(parsed.data as BusinessHours);
  }

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.sheet}>
      <View style={styles.bar}>
        <Pressable onPress={onCancel} hitSlop={8} accessibilityRole="button" style={styles.barSide} testID="hours-cancel">
          <Text style={styles.barCancel}>Cancel</Text>
        </Pressable>
        <Text style={styles.barTitle} accessibilityRole="header">
          Opening hours
        </Text>
        <Pressable onPress={done} hitSlop={8} accessibilityRole="button" style={[styles.barSide, { alignItems: "flex-end" }]} testID="hours-done">
          <Text style={styles.barDone}>Done</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <View style={styles.card}>
          <View style={styles.dayRow}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.day}>Show opening hours</Text>
              <Text style={styles.small}>People see whether you are open now, and your week, on your profile.</Text>
            </View>
            <Switch value={enabled} onValueChange={setEnabled} trackColor={{ true: colors.brand }} style={styles.toggle} accessibilityLabel="Show opening hours on your profile" testID="hours-enabled" />
          </View>
        </View>
        {error ? (
          <Text style={[styles.small, { color: colors.red }]} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}

        {enabled ? (
          <>
            <View style={styles.card}>
              {HOURS_DAYS.map((day, index) => {
                const ranges = hours.week[day];
                const open = ranges.length > 0;
                return (
                  <View key={day} style={[styles.dayBlock, index > 0 && styles.divider]} testID={`hours-${day}`}>
                    <View style={styles.dayRow}>
                      <Text style={[styles.day, { flex: 1 }]}>{HOURS_DAY_LABELS[day]}</Text>
                      {open ? null : <Text style={styles.closed}>Closed</Text>}
                      <Switch
                        value={open}
                        onValueChange={(on) => {
                          setPicking(null);
                          setError(null);
                          setHours((h) => withHoursDay(h, day, on ? DEFAULT_DAY_HOURS : []));
                        }}
                        trackColor={{ true: colors.brand }}
                        style={styles.toggle}
                        accessibilityLabel={`Open on ${HOURS_DAY_LABELS[day]}`}
                      />
                    </View>
                    {open ? (
                      <Ranges
                        id={day}
                        name={HOURS_DAY_LABELS[day]}
                        ranges={ranges}
                        picking={picking}
                        setPicking={setPicking}
                        onChange={(r) => {
                          setError(null);
                          setHours((h) => withHoursDay(h, day, r));
                        }}
                      />
                    ) : null}
                  </View>
                );
              })}
            </View>
            <Link
              title="Copy Monday to weekdays"
              testID="hours-copy"
              onPress={() => {
                hapticSelect();
                setPicking(null);
                setHours((h) => copyHoursDay(h, "mon", HOURS_WEEKDAYS));
              }}
            />

            <View style={styles.card}>
              <Pressable onPress={() => setZones((z) => !z)} accessibilityRole="button" accessibilityState={{ expanded: zones }} accessibilityLabel={`Time zone: ${zone}`} style={styles.dayRow}>
                <Text style={[styles.day, { flex: 1 }]}>Time zone</Text>
                <Text style={styles.value}>{zone}</Text>
                <Icon name={zones ? "chevron-up" : "chevron-down"} size={16} color={colors.muted} />
              </Pressable>
              {zones
                ? HOURS_TIMEZONES.map((t) => (
                    <Pressable
                      key={t.value}
                      onPress={() => {
                        hapticSelect();
                        setHours((h) => ({ ...h, timezone: t.value }));
                        setZones(false);
                      }}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: t.value === hours.timezone }}
                      style={({ pressed }) => [styles.zone, styles.divider, pressed && { opacity: 0.6 }]}
                    >
                      <Text style={[styles.value, { flex: 1 }]}>{t.label}</Text>
                      {t.value === hours.timezone ? <Icon name="checkmark" sf="checkmark" size={18} weight="semibold" color={colors.brand} /> : null}
                    </Pressable>
                  ))
                : null}
            </View>

            <View style={{ gap: space.sm }}>
              <Text style={styles.section}>Holiday and special hours</Text>
              <Text style={styles.small}>A date's hours replace your usual ones, such as closed on Thanksgiving. Past dates drop off.</Text>
              {hours.special.map((s, i) => {
                const dateKey = `special:${i}:date`;
                const repeated = hours.special.findIndex((x) => x.date === s.date) !== i;
                return (
                  <View key={i} style={[styles.card, { gap: space.md, paddingVertical: space.md }]} testID="hours-special">
                    <View style={styles.rangeRow}>
                      <Pressable onPress={() => setPicking(picking === dateKey ? null : dateKey)} accessibilityRole="button" accessibilityLabel={`Date: ${formatHoursDate(s.date)}`} style={[styles.time, { flex: 1 }, picking === dateKey && styles.timeOn, repeated && { borderColor: colors.red }]}>
                        <Text style={[styles.timeText, picking === dateKey && { color: colors.brand }]}>{formatHoursDate(s.date)}</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => {
                          setPicking(null);
                          setError(null);
                          setHours((h) => ({ ...h, special: h.special.filter((_, j) => j !== i) }));
                        }}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${s.label ?? formatHoursDate(s.date)}`}
                        style={({ pressed }) => [styles.removeRange, pressed && { opacity: 0.5 }]}
                      >
                        <Icon name="close" sf="xmark" size={14} color={colors.muted} />
                      </Pressable>
                    </View>
                    {picking === dateKey ? (
                      <DateTimePicker
                        value={fromDay(s.date)}
                        mode="date"
                        display={Platform.OS === "ios" ? "inline" : "default"}
                        themeVariant={isDark ? "dark" : "light"}
                        accentColor={colors.brand}
                        onChange={(e: DateTimePickerEvent, date?: Date) => {
                          if (Platform.OS === "android") setPicking(null);
                          if (e.type === "set" && date) {
                            setError(null);
                            setSpecial(i, { date: toDay(date) });
                          }
                        }}
                      />
                    ) : null}
                    <View style={{ paddingHorizontal: space.lg }}>
                      <TextInput
                        value={s.label ?? ""}
                        onChangeText={(v) => setSpecial(i, { label: v || null })}
                        maxLength={40}
                        placeholder="Name, such as Thanksgiving"
                        placeholderTextColor={colors.faint}
                        keyboardAppearance={isDark ? "dark" : "light"}
                        accessibilityLabel="Name of the day"
                        style={styles.input}
                      />
                    </View>
                    <View style={styles.dayRow}>
                      <Text style={[styles.day, { flex: 1 }]}>Open that day</Text>
                      <Switch
                        value={!s.closed}
                        onValueChange={(on) => {
                          setPicking(null);
                          setError(null);
                          setSpecial(i, on ? { closed: false, hours: s.hours.length ? s.hours : [{ open: "10:00", close: "14:00" }] } : { closed: true, hours: [] });
                        }}
                        trackColor={{ true: colors.brand }}
                        style={styles.toggle}
                        accessibilityLabel={`Open on ${s.label ?? formatHoursDate(s.date)}`}
                      />
                    </View>
                    {s.closed ? null : <Ranges id={`special:${i}`} name={s.label ?? formatHoursDate(s.date)} ranges={s.hours} picking={picking} setPicking={setPicking} onChange={(r) => setSpecial(i, { hours: r })} />}
                  </View>
                );
              })}
              {hours.special.length < MAX_SPECIAL_HOURS ? (
                <Link
                  title="Add a date"
                  testID="hours-add-special"
                  onPress={() => {
                    setPicking(null);
                    setHours((h) => addSpecialHoursDate(h, new Date()));
                  }}
                />
              ) : null}
            </View>
          </>
        ) : (
          <Text style={styles.small}>Your profile shows no hours. Turn this on to set them.</Text>
        )}
        <View style={{ height: space.xl }} />
      </ScrollView>
    </SafeAreaView>
  );
}

/**
 * Hours inside a form: the week in a few lines (or "No opening hours"), and a button that opens the editor. What the
 * editor hands back is the form's to save.
 */
export function HoursField({ value, onChange }: { value: BusinessHours | null; onChange: (hours: BusinessHours | null) => void }) {
  const styles = useStyles();
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const zone = value ? (HOURS_TIMEZONES.find((t) => t.value === value.timezone)?.label ?? value.timezone) : null;
  return (
    <View style={{ gap: space.sm }}>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={value ? "Opening hours. Edit" : "Opening hours. Not set. Add hours"} testID="hours-field" style={({ pressed }) => [styles.card, styles.field, pressed && { opacity: 0.7 }]}>
        <View style={styles.fieldIcon}>
          <Icon name="time-outline" sf="clock" size={20} color={colors.brand} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.day}>Opening hours</Text>
          {value ? (
            <>
              {hoursSummary(value).map((line) => (
                <Text key={line.days} style={styles.small}>
                  {line.days}: {line.text}
                </Text>
              ))}
              <Text style={styles.small}>
                {zone}
                {value.special.length ? ` · ${value.special.length} special ${value.special.length === 1 ? "date" : "dates"}` : ""}
              </Text>
            </>
          ) : (
            <Text style={styles.small}>Not set. Add them if people can visit you.</Text>
          )}
        </View>
        <Text style={styles.linkText}>{value ? "Edit" : "Add"}</Text>
      </Pressable>
      <HoursEditorSheet
        visible={open}
        initial={value}
        onCancel={() => setOpen(false)}
        onDone={(hours) => {
          setOpen(false);
          onChange(hours);
        }}
      />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  sheet: { flex: 1, backgroundColor: colors.bg },
  bar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 52, paddingHorizontal: space.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  barSide: { minWidth: 72, minHeight: 44, justifyContent: "center" },
  barTitle: { ...textStyle.headline, color: colors.text },
  barCancel: { ...textStyle.body, color: colors.brand },
  barDone: { ...textStyle.body, fontWeight: "600", color: colors.brand },
  body: { padding: space.lg, gap: space.lg },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, overflow: "hidden" },
  dayBlock: { gap: space.md, paddingBottom: space.md },
  dayRow: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 56, paddingHorizontal: space.lg },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  day: { ...textStyle.callout, fontWeight: "600", color: colors.text },
  closed: { ...textStyle.subheadline, color: colors.faint },
  // React Native gives an iOS switch `alignSelf: "flex-start"` of its own: in a row taller than the switch it sits at
  // the top unless told to centre.
  toggle: { alignSelf: "center" },
  value: { ...textStyle.callout, color: colors.text },
  small: { ...textStyle.footnote, color: colors.muted },
  section: { ...textStyle.headline, color: colors.text },
  allDay: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.lg },
  rangeRow: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.lg },
  time: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.md, borderCurve: "continuous", borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bg },
  timeOn: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
  timeText: { ...textStyle.callout, fontWeight: "600", color: colors.text, fontVariant: ["tabular-nums"] },
  dash: { color: colors.faint, fontSize: 16 },
  removeRange: { width: 36, height: 44, alignItems: "center", justifyContent: "center" },
  picker: { alignSelf: "stretch" },
  links: { flexDirection: "row", gap: space.xl, paddingHorizontal: space.lg },
  link: { minHeight: 36, justifyContent: "center", alignSelf: "flex-start" },
  linkText: { ...textStyle.subheadline, fontWeight: "600", color: colors.brand },
  zone: { flexDirection: "row", alignItems: "center", minHeight: 48, paddingHorizontal: space.lg },
  input: { backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, borderCurve: "continuous", paddingHorizontal: 12, paddingVertical: 11, fontSize: 16, color: colors.text },
  field: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg },
  fieldIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.brandSoft, alignItems: "center", justifyContent: "center" },
}));
