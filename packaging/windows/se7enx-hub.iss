; Inno Setup script. Built by .github/workflows/build.yml:  iscc /DAppVersion=x.y.z se7enx-hub.iss
#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif

[Setup]
AppId={{7E5E7E4E-58E7-4E4C-9B3A-5E7E4E580001}
AppName=SE7ENX Hub
AppVersion={#AppVersion}
AppPublisher=SE7ENX — Abdelkhalek Mammeri
AppPublisherURL=https://github.com/Ab40D
DefaultDirName={autopf}\SE7ENX Hub
DefaultGroupName=SE7ENX Hub
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\..\artifacts
OutputBaseFilename=SE7ENX-Windows-Hub-x64-Setup-{#AppVersion}
Compression=lzma2
SolidCompression=yes
CloseApplications=yes

[Files]
Source: "..\..\dist\se7enx-hub\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion
Source: "..\..\out\*"; DestDir: "{app}\ui"; Flags: recursesubdirs ignoreversion
Source: "se7enx.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "register-task.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "hub.env.example"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\Open SE7ENX"; Filename: "http://127.0.0.1:8787/"
Name: "{group}\Hub status"; Filename: "powershell.exe"; Parameters: "-NoExit -ExecutionPolicy Bypass -File ""{app}\se7enx.ps1"" status"
Name: "{group}\Hub logs folder"; Filename: "{commonappdata}\SE7ENX\logs"

[Run]
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\register-task.ps1"" -InstallDir ""{app}"""; Flags: runhidden waituntilterminated

[UninstallRun]
; Accounts, configuration and logs in %ProgramData%\SE7ENX are kept on purpose.
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -Command ""Stop-ScheduledTask 'SE7ENX Hub' -ErrorAction SilentlyContinue; Unregister-ScheduledTask 'SE7ENX Hub' -Confirm:$false -ErrorAction SilentlyContinue; Get-Process se7enx-hub -ErrorAction SilentlyContinue | Stop-Process -Force"""; Flags: runhidden waituntilterminated; RunOnceId: "RemoveTask"

[Code]
// Stop a running hub before an update replaces its files.
function PrepareToInstall(var NeedsRestart: Boolean): String;
var Code: Integer;
begin
  Exec('powershell.exe', '-NoProfile -Command "Stop-ScheduledTask ''SE7ENX Hub'' -ErrorAction SilentlyContinue; Get-Process se7enx-hub -ErrorAction SilentlyContinue | Stop-Process -Force"', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Result := '';
end;
