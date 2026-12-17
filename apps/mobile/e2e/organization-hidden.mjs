// What a student's app holds of an organization account, for the flows that look at it shown, hidden under screens
// left open, and shown again (e2e/flows/07-organization-shown.yaml, 08-organization-hidden.yaml and
// 09-organization-missed.yaml). Staging only: it refuses production's ref and any project not named as staging.
// mail: none: it signs in accounts that exist and sends nothing.
//
// It needs migration 82 on staging and the accounts of supabase/tests/staging/organization-e2e-accounts.mjs with the
// organization open and a post of its own, which the website's walk leaves when stopped there:
//   STOP_AFTER="it likes a student's post and comments on it" … node apps/web/e2e/organization-accounts.mjs
//
//   SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=<ref> node apps/mobile/e2e/organization-hidden.mjs seed
//       # the organization's Reel and three Stories, and the student Cara: she follows it, likes its Reel and Bob's post (not its
//       # post: a like from a screen left open must be a new one), saved its post and Bob's, commented on its post, and
//       # sent its post to Bob as a card in a chat. Run it again after `show`: it puts back what a flow took.
//   eval "$(… organization-hidden.mjs values)"   # ORG, ORG_FIRST, ORG_POST_TEXT, REEL_TEXT, ORG_POST, REEL, ORG_PROFILE, CHAT for the flows
//   xcrun simctl openurl booted "$(… organization-hidden.mjs login)"   # signs Cara in, in the running app (dev-login)
//   … organization-hidden.mjs hide | show    # staff hide the organization or show it again, by the function behind the
//                                            # console's and the portal's Hide and Restore (those buttons:
//                                            # apps/web/e2e/organization-hide.mjs). The database announces it, and an
//                                            # app that listens drops what the organization posted, or takes it back.
//   … organization-hidden.mjs hide --unannounced
//       # the same closing as a phone that was asleep meets it: nothing is announced, so the app keeps its screens and
//       # learns of it from the database's refusal. The row is written past the API with the announcement's trigger off
//       # for that one transaction (staging only; the trigger is on again when it ends, whether or not it succeeded).
//   … organization-hidden.mjs rows           # what Cara's taps left: her likes, comments and save on what it posted, her chats with it
import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { passSecondFactor } from "../../../supabase/tests/staging/mfa.mjs";

