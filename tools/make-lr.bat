@echo off
rem Rebuilds ..\lr.js from ..\LR with LrExport.java. Needs Java 11 or newer.
rem Uses %JAVA_HOME%\bin\java.exe when JAVA_HOME is set, otherwise java on the PATH.
rem No Java? Open make-lr.html in a browser instead.
setlocal
cd /d "%~dp0.."

set "JAVA=java"
if defined JAVA_HOME if exist "%JAVA_HOME%\bin\java.exe" set "JAVA=%JAVA_HOME%\bin\java.exe"

"%JAVA%" -version >nul 2>&1
if errorlevel 1 (
    echo Java was not found. Install Java 11 or newer, or open tools\make-lr.html in a browser.
    goto end
)

"%JAVA%" tools\LrExport.java LR lr.js
if errorlevel 1 (
    echo.
    echo LrExport failed. It needs Java 11 or newer ^(java -version^). Or use tools\make-lr.html.
)

:end
endlocal
if "%~1"=="" pause
