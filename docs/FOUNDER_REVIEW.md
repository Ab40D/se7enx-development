# Final review package — SE7ENX Community Preview

**SE7ENX — Founded and Created by Abdelkhalek Mammeri.**
Prepared 2026-12-23 for the founder's final review. Branch
`arena/e4677546-se7enx-development` (private repo `Ab40D/se7enx-development`), commits
`73f39bb` (Community Preview RC), `bf75eb9` (RC2) and `e62b6ca` (finish pass). **Nothing in
this branch has been merged, published, tagged or deployed.** This document is the complete
launch runbook: what was verified, the exact public deployment and distribution steps, and
every remaining blocker. `docs/FEATURE_MATRIX.md` holds the per-feature status;
`docs/RELEASE_READINESS.md` the session evidence.

## 1. Verification evidence (re-run 2026-12-23 against the final committed tree)

| Check | Command | Result |
| --- | --- | --- |
| Frontend unit/integration tests | `npx vitest run` | **346 passed** (23 files) |
| Hub test suite | `cd bridge && .venv/bin/python -m pytest` | **267 passed, 5 skipped** |
| Type check / lint | `npx tsc --noEmit`, `npx eslint src tests`, `ruff check` | clean |
| Builds | `npm run build`, `npm run build:demo` | green |
| **Browser E2E (demo, real Chromium 138)** | `npm run build:demo && npx playwright test -c playwright.demo.config.ts` | **16/16 passed** (8 desktop + 8 mobile) |
| Secret scan of git history | pattern scan over all commits | no real secrets found (documentation mentions only) |
| Demo isolation | enforced inside the E2E suite | no page errors; **no request leaves the demo origin** |
| Installer script safety | `bash -n` + design review | refuses to run on a Proxmox hypervisor |

The browser E2E found and fixed a real bug during verification: automation trigger/action
and KNX role labels rendered as raw internal keys in EN/FR/AR/Darija. Dotted i18n leaf keys
now use nested objects, with a regression test in all four locales. Honest classifications:
hub device control is **verified against fake transports** (KNX/Shelly/MQTT/Home Assistant),
**simulated** in the browser demo, **not yet verified on physical hardware**; Zigbee/Matter
are **simulated-only demo flows** (no native stack); the Windows installer is
**CI-built-and-smoke-tested on Windows Server 2022, unsigned**; Android is
**compiled in CI, release signing configured but no key provided yet**; iOS is **PWA only**
(no Apple signing — no IPA is offered).

## 2. Exact public deployment & distribution steps (founder executes, in order)

### Step 0 — Decisions that gate everything else (Section 4)

Approve or reject the `LICENSE`, choose the canonical public repository, choose the version
number. Until then, do nothing below.

### Step 1 — Repositories and GitHub settings

1. Choose the canonical public repository (today: `Ab40D/se7enx` is public,
   `Ab40D/se7enx-development` is private, `Ab40D/NEXORA` is public — see
   `docs/LICENSING_ANALYSIS.md`). Do not create another copy. Merge this branch only into
   the chosen repository, by pull request, after review.
2. Downloads live on the canonical repository's GitHub Releases (the Download Center and
   `release.yml` both point there). A dedicated `Ab40D/se7enx-downloads` repository remains
   optional: if the founder creates it later, move releases unchanged — the prepared front
   page is `distribution/downloads-repo/README.md`. (The launch session's token could not
   create repositories, so v0.1.0 ships on the canonical repo.)
3. In the canonical repository: Settings, then Secrets and variables, then Actions:
   - (Optional, only for a future dedicated downloads repo) `DOWNLOADS_TOKEN`: fine-grained
     PAT, **Contents: read and write on that repository only**.
   - `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`,
     `ANDROID_KEY_PASSWORD` (from your release keystore; keep the keystore itself offline).
   - Create the `release` environment (optionally with required reviewers — recommended).
4. Settings, then Code security: enable secret scanning + push protection, Dependabot
   alerts, private vulnerability reporting. Branch protection on `main`: pull requests +
   required CI, no force-push.
