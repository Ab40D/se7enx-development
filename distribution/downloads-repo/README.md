# SE7ENX downloads

**SE7ENX — Intelligent Buildings. Human Interaction.**
Founded and Created by **Abdelkhalek Mammeri** ([@Ab40D](https://github.com/Ab40D)).

Releases, checksums and installation help only. NOTE (2026-12-23): releases are published on the canonical source repository (link below) until this dedicated downloads repository is created by the founder; this README is its prepared front page. **[Latest release](https://github.com/Ab40D/se7enx-development/releases/latest)** (version and date
are shown there; if there is none, nothing has been published yet).

| Platform | File | Requirements | Install |
| --- | --- | --- | --- |
| Windows | `SE7ENX-Windows-Hub-x64-Setup-*.exe` | Windows 10/11 x64, admin | Run it, then open http://127.0.0.1:8787. Unsigned: SmartScreen warns. |
| Linux | `se7enx-hub-*-linux-{amd64,arm64}.tar.gz`, `*-compose.yaml` | Docker with Compose | `docker load -i <file>`; set `SE7ENX_VERSION` in `.env`; `docker compose -f <compose> up -d`; code: `docker compose logs hub` |
| Android | `SE7ENX-Android-*.apk` (when a signed build is published; a release may ship without it — see its notes) | Android 8+, a running hub | Allow installs from your browser, open the APK, enter the hub address. Install restrictions for unverified developers may apply. |
| iPhone / iPad | none | Safari | Open your hub → Share → Add to Home Screen. No IPA is offered. |

**Verify:** `sha256sum -c SHA256SUMS.txt --ignore-missing` (Windows: `Get-FileHash <file>`).

**Limitations:** early-stage software. Physical KNX and other hardware integrations are not yet validated.
Never expose a hub to the internet; use a VPN for remote access.
