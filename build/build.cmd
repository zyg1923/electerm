@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo [build.cmd] 先停止正在运行的 electerm / electron …
call "%~dp0stop.cmd"
echo.
echo [build.cmd] 一键打包 Windows 安装包 / 便携版，产物留在 dist …
echo.
node build\build.js %*
exit /b %ERRORLEVEL%
