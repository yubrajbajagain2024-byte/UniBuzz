#!/usr/bin/env node
// Whether a Supabase project's Auth emails are caught instead of delivered, and the one way to make staging so.
//
// A test step that makes Supabase Auth send an email (a sign-up, a reset request, a change of address, through the
// API or through a form) asks this first, and is skipped, never passed, unless the project's custom SMTP is a
// sandbox that catches every message and delivers none. The reason: a made-up address at a real domain
// (…@txstate.edu) reaches that domain's mail server and bounces, and Supabase restricted staging's built-in mailer
// for exactly that on 2026-12-16. Production never passes: no test sends it an email, and no test uses its mail
// provider. `npm run check` fails on a test script that sends without asking (scripts/check-test-mail.mjs).
//
//   import { mailSandbox } from "<repo>/scripts/mail-sandbox.mjs";
//   const mail = await mailSandbox({ ref, token });          // { ok, why, host }
//   if (!mail.ok) skip("sign-up sends a confirmation email", mail.why);
//
// A browser script passes the site it drives as well (`site: BASE`): a form sends through whatever project its site
// was built for, which the script cannot see, so only a local build, the operator's own, is vouched for.
//
// From a shell, for a flow that cannot ask for itself (apps/mobile/e2e/run.sh), and to set staging up:
//
//   SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=<ref> node scripts/mail-sandbox.mjs
//       # report; exit 0 when the project's mail is caught, 1 when it is not. Changes nothing.
//   … MAILTRAP_SMTP_USER=… MAILTRAP_SMTP_PASS=… node scripts/mail-sandbox.mjs --apply
//       # point the staging project's Auth at Mailtrap's Email Sandbox (a write to staging's settings)
//   … node scripts/mail-sandbox.mjs --remove
//       # back to Supabase's built-in mailer (a write to staging's settings)
//
// --apply writes only these settings of the staging project: the SMTP host (always the sandbox's, never one that is
// given), port, user, password, sender and sender name; the emails allowed an hour (MAIL_RATE_PER_HOUR, default 30:
// set through the API, custom SMTP otherwise keeps the built-in mailer's two an hour); and it adds the local test
// sites' addresses to the redirect list, removing none. It refuses production and any project not named as a
// staging project. The access token, the SMTP user and the SMTP password are never printed.
import { pathToFileURL } from "node:url";
import { e2eRef, PRODUCTION_REF } from "./e2e-target.mjs";

/**
 * SMTP hosts that catch every message and deliver none. Mailtrap's Email Sandbox is the only one; Mailtrap's sending
 * hosts (live.smtp.mailtrap.io, bulk.smtp.mailtrap.io) deliver, and are refused like any other host.
 */
export const SANDBOX_SMTP_HOSTS = ["sandbox.smtp.mailtrap.io"];

/** The local sites the browser and link checks run on: where a confirmation or reset link may land. */
const LOCAL_REDIRECTS = ["http://localhost:3010/**", "http://localhost:3061/**", "http://localhost:3062/**"];

/** The answer for an Auth config as the Management API returns it (GET /v1/projects/<ref>/config/auth). */
export function mailSandboxOf(ref, config) {
  const host = String(config?.smtp_host ?? "").trim().toLowerCase();
  if (!ref || ref === PRODUCTION_REF) return { ok: false, host, why: "production is never sent a test email" };
  if (!host) return { ok: false, host, why: "the project sends with Supabase's built-in mailer, which delivers to real mail servers" };
  if (!SANDBOX_SMTP_HOSTS.includes(host)) return { ok: false, host, why: `its SMTP host (${host}) is not a sandbox that catches mail, so it may deliver` };
  return { ok: true, host, why: `caught by ${host}, delivered nowhere` };
}

/** Reads the project's Auth config and answers. Never throws: a project it cannot read is one it cannot vouch for. */
export async function mailSandbox({ ref, token, site }) {
  if (!ref || ref === PRODUCTION_REF) return mailSandboxOf(ref, null);
  if (site !== undefined) {
    let host = "";
    try { host = new URL(site).hostname; } catch { /* not an address */ }
    if (!["localhost", "127.0.0.1"].includes(host)) return { ok: false, host: "", why: `the site (${host || site}) is not a local build, so the project its forms send through is not known` };
  }
  if (!token) return { ok: false, host: "", why: "no access token to read the project's mail settings with (SUPABASE_ACCESS_TOKEN)" };
  try {
    const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/config/auth`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return { ok: false, host: "", why: `the project's mail settings could not be read (${res.status})` };
    return mailSandboxOf(ref, await res.json());
  } catch (e) {
    return { ok: false, host: "", why: `the project's mail settings could not be read (${String(e?.message ?? e).slice(0, 80)})` };
  }
}

