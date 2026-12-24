# SE7ENX — Give Your Building a Digital Life.

**Intelligent Buildings. Human Interaction.**
**SE7ENX — Founded and Created by Abdelkhalek Mammeri**
**Founder & Project Lead: @Ab40D** ([GitHub](https://github.com/Ab40D)) · **Copyright © 2026 Abdelkhalek Mammeri**

A local-first smart-building platform: dashboard and building twin, lighting, shutters, climate and security
devices, voice and hand-gesture interaction, KNX, MQTT, Home Assistant and Shelly, in English, French,
Arabic and Algerian Darija. Early-stage: **not yet validated on physical equipment**.

```
phone · tablet · desktop (web / PWA / Android) ──/api/v1──► SE7ENX Hub (Windows or Linux, in your building)
                                                              └─► KNX · MQTT · Home Assistant · Shelly
public demo (static site) ──► simulated hub inside the browser (no server, no hardware)
```

* **Try the demo locally:** `npm ci && npm run build:demo && npm run preview:demo`
* **What works:** [feature verification matrix](docs/FEATURE_MATRIX.md) · **Install and releases:** [platforms](docs/PLATFORMS.md)
* **Roadmap:** [docs/ROADMAP.md](docs/ROADMAP.md) · **Community:** [Discord](https://discord.gg/mbAgnsdsG), [contributing](CONTRIBUTING.md), [governance](GOVERNANCE.md), [support](SUPPORT.md), [security](SECURITY.md), [community](docs/COMMUNITY.md)

---

## Smart Light Experience

Control a real **KNX** light with **hand gestures**, **voice** and **manual controls** —
or try everything instantly in a clearly labelled **simulation**. A premium 3D lamp
reflects the state your installation actually reports.

![Simulation mode on desktop](docs/screenshots/simulation-desktop.jpg)

| Live KNX — state confirmed by actuator feedback | Wizard — connectivity test | Mobile |
| --- | --- | --- |
| ![Live KNX](docs/screenshots/live-knx-confirmed.jpg) | ![Wizard test](docs/screenshots/wizard-connectivity-test.jpg) | ![Mobile](docs/screenshots/simulation-mobile.jpg) |

> **Audit status (2026-10-15).** A [technical & security audit](SECURITY_AUDIT.md) found the
> project **ready for local demos, controlled tests on your own hardware (with restrictions) and a
> public simulation-only demo (with restrictions)**. It is **not ready** for real users connecting
> their own Home Assistant or for production with physical devices. The KNX path has **not** been
> verified on real hardware, and the Home Assistant path only against a mock. See the
> [deployment checklist](DEPLOYMENT_CHECKLIST.md).

## Run SE7ENX on your own hardware (local appliance, 1.1)

One container serves the web UI and the local hub. It connects your **Home Assistant**
(server-side token), **Shelly** devices (by local IP, Gen1 and Gen2+) and **KNX** (explicit group
address / DPT mapping), with no cloud backend, public domain or port forwarding.

```bash
cd deploy/appliance && cp .env.example .env
docker compose up -d --build        # then open http://<this machine>:8787 → Devices
docker compose logs se7enx          # one-time pairing code
```

Guide: [docs/LOCAL_DEPLOYMENT.md](docs/LOCAL_DEPLOYMENT.md) · What is verified on real hardware and
what is not: [docs/HARDWARE_TEST_MATRIX.md](docs/HARDWARE_TEST_MATRIX.md) · Design and plan:
[docs/LOCAL_FIRST_PLAN.md](docs/LOCAL_FIRST_PLAN.md).

![Devices tab of the local appliance](docs/screenshots/appliance-devices.jpg)

## Highlights

* **Home dashboard** — the entry point after sign-in: every configured device as a card with its
  reported state, key metric and a glow in the light's *reported* colour; lights-on / covers-open /
  offline / alert summaries; favorites, recently used, optional rooms and categories; group control
  that only offers operations every selected device supports. Rooms are optional (Devices → Rooms &
  building); there is no separate Building section. See [docs/LIGHTING_AND_HOME.md](docs/LIGHTING_AND_HOME.md).
* **Advanced lighting** — on/off, dimmable, tunable white, RGB, RGBW and RGB+CCT lights get exactly
  the controls they support (colour wheel, Cool→Warm slider, white mode, effects, presets, custom
  colours). The 3D lamp takes the colour the light **reported**, never the one requested.
* **Integrations** — Home Assistant (every domain, live registries), MQTT (incl. Zigbee2MQTT-style
  colour lights and discovery proposals), Shelly, KNX (xknx), Node-RED flows/webhooks, simulated demo devices.
* **Instant simulation** — opens with an interactive 3D lamp; nothing to install. Simulation is labelled everywhere and never touches hardware.
* **Real KNX** via the **SE7ENX Bridge** (Python + xknx, runs on your LAN) or via your existing **Home Assistant** KNX integration.
* **Honest state** — *simulated*, *requested* and *confirmed* state are kept separate. A command is "confirmed" only when the KNX interface returned a positive `L_Data.con`; the lamp shows the device as ON/OFF only when the actuator's **status address** (or a read response) says so — otherwise it says `UNVERIFIED`.
* **Gestures** (MediaPipe; video frames are analysed on your device and never uploaded, but the MediaPipe library sends usage telemetry to Google, see [Privacy](#privacy)): raise an open hand above the ON line → ON, lower it below the OFF line → OFF; smoothing, dwell, cooldown, re-arm, confidence gating, calibration.
* **Voice** (Web Speech API): strict allowlist — “Light on”, “Turn the light off”, *« Allume la lumière »*, *« Ferme la lumière »*, «شغّل الضوء», «طفّي الضو» …
* **Safety** — visible emergency stop (header button or `Esc`), no automatic switching after connecting, explicit acknowledgement before the first test telegram, default-deny group-address policy on the bridge.
* **Responsive & accessible** — phone/tablet/desktop, keyboard operable, visible focus, screen-reader announcements, reduced motion, 2D fallback without WebGL.

## How it works

```
Browser (Vercel-hosted UI) ──fetch/SSE──► SE7ENX Bridge (your LAN) ──KNXnet/IP──► KNX IP interface/router ──► bus ──► actuator ──► light
            └──────────────WebSocket (HA OAuth)──────► Home Assistant ──KNX integration──┘
```

Vercel serves **only the UI** and `GET /api/health`. Serverless functions cannot reach
your private LAN, send KNXnet/IP UDP or hold a tunnel, and the browser cannot speak
raw UDP — so real KNX traffic always goes **browser → bridge (or HA) → KNX**.
Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · API contract: [docs/API.md](docs/API.md) ·
Security: [docs/SECURITY.md](docs/SECURITY.md).

## Documentation

| Document | For | Contents |
| --- | --- | --- |
| [docs/VISION.md](docs/VISION.md) · [docs/GETTING_STARTED.md](docs/GETTING_STARTED.md) | Everyone | Product vision and the first-run journey (demo or real Hub) |
| [docs/ENGINEERING_STUDIO.md](docs/ENGINEERING_STUDIO.md) · [docs/KNX_ENGINEERING.md](docs/KNX_ENGINEERING.md) | Engineers, installers | Engineering Studio, KNX group addresses, DPT console, ETS handoff, Zigbee/Matter status |
| [docs/AUTOMATION_STUDIO.md](docs/AUTOMATION_STUDIO.md) · [docs/DIGITAL_TWIN.md](docs/DIGITAL_TWIN.md) · [docs/DEVICE_MODEL.md](docs/DEVICE_MODEL.md) | Users, developers | Visual automations, scenes, notifications, Digital Twin, unified device model |
| [docs/INSTALLATION.md](docs/INSTALLATION.md) · [docs/PROXMOX_INSTALLATION.md](docs/PROXMOX_INSTALLATION.md) · [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md) · [docs/RELEASE_READINESS.md](docs/RELEASE_READINESS.md) | Installers, reviewers | Install paths (Proxmox VM, Linux, Windows, mobile), honest compatibility, release evidence |
| [docs/LOCAL_DEPLOYMENT.md](docs/LOCAL_DEPLOYMENT.md) | Anyone installing SE7ENX at home | Docker Compose appliance: install, configuration, network addressing, HTTPS, backup, upgrade/rollback, troubleshooting |
| [docs/HARDWARE_TEST_MATRIX.md](docs/HARDWARE_TEST_MATRIX.md) | Installers, reviewers | What was verified against fakes vs. real Shelly / Home Assistant / KNX equipment |
| [CHANGELOG.md](CHANGELOG.md) | Everyone | Release notes |
| [USER_GUIDE.md](USER_GUIDE.md) | Everyday users | Step-by-step use of simulation, gestures, voice, bridge and Home Assistant connection |
| [TECHNICAL_SPECIFICATION.md](TECHNICAL_SPECIFICATION.md) | Owners, installers, developers | Full specification: requirements, flows, KNX integration, privacy, configuration, compatibility matrix |
| [DEPLOYMENT_CHECKLIST.md](DEPLOYMENT_CHECKLIST.md) | Operators, installers | Deployment gates, hardware and Home Assistant validation plans, operations |
| [SECURITY_AUDIT.md](SECURITY_AUDIT.md) | Everyone deciding on a deployment | Evidence-based findings, readiness decisions, remediation roadmap |
| [PRE_DEPLOYMENT_REVIEW.md](PRE_DEPLOYMENT_REVIEW.md) | Anyone about to deploy or share the link | What data leaves the device, attack scenarios for a public site, verdicts for demo / real bridge / production |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Developers | Current architecture, traced command lifecycle, data map, proposed target architecture |
| [docs/SECURITY.md](docs/SECURITY.md) · [docs/API.md](docs/API.md) · [bridge/README.md](bridge/README.md) | Developers, installers | Security model, bridge API contract, bridge installation |
| [IMPLEMENTATION_REPORT.md](IMPLEMENTATION_REPORT.md) | Reviewers | What was built and how it was verified |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Everyone | Building-OS roadmap M1–M8 with verified status |
| [docs/RESEARCH_AND_DECISIONS.md](docs/RESEARCH_AND_DECISIONS.md) | Developers, reviewers | Sources (dated), competitor/standards/library assessments, decision log |
| [docs/INNOVATION_BACKLOG.md](docs/INNOVATION_BACKLOG.md) | Product, developers | 15 scored ideas with prior-art notes |
| [docs/ENGINEERING_LOG.md](docs/ENGINEERING_LOG.md) | Developers | What was done, decided and verified, by date |
| [docs/LIGHTING_AND_HOME.md](docs/LIGHTING_AND_HOME.md) | Users, installers, developers | Home dashboard, light kinds, honest colour confirmation, support per integration, real-device light tests, troubleshooting, what is not implemented (Shelly RGB, KNX colour, Tuya) |
| [docs/AUDIT_2026-10-20.md](docs/AUDIT_2026-10-20.md) | Developers, reviewers | Architecture audit: real vs simulated, root causes, gap table |

## Privacy

* **Camera:** starts only after **Enable camera**. Frames and hand landmarks are processed in the
  browser and are never uploaded or recorded. The **MediaPipe Tasks Vision** library does send
  **usage telemetry** to Google (`odml.pa.googleapis.com`) about every 60 s while hand tracking runs.
  It contains the SDK version, task type and latency statistics, and is sent with your IP address,
  browser user agent and the page origin. It includes **no images, landmarks or audio**. This was
  confirmed by network capture during the audit ([SE7-03](SECURITY_AUDIT.md)); the library offers no
  opt-out.
* **Microphone:** only during an explicit **Listen** or a 60 s hands-free session. Most browsers
  send audio to their vendor's speech service (Google/Apple) unless on-device recognition is active.
* **Storage:** settings in `localStorage`; bridge and Home Assistant session tokens in the tab's
  `sessionStorage`; no cookies; no server-side database. Details:
  [TECHNICAL_SPECIFICATION.md §7](TECHNICAL_SPECIFICATION.md#7-privacy--security).

## Quick start (local development)

Requirements: Node.js ≥ 20.9 (npm), for the bridge Python ≥ 3.11.

```bash
npm install          # also copies the MediaPipe WASM runtime into public/mediapipe
npm run dev          # http://localhost:3000 — simulation works immediately
```

Try a full real-KNX flow **without hardware** (real bridge + xknx talking to a fake
KNXnet/IP interface that identifies itself as `SE7ENX FAKE KNX (TEST ONLY)`):

```bash
cd bridge && python3 -m venv .venv && . .venv/bin/activate && pip install -e ".[dev]"
python tools/dev_stack.py --port 8787 --pairing-code DEMO-2026
# Wait for the banner, then use its "Bridge URL" line (here http://127.0.0.1:8787).
# In the app: Connect → Connect to the hub → Local KNX Bridge → http://127.0.0.1:8787 → code DEMO-2026
# Group address 0/0/1, status address 0/0/2
```

The console also shows `SE7ENX FAKE KNX (TEST ONLY) on udp://127.0.0.1:<random port>`. That is the
simulated KNX interface the bridge connects to by itself. It is **not** the bridge URL, and entering
it in the app ends in "Cannot reach the SE7ENX Bridge".

## Connect a real KNX light

### Option A — SE7ENX Bridge (recommended for KNX IP interfaces/routers)

1. Install the bridge on a computer/Raspberry Pi in the **same network** as your KNX IP
   interface — see [bridge/README.md](bridge/README.md) (venv, Docker or systemd).
2. Configure it (`bridge/.env.example`): your interface (`SE7ENX_KNX_GATEWAY_IP`),
   the light's addresses (`SE7ENX_ALLOWED_GROUP_ADDRESSES=0/0/1,0/0/2`) and your web
   app origin (`SE7ENX_ALLOWED_ORIGINS=https://your-app.vercel.app`).
3. Start it and note the **pairing code** in its log.
4. In the app: **Connect KNX → Local KNX Bridge**, enter the bridge URL, pair, run the
   connectivity test (no telegrams are written), enter the light's **group address**
   (+ DPT) and **status address**, read the current state, then — after the safety
   acknowledgement — send a test ON/OFF. Finally enable gestures and/or voice.

### Option B — Home Assistant

Requirements: Home Assistant with the **KNX integration** configured, reachable over
**HTTPS** from your device (e.g. Nabu Casa remote UI or your own domain). No HA
configuration changes are needed: HA's OAuth token endpoint accepts cross-origin
requests and the WebSocket API is not subject to CORS.

**Connect KNX → Home Assistant**, enter the HA URL and **Sign in with Home Assistant**.
You log in on your own HA login page; SE7ENX never sees your password and never asks
you to create a long-lived access token. HA issues an access token (30 min, refreshed
automatically) and a **refresh token that stays valid in HA for up to 90 days after its
last use**. Both are kept in that browser tab's `sessionStorage` and carry the **full
rights of the HA user**, because HA tokens have no scopes. Disconnect asks HA to revoke
them (best effort). **Use a dedicated non-admin HA user** and see
[SE7-01](SECURITY_AUDIT.md). This path has only been tested against a mock HA server.
Capabilities:

| HA account | Commands | Bus confirmation | Device state |
| --- | --- | --- | --- |
| Administrator | `knx.send` | outgoing `knx_event` observed | live `knx_event` + `knx.read` responses |
| Regular user | `knx.send` | not available (reported as *accepted*) | `knx.read` with response (recent HA versions) |

## Deploy the web app to Vercel

1. Push this repository to GitHub/GitLab and **import it in Vercel** (framework
   preset *Next.js*; build command `npm run build`, install `npm install` — defaults).
2. **No environment variables are required** and none may contain secrets. Optional:
   `NEXT_PUBLIC_DEFAULT_BRIDGE_URL` (pre-filled bridge URL), `SE7ENX_FRAME_ANCESTORS`
   (allow embedding; default `'none'`), `NEXT_PUBLIC_HAND_MODEL_URL`, `NEXT_PUBLIC_MEDIAPIPE_WASM_BASE`.
   Variables read in `next.config.ts` are applied **at build time** — redeploy after changes.
3. The build copies the MediaPipe WASM runtime into `public/mediapipe` and verifies the
   SHA-256 of the self-hosted hand model (`public/models/hand_landmarker.task`).
4. `.vercelignore` keeps `bridge/` out of the deployment.
5. Add the deployment URL (e.g. `https://se7enx.vercel.app`) to the bridge's
   `SE7ENX_ALLOWED_ORIGINS`.
6. Check `https://<your-app>/api/health` → `{"ok":true,…,"knx":{"handledHere":false}}`.

### Reaching a LAN bridge from the HTTPS deployment

| Setup | Works in |
| --- | --- |
| `http://127.0.0.1:8787` (bridge on the same computer) | Chrome, Edge, Firefox — not Safari |
| `https://bridge.<tailnet>.ts.net` via **Tailscale Serve** | All browsers, phones included (recommended) |
| `https://<LAN-IP>:8787` with a trusted certificate (mkcert) | All browsers that trust the certificate |
| `http://<LAN-IP>:8787` | Chrome/Edge 142+ after allowing **Local network access**; blocked in Safari/Firefox |

The app detects these cases, warns in the wizard, and annotates requests with
`targetAddressSpace` where Chrome needs it. Full options: [bridge/README.md](bridge/README.md#reaching-the-bridge-from-the-web-app).

## Supported hardware

* **Gateways**: any KNXnet/IP **tunnelling interface** (UDP tunnelling v1, TCP tunnelling v2,
  KNX Secure tunnelling) or **KNX IP router** (routing, secure routing) supported by xknx 4.x.
  The interface needs a free tunnel slot. KNX Secure keys stay on the bridge.
* **Actuators**: switch actuator channels with a **DPT 1.001** switching object (ON/OFF), or
  dimming actuators via a **DPT 5.001** brightness object (ON sends the configured level).
  A **status/feedback object** on its own group address is strongly recommended — without it
  the real device state cannot be confirmed.
* Physical KNX hardware was **not available** while building this release; the KNX path was
  verified end to end against a protocol-level fake KNXnet/IP interface (see the
  [implementation report](IMPLEMENTATION_REPORT.md)).

## Gestures

1. **Gesture** tab → **Enable camera** (the browser asks for permission; video stays on your device; the MediaPipe library sends usage telemetry without images to Google, see [Privacy](#privacy)).
2. Raise an **open hand** above the cyan line and hold ~0.5 s → ON. Lower it below the amber
   line and hold → OFF. After a trigger, move the hand out of the zone to re-arm.
3. **Calibrate** adapts the lines to your position (hold low, then high). Tune hold time,
   cooldown and thresholds; switch *Send gesture commands* off to only preview tracking.
4. Good light and the hand fully in frame help; with low tracking confidence nothing is inferred.

## Voice

1. **Voice** tab → **Enable voice commands** (asks for the microphone once, records nothing).
2. Press **Listen** and say a command, or start a **60 s hands-free** session.
3. Languages: English, French, Arabic (Algerian Darija and MSA). Only allowlisted phrases
   work; negations (“don't turn the light on”) and anything else are ignored.

Browser support varies: Chrome and Safari provide speech recognition (usually through
Google's/Apple's online service — the UI says so); Firefox does not enable it by default;
Chrome 139+ can recognize on-device after a language-pack download (opt-in switch).
Manual control always works.

## Testing

```bash
npm run lint           # ESLint (Next.js core-web-vitals + TypeScript + React Compiler rules)
npm run typecheck      # tsc --noEmit
npm test               # Vitest: unit + integration (mock bridge, mock HA WebSocket, contract vs real bridge)
npm run build          # production build
npx playwright install chromium && npm run test:e2e   # browser tests (starts next + the bridge dev stack)
cd bridge && python -m pytest && ruff check .          # bridge tests incl. real xknx ↔ fake KNXnet/IP interface
```

Security probes used by the audit (bridge abuse cases, browser storage/revocation, network
egress): see [audit/README.md](audit/README.md).

## Troubleshooting

| Problem | What to check |
| --- | --- |
| Lamp shows `SIMULATION` | You are in simulation — use **Connect KNX**. Simulation never controls hardware. |
| "Cannot reach the SE7ENX Bridge" | Bridge running? Is this the **bridge's** URL (printed at startup, default port 8787; dev stack: the "Bridge URL" banner line)? It is not the KNX interface's address (UDP 3671) and not the dev stack's `udp://…` fake-interface port. `SE7ENX_HOST` not `127.0.0.1` when using another device? Bridge log says `Rejected request from origin '…'`: add that origin to `SE7ENX_ALLOWED_ORIGINS`. Docker appliance: open its own address (it serves the app). Mixed-content rules (table above). |
| "Pairing code is wrong or has expired" | Codes are single-use and rotate every 15 min — use the newest one in the bridge log. |
| `GA_NOT_ALLOWED` | Add the address to `SE7ENX_ALLOWED_GROUP_ADDRESSES` on the bridge. |
| `KNX_CONFIRMATION_TIMEOUT` / `KNX_NEGATIVE_CONFIRMATION` | Interface not on the bus, bus power missing, interface overloaded. |
| ON confirmed but lamp shows "waiting for feedback" | Wrong status address or the actuator sends no feedback. |
| `ON · UNVERIFIED` | No status address configured — the device state cannot be confirmed. |
| Live updates stop behind a proxy | Disable buffering/compression for `/api/v1/events`. |
| Camera: "permission denied" / "in use" | Allow the camera in site settings; close other apps using it. Requires HTTPS or localhost. |
| Voice not available | Browser without Web Speech API (e.g. Firefox) — use gestures or manual control. |
| Home Assistant sign-in loops / fails | HA must be reachable over HTTPS from this device; start sign-in again from the wizard (stale callbacks are refused for safety). |

## Limitations

* One light per wizard session (the bridge API supports up to 16 lights per session).
* KNX lights: switching (1.001), brightness (5.001) and relative dimming (3.007); blinds and sensors are
  supported. **No KNX colour yet** (DPT 232.600/251.600/242.600/7.600 need verified group addresses first).
* Shelly RGB/RGBW components and Tuya devices are not integrated yet (requirements in
  [docs/LIGHTING_AND_HOME.md](docs/LIGHTING_AND_HOME.md#5-not-implemented-yet--requirements-no-placeholders-in-the-product)).
* Colour/effect support for Home Assistant and MQTT lights was verified against protocol fakes and a real
  Mosquitto broker, **not against physical colour lights**.
* Gesture recognition depends on lighting, camera quality and device performance; it is a
  convenience input, not a safety function — manual control and the emergency stop remain primary.
* Speech recognition availability, accuracy and privacy depend on the browser vendor.
* Routing (multicast) cannot provide bus confirmation; non-admin Home Assistant users get no bus confirmation.
* Account sessions are stored in SQLite and survive a hub restart; pairing-code sessions (clients paired
  without an account) are kept in memory, so a hub restart requires pairing those clients again.
* **Not verified on real KNX hardware or a real Home Assistant**; TCP tunnelling, KNX Secure and routing are implemented via xknx but untested.
* After a read timeout or a KNX reconnect, "Device confirmed" can show a stale cached value ([SE7-02](SECURITY_AUDIT.md)).
* The header **Stop hands-free** button (or `Esc`) applies to the current browser; **Stop all devices**
  (Devices) is enforced by the hub for every client. Earlier audit findings: [SE7-04](SECURITY_AUDIT.md),
  [SE7-07](SECURITY_AUDIT.md).
* Full list of known weaknesses: [SECURITY_AUDIT.md](SECURITY_AUDIT.md#4-findings-register).

## Project structure

```
src/app/                 Next.js app router (page, layout, /api/health)
src/components/          UI: lamp (R3F + SVG fallback), panels, wizard, primitives
src/lib/                 domain logic: knx, state, commands, adapters, bridge client, ha, gesture, voice, net
tests/unit|integration|e2e   Vitest + Playwright
bridge/                  SE7ENX Bridge (FastAPI + xknx), tests, fake KNXnet/IP interface, Docker/systemd
docs/                    API contract, architecture, security, screenshots
audit/                   security probes + raw results referenced by SECURITY_AUDIT.md
```

## License

**Software — Apache License 2.0** ([`LICENSE`](LICENSE)). Releases of SE7ENX up to and
including **v0.1.0 remain MIT**; the historical MIT license text is preserved in
[`NOTICE`](NOTICE). The Apache-2.0 change applies prospectively from the merge of the
governance upgrade pull request into `main` (see [`docs/LICENSING.md`](docs/LICENSING.md)).
**Original documentation — CC BY-NC-SA 4.0** ([`LICENSE-DOCS`](LICENSE-DOCS)); commercial
reuse needs separate permission. The SE7ENX name and logo are brand assets owned by the
founder — see [`TRADEMARKS.md`](TRADEMARKS.md); the software license does not grant
trademark rights.

Third-party software keeps its own license: xknx (MIT), MediaPipe Tasks Vision and the hand
landmark model (Apache-2.0), Three.js/R3F/Drei (MIT), Radix UI (MIT), Next.js (MIT), FastAPI
(MIT), uvicorn (BSD-3-Clause), aiomqtt/paho-mqtt (BSD-3-Clause / EPL-2.0+EDL-1.0),
websockets (BSD-3-Clause), argon2-cffi (MIT), cryptography (Apache-2.0/BSD).

**SE7ENX — Founded and Created by Abdelkhalek Mammeri**
**Founder & Project Lead: @Ab40D**
**Copyright © 2026 Abdelkhalek Mammeri**
