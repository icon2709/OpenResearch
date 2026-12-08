; PreLab-Setup.exe: a per-user install of the Windows desktop app
; (PreLab.exe plus the orx.exe it starts) with a Start menu entry. It also
; ships Python and Git under {app}\runtime (see src/local/bundled.rs), so a new
; PC needs neither; the CI job stages them in <SourceDir>\runtime.
;
;   iscc /DAppVersion=<version> /DSourceDir=<dir with both exes> /DOutputDir=<dir> windows\PreLab.iss
;
; See docs/windows.md.

#ifndef AppVersion
  #error Pass /DAppVersion=<version>
#endif
#ifndef SourceDir
  #error Pass /DSourceDir=<directory holding PreLab.exe and orx.exe>
#endif
#ifndef OutputDir
  #define OutputDir "."
#endif

; Must match set_taskbar_identity in src/commands/app.rs.
#define AppUserModelID "PreLab.App"

[Setup]
; Never change: Windows tells installs of the same app apart by this id.
; PreLab's own, so it never replaces an installed OpenResearch (or vice versa).
AppId={{1A408D2C-0A28-4C8F-B569-7D29112B139B}
AppName=PreLab
AppVersion={#AppVersion}
AppPublisher=PreLab (based on OpenResearch by alphaXiv, MIT)
; Per-user and writable, so orx.exe can update itself in place without admin.
DefaultDirName={localappdata}\Programs\PreLab
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir={#OutputDir}
OutputBaseFilename=PreLab-Setup
SetupIconFile=PreLab.ico
UninstallDisplayIcon={app}\PreLab.exe
UninstallDisplayName=PreLab
; The app's single-instance mutex (src/commands/app.rs): replacing files under a
; running app would kill it without its quit path, which stops the agents.
AppMutex=Local\PreLabApp
Compression=lzma2
SolidCompression=yes
WizardStyle=modern

[Tasks]
Name: desktopicon; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
Source: "{#SourceDir}\PreLab.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#SourceDir}\orx.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#SourceDir}\LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#SourceDir}\NOTICE"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#SourceDir}\runtime\*"; DestDir: "{app}\runtime"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\PreLab"; Filename: "{app}\PreLab.exe"; AppUserModelID: "{#AppUserModelID}"
Name: "{autodesktop}\PreLab"; Filename: "{app}\PreLab.exe"; AppUserModelID: "{#AppUserModelID}"; Tasks: desktopicon

[Run]
Filename: "{app}\PreLab.exe"; Description: "{cm:LaunchProgram,PreLab}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
; WebView2's profile, and what orx.exe's self-update leaves beside itself.
Type: filesandordirs; Name: "{app}\orx.exe.WebView2"
Type: files; Name: "{app}\orx.exe.*.old"
Type: filesandordirs; Name: "{app}\.orx-update-*"
; Bytecode caches Python writes beside the files it ships.
Type: filesandordirs; Name: "{app}\runtime"

[Code]
const
  WebView2ClientKey = 'Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
  WebView2Bootstrapper = 'https://go.microsoft.com/fwlink/p/?LinkId=2124703';

function HasWebView2Version(RootKey: Integer; SubKey: String): Boolean;
var
  Version: String;
begin
  Result := RegQueryStringValue(RootKey, SubKey, 'pv', Version)
    and (Version <> '') and (Version <> '0.0.0.0');
end;

// Microsoft's documented check: a machine-wide or a per-user runtime.
function WebView2Installed: Boolean;
begin
  Result := HasWebView2Version(HKLM, 'SOFTWARE\WOW6432Node\' + WebView2ClientKey)
    or HasWebView2Version(HKCU, 'Software\' + WebView2ClientKey);
end;

procedure ReportMissingWebView2;
begin
  SuppressibleMsgBox('PreLab needs the Microsoft Edge WebView2 Runtime, which could not be ' +
    'installed. Install it from https://developer.microsoft.com/microsoft-edge/webview2/ ' +
    'and then start PreLab.', mbError, MB_OK, IDOK);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  ResultCode: Integer;
begin
  if (CurStep <> ssPostInstall) or WebView2Installed then
    Exit;
  // The bootstrapper runs hidden and can take minutes.
  WizardForm.StatusLabel.Caption := 'Installing the Microsoft Edge WebView2 Runtime...';
  try
    DownloadTemporaryFile(WebView2Bootstrapper, 'MicrosoftEdgeWebview2Setup.exe', '', nil);
    if not Exec(ExpandConstant('{tmp}\MicrosoftEdgeWebview2Setup.exe'), '/silent /install', '',
      SW_HIDE, ewWaitUntilTerminated, ResultCode) or not WebView2Installed then
      ReportMissingWebView2;
  except
    ReportMissingWebView2;
  end;
end;

// Without the runtime the app can't open its window, so don't offer to start it.
procedure CurPageChanged(CurPageID: Integer);
begin
  if (CurPageID = wpFinished) and not WebView2Installed
    and (WizardForm.RunList.Items.Count > 0) then
  begin
    WizardForm.RunList.Checked[0] := False;
    WizardForm.RunList.Visible := False;
  end;
end;