5. Run `scripts/github-community-setup.sh` (labels, Discussions) once the public repo exists.

### Step 2 — Pre-flight (private, before any tag)

1. `gitleaks detect --log-opts=--all` on a full clone; review the Actions logs/artifacts
   of past runs (checklist: `docs/PUBLIC_RELEASE_CHECKLIST.md`). Rotate anything ever exposed.
2. Confirm CI (`.github/workflows/ci.yml`) is green on the merged `main`.
3. Optional but recommended: run the appliance E2E against a disposable hub:
   `npx playwright test -c playwright.appliance.config.ts`.

### Step 3 — Tag and release (the only supported way artifacts are produced)

```bash
git tag v0.1.0          # founder picks the version; pattern vX.Y.Z required
git push origin v0.1.0  # triggers .github/workflows/release.yml
```

The workflow then, with no manual steps: re-runs the full test suites, then builds (Linux
images `se7enx-hub-VERSION-linux-amd64.tar.gz` and `-arm64.tar.gz` plus the compose file,
smoke-tested; Android `SE7ENX-VERSION.apk` — **fails by design if the ANDROID_* secrets are
absent (the step warns and adds an `ANDROID-UNAVAILABLE.txt` notice instead of failing the
release — signed APKs start shipping the moment the secrets exist); Windows
`SE7ENX-Windows-Hub-x64-Setup-VERSION.exe`, install/health/restart/update/uninstall
smoke-tested on windows-2022; demo site `SE7ENX-demo-site-VERSION.tar.gz`), then generates
`SHA256SUMS.txt` and release notes (`scripts/release-notes.sh`), then publishes everything
to this repository's GitHub Release. Nothing is published if any earlier job
fails. Verify after the run: open the release, check every asset and `SHA256SUMS.txt`, and
run `sha256sum -c SHA256SUMS.txt --ignore-missing` on a downloaded set.

### Step 4 — Public demo / website

1. `npm run build:demo` (or extract `SE7ENX-demo-site-VERSION.tar.gz` from the release
   artifacts). Set `SE7ENX_BASE_PATH` if hosting under a sub-path (CI variable
   `DEMO_BASE_PATH`).
2. Host the static `out/` anywhere, e.g. GitHub Pages on the public repo. No server code,
   no secrets — safe to expose.
3. **Verify the URL from a different network before linking it anywhere**
   (`docs/PUBLIC_RELEASE_CHECKLIST.md`), then point the community posts at it.

### Step 5 — Installation paths a first user will follow (all documented, nothing faked)

- **Try instantly:** public demo URL (Step 4) — simulated, labelled, browser-only.
- **Linux / Docker:** `docker load` the image tarball, set `SE7ENX_VERSION`, `docker
  compose up -d`, read the pairing code from `docker compose logs hub`
  (`docs/INSTALLATION.md`, `packaging/linux/compose.yaml`).
- **Proxmox:** create a Debian/Ubuntu VM, run `deploy/proxmox/install-se7enx-vm.sh` inside
  the VM (`docs/PROXMOX_INSTALLATION.md`). Never on the hypervisor itself.
- **Windows:** run `SE7ENX-Hub-Setup-*.exe`, then open the hub
  (`docs/WINDOWS_INSTALLATION.md`). Unsigned today: Windows SmartScreen will warn — this is
  stated on the downloads page; a code-signing certificate removes it (founder decision).
- **Android:** install `SE7ENX-VERSION.apk` from the downloads release, enter the hub
  address (`docs/MOBILE_INSTALLATION.md`). **iPhone/iPad:** open the hub in Safari, then
  Share, then Add to Home Screen (PWA). No IPA exists and none is advertised.
- **Verify every download** with the published `SHA256SUMS.txt`
  (`distribution/downloads-repo/README.md`).

### Step 6 — Community launch (only when a real invite exists)

1. Create the Discord server with the categories in `docs/COMMUNITY.md`, publish the invite
   URL there and in the website copy. Until then, the site honestly says no official link
   exists yet — do not ship a placeholder link.
