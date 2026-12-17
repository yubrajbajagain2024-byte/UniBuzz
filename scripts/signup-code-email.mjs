#!/usr/bin/env node
// The sign-up flow (migration 84) confirms a new member's address by the code in the confirmation email
// (confirmSignUp in packages/shared). Supabase's "Confirm signup" email prints a link and no code unless its text
// carries {{ .Token }}: this script says whether a project's does, and with --apply adds the code to the text the
// project already has. Read-only unless --apply or --restore is given. It sends no email, ever: mail: none.
//
//   SUPABASE_ACCESS_TOKEN=… SUPABASE_PROJECT_REF=<ref> node scripts/signup-code-email.mjs
//       # report: whether the email prints the code, the code's length and life. Changes nothing.
//   SUPABASE_ACCESS_TOKEN=… SUPABASE_PROJECT_REF=<ref> node scripts/signup-code-email.mjs --apply
//       # adds the code to the email's text, after keeping the text as it was
//   SUPABASE_ACCESS_TOKEN=… SUPABASE_PROJECT_REF=<ref> node scripts/signup-code-email.mjs --restore <file>
//       # puts back the text --apply kept
//
// Every argument is explicit on purpose: there is no default project. --apply and --restore write one Auth setting of
// the named project, the "Confirm signup" email's text; on the production project that is a production write and
// needs the owner's approval first (root CLAUDE.md). Nothing that protects an account is touched: whether an address
// must be confirmed, the code's length and life, the redirect list and the sender all stay as they are. The link in
// the email stays too, and still confirms the address on its own, so an email already sent keeps working. Before
// writing, the text being replaced is kept in a 0600 file under ~/CampConnect-backups (never in the repository). The
// access token is never printed.
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = (process.env.SUPABASE_PROJECT_REF ?? "").trim();
const apply = process.argv.includes("--apply");
const restoreAt = process.argv.indexOf("--restore");
const restoreFile = restoreAt >= 0 ? process.argv[restoreAt + 1] : null;
const KEY = "mailer_templates_confirmation_content";
/** What Supabase sends while a project has no text of its own (its default "Confirm signup" email). */
const DEFAULT_BODY = `<h2>Confirm your signup</h2>

<p>Follow this link to confirm your user:</p>
<p><a href="{{ .ConfirmationURL }}">Confirm your mail</a></p>`;
/** The lines added: the code first, since the apps ask for it; the email's own link follows as it was. */
const CODE_LINES = `<p>Enter this code in UniBuzz to confirm your email address:</p>
<p><strong>{{ .Token }}</strong></p>
<p>Or use the link below.</p>
`;
const printsCode = (body) => /\{\{\s*\.Token\s*\}\}/.test(body);

function die(message) {
  console.error(`\n  ✗ ${message}\n`);
  process.exit(1);
}
if (!token || !ref) die("Set SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF (the project is always named, never assumed).");
if (restoreAt >= 0 && !restoreFile) die("--restore needs the file --apply kept.");

async function config(method, body) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/config/auth`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} config/auth → ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

/** The text with the code added in front of the paragraph that holds the link (or at the end, when there is none). */
function withCode(body) {
  if (printsCode(body)) return body;
  // The link is Supabase's own ({{ .ConfirmationURL }}) or the site's callback with the token's hash (README, "Create the Supabase backend by hand").
  const link = body.search(/<p>(?:(?!<\/p>)[\s\S])*\{\{\s*\.(?:ConfirmationURL|TokenHash)\s*\}\}/);
  return link >= 0 ? `${body.slice(0, link)}${CODE_LINES}${body.slice(link)}` : `${body.trimEnd()}\n\n${CODE_LINES}`;
}

try {
  const project = await (await fetch(`https://api.supabase.com/v1/projects/${ref}`, { headers: { Authorization: `Bearer ${token}` } })).json();
  const current = await config("GET");
  const own = String(current[KEY] ?? "");
  const body = own.trim() ? own : DEFAULT_BODY;
  console.log(`\n  ${project?.name ?? ref}: the "Confirm signup" email (${own.trim() ? "the project's own text" : "Supabase's default text"}, subject "${current.mailer_subjects_confirmation ?? "Confirm Your Signup"}")`);
  console.log(`  ${printsCode(body) ? "✓ prints the code" : "! prints a link only: the sign-up flow's code step has nothing to enter"}`);
  console.log(`  code: ${current.mailer_otp_length ?? "?"} digits (the apps take 6 to 10), valid ${Number(current.mailer_otp_exp ?? 0) / 60 || "?"} minutes; addresses must be confirmed: ${current.mailer_autoconfirm === false ? "yes" : "NO"}`);

  if (restoreFile) {
    const kept = JSON.parse(readFileSync(restoreFile, "utf8"));
    if (kept.ref !== ref || typeof kept[KEY] !== "string") die("That file is not this project's kept text.");
    await config("PATCH", { [KEY]: kept[KEY] });
    console.log("  ✓ the email's text is back as it was kept.\n");
  } else if (apply) {
    if (printsCode(body)) {
      console.log("  Nothing to change.\n");
    } else {
      const dir = process.env.BACKUP_DIR ?? join(homedir(), "CampConnect-backups");
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const kept = join(dir, `${new Date().toISOString().replace(/[:.]/g, "-")}-signup-email-${ref}.json`);
      writeFileSync(kept, JSON.stringify({ ref, [KEY]: own }, null, 1), { mode: 0o600 });
      chmodSync(kept, 0o600);
      await config("PATCH", { [KEY]: withCode(body) });
      const after = await config("GET");
      if (!printsCode(String(after[KEY] ?? ""))) die("The setting was written, and the email still prints no code: read it in the dashboard.");
      console.log(`  ✓ the email now prints the code, above its link. The text as it was: ${kept}\n`);
    }
  } else {
    console.log(printsCode(body) ? "" : "  Nothing was changed. --apply adds the code above the email's link.\n");
  }
} catch (error) {
  die(error instanceof Error ? error.message : String(error));
}
