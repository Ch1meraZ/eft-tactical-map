@echo off
setlocal
cd /d "%~dp0"
echo.
echo ???? EFT ?????%CD%
choice /c YN /m "???????????????"
if errorlevel 2 exit /b 0
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$d=Get-Location; $w=New-Object -ComObject WScript.Shell; Remove-Item -Force -ErrorAction SilentlyContinue (Join-Path ([Environment]::GetFolderPath('Desktop')) 'EFT ????.lnk'); Remove-Item -Recurse -Force -ErrorAction SilentlyContinue (Join-Path ([Environment]::GetFolderPath('Programs')) 'EFT ????'); Start-Process cmd.exe -ArgumentList '/c','timeout /t 2 >nul & rmdir /s /q ' + [char]34 + $d.Path + [char]34 -WindowStyle Hidden"
endlocal