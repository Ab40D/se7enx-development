# Run by the installer (elevated). Registers the hub to start with Windows under the low-privilege
# LOCAL SERVICE account and restarts it if it fails. No firewall rule is created.
param([Parameter(Mandatory)][string]$InstallDir)
$ErrorActionPreference = "Stop"
$data = Join-Path $env:ProgramData "SE7ENX"
New-Item -ItemType Directory -Force $data, "$data\data", "$data\logs" | Out-Null
if (-not (Test-Path "$data\hub.env")) { Copy-Item "$InstallDir\hub.env.example" "$data\hub.env" }
# Only administrators and the hub account may read accounts, keys and device credentials.
# S-1-5-18 = SYSTEM, S-1-5-32-544 = Administrators, S-1-5-19 = LOCAL SERVICE
& icacls.exe $data /inheritance:r /grant:r "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)F" "*S-1-5-19:(OI)(CI)M" /Q | Out-Null
if ($LASTEXITCODE) { throw "icacls failed" }

$action = New-ScheduledTaskAction -Execute "$InstallDir\se7enx-hub.exe" -WorkingDirectory $InstallDir
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId "NT AUTHORITY\LOCALSERVICE" -LogonType ServiceAccount
$settings = New-ScheduledTaskSettingsSet -RestartCount 10 -RestartInterval (New-TimeSpan -Minutes 1) `
  -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
Register-ScheduledTask -TaskName "SE7ENX Hub" -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName "SE7ENX Hub"
