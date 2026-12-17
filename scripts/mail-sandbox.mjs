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
//   MAILTRAP_SMTP_USERNAME=… MAILTRAP_SMTP_PASSWORD=… [MAILTRAP_API_TOKEN=… MAILTRAP_SANDBOX_ID=…] node scripts/mail-sandbox.mjs --login
//       # the sandbox takes this login (no message is sent) and, with the API's two, what it holds. Changes nothing.
//   … MAILTRAP_SMTP_USERNAME=… MAILTRAP_SMTP_PASSWORD=… node scripts/mail-sandbox.mjs --apply
//       # point the staging project's Auth at Mailtrap's Email Sandbox (a write to staging's settings)
//   … node scripts/mail-sandbox.mjs --remove
//       # back to Supabase's built-in mailer and the email as it was (a write to staging's settings)
//   … node scripts/mail-sandbox.mjs --turn [n]   # wait for the sandbox's turn for n emails; exit 1 when there is no room
//
// --apply writes only these settings of the staging project: the SMTP host (always the sandbox's, never one that is
// given), port, user, password, sender and sender name; the emails allowed an hour (MAIL_RATE_PER_HOUR, default 30:
// set through the API, custom SMTP otherwise keeps the built-in mailer's two an hour); the "Change email address"
// email, so that it prints the code the apps ask for (EMAIL_CHANGE_BODY below); and it adds the local test sites'
// addresses to the redirect list, removing none. It refuses production and any project not named as a staging
// project. The access token, the SMTP login and Mailtrap's API token are never printed.
//
// The sandbox's plan is part of the gate (Mailtrap's pricing page, 2026-12-16: the free plan takes one email every ten
// seconds and 50 a month, and keeps the last ten). A step asks for its turn before it sends, `await mailTurn()`, which
// waits out the ten seconds, counts what the sandbox has taken, and refuses a step that sends more at once than the
// plan takes: a change of address with both addresses confirming sends two together, and the second would be
// answered "550 5.7.0 … too many emails per second", failing the request for a reason that is the sandbox's. A plan
// that takes more says so with MAILTRAP_EMAILS_PER_10S and MAILTRAP_EMAILS_PER_MONTH. `caughtMail()` reads what was
// caught for an address through Mailtrap's API (MAILTRAP_API_TOKEN, MAILTRAP_SANDBOX_ID): its code and its links.
import net from "node:net";
import tls from "node:tls";
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { e2eRef, PRODUCTION_REF } from "./e2e-target.mjs";

/**
 * SMTP hosts that catch every message and deliver none. Mailtrap's Email Sandbox is the only one; Mailtrap's sending
 * hosts (live.smtp.mailtrap.io, bulk.smtp.mailtrap.io) deliver, and are refused like any other host.
 */
export const SANDBOX_SMTP_HOSTS = ["sandbox.smtp.mailtrap.io"];

/** The local sites the browser and link checks run on: where a confirmation or reset link may land. */
const LOCAL_REDIRECTS = ["http://localhost:3010/**", "http://localhost:3061/**", "http://localhost:3062/**"];

/**
 * The "Change email address" email on staging: the text production's has (read 2026-12-16) with the code added, since
 * the apps confirm a change by a typed code (confirmEmailChange in packages/shared). With both addresses confirming,
 * each gets this email with its own code. The link stays, as it was.
 */
export const EMAIL_CHANGE_BODY = `<h2>Confirm your new email address</h2>

<p>Enter this code in UniBuzz to confirm {{ .NewEmail }} as your new email address:</p>
<p><strong>{{ .Token }}</strong></p>
<p>Or follow this link: <a href="{{ .ConfirmationURL }}">Confirm new email address</a></p>

<p>If you didn't request this change, you can safely ignore this email.</p>`;
/** The same email as it was before --apply, which --remove puts back. */
const EMAIL_CHANGE_BODY_BEFORE = `<h2>Confirm your new email address</h2>

<p>Follow the link below to confirm {{ .NewEmail }} as your new email address.</p>
<p><a href="{{ .ConfirmationURL }}">Confirm new email address</a></p>

<p>If you didn't request this change, you can safely ignore this email.</p>`;

