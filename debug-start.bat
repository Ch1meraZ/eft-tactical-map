@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
title EFT // TACTICAL MAP - DEBUG
python app.py --no-browser
set "RC=%ERRORLEVEL%"
echo.
echo Exit code: %RC%
pause
endlocal