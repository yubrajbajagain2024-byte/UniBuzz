// Migration 79 (UniBuzz is for signed-in students only) against PGlite, in production's order and this repo's. Before
// it, a signed-out visitor (the `anon` role) reads public posts, profiles and listings; after it, every table, view,
// sequence and function in `public` refuses them, except the universities list and the three functions the sign-up,
// login and business-invitation pages call. Signed-in students, the service role and every other role keep exactly
// what they had. A table or function made after it starts closed to anon. The rollback gives anon back exactly what it
// had; a second apply. Last, every migration in the repo (this one and any later): still closed to signed-out visitors.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { boot, read, expectOk, expectError, done } from "./harness.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const NAME = "20261213000000_signed_in_only.sql";
const MIGRATION = `migrations/${NAME}`;
const ROLLBACK = "rollbacks/20261213000000_signed_in_only.down.sql";
const BEFORE = fs.readdirSync(path.join(HERE, "..", "migrations")).filter((f) => f.endsWith(".sql") && f < NAME).sort().at(-1);
/** What anon may still do: read the campuses, and the three calls the signed-out pages make. */
const ANON_TABLES = ["universities"];
const ANON_FUNCTIONS = ["allowed_email_domains()", "business_invite_lookup(text)", "university_for_email(text)"];
const check = (cond, message) => {
  if (!cond) throw new Error(message);
};

/** Every privilege `role` holds in `public` (tables, columns, sequences, functions; extension functions left out), as sorted strings. */
async function privileges(db, role) {
  const rows = async (q) => (await db.query(q, [role])).rows.map((r) => r.p);
  const tables = await rows(`
    select format('table %s %s', c.relname, p.priv) as p
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p(priv)
    where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f') and c.relname <> '_anon_access_before_79'
      and has_table_privilege($1, c.oid, p.priv)`);
  const columns = await rows(`
    select format('column %s.%s %s', c.relname, a.attname, p.priv) as p
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    cross join (values ('SELECT'), ('INSERT'), ('UPDATE')) p(priv)
    where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f') and c.relname <> '_anon_access_before_79'
      and has_column_privilege($1, c.oid, a.attnum, p.priv)`);
  const sequences = await rows(`
    select format('sequence %s %s', c.relname, p.priv) as p
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    cross join (values ('USAGE'), ('SELECT'), ('UPDATE')) p(priv)
    where n.nspname = 'public' and c.relkind = 'S' and has_sequence_privilege($1, c.oid, p.priv)`);
  const functions = await rows(`
    select format('function %s', regexp_replace(f.oid::regprocedure::text, '^public\\.', '')) as p
    from pg_proc f join pg_namespace n on n.oid = f.pronamespace
    where n.nspname = 'public' and has_function_privilege($1, f.oid, 'execute')
      and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = f.oid and d.deptype = 'e')`);
  return [...tables, ...columns, ...sequences, ...functions].sort();
}

const same = (a, b, what) => {
  const missing = a.filter((x) => !b.includes(x));
  const extra = b.filter((x) => !a.includes(x));
  check(missing.length === 0 && extra.length === 0, `${what}: lost ${missing.slice(0, 8).join(", ") || "nothing"}; gained ${extra.slice(0, 8).join(", ") || "nothing"}`);
};

/** The signed-out role is closed: what it may still do is exactly the allowed list. */
const closedToAnon = (anon) => {
  const allowed = [...ANON_TABLES.map((t) => `table ${t} SELECT`), ...ANON_FUNCTIONS.map((f) => `function ${f}`)];
  // universities' columns show as readable through its table-wide SELECT.
  const extra = anon.filter((p) => !allowed.includes(p) && !/^column universities\.\S+ SELECT$/.test(p));
  check(extra.length === 0, `anon can still: ${extra.slice(0, 12).join(", ")}${extra.length > 12 ? ` (+${extra.length - 12})` : ""}`);
  for (const a of allowed) check(anon.includes(a), `anon lost ${a}`);
};