2. Enable GitHub Discussions on the public repository; `CONTRIBUTING.md`,
   `CODE_OF_CONDUCT.md`, `SECURITY.md`, `SUPPORT.md`, issue/PR templates and
   `docs/GETTING_STARTED.md` are already in place.

## 3. Every remaining blocker

### Gating — must be resolved before anything becomes public

| # | Blocker | Evidence / needed action |
| --- | --- | --- |
| G1 | ~~`LICENSE` approval~~ **RESOLVED 2026-12-23** | The founder explicitly approved MIT. `LICENSE` (MIT, Copyright (c) 2026 Abdelkhalek Mammeri) matches `package.json` / `pyproject.toml`; third-party notices preserved; contributor copyright is not transferred by MIT (see `GOVERNANCE.md`). |
| G2 | Canonical public repository undecided | Inspected 2026-12-23 (read-only): `Ab40D/se7enx` (public) is the founder's **personal portfolio website**, not product source — never overwrite it. `Ab40D/NEXORA` (public) holds overlapping earlier MIT code. The only product source is private `Ab40D/se7enx-development`. **Recommendation:** make `se7enx-development` public at launch (history preserved) or publish the approved source from it; keep portfolio and NEXORA untouched. Founder confirms. |
| G3 | Downloads repository does not exist | Verified via `gh` 2026-12-23: `Ab40D/se7enx-downloads` resolves to nothing, so the Download Center button and `release.yml` would 404/fail. Create it (Step 1.2) or set `DOWNLOADS_REPO`. |
| G4 | Android release signing secrets absent | Without `ANDROID_KEYSTORE_*` the release now publishes **without** an APK and says so in its notes (`ANDROID-UNAVAILABLE.txt`); adding the founder keystore (four secrets, keystore kept offline) enables the signed `SE7ENX-Android-VERSION.apk` in later releases. Debug APKs stay CI-only (`-TEST-debug-signed`) and are never published. |
| G5 | Tool-grade secret scan not yet run | This session's pattern scan of all commits was clean, but the gating standard before exposing history is `gitleaks detect --log-opts=--all` plus an Actions-log/artifact review (Step 2.1). |
| G6 | GitHub hardening not applied | Branch protection, secret scanning/push protection, private vulnerability reporting, Dependabot alerts, `release` environment — repository settings only the owner can set (Step 1.3-1.4). |
| G7 | No release version/tag chosen | By instruction nothing was tagged. The founder picks the version (suggested first public tag: `v0.1.0`) and pushes it (Step 3). |

### Non-gating — ship honestly labelled, resolve on the stated path

| # | Item | State |
| --- | --- | --- |
| N1 | Public demo not hosted yet | Static build verified (16/16 browser E2E). Deploy per Step 4 and verify from another network before linking. |
| N2 | Discord server/invite does not exist | Docs and site say so honestly. Founder creates the server; add the real invite (Step 6). |
| N3 | Physical hardware validation outstanding | KNX/Shelly/MQTT/HA verified with fake transports only. Lab validation with real devices, never automated against founder hardware without approval (`docs/HARDWARE_TEST_MATRIX.md`). |
| N4 | Appliance E2E not run against a live hub in this session | The demo E2E suite (16/16) ran; run `playwright.appliance.config.ts` against a disposable hub pre-release (Step 2.3). |
| N5 | Windows installer unsigned | CI-built and smoke-tested on Windows Server 2022; SmartScreen warning documented on the downloads page. Code-signing certificate = founder purchase decision. |
| N6 | iOS is PWA only | No Apple Developer signing; no IPA is built or advertised. |
| N7 | Zigbee / Matter have no native stack yet | Demo flows are simulated and labelled everywhere (Engineering Studio, docs). No public compatibility claim until a real coordinator/controller is implemented and tested. |
| N8 | Roadmap items not in this preview | Whole-building interactive 3D + twin editor, drag-and-drop automation canvas, live KNX monitor over the hub stream, energy history/analytics, multi-Hub management UI (`docs/ROADMAP.md`). Not preview claims. |

## 4. Decisions awaiting the founder (explicit)

