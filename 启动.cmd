@echo off
chcp 65001 >nul
title 首言 · First Utterance
cd /d "%~dp0"

if not exist "server\server.js" goto no_file

where node >nul 2>nul
if errorlevel 1 goto no_node

echo.
echo   正在启动 首言 · First Utterance ...
echo.

node "server\server.js" --open

echo.
echo   服务器已退出。按任意键关闭本窗口。
pause
exit /b 0

:no_file
echo.
echo   [错误] 找不到 server\server.js
echo   请确认「启动.cmd」就在项目根目录下（和 server、web、saves 这些文件夹在同一层）。
echo.
echo   当前目录： %CD%
echo.
pause
exit /b 1

:no_node
echo.
echo   [错误] 没有找到 Node.js。
echo   请先安装 Node.js 18 或更高版本： https://nodejs.org
echo   安装完成后，重新双击本文件即可。
echo.
pause
exit /b 1
