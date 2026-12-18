// What the app's sign-up flows (e2e/flows/10 and 11) need on the staging project, and what they left there. Never
// production: it refuses production's ref and any project not named as staging. It needs migration 84 on staging and
// applies nothing.
// mail: none: it reads what the sandbox caught and sends nothing (the flow's own "Create account" is the sender).
//
//   SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=<ref> node apps/mobile/e2e/signup-flow-account.mjs seed
//       # a classmate with the same major, two people from the same hometown (one shows it, one keeps it for
//       # suggestions), two catalog courses and two organizations, all made with the admin API and SQL (no email);
//       # prints the address to sign up with in the app
//   … MAILTRAP_API_TOKEN=… MAILTRAP_SANDBOX_ID=… signup-flow-account.mjs code <address>
//       # the code in the confirmation email the sandbox caught for the address
//   … signup-flow-account.mjs state <address>   # what the database holds for the account once the flows ran
//   … signup-flow-account.mjs delete <address>  # the account and everything `seed` made for it
//
// Staging's keys for Metro come from recovery-account.mjs: eval "$(node e2e/recovery-account.mjs env)".
import { createClient } from "@supabase/supabase-js";
import { caughtMail } from "../../../scripts/mail-sandbox.mjs";

const REF = process.env.STAGING_SUPABASE_REF, TOKEN = process.env.SUPABASE_ACCESS_TOKEN;
if (!REF || !TOKEN) throw new Error("Set STAGING_SUPABASE_REF and SUPABASE_ACCESS_TOKEN");
if (REF === "dskbzoqreandwwpxiplh") throw new Error("This tool makes and deletes accounts: it never runs against production.");
const mgmt = async (path, body) => {
  const r = await fetch(`https://api.supabase.com${path}`, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`the Management API answered ${r.status}`);
  return r.json();
};
const project = await mgmt(`/v1/projects/${REF}`);
if (!/staging/i.test(project.name)) throw new Error(`Refusing: project "${project.name}" is not named as a staging project.`);
const sql = (query) => mgmt(`/v1/projects/${REF}/database/query`, { query });
const lit = (v) => (v === null || v === undefined ? "null" : `'${String(v).replace(/'/g, "''")}'`);
const val = async (q) => { const row = (await sql(q))[0]; return row ? row[Object.keys(row)[0]] : undefined; };
const keys = await mgmt(`/v1/projects/${REF}/api-keys?reveal=true`);
const url = `https://${REF}.supabase.co`;
const key = (name) => keys.find((k) => k.name === name).api_key;
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, key("service_role"), opts);
const [command, address] = process.argv.slice(2);
/** This tool's own addresses: app-flow-<run>@txstate.edu signs up in the app; app-flow-<run>-<name>@… are the people around it. */
const runOf = (email) => /^app-flow-([a-z0-9]+)@txstate\.edu$/.exec(String(email ?? "").toLowerCase())?.[1] ?? null;
const MAJOR = "Marine Geochemistry";
const YEAR = new Date().getFullYear() + 4;
const COURSES = [{ code: "MGEO 3358", title: "Ocean Chemistry" }, { code: "MGEO 2471", title: "Sediments I" }];

