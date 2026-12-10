@echo off
cd /d "%~dp0"
rem Send the warehouse tables (no customer names/phones) to Supabase schema "warehouse" now.
rem Normally this happens by itself after each Pancake sync. If nothing changed since the last
rem build it only retries an upload that did not finish (no rebuild). Takes about 1-5 minutes.
echo Sending warehouse tables to Supabase ...
"warehouse\.venv\Scripts\python.exe" "warehouse\run.py"
echo.
echo Result (last line of the warehouse log):
powershell -NoProfile -Command "Get-Content -Encoding UTF8 'private\warehouse\logs\run-*.log' | Select-Object -Last 1"
echo.
pause
