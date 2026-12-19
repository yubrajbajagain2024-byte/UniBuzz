// What an account is kept out of on purpose (Buzz and Explore for an organization, the create flow and likes for one
// that only reads Orbit) is decided in one place, packages/shared/src/account-access.ts, and unit-tested there. This
// checks the other half, which no unit test reaches: that the screens of the website, the app and the staff views
// still ask it. Each rule below holds one finding of the look at the screens on staging (2026-12-16) in place; the app
// has no test runner, and the website's browser scenario (apps/web/e2e/organization-accounts.mjs) needs staging.
// The last section does the same for content that went while a screen was open (2026-12-17).
// Run by `npm run typecheck` and `npm run check`; it reads source files and nothing else.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const APP = "apps/mobile/src";
const WEB = "apps/web/src";
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));
function files(rel) {
  return fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true }).flatMap((e) => {
    const child = `${rel}/${e.name}`;
    return e.isDirectory() ? files(child) : /\.(tsx?|jsx?)$/.test(e.name) ? [child] : [];
  });
}

const failures = [];
let rules = 0;
/** One rule: `ok` must hold for the file, or the reason is reported with it. */
function rule(file, ok, why) {
  rules++;
  if (!exists(file)) return failures.push(`${file}: the file is gone (${why})`);
  if (!ok(read(file))) failures.push(`${file}: ${why}`);
}
const has = (...needles) => (text) => needles.every((n) => (n instanceof RegExp ? n.test(text) : text.includes(n)));
const lacks = (...needles) => (text) => needles.every((n) => !(n instanceof RegExp ? n.test(text) : text.includes(n)));

// --- 1. Buzz is for students: a notice, never a failed load ---------------------------------------------------------
for (const file of [...files(`${APP}/app/buzz`), `${APP}/app/create/buzz.tsx`]) {
  rule(file, has("useAccountAccess", /<AccessNotice notice="buzz"/), "a Buzz screen must show the students-only notice to an account that is not a student's, before anything of Buzz is asked");
}
rule(`${APP}/components/buzz/ui.tsx`, has("isBuzzStudentsOnly"), "the app's Buzz ErrorState must draw \"Buzz is for students.\" as the notice, without \"Try again\"");
rule(`${WEB}/components/buzz/ui.tsx`, has("isBuzzStudentsOnly"), "the website's Buzz ErrorState must draw \"Buzz is for students.\" as the notice, without Retry");
rule(`${WEB}/app/(app)/buzz/layout.tsx`, has("refuseAccountWithoutBuzz()"), "the website's Buzz pages must send an account without Buzz (an organization's, a professor's) home with the Buzz notice");
rule(`${WEB}/lib/auth.ts`, has("!usesBuzz(profile.role, profile.academic_role)", 'redirect("/?notice=buzz")'), "the website's Buzz refusal must ask the shared rule about the role and about student or professor");
rule(`${WEB}/app/(app)/page.tsx`, has('redirect("/?notice=buzz")', "accessNoticeKey", 'data-testid="access-notice"'), "Home must say why an account was sent there from Buzz or Explore");
// A member who signed up as a professor has no Buzz either (migration 85): every switch asks the one rule with the
// profile's academic_role, so none of them offers Buzz to a professor by asking only "is this an organization?".
rule(`${WEB}/app/(app)/page.tsx`, has("usesBuzz(profile?.role, profile?.academic_role)", "accountAccess(profile?.role, account?.orbit, profile?.academic_role)", "buzzNoticeBody(profile?.academic_role)"), "Home must hide the Buzz tab from a professor and tell them why in their own words");
rule(`${WEB}/components/layout/navbar.tsx`, has("usesBuzz(profile?.role, profile?.academic_role)", "buzz={buzz}"), "the website's Create menu must not offer a buzz to a professor");
rule(`${WEB}/app/(app)/settings/profile/page.tsx`, has("!usesBuzz(profile.role, profile.academic_role)"), "the website's settings must not link a professor to Buzz");
rule(`${APP}/lib/account-access.ts`, has("accountAccess(profile?.role, undefined, profile?.academic_role)"), "the app's account access must know a professor, who has no Buzz");
rule(`${APP}/components/access-notice.tsx`, has("buzzNoticeBody(profile?.academic_role)"), "the app's Buzz notice must tell a professor what stays theirs and who corrects a mistaken choice");
for (const file of [`${APP}/app/(tabs)/index.tsx`, `${APP}/components/home/home-top-tabs.tsx`, `${APP}/app/compose/index.tsx`]) {
  rule(file, has("const noBuzz = !useAccountAccess().access.buzz;"), "Home's pager, its top tabs and the camera's modes must leave Buzz out by the shared rule, not for organizations alone");
}
rule(`${APP}/app/settings/privacy.tsx`, has("{access.buzz ? ("), "the app's privacy settings must not link an account without Buzz to it");

