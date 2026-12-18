// Staging accounts for looking at Buzz without professors (migration 85) and at hidden courses in a suggestion
// (migration 86) in a browser (apps/web/e2e/professor-buzz.mjs) and in the app on a simulator
// (apps/mobile/e2e/flows/12-professor-buzz.yaml): a student and a professor whose sign-up flows are finished, and two
// classmates in the student's course, one whose Classes are open to everyone and one who keeps them to themselves. All
// made by the admin API with the metadata the sign-up form sends, confirmed, no email sent. It needs migration 84 on
// staging and applies nothing: apply 85 and 86 first to look at what they change, and roll them back afterwards.
// Passwords live only in the git-ignored state file beside this script (.professor-e2e.json, mode 0600). Never runs
// against production: it refuses production's ref and any project not named as staging.
// mail: none: every account is made with the admin API, confirmed, and nothing here makes Auth send an email.
//
//   SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=<ref> node supabase/tests/staging/professor-e2e-accounts.mjs create
//       makes the accounts (once: `delete` first to start again); prints their emails and what each is only
//   eval "$(node supabase/tests/staging/professor-e2e-accounts.mjs env)"
//       sets NEXT_PUBLIC_SUPABASE_URL / _ANON_KEY and EXPO_PUBLIC_SUPABASE_URL / _ANON_KEY of staging for the website and
//       the app, without printing them (the anon key is public by design)
//   node supabase/tests/staging/professor-e2e-accounts.mjs login professor|student
//       the link that signs that account in, in the app running in the simulator (its development-only dev-login
//       screen; METRO_PORT, default 8082): xcrun simctl openurl booted "$(… login professor)"
//   SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=<ref> node supabase/tests/staging/professor-e2e-accounts.mjs delete
//       removes what the accounts made and the accounts, then the state file
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import { register } from "node:module";
import { createClient } from "@supabase/supabase-js";

// The shared sources import their siblings without an extension, as the bundlers resolve them; this hook adds it (as the
// unit tests in packages/shared/tests do), so the apps' own code runs here against staging.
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
const STATE_FILE = new URL("./.professor-e2e.json", import.meta.url);
const [command = "", who = ""] = process.argv.slice(2);
const readState = () => (fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) : null);
const shellQuote = (v) => `'${String(v).replace(/'/g, "'\\''")}'`;

if (command === "env" || command === "login") {
  const state = readState();
  if (!state?.url) throw new Error("No accounts yet: run `create` first (with SUPABASE_ACCESS_TOKEN and STAGING_SUPABASE_REF).");
  if (command === "env") {
    for (const prefix of ["NEXT_PUBLIC", "EXPO_PUBLIC"]) {
      console.log(`export ${prefix}_SUPABASE_URL=${shellQuote(state.url)}`);
      console.log(`export ${prefix}_SUPABASE_ANON_KEY=${shellQuote(state.anon)}`);
    }
  } else {
    const a = state.accounts[who];
    if (!a || !["professor", "student"].includes(who)) throw new Error("Usage: professor-e2e-accounts.mjs login professor|student");
    console.log(`exp://127.0.0.1:${process.env.METRO_PORT ?? 8082}/--/dev-login?email=${encodeURIComponent(a.email)}&password=${encodeURIComponent(a.password)}&to=%2F&theme=light`);
  }
  process.exit(0);
}
if (!["create", "delete"].includes(command)) throw new Error("Usage: professor-e2e-accounts.mjs create | env | login professor|student | delete");

