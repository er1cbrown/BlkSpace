@echo off
title Boot BlkSpace
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Boot-BlkSpace.ps1"
if errorlevel 1 (
  echo.
  echo Something went wrong. Leave this window open and show it to a grown-up.
  pause
)
