@echo off
cd /d "%~dp0"
setlocal
set "NODE=%~dp0envs\node.exe"
if not exist "%NODE%" set "NODE=node"
set PORT=8788
"%NODE%" -e "fetch('http://127.0.0.1:8788/').then(r=>r.text()).then(t=>process.exit(t.includes('OrbitDesk')?0:1)).catch(()=>process.exit(1))"
if not errorlevel 1 (
  start "" "http://127.0.0.1:8788/#work-models"
  exit /b 0
)
set OPEN_BROWSER=1
"%NODE%" server.js
pause