/** What the sandbox's plan takes: the free plan's numbers unless the environment names a larger plan's. */
const plan = () => ({
  perTenSeconds: Number(process.env.MAILTRAP_EMAILS_PER_10S ?? 1),
  perMonth: Number(process.env.MAILTRAP_EMAILS_PER_MONTH ?? 50),
});
/** Twelve seconds between two sends: the plan's ten, and room for a form that sends a moment after its turn. */
const GAP_MS = 12_000;
const STAMP = join(tmpdir(), "unibuzz-mail-sandbox-last-sent");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function mailtrap(path, as = "json") {
  const token = process.env.MAILTRAP_API_TOKEN;
  const res = await fetch(`https://mailtrap.io${path}`, { headers: { "Api-Token": token, Accept: as === "json" ? "application/json" : "*/*" } });
  if (!res.ok) throw new Error(`Mailtrap's API answered ${res.status}`);
  return as === "json" ? res.json() : res.text();
}

/** What the sandbox holds and has taken, or null without the API's two variables. Only counters: never its login. */
export async function sandboxCounters() {
  const id = process.env.MAILTRAP_SANDBOX_ID;
  if (!process.env.MAILTRAP_API_TOKEN || !id) return null;
  const box = await mailtrap(`/api/sandboxes/${encodeURIComponent(id)}`);
  return { sent: Number(box.sent_messages_count ?? 0), held: Number(box.emails_count ?? 0), keeps: Number(box.max_size ?? 0), status: String(box.status ?? "") };
}

/** Records that an email is going, for the next step's turn. */
function mailSent() {
  try { writeFileSync(STAMP, String(Date.now())); } catch { /* the pace is then this process's own */ }
}

/**
 * A step's turn to send `count` emails at once: waits until ten seconds have passed since the last send, by any
 * script on this machine, and answers { ok, why }. Not ok, and the step is skipped: more emails at once than the
 * plan takes, or the plan's month used up (counted by the sandbox itself, where the API's variables are set).
 */
export async function mailTurn(count = 1) {
  const { perTenSeconds, perMonth } = plan();
  // MAIL_SANDBOX_TRY_BURST=1 sends such a step anyway, once, to see what the sandbox and Auth answer.
  if (count > perTenSeconds && process.env.MAIL_SANDBOX_TRY_BURST !== "1") return { ok: false, why: `it sends ${count} emails at once and the sandbox's plan takes ${perTenSeconds} every ten seconds (MAILTRAP_EMAILS_PER_10S)` };
  let counters = null;
  try { counters = await sandboxCounters(); } catch (e) { return { ok: false, why: `the sandbox's count could not be read (${String(e?.message ?? e).slice(0, 60)})` }; }
  if (counters && counters.sent + count > perMonth) return { ok: false, why: `the sandbox has taken ${counters.sent} of its plan's ${perMonth} emails (MAILTRAP_EMAILS_PER_MONTH)` };
  let last = 0;
  try { last = Number(readFileSync(STAMP, "utf8")) || 0; } catch { /* nothing sent yet */ }
  const wait = last + GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  mailSent();
  return { ok: true, why: counters ? `email ${counters.sent + 1}${count > 1 ? ` to ${counters.sent + count}` : ""} of the plan's ${perMonth}` : "the sandbox's count is not read (no MAILTRAP_API_TOKEN)" };
}

/**
 * The newest email the sandbox caught for `to` since `since` (a Date.now()), waiting up to `wait` ms; null when none
 * came. Answers its subject, its code (a number of six to ten digits standing alone in a tag, as the templates print
 * it) and its links. The links carry one-time tokens and the project's address: follow them, never print them.
 */
