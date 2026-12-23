#!/usr/bin/env bash
# Usage: release-notes.sh <version> <artifact-dir>   (artifact dir contains SHA256SUMS.txt)
set -euo pipefail
cat <<NOTES
# SE7ENX $1

Intelligent Buildings. Human Interaction.
**SE7ENX — Founded and Created by Abdelkhalek Mammeri** (https://github.com/Ab40D)

Built on $(date -u +%F). All automated tests passed before this release was built.

## Downloads
| Platform | File | Notes |
| --- | --- | --- |
| Windows 10/11 x64 | SE7ENX-Hub-Setup-$1.exe | Not code-signed: Windows SmartScreen will warn. |
| Android 8+ | SE7ENX-$1.apk | Client for your hub. Sideloading must be allowed. |
| Linux amd64 / arm64 | se7enx-hub-$1-linux-*.tar.gz + compose.yaml | Needs Docker. |
| iPhone / iPad | none | Open your hub in Safari, then Share > Add to Home Screen. |

## Limitations
Physical KNX, Home Assistant, Shelly and MQTT hardware have not been validated on real equipment.

## SHA-256
\`\`\`
$(cat "$2/SHA256SUMS.txt")
\`\`\`
NOTES
