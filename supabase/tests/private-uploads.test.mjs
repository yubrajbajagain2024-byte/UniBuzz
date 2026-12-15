// Migrations 80 and 81 (uploaded photos are private) against PGlite, in production's order (CampConnect Admin's
// moderation and staff list included) and in this repo's. 80: through the API (which is what Storage asks before it
// signs a link) a file is read by its uploader, by a signed-in person who can see something that shows it, and by staff
// signed in with their second factor; never signed out. A post's audience, a block, moderation, a story's expiry and a
// chat's members all decide, as each table's own row-level security does. Listing a folder names only what the reader
// could open. The bucket stays public with 80 alone; 81 makes it private. Both re-run; their rollbacks, 81's first,
// bring back migration 60's uploader-only rule and the public bucket.
// Usage: node supabase/tests/private-uploads.test.mjs
import { boot, read, expectOk, done } from "./harness.mjs";

const MIGRATION = "migrations/20261214000000_private_uploads.sql";
const ROLLBACK = "rollbacks/20261214000000_private_uploads.down.sql";
const BUCKET = "migrations/20261215000000_uploads_bucket_private.sql";
const BUCKET_ROLLBACK = "rollbacks/20261215000000_uploads_bucket_private.down.sql";
const BASE = "https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/uploads/";
const url = (name) => BASE + name;
const check = (cond, message) => { if (!cond) throw new Error(message); };

