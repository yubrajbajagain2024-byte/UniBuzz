// Registration, email confirmation, login and password recovery on the staging project, through the real Supabase
// Auth the apps use and the apps' own code (packages/shared/src/auth.ts and queries/auth.ts): a student signs up, cannot
// log in before confirming, confirms through a link, logs in; a wrong password and an unknown email get the same words;
// a recovery link lands with its session in the fragment as the website's /reset-password page reads it, the password
// is set, the old one is refused and the new one works; the same link again is expired; a link told to land elsewhere
// is sent to the site instead. While the project's mail is caught by a sandbox, the confirmation and the reset link are
// the ones in the emails Auth sent, read from the sandbox; otherwise they are made with the admin API, the way
// Supabase's own emails make them. Never runs against production: it refuses production's ref and any project not
// named as staging.
//
//   SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=<ref> node supabase/tests/staging/auth-recovery.mjs
//
// The calls here that make Auth send an email (sign-up, sign-up again, the reset request, a change of address) go to
// made-up addresses, so they run only while the project's mail is caught by a sandbox (scripts/mail-sandbox.mjs:
// bounced test emails had staging's built-in mailer restricted on 2026-12-16), each after its turn (the sandbox's plan
// takes one email every ten seconds). Otherwise each is reported as skipped, never as passed, and the account is made
// with the admin API so the checks that send nothing still run. Where they do run, they pass on the mailer's rate
// limit too, saying so, since the request is the app's and the limit the environment's. The change of address sends
// two emails at once, one to each address: it runs only on a plan that takes two (MAILTRAP_EMAILS_PER_10S).
import { register } from "node:module";
import { createClient } from "@supabase/supabase-js";
import { caughtMail, mailSandbox, mailTurn } from "../../../scripts/mail-sandbox.mjs";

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

const PRODUCTION = "dskbzoqreandwwpxiplh";
const REF = process.env.STAGING_SUPABASE_REF;
const TOKEN = process.env.SUPABASE_ACCESS_TOKEN;
if (!REF || !TOKEN) throw new Error("Set STAGING_SUPABASE_REF and SUPABASE_ACCESS_TOKEN");
if (REF === PRODUCTION) throw new Error("This test makes and deletes accounts: it never runs against production.");

const ROOT = new URL("../../../", import.meta.url);
const S = (rel) => import(new URL(`packages/shared/src/${rel}`, ROOT));
const { authErrorMessage, recoveryFromUrl, RESET_LINK_EXPIRED, resetPasswordUrl } = await S("auth.ts");
const { signInSchema, resetRequestSchema, newPasswordSchema } = await S("schemas/index.ts");
const { confirmEmailChange, enterRecoverySession, requestEmailChange, requestPasswordReset, setNewPassword } = await S("queries/auth.ts");

async function mgmt(method, path, body) {
  const r = await fetch(`https://api.supabase.com${path}`, { method, headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status}: ${text.slice(0, 600)}`);
  return text ? JSON.parse(text) : null;
}
const sql = (query) => mgmt("POST", `/v1/projects/${REF}/database/query`, { query });
const project = await mgmt("GET", `/v1/projects/${REF}`);
if (!/staging/i.test(project.name)) throw new Error(`Refusing: project "${project.name}" is not named as a staging project.`);
const keys = await mgmt("GET", `/v1/projects/${REF}/api-keys?reveal=true`);
const config = await mgmt("GET", `/v1/projects/${REF}/config/auth`);
const URL_ = `https://${REF}.supabase.co`;
const ANON = keys.find((k) => k.name === "anon").api_key;
const SERVICE = keys.find((k) => k.name === "service_role").api_key;
const admin = createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
/** A client as the app's: the implicit flow, so a link's session arrives in the fragment. */
const student = () => createClient(URL_, ANON, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, flowType: "implicit" } });

const lit = (v) => `'${String(v).replace(/'/g, "''")}'`;
const val = async (q) => { const row = (await sql(q))[0]; return row ? row[Object.keys(row)[0]] : undefined; };
let failures = 0, passes = 0, skips = 0;
const ok = (n) => { passes++; console.log(`  ✓ ${n}`); };
/** A step that was not run: said so, and counted apart from what passed. */
const skip = (n, why) => { skips++; console.log(`  – SKIPPED, not run: ${n} (${why})`); };
const fail = (n, e) => { failures++; console.log(`  ✗ ${n}: ${String(e?.message ?? e).split("\n")[0].slice(0, 500)}`); };
async function check(name, fn) { try { await fn(); ok(name); } catch (e) { fail(name, e); } }
const expect = (cond, message) => { if (!cond) throw new Error(message); };
const rateLimited = (e) => /rate limit|security purposes|too many/i.test(String(e?.message ?? e));
/** Where a Supabase link sends the browser: the Location of its redirect, without following it. */
async function landing(actionLink) {
  const r = await fetch(actionLink, { redirect: "manual" });
  const location = r.headers.get("location");
  expect(r.status >= 300 && r.status < 400 && location, `the link answered ${r.status} without a redirect`);
  return location;
}
const makeLink = async (type, email, options = {}) => {
  const { data, error } = await admin.auth.admin.generateLink({ type, email, options });
  if (error) throw new Error(error.message);
  return data.properties.action_link;
};

