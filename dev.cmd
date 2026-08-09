@echo off
setlocal
cd /d "%~dp0"

echo Checking development port 34115...

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ids = Get-NetTCPConnection -LocalPort 34115 -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique; foreach ($id in $ids) { if ($id -gt 0) { Write-Host ('Stopping old process ' + $id); Stop-Process -Id $id -Force -ErrorAction SilentlyContinue } }"

timeout /t 1 /nobreak >nul

wails dev

endlocal