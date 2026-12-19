#!/usr/bin/env node
// Guard, run by `npm run check`: no test script sends an email to an address nobody owns.
//
// A script or flow that runs against a real Supabase project and can make Supabase Auth send an email (a sign-up, a
// reset request, a change of address, a one-time code, an invitation; through the API or by submitting a form) must
// ask scripts/mail-sandbox.mjs first, so the step runs only while the project's mail is caught by a sandbox and is
// reported as skipped otherwise. Bounced test emails had staging's built-in mailer restricted on 2026-12-16; this
// keeps a new script from doing it again.
//
// What it checks, in supabase/tests/staging, every app's e2e folder and scripts/:
//   * A .mjs, .js or .ts file with a call that sends, or that names a page whose form sends (/signup,
//     /forgot-password, the change-of-address field), imports scripts/mail-sandbox.mjs, or says in a comment why it
//     sends nothing: `mail: none` followed by the reason (it only opens the page, say).
//   * A Maestro flow that taps a button which sends carries the line `# sends-email`, which makes
//     apps/mobile/e2e/run.sh ask the sandbox before running it.
//   * The sandbox's own rule: the built-in mailer, a host that delivers and production are all refused.
//   * Production's mail settings (scripts/mail-production.mjs): what it may write never includes a setting that
//     decides who is confirmed; it writes Resend's host, never a sandbox's; and it refuses a project that confirms less.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mailSandboxOf, SANDBOX_SMTP_HOSTS } from "./mail-sandbox.mjs";
import { mailSafety, PRODUCTION_MAIL, productionMailPatch, WRITABLE } from "./mail-production.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const FOLDERS = ["supabase/tests/staging", "apps/web/e2e", "apps/admin/e2e", "apps/mobile/e2e", "scripts"];
/** Not test scripts: the sandbox itself, the guards that only read source files, and the settings script that sends nothing. */
const SKIP = new Set(["scripts/mail-sandbox.mjs", "scripts/check-test-mail.mjs", "scripts/check-account-access.mjs", "scripts/configure-auth-email.mjs"]);

