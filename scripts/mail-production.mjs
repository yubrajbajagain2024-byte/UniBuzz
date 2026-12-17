#!/usr/bin/env node
// Production's Auth mail through Resend, from noreply@unibuzz.win, and the one email whose text must change before
// organization accounts open there. Read-only unless --apply or --restore is given; each of those is a production
// write and needs the owner's approval first (root CLAUDE.md). It sends no email, ever: mail: none.
//
// Why: production's Auth mail left through a personal mailbox (read 2026-12-16), and its "Change email address" email
// printed a link and no code, while the apps confirm an organization's change of address by a typed code
// (confirmEmailChange in packages/shared). Staging is not this script's: its mail stays caught by the sandbox
// (scripts/mail-sandbox.mjs), and no test ever uses production's provider.
//
//   node scripts/mail-production.mjs --dns
//       # the sender's domain in public DNS: Resend's DKIM key and return path, DMARC. Needs nothing, changes nothing.
//   RESEND_API_KEY=… node scripts/mail-production.mjs --login
//       # Resend's SMTP server takes the key (no message is sent) and, where the key may read it, the domain's standing.
//   SUPABASE_ACCESS_TOKEN=… node scripts/mail-production.mjs
//       # report: what production's Auth sends with now, beside what it should. Changes nothing.
//   SUPABASE_ACCESS_TOKEN=… RESEND_API_KEY=… node scripts/mail-production.mjs --apply --dry-run
//       # every check --apply makes, and the names of the settings it would write. Changes nothing.
//   SUPABASE_ACCESS_TOKEN=… RESEND_API_KEY=… node scripts/mail-production.mjs --apply --production
//       # writes production's Auth settings (below), after keeping what they were
//   SUPABASE_ACCESS_TOKEN=… [SMTP_PASS_BEFORE=…] node scripts/mail-production.mjs --restore <file> --production
//       # puts back what --apply kept; the old mailbox's password is not readable, so it is given again
//
// --apply writes only these settings of the production project: the SMTP host (always Resend's), port, user, password
// (the Resend API key), sender and sender name; the "Change email address" email, the text staging rehearsed, so that
// it prints the code the apps ask for; and the emails allowed an hour when MAIL_RATE_PER_HOUR is given (otherwise
// left as it is). It never touches what protects an account: confirming an address at sign-up, both addresses
// confirming a change, the length and life of a code, the redirect list. And it refuses to write at all while one of
// the first two is off, while Resend does not take the key, or while the domain is not Resend's to send from.
// Before writing it keeps the settings it is about to replace in a 0600 file under ~/CampConnect-backups (never in
// the repository: the old sender is a personal address). The access token, the key and the old login are never printed.
import dns from "node:dns/promises";
import tls from "node:tls";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { PRODUCTION_REF } from "./e2e-target.mjs";
import { EMAIL_CHANGE_BODY, SANDBOX_SMTP_HOSTS } from "./mail-sandbox.mjs";

/** What production sends with (Resend's guide for Supabase: host, port 465, the user "resend", the API key as password). */
export const PRODUCTION_MAIL = {
  host: "smtp.resend.com",
  port: 465,
  user: "resend",
  sender: "noreply@unibuzz.win",
  senderName: "UniBuzz",
  domain: "unibuzz.win",
};

/** The only settings --apply may write. Nothing that decides who is confirmed, or how, is among them. */
export const WRITABLE = ["smtp_host", "smtp_port", "smtp_user", "smtp_pass", "smtp_admin_email", "smtp_sender_name", "mailer_templates_email_change_content", "rate_limit_email_sent"];

/** The settings to write: Resend's SMTP, the sender, the email that prints its code; the rate only when one is given. */
export function productionMailPatch({ key, rate }) {
  if (typeof key !== "string" || !/^re_[A-Za-z0-9_]{8,}$/.test(key)) throw new Error("RESEND_API_KEY is not a Resend API key (they start with re_).");
  const patch = {
    smtp_host: PRODUCTION_MAIL.host,
    smtp_port: String(PRODUCTION_MAIL.port),
    smtp_user: PRODUCTION_MAIL.user,
    smtp_pass: key,
    smtp_admin_email: PRODUCTION_MAIL.sender,
    smtp_sender_name: PRODUCTION_MAIL.senderName,
    mailer_templates_email_change_content: EMAIL_CHANGE_BODY,
  };
  if (rate !== undefined) {
    if (!Number.isInteger(rate) || rate < 1 || rate > 1000) throw new Error("MAIL_RATE_PER_HOUR must be a whole number from 1 to 1000.");
    patch.rate_limit_email_sent = rate;
  }
  return patch;
}

