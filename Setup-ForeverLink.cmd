@echo off
setlocal EnableExtensions DisableDelayedExpansion
pushd "%~dp0" || exit /b 1
set "FLK_NODE="
set "FLK_DRY_RUN="
for %%A in (%*) do if /I "%%~A"=="--dry-run" set "FLK_DRY_RUN=1"

call :find_node
if not defined FLK_NODE if not defined FLK_DRY_RUN (
    call :offer_install "Node.js 22.12 or newer" OpenJS.NodeJS.LTS
    call :find_node
)
if not defined FLK_NODE (
    echo Download the Windows installer from https://nodejs.org/en/download/
    echo After installing, reopen Setup-ForeverLink.cmd.
    goto failed
)

for %%N in ("%FLK_NODE%") do set "PATH=%%~dpN;%PATH%"
call :check_python
if errorlevel 1 if not defined FLK_DRY_RUN (
    call :offer_install "Python 3.10 or newer" Python.Python.3.13
)
call :check_python
if errorlevel 1 (
    echo Download a Windows installer from https://www.python.org/downloads/windows/
    echo Enable the option to add Python to PATH, then reopen Setup-ForeverLink.cmd.
    goto failed
)

if not defined FLK_DRY_RUN (
    "%FLK_NODE%" --input-type=module -e "import {hasDependencies} from './server/setup.mjs'; process.exit(hasDependencies() ? 0 : 1)"
    if errorlevel 1 (
        echo Installing ForeverLink dependencies...
        for %%N in ("%FLK_NODE%") do call "%%~dpNnpm.cmd" ci --omit=dev >nul 2>&1
        if errorlevel 1 (
            echo Could not install dependencies. Check that Node includes npm and you are online.
            goto failed
        )
    )
)
"%FLK_NODE%" server\setup.mjs %*
if errorlevel 1 goto failed
popd
if "%~1"=="" pause
exit /b 0

:failed
popd
if "%~1"=="" pause
exit /b 1

:find_node
for /f "delims=" %%N in ('"%SystemRoot%\System32\where.exe" node.exe 2^>nul') do (
    set "FLK_NODE_CANDIDATE=%%N"
    call :try_node
)
if defined FLK_NODE exit /b 0
set "FLK_NODE_CANDIDATE=%ProgramFiles%\nodejs\node.exe"
call :try_node
set "FLK_NODE_CANDIDATE=%ProgramFiles(x86)%\nodejs\node.exe"
call :try_node
exit /b 0

:try_node
if defined FLK_NODE exit /b 0
if not exist "%FLK_NODE_CANDIDATE%" exit /b 1
"%FLK_NODE_CANDIDATE%" -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22 || (a===22 && b>=12) ? 0 : 1)" >nul 2>&1
if errorlevel 1 exit /b 1
set "FLK_NODE=%FLK_NODE_CANDIDATE%"
exit /b 0

:check_python
"%FLK_NODE%" --input-type=module -e "import {findPython} from './server/setup.mjs'; process.exit(findPython() ? 0 : 1)"
exit /b %errorlevel%

:offer_install
echo %~1 is required.
if not exist "%LOCALAPPDATA%\Microsoft\WindowsApps\winget.exe" exit /b 1
"%SystemRoot%\System32\choice.exe" /C YN /N /M "Install %~1 with Windows Package Manager? [Y/N] "
if errorlevel 2 exit /b 1
if not errorlevel 1 exit /b 1
"%LOCALAPPDATA%\Microsoft\WindowsApps\winget.exe" install --id %~2 --exact --source winget
exit /b %errorlevel%
