#!/usr/bin/env bash
# Installs the SE7ENX Hub inside a Debian/Ubuntu VM (e.g. a dedicated Proxmox guest).
# It refuses to run on a Proxmox hypervisor: Docker never goes on the host.
set -euo pipefail

if dpkg -l pve-manager >/dev/null 2>&1 || [ -e /etc/pve ]; then
  echo "This looks like a Proxmox hypervisor. Create a Debian/Ubuntu VM and run this script inside it." >&2
  exit 1
fi
if [ ! -r /etc/os-release ]; then echo "Unsupported system: no /etc/os-release." >&2; exit 1; fi
# shellcheck disable=SC1091
. /etc/os-release
case "${ID:-}" in
  debian|ubuntu) ;;
  *) echo "Supported inside Debian or Ubuntu VMs (detected: ${ID:-unknown}). For other Linux, use deploy/appliance with Docker." >&2; exit 1 ;;
esac

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

if ! command -v docker >/dev/null 2>&1; then
  echo "Installing Docker from the distribution packages…"
  sudo apt-get update
  sudo apt-get install -y docker.io docker-compose-v2 || sudo apt-get install -y docker.io docker-compose-plugin
  sudo systemctl enable --now docker
fi
docker compose version >/dev/null

cd deploy/appliance
[ -f .env ] || cp .env.example .env
docker compose up -d --build
echo
echo "SE7ENX Hub is starting. Find the one-time setup/pairing code with:"
echo "  docker compose -f $ROOT/deploy/appliance/docker-compose.yml logs se7enx"
echo "Then open http://<this-vm-ip>:8787"
