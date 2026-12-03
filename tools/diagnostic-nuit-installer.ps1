# Tâche planifiée Windows « ESME diagnostic de nuit » : tools/diagnostic-nuit.ps1 chaque nuit (3 h par défaut), poste
# réveillé pour l'occasion, rattrapée au réveil si le poste était éteint, 6 h au plus. Tourne sous la session de
# l'utilisateur (ouverte : pas de mot de passe enregistré).
#   powershell -File tools/diagnostic-nuit-installer.ps1               installe (ou remplace) la tâche
#   powershell -File tools/diagnostic-nuit-installer.ps1 -Heure 02:30  autre heure
#   powershell -File tools/diagnostic-nuit-installer.ps1 -Retirer      retire la tâche
param([string]$Heure = '03:00', [switch]$Retirer)
$ErrorActionPreference = 'Stop'
$nom = 'ESME diagnostic de nuit'

if ($Retirer) {
    Unregister-ScheduledTask -TaskName $nom -Confirm:$false -ErrorAction SilentlyContinue
    Write-Output "Tâche « $nom » retirée"
    exit 0
}

# (script lancé depuis la copie de main : ../ESME-SIMU-2-chantiers/fusion/tools/diagnostic-nuit.ps1, à jour à chaque fusion)
$depot = Split-Path -Parent $PSScriptRoot
$chantiers = if ((Split-Path -Leaf $depot) -eq 'ESME-SIMU-2') { Join-Path (Split-Path -Parent $depot) 'ESME-SIMU-2-chantiers' } else { Split-Path -Parent $depot }
$script = Join-Path $chantiers 'fusion\tools\diagnostic-nuit.ps1'
if (-not (Test-Path $script)) { throw "Introuvable : $script (copie de main : ../ESME-SIMU-2-chantiers/fusion)" }

$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`""
$declencheur = New-ScheduledTaskTrigger -Daily -At $Heure
$reglages = New-ScheduledTaskSettingsSet -WakeToRun -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 6) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries:$false
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $nom -Action $action -Trigger $declencheur -Settings $reglages -Principal $principal `
    -Description 'Équipe /diagnostic du simulateur ESME (Claude Code) : relevé des anomalies, enquêtes, corrections vérifiées, fusion par le verrou (npm run fusion), compte rendu dans docs/diagnostic/' -Force | Out-Null
$tache = Get-ScheduledTask -TaskName $nom
Write-Output "Tâche « $nom » : $($tache.State), chaque jour à $Heure -> $script"
