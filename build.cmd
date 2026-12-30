@echo off
setlocal EnableDelayedExpansion
cd /d "%~dp0"
where go >nul 2>nul || (echo Go is required: https://go.dev/dl/ & pause & exit /b 1)
where node >nul 2>nul || (echo Node.js is required: https://nodejs.org/ & pause & exit /b 1)
where wails >nul 2>nul
if not errorlevel 1 goto :wails_ready
set "WAILS_VERSION="
for /f "usebackq delims=" %%V in (`go list -m -f "{{.Version}}" github.com/wailsapp/wails/v2`) do set "WAILS_VERSION=%%V"
if not defined WAILS_VERSION (
    echo Failed to resolve Wails version from go.mod.
    pause
    exit /b 1
)
echo(!WAILS_VERSION!| findstr /r /c:"^v[0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*$" /c:"^v[0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*[-+][0-9A-Za-z.-][0-9A-Za-z.-]*$" >nul
if errorlevel 1 (
    echo Invalid Wails version resolved from go.mod: !WAILS_VERSION!
    pause
    exit /b 1
)
echo Installing Wails CLI !WAILS_VERSION! (from go.mod)...
go install "github.com/wailsapp/wails/v2/cmd/wails@!WAILS_VERSION!"
if errorlevel 1 (
    echo Failed to install Wails CLI !WAILS_VERSION!.
    pause
    exit /b 1
)
:wails_ready
cd /d "%~dp0frontend"
call npm install || exit /b 1
cd /d "%~dp0"
wails build -clean -platform windows/amd64
if errorlevel 1 (echo Build failed.& pause & exit /b 1)
echo.
echo Built: build\bin\Rensaku.exe
pause
