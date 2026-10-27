@echo off
echo Starte Storyboarder im Dev-Modus...
echo Dieses Fenster NICHT schliessen!
echo.
cd /d "%~dp0"
REM Webpack 4 braucht unter Node 18 den alten OpenSSL-Provider, sonst ERR_OSSL_EVP_UNSUPPORTED
set NODE_OPTIONS=--openssl-legacy-provider
call npm start
echo.
echo Storyboarder wurde beendet.
pause
