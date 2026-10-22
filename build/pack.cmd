@echo off
cd /d "%~dp0.."
node build\pack.js
exit /b %ERRORLEVEL%