export async function caughtMail({ to, since = 0, subject, wait = 45_000 }) {
  const id = process.env.MAILTRAP_SANDBOX_ID;
  if (!process.env.MAILTRAP_API_TOKEN || !id) throw new Error("Set MAILTRAP_API_TOKEN and MAILTRAP_SANDBOX_ID to read what the sandbox caught.");
  const address = String(to).trim().toLowerCase();
  const until = Date.now() + wait;
  for (;;) {
    const list = await mailtrap(`/api/sandboxes/${encodeURIComponent(id)}/messages?search=${encodeURIComponent(address)}`);
    const hit = (Array.isArray(list) ? list : [])
      .filter((m) => String(m.to_email ?? "").toLowerCase() === address && Date.parse(m.created_at ?? m.sent_at ?? 0) >= since - 5000 && (!subject || String(m.subject ?? "").includes(subject)))
      .sort((a, b) => Date.parse(b.created_at ?? b.sent_at ?? 0) - Date.parse(a.created_at ?? a.sent_at ?? 0))[0];
    if (hit) {
      const html = await mailtrap(hit.html_path ?? `/api/sandboxes/${encodeURIComponent(id)}/messages/${hit.id}/body.html`, "text");
      const links = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replaceAll("&amp;", "&"));
      return {
        id: hit.id, subject: String(hit.subject ?? ""), to: address, from: String(hit.from_email ?? ""), html,
        text: html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
        code: html.match(/>\s*(\d{6,10})\s*</)?.[1] ?? null,
        links,
      };
    }
    if (Date.now() >= until) return null;
    await sleep(2500);
  }
}

/** Logs in to the sandbox's SMTP server and leaves: no message is sent. Answers { ok, code, tls }. */
function smtpLogin(user, pass, port) {
  const host = SANDBOX_SMTP_HOSTS[0];
  return new Promise((resolve, reject) => {
    let sock = net.connect(port, host), buf = "", step = 0;
    const fail = (m) => { sock.destroy(); reject(new Error(m)); };
    const send = (line) => sock.write(`${line}\r\n`);
    const onData = (d) => {
      buf += d.toString();
      const last = buf.split("\r\n").filter(Boolean).pop() ?? "";
      if (!/^\d{3} /.test(last) || !buf.endsWith("\r\n")) return; // The reply is not complete yet.
      buf = "";
      const code = last.slice(0, 3);
      if (step === 0) { if (code !== "220") return fail(`greeting ${code}`); step = 1; send("EHLO staging.unibuzz.example"); }
      else if (step === 1) { if (code !== "250") return fail(`EHLO ${code}`); step = 2; send("STARTTLS"); }
      else if (step === 2) {
        if (code !== "220") return fail(`STARTTLS ${code}`);
        sock.removeAllListeners("data");
        sock = tls.connect({ socket: sock, servername: host }, () => { step = 3; send("EHLO staging.unibuzz.example"); });
        sock.on("data", onData); sock.on("error", (e) => fail(e.message));
      }
      else if (step === 3) { if (code !== "250") return fail(`EHLO after TLS ${code}`); step = 4; send(`AUTH PLAIN ${Buffer.from(`\u0000${user}\u0000${pass}`).toString("base64")}`); }
      else if (step === 4) { step = 5; send("QUIT"); resolve({ ok: code === "235", code, tls: sock.getProtocol?.() ?? "TLS" }); }
    };
    sock.setTimeout(20_000, () => fail("no answer in 20 seconds"));
    sock.on("data", onData); sock.on("error", (e) => fail(e.message));
  });
}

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

/** The sandbox's own login, by the names the owner's file uses. */
const smtpLoginOf = () => ({
  user: process.env.MAILTRAP_SMTP_USERNAME, pass: process.env.MAILTRAP_SMTP_PASSWORD, port: Number(process.env.MAILTRAP_SMTP_PORT ?? 2525),
});
const countersLine = (c) => `the sandbox has taken ${c.sent} of its plan's ${plan().perMonth} emails and holds ${c.held} (it keeps the last ${c.keeps}); one every ${Math.round(10 / plan().perTenSeconds)} seconds`;

