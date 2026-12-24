# Changelog

## Governance upgrade — pending PR merge (2026-12-24)

- Software licensing and package/container metadata move to Apache-2.0 prospectively from the
  governance upgrade PR merge into `main`; original documentation is CC BY-NC-SA 4.0.
- The existing `v0.1.0` tag at `5a5353d599c111e10410d94fd0c4fdf66ea15443` and releases through
  v0.1.0 remain MIT. The historical MIT text is preserved verbatim in `NOTICE`; no tag or Git
  history is rewritten.
- The official Discord invitation is integrated into community documentation and GitHub templates.
- The governance PR is left unmerged for founder review. The actual merge commit hash will be
  recorded in `NOTICE` and `docs/LICENSING.md` after that merge.

## Community Preview RC — 2026-12-23

_Launch execution, repository (same day):_ the launch token cannot create repositories, so
v0.1.0 releases publish on the canonical repository itself: `.github/workflows/release.yml`
now releases with the built-in token, and the Download Center points at the real
`…/se7enx-development/releases` URL. `distribution/downloads-repo/` remains the prepared
front page for an optional future dedicated downloads repository.

_Launch execution (same day):_ artifact names aligned to the official product files
(`SE7ENX-Windows-Hub-x64-Setup-VERSION.exe`, `SE7ENX-Android-VERSION.apk`); the release no
longer dies when Android signing secrets are absent — it publishes the verified artifacts
with an explicit `ANDROID-UNAVAILABLE.txt` notice and matching release-notes rows
(`scripts/release-notes.sh` now builds its table from the actual artifacts). Full-history
secret scan (all revisions, token patterns + tracked-file inventory): clean; only generic
example addresses (e.g. in docs/UI hints) and RFC1918/CIDR definitions present.

_Launch preparation (same day):_ **MIT licence approved by the founder** (blocker G1
closed). Website: cinematic hero with an original architectural visual and the slogan
"Give Your Building a Digital Life.", founder section with the verified GitHub/LinkedIn/
portfolio links, an honest per-platform Download Center (no fake buttons — unpublished
artifacts say so), research-collaboration and contribution sections; the health centre is
now branded **SE7ENX Pulse**; Open Graph/Twitter metadata added. Launch material:
`docs/PRESS_KIT.md`, `docs/GOOD_FIRST_ISSUES.md`, `docs/WEBSITE_DEPLOYMENT.md` (Vercel:
preview → verify → production), `docs/launch/ANNOUNCEMENT.md` (drafts incl. the
"THE BUILDING IS ALIVE" storyboard). Repository inspection (read-only): public
`Ab40D/se7enx` is the founder's portfolio site, not product source — recommendation
recorded in `docs/FOUNDER_REVIEW.md` G2. Still nothing merged, tagged, published or
deployed; Vercel connection, downloads-repo creation, signing secrets, Discord server and
the release tag remain founder actions listed in the review package.

_Final review package (same day):_ `docs/FOUNDER_REVIEW.md` — re-verified the final tree
(frontend 346, hub 267 passed/5 skipped, browser E2E 16/16 desktop+mobile, both builds
green), documented the exact public deployment/distribution steps and every remaining
blocker (7 gating, 7 non-gating). The `LICENSE` added with the finish pass is recorded as
**pending the founder's explicit approval**. No new features; no merge, tag, publish or
deploy performed.

_Finish pass (same day):_ real-browser E2E for the demo now runs green — **16/16** Playwright
specs (desktop + mobile) driven by Chromium 138 against the static demo build, incl. Automation
Studio traces, Engineering Studio simulations, health centre, twin floor focus and Arabic RTL.
The run exposed a real bug: automation trigger/action and KNX role labels rendered as raw keys
in all four languages — dotted i18n leaf keys do not survive the translator; keys restructured
to nested objects with a regression test. Playwright configs accept `SE7ENX_CHROMIUM_PATH` for
environments whose browser CDN is restricted. `LICENSE` (MIT, as already declared) added.
Frontend 346 tests, Hub pytest, typecheck, lint and both builds all green. No new features;
nothing published or deployed.

- **Automation Studio (real):** the hub's automation engine and notification store are now
  wired to an authenticated, permission-checked API (`/api/v1/automations`, `/scenes`,
  `/notifications`) with compile-on-save validation, dry-run, execution traces, run history,
  scenes and live notification events. New visual editor (TRIGGERS → CONDITIONS → ACTIONS).
