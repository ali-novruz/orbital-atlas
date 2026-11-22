@echo off
cd /d "%~dp0"
title Orbital Atlas server
if not exist node_modules (
  echo Installing dependencies...
  call npm install || goto :fail
)
echo Building...
call npm run build || goto :fail
start "" http://localhost:5173
echo.
echo Orbital Atlas is running at http://localhost:5173  -  keep this window open.
call npx tsx server/serve.ts
goto :eof
:fail
echo.
echo Start failed - see the error above.
pause
