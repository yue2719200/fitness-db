@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo 未检测到 Node.js，请先安装 Node.js 后重试。
  pause
  exit /b 1
)
if not exist "work" mkdir "work" >nul 2>nul
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$url = 'http://127.0.0.1:4318/api/data';" ^
  "$up = $false;" ^
  "try { $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { $up = $true } } catch {}" ^
  "if (-not $up) {" ^
  "  Start-Process -FilePath 'node' -ArgumentList @('gui_server.mjs','--port','4318') -WorkingDirectory '%CD%' -WindowStyle Hidden -RedirectStandardOutput 'work\server.log' -RedirectStandardError 'work\server.err.log';" ^
  "  for ($i = 0; $i -lt 25; $i++) {" ^
  "    Start-Sleep -Milliseconds 200;" ^
  "    try { $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 1; if ($r.StatusCode -eq 200) { $up = $true; break } } catch {}" ^
  "  }" ^
  "}" ^
  "if ($up) { Start-Process 'http://127.0.0.1:4318/' } else { exit 1 }"
if errorlevel 1 (
  echo 本地服务启动失败，请查看 work\server.err.log。
  pause
  exit /b 1
)