- **Demo parity:** the in-browser demo hub implements the same automation/scene/notification
  API against simulated devices, with seeded Morning / Motion-lighting / Leaving-home
  automations, device-state triggers and an execution trace.
- **Engineering Studio:** new Studio tab — KNX group-address project editor (validation,
  CSV import/export, browser-local), DPT command/test console (dry-run), group monitor
  (simulated in demo, honestly unwired on a real hub), Zigbee pairing and Matter
  commissioning demonstrations (labelled simulations), and a compatibility catalogue.
- **Cinematic introduction:** "THE BUILDING COMES ALIVE" — blueprint → hub pulse → devices
  activate → Digital Twin → SE7ENX reveal, ~8 s, first-visit only, skippable, reduced-motion
  and no-autoplay-sound safe.
- **Website sections:** product, downloads (no fake buttons) and community sections below the
  demo building, with founder attribution.
- **Docs:** VISION, ENGINEERING_STUDIO, KNX_ENGINEERING, ZIGBEE/MATTER integration,
  DEVICE_MODEL, DEVICE_DISCOVERY, AUTOMATION_STUDIO, DIGITAL_TWIN, INSTALLATION set,
  GETTING_STARTED, INTEGRATIONS, COMPATIBILITY, COMMUNITY, RELEASE_READINESS; Proxmox VM
  installer script that refuses to run on the hypervisor.


## Unreleased

### Added: SE7ENX Core foundation (M1 of the Building OS roadmap)
- **Accounts:**
  - The owner account is created on first run with the console setup code.
  - Sign-in by username or e-mail; *keep me signed in* (30 days).
  - Profile, preferences (language follows the account; assistant personality), password change, list and revoke
    signed-in devices.
  - Single-use reset codes, issued by an administrator or by the host CLI: `se7enx-bridge reset-password`.
  - Invitations and self-registration (off by default).
- **Roles and permissions:**
  - Five roles: owner, administrator, engineer, technician, user.
  - A permission catalogue enforced by the hub on every API route.
  - A configurable matrix with guardrails, and rank-based user management.
- **Building model:** sites, buildings, floors, rooms and zones; device placement; templates (apartment, house, office)
  imported atomically; stored in `config.json`, schema v2 (v1 files upgrade in place).
- **Audit ledger:** who did what, through which interface (app, voice, gesture, assistant, console) and the real outcome.
  Secrets are never stored. Retention is set with `SE7ENX_AUDIT_RETENTION_DAYS`. Shown in the **Activity** tab.
- **UI:**
  - Appliance: onboarding and sign-in gate.
  - Guest mode (simulation only, remembered, never nagged).
  - Account menu; **Building**, **Activity** and **Settings** tabs (users, invitations, roles matrix).
  - All in English, French, Arabic and Algerian Darija.
- **Docs:** research and decision record, roadmap, innovation backlog, engineering log; `docs/API.md` (Core API);
  deployment and user guides.

### Security
- Passwords: Argon2id (m=19 MiB, t=2, p=1); NIST SP 800-63B-4 rules (min 15, no composition rules, blocklist).
- Sessions persist in SQLite and only their hashes are stored.
  - Same-origin UI: HttpOnly, SameSite=Strict cookie, with a CSRF check on the `Origin` header.
  - Allowed cross-origin apps: bearer tokens.
- Brute force: progressive lockout per login name, existing or not. The per-IP limit counts **failed** sign-ins only.
- Once accounts exist, pairing is disabled. SE7-04 (no roles) is mitigated; see `SECURITY_AUDIT.md`.

### Fixed
- **The camera no longer needs the setup code (appliance).** Until the owner account existed, the
  first-run page showed only the setup-code form, so the Gesture tab and **Enable camera** could not be
  reached without the console code. The first-run page now also offers **Explore as guest**, as the
  sign-in page already did. Guests get the simulation only. The setup code is still required to create
  the owner account (`POST /api/v1/auth/setup`, unchanged), and the browser's HTTPS and camera-permission
  rules still apply. Test: `tests/e2e-appliance/camera-guest.spec.ts`.