const REF = process.env.STAGING_SUPABASE_REF, TOKEN = process.env.SUPABASE_ACCESS_TOKEN;
if (!REF || !TOKEN) throw new Error("Set STAGING_SUPABASE_REF and SUPABASE_ACCESS_TOKEN");
if (REF === "dskbzoqreandwwpxiplh") throw new Error("This tool writes as test accounts and hides an organization: it never runs against production.");
const mgmt = async (path, body) => {
  const r = await fetch(`https://api.supabase.com${path}`, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`the Management API answered ${r.status}`);
  return r.json();
};
const project = await mgmt(`/v1/projects/${REF}`);
if (!/staging/i.test(project.name)) throw new Error(`Refusing: project "${project.name}" is not named as a staging project.`);
const STATE = new URL("../../../supabase/tests/staging/.organization-e2e.json", import.meta.url);
if (!fs.existsSync(STATE)) throw new Error("No accounts: run supabase/tests/staging/organization-e2e-accounts.mjs create first.");
const S = JSON.parse(fs.readFileSync(STATE, "utf8"));
if (!S.url.includes(REF)) throw new Error("The state file is another project's.");
const A = S.accounts, ORG = A.org.id, CARA = A.cara.id;
const sql = (query) => mgmt(`/v1/projects/${REF}/database/query`, { query });
const lit = (v) => `'${String(v).replace(/'/g, "''")}'`;
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.code ?? ""} ${r.error.message}`); return r.data; };

async function as(key) {
  const c = createClient(S.url, S.anon, { auth: { persistSession: false, autoRefreshToken: false } });
  // The organization's sign-in address may have moved to its university one (the website's walk does that): try both.
  let r = await c.auth.signInWithPassword({ email: A[key].email, password: A[key].password });
  if (r.error && key === "org" && S.codes?.for) r = await c.auth.signInWithPassword({ email: S.codes.for, password: A[key].password });
  if (r.error) throw new Error(`${key}: ${r.error.message}`);
  if (A[key].totp) await passSecondFactor(c, A[key].totp);
  return c;
}
/** What the organization posted, read past row-level security: its newest post and its Reel. */
async function posted() {
  const rows = await sql(`select id, kind, body from public.feed_posts where author_id = ${lit(ORG)} order by created_at desc`);
  return { post: rows.find((p) => p.kind === "post"), reel: rows.find((p) => p.kind === "reel") };
}

/** The chat that holds Cara's card of a post, or null. */
async function card(postId) {
  const [row] = await sql(`select conversation_id from public.messages where sender_id = ${lit(CARA)} and shared_post ->> 'target_id' = ${lit(postId)} order by created_at limit 1`);
  return row?.conversation_id ?? null;
}

const [command, option] = process.argv.slice(2);
if (command === "seed") {
  let { post, reel } = await posted();
  if (!post) throw new Error("The organization has no Orbit post: run the website's walk with STOP_AFTER first (this file's header).");
  if (!reel) {
    // A Reel written by the account itself: one video, in the shape the upload flow stores (it does not play).
    const org = await as("org");
    must(await org.from("feed_posts").insert({ author_id: ORG, kind: "reel", body: `Robotics demo reel ${S.run}`, videos: [{ media_id: "11111111-1111-1111-1111-111111111111", playback_id: `pb${S.run}`, poster_url: null, width: 720, height: 1280, duration_seconds: 12 }] }), "its Reel");
    ({ reel } = await posted());
  }
  // A Story's photo must be its author's own upload, so these are written past the API, as the rehearsal script does.
  // Three of them: a photo Story lasts a few seconds, and flow 07 has to reach its Pause button while one is still up.
  await sql(`insert into public.stories (author_id, kind, image_url) select ${lit(ORG)}, 'photo', 'https://x.example/organization-hidden-${S.run}-' || n || '.jpg'
    from generate_series(1, greatest(0, 3 - (select count(*)::int from public.stories where author_id = ${lit(ORG)}))) n`);
  // Cara, through the tables and shapes of the apps' own queries (likePost, toggleSaved, addComment, followUser).
  const cara = await as("cara");
  for (const target of [reel.id, S.ids.post]) must(await cara.from("post_likes").upsert({ user_id: CARA, target_type: "post", target_id: target }, { onConflict: "target_type,target_id,user_id", ignoreDuplicates: true }), "a like");
  must(await cara.from("post_likes").delete().eq("user_id", CARA).eq("target_type", "post").eq("target_id", post.id), "no like of its post");
  for (const target of [post.id, S.ids.post]) {
    const has = must(await cara.from("saved_listings").select("target_id").eq("user_id", CARA).eq("target_type", "post").eq("target_id", target), "saved?");
    if (!has.length) must(await cara.from("saved_listings").insert({ user_id: CARA, target_type: "post", target_id: target }), "a save");
  }
  const said = must(await cara.from("post_comments").select("id").eq("user_id", CARA).eq("target_id", post.id), "comments?");
  if (!said.length) must(await cara.from("post_comments").insert({ user_id: CARA, target_type: "post", target_id: post.id, body: `Count me in ${S.run}`, parent_id: null }), "a comment");
  const followed = await cara.from("follows").insert({ follower_id: CARA, followee_id: ORG });
  if (followed.error && followed.error.code !== "23505") throw new Error(`a follow: ${followed.error.message}`);
  // A chat with Bob that holds the organization's post as a card, in the shape the share sheet sends (sendMessage's
  // `shared_post`, a snapshot of the post as it was).
  const chat = must(await cara.rpc("get_or_create_direct_conversation", { p_other_user_id: A.bob.id }), "a chat with Bob");
  if (!(await card(post.id))) {
    must(await cara.from("messages").insert({ conversation_id: chat, sender_id: CARA, content: "", shared_post: { target_type: "post", target_id: post.id, kind: "post", path: `/posts/${post.id}`, title: null, caption: post.body, image_url: null, author: { id: ORG, name: A.org.name, avatar_url: null } } }), "a card of its post");
  }
  console.log("seeded: its post, Reel and Stories; Cara follows it, likes its Reel and Bob's post, saved its post and Bob's, commented on its post, sent its post to Bob as a card");
} else if (command === "values") {
  const { post, reel } = await posted();
  if (!post || !reel) throw new Error("Nothing to read yet: run `seed` first.");
  const chat = await card(post.id);
  if (!chat) throw new Error("No chat card yet: run `seed` again.");
  const q = (v) => `'${String(v).replace(/'/g, `'\\''`)}'`;
  for (const [k, v] of Object.entries({ ORG: A.org.name, ORG_FIRST: A.org.name.split(" ")[0], ORG_POST_TEXT: post.body, REEL_TEXT: reel.body, ORG_POST: post.id, REEL: reel.id, ORG_PROFILE: ORG, CHAT: chat })) console.log(`export ${k}=${q(v)}`);
} else if (command === "login") {
  console.log(`exp://127.0.0.1:${process.env.METRO_PORT ?? 8082}/--/dev-login?email=${encodeURIComponent(A.cara.email)}&password=${encodeURIComponent(A.cara.password)}&to=%2F&theme=light`);
} else if (command === "hide" && option === "--unannounced") {
  // One transaction: a failure anywhere leaves the trigger as it was.
  await sql(`begin;
alter table public.organizations disable trigger organizations_announce_visibility;
update public.organizations set status = 'hidden' where id = ${lit(S.ids.organization)};
alter table public.organizations enable trigger organizations_announce_visibility;
commit;`);
  const [row] = await sql(`select o.status, o.verified, (select tgenabled from pg_trigger where tgrelid = 'public.organizations'::regclass and tgname = 'organizations_announce_visibility') as trigger from public.organizations o where o.id = ${lit(S.ids.organization)}`);
  if (row.trigger !== "O") throw new Error(`the announcement's trigger is not on again (${row.trigger}): enable it before anything else runs`);
  console.log(`hide, unannounced: the organization is ${row.status}${row.verified ? ", verified" : ", not verified"}; the announcement's trigger is on again`);
} else if (command === "hide" || command === "show") {
  if (option) throw new Error(`unknown option ${option}`);
  const staff = await as("staff");
  const r = must(await staff.rpc("events_console_set_organization", { p_org: S.ids.organization, p_verified: null, p_status: command === "hide" ? "hidden" : "active", p_note: `App check ${S.run}: ${command}` }), command);
  console.log(`${command}: the organization is ${r.status}${r.verified ? ", verified" : ", not verified"}`);
} else if (command === "rows") {
  const { post, reel } = await posted();
  const count = (table, target) => `(select count(*)::int from public.${table} where user_id = ${lit(CARA)} and target_id = ${lit(target)})`;
  const [row] = await sql(`select ${count("post_likes", post.id)} as like_of_its_post, ${count("post_likes", reel.id)} as like_of_its_reel, ${count("post_comments", post.id)} as comments_on_its_post, ${count("saved_listings", post.id)} as save_of_its_post, (select count(*)::int from public.story_likes l join public.stories s on s.id = l.story_id where l.user_id = ${lit(CARA)} and s.author_id = ${lit(ORG)}) as likes_of_its_story, (select count(*)::int from public.conversation_members a join public.conversation_members b using (conversation_id) where a.user_id = ${lit(CARA)} and b.user_id = ${lit(ORG)}) as chats_with_it`);
  console.log(JSON.stringify(row));
} else {
  console.error("usage: organization-hidden.mjs seed | values | login | hide [--unannounced] | show | rows");
  process.exit(2);
}
