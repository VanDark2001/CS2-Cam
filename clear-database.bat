@echo off
setlocal
cd /d "%~dp0"

echo This will permanently clear all CS2 Demo Show business data.
echo Table structures will be kept.
choice /c YN /n /m "Continue? [Y/N] "
if errorlevel 2 exit /b 0

if exist ".venv312\Scripts\python.exe" (
  ".venv312\Scripts\python.exe" clear_database.py --yes
) else (
  python clear_database.py --yes
)

if errorlevel 1 (
  echo Database clear failed.
  exit /b 1
)
echo Database cleared successfully.
pause
