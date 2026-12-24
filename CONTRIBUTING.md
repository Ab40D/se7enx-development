# Contributing to SE7ENX

**SE7ENX — Founded and Created by Abdelkhalek Mammeri**
**Founder & Project Lead: @Ab40D**
**Copyright © 2026 Abdelkhalek Mammeri**

SE7ENX is founder-led and community-improved. Thank you for helping.

## Setup
Node 22+, Python 3.11+.
```
npm ci && npm run dev
python3 -m venv bridge/.venv && bridge/.venv/bin/pip install -c bridge/constraints.txt -e "bridge[dev]"
python bridge/tools/dev_stack.py --port 8787 --pairing-code DEMO-2026   # fake KNX, no hardware
```

The fake dev stack uses an in-memory Hub configuration; use the appliance/Docker volume when testing
persistence. For E2E without Playwright's CDN, set `SE7ENX_CHROMIUM_PATH` to a local Chromium executable.

## Before a pull request
Run `npm run validate:governance` for license, attribution, Discord and internal-link checks.
Then run `npm run lint && npx tsc --noEmit && npm test`, `cd bridge && ruff check . && pytest`, and for UI changes
`npm run build:demo && npm run test:e2e:demo`. Add tests with behaviour changes.

## Rules
* Small, focused pull requests. Discuss large changes first.
* Never present simulated or untested behaviour as real. Update [docs/FEATURE_MATRIX.md](docs/FEATURE_MATRIX.md).
* New text goes into all four languages (`src/lib/i18n/messages`).
* Never commit secrets, real IP addresses, group addresses of real buildings or databases.
* Keep attribution. Add yourself to CONTRIBUTORS.md.
* API changes must be documented in docs/API.md and stay backward compatible where possible.

## Licensing and the DCO
* **Software** you contribute is offered under the **Apache License 2.0** ([LICENSE](LICENSE)); **original documentation** under **CC BY-NC-SA 4.0** ([LICENSE-DOCS](LICENSE-DOCS)). Full detail: [docs/LICENSING.md](docs/LICENSING.md).
* Sign your commits with the **Developer Certificate of Origin**: `git commit -s` (adds `Signed-off-by:`). This confirms you have the right to submit the work under the project's licence. A separate CLA is not required.
* Releases of SE7ENX up to and including **v0.1.0 remain MIT**; the historical MIT text is preserved in [NOTICE](NOTICE).
* The SE7ENX name and logo are brand assets owned by the founder — see [TRADEMARKS.md](TRADEMARKS.md). Forks must rebrand.

## Community
* Chat and questions: the official **Discord** — [https://discord.gg/mbAgnsdsG](https://discord.gg/mbAgnsdsG) (see [docs/COMMUNITY.md](docs/COMMUNITY.md) for channels and conduct).
* Bugs and ideas: GitHub Issues with the matching template; discussions and Q&A on GitHub Discussions.
* Security problems: never open a public issue — see [SECURITY.md](SECURITY.md).

## Architecture and testing
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/API.md](docs/API.md), [docs/PLATFORMS.md](docs/PLATFORMS.md).

## Hardware contributions
Test on equipment you own or are authorised to change, never on safety-critical circuits. Report device
model, firmware, integration, what was commanded and what was observed, in
[docs/HARDWARE_TEST_MATRIX.md](docs/HARDWARE_TEST_MATRIX.md) or a device compatibility issue.

Contributions are offered under the repository's declared licence. No payment, employment or partnership is implied.