// --- 2. Explore is for students ------------------------------------------------------------------------------------
for (const file of [`${APP}/app/housing.tsx`, `${APP}/app/compose/listing.tsx`, `${APP}/app/compose/listing-form.tsx`, `${APP}/app/compose/listing-preview.tsx`, `${APP}/app/create/apartment.tsx`, `${APP}/app/create/item.tsx`, `${APP}/app/create/roommate.tsx`]) {
  rule(file, has("<NoExploreNotice />"), "an Explore screen must show the notice to an organization account");
}
rule(`${APP}/components/organization/no-explore-notice.tsx`, has("exploreNoticeBody(access.orbit)"), "the Explore notice must not tell an organization that only reads Orbit to post or share Stories");
for (const area of ["apartments", "roommates", "marketplace"]) {
  rule(`${WEB}/app/(app)/${area}/layout.tsx`, has("refuseOrganizationAccount()"), "an Explore page of the website must send an organization home with the Explore notice");
}
rule(`${WEB}/lib/auth.ts`, has("redirect(`/?notice=${notice}`)"), "the website's refusal must carry the notice to Home");

// --- 3. An organization that only reads Orbit has no creation tool --------------------------------------------------
rule(`${APP}/app/compose/_layout.tsx`, has("useAccountAccess", /<AccessNotice notice="orbit"/, "!known"), "the create flow must wait until the account's standing is known and show the notice to one that only reads Orbit");
for (const kind of ["post", "reel"]) {
  rule(`${APP}/app/create/${kind}.tsx`, (t) => t.includes('pathname: "/compose"') && !t.includes("expo-camera"), "an old create link must hand over to /compose (whose layout is the gate) and open no camera of its own");
  rule(`${WEB}/app/(app)/${kind}s/new/page.tsx`, has("refuseReadingOrganization()"), "the website's create page must send a reading organization to its email");
}
// Nothing outside the create flow opens a camera: every way to one passes the gate above.
rules++;
for (const f of files(`${APP}/app`)) {
  if (!f.startsWith(`${APP}/app/compose/`) && /from ["']expo-camera["']/.test(read(f))) failures.push(`${f}: a camera outside app/compose is not behind the create flow's gate`);
}
rule(`${APP}/components/home/create-menu.ts`, has("orbitReadOnlyAlert(router)"), "the create buttons must tell a reading organization why, before opening anything");
rule(`${APP}/components/home/stories-tray.tsx`, has("!access.orbit && !mine"), "the story tray must not offer \"+\" to an account that cannot share a story");
rule(`${APP}/components/profile/profile-view.tsx`, has("access.orbit ? copy[tab].action : undefined"), "an empty profile tab must not offer \"Create post\" to an account that cannot post");
rule(`${APP}/components/home/for-you-section.tsx`, has("<OrbitReadOnlyNote />"), "the app's Orbit feed must carry the reading note the website's Home has");
rule(`${APP}/components/engagement.tsx`, has("orbitReadOnlyAlert(router)", 'targetType !== "event"'), "a like by a reading organization must be told why (an event's like passes)");
rule(`${APP}/components/comments.tsx`, has("orbitReadOnlyAlert(router)", 'targetType !== "event"'), "a comment by a reading organization must be told why (an event's comment passes)");
rule(`${WEB}/components/posts/like-button.tsx`, has("useViewerAccess", 'viewer.tell("orbit")'), "the website's like must tell a reading organization why");
rule(`${WEB}/components/posts/comments-section.tsx`, has("useViewerAccess", 'viewer.tell("orbit")'), "the website's comment must tell a reading organization why");
rule(`${WEB}/app/(app)/layout.tsx`, has("<ViewerAccessProvider orbit={orbit}>"), "the website's layout must hand the account's Orbit standing to the like and comment buttons");

// --- 4. The words come from one place -------------------------------------------------------------------------------
rules++;
for (const dir of [APP, WEB, "apps/admin/src"]) {
  for (const f of files(dir)) {
    // Code only: a comment may quote the words.
    const text = read(f).split("\n").filter((line) => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(line)).join("\n");
    for (const phrase of ["Buzz is for students", "Explore is for students", "posts on Orbit\"", "reads Orbit\""]) {
      if (text.includes(`"${phrase}`)) failures.push(`${f}: "${phrase}" is written out here; use packages/shared's account-access.ts so every screen says the same`);
    }
  }
}
// The Master Admin Portal draws an organization the same way on Support (those asking to be verified) and on
// Organizations (all of them): one row component, which is where the words are.
for (const file of [`${WEB}/components/staff/events-organizations.tsx`, "apps/admin/src/components/content/organization-row.tsx"]) {
  rule(file, has("organizationOrbitLabel("), "a staff view must name an organization's Orbit standing in the shared words");
}
for (const file of ["apps/admin/src/app/(admin)/support/page.tsx", "apps/admin/src/app/(admin)/organizations/page.tsx"]) {
  rule(file, has("<OrganizationRow "), "the portal's lists of organizations must draw the shared row, which names the Orbit standing");
}

