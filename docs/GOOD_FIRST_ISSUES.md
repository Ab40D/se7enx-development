# Good first issues — start contributing in minutes

**SE7ENX — Founded and Created by Abdelkhalek Mammeri**
**Founder & Project Lead: @Ab40D**
**Copyright © 2026 Abdelkhalek Mammeri**

The founder keeps the product vision and release leadership; contributors keep their
copyright and are credited by name (`CONTRIBUTING.md`, `GOVERNANCE.md`). Route:
**Discover → Try → Join → Choose an Issue → Contribute → Get Recognized.**

## Run SE7ENX locally first

```bash
npm ci
npm run build:demo        # the public demo (simulated, no hardware needed)
npm run dev               # local development (see docs/GETTING_STARTED.md)
npx vitest run            # frontend tests
cd bridge && .venv/bin/python -m pytest   # Hub tests
```

## Pick your path

| You are… | Start with |
| --- | --- |
| A translator | The four locales in `src/lib/i18n/messages/` (en, fr, ar, dz) must stay structurally identical — new strings land in all four, Darija stays genuine Darija. Tests in `tests/unit/i18n.test.ts` guide you. |
| A KNX / building engineer | Device compatibility reports (exact model, firmware, datapoints) for `docs/COMPATIBILITY.md`; KNX project fixtures under `src/lib/studio/`. |
| A developer | TypeScript/React in `src/`, Python in `bridge/se7enx_bridge/`. Small, tested changes; run the suites above before opening a PR. |
| An embedded / IoT engineer | Integration behaviour in `bridge/` (MQTT, Shelly, KNX) — fake-transport tests exist to extend; never test against someone else's live installation. |
| A designer | The black/charcoal/gold identity in the web app and `docs/PRESS_KIT.md`; accessibility and RTL improvements are always welcome. |
| A tester | Reproduce the journeys in `docs/FOUNDER_REVIEW.md` §1 in a real browser; file issues with steps, expected vs actual, and environment. |
| A writer | `docs/` — installation, getting started, tutorials. Accuracy over volume: only document what the build does. |

## Rules that keep SE7ENX trustworthy

- Never fake data: simulated things say "simulated"; unbuilt things say "not yet".
- KNX writes stay behind dry-run/confirmation/permission — no exceptions in contributions.
- Secrets, personal network details and real installations never enter issues, fixtures
  or screenshots.
- Small pull requests with tests beat large unverifiable ones.

Questions: use GitHub Discussions or the official [SE7ENX Discord](https://discord.gg/mbAgnsdsG).
Please follow the [Code of Conduct](../CODE_OF_CONDUCT.md) and never post secrets or personal
network details.