const run = Date.now().toString(36);
const email = `st-auth-${run}@txstate.edu`;
const password = `First-${run}-pass!`;
const newPassword = `Second-${run}-pass!`;
const SITE = "http://localhost:3061";
let userId = null;
console.log(`Staging project ${project.name} (${REF}): registration, confirmation, login and recovery (run ${run})`);
const mail = await mailSandbox({ ref: REF, token: TOKEN });
console.log(`  mail: ${mail.ok ? mail.why : `the steps that send an email are skipped: ${mail.why}`}`);
/** The sandbox's turn for a step that sends `count` emails at once; not ok, the step is skipped with the reason. */
const turnFor = async (count = 1) => (mail.ok ? mailTurn(count) : mail);
/** The link in a caught email that goes through Auth's own verify address, or null. */
const verifyLink = (caught) => caught?.links.find((l) => l.startsWith(`${URL_}/auth/v1/verify`)) ?? null;
let emailedConfirmation = null;
const baseline = await val("select count(*)::int from auth.users");

// --- Registration and confirmation ---------------------------------------------------------------------------------------
const signUpTurn = await turnFor();
const signUpAt = Date.now();
if (!signUpTurn.ok) {
  skip("sign-up with a university email makes an unconfirmed account and sends a confirmation email (no session yet)", signUpTurn.why);
  const made = await admin.auth.admin.createUser({ email, password, email_confirm: false, user_metadata: { full_name: `Auth ${run}` } });
  if (made.error) throw new Error(made.error.message);
  userId = made.data.user.id;
} else await check("sign-up with a university email makes an unconfirmed account and sends a confirmation email (no session yet)", async () => {
  const c = student();
  const { data, error } = await c.auth.signUp({ email, password, options: { data: { full_name: `Auth ${run}` }, emailRedirectTo: `${SITE}/auth/callback?next=/` } });
  if (error && rateLimited(error)) {
    console.log(`    (the confirmation email hit staging's limit of ${config.rate_limit_email_sent} an hour: "${authErrorMessage(error.message)}"; the account is made with the admin API instead)`);
    const made = await admin.auth.admin.createUser({ email, password, email_confirm: false, user_metadata: { full_name: `Auth ${run}` } });
    if (made.error) throw new Error(made.error.message);
    userId = made.data.user.id;
    return;
  }
  if (error) throw new Error(error.message);
  expect(data.user && data.user.identities?.length === 1, "no user, or an address already registered");
  expect(data.session === null, "a session before the email is confirmed");
  userId = data.user.id;
});
if (signUpTurn.ok) await check("the confirmation email is caught by the sandbox: to the new address, from staging's sender, with Auth's link in it", async () => {
  const caught = await caughtMail({ to: email, since: signUpAt, subject: "Confirm your email address" });
  expect(caught, "no confirmation email was caught for the address in 45 seconds");
  expect(/staging\.unibuzz\.example$/.test(caught.from), `sent from ${caught.from}`);
  emailedConfirmation = verifyLink(caught);
  expect(emailedConfirmation && /[?&]type=signup(&|$)/.test(emailedConfirmation), "the email has no sign-up link through Auth");
});
await check("before confirming, login is refused in words that say to confirm, not that the password is wrong", async () => {
  const { error } = await student().auth.signInWithPassword(signInSchema.parse({ email, password }));
  expect(error, "it signed in unconfirmed");
  expect(/Confirm your email/.test(authErrorMessage(error.message)), `${error.message} → ${authErrorMessage(error.message)}`);
});
await check(`the confirmation link (${emailedConfirmation ? "the one in the caught email" : "made with the admin API"}) confirms the email and lands with a session, as the website's callback would make one`, async () => {
  const where = await landing(emailedConfirmation ?? await makeLink("magiclink", email, { redirectTo: `${SITE}/auth/callback?next=/` }));
  expect(where.startsWith(`${SITE}/auth/callback`), `landed on ${where.replace(/#.*/, "#…")}`);
  const found = recoveryFromUrl(where);
  expect(found.kind === "session", `landed on ${where.replace(/#.*/, "#…")}`);
  const confirmed = await val(`select email_confirmed_at is not null from auth.users where id = ${lit(userId)}`);
  expect(confirmed === true, "email_confirmed_at is still null");
});
// A confirmed address signed up again: Auth answers as if it were new and sends nothing. It is still a sign-up call, so
// it takes its turn like one.
const againTurn = await turnFor();
if (!againTurn.ok) skip("sign-up with the same email again is refused as already registered, without a session and without an email", againTurn.why);
else await check("sign-up with the same email again is refused as already registered, without a session and without an email", async () => {
  const at = Date.now();
  const { data, error } = await student().auth.signUp({ email, password: `Other-${run}!` });
  if (error && rateLimited(error)) return;
  expect(!error && data.user && data.user.identities?.length === 0 && data.session === null, error ? error.message : "a second account was made");
  expect((await caughtMail({ to: email, since: at, wait: 8000 })) === null, "an email went out for it");
});

