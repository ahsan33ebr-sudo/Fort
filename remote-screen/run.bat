@echo off
REM اجرا روی ویندوز. اگر Python نصب نیست: https://www.python.org/downloads/
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 bridge.py %*
) else (
  python bridge.py %*
)
pause
