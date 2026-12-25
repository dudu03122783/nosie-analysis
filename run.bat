@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Noise Spectrum Lab

rem Prefer the prebuilt single-file version: no Node.js, no server needed.
if exist "standalone.html" (
  start "" "standalone.html"
  exit /b 0
)

rem Fallback: build it with Node.js if available.
where node >nul 2>nul
if errorlevel 1 (
  echo standalone.html was not found and Node.js is not installed.
  echo Please install Node.js from https://nodejs.org/ and run this file again.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Installing dependencies, please wait...
  call npm install
)
echo Building standalone version...
call npm run standalone
if exist "standalone.html" start "" "standalone.html"
