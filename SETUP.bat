@echo off
echo ============================================
echo   Storyboarder Fork - Setup
echo ============================================
echo.

REM Check for Node.js
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [FEHLER] Node.js ist nicht installiert!
    echo Bitte installiere Node.js 18 LTS von: https://nodejs.org/
    pause
    exit /b 1
)

echo [OK] Node.js gefunden:
call node --version
echo.
echo [OK] npm gefunden:
call npm --version
echo.

cd /d "%~dp0"
echo Ordner: %cd%
echo.
echo Installiere Dependencies - das dauert 5-10 Minuten...
echo Dieses Fenster NICHT schliessen!
echo.

if exist "server\package.json" (
    echo --- Server Dependencies ---
    cd server
    call npm install
    cd ..
    echo.
)

echo --- Haupt-Dependencies ---
call npm install

echo.
if exist "node_modules\npm-run-all" (
    echo [OK] npm-run-all gefunden - Installation erfolgreich!
) else (
    echo [WARNUNG] npm-run-all fehlt - Installation hatte Probleme.
)

echo.
echo Fertig. Fenster bleibt offen.
echo Druecke eine Taste zum Schliessen.
pause
