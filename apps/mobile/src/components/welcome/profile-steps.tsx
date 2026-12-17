import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import {
  academicProblem,
  addProfileClass,
  BACKGROUND_VISIBILITY,
  backgroundProblem,
  classCodeProblem,
  classTitleFromCatalog,
  classYearOptions,
  courseTermLabel,
  courseTerms,
  getMyBackground,
  getTermSystem,
  listProfileClasses,
  matchMajors,
  normalizeClassCode,
  removeProfileClass,
  saveBackground,
  searchCourseCatalog,
  startYearOptions,
  type AcademicRole,
  type CatalogCourse,
  type ProfileClass,
  type ProfileWithUniversity,
} from "@apartment-book/shared";
import { Avatar } from "@/components/avatar";
import { Icon } from "@/components/icon";
import { Button, Chip, Field } from "@/components/ui";
import { errorText } from "@/lib/hooks";
import { useSaveProfileSettings } from "@/lib/profile-settings";
import { supabase } from "@/lib/supabase";
import { radius, space } from "@/lib/theme";
import { makeStyles, useColors } from "@/lib/theme-provider";
import { useChangeAvatar } from "@/lib/use-change-avatar";

/*
 * The steps of the sign-up flow that ask something of the person (migration 84; the order, the words and the rules
 * are in packages/shared/src/onboarding.ts, the screen that walks them is app/welcome.tsx). Each draws its own fields
 * and its own Continue; `onDone` moves to the next step once what was typed is saved. None is required: the screen's
 * Skip moves on without saving.
 */

export type StepProps = { profile: ProfileWithUniversity; role: AcademicRole; onDone: () => void };

/** A year typed in a box (digits only): null for an empty box. academicProblem() says whether it is one the database takes. */
function typedYear(text: string): number | null {
  return text.trim() ? Number(text) : null;
}

/** Step 3: the major (a professor's department) and, for a student, the class year and the year they started. */
export function AcademicStep({ profile, role, onDone }: StepProps) {
  const colors = useColors();
  const save = useSaveProfileSettings();
  const professor = role === "professor";
  const [program, setProgram] = useState(profile.program ?? "");
  const [year, setYear] = useState(profile.graduation_year ? String(profile.graduation_year) : "");
  const [start, setStart] = useState(profile.start_year ? String(profile.start_year) : "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const majors = matchMajors(program, 5);

  async function submit() {
    const graduationYear = professor ? null : typedYear(year);
    const startYear = professor ? null : typedYear(start);
    const problem = academicProblem({ role, graduationYear, startYear });
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    const failed = await save({ program: program.trim() || null, graduationYear, startYear }, { alert: false });
    setBusy(false);
    if (failed === null) onDone();
    else setError(failed);
  }

  return (
    <View style={{ gap: space.lg }}>
      <View style={{ gap: space.sm }}>
        <Field label={professor ? "Department" : "Major"} value={program} onChangeText={setProgram} autoCapitalize="words" placeholder="Computer Science" maxLength={120} testID="welcome-program" />
        {/* The common majors, so most people pick the same words for the same major; anything else is still taken. */}
        {majors.length > 0 ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
            {majors.map((m) => (
              <Chip key={m} label={m} onPress={() => setProgram(m)} />
            ))}
          </View>
        ) : null}
      </View>
      {professor ? null : (
        <>
          <YearField label="Class of" hint="The year you expect to graduate." value={year} onChange={setYear} options={classYearOptions()} testID="welcome-class-year" />
          <YearField label="Year you started (optional)" value={start} onChange={setStart} options={startYearOptions().slice(0, 6)} testID="welcome-start-year" />
        </>
      )}
      {error ? <Text style={{ color: colors.red }}>{error}</Text> : null}
      <Button title="Continue" size="large" onPress={() => void submit()} loading={busy} />
    </View>
  );
}