/** What must already hold on the project, and stays as it is: reasons not to write, empty when there are none. */
export function mailSafety(config) {
  const weak = [];
  if (config?.mailer_autoconfirm !== false) weak.push("\"Confirm email\" is off: an address would count as confirmed without its owner opening an email");
  if (config?.mailer_secure_email_change_enabled !== true) weak.push("\"Secure email change\" is off: a change of address would need the new address's code only, not both");
  return weak;
}

/** Whether a config already is what --apply writes (the password cannot be read back, so it is not compared). */
export function mailAsWanted(config) {
  return String(config?.smtp_host ?? "").toLowerCase() === PRODUCTION_MAIL.host
    && String(config?.smtp_admin_email ?? "").toLowerCase() === PRODUCTION_MAIL.sender
    && /\{\{\s*\.Token\s*\}\}/.test(String(config?.mailer_templates_email_change_content ?? ""));
}

const ok = (m) => console.log(`  ✓ ${m}`);
const no = (m) => console.log(`  ✗ ${m}`);
const note = (m) => console.log(`  – ${m}`);
/** An address with its mailbox hidden: the old sender is a person's own. */
const masked = (address) => (String(address ?? "").includes("@") ? `…@${String(address).split("@")[1]}` : "?");

/** The domain's records, read from two public resolvers. Resend's DKIM key decides; the rest is reported. */
export async function domainRecords(domain = PRODUCTION_MAIL.domain) {
  const resolver = new dns.Resolver();
  resolver.setServers(["1.1.1.1", "8.8.8.8"]);
  const txt = async (name) => (await resolver.resolveTxt(name).catch(() => [])).map((parts) => parts.join(""));
  const [dkim, spf, mx, dmarc] = await Promise.all([
    txt(`resend._domainkey.${domain}`),
    txt(`send.${domain}`),
    resolver.resolveMx(`send.${domain}`).catch(() => []),
    txt(`_dmarc.${domain}`),
  ]);
  return {
    dkim: dkim.some((r) => /\bp=[A-Za-z0-9+/]{40,}/.test(r)),
    spf: spf.some((r) => /^v=spf1\b/i.test(r)),
    returnPath: mx.length > 0,
    dmarc: dmarc.some((r) => /^v=DMARC1\b/i.test(r)),
  };
}

/** Logs in to Resend's SMTP server with the key and leaves: no message is sent. Answers { ok, code }. */
function smtpLogin(key) {
  const { host, port, user } = PRODUCTION_MAIL;
  return new Promise((resolve, reject) => {
    const sock = tls.connect({ host, port, servername: host });
    let buf = "", step = 0;
    const fail = (m) => { sock.destroy(); reject(new Error(m)); };
    const send = (line) => sock.write(`${line}\r\n`);
    sock.setTimeout(20_000, () => fail("no answer from Resend's SMTP server in 20 seconds"));
    sock.on("error", (e) => fail(e.message));
    sock.on("data", (d) => {
      buf += d.toString();
      const last = buf.split("\r\n").filter(Boolean).pop() ?? "";
      if (!/^\d{3} /.test(last) || !buf.endsWith("\r\n")) return; // The reply is not complete yet.
      buf = "";
      const code = last.slice(0, 3);
      if (step === 0) { if (code !== "220") return fail(`greeting ${code}`); step = 1; send("EHLO unibuzz.win"); }
      else if (step === 1) { if (code !== "250") return fail(`EHLO ${code}`); step = 2; send(`AUTH PLAIN ${Buffer.from(`\u0000${user}\u0000${key}`).toString("base64")}`); }
      else if (step === 2) { step = 3; send("QUIT"); resolve({ ok: code === "235", code }); }
    });
  });
}

/** The domain's standing at Resend, where the key may read it: "verified", another standing, "unknown" or "restricted". */
async function resendDomain(key) {
  const res = await fetch("https://api.resend.com/domains", { headers: { Authorization: `Bearer ${key}` } }).catch(() => null);
  if (!res) return "unknown";
  // A key made for sending only cannot list domains: that is the safer key, and DNS answers in its place.
  if (res.status === 401 || res.status === 403) return "restricted";
  if (!res.ok) return "unknown";
  const body = await res.json().catch(() => ({}));
  const found = (Array.isArray(body?.data) ? body.data : []).find((d) => String(d?.name ?? "").toLowerCase() === PRODUCTION_MAIL.domain);
  return found ? String(found.status ?? "unknown") : "missing";
}

