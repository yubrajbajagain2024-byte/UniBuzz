import { ownSectionNote, PROFESSOR_LABEL } from "./profile";
import { FIRST_GRADUATION_YEAR, LAST_GRADUATION_YEAR } from "./settings";
import type { ProfileVisibility } from "./types/models";

/*
 * The sign-up flow for students and professors (migration 84), beyond the screens: its steps and their order, what
 * each asks and of whom, a university's own terms, the words a suggestion is explained with, and the prompt
 * for what was skipped. Pure, so the website and the app say the same things and it is tested offline
 * (tests/onboarding.test.mjs). The reads and writes are in queries/onboarding.ts.
 *
 * The flow, in order: who you are (role), the account with its email code (account), then, signed in: your studies
 * (academic), your courses (courses), where you come from (background), your profile (profile), and last the people
 * and the organizations to follow. Only the role and the account are required; every later step can be skipped, and
 * whoever skips one is asked again later (finishProfilePrompt).
 */

// -----------------------------------------------------------------------------
// Student or professor
// -----------------------------------------------------------------------------
export const ACADEMIC_ROLES = ["student", "professor"] as const;
export type AcademicRole = (typeof ACADEMIC_ROLES)[number];

export const ACADEMIC_ROLE_OPTIONS: { value: AcademicRole; label: string; description: string }[] = [
  { value: "student", label: "Student", description: "I study here." },
  // Said at the choice: the answer is fixed once sign-up is finished, and Buzz is closed to it (migration 85).
  { value: "professor", label: "Professor", description: "I teach here. Professors use everything except Buzz, which is students' own." },
];

/** What the value names: anything but "professor" is a student (a profile from before migration 84 has none). */
export function academicRoleOf(value: unknown): AcademicRole {
  const role = typeof value === "object" && value !== null ? (value as { academic_role?: unknown }).academic_role : value;
  return role === "professor" ? "professor" : "student";
}

export function isProfessor(profile: { academic_role?: string | null } | null | undefined): boolean {
  return profile?.academic_role === "professor";
}

// -----------------------------------------------------------------------------
// The steps
// -----------------------------------------------------------------------------
/** The steps after the account exists, in order. The last two are the "to follow" screens. */
export const WELCOME_STEPS = ["academic", "courses", "background", "profile", "people", "organizations"] as const;
export type WelcomeStep = (typeof WELCOME_STEPS)[number];
/** The steps that ask something of the person (the ones a prompt can send them back to). */
export const PROFILE_STEPS = ["academic", "courses", "background", "profile"] as const;
export type ProfileStep = (typeof PROFILE_STEPS)[number];
/** The whole flow counts six steps: the role and the account come before these four. */
export const FLOW_STEP_COUNT = 6;

export function isWelcomeStep(value: unknown): value is WelcomeStep {
  return typeof value === "string" && (WELCOME_STEPS as readonly string[]).includes(value);
}

/** The step after this one, or null after the last (the flow is finished). */
export function nextWelcomeStep(step: WelcomeStep): WelcomeStep | null {
  return WELCOME_STEPS[WELCOME_STEPS.indexOf(step) + 1] ?? null;
}

/** The step before this one, or null for the first (the account cannot be gone back to). */
export function previousWelcomeStep(step: WelcomeStep): WelcomeStep | null {
  return WELCOME_STEPS[WELCOME_STEPS.indexOf(step) - 1] ?? null;
}

/** "Step 3 of 6" for the steps that ask something; null for the two "to follow" screens, which come after sign-up. */
export function flowStepNumber(step: "role" | "account" | WelcomeStep): number | null {
  if (step === "role") return 1;
  if (step === "account") return 2;
  const at = (PROFILE_STEPS as readonly string[]).indexOf(step);
  return at >= 0 ? at + 3 : null;
}

