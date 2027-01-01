@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0"
set "DEST=%LOCALAPPDATA%\Programs\EFT Tactical Map Batch"
if exist "%LOCALAPPDATA%\Programs\EFT-North-Batch\client.py" set "DEST=%LOCALAPPDATA%\Programs\EFT-North-Batch"
echo EFT Tactical Map - Batch 1.2.1 Beta 14
echo Default installation folder:
echo %DEST%
set /p "DEST=Installation folder (ENTER for default): "
for %%I in ("%DEST%") do set "DEST=%%~fI"
if "%DEST:~-1%"=="\" (
 echo Choose a dedicated folder, not a drive root.
 pause
 exit /b 1
)
if exist "%DEST%\" if not exist "%DEST%\assets\maps.json" (
 for /f "delims=" %%I in ('dir /a /b "%DEST%" 2^>nul') do goto notempty
)
echo Install to: %DEST%
choice /C YN /M "Create desktop Start and Open shortcuts"
if errorlevel 2 (set "SHORTCUTS=0") else (set "SHORTCUTS=1")
choice /C YN /M "Close the running client first. Install now"
if errorlevel 2 exit /b
if not exist "%DEST%" mkdir "%DEST%"
for %%i in (assets runtime) do (
 robocopy "%%i" "%DEST%\%%i" /E /R:1 /W:1 /NFL /NDL /NJH /NJS
 if errorlevel 8 goto failed
)
for %%i in (client.py atlas.py index.html Readme.txt Start.bat Open.bat) do (
 copy /Y "%%i" "%DEST%\%%i" >nul
 if errorlevel 1 goto failed
)
if "%SHORTCUTS%"=="1" powershell.exe -NoProfile -Command "$w=New-Object -ComObject WScript.Shell;foreach($key in @('Start','Open')){$l=$w.CreateShortcut((Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) ('EFT Tactical Map - '+$key+'.lnk')));$l.TargetPath=(Join-Path $env:DEST ($key+'.bat'));$l.WorkingDirectory=$env:DEST;$l.IconLocation=(Join-Path $env:DEST 'assets\TacticalMap.ico')+',0';$l.Save()}"
if errorlevel 1 goto failed
echo Installed. Run Start.bat then Open.bat.
pause
exit /b 0
:notempty
echo Choose an empty folder or a previous EFT Tactical Map installation.
pause
exit /b 1
:failed
echo Installation incomplete. Check permissions and free space.
pause
exit /b 1