/** Whether Resend may send as the domain: its own word where the key may ask, the DKIM key in DNS otherwise. */
async function readyToSend(key) {
  const records = await domainRecords();
  const at = `${PRODUCTION_MAIL.domain}`;
  (records.dkim ? ok : no)(`DNS: Resend's DKIM key at resend._domainkey.${at} ${records.dkim ? "is published" : "is missing"}`);
  (records.spf && records.returnPath ? ok : note)(`DNS: the return path at send.${at}: ${records.spf ? "SPF" : "no SPF"}, ${records.returnPath ? "MX" : "no MX"}${records.spf && records.returnPath ? "" : " (Resend may name another subdomain: its dashboard decides)"}`);
  (records.dmarc ? ok : note)(`DNS: DMARC at _dmarc.${at} ${records.dmarc ? "is published" : "is missing (recommended: mailboxes trust a domain that publishes one)"}`);
  if (!key) return { ready: false, records, standing: "unknown", login: null };
  const login = await smtpLogin(key);
  (login.ok ? ok : no)(`${PRODUCTION_MAIL.host}:${PRODUCTION_MAIL.port}: the key is ${login.ok ? "taken" : `refused (${login.code})`}; no message was sent`);
  const standing = await resendDomain(key);
  if (standing === "verified") ok(`Resend: ${at} is verified`);
  else if (standing === "restricted") note("Resend: the key sends and reads nothing else, so the domain's standing is taken from DNS");
  else no(`Resend: ${at} is ${standing === "missing" ? "not among this account's domains" : standing}`);
  const domainOk = standing === "verified" || (standing === "restricted" && records.dkim);
  return { ready: login.ok && domainOk, records, standing, login };
}

function report(c) {
  const host = String(c.smtp_host ?? "").toLowerCase();
  if (!host) no("mail: Supabase's built-in mailer (a few emails an hour, to the team's own addresses only)");
  else if (host === PRODUCTION_MAIL.host) ok(`mail: ${host}`);
  else no(`mail: ${host}, not ${PRODUCTION_MAIL.host}`);
  const sender = String(c.smtp_admin_email ?? "").toLowerCase();
  (sender === PRODUCTION_MAIL.sender ? ok : no)(`sender: ${c.smtp_sender_name ?? "?"} <${sender === PRODUCTION_MAIL.sender ? sender : masked(sender)}>${sender === PRODUCTION_MAIL.sender ? "" : `, not ${PRODUCTION_MAIL.sender}`}`);
  const prints = /\{\{\s*\.Token\s*\}\}/.test(String(c.mailer_templates_email_change_content ?? ""));
  (prints ? ok : no)(`"Change email address" ${prints ? "prints its code" : "prints a link and no code: the apps' code screen cannot be passed"}`);
  const weak = mailSafety(c);
  for (const w of weak) no(w);
  if (!weak.length) ok("an address is confirmed at sign-up, and both addresses confirm a change");
  note(`codes: ${c.mailer_otp_length ?? "?"} digits, good for ${Math.round(Number(c.mailer_otp_exp ?? 0) / 60) || "?"} minutes; emails an hour: ${c.rate_limit_email_sent ?? "?"}; seconds between two to one address: ${c.smtp_max_frequency ?? "?"}`);
  return { wanted: mailAsWanted(c), weak };
}

