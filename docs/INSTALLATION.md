# Installation

SE7ENX has one Hub and many clients. Install the Hub once, in your building; every app then
connects to it.

| Path | Guide |
| --- | --- |
| Proxmox (dedicated Debian/Ubuntu VM) | PROXMOX_INSTALLATION.md |
| Linux / Docker (Debian, Ubuntu, other Docker hosts) | LOCAL_DEPLOYMENT.md |
| Windows Hub | WINDOWS_INSTALLATION.md |
| Android, iPhone/iPad, Windows app | MOBILE_INSTALLATION.md, PLATFORMS.md |
| No hardware — just explore | The public demo: `npm run build:demo && npm run preview:demo`, or the hosted demo |

Quick start (Linux/Docker):

```bash
cd deploy/appliance && cp .env.example .env
docker compose up -d --build     # open http://<this machine>:8787
docker compose logs se7enx       # one-time setup / pairing code
```

Then create the owner account, add devices in **Devices**, organise rooms, engineer KNX in
**Studio**, and automate in **Automations**. Getting started: GETTING_STARTED.md.
