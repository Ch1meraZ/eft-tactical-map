@echo off
setlocal
cd /d "%~dp0"
set "DEST=%LOCALAPPDATA%\Programs\EFT-North-Batch"
echo Install EFT Tactical Map (batch edition) in:
echo %DEST%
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
powershell.exe -NoProfile -Command "$w=New-Object -ComObject WScript.Shell;foreach($key in @('Start','Open')){$l=$w.CreateShortcut((Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) ('EFT Tactical Map - '+$key+'.lnk')));$l.TargetPath=(Join-Path $env:DEST ($key+'.bat'));$l.WorkingDirectory=$env:DEST;$l.IconLocation=(Join-Path $env:DEST 'assets\North.ico')+',0';$l.Save()}"
echo Installed. Run Start.bat then Open.bat.
pause
exit /b 0
:failed
echo Installation incomplete. Check permissions and free space.
pause
exit /b 1
