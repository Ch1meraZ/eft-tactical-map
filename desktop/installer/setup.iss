#define MyAppName "EFT 战术地图"

#define MyAppVersion "1.2.1"

#define MyAppPublisher "Local"

#define MyAppExeName "EFT-Tactical-Map.exe"

#define MyAppId "{{7E2F5C2B-6D8A-4D0B-91AF-2F1C8A7D4B31}"



[Setup]

AppId={#MyAppId}

AppName={#MyAppName}

AppVersion={#MyAppVersion}

AppVerName={#MyAppName} {#MyAppVersion}

AppPublisher={#MyAppPublisher}

DefaultDirName={localappdata}\Programs\EFT-Tactical-Map

DefaultGroupName={#MyAppName}

DisableProgramGroupPage=yes

PrivilegesRequired=lowest

PrivilegesRequiredOverridesAllowed=dialog

OutputDir=..\build

OutputBaseFilename=SetupPayload

SetupIconFile=..\assets\app.ico

UninstallDisplayIcon={app}\{#MyAppExeName}

Compression=lzma2

SolidCompression=yes

WizardStyle=modern

ArchitecturesAllowed=x64compatible

ArchitecturesInstallIn64BitMode=x64compatible

VersionInfoVersion=1.2.1.0

VersionInfoCompany={#MyAppPublisher}

VersionInfoDescription={#MyAppName}

VersionInfoProductName={#MyAppName}

VersionInfoProductVersion={#MyAppVersion}

SetupLogging=yes

CloseApplications=yes

RestartApplications=no

AppMutex=EFT_Tactical_Map_Desktop



[Languages]

Name: "chinesesimplified"; MessagesFile: "compiler:Languages\ChineseSimplified.isl"



[Tasks]

Name: "desktopicon"; Description: "创建桌面快捷方式"; GroupDescription: "附加任务："; Flags: checkedonce



[Files]

Source: "..\build\app\*"; DestDir: "{app}"; Excludes: "config.json"; Flags: ignoreversion recursesubdirs createallsubdirs

Source: "..\build\app\config.json"; DestDir: "{app}"; Flags: onlyifdoesntexist uninsneveruninstall



[Icons]

Name: "{autoprograms}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"

Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; Tasks: desktopicon



[Run]

Filename: "{app}\{#MyAppExeName}"; Description: "启动 {#MyAppName}"; Flags: nowait postinstall skipifsilent unchecked



[UninstallDelete]

Type: files; Name: "{app}\config.example.json"



[Code]

function WebView2Version(): String;

var

  Value: String;

begin

  Result := '';

  if RegQueryStringValue(HKLM32,

    'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',

    'pv', Value) then

    Result := Value

  else if RegQueryStringValue(HKLM64,

    'SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',

    'pv', Value) then

    Result := Value

  else if RegQueryStringValue(HKCU,

    'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',

    'pv', Value) then

    Result := Value;

end;



function InitializeSetup(): Boolean;

var

  Version: String;

begin

  Result := True;

  Version := WebView2Version();

  if Version = '' then

  begin

    if MsgBox(

      '未检测到 Microsoft WebView2 Runtime。' + #13#10 +

      '这是桌面窗口运行所需的微软组件。' + #13#10 + #13#10 +

      '请先安装 WebView2 Runtime，或继续安装后在启动时按提示安装。' + #13#10 +

      '下载地址：https://go.microsoft.com/fwlink/p/?LinkId=2124703',

      mbConfirmation, MB_YESNO) = IDNO then

      Result := False;

  end;

end;



var

  ClearCache: Boolean;

  ClearUserData: Boolean;



function InitializeUninstall(): Boolean;

var

  Answer: Integer;

begin

  Result := True;

  ClearCache := False;

  ClearUserData := False;



  if UninstallSilent then

  begin

    ClearCache := ExpandConstant('{param:CLEARCACHE|0}') = '1';

    ClearUserData := ExpandConstant('{param:CLEARDATA|0}') = '1';

  end

  else

  begin

    Answer := MsgBox(

      '是否同时清除应用缓存？' + #13#10 + #13#10 +

      '会删除 WebView2 缓存、桌面外壳日志和临时 userdata。',

      mbConfirmation, MB_YESNO or MB_DEFBUTTON2);

    ClearCache := (Answer = IDYES);



    Answer := MsgBox(

      '是否同时删除用户数据？' + #13#10 + #13#10 +

      '会删除地图笔迹、共享位置数据库和 config.json。' + #13#10 +

      '选择“否”则保留这些数据，方便以后重新安装。',

      mbConfirmation, MB_YESNO or MB_DEFBUTTON2);

    ClearUserData := (Answer = IDYES);

  end;

end;



procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);

begin

  if CurUninstallStep = usPostUninstall then

  begin

    if ClearCache then

    begin

      DelTree(ExpandConstant('{localappdata}\EFT-Tactical-Map'), True, True, True);

      DelTree(ExpandConstant('{app}\userdata'), True, True, True);

    end;

    if ClearUserData then

    begin

      DelTree(ExpandConstant('{app}\state'), True, True, True);

      DeleteFile(ExpandConstant('{app}\config.json'));

    end;

  end;

end;

