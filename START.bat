@echo off
echo Starting Storyboarder in dev mode...
echo Do NOT close this window!
echo.
cd /d "%~dp0"
REM Webpack 4 needs the legacy OpenSSL provider under Node 18, otherwise ERR_OSSL_EVP_UNSUPPORTED
set NODE_OPTIONS=--openssl-legacy-provider
call npm start
echo.
echo Storyboarder has exited.
pause
