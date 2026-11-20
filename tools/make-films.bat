@echo off
rem Rebuilds ..\films.js from ..\assets with WebExport.java. Needs Java 11 or newer.
rem Uses %JAVA_HOME%\bin\java.exe when JAVA_HOME is set, otherwise java on the PATH.
rem No Java? Open make-films.html in a browser instead.
setlocal
cd /d "%~dp0.."

set "JAVA=java"
if defined JAVA_HOME if exist "%JAVA_HOME%\bin\java.exe" set "JAVA=%JAVA_HOME%\bin\java.exe"

"%JAVA%" -version >nul 2>&1
if errorlevel 1 (
    echo Java was not found. Install Java 11 or newer, or open tools\make-films.html in a browser.
    goto end
)

"%JAVA%" tools\WebExport.java assets films.js
if errorlevel 1 (
    echo.
    echo WebExport failed. It needs Java 11 or newer ^(java -version^). Or use tools\make-films.html.
)

:end
endlocal
if "%~1"=="" pause
