@echo off
rem Starts Aegis, or runs the command given as arguments, with the Node.js in this package. Data is in ..\manager-data unless DSM_DATA_DIR is set.
rem No parenthesised blocks: a path with parentheses would break them.
setlocal DisableDelayedExpansion
set "AEGIS_ROOT=%~dp0.."
set "AEGIS_MISSING=bin\node.exe"
if not exist "%AEGIS_ROOT%\bin\node.exe" goto :incomplete
set "AEGIS_MISSING=app\server\main.js"
if not exist "%AEGIS_ROOT%\app\server\main.js" goto :incomplete
set "AEGIS_MISSING=app\web\index.html"
if not exist "%AEGIS_ROOT%\app\web\index.html" goto :incomplete
set "NODE_ENV=production"
set "AEGIS_PACKAGE=1"
if not defined DSM_DATA_DIR set "DSM_DATA_DIR=%AEGIS_ROOT%\manager-data"
"%AEGIS_ROOT%\bin\node.exe" "%AEGIS_ROOT%\app\server\main.js" %*
exit /b %ERRORLEVEL%

:incomplete
echo Aegis package is incomplete: %AEGIS_MISSING% missing. Unpack or build the package again. 1>&2
exit /b 1
