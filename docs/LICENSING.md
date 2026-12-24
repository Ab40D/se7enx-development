# SE7ENX Licensing

**SE7ENX — Founded and Created by Abdelkhalek Mammeri**
**Founder & Project Lead: @Ab40D**
**Copyright © 2026 Abdelkhalek Mammeri**

This document is the authoritative explanation of how SE7ENX is licensed. It is
part of the governance upgrade and complements the licence files in the
repository root:

| File | What it covers |
| --- | --- |
| `LICENSE` | **Software** — Apache License 2.0 (with a note on the historical MIT text). |
| `LICENSE-DOCS` | **Documentation** — Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International (CC BY-NC-SA 4.0). |
| `NOTICE` | Required attribution and the **preserved historical MIT License** text. |
| `TRADEMARKS.md` | Brand and name policy (name/logo are not licensed by the software licence). |
| `CONTRIBUTING.md` | How contributions are licensed (DCO / Apache-2.0). |

Not legal advice. The founder decides licensing, ideally with a lawyer; this
document records the decisions made for the project.

## 1. Two licences, by content type

SE7ENX uses a **dual track** that is common for open documentation projects:

1. **Software** (source code, scripts, configuration, Dockerfiles, the web app,
   the SE7ENX Bridge, tests, and code examples) is under the **Apache License
   2.0**. Apache-2.0 was chosen over the previous MIT because it adds an
   explicit patent grant and a NOTICE-based attribution mechanism, which suit a
   hardware-integration project where patent-cleared reuse matters.
2. **Original documentation** (the prose in `docs/`, the root `README.md`,
   `CONTRIBUTING.md`, `GOVERNANCE.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`,
   `SUPPORT.md`, `CONTRIBUTORS.md`, `TRADEMARKS.md`, and similar narrative
   writing) is under **CC BY-NC-SA 4.0**. This keeps the founder's authored
   guidance shareable and remixable for the community while requiring attribution
   and preventing closed commercial repackaging without permission.

The split is by *type of content*, not by file location. A code file stays under
Apache-2.0 even if it lives under `docs/`; a prose document stays under
CC BY-NC-SA 4.0 even if it lives in the repository root.

## 2. Historical MIT preservation

Before this governance upgrade, SE7ENX carried the **MIT License**:
`package.json`, `bridge/pyproject.toml`, the Docker image label, and the root
`LICENSE` file all declared MIT (Copyright (c) 2026 Abdelkhalek Mammeri).

These decisions were made to preserve that history honestly:

* **The historical MIT License text is preserved verbatim** in `NOTICE`.
* **Releases up to and including v0.1.0 remain MIT.** The existing `v0.1.0` tag
  points to commit `5a5353d599c111e10410d94fd0c4fdf66ea15443` and contains the MIT
  `LICENSE`; that tag and its terms are unchanged. Any distribution made available
  as SE7ENX v0.1.0 or earlier keeps the MIT terms under which it was published.
* **Git history is never rewritten** and **historical release tags are never
  modified.** Changing the `LICENSE` file at `main` is a normal, forward-looking
  change; it does not alter past commits or tags.
* The full Apache-2.0 text now in `LICENSE` includes a header that points to this
  history so downstream users are not misled.

## 3. Effective transition point

Apache-2.0 applies **prospectively, from the merge of the governance upgrade
pull request into `main`**.

The exact merge commit hash of that pull request will be recorded in `NOTICE` and
in this document **once the PR is merged** (pending founder review). Until then,
the intended transition point is documented as "the merge of the governance
upgrade PR into `main`". This is stated explicitly so the effective date is
decided by an auditable commit, not by a date in prose.

> Note: this PR is intentionally left **unmerged** for founder review. Nothing
> in this document should be read as a claim that the transition has already
> taken legal effect through a merge.

## 4. What each licence lets you do

**Apache-2.0 (software):** use, copy, modify, distribute, and sublicense, with
an express patent grant. You must keep copyright/licence/attribution notices,
state significant changes, and include the `NOTICE` file in distributions. It
grants **no trademark rights** (see §6).

**CC BY-NC-SA 4.0 (documentation):** share and adapt the original documentation,
provided you give attribution to SE7ENX and Abdelkhalek Mammeri, do not use it
for commercial purposes without separate permission, and share adaptations under
the same licence. See `LICENSE-DOCS` for the full terms and the exclusions
(third-party material, screenshots, and software code examples are not covered).

## 5. Contributor copyright and the DCO

* Contributors **keep the copyright in their contributions** and are credited in
  `CONTRIBUTORS.md`.
* Contributions are offered under the repository's declared software licence
  (Apache-2.0) via a **Developer Certificate of Origin (DCO)** sign-off
  (`git commit -s`), recorded in `CONTRIBUTING.md`. A separate CLA is not
  required for the current licensing model.
* The founder does **not** claim authorship of third-party or contributed code.
* No contributor is promised payment, employment, or partnership.

## 6. Trademarks and brand

The SE7ENX name, logo, and brand assets are **owned by the founder** and are
**not** licensed by Apache-2.0 or CC BY-NC-SA 4.0. Forks must rebrand and must
not imply official endorsement. There is **no claim of trademark registration**
without evidence. Full rules: `TRADEMARKS.md`.

## 7. Third-party software and assets

SE7ENX depends on third-party projects that keep their own licences (xknx, the
MediaPipe Tasks Vision library and hand-landmark model, Three.js / R3F / Drei,
Radix UI, Next.js, FastAPI, uvicorn, aiomqtt/paho-mqtt, websockets, argon2-cffi,
cryptography, and others). Those licences are unaffected by SE7ENX's choice and
are summarised in `NOTICE` and the README "License" section. Screenshots and
product images of third-party hardware remain the property of their owners.

## 8. Quick reference for redistributors

* If you ship SE7ENX **software**: include `LICENSE` (Apache-2.0) and `NOTICE`.
* If you reproduce SE7ENX **documentation**: keep attribution to the founder and
  the CC BY-NC-SA 4.0 notice; do not commercialise it without permission.
* If you publish a **fork**: rebrand, keep upstream copyright/licence notices and
  founder attribution in the reused source, and do not imply endorsement.
* If you are **unsure**: open a documentation issue or ask in the community
  (see `docs/COMMUNITY.md`).

---

*Creator attribution is a historical fact and is preserved everywhere: SE7ENX is
Founded and Created by Abdelkhalek Mammeri. This licensing structure protects the
project's identity while keeping the code and documentation open.*
