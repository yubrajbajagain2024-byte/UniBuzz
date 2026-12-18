import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import {
  academicProblem,
  BACKGROUND_VISIBILITY,
  backgroundProblem,
  CLASS_CHAT_EXPIRY_NOTICE,
  classYearOptions,
  getMyBackground,
  listProfileClasses,
  matchMajors,
  saveBackground,
  searchCourseCatalog,
  sectionVisibilityOf,
  signupClassesNote,
  startYearOptions,
  type AcademicRole,
  type CatalogCourse,
  type ClassPrefill,
  type ProfileClass,
  type ProfileWithUniversity,
} from "@apartment-book/shared";
import { Avatar } from "@/components/avatar";
import { Icon } from "@/components/icon";
import { ClassesSection } from "@/components/profile/classes-section";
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
 * Step 4: courses. The same "Add a class" form as the profile's Classes tab, the very component (the owner,
 * 2026-12-18): subject, course number and section, the days and times it meets, the room, a name and the semester,
 * then the classes added so far, each with its Edit and Delete on a hold. The section is what puts the person in that
 * section's group chat (the database does it as the class is saved), so a student is told here, in the owner's words,
 * that those chats end with the semester. A university whose catalog is loaded (none is yet) also gets its search above
 * the form, where a course picked fills in the subject, number and name.
 */
export function CoursesStep({ profile, role, onDone }: StepProps) {
  const colors = useColors();
  const styles = useStyles();
  const [classes, setClasses] = useState<ProfileClass[] | null>(null);
  const [hasCatalog, setHasCatalog] = useState(false);
  const userId = profile.id;
  const professor = role === "professor";

  useEffect(() => {
    let live = true;
    // An empty search lists the catalog's start: nothing back means the university has no catalog yet.
    void Promise.all([listProfileClasses(supabase, userId).catch(() => [] as ProfileClass[]), searchCourseCatalog(supabase, "", 1).catch(() => [] as CatalogCourse[])]).then(([mine, catalog]) => {
      if (!live) return;
      setClasses(mine);
      setHasCatalog(catalog.length > 0);
    });
    return () => {
      live = false;
    };
  }, [userId]);

  if (classes === null) return <ActivityIndicator color={colors.brand} style={{ paddingVertical: space.xl }} />;
  return (
    <View style={{ gap: space.lg }}>
      {/* The notice speaks of classmates: a professor, whose section also puts them in its chat, is told so by the step's own words. */}
      {professor ? null : (
        <View style={styles.notice} testID="welcome-class-chats">
          <Icon name="chatbubbles-outline" size={18} color={colors.brand} />
          <Text style={styles.noticeText}>{CLASS_CHAT_EXPIRY_NOTICE}</Text>
        </View>
      )}
      <ClassesSection
        own
        flush
        userId={userId}
        classes={classes}
        onChange={(change) => setClasses((list) => change(list ?? []))}
        // Nothing added yet: the form is what the step is for. With classes there, it waits behind "Add class" as on the profile.
        startOpen={classes.length === 0}
        finder={hasCatalog ? (professor ? ProfessorCourseFinder : StudentCourseFinder) : undefined}
      />
      <Text style={styles.sees}>{signupClassesNote(sectionVisibilityOf(profile, "classes"))}</Text>
      <Button title="Continue" size="large" onPress={onDone} />
    </View>
  );
}

/** The finder as the section mounts it: one per wording, so neither is made anew while the step draws. */
function StudentCourseFinder({ onPick }: { onPick: (course: ClassPrefill) => void }) {
  return <CourseFinder professor={false} onPick={onPick} />;
}
function ProfessorCourseFinder({ onPick }: { onPick: (course: ClassPrefill) => void }) {
  return <CourseFinder professor onPick={onPick} />;
}

/**
 * The university's catalog, searched by code or name, above the class form: a course picked fills in the form's
 * subject, number and name, so the same course reads the same on every profile. The section, the days and the room
 * are never the catalog's to say. Matches show once something is typed, so the form stays in sight.
 */
function CourseFinder({ professor, onPick }: { professor: boolean; onPick: (course: ClassPrefill) => void }) {
  const colors = useColors();
  const styles = useStyles();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CatalogCourse[] | null>(null);
  const [searching, setSearching] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Only the answer to the newest search is shown: an older one arriving late is dropped.
  const asked = useRef(0);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  function search(next: string) {
    setQuery(next);
    if (timer.current) clearTimeout(timer.current);
    const mine = ++asked.current;
    if (!next.trim()) {
      setResults(null);
      setSearching(false);
      return;
    }
    timer.current = setTimeout(() => {
      setSearching(true);
      searchCourseCatalog(supabase, next, 8)
        .catch(() => [] as CatalogCourse[])
        .then((found) => {
          if (mine !== asked.current) return;
          setResults(found);
          setSearching(false);
        });
    }, SEARCH_DELAY_MS);
  }

  function choose(course: CatalogCourse) {
    // The search is done with: the form, filled in, is what comes next.
    asked.current += 1;
    setQuery("");
    setResults(null);
    setSearching(false);
    onPick({ code: course.code, title: course.title });
  }

  return (
    <View style={{ gap: space.sm }}>
      <Field
        label={professor ? "Find a course you teach" : "Find a course"}
        value={query}
        onChangeText={search}
        autoCapitalize="characters"
        autoCorrect={false}
        placeholder="CS 3358 or Data Structures"
        hint="Pick one to fill in its subject, number and name, then add your section."
        testID="welcome-course-search"
      />
      {searching ? <ActivityIndicator color={colors.brand} /> : null}
      {results === null ? null : results.length > 0 ? (
        <View style={styles.results} testID="welcome-course-results">
          {results.map((course, i) => (
            <View key={course.id} style={[styles.result, i > 0 && styles.resultLine]}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.resultCode}>{course.code}</Text>
                <Text style={styles.resultTitle} numberOfLines={1}>
                  {course.title}
                </Text>
              </View>
              <Button title="Choose" size="compact" variant="secondary" onPress={() => choose(course)} accessibilityLabel={`Choose ${course.code}`} />
            </View>
          ))}
        </View>
      ) : (
        <Text style={{ color: colors.muted }}>No course matches that. Type its subject and number below instead.</Text>
      )}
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
  // The class chats' notice above the course step's form, and the line under it on who sees the classes.
  notice: { flexDirection: "row", alignItems: "flex-start", gap: space.sm, padding: space.md, borderRadius: radius.md, borderCurve: "continuous", backgroundColor: colors.brandSoft },
  noticeText: { flex: 1, fontSize: 14, lineHeight: 20, color: colors.text },
  sees: { fontSize: 13, color: colors.muted },
  results: { backgroundColor: colors.card, borderRadius: radius.lg, borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  result: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.md, paddingVertical: 10 },
  resultLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  resultCode: { fontSize: 15, fontWeight: "700", color: colors.text },
  resultTitle: { fontSize: 13, color: colors.muted },
  photoRow: { flexDirection: "row", alignItems: "center", gap: space.lg },
}));
