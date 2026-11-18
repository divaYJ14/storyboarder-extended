@echo off
echo ============================================
echo   Storyboarder Fork - Setup
echo ============================================
echo.

REM Check for Node.js
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Node.js is not installed!
    echo Please install Node.js 18 LTS from: https://nodejs.org/
    pause
    exit /b 1
)

echo [OK] Node.js found:
call node --version
echo.
echo [OK] npm found:
call npm --version
echo.

cd /d "%~dp0"
echo Folder: %cd%
echo.
echo Installing dependencies - this takes 5-10 minutes...
echo Do NOT close this window!
echo.

if exist "server\package.json" (
    echo --- Server Dependencies ---
    cd server
    call npm install
    cd ..
    echo.
)

echo --- Main dependencies ---
call npm install

echo.
if exist "node_modules\npm-run-all" (
    echo [OK] npm-run-all found - installation successful!
) else (
    echo [WARNING] npm-run-all is missing - the installation had problems.
)

echo.
echo Done. The window stays open.
echo Press any key to close.
pause
