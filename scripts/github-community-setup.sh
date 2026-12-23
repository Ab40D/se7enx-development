#!/usr/bin/env bash
# Run once by the owner at public launch: scripts/github-community-setup.sh owner/repo
# Creates labels and enables Discussions. Categories have no public API: create them in
# Settings -> Discussions: Announcements, General, Q&A, Ideas, "Hardware & Integrations",
# "KNX & MQTT", "Digital Twin", "Show and Tell", "Translations & Docs", Development.
set -euo pipefail
repo=${1:?usage: $0 owner/repo}
for l in "good first issue:7057ff" "help wanted:008672" "documentation:0075ca" "translations:c5def5" \
  "testing:bfd4f2" "hardware integration:d4c5f9" "frontend:1d76db" "backend:0e8a16" "accessibility:fbca04" \
  "digital twin:006b75" "knx:5319e7" "mqtt:5319e7" "installation:e99695"; do
  gh label create "${l%:*}" --color "${l##*:}" --repo "$repo" --force
done
gh repo edit "$repo" --enable-discussions
echo "Label an issue 'good first issue' only when it is small, described and ready."
