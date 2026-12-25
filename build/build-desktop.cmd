@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo [build-desktop.cmd] 只编译可运行目录，并在桌面放 electerm 快捷方式 …
echo.
node build\build-desktop.js %*
exit /b %ERRORLEVEL%
