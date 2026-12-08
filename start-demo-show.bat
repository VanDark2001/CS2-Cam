@echo off
setlocal
title CS2 Demo Show

set "ROOT=%~dp0"
set "SERVER=%ROOT%server"
set "WEB=%ROOT%web"
if not defined BACKEND_PORT set "BACKEND_PORT=8091"
if not defined UPDATE_STEAM_AVATARS_ON_START set "UPDATE_STEAM_AVATARS_ON_START=true"

if exist "%ROOT%.env" (
  for /f "usebackq tokens=1,* delims==" %%A in ("%ROOT%.env") do set "%%A=%%B"
)

if not defined CS2_DATABASE set "CS2_DATABASE=%ROOT%data\csdemo.sqlite3"
set "CSDEMO_DEV_BACKEND=http://localhost:%BACKEND_PORT%"

echo ========================================
echo        CS2 Demo Show starting...
echo ========================================

if not exist "%SERVER%\pom.xml" (
  echo [ERROR] server\pom.xml not found.
  pause
  exit /b 1
)
if not exist "%WEB%\package.json" (
  echo [ERROR] web\package.json not found.
  pause
  exit /b 1
)

echo Checking backend port %BACKEND_PORT% ...
rem Keep checking briefly because an old Maven process may bind the port late.
for /l %%N in (1,1,15) do (
  for /f "usebackq tokens=*" %%P in (`powershell -NoProfile -ExecutionPolicy Bypass -Command "$c=Get-NetTCPConnection -LocalPort %BACKEND_PORT% -State Listen -ErrorAction SilentlyContinue; foreach($x in $c){$x.OwningProcess}"`) do (
    if not "%%P"=="0" (
      echo Port %BACKEND_PORT% is occupied by PID %%P. Stopping it...
      taskkill /PID %%P /T /F >nul 2>nul
    )
  )
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$c=Get-NetTCPConnection -LocalPort %BACKEND_PORT% -State Listen -ErrorAction SilentlyContinue; if(-not $c){exit 0}else{exit 1}"
  if not errorlevel 1 goto :port_free
  timeout /t 1 /nobreak >nul
)
echo [ERROR] Port %BACKEND_PORT% is still occupied. Close the process using it and retry.
pause
exit /b 1
:port_free

set "PORT_FREE="
for /l %%N in (1,1,10) do (
  if not defined PORT_FREE (
    powershell -NoProfile -ExecutionPolicy Bypass -Command "$c=Get-NetTCPConnection -LocalPort %BACKEND_PORT% -State Listen -ErrorAction SilentlyContinue; if(-not $c){exit 0}else{exit 1}"
    if not errorlevel 1 set "PORT_FREE=1"
    if not defined PORT_FREE timeout /t 1 /nobreak >nul
  )
)
if not defined PORT_FREE (
  echo [ERROR] Port %BACKEND_PORT% is still occupied. Close the process using it and retry.
  pause
  exit /b 1
)

where java >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Java is not installed or not in PATH.
  pause
  exit /b 1
)
where mvn >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Maven is not installed or not in PATH.
  pause
  exit /b 1
)
where npm >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js/npm is not installed or not in PATH.
  pause
  exit /b 1
)

where py >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Python launcher is not installed or not in PATH.
  pause
  exit /b 1
)

if not exist "%ROOT%.venv312\Scripts\python.exe" (
  echo Creating Python 3.12 virtual environment...
  py -3.12 -m venv "%ROOT%.venv312"
  if errorlevel 1 (
    echo [ERROR] Python virtual environment creation failed.
    pause
    exit /b 1
  )
)

echo Syncing Python dependencies...
"%ROOT%.venv312\Scripts\python.exe" -m pip install --disable-pip-version-check -r "%ROOT%requirements.txt"
if errorlevel 1 (
  echo [ERROR] Python dependency installation failed.
  pause
  exit /b 1
)

echo Initializing SQLite database and tables...
"%ROOT%.venv312\Scripts\python.exe" "%ROOT%init_mysql.py"
if errorlevel 1 (
  echo [ERROR] SQLite initialization failed. Check the SQLite file path and directory write permissions.
  pause
  exit /b 1
)

echo Building Go Demo parser...
pushd "%ROOT%tools\replay_positions"
go build -o replay_positions.exe .
if errorlevel 1 (
  popd
  echo [ERROR] Go parser build failed. Install Go 1.24 or newer.
  pause
  exit /b 1
)
popd

echo Syncing frontend dependencies...
pushd "%WEB%"
call npm install --no-audit --no-fund
if errorlevel 1 (
  popd
  echo [ERROR] npm install failed.
  pause
  exit /b 1
)
popd

echo Building backend with latest code...
pushd "%SERVER%"
call mvn -q -DskipTests package
if errorlevel 1 (
  popd
  echo [ERROR] Backend build failed.
  pause
  exit /b 1
)
popd

echo Building frontend with latest code...
pushd "%WEB%"
call npm run build
if errorlevel 1 (
  popd
  echo [ERROR] Frontend build failed.
  pause
  exit /b 1
)
popd

echo Starting Spring Boot backend on http://localhost:%BACKEND_PORT% ...
start "CS2 Demo Show - Backend" /D "%SERVER%" cmd /k mvn spring-boot:run -Dspring-boot.run.arguments=--server.port=%BACKEND_PORT%

echo Starting Vue frontend on http://localhost:5173 ...
start "CS2 Demo Show - Frontend" /D "%WEB%" cmd /k npm run dev

if /I "%UPDATE_STEAM_AVATARS_ON_START%"=="true" (
  echo Updating Steam avatar cache in background...
  start "CS2 Demo Show - Avatars" /min "%ROOT%.venv312\Scripts\python.exe" "%ROOT%steam_avatar_scraper.py"
) else (
  echo Steam avatar startup refresh is disabled.
)

timeout /t 5 /nobreak >nul
start "" "http://localhost:5173"

echo.
echo Services started. Close the two terminal windows to stop them.
echo Frontend: http://localhost:5173
echo Backend:  http://localhost:%BACKEND_PORT%
echo.
pause




