# Licensing, CLA and trademark: options for the founder

> **Historical options analysis (2026-12-23).** The current decision and transition rules are in
> [LICENSING.md](LICENSING.md). The file-status statements below describe the pre-upgrade tree;
> the existing `v0.1.0` tag remains MIT.

Not legal advice. Nothing here changes a licence; the founder decides, ideally with a lawyer.

**Pre-upgrade facts.** `package.json`, `bridge/pyproject.toml` and the Docker label declare MIT; this repository
has no `LICENSE` file. `Ab40D/NEXORA` is public with an MIT `LICENSE` (Copyright (c) 2026 Abdelkhalek
Mammeri) and contains much of this code. MIT grants already given cannot be withdrawn for copies obtained.

| Option | Gains | Costs |
| --- | --- | --- |
| Open source, MIT (status quo) | simplest, most contributors | anyone may resell it, including closed forks |
| Open source, Apache-2.0 | adds patent grant and NOTICE attribution | slightly more process |
| Open source, AGPL-3.0 | hosted derivatives must share source | some companies avoid it |
| Open-core | paid modules fund work | boundary upkeep; community friction |
| Source-available | restricts commercial reuse | not "open source"; fewer contributors |
| Binaries only | most control | no community code; conflicts with code already public |

**Modules** that could be licensed separately: hub core, web UI, device adapters, demo, mobile/desktop
packaging, documentation, brand assets.

**CLA vs DCO.** A DCO (sign-off) is light and suits MIT/Apache. A CLA is worth it only if you may relicense
or dual-license; it lowers contribution rates.

**Keep these distinct:** *authorship/founder credit* (historical fact); *contributor copyright* (each
contributor owns their work unless assigned); *brand* "SE7ENX" and logo (not licensed by MIT; trademark
registration, e.g. INAPI in Algeria or WIPO Madrid, is a separate decision); *know-how* (unpublished
methods); *third-party IP* (xknx, MediaPipe and its model, Three.js, Radix, Next.js and others keep their
own licences).
