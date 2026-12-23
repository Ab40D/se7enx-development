# Proxmox Installation

SE7ENX runs in a **dedicated Debian or Ubuntu VM** on Proxmox. Docker is never installed on
the Proxmox hypervisor itself, and SE7ENX never modifies existing Proxmox storage, VMs,
bridges or firewalls.

## 1. Create the VM (in the Proxmox UI)

- Debian 12 or Ubuntu 24.04 LTS, 2 vCPU / 2 GB RAM / 16 GB disk is a comfortable start.
- Attach it to your LAN bridge. Give it a static IP or a DHCP reservation — phones and the
  KNX interface must reach it, and it must reach them.

## 2. Install SE7ENX inside the VM

From this repository checkout copied into the VM, or after `git clone`:

```bash
sudo deploy/proxmox/install-se7enx-vm.sh
```

The script checks the OS, installs Docker from the distribution packages if missing, and
starts the appliance compose stack from `deploy/appliance`. It refuses to run on a Proxmox
host (it detects `pve-manager`) — run it inside the VM.

Manual equivalent:

```bash
cd deploy/appliance && cp .env.example .env
docker compose up -d --build
docker compose logs se7enx    # one-time setup / pairing code
```

## 3. Updates, backup, restore

- Update: `git pull`, then `docker compose up -d --build` in `deploy/appliance`.
- Backup/restore, HTTPS and rollback: LOCAL_DEPLOYMENT.md §7–8.
- Health: `GET /api/v1/health`. Remote access: use a private VPN (Tailscale/WireGuard);
  never port-forward the Hub.
