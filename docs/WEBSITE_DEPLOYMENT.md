# Deploying the official website & demo (Vercel)

The public website is the static demo build (`out/`) — no server code, no secrets, safe to
expose. `vercel.json` at the repository root already pins: install `npm ci`, build
`npm run build:demo`, output `out`. Content-Security-Policy ships inside the page
(`connect-src 'self'`), so the demo cannot reach any LAN device, hub or third party.

## Preview first (founder, in the Vercel dashboard)

1. Log in to Vercel with the founder account → **Add New → Project → Import Git Repository**
   → choose the repository that will host the public source (see the canonical-repository
   decision in `docs/FOUNDER_REVIEW.md`, G2). If the repo is private at import time, grant
   the Vercel GitHub App access to it — this is an account action only the founder can do.
2. Framework preset: **Other**. Confirm the build/output settings match `vercel.json`
   (they are read automatically). No environment variables are required. Leave
   `SE7ENX_BASE_PATH` unset for a root domain.
3. **Deploy**. Vercel returns a preview URL (`*.vercel.app`). This deploys nothing to a
   production domain yet.

## Verify the preview before production (all must pass)

- [ ] Cinematic introduction plays once, is skippable, respects reduced motion.
- [ ] Interactive demo: light on/off, shutter UP/DOWN/STOP, HVAC, twin updates, reset works.
- [ ] Automation Studio dry-run shows a trace; Engineering Studio opens (simulations labelled).
- [ ] Language switcher: EN/FR/AR (RTL correct) and Darija.
- [ ] Download Center shows honest per-platform statuses (no dead buttons).
- [ ] Founder section links (GitHub, LinkedIn, portfolio, press kit) resolve.
- [ ] Mobile viewport: no horizontal scroll, hero readable, controls tappable.
- [ ] Browser console: no errors; network tab: no request leaves the site origin.
- [ ] Repeat the check from a **different network** (not the founder LAN).

## Production

1. In Vercel → Project → Settings → Git: set the **Production Branch** to the public
   `main`. Merge the approved release branch there (pull request, green CI).
2. Vercel builds the production deployment automatically. Re-run the checklist above on
   the production URL.
3. Custom domain: only with the founder's approval and ownership (Project → Settings →
   Domains). No domain is purchased by automation.
4. Rollback: Vercel → Deployments → previous deployment → **Promote to Production**
   (instant, no rebuild).

## Alternative static hosting

Any static host works: `npm run build:demo`, publish `out/`. For a sub-path deployment
(e.g. GitHub Pages project site) set `SE7ENX_BASE_PATH=/se7enx` at build time — assets and
the manifest resolve under the prefix.

## What must never be deployed here

The private development repository contents beyond the approved public source, real hub
addresses, credentials, or the founder's LAN. The Hub itself is always self-hosted by the
user (`docs/INSTALLATION.md`) — Vercel hosts only the website/demo.
