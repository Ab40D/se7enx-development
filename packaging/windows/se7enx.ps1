<#
.SYNOPSIS  Control the SE7ENX Hub on Windows (run start/stop/restart from an Administrator prompt).
.EXAMPLE   .\se7enx.ps1 status
#>
param([Parameter(Position = 0)][ValidateSet("start", "stop", "restart", "status", "logs", "config", "check")][string]$Action = "status")
$ErrorActionPreference = "Stop"
$Task = "SE7ENX Hub"
$Data = Join-Path $env:ProgramData "SE7ENX"
$Exe = Join-Path $PSScriptRoot "se7enx-hub.exe"

function Get-HubSetting($Name, $Default) {
  $file = Join-Path $Data "hub.env"
  if (Test-Path $file) {
    $line = Get-Content $file | Where-Object { $_ -match "^\s*$Name\s*=" } | Select-Object -Last 1
    if ($line) { return ($line -split "=", 2)[1].Trim() }
  }
  return $Default
}
function Stop-Hub {
  Stop-ScheduledTask -TaskName $Task -ErrorAction SilentlyContinue
  Get-Process se7enx-hub -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $Exe } | Stop-Process -Force
}

switch ($Action) {
  "start" { Start-ScheduledTask -TaskName $Task }
  "stop" { Stop-Hub }
  "restart" { Stop-Hub; Start-Sleep 2; Start-ScheduledTask -TaskName $Task }
  "status" {
    $t = Get-ScheduledTask -TaskName $Task -ErrorAction SilentlyContinue
    Write-Host "Task:   $(if ($t) { $t.State } else { 'not installed' })"
    $scheme = if ((Get-HubSetting "SE7ENX_TLS" "off") -eq "off") { "http" } else { "https" }
    $url = "${scheme}://127.0.0.1:$(Get-HubSetting 'SE7ENX_PORT' '8787')/api/v1/health"
    try { Write-Host "Health: $((& curl.exe --silent --fail --insecure --max-time 5 $url) -join '')"; if ($LASTEXITCODE) { throw "down" } }
    catch { Write-Host "Health: not reachable ($url)"; exit 1 }
  }
  "logs" { Get-Content (Join-Path $Data "logs\hub.log") -Tail 100 -Wait }
  "config" { Start-Process notepad.exe (Join-Path $Data "hub.env") -Verb RunAs }
  "check" { & $Exe check-config }
}
