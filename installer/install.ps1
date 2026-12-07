param(
  [string]$InstallDir = "",
  [string]$ScreenshotsDir = "",
  [string]$LogsDir = "",
  [string]$PayloadDir = "",
  [switch]$NoLaunch,
  [switch]$Silent,
  [switch]$NoShortcuts
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Windows.Forms

function Show-Error([string]$message) {
  [System.Windows.Forms.MessageBox]::Show($message, "EFT 战术地图安装程序", "OK", "Error") | Out-Null
}

function Pick-Folder([string]$description, [string]$defaultPath) {
  $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
  $dialog.Description = $description
  $dialog.ShowNewFolderButton = $true
  if ($defaultPath -and (Test-Path -LiteralPath $defaultPath)) { $dialog.SelectedPath = $defaultPath }
  if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { return $dialog.SelectedPath }
  return ""
}

try {
  $tempPayload = ""
  if (-not $PayloadDir) { $PayloadDir = Join-Path $PSScriptRoot "payload" }
  if (-not (Test-Path -LiteralPath (Join-Path $PayloadDir "app.py"))) {
    $payloadZip = Join-Path $PSScriptRoot "payload.zip"
    if (Test-Path -LiteralPath $payloadZip) {
      $tempPayload = Join-Path $env:TEMP ("EFT-Tactical-Map-Payload-" + [guid]::NewGuid().ToString("N"))
      New-Item -ItemType Directory -Force -Path $tempPayload | Out-Null
      Expand-Archive -LiteralPath $payloadZip -DestinationPath $tempPayload -Force
      $PayloadDir = $tempPayload
    }
  }
  if (-not (Test-Path -LiteralPath (Join-Path $PayloadDir "app.py"))) {
    Show-Error "安装包不完整：找不到 payload 或 payload.zip。`n请重新下载完整的安装包。"
    exit 2
  }

  if (-not $InstallDir) {
    $defaultInstall = Join-Path $env:LOCALAPPDATA "Programs\EFT-Tactical-Map"
    $InstallDir = Pick-Folder "选择安装位置（建议保留默认的用户目录，避免权限问题）：" $defaultInstall
    if (-not $InstallDir) { exit 0 }
  }
  if (-not $ScreenshotsDir) {
    $defaultShots = Join-Path $env:USERPROFILE "Documents\Escape from Tarkov\Screenshots"
    $ScreenshotsDir = Pick-Folder "选择 Escape from Tarkov 的 Screenshots 截图目录：" $defaultShots
    if (-not $ScreenshotsDir) {
      Show-Error "必须选择截图目录，安装已取消。"
      exit 3
    }
  }
  if (-not $LogsDir) {
    $defaultLogs = Join-Path ${env:ProgramFiles} "Escape from Tarkov\Logs"
    $LogsDir = Pick-Folder "选择 Escape from Tarkov 的 Logs 日志目录：" $defaultLogs
    if (-not $LogsDir) {
      Show-Error "必须选择日志目录，安装已取消。"
      exit 3
    }
  }

  if (Test-Path -LiteralPath (Join-Path $InstallDir "app.py")) {
    $answer = [System.Windows.Forms.MessageBox]::Show(
      "目标目录已有 EFT 战术地图，是否覆盖安装？`n`n$InstallDir",
      "确认覆盖", "YesNo", "Question")
    if ($answer -ne [System.Windows.Forms.DialogResult]::Yes) { exit 0 }
  }

  New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
  Copy-Item -Path (Join-Path $PayloadDir "*") -Destination $InstallDir -Recurse -Force

  if ($tempPayload) {
    Remove-Item -LiteralPath $tempPayload -Recurse -Force -ErrorAction SilentlyContinue
    $tempPayload = ""
  }

  $config = [ordered]@{
    screenshots_dir = $ScreenshotsDir
    logs_dir = $LogsDir
    host = "127.0.0.1"
    port = 8765
    screenshot_poll_seconds = 0.8
    position_ttl_seconds = 75
    max_history = 40
    auto_delete_screenshots = $false
  }
  $json = $config | ConvertTo-Json -Depth 4
  [System.IO.File]::WriteAllText((Join-Path $InstallDir "config.json"), $json + "`r`n", (New-Object System.Text.UTF8Encoding($false)))

  if (-not $NoShortcuts) {
  $shell = New-Object -ComObject WScript.Shell
  $desktop = [Environment]::GetFolderPath("Desktop")
  $shortcut = $shell.CreateShortcut((Join-Path $desktop "EFT 战术地图.lnk"))
  $shortcut.TargetPath = Join-Path $InstallDir "启动.bat"
  $shortcut.WorkingDirectory = $InstallDir
  $shortcut.WindowStyle = 1
  $shortcut.Description = "EFT 战术地图 - 本地截图定位与战术规划"
  $shortcut.Save()

  $programs = [Environment]::GetFolderPath("Programs")
  $startMenuDir = Join-Path $programs "EFT 战术地图"
  New-Item -ItemType Directory -Force -Path $startMenuDir | Out-Null
  $sm = $shell.CreateShortcut((Join-Path $startMenuDir "EFT 战术地图.lnk"))
  $sm.TargetPath = Join-Path $InstallDir "启动.bat"
  $sm.WorkingDirectory = $InstallDir
  $sm.Description = "EFT 战术地图"
  $sm.Save()
  $smOpen = $shell.CreateShortcut((Join-Path $startMenuDir "打开 EFT 战术地图网页.lnk"))
  $smOpen.TargetPath = Join-Path $InstallDir "打开网页.bat"
  $smOpen.WorkingDirectory = $InstallDir
  $smOpen.Save()
  $sm2 = $shell.CreateShortcut((Join-Path $startMenuDir "卸载 EFT 战术地图.lnk"))
  $sm2.TargetPath = Join-Path $InstallDir "卸载.bat"
  $sm2.WorkingDirectory = $InstallDir
  $sm2.Save()
  }

  if (-not $Silent) {
  [System.Windows.Forms.MessageBox]::Show(
    "安装完成。`n`n安装位置：$InstallDir`n截图目录：$ScreenshotsDir`n日志目录：$LogsDir`n`n快捷键已创建。请先启动「启动.bat」，再双击「打开网页.bat」打开地图。",
    "EFT 战术地图", "OK", "Information") | Out-Null
  }

  if (-not $NoLaunch) {
    Start-Process -FilePath (Join-Path $InstallDir "启动.bat") -WorkingDirectory $InstallDir
  }
  exit 0
}
catch {
  Show-Error ("安装失败：`n" + $_.Exception.Message)
  exit 1
}