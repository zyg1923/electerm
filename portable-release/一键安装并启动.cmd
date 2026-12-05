@echo off
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0"

if not exist "%~dp0electerm.exe" (
  echo [错误] 找不到 electerm.exe，请把本脚本放在软件根目录再运行。
  pause
  exit /b 1
)

if not exist "%~dp0data\users\default_user\electerm.db" (
  echo [错误] 找不到数据包：data\users\default_user\electerm.db
  echo 请确认解压后的目录完整。
  pause
  exit /b 1
)

echo ========================================
echo  正在安装数据到便携目录 ...
echo  目标: %~dp0electerm\
echo ========================================

rem 程序检测到 exe 同级的 electerm 文件夹后，会自动走便携模式，不依赖 %%APPDATA%%
if not exist "%~dp0electerm" mkdir "%~dp0electerm"
robocopy "%~dp0data" "%~dp0electerm" /E /R:2 /W:1 /NFL /NDL /NJH /NJS /nc /ns /np >nul
set "RC=%ERRORLEVEL%"
if %RC% GEQ 8 (
  echo [错误] 复制数据失败，robocopy 退出码=%RC%
  pause
  exit /b 1
)

echo [完成] 数据库已放到: %~dp0electerm\users\default_user\
echo [启动] electerm.exe
start "" "%~dp0electerm.exe"
exit /b 0
