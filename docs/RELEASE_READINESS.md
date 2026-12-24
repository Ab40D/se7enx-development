# SE7ENX Community Preview — Release Readiness

> **Historical release-candidate review (2026-12-23).** Current licensing and transition rules
> are in `docs/LICENSING.md`; the `v0.1.0` tag remains MIT. The license-status notes below are
> preserved as session evidence, not as the current governance decision.

Prepared 2026-12-23 on the Community Preview release-candidate branch. **The final
review package (launch steps + all remaining blockers) is `docs/FOUNDER_REVIEW.md`.**
Note: the `LICENSE` file added in `e62b6ca` (MIT, matching the already-declared license)
is **pending the founder's explicit approval** — do not publish this branch until approved. This document records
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

## Finish pass (2026-12-23, later the same day)

Browser E2E **now runs and passes**: Chromium 138 (via `@sparticuz/chromium`, fetched through the
allowed npm registry) drives the demo build through Playwright — **16/16 specs green** across
desktop and mobile projects, including the Automation Studio dry-run trace, Engineering Studio
KNX console/Zigbee/Matter simulations, health centre, twin floor focus, Arabic RTL, the
no-external-requests guard and the no-page-errors guard. The run earned its keep: it found a
real bug — automation trigger/action and KNX role labels rendered as raw internal keys in all
four languages because dotted i18n leaf keys (`trigger.manual` …) do not resolve through the
dot-path translator. Fixed by nesting those keys, with a regression test asserting resolution
in en/fr/ar/dz. Frontend suite after the fix: **346 tests green**, `tsc` clean, ESLint clean,
Hub pytest green, `npm run build` and `build:demo` green. Security spot-checks: no secrets in
git history (scan over all commits), demo makes no request outside its own origin (enforced by
the E2E guard), Device Timeline requires `device.view` (pytest). `LICENSE` (MIT, matching the
license already declared in `package.json`/`pyproject.toml` and the public repository) added.
Still not executable in this sandbox: Windows/Android/Docker artifact builds (no
Wine/JDK/Android SDK/Docker here) — they remain CI-only paths on tagged releases; iOS stays a
PWA until Apple signing exists. Nothing was published, deployed or merged.

## Not verified here (and why)

| Item | Blocker |
| --- | --- |
| Full appliance E2E suite (`playwright.config.ts`, `playwright.appliance.config.ts`) | Not run here (needs a live appliance/hub); the demo suite (16/16) ran green against the static demo build. Audit A11 flakiness also remains open. |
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
