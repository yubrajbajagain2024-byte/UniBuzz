// Unit tests for private uploads' addresses and links (src/uploads.ts, migration 80), offline: which addresses are
// uploads and which path each names, where the website loads one from, and the app's batch signer (one request for a
// screen's photos, links kept until shortly before they run out, refusals retried, nothing kept across a sign-out).
// Run: npm run test:shared
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

// The sources import their siblings without an extension, as the bundlers resolve them; this hook adds it (as in media.test.mjs).
register(
  `data:text/javascript,${encodeURIComponent(`
    export async function resolve(specifier, context, next) {
      const relative = specifier.startsWith("./") || specifier.startsWith("../");
      const bare = !/\\\\.[cm]?[jt]sx?$/.test(specifier);
      if (relative && bare && context.parentURL?.includes("/packages/shared/src/")) {
        try { return await next(specifier + ".ts", context); } catch { return next(specifier + "/index.ts", context); }
      }
      return next(specifier, context);
    }
  `)}`,
  import.meta.url,
);

const U = await import("../src/uploads.ts");
const UID = "6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f";
const BASE = "https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/uploads/";

test("uploadPathOf: the path an upload's stored address names; anything else is not an upload", () => {
  assert.equal(U.uploadPathOf(`${BASE}posts/${UID}/1700000000-ab12.jpg`), `posts/${UID}/1700000000-ab12.jpg`);
  assert.equal(U.uploadPathOf(`${BASE}buzz/anon/aaaa1111bbbb2222.webp?v=2#x`), "buzz/anon/aaaa1111bbbb2222.webp", "query and fragment dropped");
  assert.equal(U.uploadPathOf(`${BASE}avatars/${UID}/my%20photo.jpg`), `avatars/${UID}/my photo.jpg`, "decoded");
  assert.equal(U.uploadPathOf(`http://127.0.0.1:54321/storage/v1/object/public/uploads/items/${UID}/a.png`), `items/${UID}/a.png`, "a local project");
  for (const other of [
    null,
    undefined,
    "",
    "https://image.mux.com/abc/thumbnail.jpg",
    "https://lh3.googleusercontent.com/a/photo",
    "https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/sign/uploads/posts/x.jpg?token=t",
    "https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/message-media/c/u/f.jpg",
    "file:///var/mobile/photo.jpg",
    `${BASE}`,
    `${BASE}posts/../../secret.jpg`,
    `${BASE}posts/%2E%2E/x.jpg`,
    `${BASE}/etc/passwd`,
    `${BASE}posts//x.jpg`,
  ]) {
    assert.equal(U.uploadPathOf(other), null, String(other));
    assert.equal(U.isUploadUrl(other), false, String(other));
  }
  assert.equal(U.isUploadUrl(`${BASE}events/${UID}/e.jpg`), true);
});

test("uploadSrc: an upload loads from the site's own signing route; other addresses are unchanged", () => {
  assert.equal(U.uploadSrc(`${BASE}posts/${UID}/1.jpg`), `/api/uploads/posts/${UID}/1.jpg`);
  assert.equal(U.uploadSrc(`${BASE}avatars/${UID}/my%20photo.jpg`), `/api/uploads/avatars/${UID}/my%20photo.jpg`, "each part encoded once");
  assert.equal(U.uploadSrc("https://image.mux.com/abc/thumbnail.jpg"), "https://image.mux.com/abc/thumbnail.jpg");
  assert.equal(U.uploadSrc("blob:https://site/1234"), "blob:https://site/1234", "a picked file's preview");
  assert.equal(U.uploadSrc(null), null);
  assert.equal(U.uploadSrc(undefined), undefined);
});

test("uploadPathFromRoute: the route's segments give back the path; nothing outside a folder of the bucket", () => {
  assert.equal(U.uploadPathFromRoute(["posts", UID, "1.jpg"]), `posts/${UID}/1.jpg`);
  assert.equal(U.uploadPathFromRoute(["buzz", "anon", "a.jpg"]), "buzz/anon/a.jpg");
  for (const bad of [undefined, [], ["a.jpg"], ["posts", "..", "x.jpg"], ["posts", "", "x.jpg"], ["posts", "."]]) {
    assert.equal(U.uploadPathFromRoute(bad), null, JSON.stringify(bad));
  }
});

/** A Supabase client whose Storage signs what `allowed` holds; it records each request. */
function fakeClient(allowed, opts = {}) {
  const calls = [];
  const client = {
    storage: {
      from(bucket) {
        return {
          async createSignedUrls(paths, seconds) {
            calls.push({ bucket, paths: [...paths], seconds });
            if (opts.fail?.()) throw new Error("Network request failed");
            const data = paths.map((path) =>
              allowed.has(path)
                ? { path, signedUrl: `https://x.supabase.co/storage/v1/object/sign/uploads/${path}?token=t${calls.length}`, error: null }
                : { path, signedUrl: null, error: "Object not found" },
            );
            return { data, error: null };
          },
        };
      },
    },
  };
  return { client, calls };
}

