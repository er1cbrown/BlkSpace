@echo off
title LEAVE THIS OPEN - BlkSpace
cd /d "%~1"
if not exist "package.json" (
  echo.
  echo The yard folder was not found.
  echo Show this window to a grown-up.
  pause
  exit /b 1
)
echo.
echo   LEAVE THIS WINDOW OPEN.
echo   Closing it turns the yard off.
echo.
"%~2" run dev
echo.
echo The yard stopped.
echo To turn it on again, double-click Boot BlkSpace on the desktop.
pause
