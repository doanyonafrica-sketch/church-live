@echo off
rem Supprime le demarrage automatique du relais TPR Live (la configuration relais.env est conservee). A lancer en administrateur.
net session >nul 2>&1
if errorlevel 1 (
  echo.
  echo Ce programme doit etre lance en administrateur.
  echo Fermez cette fenetre, puis : clic droit sur supprimer-demarrage-auto.bat
  echo et choisissez "Executer en tant qu'administrateur".
  echo.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0supprimer-demarrage-auto.ps1"