async function main() {
  const args = process.argv.slice(2);
  const has = (flag) => args.includes(flag);
  const key = process.env.RESEND_API_KEY;
  if (has("--dns")) {
    console.log(`The sender's domain, ${PRODUCTION_MAIL.domain}, in public DNS (nothing is changed)`);
    const { records } = await readyToSend(null);
    process.exit(records.dkim ? 0 : 1);
  }
  if (has("--login")) {
    if (!key) { console.error("--login needs RESEND_API_KEY."); process.exit(2); }
    console.log(`Resend, for ${PRODUCTION_MAIL.sender} (nothing is changed, nothing is sent)`);
    const { ready } = await readyToSend(key);
    process.exit(ready ? 0 : 1);
  }

  const token = process.env.SUPABASE_ACCESS_TOKEN;
  if (!token) { console.error("Set SUPABASE_ACCESS_TOKEN: a token for the production project, made for this step and revoked after it."); process.exit(2); }
  const apply = has("--apply"), restore = has("--restore"), dry = has("--dry-run");
  if ((apply || restore) && !dry && !has("--production")) { console.error("A write to production's Auth settings is named twice: add --production (or --dry-run to change nothing)."); process.exit(2); }
  const api = async (method, body) => {
    const res = await fetch(`https://api.supabase.com/v1/projects/${PRODUCTION_REF}/config/auth`, {
      method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} config/auth -> ${res.status}: ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : {};
  };
  const names = (patch) => Object.keys(patch).map((k) => (k === "smtp_pass" || k === "smtp_user" ? `${k} (hidden)` : k)).join(", ");

  console.log(`Production's Auth mail (${restore ? "RESTORE" : apply ? (dry ? "the checks of --apply: nothing is changed" : "APPLY") : "report only: nothing is changed"})`);
  const before = await api("GET");
  const was = report(before);

  if (restore) {
    const file = args[args.indexOf("--restore") + 1];
    if (!file || file.startsWith("--")) { console.error("\n--restore needs the file --apply kept."); process.exit(2); }
    const kept = JSON.parse(readFileSync(file, "utf8"));
    const patch = {};
    for (const k of WRITABLE) if (k !== "smtp_pass" && k in kept) patch[k] = kept[k];
    if (kept.smtp_host) {
      if (!process.env.SMTP_PASS_BEFORE) { console.error("\nThe settings kept name an SMTP server, whose password cannot be read back: give it as SMTP_PASS_BEFORE. Nothing was written."); process.exit(2); }
      patch.smtp_pass = process.env.SMTP_PASS_BEFORE;
    } else {
      patch.smtp_pass = null;
    }
    console.log(`\n${dry ? "Would write" : "Writing"}: ${names(patch)}`);
    if (dry) return;
    await api("PATCH", patch);
    console.log("\nAfter:");
    report(await api("GET"));
    return;
  }
  if (!apply) process.exit(was.wanted && !was.weak.length ? 0 : 1);

  if (!key) { console.error("\n--apply needs RESEND_API_KEY. Nothing was written."); process.exit(2); }
  if (was.weak.length) { console.error("\nA setting that protects accounts is off (above). This script does not change it and does not write beside it: nothing was written."); process.exit(1); }
  console.log("\nResend:");
  const { ready } = await readyToSend(key);
  if (!ready) { console.error("\nResend would not send as this domain with this key: production's mail would stop. Nothing was written."); process.exit(1); }
  const rate = process.env.MAIL_RATE_PER_HOUR === undefined ? undefined : Number(process.env.MAIL_RATE_PER_HOUR);
  const patch = productionMailPatch({ key, rate });
  for (const k of Object.keys(patch)) if (!WRITABLE.includes(k)) throw new Error(`${k} is not a setting this script writes`);
  if (SANDBOX_SMTP_HOSTS.includes(patch.smtp_host)) throw new Error("a sandbox host is never production's");
  console.log(`\n${dry ? "Would write" : "Writing"}: ${names(patch)}`);
  if (dry) return;

  // What is about to be replaced, kept outside the repository: the old sender is a personal address.
  const dir = process.env.BACKUP_DIR ?? join(homedir(), "CampConnect-backups");
  mkdirSync(dir, { recursive: true });
  const kept = join(dir, `${new Date().toISOString().slice(0, 10)}-auth-mail-before-resend-${Date.now()}.json`);
  writeFileSync(kept, JSON.stringify(Object.fromEntries(WRITABLE.filter((k) => k !== "smtp_pass").map((k) => [k, before[k] ?? null])), null, 2), { mode: 0o600 });
  chmodSync(kept, 0o600);
  console.log(`Kept what was there in ${kept.replace(homedir(), "~")} (the old password is not in it: it cannot be read).`);

  await api("PATCH", patch);
  console.log("\nAfter:");
  const now = report(await api("GET"));
  if (!now.wanted) { console.error("\nThe settings are not what was written: look before anything else is done."); process.exit(1); }
  console.log("\nNext, by a person: ask for a password reset for your own account and see it arrive from the new sender.");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e) => { console.error(`\n  ✗ ${e.message}\n`); process.exit(1); });
}