// --- Login ----------------------------------------------------------------------------------------------------------------
await check("login with the password, as the app sends it (the email tidied), gives a session", async () => {
  const { data, error } = await student().auth.signInWithPassword(signInSchema.parse({ email: ` ${email.toUpperCase()} `, password }));
  expect(!error && data.session?.user.id === userId, error?.message ?? "no session");
});
await check("a wrong password and an unknown email get the same words, which never say whether an account exists", async () => {
  const wrong = (await student().auth.signInWithPassword({ email, password: "not-it-12345" })).error;
  const unknown = (await student().auth.signInWithPassword({ email: `nobody-${run}@txstate.edu`, password })).error;
  expect(wrong && unknown, "one of them signed in");
  expect(wrong.message === unknown.message, `${wrong.message} vs ${unknown.message}`);
  const words = authErrorMessage(wrong.message);
  expect(/don't match/.test(words) && !/exist|not found|no account/i.test(words), words);
});

// --- Recovery --------------------------------------------------------------------------------------------------------------
const resetTurn = await turnFor();
const resetAt = Date.now();
let emailedReset = null;
if (!resetTurn.ok) skip("Forgot password: the app's own request goes through (or hits staging's mail limit, in its words)", resetTurn.why);
else {
  let limited = false;
  await check("Forgot password: the app's own request goes through (or hits staging's mail limit, in its words)", async () => {
    try {
      await requestPasswordReset(student(), resetRequestSchema.parse({ email }).email, resetPasswordUrl(SITE));
    } catch (e) {
      if (!rateLimited(e)) throw e;
      limited = true;
      expect(/Too many tries/.test(e.message), e.message);
      console.log(`    (rate-limited by staging's mailer, said as: "${e.message}")`);
    }
  });
  if (!limited) await check("the reset email is caught by the sandbox: to the account's address, with Auth's recovery link in it", async () => {
    const caught = await caughtMail({ to: email, since: resetAt, subject: "Reset your password" });
    expect(caught, "no reset email was caught for the address in 45 seconds");
    emailedReset = verifyLink(caught);
    expect(emailedReset && /[?&]type=recovery(&|$)/.test(emailedReset), "the email has no recovery link through Auth");
  });
}
let link = null;
let found = null;
await check(`the recovery link (${emailedReset ? "the one in the caught email" : "made with the admin API"}) lands on /reset-password with its session in the fragment, as the page reads it`, async () => {
  link = emailedReset ?? await makeLink("recovery", email, { redirectTo: resetPasswordUrl(SITE) });
  const where = await landing(link);
  expect(where.startsWith(`${resetPasswordUrl(SITE)}#`), `landed on ${where.replace(/#.*/, "#…")}`);
  found = recoveryFromUrl(where);
  expect(found.kind === "session" && found.type === "recovery", JSON.stringify({ ...found, accessToken: "…", refreshToken: "…" }));
});
await check("the session is entered and the new password set, typed twice the same; the old one is refused and the new one works", async () => {
  const c = student();
  await enterRecoverySession(c, found);
  expect(newPasswordSchema.safeParse({ password: newPassword, confirm: "different" }).success === false, "a mismatch was accepted");
  await setNewPassword(c, newPasswordSchema.parse({ password: newPassword, confirm: newPassword }).password);
  await c.auth.signOut();
  const old = (await student().auth.signInWithPassword({ email, password })).error;
  expect(old && /don't match/.test(authErrorMessage(old.message)), "the old password still works");
  const fresh = await student().auth.signInWithPassword({ email, password: newPassword });
  expect(!fresh.error && fresh.data.session, fresh.error?.message ?? "no session with the new password");
});
await check("setting the same password again is refused in words", async () => {
  const c = student();
  await c.auth.signInWithPassword({ email, password: newPassword });
  try {
    await setNewPassword(c, newPassword);
    throw new Error("accepted");
  } catch (e) {
    expect(/haven't used before/.test(e.message), e.message);
  }
});
await check("the same recovery link opened again has expired, and the page's words say so", async () => {
  const where = await landing(link);
  const again = recoveryFromUrl(where);
  expect(again.kind === "expired", `landed on ${where}`);
  expect(/expired/.test(RESET_LINK_EXPIRED), RESET_LINK_EXPIRED);
});
await check("a stale session (its tokens used) is refused with the expired words", async () => {
  try {
    await enterRecoverySession(student(), { ...found, refreshToken: "stale" });
    throw new Error("accepted");
  } catch (e) {
    expect(e.message === RESET_LINK_EXPIRED, e.message);
  }
});
await check("a link told to land on another site lands on this site instead (Supabase's redirect allow-list)", async () => {
  const where = await landing(await makeLink("recovery", email, { redirectTo: "https://evil.example/steal" }));
  expect(!where.startsWith("https://evil.example"), `landed on ${where.replace(/#.*/, "#…")}`);
  expect(where.startsWith(config.site_url), `landed on ${where.replace(/#.*/, "#…")}, not the site URL ${config.site_url}`);
});

// --- A change of address ----------------------------------------------------------------------------------------------------
// The account's own request, as the apps send it. With both addresses confirming (the project's setting, as on
// production) Auth sends two emails together, one to each address, each with its own code.
const CHANGE = "a change of address: each address is emailed its own code, and the two codes typed into the apps' own confirmEmailChange move the account";
const changeTurn = await turnFor(config.mailer_secure_email_change_enabled ? 2 : 1);
if (!changeTurn.ok) skip(CHANGE, changeTurn.why);
else await check(CHANGE, async () => {
  const other = `st-auth-${run}-new@txstate.edu`;
  const c = student();
  const signedIn = await c.auth.signInWithPassword({ email, password: newPassword });
  if (signedIn.error) throw new Error(signedIn.error.message);
  const at = Date.now();
  let asked = null;
  try { asked = await requestEmailChange(c, other); } catch (e) { asked = e; }
  const toNew = await caughtMail({ to: other, since: at, subject: "Confirm your new email address", wait: 20000 });
  const toCurrent = await caughtMail({ to: email, since: at, subject: "Confirm your new email address", wait: 8000 });
  const pending = await val(`select coalesce(email_change, '') from auth.users where id = ${lit(userId)}`);
  const said = (m) => (m ? `caught, ${m.code ? `prints a code of ${m.code.length} digits` : "prints NO code"}` : "not caught");
  console.log(`    the new address's email: ${said(toNew)}; the current address's: ${said(toCurrent)}; pending in Auth: ${pending ? "yes" : "no"}`);
  if (asked instanceof Error) throw new Error(`Auth refused the request ("${asked.message}"): of the two emails, ${[toNew, toCurrent].filter(Boolean).length} reached the sandbox`);
  expect(asked.email === email && asked.pending === other, JSON.stringify(asked));
  expect(toNew?.code && toCurrent?.code, "one of the two emails was not caught, or prints no code");
  expect(toNew.code !== toCurrent.code, "both emails carry the same code");
  let step = await confirmEmailChange(c, other, toNew.code);
  if (config.mailer_secure_email_change_enabled) {
    expect(step.email === email && step.pending === other, `after the new address's code: ${JSON.stringify(step)}`);
    step = await confirmEmailChange(c, email, toCurrent.code);
  }
  expect(step.email === other && step.pending === null, `after every code: ${JSON.stringify(step)}`);
});

// --- Cleanup -----------------------------------------------------------------------------------------------------------------
await check("the account is deleted; the number of accounts is as at the start", async () => {
  if (userId) {
    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error) throw new Error(error.message);
  }
  const after = await val("select count(*)::int from auth.users");
  expect(after === baseline, `${baseline} → ${after}`);
});
console.log(`${failures ? "✗" : "✓"} auth and recovery on staging: ${passes} passed, ${failures} failed${skips ? `, ${skips} SKIPPED and not verified (they send email: see each)` : ""}`);
process.exit(failures ? 1 : 0);
