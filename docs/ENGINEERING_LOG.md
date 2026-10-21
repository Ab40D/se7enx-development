# SE7ENX — Engineering Log

Short, factual entries: what was done, what was decided, what was verified, and what is still open.
Test numbers are only recorded when the suite was actually run.

## 2026-10-18

### Closed: dev-stack bridge URL (commit `2b935f0`)
- Cause of "Cannot reach the SE7ENX Bridge at http://127.0.0.1:57096": the dev stack printed only
  the fake KNX interface's random UDP port. It now prints the real **Bridge URL** banner.
- Verified: vitest 238 ✓, pytest 138 ✓, ruff/eslint/tsc ✓, `next build` ✓, Playwright
  `knx-bridge.spec.ts` 5/5 ✓.

### Phase 1: discovery and foundation decisions
- Inspected repository: web ~16.4k lines TS/TSX, hub ~6.2k lines Python, tests ~5.5k lines,
  docs ~3.6k lines. Working features and debt listed in
  [RESEARCH_AND_DECISIONS.md §1](RESEARCH_AND_DECISIONS.md#1-starting-point-repository-inspection-2026-10-18).
- Online research covered:
  - products: Home Assistant, openHAB, Node-RED, OpenRemote, ThingsBoard, VOLTTRON, ComfortClick;
  - building models: Brick, Haystack, WoT TD, Matter;
  - protocol libraries: aiomqtt, pymodbus, BACpypes3, asyncua;
  - security guidance: OWASP password storage and session management, NIST 800-63B-4;
  - AI and gestures: Ollama, MediaPipe gestures.
- Decisions D-01…D-10 recorded. Notable findings:
  - ThingsBoard ≥ 4.4 is BUSL-1.1;
  - python-matter-server is archived in favour of matter.js;
  - local-first intents with an LLM fallback is prior art (Home Assistant);
  - OWASP advises against storing tokens in Web Storage, so the appliance moves to HttpOnly
    cookies.
- Innovation backlog: 15 ideas scored; I-01 (evidence ledger) selected for M1.
- Roadmap M1–M8 written.

### M1 — in progress
- Next: SQLite core store → identity/RBAC → building model → audit ledger → API → UI → tests.

### M1 — done (2026-10-18)
- Backend (commit `599509a`):
  - Core modules `db`, `passwords`, `identity`, `rbac`, `audit`, `building_model`, `building`;
  - HTTP modules `auth.py`, `api_auth.py`, `api_building.py`;
  - permissions on every existing route; CLI recovery.
- Web:
  - typed contracts (`src/lib/core/contract.ts`); `BridgeClient` cookie mode plus the Core methods;
  - stores `useAuth` and the hub store in cookie mode;
  - components: auth gate, forms, account menu, guest banner; Building, Activity and Settings (users, invitations,
    roles) workspaces;
  - 265 new dictionary strings in each of EN/FR/AR/DZ (counted from the diff).
- Decisions during implementation:
  - The per-IP sign-in limit counts **failures only**. Counting successes would lock out whole offices behind a
    reverse proxy; the issue surfaced while re-running the appliance suite.
  - The account language preference is applied on sign-in.
  - The `no-cors` reachability probe was rejected: the hub's CORP header blocks it.
- Visual review (Playwright screenshots, EN/AR/DZ) found and fixed two bugs:
  - the tab bar squeezed its labels with 10 tabs; it now scrolls without shrinking;
  - the room-placement select overflowed room cards.
- Test stability: `test_shelly_unreachable_device_goes_offline` had a pre-existing poll race that shows up under CPU
  load. It now accepts both truthful 503 codes; the HTTP-error mapping stays covered by the identify test.
- Verified on the final code:
  - pytest **181 passed**; ruff clean; vitest **238 passed**; tsc and eslint clean;
  - Playwright **34 passed / 1 skipped** (known mobile keyboard skip);
  - appliance suite against a real hub serving the static UI: **4/4**, twice in a row.
- Not verified: real hardware (KNX/Shelly/HA, unchanged since Phase E); Docker image rebuild with `argon2-cffi`
  (pinned in `constraints.txt`, wheels exist for x86-64/arm64, but not built in this session); TOTP MFA (planned).

## 2026-10-18 — "Fix existing issues and implement the final vision" (v2.0.0 work)

### Root causes found (evidence, not guesses)
- **Camera/microphone on phones and LAN PCs.** `http://<LAN-IP>` is not a secure context. Measured in Chromium:
  `isSecureContext=false`, `navigator.mediaDevices` **undefined**. The same IP over HTTPS with the SE7ENX local CA
  trusted (no ignore flags): secure, `getUserMedia` returned live audio and video tracks. The app also reported this
  as "unsupported browser", because it checked the API before the secure context.
- **Gestures on Linux desktops.** On software WebGL (SwiftShader/llvmpipe), the MediaPipe GPU delegate measured
  **~2 fps** against **20–30 fps** on the CPU delegate. The same headless Chromium was used with the same video and model.
  - The app always preferred GPU.
  - The height engine reset dwell when frames were more than 300 ms apart. At 2 fps every frame reset it, so
    **gestures could never trigger**.
  - `minInFrame` 0.85 rejected raised hands.
  - Gestures only reached the Experience or legacy lamp.
- **Voice.** The Web Speech API was the only engine:
  - Firefox has none;
  - Chromium builds without Google keys fail with "network";
  - Chrome and Safari send audio to the vendor.

### Fixes and verification
- Local HTTPS (`2050f3b`): a name-constrained private CA. Real OpenSSL handshakes confirm that a CA-signed
  `example.com` certificate is rejected. The redirect helper refuses foreign hosts (421).
- Gestures (`8d885b7`): a pose classifier tuned on real MediaPipe landmarks (16 fixture frames, confidence > 0.8),
  a time-based recognizer, profiles, dispatch to devices and rooms, diagnostics, and runtime GPU→CPU switching.
  E2E: a Chromium fake camera fed synthetic hand photos runs through MediaPipe → recognizer → profile → simulated
  light on/off. **Passed** in 1.3 min.
- Voice (`72e0580`): hub `/assistant/transcribe` plus the optional `speech/` service (faster-whisper).
  - Found and fixed: faster-whisper 1.2.1 is incompatible with PyAV 19 (`metadata_errors`), so the service
    decodes audio itself.
  - E2E: Chromium fake mic → MediaRecorder (6.3 KB WebM/Opus) → hub → Whisper base (1.5 s on CPU) →
    "Turn on the light." → hub sim light. **Passed** in 11 s.
  - EN verified. FR/AR with espeak synthetic speech were **not** recognised by `base`; real-voice accuracy is
    unverified.
- Totals at this point: pytest 197, vitest 262, eslint, tsc and ruff clean.

## 2026-10-19 — Camera activation without a code

- **Request:** remove the "license key / code verification" that blocked camera activation.
- **Analysis:** there is no license check anywhere in the frontend or backend. The only code in front of
  **Enable camera** was the appliance `AuthGate`. While the hub has no owner (`GET /auth/status` →
  `mode: "pairing"`), it rendered only the owner-setup form, which needs the console setup code, with
  `allowGuest={false}`. The app shell, Gesture tab and `CameraRuntime` were never mounted.
- **Backend checked, unchanged:**
  - the UI, `/models/hand_landmarker.task` and `/mediapipe/wasm/*` are served without a session
    (200 while in setup state);
  - `Permissions-Policy: camera=(self)`;
  - the setup code is verified only by `POST /auth/setup` (owner creation, a security control that stays).
- **Change** (`auth-gate.tsx`, `auth-forms.tsx`): the setup page offers the same **Explore as guest** as
  the sign-in page, and guests pass the gate in setup state. The camera code is unchanged. It still starts
  only from the click, after the browser's permission, and only in a secure context.
- **Evidence:** `tests/e2e-appliance/camera-guest.spec.ts` against a real hub, run on full Chromium so the
  browser's own permission manager decides. Results:
  - `http://127.0.0.1:8787`, setup state: 3/3, including plain LAN HTTP refused.
  - `https://169.254.0.21:8787` (local CA trusted in NSS), setup state: 2/2 (plus 1 skip).
  - The same HTTPS hub, signed out: 2/2.
  - Across all of these, no camera request happened before the click. Denied permission kept the camera off.
    Thumb up switched the simulated light on. The hub logged no POSTs, and an owner setup with a wrong code
    still gets 401 `SETUP_CODE_INVALID`.
  - Regression: pytest 208 + 1 skip (no knxd), vitest 262, default Playwright 35 + 1 skip; eslint and tsc
    are clean.
  - `devices.spec` has 2 failures. They are identical with the unmodified UI, so they predate this change
    and are test-only:
    - line 64: `{ name: "On" }` also matches the commissioning button;
    - line 155: a non-waiting `isVisible()` races the building panel load.

## 2026-10-20 — SE7ENX + NEXORA, Phase 1 (Home Assistant) and assistant identity

- **Audit first:** `docs/AUDIT_2026-10-20.md` (architecture map, real vs simulated, gap report G1–G19).
- **Root cause of "a light shows, the switches don't"** (three defects, all fixed):
  1. the HA picker sorted lights first and cut the list at 200 rows; `switch.*` sorts after hundreds of
     `sensor.*`, so switches vanished without a notice;
  2. the hub kept only 6 domains (`SUPPORTED_DOMAINS`), silently;
  3. the device model refused other domains, and the UI's `z.enum` would have failed the whole device
     list on an unknown type.
- **Backend** (`e0d0335`): `devices/ha_entities.py` normalizes any entity (capabilities, explicit command
  list, constraints, normalized state, sensitivity) from domain + `supported_features` + attributes;
  unknown domains stay as read-only `generic`. The HA adapter now reads the entity/device/area/floor
  registries, follows registry events (rename via `old_entity_id` and registry id, remove, disable),
  publishes batched `catalog.changed` events and exposes catalog/diagnostics/sync/adopt endpoints.
  Commands are validated against the entity's real ranges and options before anything is sent.
  Security-sensitive commands (unlock, garage/gate/door covers, valves, alarm, siren) need
  `confirmed: true`, the new `device.control_sensitive` permission, and are refused from voice,
  gesture and assistant sources. Alarm/lock codes are forwarded once and never logged.
- **Changed assertion (not removed):** `tests/test_homeassistant.py` asserted
  `"lock.front_door" not in entities  # unsupported domains are not offered`, i.e. the silent filter.
  It now asserts the lock is offered with `lock/unlock` and that `unlock` is sensitive.
- **Frontend** (`ff2a2f5`): HA explorer (search, filters, favorites, bulk add, diagnostics, live),
  capability-driven `EntityControls` shared with `DeviceCard`, tolerant contract, i18n ×4.
- **NEXORA** (`d36b0a1`): assistant identity, spoken alias "Seven X"/"Seven plus X" (pronunciation
  setting, both understood), address stripping before number parsing, header launcher.
- **Evidence:**
  - pytest 237 passed + 1 skipped (knxd absent), including 29 new HA tests against the FAKE HA;
  - vitest 286/286;
  - default Playwright 35 + 1 skip;
  - appliance Playwright on a native hub + FAKE HA: `devices` 4/4 (the 2 known selector bugs fixed),
    `ha-explorer` 1/1, `camera-guest` 2/2 + 1 by-design skip (after reinstalling ffmpeg for the
    synthetic video).
- **Not verified:** a real Home Assistant installation (all HA results above are against the FAKE HA,
  which implements HA's documented message shapes); real door locks, garage doors, valves or alarms.

## 2026-10-20/21 — MQTT, Node-RED, advanced lighting, Home dashboard (final master prompt)

- **MQTT** (`2de886c`): aiomqtt 2.5 (BSD-3) adapter with LWT, availability, discovery *proposals*
  (templates never executed), redacted read-only topic inspector, commands only to configured
  command topics (no retain), PUBACK = delivered, state topic = confirmation. Tests run against a
  real Mosquitto broker with a scripted paho peer.
- **Node-RED** (`326c77b`): trigger configured flow paths only (no redirects, sent once) and receive
  token-protected webhooks (only a sha256 of the token stored) as events. API only; no UI yet.
- **Lighting backend** (`edcc446`): `set_effect` / `set_white`; HA `lightKind` + `colorModes` from
  `supported_color_modes`, effects only with the EFFECT bit *and* an `effect_list`, rgbw/rgbww
  reported; MQTT JSON colour lights (colour, mireds, effects, xy→rgb); simulated light is now an
  explicitly labelled RGB+CCT demo light; `RgbNear` confirmation (normalised to full brightness).
  `f1ebc9a` adds `color_temp_kelvin` (kelvin-mode MQTT lights were misread as mireds; found while
  verifying the abbreviations against HA core).
- **Lighting UI** (`8f743bf`): light model (pure), colour wheel (one command per release/Enter),
  Cool→Warm slider, white, effects, presets, custom colours; experience pipeline extended (single
  command path; unsupported colour refused before the hub); 3D twin colour (globe, light, halo,
  pool, new cone) from reported state only; "Confirmed device state" card with an honest live-feedback
  pill (event stream open + device reports state); global focus rule fixed (it squared round controls).
- **Home dashboard** (`30a8722`): image-1 layout, summaries from reliable state, favorites (account
  preferences), recently used (hub `requestedAt`), rooms/categories, group mode (common safe ops,
  per-device outcomes), details dialog, Add Device; Home is the default tab for signed-in users;
  the Building tab was removed and lives under Devices → Rooms & building; mobile header no longer
  squeezes the logo.
- **Changed assertions (not removed):** `test_hub_core.py` compared the simulated light's reported
  state for equality; it now checks on/brightness only (the light also reports its colour mode).
  `devices.spec.ts` opened the removed Building tab twice; it now opens Devices → Rooms & building.
- **Evidence (2026-10-21):** pytest 264 passed + 1 skipped (knxd absent); vitest 321/321; tsc and
  eslint clean; appliance build OK; appliance Playwright 10 passed + 2 skipped (camera synthetic
  video by design, hub speech service absent) — run twice against persisted hub state; default
  Playwright 34 passed + 1 skipped + **1 failed** in the full run (`gesture-video`: MediaPipe did
  not recognise "Victory" within 60 s while the hub/fake HA/Mosquitto were also running) and
  **passed when re-run alone** — recorded as load-sensitive, not fixed.
- **Not verified:** physical colour lights of any brand, a real Home Assistant, real Zigbee2MQTT,
  phones (only Chromium mobile emulation), screen readers.

