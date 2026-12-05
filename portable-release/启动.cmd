@echo off
chcp 65001 >nul
cd /d "%~dp0"

if not exist "%~dp0electerm.exe" (
  echo [错误] 找不到 electerm.exe
  pause
  exit /b 1
)

if not exist "%~dp0electerm\users\default_user\electerm.db" (
  echo [提示] 尚未安装数据，正在调用一键安装并启动...
  call "%~dp0一键安装并启动.cmd"
  exit /b %ERRORLEVEL%
)

start "" "%~dp0electerm.exe"
exit /b 0
