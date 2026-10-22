@echo off
REM Double-click OK: this window closes by itself when start finishes.
cd /d "%~dp0.."
node build\dev.js
exit
