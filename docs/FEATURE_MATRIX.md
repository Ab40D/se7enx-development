# Feature verification matrix

As of 2026-12-23. **Verified** = automated test against the real code. **Fake** = verified only against a
protocol fake or mock. **Simulated** = demo behaviour, no real system behind it. **Hardware** = needs
physical equipment and has not been validated. **Absent** = not implemented.

| Feature | Status | Evidence / note |
| --- | --- | --- |
| Web dashboard, devices, rooms | Verified | unit + Playwright |
| Accounts, roles, sessions, audit ledger | Verified | pytest, appliance E2E |
| Public demo (browser-only hub) | Simulated | `tests/unit/demo-hub.test.ts`, `tests/e2e-demo` |
| 2D building twin | Verified (new) | shows hub-reported state; demo E2E |
| 3D lamp twin | Verified | Playwright (software WebGL) |
| 3D whole-building twin | Absent | only the single-lamp 3D view exists |
| Lighting (on/off, dim, colour) | Fake / Hardware | colour not against physical lights |
| Shutters / blinds | Fake / Hardware | |
| HVAC / climate, fans | Fake / Hardware | per integration support |
| Locks, security alarm | Simulated / Hardware | confirmation required for sensitive commands |
| Energy | Simulated / Hardware | power sensor values only; no energy history or analytics |
| Smoke / motion alarm reactions | Simulated | demo only |
| Notifications | **Absent in the hub** | backend class exists, not wired to any API; demo alerts are simulated |
| Automations / scheduling | **Absent in the hub** | backend module exists, not wired; demo rules are simulated. Scenes run through integrations (Home Assistant) or demo |
| KNX (xknx) | Fake / Hardware | switching, brightness, relative dimming; no KNX colour |
| MQTT | Fake (+ real Mosquitto in earlier work) / Hardware | |
| Home Assistant | Fake / Hardware | mock only |
| Shelly | Fake / Hardware | |
| Node-RED webhooks | Fake | |
| Hand gestures (MediaPipe) | Verified with synthetic video | not measured with real users |
| Voice (Web Speech) | Verified with a mocked recogniser | accuracy and privacy depend on the browser |
| Languages en / fr / ar / dz | Verified (keys type-checked) | translations of new strings need native review |
| PWA install | Not tested on real phones | manifest and service worker added |
| Android client | See CI "Packages" | not tested on a physical phone |
| iOS native app | Absent | use the PWA |
| Windows Hub installer | See CI "Packages" | not tested on a user's PC |
| Linux Docker Hub | Verified in CI | see CI "CI" and "Packages" |
