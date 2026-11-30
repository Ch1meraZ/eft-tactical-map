@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
title EFT // TACTICAL MAP
set "PYTHONUTF8=1"
set "PYTHONIOENCODING=utf-8"
set "PY="

if exist "%~dp0runtime\python.exe" (
  set PY="%~dp0runtime\python.exe"
)

if not defined PY (
  python -c "import sys; raise SystemExit(0 if sys.version_info >= (3,10) else 1)" >nul 2>nul
  if not errorlevel 1 set "PY=python"
)
if not defined PY (
  py -3 -c "import sys; raise SystemExit(0 if sys.version_info >= (3,10) else 1)" >nul 2>nul
  if not errorlevel 1 set "PY=py -3"
)
if not defined PY (
  echo.
  echo Python 3.10+ was not found and the bundled runtime is missing.
  echo Install Python from https://www.python.org/downloads/
  echo During setup enable "Add python.exe to PATH".
  echo.
  pause
  exit /b 1
)

if not exist "data\maps.json" (
  echo.
  echo Map data is missing: data\maps.json
  echo Run: %PY% tools\build_data.py
  pause
  exit /b 1
)

echo Starting local Tarkov tactical map...
echo After startup: double-click the Open Web Page batch file.
echo Close this window to stop the local server.
echo.
%PY% app.py
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" (
  echo.
  echo Failed to start. Exit code: %RC%
  echo Running diagnosis:
  echo.
  %PY% app.py --diagnose
  echo.
  pause
)
endlocal