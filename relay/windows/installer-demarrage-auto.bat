@echo off
rem Installe le demarrage automatique du relais TPR Live sur ce PC. A lancer en administrateur.
net session >nul 2>&1
if errorlevel 1 (
  echo.
  echo Ce programme doit etre lance en administrateur.
  echo Fermez cette fenetre, puis : clic droit sur installer-demarrage-auto.bat
  echo et choisissez "Executer en tant qu'administrateur".
  echo.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0installer-demarrage-auto.ps1"
