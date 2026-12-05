@echo off
rem Launcher for a scheduled one-time dashboard fill (npm run fill-dashboard).
rem Appends all output to logs\fill-dashboard.log. See run-daily.cmd for NODE_EXE.
set "NODE_EXE=C:\nvm4w\nodejs\node.exe"
rem How many days back to fill (about 40 minutes of scoring per day of posts).
set "FILL_DAYS=7"
cd /d "%~dp0"
if not exist logs mkdir logs
echo. >> logs\fill-dashboard.log
echo ===== Fill started %DATE% %TIME% ===== >> logs\fill-dashboard.log
"%NODE_EXE%" backfill.js --fill-dashboard >> logs\fill-dashboard.log 2>&1
echo ===== Fill finished %DATE% %TIME% (exit code %ERRORLEVEL%) ===== >> logs\fill-dashboard.log
