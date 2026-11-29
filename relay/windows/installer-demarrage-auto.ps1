# Démarrage automatique du relais TPR Live sur ce PC (Windows 10 ou 11).
# Lancé par installer-demarrage-auto.bat, en administrateur. On peut le relancer sans risque.
$ErrorActionPreference = 'Stop'
$dir   = Split-Path -Parent $MyInvocation.MyCommand.Path   # ...\relay\windows
$relay = Split-Path -Parent $dir                           # ...\relay
$tache = 'TPR Live - relais Internet'
$regle = 'TPR Live relais'

function Fin([string]$message, [int]$code) {
  Write-Host ''
  Write-Host $message
  Write-Host ''
  Read-Host 'Appuyez sur Entrée pour fermer' | Out-Null
  exit $code
}

try {
  # 1) Node.js et le dossier du relais
  $node = Get-Command node -ErrorAction SilentlyContinue
  if (-not $node) { Fin "Node.js n'est pas installé sur ce PC. Installez la version « LTS » depuis https://nodejs.org (suivant, suivant...), puis relancez ce programme." 1 }
  if (-not (Test-Path "$relay\hub.js")) { Fin "hub.js est introuvable. Ce programme doit rester dans le dossier « relay\windows », avec tout le dossier « relay »." 1 }

  # 2) la dépendance « ws » (une seule fois, il faut Internet)
  if (-not (Test-Path "$relay\node_modules\ws") -and -not (Test-Path "$relay\..\server\node_modules\ws")) {
    Write-Host "Installation de la dépendance du relais (une seule fois)..."
    Push-Location $relay
    $ErrorActionPreference = 'Continue'
    & npm.cmd install --omit=dev --no-audit --no-fund
    $ErrorActionPreference = 'Stop'
    Pop-Location
    if (-not (Test-Path "$relay\node_modules\ws")) { Fin "L'installation de la dépendance a échoué. Vérifiez la connexion Internet du PC, puis relancez ce programme." 1 }
  }

  # 3) configuration, créée une seule fois avec un secret aléatoire
  $cfg = "$dir\relais.env"
  if (-not (Test-Path $cfg)) {
    $octets = New-Object byte[] 24
    $alea = [Security.Cryptography.RandomNumberGenerator]::Create()
    $alea.GetBytes($octets)
    $alea.Dispose()
    $secret = -join ($octets | ForEach-Object { $_.ToString('x2') })
    $lignes = @(
      '# Configuration du relais TPR Live. Ne partagez pas ce fichier : il contient le secret.',
      "HUB_SECRET=$secret",
      'PORT=8080',
      'HOST=0.0.0.0',
      "NODE_EXE=$($node.Source)",
      '# Serveur TURN (facultatif, voir le guide) :',
      '#TURN_HOST=',
      '#TURN_SECRET='
    )
    Set-Content -Path $cfg -Value $lignes -Encoding ASCII
  }
  $conf = @{}
  Get-Content $cfg | ForEach-Object { if ($_ -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$') { $conf[$Matches[1]] = $Matches[2] } }
  if (-not $conf.ContainsKey('HUB_SECRET') -or $conf['HUB_SECRET'].Length -lt 16) { Fin "HUB_SECRET manque ou fait moins de 16 caractères dans $cfg" 1 }
  $port = 8080
  if ($conf.ContainsKey('PORT') -and $conf['PORT'] -match '^\d{2,5}$') { $port = [int]$conf['PORT'] }

  # 4) pare-feu Windows : autoriser les connexions entrantes sur le port du relais
  Get-NetFirewallRule -DisplayName $regle -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  New-NetFirewallRule -DisplayName $regle -Direction Inbound -Protocol TCP -LocalPort $port -Action Allow -Profile Any | Out-Null

  # 5) tâche planifiée : démarre avec Windows, même si personne n'ouvre de session ; relancée en cas d'arrêt
  Stop-ScheduledTask -TaskName $tache -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $tache -Confirm:$false -ErrorAction SilentlyContinue
  $action      = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument "/c `"`"$dir\lancer-relais.cmd`"`""
  $declencheur = New-ScheduledTaskTrigger -AtStartup
  $compte      = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
  $reglages    = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -RestartCount 99 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit (New-TimeSpan -Seconds 0) -MultipleInstances IgnoreNew
  Register-ScheduledTask -TaskName $tache -Action $action -Trigger $declencheur -Principal $compte -Settings $reglages | Out-Null
  Start-ScheduledTask -TaskName $tache

  # 6) vérification
  $marche = $false
  for ($i = 0; $i -lt 12 -and -not $marche; $i++) {
    Start-Sleep -Seconds 1
    try {
      $r = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$port/healthz" -TimeoutSec 3
      if ($r.Content -match 'ok') { $marche = $true }
    } catch { }
  }
  $ip = ''
  try { $ip = (Invoke-RestMethod -Uri 'https://api.ipify.org' -TimeoutSec 5) } catch { }
  if (-not $ip) { $ip = 'VOTRE_ADRESSE_PUBLIQUE' }

  Write-Host ''
  Write-Host '=============================================================='
  if ($marche) { Write-Host " Le relais fonctionne sur ce PC (port $port) et démarrera tout seul avec Windows." }
  else { Write-Host " Le relais ne répond pas encore. Regardez le fichier : $relay\relais.log" }
  Write-Host ''
  Write-Host ' 1) Dans la fenêtre TPR Live de CE PC : onglet « Connexion », cadre « Internet (relais) »'
  Write-Host "      Adresse du relais : ws://127.0.0.1:$port"
  Write-Host "      Secret du relais  : $($conf['HUB_SECRET'])"
  Write-Host '    puis « Enregistrer » : la fenêtre affiche le CODE pour les téléphones.'
  Write-Host ''
  Write-Host ' 2) Sur les téléphones : Réglages, « Type de connexion » = Internet'
  Write-Host "      Adresse du serveur Internet : ${ip}:$port   (ou votre nom DuckDNS suivi de :$port)"
  Write-Host '      Code du serveur Internet     : celui affiché par la fenêtre du PC'
  Write-Host ''
  Write-Host " 3) Sur la box Internet : rediriger le port $port (TCP) vers ce PC (voir le guide, section 7)."
  Write-Host '=============================================================='
  Fin "Le secret est aussi dans le fichier $cfg (ne le partagez pas)." 0
} catch {
  Fin ("Une erreur est survenue : " + $_.Exception.Message) 1
}
