@echo off
cd /d "%~dp0.."
node build\stop.js
exit /b %ERRORLEVEL%