/** What each step is called and asks, by who is asked. */
export function welcomeStepCopy(step: WelcomeStep, role: AcademicRole): { title: string; body: string } {
  const professor = role === "professor";
  switch (step) {
    case "academic":
      return professor
        ? { title: "Where do you teach?", body: `Your department shows under your name and helps your students and colleagues find you. UniBuzz does not verify who teaches: your profile says "${PROFESSOR_LABEL}". Professors do not open Buzz, which is students' own, and this choice is fixed once you finish signing up.` }
        : { title: "What are you studying?", body: "Your major and class year show under your name, and are how we find your classmates." };
    case "courses":
      // The step is the profile's own "Add a class" form (the owner, 2026-12-18): the section is what opens a class's chat.
      return professor
        ? { title: "The courses you teach", body: "Add them as you would on your profile. A section puts you in that section's group chat with its students. You can add or change them later." }
        : { title: "Your courses", body: "Add the classes you're taking, as you would on your profile. Your section puts you in that class's group chat, and people in the same course can find you." };
    case "background":
      return { title: "Where are you from?", body: "Optional. We use these to suggest people and organizations to you, and you to people who share them, even while you keep them off your profile. You choose whether each one shows there." };
    case "profile":
      return { title: "Finish your profile", body: "A photo and a few words help people recognize you." };
    case "people":
      return { title: "People to follow", body: "People on your campus you may know, closest matches first." };
    case "organizations":
      return { title: "Organizations to follow", body: "Follow an organization to see its posts and events." };
  }
}

// -----------------------------------------------------------------------------
// The account: a first and a last name, and the university an email belongs to
// -----------------------------------------------------------------------------
/** "Maya" and "Torres" as the one name a profile has. */
export function fullNameOf(firstName: string, lastName: string): string {
  return `${firstName} ${lastName}`.replace(/\s+/g, " ").trim().slice(0, 80);
}

/** What sign-up keeps with the account: the database makes the profile from it (handle_new_user(), migration 84). */
export function signUpMetadata(input: { firstName: string; lastName: string; role: AcademicRole }): { full_name: string; first_name: string; last_name: string; academic_role: AcademicRole } {
  const first = input.firstName.replace(/\s+/g, " ").trim();
  const last = input.lastName.replace(/\s+/g, " ").trim();
  return { full_name: fullNameOf(first, last), first_name: first, last_name: last, academic_role: input.role };
}

/**
 * The university an email address belongs to, by its domain, so the form shows it for confirmation instead of asking
 * for it: "maya@txstate.edu" is Texas State University. Null for an address no listed university uses, or half typed.
 */
export function universityForEmail<U extends { email_domain?: string | null }>(universities: readonly U[], email: string): U | null {
  const at = email.lastIndexOf("@");
  const domain = at >= 0 ? email.slice(at + 1).trim().toLowerCase() : "";
  if (!domain || !domain.includes(".")) return null;
  return universities.find((u) => (u.email_domain ?? "").trim().toLowerCase() === domain) ?? null;
}

/** The code a confirmation email carries, as typed: digits only. Null while it cannot be one (the project's length is 6 to 10). */
export function signUpCode(typed: string): string | null {
  const code = typed.replace(/\D/g, "");
  return /^\d{6,10}$/.test(code) ? code : null;
}

export const SIGN_UP_CODE_SENT = "We sent a code to your email. Enter it here to confirm your address.";
export const SIGN_UP_CODE_AGAIN = "We sent a new code. The older one no longer works.";
/** Shown with the code field: the email also carries a link, which confirms the address the same way. */
export const SIGN_UP_CODE_HINT = "No code in the email? Open its link instead, then log in.";

// -----------------------------------------------------------------------------
// Studies: the major, the class year, the year they started
// -----------------------------------------------------------------------------
export const FIRST_START_YEAR = 1950;

/** The class years offered first: this year's class through six years on. Anything else can still be typed. */
export function classYearOptions(date: Date = new Date()): number[] {
  const year = date.getFullYear();
  return Array.from({ length: 7 }, (_, i) => year + i);
}

