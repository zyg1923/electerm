@echo off
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0.."

set "ROOT=%cd%"
set "SRC_APP=%ROOT%\dist\win-unpacked"
set "SRC_DATA=%APPDATA%\electerm"
set "STAGE=%ROOT%\dist\electerm-portable-stage"
set "OUT_ZIP=%ROOT%\dist\electerm-portable-with-data.zip"
rem 优先用本机真实桌面 F:\win_folder\Desktop（不要用 %USERPROFILE%\Desktop）
if defined DESKTOP (
  set "OUT_DESKTOP=%DESKTOP%\electerm-portable-with-data.zip"
) else if exist "F:\win_folder\Desktop\" (
  set "OUT_DESKTOP=F:\win_folder\Desktop\electerm-portable-with-data.zip"
) else (
  set "OUT_DESKTOP=%USERPROFILE%\Desktop\electerm-portable-with-data.zip"
)

echo ========================================
echo  打包便携版（软件 + 数据库）
echo ========================================

if not exist "%SRC_APP%\electerm.exe" (
  echo [错误] 找不到 %SRC_APP%\electerm.exe
  echo 请先完成 win-unpacked 构建。
  pause
  exit /b 1
)

if not exist "%SRC_DATA%\users\default_user\electerm.db" (
  echo [错误] 找不到本机数据库: %SRC_DATA%\users\default_user\electerm.db
  pause
  exit /b 1
)

echo [1/4] 清理并创建暂存目录 ...
if exist "%STAGE%" rmdir /s /q "%STAGE%"
mkdir "%STAGE%" || exit /b 1

echo [2/4] 复制软件 win-unpacked ...
robocopy "%SRC_APP%" "%STAGE%" /E /R:2 /W:1 /NFL /NDL /NJH /NJS /nc /ns /np
if %ERRORLEVEL% GEQ 8 (
  echo [错误] 复制软件失败
  pause
  exit /b 1
)

echo [3/4] 复制数据库到 data\（不含缓存/日志）...
mkdir "%STAGE%\data\users\default_user" 2>nul
copy /Y "%SRC_DATA%\users\default_user\electerm.db" "%STAGE%\data\users\default_user\" >nul
copy /Y "%SRC_DATA%\users\default_user\electerm_data.db" "%STAGE%\data\users\default_user\" >nul
if exist "%SRC_DATA%\users\default_user\storage-key.enc" (
  copy /Y "%SRC_DATA%\users\default_user\storage-key.enc" "%STAGE%\data\users\default_user\" >nul
)
if exist "%SRC_DATA%\users\default_user\ops-ui-config.json" (
  copy /Y "%SRC_DATA%\users\default_user\ops-ui-config.json" "%STAGE%\data\users\default_user\" >nul
)
if exist "%SRC_DATA%\db-paths.json" (
  copy /Y "%SRC_DATA%\db-paths.json" "%STAGE%\data\" >nul
)

copy /Y "%ROOT%\portable-release\一键安装并启动.cmd" "%STAGE%\" >nul
copy /Y "%ROOT%\portable-release\启动.cmd" "%STAGE%\" >nul

echo [4/4] 压缩为 zip ...
if exist "%OUT_ZIP%" del /f /q "%OUT_ZIP%"
powershell -NoProfile -Command "Compress-Archive -Path '%STAGE%\*' -DestinationPath '%OUT_ZIP%' -Force"
if not exist "%OUT_ZIP%" (
  echo [错误] 生成 zip 失败
  pause
  exit /b 1
)

if /I "%PORTABLE_SKIP_DESKTOP%"=="1" (
  echo [便携版] 跳过桌面复制，zip 留在 dist
) else (
  copy /Y "%OUT_ZIP%" "%OUT_DESKTOP%" >nul 2>nul
)

echo.
echo ========================================
echo [完成] 产物位置
echo ========================================
echo.
echo 【便携版 · 带数据库 zip】
echo   %OUT_ZIP%
if /I "%PORTABLE_SKIP_DESKTOP%"=="1" (
  echo   桌面副本: 已跳过
) else if exist "%OUT_DESKTOP%" (
  echo   桌面副本: %OUT_DESKTOP%
) else (
  echo   桌面副本: 未复制成功 ^(%OUT_DESKTOP%^)
)
echo.
echo 【便携版 · 源目录】
echo   %SRC_APP%
echo.
echo 【完整安装包 · NSIS】（若已 exe 构建）
echo   %ROOT%\dist\electerm-*-win-*-installer.exe
echo.
echo 用法: 解压 zip 后双击 一键安装并启动.cmd
echo 脚本会把 data 拷到同级 electerm 目录并启动 electerm.exe
echo ========================================
echo.
if /I not "%~1"=="nopause" pause
exit /b 0
