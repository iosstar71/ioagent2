@echo off
rem ============================================================================
rem [IOSTAR-PM shared] Multi-User DB Server Launcher (all editions share this file)
rem  - Product name, port, DB file, HTTPS certificate paths: conf\app.ini
rem  - HTTPS starts automatically when the certificate files in conf\app.ini exist (make_cert.bat)
rem  - run_server.bat 1 : console mode   run_server.bat 2 (or --silent) : silent mode (3 = old shortcut, same as 2)
rem  - The server itself prints the real protocol (HTTP/HTTPS) and why it stopped; the window stays open only on an error
rem ============================================================================
chcp 65001 > nul
setlocal
cd /d "%~dp0"
set "PYTHONUTF8=1"

rem --- read app.ini (key=value) - only names that appear once in app.ini (product_name, edition_name, version, port; checked by test_server_api) ---
set "CFG_product_name=IOSTAR-PM"
set "CFG_edition=KR"
set "CFG_edition_name="
set "CFG_version="
set "CFG_port=8080"
set "INI=conf\app.ini"
if not exist "%INI%" set "INI=app.ini"
if exist "%INI%" (
    for /f "usebackq eol=; tokens=1,* delims==" %%A in ("%INI%") do set "CFG_%%A=%%B"
)
set "TITLE_ED="
if defined CFG_edition_name set "TITLE_ED= %CFG_edition_name%"
title %CFG_product_name%%TITLE_ED% server - port %CFG_port%

echo ============================================================================
echo [%CFG_product_name%%TITLE_ED% ver%CFG_version%] Multi-User DB Web Server (Port: %CFG_port%)
echo Current Directory: %~dp0
echo ============================================================================

set "TARGET_PY=wbs_db_server.py"
if not exist "%TARGET_PY%" (
    echo [ERROR] wbs_db_server.py file cannot be found.
    pause
    exit /b 1
)

rem --- Python: bundled python\python.exe first, then installed Python ---
set "PY_CMD="
if exist "%~dp0python\python.exe" set PY_CMD="%~dp0python\python.exe"
if not defined PY_CMD (
    where python >nul 2>nul && set "PY_CMD=python"
)
if not defined PY_CMD (
    where py >nul 2>nul && set "PY_CMD=py -3"
)
if not defined PY_CMD (
    echo [ERROR] Python 3 was not found.
    echo Use the Windows package that includes the 'python' folder, or install Python 3 and add it to PATH.
    pause
    exit /b 1
)
echo [*] Python  : %PY_CMD%

if "%~1"=="--silent" goto RUN_SILENT
if "%~1"=="--log-date" goto RUN_STANDARD
if "%~1"=="3" goto RUN_SILENT
if "%~1"=="2" goto RUN_SILENT
if "%~1"=="1" goto RUN_STANDARD

echo.
echo Log files are always written to logs\ (server_YYYYMMDD.log, access_YYYYMMDD.log - keep days and size: conf\app.ini [log])
echo Select Console Mode
echo  [1] Console Mode (server messages also shown in this window)
echo  [2] Silent Mode  (no console messages, files only)
echo.
set "CHOICE=1"
set /p CHOICE="Enter your choice (1/2) [Default: 1]: "

if "%CHOICE%"=="2" goto RUN_SILENT
if "%CHOICE%"=="3" goto RUN_SILENT
goto RUN_STANDARD

:RUN_STANDARD
echo [*] Starting server...
%PY_CMD% "%TARGET_PY%"
goto END

:RUN_SILENT
echo [*] Starting server in silent mode - messages go to the 'logs' folder only.
echo [*] Press Ctrl+C in this window to stop the server.
%PY_CMD% "%TARGET_PY%" --silent
goto END

:END
rem keep the window open only when the server stopped with an error (port in use, certificate ...)
if errorlevel 1 pause
endlocal
