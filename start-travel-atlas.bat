@echo off
rem ------------------------------------------------------------------
rem  Travel Atlas - production start (Windows)
rem  1. builds the web pages  2. starts the server (restarts if it stops)
rem  3. opens the ngrok tunnel so friends can reach it
rem  Close this window (and the "Travel Atlas tunnel" window) to stop.
rem ------------------------------------------------------------------
title Travel Atlas
cd /d "%~dp0"

where npm >nul 2>nul || (echo Node.js / npm not found. Install Node.js 20 or newer from https://nodejs.org & pause & exit /b 1)

if not exist "server\node_modules" (
  echo Installing server packages...
  call npm --prefix server install --no-audit --no-fund || goto fail
)
if not exist "web\node_modules" (
  echo Installing web packages...
  call npm --prefix web install --no-audit --no-fund || goto fail
)

echo.
echo [1/3] Building the web pages...
call npm --prefix web run build || goto fail

echo.
echo [2/3] Starting the tunnel...
where ngrok >nul 2>nul && (
  start "Travel Atlas tunnel" cmd /k ngrok http 8787
) || (
  echo ngrok is not installed - the app will only work on this computer: http://localhost:8787
  echo See README.md, section "Put it online", to set up ngrok.
)

echo.
echo [3/3] Starting Travel Atlas on http://localhost:8787 ...
cd /d "%~dp0server"
:loop
call npm run serve
echo.
echo The server stopped. Restarting in 5 seconds (close this window to stop)...
timeout /t 5 /nobreak >nul
goto loop

:fail
echo.
echo Something went wrong above. Fix it and run this file again.
pause
exit /b 1
