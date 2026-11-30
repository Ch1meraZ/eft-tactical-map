@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "URL=http://127.0.0.1:8765"
if exist "ui_url.txt" (
  for /f "usebackq delims=" %%u in ("ui_url.txt") do set "URL=%%u"
)
start "" "%URL%"