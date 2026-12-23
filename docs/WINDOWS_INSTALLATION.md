# Windows Installation

## Windows Hub — `SE7ENX-Hub-Setup-<version>.exe`

Built from `packaging/windows/se7enx-hub.iss` (Inno Setup) by the release workflow. It installs
the Hub and web UI, starts at boot as `LOCAL SERVICE`, stores data in `%ProgramData%\SE7ENX`,
and listens on this computer only by default (LAN access needs `SE7ENX_HOST=0.0.0.0` plus a
firewall rule you create). Control it with `se7enx.ps1 status|start|stop|restart|logs|config|check`.
Verified on a Windows Server 2022 CI runner (install, health, UI, restart, reinstall,
uninstall). Not yet verified on Windows 10/11 desktops. **Unsigned** — SmartScreen will warn;
verify the SHA-256 from the release first. See PLATFORMS.md.

## Windows Application — `SE7ENX-Windows-Application-x64-Setup.exe`

Not published yet. The Windows experience today is the Hub-served web app / PWA, which is a
full client (dashboard, Digital Twin, devices, automations, Studio). A native desktop shell
is planned; SE7ENX will not ship a fake "app" that is only a browser shortcut.
