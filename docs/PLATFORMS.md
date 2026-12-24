# Platforms, distribution and releases

There is **one backend and one API** (`/api/v1`, [API.md](API.md)). Every client is the same web interface:
served by the hub, installed as a PWA, or wrapped by the Android app.

**Architecture decision:** local-first. The hub runs in the building. The only hosted component is the
public demo, which is a static site with a simulated hub and no server. No hosted control plane is provided.

## Public demo
`npm run build:demo` then `npm run preview:demo`. Static output in `out/` for any static host.
Set `SE7ENX_BASE_PATH=/sub/path` if not served from the root. No registration, no server-side state, so
there is nothing to rate-limit; abuse protection is that of the static host. A CSP `connect-src 'self'`
prevents the page from reaching hubs, LAN devices or third parties.

## Linux / server Hub
From source: `deploy/appliance` ([LOCAL_DEPLOYMENT.md](LOCAL_DEPLOYMENT.md): HTTPS, backup, restore,
upgrade, rollback, troubleshooting). From a release: `docker load -i se7enx-hub-<v>-linux-<arch>.tar.gz`,
put `SE7ENX_VERSION=<v>` in `.env` next to the release compose file, `docker compose up -d`.
Setup code: `docker compose logs hub`. Monitoring: `GET /api/v1/health` (the image has a HEALTHCHECK).

**Remote access:** use a private VPN (e.g. Tailscale or WireGuard). Do not port-forward the hub.

## Windows Hub
`SE7ENX-Hub-Setup-<v>.exe` installs the hub and web UI, and starts it at boot as `LOCAL SERVICE`
(restarts on failure). Data: `%ProgramData%\SE7ENX` (`hub.env`, `data\`, `logs\hub.log`, rotated).
Control: `"C:\Program Files\SE7ENX Hub\se7enx.ps1" status|start|stop|restart|logs|config|check`
(start/stop need an Administrator prompt). Open <http://127.0.0.1:8787>.

* Listens on this computer only by default. LAN access requires `SE7ENX_HOST=0.0.0.0` **and** a firewall
  rule you create yourself.
* **Update:** run the newer installer. **Uninstall:** Settings → Apps. Data is kept; delete the folder to remove it.
* **Unsigned:** SmartScreen shows "Windows protected your PC". Verify the SHA-256 first. Removing the
  warning needs a code-signing certificate (paid; owner decision).
* KNX USB interfaces and KNX routing (multicast) are untested on Windows.

## Android
Source in `android/`. A thin client: enter your hub address and use the hub's interface. Plain HTTP is
accepted only for private-network addresses; camera and microphone need HTTPS (`SE7ENX_TLS=local-ca`, then
install the hub's CA on the phone). It does not bundle the demo.

**Signing (owner, once):** create a key, keep an offline backup, never commit it.
```
keytool -genkeypair -v -keystore se7enx-release.jks -alias se7enx -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 se7enx-release.jks   # -> secret ANDROID_KEYSTORE_BASE64
```
Also set `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. Without them CI produces
only a clearly named debug-signed test APK, and releases fail.

**Developer verification:** Google enforces registration in Brazil, Indonesia, Singapore and Thailand since
2026-09-30 and announced a global rollout from January 2027, initially for participating app stores, later
for all install sources ([guide](https://developer.android.com/developer-verification/guides)). Before a public
APK release, register the package `io.github.ab40d.se7enx` with the release key. A full account has a
one-time fee and identity check; a free limited account covers a small number of devices.

## iPhone and iPad
No IPA is published. A file downloaded from GitHub cannot be installed on general iPhones: that needs the
App Store or TestFlight (paid Apple Developer Program), or Ad Hoc signing limited to registered devices.
Use the web app: open the demo or your hub in Safari → Share → **Add to Home Screen**. Camera and
microphone need HTTPS; voice recognition support varies in Safari.

## Release process
1. Merge to `main` with CI green.
2. Releases are published on this canonical repository's GitHub Releases. A dedicated downloads
   repository is optional; if the founder creates one later, configure it explicitly and move releases
   unchanged. Add the Android signing secrets before expecting a signed APK.
3. `git tag v2.1.0 && git push origin v2.1.0`. The workflow tests, builds, signs, checksums and publishes.
   Any failure publishes nothing.
4. Rollback: mark the release as pre-release or delete it, and point users to the previous one. Hub data
   backup before upgrading is described in LOCAL_DEPLOYMENT.md §7–8.
