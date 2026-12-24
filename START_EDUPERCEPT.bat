@echo off
title EduPercept Launcher
setlocal

cd /d "%~dp0"

:: 0. Guard against running directly inside a ZIP archive before extracting
if not exist "backend\package.json" (
    echo [ERROR] Please extract the entire ZIP folder first before running START_EDUPERCEPT.bat.
    pause
    exit /b 1
)

echo ============================================================
echo                  EduPercept - One-Click Launcher
echo ============================================================
echo.

:: 1. Check Node.js
where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js is not installed on this computer.
    echo Please download and install Node.js 22+ from: https://nodejs.org
    echo Then double-click START_EDUPERCEPT.bat again.
    pause
    exit /b 1
)

for /f "tokens=*" %%v in ('node -v') do set NODE_VER=%%v
echo [OK] Found Node.js %NODE_VER%
echo.

:: 2. Auto-install dependencies on first run (if node_modules is missing)
for %%D in (backend admin student teacher desktop) do (
    if not exist "%%D\node_modules" (
        echo [SETUP] Installing packages for %%D (first time only, please wait)...
        pushd "%%D"
        call npm install
        if errorlevel 1 (
            echo [ERROR] npm install failed in %%D.
            popd
            pause
            exit /b 1
        )
        popd
        echo [OK] %%D ready.
        echo.
    )
)

:: 3. Start all services in separate labeled windows (/D handles spaces in folder paths)
echo [START] Launching EduPercept Backend (port 5000)...
start "EduPercept - Backend (5000)" /D "%~dp0backend" cmd /k "npm run dev"

echo [START] Launching Admin Portal (http://localhost:3001)...
start "EduPercept - Admin (3001)" /D "%~dp0admin" cmd /k "npm run dev"

echo [START] Launching Student Portal (port 3002)...
start "EduPercept - Student (3002)" /D "%~dp0student" cmd /k "npm run dev"

echo [START] Launching Teacher Portal (port 3003)...
start "EduPercept - Teacher (3003)" /D "%~dp0teacher" cmd /k "npm run dev"

echo.
echo Waiting 6 seconds for servers to start...
timeout /t 6 /nobreak >nul

echo [START] Launching EduPercept Desktop App...
start "EduPercept - Desktop App" /D "%~dp0desktop" cmd /k "npm run dev"

echo.
echo ============================================================
echo   All EduPercept services are starting!
echo.
echo   - Student & Teacher : Use the EduPercept Desktop App window
echo   - Admin Website     : Open http://localhost:3001 in browser
echo.
echo   To stop everything, simply close the opened terminal windows.
echo ============================================================
echo.
pause
