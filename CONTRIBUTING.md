# Contributing to SE7ENX

SE7ENX is founder-led and community-improved. Thank you for helping.

## Setup
Node 22+, Python 3.11+.
```
npm ci && npm run dev
python3 -m venv bridge/.venv && bridge/.venv/bin/pip install -c bridge/constraints.txt -e "bridge[dev]"
python bridge/tools/dev_stack.py --port 8787 --pairing-code DEMO-2026   # fake KNX, no hardware
```
## Before a pull request
`npm run lint && npx tsc --noEmit && npm test`, `cd bridge && ruff check . && pytest`, and for UI changes
`npm run build:demo && npm run test:e2e:demo`. Add tests with behaviour changes.

## Rules
* Small, focused pull requests. Discuss large changes first.
* Never present simulated or untested behaviour as real. Update [docs/FEATURE_MATRIX.md](docs/FEATURE_MATRIX.md).
* New text goes into all four languages (`src/lib/i18n/messages`).
* Never commit secrets, real IP addresses, group addresses of real buildings or databases.
* Keep attribution. Add yourself to CONTRIBUTORS.md.
* API changes must be documented in docs/API.md and stay backward compatible where possible.

## Architecture and testing
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/API.md](docs/API.md), [docs/PLATFORMS.md](docs/PLATFORMS.md).

## Hardware contributions
Test on equipment you own or are authorised to change, never on safety-critical circuits. Report device
model, firmware, integration, what was commanded and what was observed, in
[docs/HARDWARE_TEST_MATRIX.md](docs/HARDWARE_TEST_MATRIX.md) or a device compatibility issue.

Contributions are offered under the repository's declared licence. No payment, employment or partnership is implied.
