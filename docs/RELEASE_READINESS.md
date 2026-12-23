# SE7ENX Community Preview — Release Readiness

Prepared 2026-12-23 on the Community Preview release-candidate branch. This document records
what was **actually verified in this session**, and what is blocked or not implemented. It does
not call anything production-ready beyond this evidence.

## Verified in this session

| Layer | Evidence |
| --- | --- |
| Hub automations/scenes/notifications API | New pytest suite `bridge/tests/test_automations_api.py` (6 tests): RBAC, compile-on-save, dry-run sends nothing, real runs through the registry, scenes, notifications, pairing-mode sessions |
| Full Hub test suite | `bridge`: all tests pass (incl. the 6 new ones) |
| Web app unit/integration tests | 332+ tests pass, including new Automation Studio / KNX project / demo-hub automation tests |
| Type checking | `tsc --noEmit` clean |
| Lint | ESLint clean on all new/changed files |
| Demo build | `npm run build:demo` succeeds; static site serves (HTTP 200, correct title) |
| Proxmox installer script | `bash -n` syntax check; refuses to run on a Proxmox hypervisor by design |

## Added in the second RC session (same day)

Building Health & Energy centre (unit-tested pure model over reported data), Device Timeline
(`GET /api/v1/devices/{id}/timeline`, pytest-covered; demo records simulated events), twin floor
filter/room focus/cover bars, a second sample building (Demo Office), guided getting-started
checklist, automation JSON import/export, and the KNX area/line topology + device/room/automation
mapping panel. Frontend suite: 345 tests green; bridge suite green; lint, typecheck and both
builds green. Browser E2E remains unrun in this sandbox for the reason below.

## Not verified here (and why)

| Item | Blocker |
| --- | --- |
| Browser E2E (Playwright, incl. 3 new demo specs for Automations/Studio/website) | No browser binary can be downloaded in this sandbox (Playwright CDN is outside the allowed network). Specs are committed; run `npm run build:demo && npm run test:e2e:demo` where a browser exists. Audit A11 flakiness also remains open. |
| Physical KNX / Shelly / HA / MQTT hardware | No lab hardware in this environment (unchanged from HARDWARE_TEST_MATRIX.md) |
| Zigbee pairing with a real coordinator, Matter commissioning | No native stack yet — demo simulations only, labelled (ZIGBEE_INTEGRATION.md, MATTER_INTEGRATION.md) |
| Android on a device, Windows installer on desktop Windows, iOS | No devices/signing here; Android has no release key yet; the Hub installer is CI-verified on Windows Server 2022 only; no IPA is or will be offered without Apple signing |
| Clean Proxmox VM install | Script and compose provided; not executed on Proxmox in this session |

## Release identity and assets

**SE7ENX Community Preview.** Downloadable assets are produced only by the tagged release
workflow (`.github/workflows/release.yml`) with checksums — Android APK (signed only with the
owner's key; otherwise a clearly named debug build fails the release), Windows Hub installer,
Linux/Docker images. The Windows desktop Application EXE and a signed iOS IPA are **not**
part of this preview; the PWA is the Windows/iOS client today. Do not publish until the
owner reviews this branch and the checks above pass in CI. Nothing was deployed or published
from this session.

## Known gaps carried forward

Whole-building interactive 3D + Twin editor; drag-and-drop automation canvas; live KNX group
monitor over the hub event stream; native Zigbee coordinator and Matter controller; energy
history/analytics; multi-Hub management UI; AI assistant safeguards review before any
building-command capability. See docs/ROADMAP.md.
