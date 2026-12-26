; Inno Setup 스크립트 — GitHub Actions(windows)에서 만든다
#define V GetEnv("APP_VERSION")
[Setup]
AppId={{6E2B0E0C-3D7A-4B0B-9A53-E1EC3D0A7701}
AppName=전기통신도면 도우미
AppVersion={#V}
AppPublisher=이음소프트
DefaultDirName={autopf}\ElecDrawingAssistant
DefaultGroupName=전기통신도면 도우미
DisableProgramGroupPage=yes
OutputDir=out
OutputBaseFilename=ElecDrawingAssistant-Setup
SetupIconFile=app.ico
UninstallDisplayIcon={app}\DrawingAssistant.exe
Compression=lzma2/max
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
WizardStyle=modern
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
[Languages]
Name: "ko"; MessagesFile: "compiler:Languages\Korean.isl"
[Tasks]
Name: "desk"; Description: "바탕화면에 바로가기 만들기"
[Files]
Source: "build\dist\DrawingAssistant\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion
Source: "..\LICENSES\*"; DestDir: "{app}\LICENSES"; Flags: recursesubdirs ignoreversion
Source: "build\MicrosoftEdgeWebview2Setup.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall skipifsourcedoesntexist
[Icons]
Name: "{group}\전기통신도면 도우미"; Filename: "{app}\DrawingAssistant.exe"
Name: "{autodesktop}\전기통신도면 도우미"; Filename: "{app}\DrawingAssistant.exe"; Tasks: desk
[Run]
Filename: "{tmp}\MicrosoftEdgeWebview2Setup.exe"; Parameters: "/silent /install"; StatusMsg: "화면 구성 요소를 확인하는 중"; Check: NeedWV; Flags: skipifdoesntexist
Filename: "{app}\DrawingAssistant.exe"; Description: "지금 실행하기"; Flags: nowait postinstall skipifsilent
[Code]
function NeedWV: Boolean;
var v: String;
begin
  Result := not (RegQueryStringValue(HKLM, 'SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', v) or RegQueryStringValue(HKCU, 'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', v));
end;
