@echo off
cd /d "%~dp0"
setlocal
set "NODE=%~dp0envs\node.exe"
if not exist "%NODE%" set "NODE=node"
"%NODE%" -v >nul 2>&1 || (echo Please install Node.js 22.13 or newer. & pause & exit /b 1)
if defined PORT goto portReady
set PORT=8787
rem Avoid reusing a legacy backend without visual detail links.
"%NODE%" -e "fetch('http://127.0.0.1:8787/api/v1/work/database',{headers:{'X-Orbit-UI':'1'}}).then(r=>r.json()).then(d=>process.exit(d.engine==='SQLite' && d.visualLinks!==true?2:0)).catch(()=>process.exit(0))"
if errorlevel 2 set PORT=8788
:portReady
"%NODE%" -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/v1/work/release-preview',{method:'POST',headers:{'X-Orbit-UI':'1'}}).then(r=>r.ok?new Promise(resolve=>setTimeout(resolve,900)):null).catch(()=>{})"
"%NODE%" -e "fetch('http://127.0.0.1:'+process.env.PORT+'/').then(r=>r.text()).then(t=>process.exit(t.includes('OrbitDesk')?0:1)).catch(()=>process.exit(1))"
if not errorlevel 1 (
  start "" "http://127.0.0.1:%PORT%"
  exit /b 0
)
set OPEN_BROWSER=1
"%NODE%" server.js
pause
