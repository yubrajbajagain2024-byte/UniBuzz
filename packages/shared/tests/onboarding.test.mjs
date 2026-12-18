// Unit tests for the sign-up flow (migration 84): its steps, the account step's form, the terms a course is picked
// for, the background's rules, the prompt for what was skipped, and the words a suggestion is explained with.
// Run: npm run test:shared
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

// The modules import each other without an extension (the apps' bundlers resolve it): the same for Node here.
register(
  `data:text/javascript,${encodeURIComponent(`
    export async function resolve(specifier, context, next) {
      const relative = specifier.startsWith("./") || specifier.startsWith("../");
      const bare = !/\\.[cm]?[jt]sx?$/.test(specifier);
      if (relative && bare && context.parentURL?.includes("/packages/shared/src/")) {
        try { return await next(specifier + ".ts", context); } catch { return next(specifier + "/index.ts", context); }
      }
      return next(specifier, context);
    }
  `)}`,
  import.meta.url,
);

const load = () => import("../src/onboarding.ts");

test("the steps: their order, where each leads, and how the flow counts them", async () => {
  const { WELCOME_STEPS, nextWelcomeStep, previousWelcomeStep, flowStepNumber, isWelcomeStep, FLOW_STEP_COUNT } = await load();
  assert.deepEqual([...WELCOME_STEPS], ["academic", "courses", "background", "profile", "people", "organizations"]);
  assert.equal(nextWelcomeStep("academic"), "courses");
  assert.equal(nextWelcomeStep("profile"), "people");
  assert.equal(nextWelcomeStep("organizations"), null);
  assert.equal(previousWelcomeStep("academic"), null);
  assert.equal(previousWelcomeStep("people"), "profile");
  assert.deepEqual(["role", "account", "academic", "courses", "background", "profile"].map(flowStepNumber), [1, 2, 3, 4, 5, 6]);
  assert.equal(FLOW_STEP_COUNT, 6);
  assert.equal(flowStepNumber("people"), null);
  assert.equal(isWelcomeStep("courses"), true);
  assert.equal(isWelcomeStep("account"), false);
  assert.equal(isWelcomeStep(undefined), false);
});

test("student or professor: anything but professor is a student, and each step is worded for who is asked", async () => {
  const { academicRoleOf, isProfessor, welcomeStepCopy } = await load();
  assert.equal(academicRoleOf("professor"), "professor");
  assert.equal(academicRoleOf({ academic_role: "professor" }), "professor");
  assert.equal(academicRoleOf(undefined), "student");
  assert.equal(academicRoleOf({}), "student");
  assert.equal(academicRoleOf("dean"), "student");
  assert.equal(isProfessor({ academic_role: "professor" }), true);
  assert.equal(isProfessor(null), false);
  assert.match(welcomeStepCopy("academic", "student").title, /studying/);
  assert.match(welcomeStepCopy("academic", "professor").title, /teach/);
  assert.match(welcomeStepCopy("courses", "professor").title, /teach/);
  assert.match(welcomeStepCopy("background", "student").body, /Optional/);
});

