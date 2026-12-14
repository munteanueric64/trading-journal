@echo off
rem Starts the trading journal on this computer and opens it in the browser.
rem Data: %USERPROFILE%\Documents\TradingJournal (set TJ_DATA_DIR to change it).
setlocal
cd /d "%~dp0"
title Trading Journal

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS version from https://nodejs.org
  echo and run this file again.
  pause
  exit /b 1
)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
if errorlevel 1 (
  echo Node.js 22.13 or newer is needed. Install the current LTS from https://nodejs.org
  pause
  exit /b 1
)

rem Install packages the first time and whenever package-lock.json changed.
node -e "const f=require('fs');try{process.exit(f.statSync('package-lock.json').mtimeMs>f.statSync('node_modules/.package-lock.json').mtimeMs?1:0)}catch{process.exit(1)}"
if errorlevel 1 (
  echo Installing packages, this takes a minute the first time...
  call npm ci --no-audit --no-fund
  if errorlevel 1 goto failed
)

echo Building the app...
call npm run build --silent
if errorlevel 1 goto failed

node --disable-warning=ExperimentalWarning dist-server\main.js --open
pause
exit /b 0

:failed
echo.
echo Something went wrong (see the messages above).
pause
exit /b 1
