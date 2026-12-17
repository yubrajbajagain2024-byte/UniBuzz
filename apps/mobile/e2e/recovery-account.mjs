// The throwaway student for the app's password-recovery flows (e2e/flows/05 and 06), on the staging project, and the
// link those flows need. Never production: it refuses production's ref and any project not named as staging.
// mail: none: it reads what the sandbox caught and sends nothing (the flow's own "Send reset link" is the sender).
//
//   SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=<ref> node apps/mobile/e2e/recovery-account.mjs env
//       # prints staging's EXPO_PUBLIC_SUPABASE_URL / _ANON_KEY as exports, for Metro: eval "$(… env)"
//   … recovery-account.mjs create            # a confirmed student at a made-up address (admin API, no email); prints the address
//   … MAILTRAP_API_TOKEN=… MAILTRAP_SANDBOX_ID=… recovery-account.mjs link <address>
//       # the reset email the sandbox caught for the address, its link followed as far as Auth's redirect, and the
//       # session that redirect carries after its # put on the app's own address (METRO_PORT, default 8082) as its
//       # query: prints that link. As a query, since the flow opens it in the running app, and Expo Router drops what
//       # follows a native link's # on the way to a screen (seen 2026-12-17: with the session after the #, the reset
//       # screen said "Open the link from your email").
//   … recovery-account.mjs used <address>
//       # the same email's link followed a second time, after `link` used it: prints the app's address with the
//       # refusal Auth's redirect carries, which is what opening the email's link again brings.
//   … recovery-account.mjs delete <address>  # deletes the account
//
// The password `create` sets is random and kept nowhere: the flows set a new one through the link.
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { caughtMail } from "../../../scripts/mail-sandbox.mjs";

const REF = process.env.STAGING_SUPABASE_REF, TOKEN = process.env.SUPABASE_ACCESS_TOKEN;
if (!REF || !TOKEN) throw new Error("Set STAGING_SUPABASE_REF and SUPABASE_ACCESS_TOKEN");
if (REF === "dskbzoqreandwwpxiplh") throw new Error("This tool makes and deletes accounts: it never runs against production.");
const mgmt = async (path) => {
  const r = await fetch(`https://api.supabase.com${path}`, { headers: { Authorization: `Bearer ${TOKEN}` } });
  if (!r.ok) throw new Error(`the Management API answered ${r.status}`);
  return r.json();
};
const project = await mgmt(`/v1/projects/${REF}`);
if (!/staging/i.test(project.name)) throw new Error(`Refusing: project "${project.name}" is not named as a staging project.`);
const keys = await mgmt(`/v1/projects/${REF}/api-keys?reveal=true`);
const url = `https://${REF}.supabase.co`;
const key = (name) => keys.find((k) => k.name === name).api_key;
const admin = () => createClient(url, key("service_role"), { auth: { persistSession: false, autoRefreshToken: false } });
const [command, address] = process.argv.slice(2);

if (command === "env") {
  console.log(`export EXPO_PUBLIC_SUPABASE_URL=${url}\nexport EXPO_PUBLIC_SUPABASE_ANON_KEY=${key("anon")}`);
} else if (command === "create") {
  const email = `app-auth-${Date.now().toString(36)}@txstate.edu`;
  const { error } = await admin().auth.admin.createUser({ email, password: randomBytes(18).toString("base64url"), email_confirm: true, user_metadata: { full_name: "App Recovery" } });
  if (error) throw new Error(error.message);
  console.log(email);
} else if ((command === "link" || command === "used") && address) {
  const caught = await caughtMail({ to: address, since: Date.now() - 10 * 60_000, subject: "Reset your password" });
  if (!caught) throw new Error("no reset email was caught for the address in the last ten minutes");
  const verify = caught.links.find((l) => l.startsWith(`${url}/auth/v1/verify`) && /[?&]type=recovery(&|$)/.test(l));
  if (!verify) throw new Error("the caught email has no recovery link through Auth");
  const r = await fetch(verify, { redirect: "manual" });
  // What the redirect carries: after its # (the session, and a refusal too), or as its query.
  const to = r.headers.get("location") ?? "";
  const carried = to.includes("#") ? to.slice(to.indexOf("#") + 1) : to.includes("?") ? to.slice(to.indexOf("?") + 1) : "";
  const session = /access_token=/.test(carried) && /type=recovery/.test(carried);
  if (command === "link" && !session) throw new Error(`Auth's redirect (${r.status}) carries no recovery session`);
  if (command === "used" && (session || !/error(_code)?=/.test(carried))) throw new Error(session ? "the link had not been used yet: this call has now used it" : `Auth's redirect (${r.status}) carries no refusal`);
  console.log(`exp://127.0.0.1:${process.env.METRO_PORT ?? 8082}/--/reset-password?${carried}`);
} else if (command === "delete" && address) {
  const { data, error } = await admin().auth.admin.listUsers({ perPage: 1000 });
  if (error) throw new Error(error.message);
  const user = data.users.find((u) => u.email === address.toLowerCase());
  if (!/^app-auth-[a-z0-9]+@txstate\.edu$/.test(address)) throw new Error("only this tool's own accounts are deleted");
  if (user) { const d = await admin().auth.admin.deleteUser(user.id); if (d.error) throw new Error(d.error.message); }
  console.log(user ? "deleted" : "no such account");
} else {
  console.error("usage: recovery-account.mjs env | create | link <address> | used <address> | delete <address>");
  process.exit(2);
}