async function main() {
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  const apply = process.argv.includes("--apply");
  const remove = process.argv.includes("--remove");
  if (process.argv.includes("--login")) {
    const { user, pass, port } = smtpLoginOf();
    if (!user || !pass) { console.error("--login needs MAILTRAP_SMTP_USERNAME and MAILTRAP_SMTP_PASSWORD, the sandbox's own SMTP login."); process.exit(2); }
    const login = await smtpLogin(user, pass, port);
    console.log(`  ${login.ok ? "✓" : "✗"} ${SANDBOX_SMTP_HOSTS[0]}:${port} over ${login.tls}: the login is ${login.ok ? "taken" : `refused (${login.code})`}; no message was sent`);
    const counters = await sandboxCounters();
    console.log(counters ? `  ✓ Mailtrap's API: ${countersLine(counters)}` : "  – Mailtrap's API not asked (MAILTRAP_API_TOKEN and MAILTRAP_SANDBOX_ID are not both set)");
    process.exit(login.ok ? 0 : 1);
  }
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
    console.log(`  "Change email address" prints its code: ${/\{\{\s*\.Token\s*\}\}/.test(String(c.mailer_templates_email_change_content ?? "")) ? "yes" : "no, a link only"}; both addresses confirm: ${c.mailer_secure_email_change_enabled ? "yes, so it sends two emails at once" : "no"}`);
    return answer;
  };
  console.log(`The staging project's Auth mail (${apply ? "APPLY" : remove ? "REMOVE" : "report only: nothing is changed"})`);
  const before = await api("GET");
  const was = report(before);
  if (!apply && !remove) {
    if (!was.ok) process.exit(1);
    const counters = await sandboxCounters().catch(() => null);
    if (counters) console.log(`  ${countersLine(counters)}`);
    if (!process.argv.includes("--turn")) process.exit(0);
    const turn = await mailTurn(Number(process.argv[process.argv.indexOf("--turn") + 1]) || 1);
    console.log(`  turn: ${turn.ok ? "✓" : "✗"} ${turn.why}`);
    process.exit(turn.ok ? 0 : 1);
  }

  const patch = {};
  if (apply) {
    const { user, pass, port } = smtpLoginOf();
    if (!user || !pass) { console.error("\n--apply needs MAILTRAP_SMTP_USERNAME and MAILTRAP_SMTP_PASSWORD, the sandbox's own SMTP login (Mailtrap: Sandboxes, the sandbox, Integration)."); process.exit(2); }
    // A login the sandbox refuses would leave staging unable to send at all: asked first, and nothing is sent.
    const login = await smtpLogin(user, pass, port);
    if (!login.ok) { console.error(`\nThe sandbox refused this login (${login.code}): nothing was written.`); process.exit(1); }
    const rate = Number(process.env.MAIL_RATE_PER_HOUR ?? 30);
    if (!Number.isInteger(rate) || rate < 1 || rate > 1000) { console.error("\nMAIL_RATE_PER_HOUR must be a whole number from 1 to 1000."); process.exit(2); }
    const allow = String(before.uri_allow_list ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    Object.assign(patch, {
      smtp_host: SANDBOX_SMTP_HOSTS[0],
      smtp_port: String(port),
      smtp_user: user,
      smtp_pass: pass,
      // A sender that is nobody's: the sandbox delivers nowhere, and production's sender is never used for tests.
      smtp_admin_email: process.env.MAIL_SENDER_EMAIL ?? "noreply@staging.unibuzz.example",
      smtp_sender_name: "UniBuzz (staging)",
      rate_limit_email_sent: rate,
      uri_allow_list: [...new Set([...allow, ...LOCAL_REDIRECTS])].join(","),
      mailer_templates_email_change_content: EMAIL_CHANGE_BODY,
    });
  } else {
    Object.assign(patch, { smtp_host: null, smtp_port: null, smtp_user: null, smtp_pass: null, smtp_admin_email: null, smtp_sender_name: null, mailer_templates_email_change_content: EMAIL_CHANGE_BODY_BEFORE });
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
