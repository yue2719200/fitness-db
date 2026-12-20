@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo 未找到 Node.js，请先安装 Node.js 20 或更高版本。
  pause
  exit /b 1
)
node scripts\init-demo-data.mjs
if errorlevel 1 (
  pause
  exit /b 1
)
echo 正在启动本地演示服务...
node gui_server.mjs --port 4318 --csv .demo-data\health_metrics.csv --profile profile.example.json --today 2025-06-14 --open
if errorlevel 1 pause