/** A year: the usual ones as chips, and a box for any other. */
function YearField({ label, hint, value, onChange, options, testID }: { label: string; hint?: string; value: string; onChange: (v: string) => void; options: number[]; testID?: string }) {
  return (
    <View style={{ gap: space.sm }}>
      <Field label={label} hint={hint} value={value} onChangeText={(v) => onChange(v.replace(/\D/g, "").slice(0, 4))} keyboardType="number-pad" maxLength={4} placeholder={String(options[0] ?? "")} testID={testID} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        {options.map((y) => (
          <Chip key={y} label={String(y)} active={value === String(y)} onPress={() => onChange(value === String(y) ? "" : String(y))} />
        ))}
      </View>
    </View>
  );
}

/** How long after the last key the catalog is asked. */
const SEARCH_DELAY_MS = 220;

/**
 * Step 4: courses. A term (this one, the next, and on through the university's own calendar), then courses picked from
 * the university's catalog, so the same course has the same code on every profile and people in it can be matched.
 * Each pick is saved at once and can be taken back here. A university whose catalog is not loaded yet gets a box for
 * the course code instead.
 */
export function CoursesStep({ profile, role, onDone }: StepProps) {
  const colors = useColors();
  const styles = useStyles();
  const [terms, setTerms] = useState<string[] | null>(null);
  const [term, setTerm] = useState("");
  const [classes, setClasses] = useState<ProfileClass[]>([]);
  const [first, setFirst] = useState<CatalogCourse[] | null>(null);
  const [results, setResults] = useState<CatalogCourse[]>([]);
  const [query, setQuery] = useState("");
  const [typedCode, setTypedCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [searching, setSearching] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Only the answer to the newest search is shown: an older one arriving late is dropped.
  const asked = useRef(0);
  const universityId = profile.university_id;
  const userId = profile.id;

  useEffect(() => {
    let live = true;
    void (async () => {
      const offered = courseTerms(await getTermSystem(supabase, universityId));
      const [mine, catalog] = await Promise.all([listProfileClasses(supabase, userId).catch(() => []), searchCourseCatalog(supabase, "", 12).catch(() => [])]);
      if (!live) return;
      setTerms(offered);
      setTerm((current) => current || offered[0] || "");
      setClasses(mine.filter((c) => offered.includes(c.term)));
      setFirst(catalog);
      setResults(catalog);
    })();
    return () => {
      live = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [universityId, userId]);

  if (terms === null || first === null) return <ActivityIndicator color={colors.brand} style={{ paddingVertical: space.xl }} />;
  const hasCatalog = first.length > 0;
  const inTerm = classes.filter((c) => c.term === term);
  const picked = new Set(inTerm.map((c) => c.code));

  function search(next: string) {
    setQuery(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const mine = ++asked.current;
      setSearching(true);
      searchCourseCatalog(supabase, next, 12)
        .catch(() => [] as CatalogCourse[])
        .then((found) => {
          if (mine !== asked.current) return;
          setResults(found);
          setSearching(false);
        });
    }, SEARCH_DELAY_MS);
  }

  async function add(code: string, title: string | null) {
    const problem = classCodeProblem(code);
    if (problem) return setError(problem);
    setError(null);
    setSaving(true);
    try {
      const added = await addProfileClass(supabase, userId, { term, code: normalizeClassCode(code), title: title ? classTitleFromCatalog(title) : null });
      setClasses((list) => [...list.filter((c) => c.id !== added.id), added]);
      setTypedCode("");
    } catch (e) {
      setError(errorText(e, "Could not add that course."));
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    const before = classes;
    setError(null);
    setClasses((list) => list.filter((c) => c.id !== id));
    try {
      await removeProfileClass(supabase, id);
    } catch (e) {
      setClasses(before);
      setError(errorText(e, "Could not remove that course."));
    }
  }

  return (
    <View style={{ gap: space.lg }}>
      <View style={{ gap: space.sm }}>
        <Text style={styles.label}>Term</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }} accessibilityRole="radiogroup">
          {terms.map((t) => (
            <Chip key={t} label={courseTermLabel(t, terms)} active={t === term} onPress={() => setTerm(t)} />
          ))}
        </View>
      </View>

      {inTerm.length > 0 ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }} accessibilityLabel={`Your courses for ${term}`} testID="welcome-picked">
          {inTerm.map((c) => (
            <Pressable key={c.id} onPress={() => void remove(c.id)} accessibilityRole="button" accessibilityLabel={`Remove ${c.code}`} style={({ pressed }) => [styles.picked, pressed && { opacity: 0.7 }]}>
              <Text style={styles.pickedText}>{c.code}</Text>
              <Icon name="close" size={14} color={colors.brand} />
            </Pressable>
          ))}
        </View>
      ) : null}

      {hasCatalog ? (
        <View style={{ gap: space.sm }}>
          <Field label={role === "professor" ? "Find a course you teach" : "Find a course"} value={query} onChangeText={search} autoCapitalize="characters" autoCorrect={false} placeholder="CS 3358 or Data Structures" testID="welcome-course-search" />
          {searching ? <ActivityIndicator color={colors.brand} /> : null}
          {results.length > 0 ? (
            <View style={styles.results} testID="welcome-course-results">
              {results.map((course, i) => {
                const has = picked.has(course.code);
                return (
                  <View key={course.id} style={[styles.result, i > 0 && styles.resultLine]}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={styles.resultCode}>{course.code}</Text>
                      <Text style={styles.resultTitle} numberOfLines={1}>
                        {course.title}
                      </Text>
                    </View>
                    {has ? (
                      <Text style={styles.added}>Added</Text>
                    ) : (
                      <Button title="Add" size="compact" variant="secondary" disabled={saving} onPress={() => void add(course.code, course.title)} accessibilityLabel={`Add ${course.code}`} />
                    )}
                  </View>
                );
              })}
            </View>
          ) : (
            <Text style={{ color: colors.muted }}>No course matches that. Try its code, like CS 3358.</Text>
          )}
        </View>
      ) : (
        // No catalog for this university yet: the code is typed, and checked like any class's.
        <View style={{ gap: space.sm }}>
          <Field label="Course code" value={typedCode} onChangeText={setTypedCode} autoCapitalize="characters" autoCorrect={false} placeholder="CS 3358" hint="Your university's course list is not loaded yet, so type the code as your schedule shows it." maxLength={16} onSubmitEditing={() => void add(typedCode, null)} testID="welcome-course-code" />
          <Button title="Add course" variant="secondary" disabled={saving || !typedCode.trim()} onPress={() => void add(typedCode, null)} />
        </View>
      )}

      {error ? <Text style={{ color: colors.red }}>{error}</Text> : null}
      <Button title="Continue" size="large" onPress={onDone} />
    </View>
  );
}

