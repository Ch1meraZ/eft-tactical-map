param(

    [string]$Configuration = "Release"

)



$ErrorActionPreference = "Stop"

$desktop = $PSScriptRoot

$root = Split-Path $desktop -Parent

$build = Join-Path $desktop "build"

$app = Join-Path $build "app"

$dist = Join-Path $root "dist"

$appVersion = "1.2.1"

$csc = Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319\csc.exe"

$sdk = Join-Path $desktop "vendor\webview2"



if (-not (Test-Path $csc)) {

    throw "找不到 .NET Framework 4.x 编译器: $csc"

}

if (-not (Test-Path (Join-Path $sdk "lib\net462\Microsoft.Web.WebView2.Core.dll"))) {

    throw "缺少 WebView2 SDK: $sdk"

}



New-Item -ItemType Directory -Force -Path $app, $dist | Out-Null

if (Test-Path $app) {

    Remove-Item $app -Recurse -Force

}

New-Item -ItemType Directory -Force -Path $app | Out-Null



$refs = @("System.dll", "System.Core.dll", "System.Windows.Forms.dll",

          "System.Drawing.dll", "System.Net.Http.dll", "System.Xml.dll")

$args = New-Object System.Collections.Generic.List[string]

$args.Add("/nologo")

$args.Add("/target:winexe")

$args.Add("/platform:x64")

$args.Add("/optimize+")

$args.Add("/out:" + (Join-Path $app "EFT-Tactical-Map.exe"))

$args.Add("/win32icon:" + (Join-Path $desktop "assets\app.ico"))

$args.Add("/win32manifest:" + (Join-Path $desktop "src\app.manifest"))

foreach ($r in $refs) { $args.Add("/reference:" + $r) }

$args.Add("/reference:" + (Join-Path $sdk "lib\net462\Microsoft.Web.WebView2.Core.dll"))

$args.Add("/reference:" + (Join-Path $sdk "lib\net462\Microsoft.Web.WebView2.WinForms.dll"))

$args.Add((Join-Path $desktop "src\Program.cs"))

$args.Add((Join-Path $desktop "src\MainForm.cs"))

$args.Add((Join-Path $desktop "src\FolderPickerHost.cs"))

$args.Add((Join-Path $desktop "src\AssemblyInfo.cs"))



Write-Host "编译 C# 桌面外壳..."

& $csc $args.ToArray()

if ($LASTEXITCODE -ne 0) {

    throw "C# 编译失败"

}



Copy-Item (Join-Path $desktop "src\app.config") (Join-Path $app "EFT-Tactical-Map.exe.config") -Force

Copy-Item (Join-Path $sdk "lib\net462\Microsoft.Web.WebView2.Core.dll") $app -Force

Copy-Item (Join-Path $sdk "lib\net462\Microsoft.Web.WebView2.WinForms.dll") $app -Force

Copy-Item (Join-Path $sdk "runtimes\win-x64\native\WebView2Loader.dll") $app -Force



$backendItems = @("app.py", "config.example.json", "README.md", "ONLINE_PROTOCOL.md", "VERSION",

                  "API.md", "启动.bat", "打开网页.bat", "诊断.bat", "卸载.bat",

                  "web", "data", "runtime", "docs")

foreach ($item in $backendItems) {

    Copy-Item (Join-Path $root $item) $app -Recurse -Force

}

Copy-Item (Join-Path $desktop "config.install.json") (Join-Path $app "config.json") -Force

Remove-Item (Join-Path $app "userdata") -Recurse -Force -ErrorAction SilentlyContinue

Remove-Item (Join-Path $app "state") -Recurse -Force -ErrorAction SilentlyContinue

Remove-Item (Join-Path $app "ui_url.txt") -Force -ErrorAction SilentlyContinue



Write-Host "生成便携版..."

$portable = Join-Path $dist "EFT-Tactical-Map-Desktop-Portable-$appVersion.zip"

Remove-Item $portable -Force -ErrorAction SilentlyContinue

Compress-Archive -Path (Join-Path $app "*") -DestinationPath $portable -CompressionLevel Optimal



$iscc = Join-Path $env:LOCALAPPDATA "Programs\Inno Setup 7\ISCC.exe"

if (-not (Test-Path $iscc)) {

    $iscc = "C:\Program Files (x86)\Inno Setup 7\ISCC.exe"

}

if (-not (Test-Path $iscc)) {

    $iscc = "C:\Program Files (x86)\Inno Setup 6\ISCC.exe"

}

if (Test-Path $iscc) {

    Write-Host "生成安装包..."

    & $iscc (Join-Path $desktop "installer\setup.iss")

    if ($LASTEXITCODE -ne 0) {

        throw "Inno Setup 编译失败"

    }

    $launcher = Join-Path $dist "EFT-Tactical-Map-Desktop-Setup-$appVersion.exe"

    Remove-Item $launcher -Force -ErrorAction SilentlyContinue

    $launcherArgs = @("/nologo", "/target:winexe", "/platform:x64", "/optimize+",
                      ("/out:" + $launcher),
                      ("/win32icon:" + (Join-Path $desktop "assets\app.ico")),
                      "/reference:System.dll",
                      "/reference:System.Core.dll",
                      "/reference:System.Windows.Forms.dll",
                      ("/resource:" + (Join-Path $build "SetupPayload.exe") + ",SetupPayload"),
                      (Join-Path $desktop "src\SetupLauncher.cs"),
                      (Join-Path $desktop "src\LauncherAssemblyInfo.cs"))

    & $csc $launcherArgs

    if ($LASTEXITCODE -ne 0) {

        throw "安装器外壳编译失败"

    }

} else {

    Write-Warning "未找到 Inno Setup 的 ISCC.exe，已跳过安装包，仅生成便携版。"

}



Write-Host "完成："

Get-ChildItem $dist -Filter "*Desktop*" | Select-Object Name, Length, LastWriteTime | Format-Table -AutoSize

