# Supprime le démarrage automatique du relais TPR Live (la configuration relais.env est conservée).
$ErrorActionPreference = 'Stop'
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
  Stop-ScheduledTask -TaskName $tache -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $tache -Confirm:$false -ErrorAction SilentlyContinue
  Get-NetFirewallRule -DisplayName $regle -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  Fin "Le démarrage automatique du relais est supprimé, et la règle du pare-feu aussi. Le relais ne démarrera plus avec Windows." 0
} catch {
  Fin ("Une erreur est survenue : " + $_.Exception.Message) 1
}
