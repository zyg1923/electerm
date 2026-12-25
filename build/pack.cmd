@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo [pack.cmd] 本地打包 work\app …
echo   一键安装包+桌面: build\build.cmd
echo   完整安装包稍后: build\exe.cmd  → dist\*-installer.exe
echo   便携+数据稍后: portable-release\pack-portable-with-data.cmd
echo.
node build\pack.js
exit /b %ERRORLEVEL%
