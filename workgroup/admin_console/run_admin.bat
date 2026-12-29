@echo off
rem ============================================================================
rem IOSTAR-PM Workgroup server admin - choose how to run
rem   run_admin.bat            : menu
rem   run_admin.bat 1|2|3      : run that choice directly
rem   run_admin.bat cli <cmd>  : command-line admin (e.g. run_admin.bat cli status)
rem ============================================================================
chcp 65001 > nul
setlocal
cd /d "%~dp0"
set "PYTHONUTF8=1"
rem bundled Python of the Windows package first (..\python\python.exe), then the installed one - also for commands typed in option 3
if exist "%~dp0..\python\python.exe" set "PATH=%~dp0..\python;%PATH%"
where python >nul 2>nul || (
    echo [ERROR] Python 3 was not found. Use the Windows package that includes the 'python' folder, or install Python 3.
    pause
    exit /b 1
)

set "CHOICE=%~1"
if /i "%CHOICE%"=="cli" goto CLI_ARGS
if not "%CHOICE%"=="" goto RUN

echo ============================================================
echo  IOSTAR-PM Workgroup Server Admin
echo ============================================================
echo  1. Server only (same as run_server.bat, console window)
echo  2. Admin screen (Streamlit, opens http://localhost:8501)
echo  3. Command-line admin (status / start / stop / users / backup ...)
echo ============================================================
set /p "CHOICE=Select 1-3: "

:RUN
if "%CHOICE%"=="1" (
    call "..\run_server.bat"
    exit /b %ERRORLEVEL%
)
if "%CHOICE%"=="2" (
    python -c "import streamlit" 2>nul || (
        echo [INFO] Streamlit is not installed. Run once:  python -m pip install -r requirements.txt
        goto END
    )
    python -m streamlit run app.py
    goto END
)
if "%CHOICE%"=="3" (
    python admin_cli.py --help
    echo.
    echo Type commands like:  python admin_cli.py status
    cmd /k
    goto END
)
echo Unknown choice: %CHOICE%
goto END

:CLI_ARGS
shift
python admin_cli.py %1 %2 %3 %4 %5 %6 %7 %8 %9
exit /b %ERRORLEVEL%

:END
pause