for (const live of [true, false]) {
  const order = live ? "production's order" : "repo order";
  console.log(`${order}:`);
  const { db, mk, as, asAnon } = await boot({ live });
  const one = async (p) => (await p).rows[0];
  const TX = (await one(db.query("select id from public.universities where email_domain = 'txstate.edu'"))).id;

  const ANA = await mk("ana@txstate.edu", "Ana Alvarez"); // the author
  const BO = await mk("bo@txstate.edu", "Bo Brooks"); // Ana's friend
  const CY = await mk("cy@txstate.edu", "Cy Chen"); // a stranger on campus
  const DEE = await mk("dee@txstate.edu", "Dee Diaz"); // someone Ana blocks
  for (const [a, b] of [[ANA, BO], [BO, ANA]]) await as(a, () => db.query("insert into public.follows (follower_id, followee_id) values ($1, $2)", [a, b]));
  await as(ANA, () => db.query("insert into public.blocks (blocker_id, blocked_id) values ($1, $2)", [ANA, DEE]));

  /** A file in the uploads bucket, uploaded by `owner`. */
  const file = async (name, owner) => { await db.query("insert into storage.objects (bucket_id, name, owner, owner_id) values ('uploads', $1, $2::uuid, $3)", [name, owner, owner]); return name; };
  /** Can this person read the file through the API (which Storage asks before signing a link)? */
  const reads = async (who, name, opts) => (await as(who, () => db.query("select 1 from storage.objects where bucket_id = 'uploads' and name = $1", [name]), opts)).rows.length === 1;
  const readsSignedOut = async (name) => (await asAnon(() => db.query("select 1 from storage.objects where bucket_id = 'uploads' and name = $1", [name]))).rows.length === 1;
  const post = async (author, audience, names) => (await one(db.query("insert into public.feed_posts (author_id, university_id, kind, body, audience, images) values ($1, $2, 'post', 'Photos', $3, $4) returning id", [author, TX, audience, names.map(url)]))).id;

  const isPublic = async () => (await one(db.query("select public from storage.buckets where id = 'uploads'"))).public;
  await expectOk(`[${order}] 80 leaves the bucket public, 81 makes it private, and both re-run cleanly`, async () => {
    await db.exec(read(BUCKET_ROLLBACK));
    check((await isPublic()) === true, "81's rollback left it private");
    await db.exec(read(MIGRATION));
    check((await isPublic()) === true, "80 alone made the bucket private (older app builds load stored addresses)");
    await db.exec(read(BUCKET));
    await db.exec(read(BUCKET));
    check((await isPublic()) === false, "81 left it public");
  });

  const gPhoto = await file(`posts/${ANA}/global.jpg`, ANA);
  const fPhoto = await file(`posts/${ANA}/friends.jpg`, ANA);
  const unposted = await file(`posts/${ANA}/draft.jpg`, ANA);
  const gPost = await post(ANA, "global", [gPhoto]);
  await post(ANA, "friends", [fPhoto]);

  await expectOk(`[${order}] signed out, no file is readable, not even a public post's`, async () => {
    for (const name of [gPhoto, fPhoto, unposted]) check(!(await readsSignedOut(name)), name);
  });
  await expectOk(`[${order}] the uploader reads every file of theirs, one no post shows included`, async () => {
    for (const name of [gPhoto, fPhoto, unposted]) check(await reads(ANA, name), name);
  });
  await expectOk(`[${order}] a Global post's photo: any signed-in student; not someone the author blocked`, async () => {
    check(await reads(BO, gPhoto), "friend");
    check(await reads(CY, gPhoto), "stranger");
    check(!(await reads(DEE, gPhoto)), "the blocked person reads it");
  });
  await expectOk(`[${order}] a Friends-only post's photo: friends only`, async () => {
    check(await reads(BO, fPhoto), "friend kept out");
    check(!(await reads(CY, fPhoto)), "a stranger reads it");
  });
  await expectOk(`[${order}] a file no post shows is its uploader's alone`, async () => {
    for (const who of [BO, CY]) check(!(await reads(who, unposted)), "someone else reads an unposted file");
  });
  await expectOk(`[${order}] listing someone's folder names only what the reader could open`, async () => {
    const names = async (who) => (await as(who, () => db.query("select name from storage.objects where bucket_id = 'uploads' and name like $1 order by name", [`posts/${ANA}/%`]))).rows.map((r) => r.name);
    check(JSON.stringify(await names(CY)) === JSON.stringify([gPhoto]), `stranger lists ${JSON.stringify(await names(CY))}`);
    check(JSON.stringify(await names(BO)) === JSON.stringify([fPhoto, gPhoto]), `friend lists ${JSON.stringify(await names(BO))}`);
  });
  await expectOk(`[${order}] a deleted post takes its photo out of everyone's reach but the uploader's`, async () => {
    const name = await file(`posts/${ANA}/gone.jpg`, ANA);
    const id = await post(ANA, "global", [name]);
    check(await reads(CY, name), "not readable while posted");
    await db.query("delete from public.feed_posts where id = $1", [id]);
    check(!(await reads(CY, name)), "readable after the post went");
    check(await reads(ANA, name), "the uploader lost it");
  });

  await expectOk(`[${order}] a profile photo: everyone signed in while it is the photo; the old one goes back to its owner`, async () => {
    const old = await file(`avatars/${ANA}/old.jpg`, ANA);
    const now = await file(`avatars/${ANA}/now.jpg`, ANA);
    await db.query("update public.profiles set avatar_url = $2 where id = $1", [ANA, url(old)]);
    check(await reads(CY, old), "the current photo is closed");
    await db.query("update public.profiles set avatar_url = $2 where id = $1", [ANA, url(now)]);
    check(await reads(CY, now) && !(await reads(CY, old)), "the replaced photo is still open, or the new one closed");
    check(!(await readsSignedOut(now)), "signed out reads a profile photo");
  });

  await expectOk(`[${order}] a story's photo: its audience until it expires`, async () => {
    const name = await file(`stories/${ANA}/s.jpg`, ANA);
    const id = (await one(db.query("insert into public.stories (author_id, kind, image_url, audience) values ($1, 'photo', $2, 'global') returning id", [ANA, url(name)]))).id;
    check(await reads(CY, name), "a live story's photo is closed");
    await db.query("update public.stories set expires_at = now() - interval '1 minute' where id = $1", [id]);
    check(!(await reads(CY, name)), "an expired story's photo is open");
    check(await reads(ANA, name), "the author lost it");
  });

  await expectOk(`[${order}] a listing's photo: signed-in students`, async () => {
    const name = await file(`apartments/${ANA}/a.jpg`, ANA);
    await db.query("insert into public.apartments (owner_id, title, description, price_per_month, address, university_id, images) values ($1, 'Room near campus', 'Quiet, furnished.', 700, '1 Elm St', $2, $3)", [ANA, TX, [url(name)]]);
    check(await reads(CY, name), "closed to a student");
    check(!(await readsSignedOut(name)), "open signed out");
  });

  await expectOk(`[${order}] a business's apartment: a teammate's photo opens for students, though the listing is the owner's`, async () => {
    const biz = (await one(db.query("insert into public.businesses (owner_id, name, status) values ($1, 'Elm Street Lofts', 'approved') returning id", [ANA]))).id;
    const name = await file(`apartments/${BO}/team.jpg`, BO);
    check(!(await reads(CY, name)), "open before any listing shows it");
    await db.query("insert into public.apartments (owner_id, business_id, title, description, price_per_month, address, university_id, images) values ($1, $2, 'Loft 2B', 'Bright, two rooms.', 900, '2 Elm St', $3, $4)", [ANA, biz, TX, [url(name)]]);
    check(await reads(CY, name), "the business listing's photo is closed");
  });

  await expectOk(`[${order}] a chat photo: the chat's members only`, async () => {
    const chat = (await as(ANA, () => one(db.query("select public.get_or_create_direct_conversation($1) as id", [BO])))).id;
    const name = await file(`messages/${ANA}/m.jpg`, ANA);
    await db.query("insert into public.messages (conversation_id, sender_id, content, image_url) values ($1, $2, 'Look', $3)", [chat, ANA, url(name)]);
    check(await reads(BO, name), "the other member is kept out");
    check(!(await reads(CY, name)), "someone outside the chat reads it");
  });

  await expectOk(`[${order}] a post shared into a chat: its picture opens for the chat's members, as the card shows it`, async () => {
    const chat = (await as(BO, () => one(db.query("select public.get_or_create_direct_conversation($1) as id", [CY])))).id;
    const snapshot = { target_type: "post", target_id: gPost, path: `/posts/${gPost}`, kind: "post", image_url: url(fPhoto) };
    await db.query("insert into public.messages (conversation_id, sender_id, content, shared_post) values ($1, $2, '', $3)", [chat, BO, JSON.stringify(snapshot)]);
    check(await reads(CY, fPhoto), "the shared card's picture is closed to the recipient");
    check(!(await reads(DEE, fPhoto)), "someone outside that chat reads it");
  });

  await expectOk(`[${order}] events and organizations: their pictures open for students who can see them`, async () => {
    const pic = await file(`events/${ANA}/e.jpg`, ANA);
    const logo = await file(`organizations/${ANA}/o.jpg`, ANA);
    const org = (await one(db.query("insert into public.organizations (university_id, name, avatar_url, verified) values ($1, 'Chess Club', $2, true) returning id", [TX, url(logo)]))).id;
    await db.query("insert into public.events (university_id, organization_id, source, title, starts_at, image_url) values ($1, $2, 'organization', 'Open mic', now() + interval '1 day', $3)", [TX, org, url(pic)]);
    check(await reads(CY, pic), "the event's picture is closed");
    check(await reads(CY, logo), "the organization's picture is closed");
  });

  await expectOk(`[${order}] Buzz: a published thread's photo opens for students; one held for review does not`, async () => {
    const shown = await file("buzz/anon/aaaa1111bbbb2222.jpg", ANA);
    const held = await file("buzz/anon/cccc3333dddd4444.jpg", ANA);
    const insert = (name, status) => db.query("insert into public.buzz_posts (author_id, alias, university_id, title, images, status) values ($1, 'Quiet Otter', $2, 'A photo from the quad', $3, $4)", [ANA, TX, [url(name)], status]);
    await insert(shown, "active");
    await insert(held, "held");
    check(await reads(CY, shown), "a published thread's photo is closed");
    check(!(await reads(CY, held)), "a held thread's photo is open");
    check(await reads(ANA, held), "the uploader lost their own file");
  });

  await expectOk(`[${order}] the rule's functions are not callable signed out`, async () => {
    for (const sql of ["select public.upload_visible('x')", "select public.upload_buzz_visible('x')", "select public.upload_staff_reader()"]) {
      try { await asAnon(() => db.query(sql)); throw new Error(`signed out was answered: ${sql}`); } catch (e) { if (!/permission denied/.test(e.message)) throw e; }
    }
  });

  if (live) {
    const OWNER = await mk("owner@txstate.edu", "Olivia Owner");
    await db.query("select public.admin_bootstrap_owner('owner@txstate.edu')");
    const MOD = await mk("mod@txstate.edu", "Mo Derator");
    await db.query("insert into public.staff (user_id, role, granted_by) values ($1, 'moderator', $2)", [MOD, OWNER]);
    const MFA = { aal: "aal2" };

    await expectOk(`[${order}] a post hidden by moderators: its photo leaves everyone but the author and the staff`, async () => {
      const name = await file(`posts/${ANA}/hidden.jpg`, ANA);
      const id = await post(ANA, "global", [name]);
      await db.exec("set app.moderation = 'on'");
      await db.query("update public.feed_posts set hidden_at = now(), hidden_reason = 'test' where id = $1", [id]);
      await db.exec("reset app.moderation");
      check(!(await reads(CY, name)), "a student reads a hidden post's photo");
      check(await reads(ANA, name), "the author lost it");
      check(await reads(MOD, name, MFA), "a moderator with the second factor is kept out");
      check(!(await reads(MOD, name)), "a moderator without the second factor reads it");
    });
    await expectOk(`[${order}] the staff exception needs the staff list: a student with a second factor reads nothing more`, async () => {
      check(!(await reads(CY, unposted, MFA)), "a student read an unposted file");
      check(await reads(MOD, unposted, MFA), "a moderator cannot open a file for review");
    });
    await expectOk(`[${order}] a staff member under an account-wide suspension loses the exception (migration 78)`, async () => {
      await db.query("insert into public.account_restrictions (user_id, reason) values ($1, 'Testing staff standing')", [MOD]);
      check(!(await reads(MOD, unposted, MFA)), "a suspended moderator reads it");
      await db.query("update public.account_restrictions set lifted_at = now() where user_id = $1", [MOD]);
      check(await reads(MOD, unposted, MFA), "lifting did not give it back");
    });
  }

  await expectOk(`[${order}] the rollbacks, 81's then 80's, make the bucket public again and drop the rule; both apply again`, async () => {
    await db.exec(read(BUCKET_ROLLBACK));
    check((await isPublic()) === true, "not public after 81's rollback");
    check(await reads(CY, gPhoto) && !(await reads(CY, unposted)), "81's rollback changed who reads what");
    await db.exec(read(ROLLBACK));
    check(!(await reads(CY, gPhoto)), "the API reads someone else's file after the rollback (migration 60's rule is uploader-only)");
    check(await reads(ANA, gPhoto), "the uploader lost their file");
    const left = await one(db.query("select count(*)::int as n from pg_proc where proname in ('upload_visible', 'upload_buzz_visible', 'upload_staff_reader')"));
    check(left.n === 0, "functions left behind");
    await db.exec(read(ROLLBACK));
    await db.exec(read(MIGRATION));
    await db.exec(read(BUCKET));
    check((await isPublic()) === false, "not private again");
    check(await reads(CY, gPhoto) && !(await reads(CY, unposted)), "the rule did not come back");
  });
  await db.close();
}

done("PRIVATE UPLOADS");
