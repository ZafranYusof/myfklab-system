@echo off
REM One-click local demo: server in one window, live DB watcher in another.
REM Run this from the project root on any Windows machine with Python installed.
cd /d "%~dp0"
where python >nul 2>nul
if errorlevel 1 (
  echo Python not found. Install Python 3 from python.org and tick "Add to PATH".
  pause
  exit /b 1
)
echo Starting MyFKLab on http://127.0.0.1:8765 ...
start "MyFKLab server" cmd /k "python server.py"
ping -n 3 127.0.0.1 >nul
echo Opening the live database watcher in a second window ...
start "MyFKLab DB watcher" cmd /k "python scripts\watch_db.py --interval 0.5"
ping -n 2 127.0.0.1 >nul
start "" http://127.0.0.1:8765
echo.
echo Both windows are running. Close them to stop the demo.
