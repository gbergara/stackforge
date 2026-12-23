@echo off
rem Stackforge for Windows: double-click this file. It updates the game, then opens it at http://localhost:4173
cd /d "%~dp0"
where npm >nul 2>nul
if errorlevel 1 (
  echo Node.js isn't installed yet. Get it from https://nodejs.org ^(the LTS button^), then double-click this file again.
  start https://nodejs.org
  pause
  exit /b 1
)
where git >nul 2>nul
if not errorlevel 1 if exist .git (
  echo Checking for a new version...
  git checkout -q -- package.json package-lock.json 2>nul
  git pull --ff-only || echo Couldn't update ^(playing the version you have^).
)
echo Getting the game ready (the first time takes a minute)...
call npm install --no-audit --no-fund --loglevel=error
call npm run play
pause
