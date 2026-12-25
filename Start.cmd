@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 24 or newer first. & pause & exit /b 1)
if not exist node_modules\vite\package.json (call npm ci || exit /b 1)
call npm start
