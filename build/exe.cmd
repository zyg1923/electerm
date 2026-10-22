@echo off
cd /d "%~dp0.."
node build\exe.js
exit /b %ERRORLEVEL%