1. ~~Approve the MIT `LICENSE`~~ — **done**: MIT approved by the founder 2026-12-23 (G1).
2. Which repository becomes the canonical public home (G2).
3. ~~Create `Ab40D/se7enx-downloads`~~ — resolved: releases live on the canonical repo
   (G3). Create the downloads repo later only if you want a dedicated mirror.
4. Android keystore: generate and add the four `ANDROID_*` secrets (G4).
5. First public version number and when to tag it (G7).
6. Demo hosting target (Step 4) and Discord server creation (N2).
7. Whether to buy Windows code-signing / Apple Developer accounts now or ship the preview
   with the documented warnings (N5/N6).

## 5. Deliberately not done in this session

No new features. No merge, no tag, no publish, no deployment, no repository creation, no
visibility change, no license change beyond recording G1 as pending, no spend, no contact
with real hardware or the founder's LAN. The private development repository and the founder
attribution — **SE7ENX, Founded and Created by Abdelkhalek Mammeri** — are preserved
throughout the product, docs and download material.

---

## Launch execution record — 2026-12-23 (SE7ENX v0.1.0 Community Preview)

Executed under the founder's final launch authorization.

**Published / live:**
- Website (public, verified anonymously): https://se7enx-community-preview.vercel.app/ — project `se7enx-community-preview` (Vercel, founder account), static demo build of the reviewed RC; homepage, Digital Twin (Demo Villa + Demo Office), Pulse, Download Center, Founder and Community sections all rendered in verification.
- GitHub Release **SE7ENX 0.1.0**: https://github.com/Ab40D/se7enx-development/releases/tag/v0.1.0 — tag `v0.1.0` on `main` commit `5a5353d599c111e10410d94fd0c4fdf66ea15443`. Artifacts: `SE7ENX-Windows-Hub-x64-Setup-0.1.0.exe` (CI install-tested, unsigned — SmartScreen warning disclosed), `se7enx-hub-0.1.0-linux-amd64.tar.gz`, `se7enx-hub-0.1.0-linux-arm64.tar.gz`, `se7enx-hub-0.1.0-compose.yaml`, `SE7ENX-demo-site-0.1.0.tar.gz`, `SHA256SUMS.txt`, plus `ANDROID-UNAVAILABLE.txt` (honest: no founder keystore configured; debug builds are never releases). iOS: PWA only. Windows Desktop App: not published (web/PWA is the Windows experience).
- Community labels created (good first issue, help wanted, documentation, translations, testing, hardware integration, frontend, backend, accessibility, digital twin, knx, mqtt, installation). CodeQL workflow activates automatically once the repo is public.

**Verification:** full-history secret scan clean; vitest 346/346; pytest 267 passed / 5 skipped; tsc, ESLint, Ruff clean; production + demo builds green; demo E2E 16/16; release pipeline (Hub, Web, fake-KNX E2E, Docker appliance browser tests) all passed on the final run. Three CI flakes diagnosed to root cause via check-run annotations and fixed with test-only timing hardening (PRs #21–#23); no product code changed after the RC.

**Still blocked on founder/account actions (exact remaining steps):**
1. Flip `Ab40D/se7enx-development` to Public (Settings → General → Danger Zone → Change visibility). The agent token lacks Administration permission (`403`). The moment it flips: the release above becomes public, CodeQL starts running, and the public repo is live. Then optionally: Settings → Code security → enable Dependabot alerts/updates, secret scanning + push protection; Settings → Branches → protect `main`.
2. Enable Discussions (Settings → Features → Discussions) — token cannot; issue templates are already in the repo and activate with it.
3. Android `ANDROID_*` signing secrets (founder keystore, kept offline) — until then the release honestly ships without an APK.
4. Discord `SE7ENX Community` server — no authenticated creation capability exists here; full setup pack is in `docs/launch/ANNOUNCEMENT.md`; founder pastes the real invite link into `src/lib/project.ts` (one-line change) and the website picks it up.
5. Physical hardware validation (KNX/Shelly/MQTT/HA on real equipment) — deliberately not claimed anywhere; integrations are verified against fake transports and clearly labelled.
