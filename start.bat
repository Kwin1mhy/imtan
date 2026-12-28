@echo off
chcp 65001 >nul
title ImTan
cd /d "%~dp0"
where node >nul 2>nul || goto nonode
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)" || goto nonode
node --disable-warning=ExperimentalWarning server/index.js --open
if errorlevel 1 pause
exit /b
:nonode
echo Please install Node.js 22.13 or newer from https://nodejs.org then open start.bat again.
pause