if (command === "seed") {
  if (!(await val("select to_regprocedure('public.people_to_follow(integer)') is not null"))) throw new Error("Migration 84 is not on staging: apply it first (supabase/tests/staging/signup-flow.mjs).");
  const run = Date.now().toString(36);
  const TX = await val("select id from public.universities where email_domain = 'txstate.edu'");
  const person = async (name, { program = null, year = null, hometown = null, shown = false }) => {
    const email = `app-flow-${run}-${name}@txstate.edu`;
    const password = `Flow-${run}-${Math.random().toString(36).slice(2, 10)}!`;
    const first = `${name[0].toUpperCase()}${name.slice(1)}`;
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: `${first} App${run}`, first_name: first, last_name: `App${run}`, academic_role: "student" } });
    if (error) throw new Error(`${name}: ${error.message}`);
    await sql(`begin; select set_config('app.role_change', 'on', true); update public.profiles set program = ${lit(program)}, graduation_year = ${year ?? "null"}, onboarded_at = now() where id = ${lit(data.user.id)}; commit;`);
    if (hometown) {
      const c = createClient(url, key("anon"), opts);
      const s = await c.auth.signInWithPassword({ email, password });
      if (s.error) throw new Error(s.error.message);
      const saved = await c.rpc("set_background", { p_high_school: null, p_hometown: hometown, p_high_school_visible: false, p_hometown_visible: shown });
      if (saved.error) throw new Error(saved.error.message);
    }
  };
  await person("twin", { program: `B.S. in ${MAJOR}`, year: YEAR });
  await person("town", { hometown: "Austin, Texas", shown: true });
  await person("hidden", { hometown: "Austin" });
  await sql(`select public.course_catalog_import(${lit(TX)}::uuid, ${lit(JSON.stringify(COURSES))}::jsonb, false)`);
  for (const [name, kind, description] of [[`Department of ${MAJOR}`, "department", "Advising, labs and news for majors."], ["App Class Council", "organization", `Events for the Class of ${YEAR}.`]]) {
    await sql(`insert into public.organizations (university_id, name, kind, description, verified, status) values (${lit(TX)}, ${lit(`${name} ${run}`)}, ${lit(kind)}, ${lit(description)}, false, 'active')`);
  }
  console.log(`app-flow-${run}@txstate.edu`);
} else if (command === "code" && runOf(address)) {
  const caught = await caughtMail({ to: address, since: Date.now() - 10 * 60_000 });
  if (!caught?.code) throw new Error(caught ? "the caught email has no code standing alone" : "no email was caught for the address in the last ten minutes");
  console.log(caught.code);
} else if (command === "state" && runOf(address)) {
  const id = await val(`select id from auth.users where email = ${lit(address.toLowerCase())}`);
  if (!id) throw new Error("no such account");
  const [state] = await sql(`select
    (select jsonb_build_object('name', full_name, 'academic_role', academic_role, 'role', role, 'program', program, 'class', graduation_year, 'started', start_year, 'bio', bio, 'finished', onboarded_at is not null) from public.profiles where id = ${lit(id)}) as profile,
    (select coalesce(jsonb_agg(jsonb_build_object('term', term, 'code', code, 'section', section, 'title', title, 'chat', (select v.name from public.course_groups g join public.conversations v on v.id = g.conversation_id where g.id = course_group_id))), '[]'::jsonb) from public.profile_classes where user_id = ${lit(id)}) as classes,
    (select jsonb_build_object('hometown', hometown, 'shown', hometown_visible, 'high_school', high_school, 'school_shown', high_school_visible) from public.profile_background where user_id = ${lit(id)}) as background,
    (select coalesce(jsonb_agg(p.full_name), '[]'::jsonb) from public.follows f join public.profiles p on p.id = f.followee_id where f.follower_id = ${lit(id)}) as follows,
    (select coalesce(jsonb_agg(o.name), '[]'::jsonb) from public.organization_follows f join public.organizations o on o.id = f.organization_id where f.user_id = ${lit(id)}) as organizations`);
  console.log(JSON.stringify(state, null, 2));
} else if (command === "delete" && runOf(address)) {
  const run = runOf(address);
  const orgs = (await sql(`select id from public.organizations where name like ${lit(`% ${run}`)}`)).map((r) => lit(r.id)).join(", ") || "null";
  await sql(`delete from public.organization_follows where organization_id in (${orgs}); delete from public.organizations where id in (${orgs});`);
  await sql(`delete from public.course_catalog where code in (${COURSES.map((c) => lit(c.code)).join(", ")})`);
  const users = await sql(`select id from auth.users where email like ${lit(`app-flow-${run}%@txstate.edu`)}`);
  // A class taken off its list leaves its section's chat, and a chat nobody is left in is deleted with it.
  if (users.length) await sql(`delete from public.profile_classes where user_id in (${users.map((u) => lit(u.id)).join(", ")})`);
  for (const u of users) { const d = await admin.auth.admin.deleteUser(u.id); if (d.error) throw new Error(d.error.message); }
  console.log(`deleted ${users.length} account${users.length === 1 ? "" : "s"}, the run's organizations and its catalog courses`);
} else {
  console.error("usage: signup-flow-account.mjs seed | code <address> | state <address> | delete <address>   (an address `seed` printed)");
  process.exit(2);
}
