@echo off
setlocal
cd /d "%~dp0"
set "VSTOOLS=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
if not exist "%VSTOOLS%" exit /b 1
for /f "usebackq tokens=*" %%i in (`"%VSTOOLS%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VSROOT=%%i"
if not defined VSROOT exit /b 1
call "%VSROOT%\Common7\Tools\VsDevCmd.bat" -arch=x64 -host_arch=x64 -no_logo
if errorlevel 1 exit /b 1
if not exist bin mkdir bin
cl /nologo /std:c++20 /EHsc /O2 /MT /W4 /permissive- /Fo:bin\capture.obj /Fe:bin\lavender-window.exe capture.cpp /link windowsapp.lib d3d11.lib user32.lib
exit /b %errorlevel%
