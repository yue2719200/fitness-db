@echo off
chcp 65001 >nul
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$conns = Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 4318 -State Listen -ErrorAction SilentlyContinue;" ^
  "if (-not $conns) { Write-Host '本地录入服务当前未运行。'; exit 0 }" ^
  "$stopped = 0;" ^
  "foreach ($pidVal in ($conns | Select-Object -ExpandProperty OwningProcess -Unique)) {" ^
  "  $p = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $pidVal) -ErrorAction SilentlyContinue;" ^
  "  if ($p -and $p.CommandLine -match 'gui_server\.mjs') {" ^
  "    Stop-Process -Id $pidVal -Force -ErrorAction SilentlyContinue;" ^
  "    $stopped++;" ^
  "    Write-Host ('已停止身体日志服务 (PID ' + $pidVal + ')。');" ^
  "  } else {" ^
  "    Write-Host ('端口 4318 进程 PID ' + $pidVal + ' 非 gui_server.mjs，已跳过。');" ^
  "  }" ^
  "}" ^
  "if ($stopped -eq 0) { Write-Host '未停止任何服务进程。' }"
timeout /t 2 >nul