/** A call that makes Supabase Auth send an email. */
const CALLS = [
  [/\.auth\.signUp\s*\(/, "auth.signUp()"],
  [/\bresetPasswordForEmail\s*\(/, "resetPasswordForEmail()"],
  [/\brequestPasswordReset\s*\(/, "requestPasswordReset()"],
  [/\brequestEmailChange\s*\(/, "requestEmailChange()"],
  [/\.auth\.updateUser\s*\(\s*\{[^}]*\bemail\b/, "auth.updateUser({ email })"],
  [/\bsignInWithOtp\s*\(/, "signInWithOtp()"],
  [/\.auth\.resend\s*\(/, "auth.resend()"],
  [/\binviteUserByEmail\s*\(/, "inviteUserByEmail()"],
  [/\.auth\.reauthenticate\s*\(/, "auth.reauthenticate()"],
  [/\brequestOwnershipTransferCode\s*\(/, "requestOwnershipTransferCode()"],
  [/\/auth\/v1\/(signup|recover|otp|invite|resend|magiclink)\b/, "Auth's mail endpoints"],
];
/** A page whose form sends one: a script that names it either submits the form or says it does not. */
const PAGES = [
  [/["'`][^"'`\n]*\/signup\b/, "the sign-up page"],
  [/["'`][^"'`\n]*\/forgot-password\b/, "the Forgot password page"],
  [/#new-email\b/, "the change-of-address field"],
];
/** A button in the app that sends one: by its words, or by its id where the screen's title says the same (sign-up's). */
const TAPS = [/tapOn:\s*["']?(Send reset link|Create account|Sign up|Send code|Resend|Email me the code|Send another code)/i, /\bid:\s*["']?(signup-create|organization-create)\b/];

const files = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) { if (!["node_modules", "screenshots", "launchd"].includes(entry.name)) walk(rel); continue; }
    if (/\.(mjs|js|ts|ya?ml)$/.test(entry.name) && !SKIP.has(rel)) files.push(rel);
  }
};
for (const folder of FOLDERS) if (fs.existsSync(path.join(ROOT, folder))) walk(folder);

const problems = [];
let asking = 0, declared = 0, flows = 0;
for (const rel of files) {
  const text = fs.readFileSync(path.join(ROOT, rel), "utf8");
  if (/\.ya?ml$/.test(rel)) {
    if (!TAPS.some((re) => re.test(text))) continue;
    if (/^# sends-email\b/m.test(text)) flows++;
    else problems.push(`${rel}: taps a button that sends an email and has no "# sends-email" line (run.sh asks the sandbox for a flow that has one)`);
    continue;
  }
  const code = text.split("\n").filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line)).join("\n");
  const found = [...CALLS, ...PAGES].filter(([re]) => re.test(code)).map(([, what]) => what);
  if (found.length === 0) continue;
  const sends = CALLS.some(([re]) => re.test(code));
  if (/mail-sandbox\.mjs/.test(code)) asking++;
  else if (!sends && /\bmail: none\b/.test(text)) declared++;
  else problems.push(`${rel}: ${found.join(", ")}: ${sends ? "it must ask scripts/mail-sandbox.mjs before sending" : 'it must ask scripts/mail-sandbox.mjs, or say "mail: none" and why in a comment'}`);
}

// run.sh must be what asks for a marked flow.
const runner = fs.readFileSync(path.join(ROOT, "apps/mobile/e2e/run.sh"), "utf8");
if (!/sends-email/.test(runner) || !/mail-sandbox\.mjs/.test(runner)) problems.push("apps/mobile/e2e/run.sh: does not ask scripts/mail-sandbox.mjs for a flow marked # sends-email");

// The rule itself.
const STAGING = "abcdefghijklmnopqrst";
const rule = [
  ["Supabase's built-in mailer", mailSandboxOf(STAGING, { smtp_host: null }).ok, false],
  ["a host that delivers", mailSandboxOf(STAGING, { smtp_host: "smtp.resend.com" }).ok, false],
  ["Mailtrap's sending host", mailSandboxOf(STAGING, { smtp_host: "live.smtp.mailtrap.io" }).ok, false],
  ["production, whatever its host", mailSandboxOf("dskbzoqreandwwpxiplh", { smtp_host: SANDBOX_SMTP_HOSTS[0] }).ok, false],
  ["no project", mailSandboxOf("", { smtp_host: SANDBOX_SMTP_HOSTS[0] }).ok, false],
  ["the sandbox", mailSandboxOf(STAGING, { smtp_host: ` ${SANDBOX_SMTP_HOSTS[0].toUpperCase()} ` }).ok, true],
];
for (const [name, got, want] of rule) if (got !== want) problems.push(`scripts/mail-sandbox.mjs: ${name} is ${got ? "let through" : "refused"}`);

// Production's mail: the settings that script may write, and what it refuses to write beside.
const refuses = (fn) => { try { fn(); return false; } catch { return true; } };
const KEY = `re_${"x".repeat(24)}`;
const patch = productionMailPatch({ key: KEY, rate: 100 });
/** Who is confirmed and how, and where a link may lead: never this script's to write. */
const PROTECTED = /autoconfirm|secure|otp|uri_allow|site_url|external_|password|mfa|jwt|security|sessions|disable_signup|max_frequency/;
const production = [
  ["it writes a setting that decides who is confirmed", [...WRITABLE, ...Object.keys(patch)].some((k) => PROTECTED.test(k)), false],
  ["it writes a setting outside its list", Object.keys(patch).some((k) => !WRITABLE.includes(k)), false],
  ["its host is Resend's", patch.smtp_host === "smtp.resend.com" && PRODUCTION_MAIL.host === patch.smtp_host, true],
  ["its host is a sandbox's", SANDBOX_SMTP_HOSTS.includes(patch.smtp_host), false],
  ["its sender is the project's own domain", patch.smtp_admin_email === `noreply@${PRODUCTION_MAIL.domain}`, true],
  ["the change-of-address email prints its code", /\{\{\s*\.Token\s*\}\}/.test(patch.mailer_templates_email_change_content), true],
  ["the rate is left alone unless one is given", "rate_limit_email_sent" in productionMailPatch({ key: KEY }), false],
  ["a key that is not Resend's is refused", refuses(() => productionMailPatch({ key: "not-a-key" })), true],
  ["a project that confirms no address is refused", mailSafety({ mailer_autoconfirm: true, mailer_secure_email_change_enabled: true }).length > 0, true],
  ["a project where one address confirms a change is refused", mailSafety({ mailer_autoconfirm: false, mailer_secure_email_change_enabled: false }).length > 0, true],
  ["a project that confirms both is let through", mailSafety({ mailer_autoconfirm: false, mailer_secure_email_change_enabled: true }).length === 0, true],
];
for (const [name, got, want] of production) if (got !== want) problems.push(`scripts/mail-production.mjs: "${name}" is ${got}, not ${want}`);
rule.push(...production);

if (problems.length) {
  console.error(`✗ test mail: ${problems.length} problem${problems.length === 1 ? "" : "s"}\n${problems.map((p) => `  ${p}`).join("\n")}`);
  process.exit(1);
}
console.log(`✓ test mail: ${asking} scripts ask the sandbox before sending, ${declared} say why they send nothing, ${flows} app flow${flows === 1 ? "" : "s"} marked; ${rule.length} rule checks`);
