#!/bin/sh
# Relaunch the project in Expo Go on the booted simulator, then run the given Maestro flows.
# Usage: e2e/run.sh e2e/flows/00-signed-out.yaml [more flows…]   (env: EMAIL, PASSWORD for login flows)
# METRO_PORT (default 8081) is the dev server to relaunch on: 8082 for the flows that name the staging one.
# Maestro needs Java 17 or newer: set JAVA_HOME when the Mac's own Java is older.
set -e
# A flow that makes Supabase Auth send an email carries the line "# sends-email": it runs only while the staging
# project's mail is caught by a sandbox (scripts/mail-sandbox.mjs, with SUPABASE_ACCESS_TOKEN and STAGING_SUPABASE_REF
# in the environment), so that no test email reaches an address nobody owns, and after the sandbox's turn (its plan
# takes one email every ten seconds; with MAILTRAP_API_TOKEN and MAILTRAP_SANDBOX_ID the month's count is checked too).
for arg in "$@"; do
  if [ -f "$arg" ] && grep -q '^# sends-email' "$arg"; then
    node "$(dirname "$0")/../../../scripts/mail-sandbox.mjs" --turn >/dev/null 2>&1 || {
      echo "Not run: $arg makes Auth send an email, and the staging project's mail is not caught by a sandbox with room for it (node scripts/mail-sandbox.mjs --turn says why)." >&2
      exit 1
    }
  fi
done
# KEEP_APP=1 leaves the app as it is, for a flow that reads screens an earlier flow left open.
if [ -z "$KEEP_APP" ]; then
  xcrun simctl terminate booted host.exp.Exponent 2>/dev/null || true
  sleep 1
  xcrun simctl openurl booted "exp://127.0.0.1:${METRO_PORT:-8081}"
  sleep 4
fi
exec "$HOME/.maestro/bin/maestro" test "$@"