/** The years a student usually started in: this year back through eight years. */
export function startYearOptions(date: Date = new Date()): number[] {
  const year = date.getFullYear();
  return Array.from({ length: 9 }, (_, i) => year - i);
}

/**
 * What is wrong with the studies step as filled in, or null. Everything is optional; a year must be one the database
 * takes, and nobody graduates before they start. A professor has no class year.
 */
export function academicProblem(input: { role: AcademicRole; graduationYear: number | null; startYear: number | null }): string | null {
  const { graduationYear: grad, startYear: start } = input;
  if (input.role === "professor") return null;
  if (grad !== null && (!Number.isInteger(grad) || grad < FIRST_GRADUATION_YEAR || grad > LAST_GRADUATION_YEAR)) return `Enter a class year from ${FIRST_GRADUATION_YEAR} to ${LAST_GRADUATION_YEAR}, like 2028.`;
  if (start !== null && (!Number.isInteger(start) || start < FIRST_START_YEAR || start > LAST_GRADUATION_YEAR)) return "Enter the year you started, like 2024.";
  if (grad !== null && start !== null && start > grad) return "The year you started can't be after your class year.";
  return null;
}

/** Majors offered while typing, so most people pick the same words for the same major. Free text is still taken. */
export const COMMON_MAJORS: readonly string[] = [
  "Accounting", "Advertising", "Agriculture", "Animal Science", "Anthropology", "Applied Mathematics", "Architecture", "Art", "Art History",
  "Athletic Training", "Biochemistry", "Biology", "Business Administration", "Chemistry", "Civil Engineering", "Communication Design",
  "Communication Studies", "Computer Information Systems", "Computer Science", "Construction Science and Management", "Criminal Justice",
  "Dance", "Digital Media Innovation", "Economics", "Education", "Electrical Engineering", "Electronic Media", "English",
  "Exercise and Sports Science", "Fashion Merchandising", "Finance", "Geography", "Health Sciences", "History", "Industrial Engineering",
  "Interdisciplinary Studies", "Interior Design", "International Studies", "Journalism", "Kinesiology", "Management", "Manufacturing Engineering",
  "Marketing", "Mass Communication", "Mathematics", "Mechanical Engineering", "Microbiology", "Music", "Nursing", "Nutrition and Foods",
  "Philosophy", "Physics", "Political Science", "Psychology", "Public Administration", "Public Health", "Public Relations", "Radiation Therapy",
  "Recreation Administration", "Respiratory Care", "Social Work", "Sociology", "Spanish", "Theatre", "Undeclared", "Wildlife Biology",
];

/**
 * The majors matching what was typed: those that start with it first, then those where a later word does. Nothing for
 * an empty box, and nothing once what was typed is exactly one of them (there is nothing left to pick).
 */
export function matchMajors(typed: string, limit: number = 6): string[] {
  const q = typed.replace(/\s+/g, " ").trim().toLowerCase();
  if (!q) return [];
  if (COMMON_MAJORS.some((m) => m.toLowerCase() === q)) return [];
  const starts = COMMON_MAJORS.filter((m) => m.toLowerCase().startsWith(q));
  const inside = COMMON_MAJORS.filter((m) => !m.toLowerCase().startsWith(q) && m.toLowerCase().split(" ").some((w) => w.startsWith(q)));
  return [...starts, ...inside].slice(0, limit);
}

// -----------------------------------------------------------------------------
// Terms a course is picked for
// -----------------------------------------------------------------------------
/** Which terms a university has (universities.term_system): Fall, Spring and Summer, or the trimester's with Winter. */
export type TermSystem = "semester" | "trimester";

export function termSystemOf(value: unknown): TermSystem {
  return value === "trimester" ? "trimester" : "semester";
}

const SEMESTER_SEASONS = ["Spring", "Summer", "Fall"] as const;
const TRIMESTER_SEASONS = ["Winter", "Spring", "Summer", "Fall"] as const;

