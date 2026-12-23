# Feature verification matrix

As of 2026-12-23 (Community Preview RC). **Verified** = automated test against the real code. **Fake** = verified only against a
protocol fake or mock. **Simulated** = demo behaviour, no real system behind it. **Hardware** = needs
physical equipment and has not been validated. **Absent** = not implemented.

| Feature | Status | Evidence / note |
| --- | --- | --- |
| Web dashboard, devices, rooms | Verified | unit + Playwright |
| Accounts, roles, sessions, audit ledger | Verified | pytest, appliance E2E |
| Public demo (browser-only hub) | Simulated | `tests/unit/demo-hub.test.ts`, `tests/e2e-demo` |
| 2D building twin | Verified (new) | shows hub-reported state, floor filter, room focus, cover position bars; two sample buildings in the demo; demo E2E |
| 3D lamp twin | Verified | Playwright (software WebGL) |
| 3D whole-building twin | Absent | only the single-lamp 3D view exists |
| Engineering Studio (KNX project, DPT console, Zigbee/Matter workspaces) | Verified (UI) + Simulated (demo pairing/commissioning) | unit tests for project validation/CSV; real Zigbee/Matter stacks absent — see ZIGBEE/MATTER docs |
| Lighting (on/off, dim, colour) | Fake / Hardware | colour not against physical lights |
| Shutters / blinds | Fake / Hardware | |
| HVAC / climate, fans | Fake / Hardware | per integration support |
| Locks, security alarm | Simulated / Hardware | confirmation required for sensitive commands |
| Energy | Verified (current values) / Hardware | Building Health & Energy centre sums *reported* power per device; no energy history or analytics yet |
| Smoke / motion alarm reactions | Simulated | demo only |
| Building health & energy centre | Verified | pure model unit-tested (`health-model.test.ts`); offline/alarm/stale/integration issues from reported data only |
| Device timeline | Verified | `GET /devices/{id}/timeline` from the audit ledger (device.view enough); demo hub records simulated command/sensor events |
| Notifications | Verified | hub API wired (`/api/v1/notifications`, audience-filtered, per-user read state); pytest `test_automations_api.py`; demo alerts are simulated |
| Automations / scheduling | Verified | hub API wired (`/api/v1/automations|scenes`): compile-on-save, dry-run, traces, scheduler; Automation Studio UI; demo hub implements the same API against simulated devices (unit-tested; browser E2E 16/16 green incl. dry-run traces, desktop + mobile) |
| KNX (xknx) | Fake / Hardware | switching, brightness, relative dimming; no KNX colour |
| MQTT | Fake (+ real Mosquitto in earlier work) / Hardware | |
| Home Assistant | Fake / Hardware | mock only |
| Shelly | Fake / Hardware | |
| Node-RED webhooks | Fake | |
| Hand gestures (MediaPipe) | Verified with synthetic video | not measured with real users |
| Voice (Web Speech) | Verified with a mocked recogniser | accuracy and privacy depend on the browser |
| Languages en / fr / ar / dz | Verified (keys type-checked) | translations of new strings need native review |
| PWA install | Not tested on real phones | manifest and service worker added |
| Android client | Builds in CI (debug-signed, lint passes) | never run on a phone or emulator; no release signing key yet |
| iOS native app | Absent | use the PWA |
| Windows Hub installer | Verified on a CI runner (Windows Server 2022) | install, health, UI, restart, reinstall, uninstall; not Windows 10/11 desktop; unsigned |
| Linux Docker Hub | Verified in CI | amd64 image started and health-checked; arm64 built, not run |
