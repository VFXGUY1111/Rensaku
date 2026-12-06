@echo off
setlocal
where pwsh.exe >nul 2>nul || (echo PowerShell 7 is required.& exit /b 1)
pwsh.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\build-windows-release.ps1"
exit /b %errorlevel%
