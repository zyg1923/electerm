@echo off
REM Double-click OK: this window closes by itself when restart finishes.
cd /d "%~dp0.."
node build\restart.js
exit
