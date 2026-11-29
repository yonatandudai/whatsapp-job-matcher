@echo off
rem Launcher for the scheduled daily job scan (Windows Task Scheduler).
rem Runs the scan in --daily mode and appends all output to logs\daily.log.
rem NODE_EXE is a full path because Task Scheduler doesn't always load the
rem user's PATH. Set it to your own Node.js (find it with: where node).
set "NODE_EXE=C:\nvm4w\nodejs\node.exe"
cd /d "%~dp0"
if not exist logs mkdir logs
echo. >> logs\daily.log
echo ===== Daily run started %DATE% %TIME% ===== >> logs\daily.log
"%NODE_EXE%" backfill.js --daily >> logs\daily.log 2>&1
echo ===== Daily run finished %DATE% %TIME% (exit code %ERRORLEVEL%) ===== >> logs\daily.log
