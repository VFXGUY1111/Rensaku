@echo off
setlocal
where go >nul 2>nul || (echo Go is required: https://go.dev/dl/ & pause & exit /b 1)
where node >nul 2>nul || (echo Node.js is required: https://nodejs.org/ & pause & exit /b 1)
where wails >nul 2>nul || (echo Installing Wails CLI... & go install github.com/wailsapp/wails/v2/cmd/wails@v2.13.0)
cd /d "%~dp0frontend"
call npm install || exit /b 1
cd /d "%~dp0"
wails build -clean -platform windows/amd64
if errorlevel 1 (echo Build failed.& pause & exit /b 1)
echo.
echo Built: build\bin\Rensaku.exe
pause
