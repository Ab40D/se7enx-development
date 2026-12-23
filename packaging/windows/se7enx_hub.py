"""Windows entry point for the SE7ENX Hub (frozen with PyInstaller).

Reads %ProgramData%\\SE7ENX\\hub.env (KEY=VALUE lines), logs to %ProgramData%\\SE7ENX\\logs with
rotation, then runs the normal ``se7enx-bridge`` command line. Nothing else differs from Linux.
"""

from __future__ import annotations

import logging
import os
import sys
from logging.handlers import RotatingFileHandler
from pathlib import Path


def home() -> Path:
    return Path(os.environ.get("SE7ENX_HOME") or Path(os.environ.get("ProgramData", r"C:\ProgramData")) / "SE7ENX")


def load_env(path: Path) -> None:
    if not path.is_file():
        return
    for raw in path.read_text(encoding="utf-8-sig").splitlines():
        line = raw.strip()
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            if key.strip().startswith("SE7ENX_"):
                os.environ.setdefault(key.strip(), value.strip())


def main() -> None:
    base = home()
    load_env(base / "hub.env")
    app = Path(sys.executable).parent if getattr(sys, "frozen", False) else Path(__file__).parent
    # Safe defaults: this computer only, no automatic KNX connection.
    for key, value in {
        "SE7ENX_HOST": "127.0.0.1",
        "SE7ENX_PORT": "8787",
        "SE7ENX_DATA_DIR": str(base / "data"),
        "SE7ENX_UI_DIR": str(app / "ui"),
        "SE7ENX_ALLOWED_HOSTS": "auto",
        "SE7ENX_ALLOWED_ORIGINS": "none",
        "SE7ENX_KNX_AUTOCONNECT": "false",
    }.items():
        os.environ.setdefault(key, value)

    if len(sys.argv) == 1 or sys.argv[1] == "serve":
        logs = base / "logs"
        logs.mkdir(parents=True, exist_ok=True)
        handler = RotatingFileHandler(logs / "hub.log", maxBytes=5_000_000, backupCount=5, encoding="utf-8")
        handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)-7s %(name)s: %(message)s"))
        logging.basicConfig(level=logging.INFO, handlers=[handler])
        logging.getLogger("xknx").setLevel(logging.WARNING)

    from se7enx_bridge.__main__ import main as bridge_main

    bridge_main()


if __name__ == "__main__":
    main()
