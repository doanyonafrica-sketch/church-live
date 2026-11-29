@echo off
rem Lance le relais TPR Live et le relance s'il s'arrete.
rem Utilise par la tache planifiee (installer-demarrage-auto.bat). Les reglages sont dans windows\relais.env.
setlocal
cd /d "%~dp0.."
if not exist "%~dp0relais.env" (
  echo Fichier windows\relais.env introuvable : lancez d'abord installer-demarrage-auto.bat
  exit /b 1
)
for /f "usebackq eol=# tokens=1,* delims==" %%a in ("%~dp0relais.env") do set "%%a=%%b"
if not defined NODE_EXE set "NODE_EXE=node"
:boucle
rem le journal relais.log est limite a 5 Mo
if exist relais.log for %%f in (relais.log) do if %%~zf gtr 5000000 move /y relais.log relais.ancien.log >nul
echo [%date% %time%] demarrage du relais>>relais.log
"%NODE_EXE%" hub.js >>relais.log 2>&1
echo [%date% %time%] le relais s'est arrete, nouvel essai dans 5 secondes>>relais.log
ping -n 6 127.0.0.1 >nul
goto boucle
