@echo off
chcp 65001 >nul
title Bogus Chess — Server
echo ============================================
echo    BOGUS CHESS - SHAXMAT PLATFORMASI
echo ============================================
echo.

set PY=
where python >nul 2>nul && (
  python --version >nul 2>nul && set PY=python
)
if not defined PY if exist "%LOCALAPPDATA%\Python\pythoncore-3.13-64\python.exe" set PY="%LOCALAPPDATA%\Python\pythoncore-3.13-64\python.exe"
if not defined PY if exist "%LOCALAPPDATA%\Python\pythoncore-3.14-64\python.exe" set PY="%LOCALAPPDATA%\Python\pythoncore-3.14-64\python.exe"
if not defined PY if exist "%LOCALAPPDATA%\Python\bin\python.exe" set PY="%LOCALAPPDATA%\Python\bin\python.exe"

if not defined PY (
  echo XATOLIK: Python 3 topilmadi!
  pause
  exit /b 1
)

echo Server manzili: http://127.0.0.1:8080
start "" "http://127.0.0.1:8080"
%PY% "%~dp0server.py"
pause