async function main() {
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  const apply = process.argv.includes("--apply");
  const remove = process.argv.includes("--remove");
  if (!token || !process.env.STAGING_SUPABASE_REF) {
    console.error("Set SUPABASE_ACCESS_TOKEN and STAGING_SUPABASE_REF: the staging project is named every time, and production is refused.");
    process.exit(2);
  }
  const ref = await e2eRef(token); // Throws on production's ref and on a project not named as staging.
  const api = async (method, body) => {
    const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/config/auth`, {
      method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} config/auth -> ${res.status}: ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : {};
  };
  const report = (c) => {
    const answer = mailSandboxOf(ref, c);
    console.log(`  mail: ${answer.ok ? "✓" : "✗"} ${answer.why}`);
    console.log(`  sender: ${c.smtp_host ? `${c.smtp_sender_name ?? "?"} <${c.smtp_admin_email ?? "?"}>, port ${c.smtp_port ?? "?"}` : "Supabase's own"}`);
    console.log(`  emails an hour: ${c.rate_limit_email_sent ?? "?"}; seconds between two to one address: ${c.smtp_max_frequency ?? "?"}`);
    console.log(`  redirects: ${String(c.uri_allow_list ?? "").split(",").map((s) => s.trim()).filter(Boolean).join(", ") || "none"}`);
    return answer;
  };
  console.log(`The staging project's Auth mail (${apply ? "APPLY" : remove ? "REMOVE" : "report only: nothing is changed"})`);
  const before = await api("GET");
  const was = report(before);
  if (!apply && !remove) process.exit(was.ok ? 0 : 1);

  const patch = {};
  if (apply) {
    const user = process.env.MAILTRAP_SMTP_USER, pass = process.env.MAILTRAP_SMTP_PASS;
    if (!user || !pass) { console.error("\n--apply needs MAILTRAP_SMTP_USER and MAILTRAP_SMTP_PASS, the sandbox's own SMTP login (Mailtrap: Sandboxes, the sandbox, Integration)."); process.exit(2); }
    const rate = Number(process.env.MAIL_RATE_PER_HOUR ?? 30);
    if (!Number.isInteger(rate) || rate < 1 || rate > 1000) { console.error("\nMAIL_RATE_PER_HOUR must be a whole number from 1 to 1000."); process.exit(2); }
    const allow = String(before.uri_allow_list ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    Object.assign(patch, {
      smtp_host: SANDBOX_SMTP_HOSTS[0],
      smtp_port: String(process.env.MAILTRAP_SMTP_PORT ?? 2525),
      smtp_user: user,
      smtp_pass: pass,
      // A sender that is nobody's: the sandbox delivers nowhere, and production's sender is never used for tests.
      smtp_admin_email: process.env.MAIL_SENDER_EMAIL ?? "noreply@staging.unibuzz.example",
      smtp_sender_name: "UniBuzz (staging)",
      rate_limit_email_sent: rate,
      uri_allow_list: [...new Set([...allow, ...LOCAL_REDIRECTS])].join(","),
    });
  } else {
    Object.assign(patch, { smtp_host: null, smtp_port: null, smtp_user: null, smtp_pass: null, smtp_admin_email: null, smtp_sender_name: null });
  }
  // Only the settings' names are printed, never a value.
  console.log(`\nWriting: ${Object.keys(patch).map((k) => (k === "smtp_pass" || k === "smtp_user" ? `${k} (hidden)` : k)).join(", ")}`);
  await api("PATCH", patch);
  console.log("\nAfter:");
  const now = report(await api("GET"));
  if (apply !== now.ok) { console.error(apply ? "\nThe project's mail is still not caught." : "\nThe project still has an SMTP host of its own."); process.exit(1); }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e) => { console.error(`\n  ✗ ${e.message}\n`); process.exit(1); });
}
