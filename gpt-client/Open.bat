@echo off
cd /d "%~dp0"
for /f "usebackq delims=" %%i in ("profile\address.txt") do start "" "%%i"
