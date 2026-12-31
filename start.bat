
@echo off
setlocal
title Project Launcher

echo ================================
echo       PROJECT STARTUP
echo ================================

where node >nul 2>&1
if %errorlevel% neq 0 (
    echo Node.js not found. Installing Node.js...

    where winget >nul 2>&1
    if %errorlevel% neq 0 (
        echo ERROR: winget is unavailable.
        echo Please install Node.js from https://nodejs.org/
        pause
        exit /b 1
    )

    winget install OpenJS.NodeJS.LTS --silent --accept-package-agreements --accept-source-agreements
    if %errorlevel% neq 0 (
        echo Node.js installation failed.
        pause
        exit /b 1
    )

    set "PATH=%PATH%;%ProgramFiles%\nodejs"
)

where npm >nul 2>&1
if %errorlevel% neq 0 (
    echo ERROR: npm not found. Restart terminal and try again.
    pause
    exit /b 1
)

echo.
echo Node.js:
node --version

echo.
echo Checking dependencies...

if not exist "node_modules" (
    echo Installing dependencies...
    call npm install
    if %errorlevel% neq 0 (
        echo Dependency installation failed.
        pause
        exit /b 1
    )
)

echo.
echo Starting application (zero npm dependencies required)...
call npm start

pause