// --- 5. The organization's own screens ------------------------------------------------------------------------------
// The answers to an invitation or a change of owner (migration 89: Approve, Accept, Cancel the request, Decline, Ask
// them, and Approve the password of the account afterwards) are stacked: side by side, a longer title was cut short
// on a small iPhone.
rule(`${APP}/app/organizations/[id].tsx`, (t) => {
  const answers = t.split("\n").filter((line) => /onPress=\{\(\) => void (answer|transfer|openAccount)\(/.test(line));
  const style = /answers:\s*\{([^}]*)\}/.exec(t)?.[1] ?? "row";
  return answers.length >= 7 && answers.every((line) => !/flex:\s*1/.test(line)) && !/flexDirection:\s*"row"/.test(style) && (t.match(/<View style=\{styles\.answers\}>/g) ?? []).length === 4;
}, "the answers to an invitation and to a change of owner must sit in the stacked `answers` column at full width");
// Closed, the account's screens (its sign-up's steps, then what it waits for) have no bar: the status bar's height is
// kept clear outside the scroll view.
for (const file of [`${APP}/components/organization/signup/flow.tsx`, `${APP}/components/organization/organization-pending.tsx`, `${APP}/components/organization/organization-shut.tsx`]) {
  rule(file, (t) => t.includes("{ paddingTop: insets.top }") && !/contentContainerStyle=\{\{[^}]*insets\.top/.test(t), "the closed organization's screen must keep the status bar clear outside its scroll view, not as scrolling padding");
}
// A session closed after a change of owner (migration 89) sees why and how the account opens, before anything else,
// on both surfaces, in the shared words.
rule(`${APP}/components/organization/organization-closed.tsx`, (t) => t.indexOf("state.access?.shut") > 0 && t.indexOf("state.access?.shut") < t.indexOf("organizationSubmitted(state)) return"), "a closed session must see the closed-account screen before the sign-up's steps or the waiting screen");
rule(`${WEB}/app/(organization)/organization/page.tsx`, (t) => t.indexOf("account?.access?.shut") > 0 && t.indexOf("account?.access?.shut") < t.indexOf("<OrganizationDetailsForm"), "a closed session must see the closed-account panel in place of the account's forms");
for (const file of [`${APP}/components/organization/organization-shut.tsx`, `${WEB}/components/organization/account-closed.tsx`]) {
  rule(file, has("organizationAccountClosed("), "the closed-account screen must say why and what to do in the shared words");
}
// The owner is found by a search that starts with nobody chosen: the form never offers again the person who said no.
rule(`${APP}/components/organization/organization-account-panel.tsx`, has("const [pick, setPick] = useState<OwnerPick | null>(null)", "<OwnerPicker value={pick} onChange={setPick}"), "the owner search must start with nobody chosen, so it never offers again someone who declined or stepped down");
rule(`${WEB}/components/organization/account-forms.tsx`, has("status === \"declined\" ? \"\""), "the website's owner field must stay empty after a decline");

// --- 6. Log in, Messages, and the two addresses ---------------------------------------------------------------------
for (const file of [`${APP}/app/(auth)/login.tsx`, `${APP}/app/(auth)/forgot-password.tsx`]) {
  rule(file, (t) => t.includes("SIGN_IN_COPY.emailLabel") && !/university email/i.test(t), "Log in and Forgot password must not call the address a university email (organizations sign in with any)");
}
rule(`${WEB}/components/auth/auth-forms.tsx`, (t) => (t.match(/SIGN_IN_COPY\.emailLabel/g) ?? []).length === 2, "the website's Log in and Forgot password must use the shared label");
// Sign-up's students-only hint lives with the sign-up flow (components/auth/signup-flow.tsx, migration 84), not here.
rule(`${WEB}/components/auth/auth-forms.tsx`, (t) => (t.match(/hint=\{signInEmailHint\(domains\)\}/g) ?? []).length === 2 && !/use your (@|university email)/i.test(t), "the website's Log in and Forgot password must not tell an organization to use a university address (the students-only hint is sign-up's)");
rule(`${WEB}/app/(app)/messages/layout.tsx`, has("messagesEmptyText(role)", "newChat: null"), "an organization's Messages must have no \"New message\" and its own empty text");
rule(`${APP}/app/(tabs)/messages.tsx`, has("Organizations reply to people who mes"), "the app's Messages must keep an organization's own empty text");
rule(`${APP}/components/messages/online-friends.tsx`, has("chatRefusalTitle(e, "), "a chat an organization may not start must be said as the rule, not as \"Couldn't open the chat\"");
for (const file of [`${APP}/components/organization/organization-account-panel.tsx`, `${WEB}/components/organization/account-forms.tsx`]) {
  rule(file, (t) => t.includes("ORGANIZATION_EMAIL_COPY.contactLabel") && t.includes("ORGANIZATION_EMAIL_COPY.contactHint") && !/label="Contact email"/.test(t), "the profile's address must be labelled the public contact email, apart from the sign-in email");
}
for (const file of [`${APP}/components/organization/organization-account-extras.tsx`, `${WEB}/components/organization/account-forms.tsx`]) {
  rule(file, (t) => t.includes("ORGANIZATION_EMAIL_COPY.signInTitle") && t.includes("contactEmailLine(") && !t.includes("Registration email"), "the sign-in email's section must be named so and say which address the profile shows");
}
rule(`${APP}/components/organization/organization-account-extras.tsx`, has("contactEmailIsStale(", "onContactEmail(address)"), "after the sign-in email changes the app must offer the new one for a profile left showing the old");
rule(`${WEB}/lib/actions/organization.ts`, has("contactEmailIsStale(", "showSignInEmailOnProfileAction"), "after the sign-in email changes the website must offer the new one for a profile left showing the old");

// --- 7. Gone is said, and leaves the screen --------------------------------------------------------------------------
// An organization account that closes while a screen is open (packages/shared/src/content-availability.ts): each app
// hears it once, a screen that draws other accounts' content reads the record, and a write the database refuses for it
// is told in the shared words. Found on staging on 2026-12-17: a card stayed on a Home left open, and a refused like
// sprang back without a word.
const SHARED = "packages/shared/src";
const readsRecord = has(/use(Available|Availability|IsUnavailable)\(|<WhileAvailable\b/);
rule(`${APP}/lib/session.tsx`, has("useOrganizationVisibilityWatch("), "the app's session must listen for an organization account closing");
rule(`${WEB}/app/(app)/layout.tsx`, has("<ContentAvailabilityWatch "), "the website's layout must listen for an organization account closing");
for (const file of [`${SHARED}/queries/organization-visibility.ts`, `${SHARED}/content-availability.ts`, `${APP}/lib/content-availability.ts`, `${WEB}/components/layout/content-availability.tsx`]) {
  rule(file, lacks("setInterval(", "refetchInterval"), "what is gone is heard once over Realtime, never polled");
}
for (const file of ["components/home/for-you-section.tsx", "components/home/stories-tray.tsx", "components/home/insta-post.tsx", "components/stories/story-player.tsx", "components/comments.tsx", "components/profile/profile-view.tsx", "components/profile/use-tile-grid.ts", "components/messages/message-bubble.tsx", "components/discover/discover-search.tsx", "app/saved.tsx", "app/search.tsx", "app/posts/[id].tsx", "app/reels/[id].tsx"]) {
  rule(`${APP}/${file}`, readsRecord, "a screen of the app that draws other accounts' content must leave out what is gone (lib/content-availability.ts)");
}
for (const file of ["components/home/insta-post.tsx", "components/home/reels-feed.tsx", "components/profile/profile-grid.tsx", "components/messages/chat-window.tsx", "app/(app)/profile/[id]/page.tsx"]) {
  rule(`${WEB}/${file}`, readsRecord, "a page of the website that draws other accounts' content must leave out what is gone (components/layout/content-availability.tsx)");
}
for (const file of ["components/engagement.tsx", "components/comments.tsx", "components/follow-button.tsx", "components/home/insta-post.tsx", "components/home/reel-item.tsx", "components/stories/story-player.tsx", "components/profile/profile-view.tsx"]) {
  rule(`${APP}/${file}`, has("noteRefusedWrite("), "a write the app sends must pass its refusal to noteRefusedWrite(), so a post that went is said in words");
}
for (const file of ["components/posts/like-button.tsx", "components/posts/comments-section.tsx", "components/common/save-button.tsx", "components/common/follow-button.tsx", "components/common/report-block.tsx", "components/common/share-dialog.tsx", "components/common/message-button.tsx"]) {
  rule(`${WEB}/${file}`, has("viewer.gone("), "a write the website sends must say when its target went (viewer.gone)");
}
rule(`${SHARED}/queries/stories.ts`, has("isClosedAccountRefusal(error)", "CONTENT_UNAVAILABLE_HINT"), "a reply to a Story must keep the closed account's mark on its refusal");

if (failures.length > 0) {
  console.error(`✗ account access: ${failures.length} of ${rules} rules do not hold\n  ${failures.join("\n  ")}`);
  process.exit(1);
}
console.log(`✓ account access: ${rules} rules hold on the website, the app and the staff views`);
