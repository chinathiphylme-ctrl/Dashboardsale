@echo off
rem Open Jupyter Lab for the Hylme analysis notebooks (ASCII only: cmd misreads UTF-8 Thai in .bat files)
cd /d "%~dp0"
if not exist "%~dp0warehouse\.venv\Scripts\jupyter.exe" (
  echo [ERROR] Jupyter is not installed. Run:
  echo   warehouse\.venv\Scripts\pip install -r warehouse\requirements-analysis.txt
  pause
  exit /b 1
)
if not exist "%~dp0private\analysis" mkdir "%~dp0private\analysis"
echo Opening Jupyter in your browser. Close this window to stop Jupyter.
echo Weekly CRM report (with results): private\analysis\crm_weekly_*.ipynb
echo Template (no results):           analysis\2026-12-crm-weekly\crm_weekly.ipynb
"%~dp0warehouse\.venv\Scripts\jupyter.exe" lab --notebook-dir="%~dp0."
pause