- **Dev stack showed the wrong address.** `bridge/tools/dev_stack.py` printed only the internal fake
  KNX interface (`127.0.0.1:<random UDP port>`), never the bridge URL. Entering that address in the
  app failed with "Cannot reach the SE7ENX Bridge". The dev stack now prints a banner once the
  bridge is listening: Bridge URL, pairing code, allowed origins and the simulated light. The fake
  interface is marked *internal, not the bridge URL*. If the port is taken, it says so and
  suggests `--port`. Regression tests: `bridge/tests/test_dev_stack.py`.
- **"Cannot reach the SE7ENX Bridge" hint.** It now names the usual causes: not the bridge's own
  URL (default port 8787; not the KNX interface's 3671); the origin not allowed, recognisable by the
  bridge's `Rejected request from origin '…'` log line; or, with the Docker appliance, opening
  its own address instead. The browser cannot tell these causes apart. The bridge's
  `Cross-Origin-Resource-Policy: same-origin` header also blocks `no-cors` probes, so the hint lists
  both rather than guessing.
- The bridge URL field warns when port **3671** (KNXnet/IP) is entered.
- One ESLint error in `tests/e2e/fixtures.ts` (Playwright's `use` callback flagged as a React
  hook).

## 1.1.0 (2026-10-17): local-first hub

### Added
- **Local appliance**: `Dockerfile` (one image: static web UI + hub), `deploy/appliance/compose.yaml`,
  `.env.example`, opt-in host-network override for KNX routing/discovery, health check, persistent
  `/data` volume, pinned runtime dependencies (`bridge/constraints.txt`).
- **Unified device layer** in the hub: device model with capabilities, reported vs requested state,
  persistent configuration (`config.json`) with credentials kept separately (`secrets.json`, 0600),
  credential-free export, simulated sample devices.
- **Shelly** by local IP: Gen1 HTTP API and Gen2+ RPC (Plus/Pro/Gen3/Gen4), digest/basic auth,
  identification, capability detection from the device, relays, dimmers (absolute + relative),
  covers (positioning only when calibrated), power/energy, multi-channel, status polling.
- **Home Assistant (server-side)**: WebSocket client in the hub with reconnect, entity allowlist,
  confirmation via `state_changed`; the access token never reaches the browser.
- **KNX device mapping** on the existing xknx connection: switch, light (5.001 absolute, 3.007
  relative), cover (1.008, stop, 5.001 position with inversion), sensors; only configured addresses
  are written.
- **Safety**: per-device "real control" switch (off by default, explicit acknowledgement), hub-wide
  emergency stop, per-device minimum command interval, one command in flight per device.
- **Network policy**: optional `Host` allowlist (`SE7ENX_ALLOWED_HOSTS`, `auto`) with same-origin
  acceptance; `SE7ENX_ALLOWED_ORIGINS=none`; device hosts restricted to local addresses.
- **UI**: Devices tab (pairing in the appliance, integration status, capability-driven controls,
  add Shelly / Home Assistant / KNX / simulated devices, export).
- Docs: `docs/LOCAL_DEPLOYMENT.md`, `docs/HARDWARE_TEST_MATRIX.md`, `docs/LOCAL_FIRST_PLAN.md`,
  device API in `docs/API.md`.

### Changed
- Browser-side Home Assistant OAuth tokens are kept in memory only (no `sessionStorage`); the
  wizard no longer recommends an HA administrator account. In the appliance the browser-side HA mode
  is replaced by the server-side integration.
- The appliance UI uses `connect-src 'self'`, which also blocks the MediaPipe usage telemetry.
- Bridge runtime dependencies now declare `httpx2` and `websockets` explicitly.

### Fixed
- Actuator status feedback that arrived before the command's HTTP response was treated as stale
  ("No status feedback"). Reproduced on 1.0 as well; fixed with a regression test.

### Not verified
- Physical Shelly devices, real Home Assistant installations and real KNX hardware (see
  `docs/HARDWARE_TEST_MATRIX.md`); ARM64 builds; Proxmox LXC (not provided yet).

## 1.0.0 (2026-10-15)
- SE7ENX Smart Light Experience: simulation, 3D lamp, gestures, voice, KNX bridge (xknx), browser
  Home Assistant path, Vercel deployment, audits and documentation.