/**
 * The term a date falls in. A semester school: January to May is Spring, June and July Summer, August to December
 * Fall (currentTerm in profile.ts, which the database's term_end() follows). A trimester school: January to March is
 * Winter, April to June Spring, July and August Summer, September to December Fall.
 */
export function currentTermFor(system: TermSystem, date: Date = new Date()): string {
  const month = date.getMonth();
  const year = date.getFullYear();
  if (system === "trimester") return `${month <= 2 ? "Winter" : month <= 5 ? "Spring" : month <= 7 ? "Summer" : "Fall"} ${year}`;
  return `${month <= 4 ? "Spring" : month <= 6 ? "Summer" : "Fall"} ${year}`;
}

/** The term after this one in a university's own calendar; a term it does not have is returned unchanged. */
export function nextTermFor(system: TermSystem, term: string): string {
  const seasons: readonly string[] = system === "trimester" ? TRIMESTER_SEASONS : SEMESTER_SEASONS;
  const m = /^(Spring|Summer|Fall|Winter) (\d{4})$/.exec(term);
  if (!m) return term;
  const at = seasons.indexOf(m[1]!);
  if (at < 0) return term;
  return at === seasons.length - 1 ? `${seasons[0]} ${Number(m[2]) + 1}` : `${seasons[at + 1]} ${m[2]}`;
}

/**
 * The terms a course is picked for: this term, the next, and on until each of the university's terms is offered once
 * (three for a semester school, four for a trimester school), in time order. The first is the default.
 */
export function courseTerms(system: TermSystem, date: Date = new Date()): string[] {
  const count = system === "trimester" ? TRIMESTER_SEASONS.length : SEMESTER_SEASONS.length;
  const terms = [currentTermFor(system, date)];
  while (terms.length < count) terms.push(nextTermFor(system, terms[terms.length - 1]!));
  return terms;
}

/** How a term reads in the picker: "Fall 2026 · this term", "Spring 2027 · next term", then the term alone. */
export function courseTermLabel(term: string, terms: readonly string[]): string {
  const at = terms.indexOf(term);
  return at === 0 ? `${term} · this term` : at === 1 ? `${term} · next term` : term;
}

/**
 * Who sees what the course step takes, said under its form: the Classes tab's own line, and that the section, times and
 * room go with it. (The step said "your schedule stays yours" while it took a course code alone.)
 */
export function signupClassesNote(visibility: ProfileVisibility): string {
  return `${ownSectionNote("classes", visibility)}, with the section, times and room you add. You can change that on your profile's Classes tab.`;
}

/** A catalog course's title as a class keeps it (profile_classes takes 80 characters). */
export function classTitleFromCatalog(title: string): string {
  const t = title.replace(/\s+/g, " ").trim();
  return t.length <= 80 ? t : `${t.slice(0, 79).trimEnd()}…`;
}

// -----------------------------------------------------------------------------
// Hometown and high school: personal
// -----------------------------------------------------------------------------
/** The person's own hometown and high school, with whether each shows on their profile (false: suggestions only). */
export type Background = { highSchool: string | null; hometown: string | null; highSchoolVisible: boolean; hometownVisible: boolean };
export const NO_BACKGROUND: Background = { highSchool: null, hometown: null, highSchoolVisible: false, hometownVisible: false };
/** What a profile shows of someone's background: only what they chose to show. */
export type ShownBackground = { highSchool: string | null; hometown: string | null };

/** The two choices for each field, in the words of the switch. Suggestions only is the default. */
export const BACKGROUND_VISIBILITY = {
  hidden: { label: "Suggestions only", description: "Not shown on your profile or named to anyone. We still use it to suggest people and organizations to you, and you to people who share it." },
  shown: { label: "Show on my profile", description: "Shown on your profile, and named when you are suggested to someone who shares it." },
} as const;

export const BACKGROUND_MAX = 120;