test("the course step is the profile's class form: its words name the section's chat, and nothing promises a private schedule", async () => {
  const { welcomeStepCopy, signupClassesNote } = await load();
  const { CLASS_CHAT_EXPIRY_NOTICE } = await import("../src/profile.ts");
  const student = welcomeStepCopy("courses", "student");
  assert.equal(student.title, "Your courses");
  assert.match(student.body, /as you would on your profile/);
  assert.match(student.body, /section puts you in that class's group chat/);
  // The step takes days, times and a room now: the old promise would be false.
  for (const role of ["student", "professor"]) assert.doesNotMatch(welcomeStepCopy("courses", role).body, /schedule stays yours|catalog/);
  assert.match(welcomeStepCopy("courses", "professor").body, /section's group chat with its students/);
  // The notice, word for word as the owner gave it.
  assert.equal(CLASS_CHAT_EXPIRY_NOTICE, "Class group chats automatically expire at the end of the semester, so connect with your classmates and make friends before the semester ends!");
  // Who sees what the form takes, by the Classes tab's own setting.
  assert.equal(signupClassesNote("friends"), "Your friends can see your classes, with the section, times and room you add. You can change that on your profile's Classes tab.");
  assert.match(signupClassesNote("public"), /^Everyone can see your classes, /);
  assert.match(signupClassesNote("private"), /^Only you can see your classes, /);
});

test("a professor is told about Buzz where the choice is made and where it can still be changed", async () => {
  const { ACADEMIC_ROLE_OPTIONS, welcomeStepCopy } = await load();
  const option = (value) => ACADEMIC_ROLE_OPTIONS.find((o) => o.value === value);
  // At sign-up's first step, on the choice itself; a student's choice says nothing of it.
  assert.match(option("professor").description, /^I teach here\./);
  assert.match(option("professor").description, /except Buzz/);
  assert.doesNotMatch(option("student").description, /Buzz/);
  // At the step that follows, where the answer can still be switched: no Buzz, and fixed once sign-up is finished.
  const body = welcomeStepCopy("academic", "professor").body;
  assert.match(body, /Professors do not open Buzz/);
  assert.match(body, /fixed once you finish signing up/);
  assert.match(body, /does not verify who teaches/);
  assert.doesNotMatch(welcomeStepCopy("academic", "student").body, /Buzz/);
});

test("the account: a first and last name make the name, and the email's domain names the university", async () => {
  const { fullNameOf, signUpMetadata, universityForEmail, signUpCode } = await load();
  assert.equal(fullNameOf("  Maya ", " Torres "), "Maya Torres");
  assert.deepEqual(signUpMetadata({ firstName: " Grace ", lastName: "Hopper", role: "professor" }), { full_name: "Grace Hopper", first_name: "Grace", last_name: "Hopper", academic_role: "professor" });
  const universities = [{ name: "Texas State University", email_domain: "txstate.edu" }, { name: "Closed University", email_domain: null }];
  assert.equal(universityForEmail(universities, "maya@txstate.edu")?.name, "Texas State University");
  assert.equal(universityForEmail(universities, " Maya@TXSTATE.EDU ")?.name, "Texas State University");
  assert.equal(universityForEmail(universities, "maya@gmail.com"), null);
  assert.equal(universityForEmail(universities, "maya@txstate"), null);
  assert.equal(universityForEmail(universities, "maya"), null);
  assert.equal(signUpCode(" 123 456 "), "123456");
  assert.equal(signUpCode("12345678"), "12345678");
  assert.equal(signUpCode("12345"), null);
  assert.equal(signUpCode("abcdef"), null);
});

test("studies: the years offered, the rule between them, and majors to pick while typing", async () => {
  const { classYearOptions, startYearOptions, academicProblem, matchMajors } = await load();
  const now = new Date(2026, 11, 17);
  assert.deepEqual(classYearOptions(now), [2026, 2027, 2028, 2029, 2030, 2031, 2032]);
  assert.equal(startYearOptions(now)[0], 2026);
  assert.equal(startYearOptions(now).at(-1), 2018);
  assert.equal(academicProblem({ role: "student", graduationYear: 2028, startYear: 2024 }), null);
  assert.equal(academicProblem({ role: "student", graduationYear: null, startYear: null }), null);
  assert.match(academicProblem({ role: "student", graduationYear: 2028, startYear: 2029 }), /can't be after/);
  assert.match(academicProblem({ role: "student", graduationYear: 1800, startYear: null }), /class year/);
  assert.match(academicProblem({ role: "student", graduationYear: null, startYear: 1200 }), /year you started/);
  assert.equal(academicProblem({ role: "professor", graduationYear: 1800, startYear: 9999 }), null);
  assert.deepEqual(matchMajors("comp"), ["Computer Information Systems", "Computer Science"]);
  assert.equal(matchMajors("sci").includes("Computer Science"), true);
  assert.deepEqual(matchMajors(""), []);
  assert.deepEqual(matchMajors("computer science"), []);
  assert.equal(matchMajors("a", 3).length, 3);
});

test("terms: a semester school offers Fall, Spring and Summer; a trimester school its four, from the term the date is in", async () => {
  const { currentTermFor, nextTermFor, courseTerms, courseTermLabel, termSystemOf, classTitleFromCatalog } = await load();
  const { currentTerm } = await import("../src/profile.ts");
  assert.equal(termSystemOf("trimester"), "trimester");
  assert.equal(termSystemOf(undefined), "semester");
  for (const date of [new Date(2026, 0, 10), new Date(2026, 5, 1), new Date(2026, 7, 1), new Date(2026, 11, 31)]) assert.equal(currentTermFor("semester", date), currentTerm(date));
  assert.deepEqual(courseTerms("semester", new Date(2026, 11, 17)), ["Fall 2026", "Spring 2027", "Summer 2027"]);
  assert.deepEqual(courseTerms("semester", new Date(2027, 2, 1)), ["Spring 2027", "Summer 2027", "Fall 2027"]);
  assert.equal(currentTermFor("trimester", new Date(2027, 0, 15)), "Winter 2027");
  assert.equal(currentTermFor("trimester", new Date(2027, 3, 1)), "Spring 2027");
  assert.equal(currentTermFor("trimester", new Date(2027, 6, 1)), "Summer 2027");
  assert.equal(currentTermFor("trimester", new Date(2026, 8, 1)), "Fall 2026");
  assert.deepEqual(courseTerms("trimester", new Date(2026, 11, 17)), ["Fall 2026", "Winter 2027", "Spring 2027", "Summer 2027"]);
  assert.equal(nextTermFor("semester", "Fall 2026"), "Spring 2027");
  assert.equal(nextTermFor("semester", "Winter 2026"), "Winter 2026");
  assert.equal(nextTermFor("trimester", "Winter 2027"), "Spring 2027");
  const terms = courseTerms("semester", new Date(2026, 11, 17));
  assert.equal(courseTermLabel("Fall 2026", terms), "Fall 2026 · this term");
  assert.equal(courseTermLabel("Spring 2027", terms), "Spring 2027 · next term");
  assert.equal(courseTermLabel("Summer 2027", terms), "Summer 2027");
  assert.equal(classTitleFromCatalog("  Data   Structures "), "Data Structures");
  assert.equal(classTitleFromCatalog("x".repeat(120)).length, 80);
});

test("every term offered is one the database's classes table takes", async () => {
  const { courseTerms } = await load();
  for (const system of ["semester", "trimester"]) for (let month = 0; month < 12; month++) for (const term of courseTerms(system, new Date(2027, month, 15))) assert.match(term, /^(Spring|Summer|Fall|Winter) [0-9]{4}$/);
});

test("background: both optional, checked like the database checks them, and shown only as chosen", async () => {
  const { backgroundProblem, backgroundLine, shownBackgroundOf, NO_BACKGROUND, BACKGROUND_VISIBILITY } = await load();
  assert.equal(backgroundProblem("hometown", "  "), null);
  assert.equal(backgroundProblem("hometown", "Austin, TX"), null);
  assert.match(backgroundProblem("hometown", "A"), /hometown/);
  assert.match(backgroundProblem("highSchool", "x".repeat(121)), /high school/);
  assert.equal(NO_BACKGROUND.hometownVisible, false);
  assert.equal(NO_BACKGROUND.highSchoolVisible, false);
  assert.match(BACKGROUND_VISIBILITY.hidden.description, /Not shown on your profile/);
  assert.equal(backgroundLine({ hometown: "Austin, TX", highSchool: "Westlake High School" }), "From Austin, TX · Westlake High School");
  assert.equal(backgroundLine({ hometown: null, highSchool: "Westlake High School" }), "Westlake High School");
  assert.equal(backgroundLine({ hometown: null, highSchool: null }), null);
  assert.equal(backgroundLine(null), null);
  // Your own profile shows what other people see: a field kept to suggestions is not on it.
  const own = { hometown: "Austin, TX", highSchool: "Westlake High School", hometownVisible: false, highSchoolVisible: true };
  assert.deepEqual(shownBackgroundOf(own), { hometown: null, highSchool: "Westlake High School" });
  assert.equal(backgroundLine(shownBackgroundOf(NO_BACKGROUND)), null);
  assert.equal(backgroundLine(shownBackgroundOf({ ...own, highSchoolVisible: false })), null);
});

test("what was skipped: the prompt names it in the person's own terms and opens the first empty step", async () => {
  const { parseOnboardingState, finishProfilePrompt, ONBOARDING_DONE } = await load();
  assert.deepEqual(parseOnboardingState(null), ONBOARDING_DONE);
  assert.deepEqual(parseOnboardingState({ onboarded: true, academic_role: "student", missing: ["profile", "courses", "nonsense"] }), { onboarded: true, academicRole: "student", missing: ["courses", "profile"] });
  assert.equal(finishProfilePrompt(ONBOARDING_DONE), null);
  assert.equal(finishProfilePrompt({ onboarded: false, academicRole: "student", missing: ["academic"] }), null);
  const student = finishProfilePrompt({ onboarded: true, academicRole: "student", missing: ["academic", "courses", "profile"] });
  assert.equal(student.step, "academic");
  assert.equal(student.body, "Add your major and class year, your courses and a bio and a photo so people on your campus can find you.");
  const professor = finishProfilePrompt({ onboarded: true, academicRole: "professor", missing: ["courses"] });
  assert.equal(professor.step, "courses");
  assert.equal(professor.body, "Add the courses you teach so people on your campus can find you.");
  // With the person's own profile in hand, a step that is half filled in is asked for by its empty half alone.
  const half = { onboarded: true, academicRole: "student", missing: ["academic", "profile"] };
  assert.equal(finishProfilePrompt(half, { program: "Biology", graduation_year: null, bio: "Hello.", avatar_url: null }).body, "Add your class year and a photo so people on your campus can find you.");
  assert.equal(finishProfilePrompt(half, { program: " ", graduation_year: 2030, bio: null, avatar_url: "https://example.org/a.jpg" }).body, "Add your major and a bio so people on your campus can find you.");
  assert.equal(finishProfilePrompt(half, { program: null, graduation_year: null, bio: "", avatar_url: null }).body, "Add your major and class year and a bio and a photo so people on your campus can find you.");
  assert.equal(finishProfilePrompt({ ...half, academicRole: "professor" }, { program: null, bio: "Hello.", avatar_url: null }).body, "Add your department and a photo so people on your campus can find you.");
});

test("why someone is suggested: in rank order, a professor named, and never a guess at what stayed hidden", async () => {
  const { followReason } = await load();
  const person = (over = {}) => ({ id: "1", fullName: "A", avatarUrl: null, username: "a", academicRole: "student", program: "Computer Science", graduationYear: 2028, sameClass: false, sameMajor: false, sharedCourses: 0, courseCodes: [], sameHighSchool: false, highSchool: null, sameHometown: false, hometown: null, ...over });
  assert.equal(followReason(person({ sameClass: true, sameMajor: true })), "Class of 2028 · Computer Science");
  assert.equal(followReason(person({ sameClass: true })), "Class of 2028");
  assert.equal(followReason(person({ sharedCourses: 2, courseCodes: ["CS 3358", "MATH 2471"] })), "CS 3358, MATH 2471");
  assert.equal(followReason(person({ sharedCourses: 3, courseCodes: ["CS 3358", "MATH 2471", "PHYS 1430"] })), "CS 3358, MATH 2471 +1");
  // A number without the names is what an older database returned for Classes kept to "Friends" (before migration
  // 86): the owner did not show the courses, so the line says nothing of them, not even how many.
  assert.equal(followReason(person({ sharedCourses: 1 }), "Texas State University"), "At Texas State University");
  assert.equal(followReason(person({ sharedCourses: 2 })), "On your campus");
  assert.equal(followReason(person({ sameHighSchool: true, highSchool: "Westlake High School", sameHometown: true, hometown: "Austin, TX" })), "Westlake High School · From Austin, TX");
  assert.equal(followReason(person({ sameMajor: true, sharedCourses: 1, sameHometown: true, hometown: "Austin, TX" })), "Computer Science · From Austin, TX");
  assert.equal(followReason(person({ sameMajor: true, sharedCourses: 1, courseCodes: ["CS 3358"], sameHometown: true, hometown: "Austin, TX" })), "Computer Science · CS 3358 · From Austin, TX");
  // Nothing the caller may see: the campus, whatever the row was ranked by.
  assert.equal(followReason(person(), "Texas State University"), "At Texas State University");
  assert.equal(followReason(person()), "On your campus");
  assert.equal(followReason(person({ sameHighSchool: true, highSchool: null }), "Texas State University"), "At Texas State University");
  assert.equal(followReason(person({ academicRole: "professor", sameMajor: true })), "Professor (self-reported) · Computer Science");
  assert.equal(followReason(person({ academicRole: "professor", sharedCourses: 1, courseCodes: ["CS 3358"] })), "Professor (self-reported) · Teaches CS 3358");
  assert.equal(followReason(person({ academicRole: "professor", sharedCourses: 2 }), "Texas State University"), "Professor (self-reported) at Texas State University");
  assert.equal(followReason(person({ academicRole: "professor" }), "Texas State University"), "Professor (self-reported) at Texas State University");
});

test("why an organization is suggested", async () => {
  const { organizationReason } = await load();
  assert.equal(organizationReason({ reason: "major", verified: true }, { program: "Computer Science" }), "Matches your major: Computer Science");
  assert.equal(organizationReason({ reason: "major", verified: true }, { program: "Computer Science", academicRole: "professor" }), "Your department: Computer Science");
  assert.equal(organizationReason({ reason: "class", verified: false }, { graduationYear: 2028 }), "For the Class of 2028");
  assert.equal(organizationReason({ reason: "hometown", verified: false }, {}), "Matches your hometown");
  assert.equal(organizationReason({ reason: "high_school", verified: false }, {}), "Matches your high school");
  assert.equal(organizationReason({ reason: null, verified: true }, {}, "Texas State University"), "Verified at Texas State University");
  assert.equal(organizationReason({ reason: null, verified: false }, {}), "On your campus");
});

test("the account step's form: role, both names, a university address, a password", async () => {
  const { createAccountSchema, academicSchema, backgroundSchema } = await import("../src/schemas/index.ts");
  const schema = createAccountSchema(["txstate.edu"]);
  const ok = schema.safeParse({ role: "professor", firstName: " Grace ", lastName: "Hopper", email: " Grace@TXSTATE.edu ", password: "correct horse" });
  assert.equal(ok.success, true);
  assert.deepEqual([ok.data.firstName, ok.data.email, ok.data.role], ["Grace", "grace@txstate.edu", "professor"]);
  assert.equal(schema.safeParse({ role: "dean", firstName: "A", lastName: "B", email: "a@txstate.edu", password: "12345678" }).success, false);
  assert.equal(schema.safeParse({ role: "student", firstName: "", lastName: "B", email: "a@txstate.edu", password: "12345678" }).success, false);
  assert.equal(schema.safeParse({ role: "student", firstName: "A", lastName: "B", email: "a@gmail.com", password: "12345678" }).success, false);
  assert.equal(schema.safeParse({ role: "student", firstName: "A", lastName: "B", email: "a@txstate.edu", password: "short" }).success, false);
  assert.deepEqual(academicSchema.parse({ program: "", graduationYear: "", startYear: "2024" }), { program: undefined, graduationYear: undefined, startYear: 2024 });
  assert.deepEqual(backgroundSchema.parse({ highSchool: " Westlake ", hometown: "", hometownVisible: "on" }), { highSchool: "Westlake", hometown: undefined, highSchoolVisible: false, hometownVisible: true });
});

test("profileStudyLine: a professor's line has the department and no class year", async () => {
  const { profileStudyLine } = await import("../src/profile.ts");
  const university = { name: "Texas State University" };
  assert.equal(profileStudyLine({ academic_role: "professor", program: "Computer Science", graduation_year: 2028, university }), "Professor (self-reported), Computer Science @ Texas State University");
  assert.equal(profileStudyLine({ academic_role: "professor", program: null, university }), "Professor (self-reported) @ Texas State University");
  assert.equal(profileStudyLine({ academic_role: "professor", program: " " }), "Professor (self-reported)");
  assert.equal(profileStudyLine({ academic_role: "student", program: "Computer Science", graduation_year: 2028, university }), "CS ’28 @ Texas State University");
  assert.equal(profileStudyLine({ program: "Computer Science", graduation_year: 2028, university }), "CS ’28 @ Texas State University");
});

test("a settings patch writes the start year to its own column", async () => {
  const { profileSettingsColumns } = await import("../src/settings.ts");
  assert.deepEqual(profileSettingsColumns({ startYear: 2024, graduationYear: null }), { graduation_year: null, start_year: 2024 });
});
