# CI only: silent install -> health -> UI -> restart -> uninstall on a clean Windows runner.
param([Parameter(Mandatory)][string]$Installer)
$ErrorActionPreference = "Stop"
function Wait-Health {
  foreach ($i in 1..60) {
    try { return Invoke-RestMethod http://127.0.0.1:8787/api/v1/health -TimeoutSec 3 } catch { Start-Sleep 1 }
  }
  Get-Content "$env:ProgramData\SE7ENX\logs\hub.log" -ErrorAction SilentlyContinue
  Get-ScheduledTask "SE7ENX Hub" -ErrorAction SilentlyContinue | Get-ScheduledTaskInfo
  throw "hub did not become healthy"
}
function Install { $p = Start-Process $Installer -ArgumentList "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART" -Wait -PassThru; if ($p.ExitCode) { throw "installer exit $($p.ExitCode)" } }

Install
$dir = "$env:ProgramFiles\SE7ENX Hub"
if (-not (Wait-Health).ok) { throw "unhealthy" }
if ((Invoke-WebRequest http://127.0.0.1:8787/ -UseBasicParsing).Content -notmatch "SE7ENX") { throw "UI not served" }
& "$dir\se7enx.ps1" restart; Wait-Health | Out-Null
Install; Wait-Health | Out-Null   # in-place update keeps working
$p = Start-Process "$dir\unins000.exe" -ArgumentList "/VERYSILENT", "/SUPPRESSMSGBOXES" -Wait -PassThru
Start-Sleep 5
if (Get-ScheduledTask "SE7ENX Hub" -ErrorAction SilentlyContinue) { throw "task left behind" }
if (-not (Test-Path "$env:ProgramData\SE7ENX\hub.env")) { throw "uninstall must keep user data" }
Write-Host "Windows smoke test passed"
