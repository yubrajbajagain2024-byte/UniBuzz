#!/bin/sh
# The app on a screen that missed an organization's closing: e2e/flows/09-organization-missed.yaml once for each tap
# (a like, a comment and a save on the post's page, a like in the Reel's viewer, a reply to the Story, Message on the
# profile). Between its two parts the organization is hidden without the database's announcement, the way a phone that
# was asleep meets it, and before each it is shown again and the student's rows are put back. Staging only
# (organization-hidden.mjs refuses anything else); the app is running and signed in as the student (that tool's
# `login`), as for flows 07 and 08.
# Usage: METRO_PORT=8082 e2e/organization-missed.sh [like comment save reel story message]
#   env: SUPABASE_ACCESS_TOKEN, STAGING_SUPABASE_REF, and JAVA_HOME for Maestro. It ends with the organization shown.
set -e
here=$(cd "$(dirname "$0")" && pwd)
tool="$here/organization-hidden.mjs"
steps=${*:-like comment save reel story message}
failed=""
for step in $steps; do
  node "$tool" show
  node "$tool" seed
  eval "$(node "$tool" values)"
  # The app hears the opening; a moment for it before the screen is read anew.
  sleep 3
  # The screen is opened in an app just relaunched, so that no earlier step's screen lies under it (a Reel's player
  # has a Pause and a Like of its own) and the app's record of what is gone starts empty; the tap then runs on that
  # screen as it was left.
  run() {
    KEEP_APP="$2" "$here/run.sh" "$here/flows/09-organization-missed.yaml" -e PART="$1" -e STEP="$step" \
      -e ORG_FIRST="$ORG_FIRST" -e ORG_POST_TEXT="$ORG_POST_TEXT" -e REEL_TEXT="$REEL_TEXT" -e ORG_POST="$ORG_POST" -e REEL="$REEL" -e ORG_PROFILE="$ORG_PROFILE"
  }
  if run open ""; then
    node "$tool" hide --unannounced
    if run act 1; then echo "✓ missed closing, $step: refused and told"; else echo "✗ missed closing, $step"; failed="$failed $step"; fi
  else
    echo "✗ missed closing, $step: its screen did not open"; failed="$failed $step"
  fi
  node "$tool" rows
done
node "$tool" show
node "$tool" seed
[ -z "$failed" ] || { echo "failed:$failed"; exit 1; }
echo "✓ every tap from a screen that missed the closing was refused and told: $steps"
