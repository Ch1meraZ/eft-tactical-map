@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
title EFT Online Server
set "PYTHONUTF8=1"
set "PYTHONIOENCODING=utf-8"

if exist "%~dp0runtime\python.exe" (
  "%~dp0runtime\python.exe" online_server.py %*
) else (
  python online_server.py %*
)

set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" (
  echo.
  echo Server stopped with code %RC%.
  pause
)
endlocal
