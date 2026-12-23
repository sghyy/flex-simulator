@echo off
setlocal
for /f "usebackq tokens=*" %%i in (`"%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "vs=%%i"
if not defined vs exit /b 1
call "%vs%\VC\Auxiliary\Build\vcvars64.bat" || exit /b 1
cl /nologo /utf-8 /MT /O2 /EHsc /W4 /LD "%~dp0installer_guard.cpp" /link msi.lib user32.lib /out:FlexGuard.dll
if errorlevel 1 exit /b 1
if "%1"=="test" cl /nologo /MT /O2 /W4 /LD "%~dp0test_guard.cpp" /link msi.lib /out:EmitErrors.dll
