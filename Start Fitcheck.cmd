@echo off
cd /d "%~dp0"
if not exist "node_modules\@anthropic-ai\sdk" call npm.cmd install --omit=dev
node start-fitcheck.mjs
if errorlevel 1 pause
