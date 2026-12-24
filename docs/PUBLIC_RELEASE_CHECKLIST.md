# Before anything here becomes public

- [ ] Choose the canonical public repository (this one, `NEXORA`, or `se7enx`). Do not create another copy.
- [x] Decide the licence ([LICENSING.md](LICENSING.md)). Software is Apache-2.0 prospectively
      from the governance upgrade merge; original documentation is CC BY-NC-SA 4.0. The existing
      `v0.1.0` tag and releases through v0.1.0 remain MIT; historical MIT text is in `NOTICE`.
- [ ] Scan **all history**: `gitleaks detect --log-opts=--all`; review Actions logs and artifacts, release assets.
- [ ] Rotate anything ever exposed. Do not rely on deleting it.
- [ ] Review images, screenshots and fixtures for addresses, names, serial numbers.
- [ ] Verify licences of `public/` assets (device images, hand model), fonts and dependencies.
- [ ] Enable Dependabot alerts, secret scanning, push protection, code scanning, private vulnerability reporting.
- [ ] Protect `main`: pull requests, required CI checks, no force-push.
- [ ] Run `scripts/github-community-setup.sh` (labels, Discussions).
- [ ] No open critical or high security findings.
- [ ] Publish demo; verify the URL from another network before linking it.
