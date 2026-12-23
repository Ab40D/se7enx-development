#!/usr/bin/env bash
# Usage: release-notes.sh <version> <artifact-dir>   (artifact dir contains SHA256SUMS.txt)
set -euo pipefail
V="$1"; D="$2"
row() { # file-glob, platform, notes
  if ls "$D"/$1 >/dev/null 2>&1; then
    for f in "$D"/$1; do printf '| %s | %s | %s |\n' "$2" "`basename "$f"`" "$3"; done
  fi
}
{
cat <<NOTES
# SE7ENX $V - Community Preview

Give Your Building a Digital Life. Intelligent Buildings. Human Interaction.
**SE7ENX - Founded and Created by Abdelkhalek Mammeri** (https://github.com/Ab40D)

Community Preview: a working, honestly-labelled preview - not a finished production
platform. Built on $(date -u +%F). All automated tests passed before this release was built.

## Downloads
| Platform | File | Notes |
| --- | --- | --- |
NOTES
row "SE7ENX-Windows-Hub-x64-Setup-*.exe" "Windows 10/11 x64 - Hub" "Independent local Hub service. Not code-signed yet: Windows SmartScreen will warn."
row "SE7ENX-Android-*.apk" "Android 8+ - App" "Client for your own Hub. Sideloading must be allowed."
row "se7enx-hub-$V-linux-amd64.tar.gz" "Linux amd64 - Hub (Docker)" "docker load the image, then use the compose file below."
row "se7enx-hub-$V-linux-arm64.tar.gz" "Linux arm64 - Hub (Docker)" "For ARM servers and single-board computers."
row "se7enx-hub-$V-compose.yaml" "Docker Compose" "Companion to the Linux images."
row "SE7ENX-demo-site-$V.tar.gz" "Website / demo site" "Static public demo. Host anywhere; no server code, no secrets."
if [ -f "$D/ANDROID-UNAVAILABLE.txt" ]; then
  echo "| Android 8+ - App | not in this release | $(cat "$D/ANDROID-UNAVAILABLE.txt") |"
fi
cat <<NOTES
| iPhone / iPad | none | Open your Hub in Safari, then Share > Add to Home Screen (PWA). No unsigned IPA is ever offered. |
| Windows Desktop Application | not published yet | The web app / PWA is the Windows experience today. |

Installation: docs/INSTALLATION.md (Docker, Windows, Proxmox VM, mobile) in the source
repository. Verify downloads: sha256sum -c SHA256SUMS.txt --ignore-missing

## Limitations
Physical KNX, Shelly, MQTT and Home Assistant hardware have not yet been validated on real
equipment; Zigbee and Matter are simulated in the demo only. The Hub is local-first and
must not be exposed directly to the internet.

## SHA-256
\`\`\`
$(cat "$D/SHA256SUMS.txt")
\`\`\`
NOTES
} 
