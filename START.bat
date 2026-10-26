@echo off
echo Starte Storyboarder im Dev-Modus...
echo Dieses Fenster NICHT schliessen!
echo.
cd /d "%~dp0"
call npm start
echo.
echo Storyboarder wurde beendet.
pause