/**
 * Step 5: hometown and high school, both optional and both personal. Each has its own choice: used for suggestions
 * only (the default), or also shown on the profile.
 */
export function BackgroundStep({ onDone }: StepProps) {
  const colors = useColors();
  const [loaded, setLoaded] = useState(false);
  const [hometown, setHometown] = useState("");
  const [highSchool, setHighSchool] = useState("");
  const [hometownVisible, setHometownVisible] = useState(false);
  const [highSchoolVisible, setHighSchoolVisible] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    getMyBackground(supabase)
      .then((b) => {
        if (!live) return;
        setHometown(b.hometown ?? "");
        setHighSchool(b.highSchool ?? "");
        setHometownVisible(b.hometownVisible);
        setHighSchoolVisible(b.highSchoolVisible);
      })
      .catch(() => {})
      .finally(() => {
        if (live) setLoaded(true);
      });
    return () => {
      live = false;
    };
  }, []);

  async function submit() {
    const problem = backgroundProblem("hometown", hometown) ?? backgroundProblem("highSchool", highSchool);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      await saveBackground(supabase, { hometown: hometown.trim() || null, highSchool: highSchool.trim() || null, hometownVisible, highSchoolVisible });
      onDone();
    } catch (e) {
      setError(errorText(e, "Could not save that. Try again."));
    } finally {
      setBusy(false);
    }
  }

  if (!loaded) return <ActivityIndicator color={colors.brand} style={{ paddingVertical: space.xl }} />;
  return (
    <View style={{ gap: space.lg }}>
      <View style={{ gap: space.sm }}>
        <Field label="Hometown" value={hometown} onChangeText={setHometown} autoCapitalize="words" placeholder="Austin, TX" maxLength={120} testID="welcome-hometown" />
        <VisibilityChoice what="hometown" shown={hometownVisible} onChange={setHometownVisible} />
      </View>
      <View style={{ gap: space.sm }}>
        <Field label="High school" value={highSchool} onChangeText={setHighSchool} autoCapitalize="words" placeholder="Westlake High School" maxLength={120} testID="welcome-high-school" />
        <VisibilityChoice what="high school" shown={highSchoolVisible} onChange={setHighSchoolVisible} />
      </View>
      {error ? <Text style={{ color: colors.red }}>{error}</Text> : null}
      <Button title="Continue" size="large" onPress={() => void submit()} loading={busy} />
    </View>
  );
}

