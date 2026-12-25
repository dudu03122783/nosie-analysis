@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Noise Spectrum Lab (dev)
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Please install it from https://nodejs.org/
  pause
  exit /b 1
)
if not exist "node_modules" (
  echo Installing dependencies, please wait...
  call npm install
)
echo Starting dev server at http://127.0.0.1:3000 ...
call npm run dev -- --host 127.0.0.1 --port 3000 --open