const REF = process.env.STAGING_SUPABASE_REF;
const TOKEN = process.env.SUPABASE_ACCESS_TOKEN;
if (!REF || !TOKEN) throw new Error("Set STAGING_SUPABASE_REF and SUPABASE_ACCESS_TOKEN");
if (REF === PRODUCTION) throw new Error("Staging test accounts are never made on production.");
async function mgmt(method, path, body) {
  const r = await fetch(`https://api.supabase.com${path}`, { method, headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path.replace(REF, "<staging>")} -> ${r.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}
const sql = (query) => mgmt("POST", `/v1/projects/${REF}/database/query`, { query });
const lit = (v) => `'${String(v).replace(/'/g, "''")}'`;
const val = async (q) => { const row = (await sql(q))[0]; return row ? row[Object.keys(row)[0]] : undefined; };
const project = await mgmt("GET", `/v1/projects/${REF}`);
if (!/staging/i.test(project.name)) throw new Error(`Refusing: project "${project.name}" is not named as a staging project.`);
const keys = await mgmt("GET", `/v1/projects/${REF}/api-keys?reveal=true`);
const URL_ = `https://${REF}.supabase.co`;
const ANON = keys.find((k) => k.name === "anon").api_key;
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(URL_, keys.find((k) => k.name === "service_role").api_key, opts);

if (command === "create") {
  if (readState()) throw new Error("The accounts exist already (.professor-e2e.json): run `delete` first to start again.");
  if (!(await val("select to_regprocedure('public.people_to_follow(integer)') is not null"))) throw new Error("Migration 84 is not on staging: apply it first (supabase/tests/staging/signup-flow.mjs).");
  const S = (rel) => import(new URL(`../../../packages/shared/src/${rel}`, import.meta.url));
  const { currentTermFor, signUpMetadata } = await S("onboarding.ts");
  const { finishOnboarding } = await S("queries/onboarding.ts");
  const { addProfileClass, setProfileVisibility } = await S("queries/profile-page.ts");
  const run = Date.now().toString(36);
  const COURSE = "MGEO 3358";
  const state = { run, url: URL_, anon: ANON, campus: await val("select name from public.universities where email_domain = 'txstate.edu'"), course: COURSE, accounts: {} };
  /** One account: signed up as the form does, its flow finished, its course this term and who may open its Classes. */
  const account = async (key, first, { professor = false, course = false, classes = null } = {}) => {
    const email = `unibuzz-e2e-prof-${run}-${key}@txstate.edu`;
    const password = `Px-${randomBytes(12).toString("base64url")}!`;
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: signUpMetadata({ firstName: first, lastName: `Look${run}`, role: professor ? "professor" : "student" }) });
    if (error) throw new Error(`${key}: ${error.message}`);
    state.accounts[key] = { id: data.user.id, email, password, name: `${first} Look${run}` };
    // Written as each account is made, so that `delete` finds whatever a failed `create` left.
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), { mode: 0o600 });
    const c = createClient(URL_, ANON, opts);
    const s = await c.auth.signInWithPassword({ email, password });
    if (s.error) throw new Error(s.error.message);
    await finishOnboarding(c);
    if (classes) await setProfileVisibility(c, data.user.id, "classes", classes);
    if (course) await addProfileClass(c, data.user.id, { term: currentTermFor("semester"), code: COURSE });
    console.log(`  ${email}: ${professor ? "a professor" : "a student"}${course ? `, in ${COURSE}` : ""}${classes ? `, Classes ${classes === "public" ? "open to everyone" : "kept to themselves"}` : ""}`);
  };
  await account("student", "Mia", { course: true });
  await account("professor", "Pat", { professor: true });
  await account("open", "Olive", { course: true, classes: "public" });
  await account("hidden", "Hugo", { course: true, classes: "private" });
  const made = await sql(`select academic_role, onboarded_at is not null as finished from public.profiles where id in (${Object.values(state.accounts).map((a) => lit(a.id)).join(", ")})`);
  if (made.length !== 4 || made.some((p) => !p.finished) || made.filter((p) => p.academic_role === "professor").length !== 1) throw new Error(`The accounts are not as meant: ${JSON.stringify(made)}`);
  console.log(`accounts of run ${run} ready on ${project.name} (state in .professor-e2e.json)`);
} else {
  const state = readState();
  if (!state) { console.log("No state file: nothing to delete."); process.exit(0); }
  const ids = Object.values(state.accounts).map((a) => a.id).filter(Boolean);
  const ours = ids.map(lit).join(", ") || "null";
  const exists = (t) => val(`select to_regclass('public.${t}') is not null`);
  // What a look may have left: a student's acceptance of Buzz's guidelines and votes go with the account; a buzz, a
  // reply and a post are removed here, with their moderation rows.
  const entities = [...(await sql(`select id from public.buzz_posts where author_id in (${ours})`)), ...(await sql(`select id from public.buzz_comments where author_id in (${ours})`)), ...(await sql(`select id from public.feed_posts where author_id in (${ours})`))].map((r) => lit(r.id)).join(", ") || "null";
  for (const t of ["report_auto_hides", "mod_queue", "moderation_events"]) {
    if (await exists(t)) await sql(`delete from public.${t} where entity_id in (${entities})`).catch(() => undefined);
  }
  await sql(`delete from public.feed_posts where author_id in (${ours})`);
  await sql(`delete from public.buzz_posts where author_id in (${ours})`);
  await sql(`delete from public.buzz_comments where author_id in (${ours})`);
  await sql(`delete from public.buzz_rate_log where user_id in (${ours})`).catch(() => undefined);
  if (await exists("audit_request_context")) await sql(`delete from public.audit_request_context where actor_id in (${ours})`);
  for (const id of ids) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error && !/not found/i.test(error.message)) console.log(`  ! ${id}: ${error.message}`);
  }
  const left = await val(`select count(*)::int from public.profiles where id in (${ours})`);
  if (left) throw new Error(`${left} of the accounts are still there: the state file is kept`);
  fs.unlinkSync(STATE_FILE);
  console.log(`deleted the ${ids.length} staging accounts of run ${state.run} and the state file`);
}