/** Why a hometown or a high school would be refused, or null (blank is fine: both are optional). */
export function backgroundProblem(field: "hometown" | "highSchool", value: string): string | null {
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return null;
  if (text.length < 2 || text.length > BACKGROUND_MAX) return field === "hometown" ? `Enter your hometown, like Austin, TX, up to ${BACKGROUND_MAX} characters.` : `Enter your high school's name, up to ${BACKGROUND_MAX} characters.`;
  return null;
}

/** What other people see of a person's own background: the fields switched on. Their own profile shows the same. */
export function shownBackgroundOf(own: Background): ShownBackground {
  return { highSchool: own.highSchoolVisible ? own.highSchool : null, hometown: own.hometownVisible ? own.hometown : null };
}

/** The line a profile shows for what its owner chose to show: "From Austin, TX · Westlake High School". Null for none. */
export function backgroundLine(shown: ShownBackground | null | undefined): string | null {
  const parts = [shown?.hometown ? `From ${shown.hometown}` : null, shown?.highSchool ?? null].filter((p): p is string => Boolean(p));
  return parts.length ? parts.join(" · ") : null;
}

// -----------------------------------------------------------------------------
// What was skipped
// -----------------------------------------------------------------------------
/** The caller's flow: finished or not, and the steps left empty, in order (onboarding_state()). */
export type OnboardingState = { onboarded: boolean; academicRole: AcademicRole; missing: ProfileStep[] };
/** What a database from before migration 84 answers: nothing to finish, nothing to ask for. */
export const ONBOARDING_DONE: OnboardingState = { onboarded: true, academicRole: "student", missing: [] };

export function parseOnboardingState(value: unknown): OnboardingState {
  if (typeof value !== "object" || value === null) return ONBOARDING_DONE;
  const v = value as { onboarded?: unknown; academic_role?: unknown; missing?: unknown };
  const missing = Array.isArray(v.missing) ? PROFILE_STEPS.filter((s) => (v.missing as unknown[]).includes(s)) : [];
  return { onboarded: v.onboarded !== false, academicRole: academicRoleOf(v.academic_role), missing };
}

const MISSING_WORDS: Record<ProfileStep, { student: string; professor: string }> = {
  academic: { student: "your major and class year", professor: "your department" },
  courses: { student: "your courses", professor: "the courses you teach" },
  background: { student: "your hometown or high school", professor: "your hometown or high school" },
  profile: { student: "a bio and a photo", professor: "a bio and a photo" },
};

