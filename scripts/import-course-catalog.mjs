#!/usr/bin/env node
// Loads a university's course catalog (migration 84), so the sign-up flow's course step picks courses instead of taking
// typed codes. Read-only unless --apply is given. It sends no email, ever: mail: none.
//
//   node scripts/import-course-catalog.mjs <file> --domain txstate.edu
//       # reads the file and reports what it holds. Needs nothing, changes nothing.
//   SUPABASE_ACCESS_TOKEN=… SUPABASE_PROJECT_REF=<ref> node scripts/import-course-catalog.mjs <file> --domain txstate.edu
//       # the same, plus what the project has for that university now. Changes nothing.
//   SUPABASE_ACCESS_TOKEN=… SUPABASE_PROJECT_REF=<ref> node scripts/import-course-catalog.mjs <file> --domain txstate.edu --apply [--replace]
//       # writes the catalog through course_catalog_import(): a course already there gets its title; with --replace,
//       # courses the file does not list are removed.
//
// Every argument is explicit on purpose: there is no default project, so the script cannot be pointed at production by
// accident. With --apply on the production project it is a production write and needs the owner's approval first
// (root CLAUDE.md). The token goes on the command line for this one command and is never printed.
//
// The file is the university's own course list, as JSON ([{ "code": "CS 3358", "title": "Data Structures" }, …]) or as
// CSV with a header row naming a `code` and a `title` column (a `subject` and a `number` column are joined into the
// code when there is no `code`). Take it from the registrar's published catalog; this script fetches nothing itself.
// A class on a profile keeps its own code and title, so loading or replacing a catalog never changes anyone's classes.
import fs from "node:fs";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};
const file = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--domain");
const domain = (option("--domain") ?? "").trim().toLowerCase();
const apply = flag("--apply");
const replace = flag("--replace");
const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = (process.env.SUPABASE_PROJECT_REF ?? "").trim();

function die(message) {
  console.error(`\n  ✗ ${message}\n`);
  process.exit(1);
}
if (!file || !domain) die("Usage: node scripts/import-course-catalog.mjs <file.json|file.csv> --domain <university email domain> [--apply] [--replace]");
if (!fs.existsSync(file)) die(`No such file: ${file}`);
if (apply && (!token || !ref)) die("--apply needs SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF.");

/** One CSV line into its cells: quoted cells may hold commas and doubled quotes. */
function cells(line) {
  const out = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { out.push(cell); cell = ""; }
    else cell += ch;
  }
  out.push(cell);
  return out.map((c) => c.trim());
}

function readCourses(path) {
  const text = fs.readFileSync(path, "utf8").replace(/^﻿/, "");
  if (/\.json$/i.test(path)) {
    const data = JSON.parse(text);
    if (!Array.isArray(data)) die("The JSON file must be a list of { code, title }.");
    return data.map((row) => ({ code: String(row?.code ?? ""), title: String(row?.title ?? "") }));
  }
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const header = cells(lines[0] ?? "").map((h) => h.toLowerCase());
  const at = (name) => header.indexOf(name);
  if (at("title") < 0 || (at("code") < 0 && (at("subject") < 0 || at("number") < 0))) die("The CSV file needs a header row with `title` and either `code` or `subject` and `number`.");
  return lines.slice(1).map((line) => {
    const row = cells(line);
    const code = at("code") >= 0 ? row[at("code")] : `${row[at("subject")] ?? ""} ${row[at("number")] ?? ""}`;
    return { code: code ?? "", title: row[at("title")] ?? "" };
  });
}

/** The code as profile_classes keeps it (normalizeClassCode in packages/shared): "cs3358" is "CS 3358". */
const tidyCode = (code) => code.trim().replace(/\s+/g, " ").toUpperCase().replace(/^([A-Z&]+)(\d)/, "$1 $2");
const codeOk = (code) => code.length >= 2 && code.length <= 16 && /^[A-Z0-9][A-Z0-9 .&-]*[A-Z0-9]$/.test(code);

const raw = readCourses(file);
const byCode = new Map();
let refused = 0;
for (const row of raw) {
  const code = tidyCode(row.code);
  const title = row.title.replace(/\s+/g, " ").trim();
  if (!codeOk(code) || title.length < 1 || title.length > 160) { refused++; continue; }
  byCode.set(code, title);
}
const courses = [...byCode].map(([code, title]) => ({ code, title }));
console.log(`\n  ${file}: ${raw.length} rows, ${courses.length} courses to load${refused ? `, ${refused} the catalog would refuse (a code that is not one, or no title)` : ""}${raw.length - refused - courses.length ? `, ${raw.length - refused - courses.length} repeated` : ""}.`);
if (courses.length === 0) die("Nothing to load.");
console.log(`  The first: ${courses.slice(0, 3).map((c) => `${c.code} ${c.title}`).join(" · ")}`);
if (!token || !ref) {
  console.log("  No project named (SUPABASE_ACCESS_TOKEN, SUPABASE_PROJECT_REF): the file was read and nothing else was done.\n");
  process.exit(0);
}

async function sql(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`database/query → ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : [];
}
/** A text literal no value can break out of: a dollar quote whose tag the value does not contain. */
function literal(value) {
  let tag = "c";
  while (value.includes(`$${tag}$`)) tag += "x";
  return `$${tag}$${value}$${tag}$`;
}

try {
  const project = await (await fetch(`https://api.supabase.com/v1/projects/${ref}`, { headers: { Authorization: `Bearer ${token}` } })).json();
  const [university] = await sql(`select id, name from public.universities where lower(email_domain) = ${literal(domain)}`);
  if (!university) die(`Project ${project?.name ?? ref} has no university with the email domain ${domain}.`);
  const ready = await sql("select to_regprocedure('public.course_catalog_import(uuid, jsonb, boolean)') is not null as ok");
  if (!ready[0]?.ok) die(`Project ${project?.name ?? ref} does not have migration 84 (the sign-up flow) yet.`);
  const [{ n: before }] = await sql(`select count(*)::int as n from public.course_catalog where university_id = ${literal(university.id)}::uuid`);
  console.log(`  ${project?.name ?? ref}: ${university.name} has ${before} courses in its catalog now.`);
  if (!apply) {
    console.log(`  Nothing was changed. With --apply${replace ? " --replace" : ""}: ${courses.length} courses saved${replace ? ", and courses the file does not list removed" : ""}.\n`);
    process.exit(0);
  }
  const [{ result }] = await sql(`select public.course_catalog_import(${literal(university.id)}::uuid, ${literal(JSON.stringify(courses))}::jsonb, ${replace ? "true" : "false"}) as result`);
  console.log(`  ✓ saved ${result.saved}, skipped ${result.skipped}, removed ${result.removed}; ${university.name} now has ${result.total} courses.\n`);
} catch (error) {
  die(error instanceof Error ? error.message : String(error));
}