/** A signer on a hand-driven clock whose batches run when `run()` is called. */
function signerFor(client, start = 1_000_000) {
  let clock = start;
  const pending = [];
  const signer = U.createUploadSigner(client, { now: () => clock, wait: (fn) => pending.push(fn) });
  const run = async () => {
    while (pending.length) await pending.shift()();
  };
  return { signer, run, tick: (ms) => (clock += ms) };
}

test("createUploadSigner: one screen's photos go out as one request; links are reused; refusals are null", async () => {
  const a = `posts/${UID}/a.jpg`;
  const b = `posts/${UID}/b.jpg`;
  const gone = `posts/${UID}/gone.jpg`;
  const { client, calls } = fakeClient(new Set([a, b]));
  const { signer, run } = signerFor(client);
  const answers = Promise.all([signer.sign(BASE + a), signer.sign(BASE + b), signer.sign(BASE + a), signer.sign(BASE + gone), signer.sign("https://image.mux.com/p/thumbnail.jpg")]);
  assert.equal(signer.peek(BASE + a), undefined, "nothing known before the batch");
  await run();
  const [sa, sb, sa2, sgone, mux] = await answers;
  assert.equal(calls.length, 1, "one request");
  assert.deepEqual(calls[0], { bucket: "uploads", paths: [a, b, gone], seconds: 3600 });
  assert.match(sa, /\/object\/sign\/uploads\/posts\//);
  assert.equal(sa, sa2, "the same path asked twice is the same link");
  assert.notEqual(sa, sb);
  assert.equal(sgone, null, "a file Storage would not sign");
  assert.equal(mux, "https://image.mux.com/p/thumbnail.jpg", "other addresses pass through");
  assert.equal(signer.peek(BASE + a), sa, "kept for the next screen");
  assert.equal(signer.peek(BASE + gone), null);
  assert.equal(await signer.sign(BASE + a), sa);
  assert.equal(calls.length, 1, "no request for a link at hand");
  assert.deepEqual(await signer.signAll([BASE + b, "x"]), [sb, "x"]);
});

test("createUploadSigner: a link is signed again five minutes before it runs out; a refusal is asked about again after two", async () => {
  const a = `stories/${UID}/a.jpg`;
  const gone = `stories/${UID}/gone.jpg`;
  const { client, calls } = fakeClient(new Set([a]));
  const { signer, run, tick } = signerFor(client);
  const first = signer.sign(BASE + a);
  void signer.sign(BASE + gone);
  await run();
  const link = await first;
  tick(2 * 60 * 1000 + 1);
  assert.equal(signer.peek(BASE + gone), undefined, "the refusal has lapsed");
  assert.equal(signer.peek(BASE + a), link, "the link is still good");
  tick(53 * 60 * 1000);
  assert.equal(signer.peek(BASE + a), undefined, "under five minutes left: sign again");
  const again = signer.sign(BASE + a);
  await run();
  assert.notEqual(await again, link);
  assert.equal(calls.length, 2);
});

test("createUploadSigner: a failed request is not remembered; more than a hundred paths go out in several requests", async () => {
  const paths = Array.from({ length: 250 }, (_, i) => `posts/${UID}/${i}.jpg`);
  let failing = true;
  const { client, calls } = fakeClient(new Set(paths), { fail: () => failing });
  const { signer, run } = signerFor(client);
  const offline = signer.sign(BASE + paths[0]);
  await run();
  assert.equal(await offline, null);
  assert.equal(signer.peek(BASE + paths[0]), undefined, "asked again once back online");
  failing = false;
  const all = signer.signAll(paths.map((p) => BASE + p));
  await run();
  assert.equal((await all).filter(Boolean).length, 250);
  assert.deepEqual(calls.slice(1).map((c) => c.paths.length), [100, 100, 50]);
});

test("createUploadSigner: clear() (signing out) forgets every link, and an answer to a request sent before it is not kept", async () => {
  const a = `messages/${UID}/a.jpg`;
  const b = `messages/${UID}/b.jpg`;
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const { client } = fakeClient(new Set([a, b]));
  const slow = { storage: { from: (bucket) => ({ createSignedUrls: async (paths, s) => (await gate, client.storage.from(bucket).createSignedUrls(paths, s)) }) } };
  const { signer, run } = signerFor(slow);
  const first = signer.sign(BASE + a);
  const flushing = run();
  signer.clear();
  const second = signer.sign(BASE + a);
  assert.notEqual(second, first, "a new request after signing out, not the old one's answer");
  release();
  await flushing;
  assert.match(await first, /token=/, "the old request still answers whoever asked");
  await run();
  assert.match(await second, /token=/);
  // The answer cached is the one asked for after clear(); then clear() again forgets it.
  assert.equal(signer.peek(BASE + a), await second);
  signer.clear();
  assert.equal(signer.peek(BASE + a), undefined);
});