for (const live of [true, false]) {
  const tag = live ? "[production's order] " : "[repo order] ";
  const { db, mk, as, asAnon, asService } = await boot({ upTo: BEFORE, live });
  const ids = {};
  ids.maya = await mk("maya@txstate.edu", "Maya Torres");
  ids.leo = await mk("leo@txstate.edu", "Leo Park");
  const txstate = (await db.query("select id from public.universities where email_domain = 'txstate.edu'")).rows[0].id;
  // A public post, as before the migration: signed-out visitors can read it there.
  ids.post = await as(ids.maya, async () => (await db.query("insert into public.feed_posts (author_id, kind, body, audience, university_id) values ($1, 'post', 'Sunset at the river', 'global', $2) returning id", [ids.maya, txstate])).rows[0].id);

  await expectOk(`${tag}before 79: a signed-out visitor reads a public post and a profile`, async () => {
    await asAnon(async () => {
      check((await db.query("select id from public.feed_posts where id = $1", [ids.post])).rows.length === 1, "post not visible");
      check((await db.query("select id, full_name from public.profiles where id = $1", [ids.maya])).rows.length === 1, "profile not visible");
    });
  });

  const before = {};
  for (const role of ["anon", "authenticated", "service_role"]) before[role] = await privileges(db, role);

  await expectOk(`${tag}79 applies`, () => db.exec(read(MIGRATION)));

  const after = {};
  for (const role of ["anon", "authenticated", "service_role"]) after[role] = await privileges(db, role);

  await expectOk(`${tag}anon keeps only the universities list and the three sign-up calls (was ${before.anon.length} privileges)`, async () => closedToAnon(after.anon));
  await expectOk(`${tag}signed-in students and the service role keep exactly what they had`, async () => {
    same(before.authenticated, after.authenticated, "authenticated");
    same(before.service_role, after.service_role, "service_role");
  });

  await expectError(`${tag}signed out: posts refused`, () => asAnon(() => db.query("select id from public.feed_posts")), "permission denied");
  await expectError(`${tag}signed out: profiles refused (column grants gone too)`, () => asAnon(() => db.query("select id, full_name from public.profiles")), "permission denied");
  await expectError(`${tag}signed out: comments refused`, () => asAnon(() => db.query("select id from public.post_comments")), "permission denied");
  await expectError(`${tag}signed out: apartments refused`, () => asAnon(() => db.query("select id from public.apartments")), "permission denied");
  await expectError(`${tag}signed out: events refused`, () => asAnon(() => db.query("select id from public.events")), "permission denied");
  await expectError(`${tag}signed out: the discover feed refused`, () => asAnon(() => db.query("select * from public.discover_feed(null, 10, 0)")), "permission denied");
  await expectError(`${tag}signed out: follower counts refused`, () => asAnon(() => db.query("select * from public.follow_stats(array[$1]::uuid[])", [ids.maya])), "permission denied");
  await expectError(`${tag}signed out: counting a view refused`, () => asAnon(() => db.query("select public.record_view('post', $1, 'visitor')", [ids.post])), "permission denied");
  await expectError(`${tag}signed out: writing a post refused`, () => asAnon(() => db.query("insert into public.feed_posts (author_id, kind, body) values ($1, 'post', 'x')", [ids.maya])), "permission denied");
  await expectOk(`${tag}signed out: the sign-up pages still read the campuses and the allowed domains`, async () => {
    await asAnon(async () => {
      check((await db.query("select email_domain from public.universities where email_domain = 'txstate.edu'")).rows.length === 1, "universities");
      check((await db.query("select public.allowed_email_domains() as d")).rows[0].d.includes("txstate.edu"), "allowed_email_domains");
      check((await db.query("select public.university_for_email('new@txstate.edu') as u")).rows[0].u === txstate, "university_for_email");
      check((await db.query("select * from public.business_invite_lookup('no-such-token')")).rows.length <= 1, "business_invite_lookup");
    });
  });

  await expectOk(`${tag}signed in: a student reads the post, profiles, the discover feed and follower counts, and posts`, async () => {
    await as(ids.leo, async () => {
      check((await db.query("select id from public.feed_posts where id = $1", [ids.post])).rows.length === 1, "post");
      check((await db.query("select id, full_name from public.profiles where id = $1", [ids.maya])).rows.length === 1, "profile");
      await db.query("select * from public.discover_feed(null, 10, 0)");
      await db.query("select * from public.follow_stats(array[$1]::uuid[])", [ids.maya]);
      await db.query("insert into public.feed_posts (author_id, kind, body, audience, university_id) values ($1, 'post', 'First day', 'campus', $2)", [ids.leo, txstate]);
    });
  });
  await expectOk(`${tag}service role: reads everything as before`, async () => {
    await asService(async () => check((await db.query("select count(*)::int as n from public.feed_posts")).rows[0].n === 2, "service role count"));
  });
  await expectError(`${tag}the record of what anon had is closed to the API`, () => as(ids.leo, () => db.query("select * from public._anon_access_before_79")), "permission denied");

  await expectOk(`${tag}a table and sequence made later start closed to anon and open to students; a function left open is caught`, async () => {
    await db.exec(`create table public._probe_79 (id bigserial primary key, note text); alter table public._probe_79 enable row level security;
      create policy probe_read on public._probe_79 for select using (true);
      create function public._probe_79_fn() returns int language sql as $$ select 1 $$;`);
    const anonCan = (await db.query(`select has_table_privilege('anon', 'public._probe_79', 'select') t, has_sequence_privilege('anon', 'public._probe_79_id_seq', 'usage') s`)).rows[0];
    const authCan = (await db.query(`select has_table_privilege('authenticated', 'public._probe_79', 'select') t, has_function_privilege('authenticated', 'public._probe_79_fn()', 'execute') f, has_function_privilege('service_role', 'public._probe_79_fn()', 'execute') s`)).rows[0];
    // A migration that forgets `revoke all on function … from public, anon` fails the whole-repo check at the end.
    let caught = false;
    try { closedToAnon(await privileges(db, "anon")); } catch (e) { caught = /_probe_79_fn/.test(e.message); }
    await db.exec("revoke all on function public._probe_79_fn() from public, anon; grant execute on function public._probe_79_fn() to authenticated;");
    const closedAfterRevoke = !(await db.query(`select has_function_privilege('anon', 'public._probe_79_fn()', 'execute') f`)).rows[0].f;
    await db.exec("drop function public._probe_79_fn(); drop table public._probe_79;");
    check(!anonCan.t && !anonCan.s, `anon: ${JSON.stringify(anonCan)}`);
    check(authCan.t && authCan.f && authCan.s, `students / service role: ${JSON.stringify(authCan)}`);
    check(caught, "an open function was not caught");
    check(closedAfterRevoke, "the usual revoke did not close it");
  });

  await expectOk(`${tag}a second apply changes nothing`, async () => {
    await db.exec(read(MIGRATION));
    same(after.anon, await privileges(db, "anon"), "anon");
    same(after.authenticated, await privileges(db, "authenticated"), "authenticated");
  });

  await expectOk(`${tag}the rollback gives anon back exactly what it had, and the others keep theirs`, async () => {
    await db.exec(read(ROLLBACK));
    same(before.anon, await privileges(db, "anon"), "anon");
    same(before.authenticated, await privileges(db, "authenticated"), "authenticated");
    same(before.service_role, await privileges(db, "service_role"), "service_role");
    check((await db.query("select to_regclass('public._anon_access_before_79') r")).rows[0].r === null, "record left behind");
  });
  await expectOk(`${tag}after the rollback a signed-out visitor reads the public post again, and a new function is open to them`, async () => {
    await asAnon(async () => check((await db.query("select id from public.feed_posts where id = $1", [ids.post])).rows.length === 1, "post"));
    await db.exec("create function public._probe_79_fn() returns int language sql as $$ select 1 $$;");
    const open = (await db.query("select has_function_privilege('anon', 'public._probe_79_fn()', 'execute') f")).rows[0].f;
    await db.exec("drop function public._probe_79_fn();");
    check(open, "new function closed");
  });
  await expectOk(`${tag}79 applies again after the rollback`, async () => {
    await db.exec(read(MIGRATION));
    closedToAnon(await privileges(db, "anon"));
    same(before.authenticated, await privileges(db, "authenticated"), "authenticated");
  });
}

// Every migration in the repo, this one and any later: nothing reopens to signed-out visitors.
for (const live of [true, false]) {
  const tag = live ? "[production's order] " : "[repo order] ";
  const { db } = await boot({ live });
  await expectOk(`${tag}with every migration applied, anon still reaches only the universities list and the three sign-up calls`, async () => closedToAnon(await privileges(db, "anon")));
}

done("SIGNED-IN-ONLY");
