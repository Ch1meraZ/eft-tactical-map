@echo off
cd /d "%~dp0"
"runtime\python.exe" "install.py" --batch
if errorlevel 1 (
 echo Installation failed. See %%TEMP%%\EFT-Tactical-Map-Setup.log
 pause
)