/** Suggestions only | Show on my profile, for one field, with what the chosen one means under it. */
function VisibilityChoice({ what, shown, onChange }: { what: string; shown: boolean; onChange: (shown: boolean) => void }) {
  const colors = useColors();
  const chosen = shown ? BACKGROUND_VISIBILITY.shown : BACKGROUND_VISIBILITY.hidden;
  return (
    <View style={{ gap: 6 }} accessibilityRole="radiogroup" accessibilityLabel={`Who sees your ${what}`}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        <Chip label={BACKGROUND_VISIBILITY.hidden.label} icon="lock-closed-outline" active={!shown} onPress={() => onChange(false)} />
        <Chip label={BACKGROUND_VISIBILITY.shown.label} icon="eye-outline" active={shown} onPress={() => onChange(true)} />
      </View>
      <Text style={{ color: colors.muted, fontSize: 13 }}>{chosen.description}</Text>
    </View>
  );
}

/** Step 6: a photo and a bio, both skippable. The photo is saved as it is picked; the bio with Continue. */
export function ProfilePhotoStep({ profile, onDone }: StepProps) {
  const colors = useColors();
  const styles = useStyles();
  const save = useSaveProfileSettings();
  const avatar = useChangeAvatar({ save: true });
  const [bio, setBio] = useState(profile.bio ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const text = bio.trim();
    if (text.length > 600) return setError("Keep your bio to 600 characters.");
    // Nothing typed and nothing there: there is nothing to save.
    if (text === (profile.bio ?? "")) return onDone();
    setBusy(true);
    setError(null);
    const failed = await save({ bio: text || null }, { alert: false });
    setBusy(false);
    if (failed === null) onDone();
    else setError(failed);
  }

  return (
    <View style={{ gap: space.lg }}>
      <View style={styles.photoRow}>
        <Avatar name={profile.full_name} url={profile.avatar_url} size={84} online={false} />
        <View style={{ flex: 1, gap: 6 }}>
          <Button title={profile.avatar_url ? "Change photo" : "Add a photo"} variant="secondary" icon="camera-outline" loading={avatar.busy} onPress={() => void avatar.change()} />
          <Text style={{ color: colors.muted, fontSize: 13 }}>A clear photo of you works best.</Text>
        </View>
      </View>
      <Field label="Bio" value={bio} onChangeText={setBio} multiline maxLength={600} placeholder="A few words about you" testID="welcome-bio" />
      {error ? <Text style={{ color: colors.red }}>{error}</Text> : null}
      <Button title="Continue" size="large" onPress={() => void submit()} loading={busy} />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  label: { fontSize: 13, fontWeight: "600", color: colors.muted },
  picked: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, height: 34, borderRadius: radius.pill, backgroundColor: colors.brandSoft },
  pickedText: { fontSize: 14, fontWeight: "700", color: colors.brand },
  results: { backgroundColor: colors.card, borderRadius: radius.lg, borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  result: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.md, paddingVertical: 10 },
  resultLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  resultCode: { fontSize: 15, fontWeight: "700", color: colors.text },
  resultTitle: { fontSize: 13, color: colors.muted },
  added: { fontSize: 13, fontWeight: "700", color: colors.brand },
  photoRow: { flexDirection: "row", alignItems: "center", gap: space.lg },
}));