function listOf(words: string[]): string {
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** The person's own profile, as far as the caller has it: the two steps that hold two things each are read from it. */
export type ProfileParts = { program?: string | null; graduation_year?: number | null; bio?: string | null; avatar_url?: string | null };

/**
 * A step's words. A step with two parts (a student's major and class year; the bio and the photo) is empty while
 * either is: when the caller has the profile, only the part that is in fact empty is asked for, so someone who wrote
 * a bio is not asked for one.
 */
function missingWords(step: ProfileStep, role: AcademicRole, have: ProfileParts | null | undefined): string {
  const filled = (v: string | null | undefined) => typeof v === "string" && v.trim() !== "";
  if (have && step === "profile") {
    const bio = filled(have.bio);
    if (bio !== filled(have.avatar_url)) return bio ? "a photo" : "a bio";
  }
  if (have && step === "academic" && role === "student") {
    const major = filled(have.program);
    if (major !== (have.graduation_year != null)) return major ? "your class year" : "your major";
  }
  return MISSING_WORDS[step][role];
}

/**
 * The "finish your profile" prompt for someone who skipped a step: what is still empty and the step to open first.
 * Null while the flow itself is still open (they are sent to it instead) and once nothing is missing. `have` is the
 * person's own profile when the caller holds it (missingWords).
 */
export function finishProfilePrompt(state: OnboardingState, have?: ProfileParts | null): { title: string; body: string; step: ProfileStep } | null {
  if (!state.onboarded || state.missing.length === 0) return null;
  const words = state.missing.map((s) => missingWords(s, state.academicRole, have));
  return { title: "Finish your profile", body: `Add ${listOf(words)} so people on your campus can find you.`, step: state.missing[0]! };
}

// -----------------------------------------------------------------------------
// Why someone is suggested
// -----------------------------------------------------------------------------
/** A person people_to_follow() suggests, with what the caller shares with them as far as the caller may see it. */
export type FollowSuggestion = {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  username: string;
  academicRole: AcademicRole;
  program: string | null;
  graduationYear: number | null;
  sameClass: boolean;
  sameMajor: boolean;
  /**
   * How many courses the two share in terms that have not ended, and their codes: both only when the caller may open
   * that person's Classes (migration 86), otherwise 0 and none, though the courses still rank the person.
   */
  sharedCourses: number;
  courseCodes: string[];
  sameHighSchool: boolean;
  highSchool: string | null;
  sameHometown: boolean;
  hometown: string | null;
};

/**
 * The shared courses, by name. A number without the names is what a database from before migration 86 returned for
 * Classes kept to "Friends": the names were hidden, so the number is not said either.
 */
function sharedCoursesWords(s: FollowSuggestion): string | null {
  if (s.sharedCourses <= 0 || s.courseCodes.length === 0) return null;
  const named = s.courseCodes.slice(0, 2).join(", ");
  const more = s.courseCodes.length > 2 ? ` +${s.courseCodes.length - 2}` : "";
  return s.academicRole === "professor" ? `Teaches ${named}${more}` : `${named}${more}`;
}

/**
 * Why someone is suggested, in the order they are ranked by: "Class of 2028 · Computer Science", "CS 3358, MATH 2471",
 * "Westlake High School", "From Austin, TX". A professor is said to be one, in PROFESSOR_LABEL's words. Someone who shares nothing the caller may
 * see is on the caller's campus, and the line says that (never a guess at what stayed hidden).
 */
export function followReason(s: FollowSuggestion, universityName?: string | null): string {
  const parts = [
    s.academicRole === "professor" ? PROFESSOR_LABEL : null,
    s.sameClass && s.graduationYear ? `Class of ${s.graduationYear}` : null,
    s.sameMajor && s.program?.trim() ? s.program.trim() : null,
    sharedCoursesWords(s),
    s.sameHighSchool && s.highSchool ? s.highSchool : null,
    s.sameHometown && s.hometown ? `From ${s.hometown}` : null,
  ].filter((p): p is string => Boolean(p));
  const campus = universityName?.trim() || "";
  if (parts.length === 0) return campus ? `At ${campus}` : "On your campus";
  if (parts.length === 1 && s.academicRole === "professor") return campus ? `${PROFESSOR_LABEL} at ${campus}` : `${PROFESSOR_LABEL} on your campus`;
  return parts.join(" · ");
}

/** An organization organizations_to_follow() suggests. `reason`: what of the caller's it matched, or null for the rest of the campus. */
export type OrganizationSuggestion = {
  id: string;
  name: string;
  kind: string;
  description: string | null;
  avatarUrl: string | null;
  verified: boolean;
  followerCount: number;
  reason: "major" | "class" | "hometown" | "high_school" | null;
};

/** Why an organization is suggested, from what the person told us about themselves. */
export function organizationReason(o: Pick<OrganizationSuggestion, "reason" | "verified">, me: { program?: string | null; graduationYear?: number | null; academicRole?: AcademicRole }, universityName?: string | null): string {
  switch (o.reason) {
    case "major": {
      const field = me.program?.trim();
      if (me.academicRole === "professor") return field ? `Your department: ${field}` : "Matches your department";
      return field ? `Matches your major: ${field}` : "Matches your major";
    }
    case "class":
      return me.graduationYear ? `For the Class of ${me.graduationYear}` : "For your class";
    case "hometown":
      return "Matches your hometown";
    case "high_school":
      return "Matches your high school";
    default: {
      const campus = universityName?.trim();
      return campus ? `${o.verified ? "Verified at" : "At"} ${campus}` : o.verified ? "Verified on your campus" : "On your campus";
    }
  }
}
