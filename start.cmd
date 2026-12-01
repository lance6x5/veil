@echo off
rem Veil · © 2026 Silverlight DevTech. All rights reserved.
rem Double-click to run Veil on this computer. Close this window to stop.
rem Uses Node.js if it's installed, otherwise the PowerShell server built into Windows.
cd /d "%~dp0"
where node >nul 2>nul && (
  node scripts\serve.mjs --open
  pause
  exit /b
)
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\serve.ps1 -Open
if errorlevel 1 (
  echo.
  echo Couldn't start the local server. Install Node.js 22 or later from https://nodejs.org/ and try again.
)
pause
