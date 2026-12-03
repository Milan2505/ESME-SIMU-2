# Lancement de nuit de l'équipe /diagnostic (.claude/skills/diagnostic, agents .claude/agents/diagnostic-*.md).
# Lancé par la tâche planifiée « ESME diagnostic de nuit » (tools/diagnostic-nuit-installer.ps1), chaque nuit à 3 h.
#   powershell -File tools/diagnostic-nuit.ps1          lance la séance (Claude Code sans fenêtre, -p)
#   powershell -File tools/diagnostic-nuit.ps1 -Essai   vérifie tout (Claude Code trouvé, copie de main propre) sans lancer
# Claude Code tourne dans la copie de travail de main (../ESME-SIMU-2-chantiers/fusion : skill et règles de
# .claude/settings.json à jour, dont l'interdiction de git merge / git push : seule voie de fusion, npm run fusion, après
# un check:full vert). Sortie complète dans test-results/diagnostic-nuit/<date>.log de cette copie (ignoré par git).
param([switch]$Essai)
$ErrorActionPreference = 'Stop'

$depot = Split-Path -Parent $PSScriptRoot
$chantiers = Join-Path (Split-Path -Parent $depot) 'ESME-SIMU-2-chantiers'
if ((Split-Path -Leaf $depot) -ne 'ESME-SIMU-2') { $chantiers = Split-Path -Parent $depot }
$main = Join-Path $chantiers 'fusion'

# Claude Code : celui du PATH, sinon le plus récent de l'extension VS Code (le dossier change à chaque mise à jour)
function Find-Claude {
    $commande = Get-Command claude -ErrorAction SilentlyContinue
    if ($commande) { return $commande.Source }
    $extensions = Join-Path $env:USERPROFILE '.vscode\extensions'
    $trouves = Get-ChildItem $extensions -Directory -Filter 'anthropic.claude-code-*' -ErrorAction SilentlyContinue |
        ForEach-Object { Join-Path $_.FullName 'resources\native-binary\claude.exe' } | Where-Object { Test-Path $_ } |
        Sort-Object { [version]((Split-Path -Leaf (Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $_)))) -replace '^anthropic\.claude-code-([\d.]+).*$', '$1') } -Descending
    return $trouves | Select-Object -First 1
}

$claude = Find-Claude
if (-not $claude) { throw 'Claude Code introuvable (ni dans le PATH, ni dans les extensions VS Code)' }
if (-not (Test-Path (Join-Path $main '.claude\skills\diagnostic\SKILL.md'))) { throw "Copie de main sans le skill diagnostic : $main" }
$sale = git -C $main status --porcelain
if ($sale) { throw "Copie de main modifiée ($main) : la fusion serait refusée" }

# Outils permis sans question (aucune personne pour répondre la nuit) ; les interdictions de .claude/settings.json
# (git merge, git push, update-ref, branch -f main, écriture dans .git/) l'emportent toujours
$outils = @(
    'Read', 'Glob', 'Grep', 'Edit', 'Write', 'Agent', 'Skill',
    'Bash(npm run:*)', 'Bash(npm ci:*)', 'Bash(npm test:*)', 'Bash(npx playwright:*)', 'Bash(node:*)', 'Bash(sh tools/version.sh)',
    'Bash(git worktree:*)', 'Bash(git status:*)', 'Bash(git log:*)', 'Bash(git diff:*)', 'Bash(git show:*)',
    'Bash(git rev-parse:*)', 'Bash(git add:*)', 'Bash(git commit:*)', 'Bash(git switch:*)', 'Bash(git checkout:*)',
    'Bash(git cherry-pick:*)', 'Bash(git rebase:*)', 'Bash(git revert:*)', 'Bash(git fetch:*)', 'Bash(git branch:*)',
    'Bash(ls:*)', 'Bash(cat:*)', 'Bash(head:*)', 'Bash(tail:*)', 'Bash(grep:*)', 'Bash(mkdir:*)', 'Bash(rmdir:*)', 'Bash(test:*)'
)
$jour = Get-Date -Format 'yyyy-MM-dd'
$journal = Join-Path $main "test-results\diagnostic-nuit\$jour.log"
$arguments = @('-p', '/diagnostic nuit', '--permission-mode', 'acceptEdits', '--allowedTools') + $outils

if ($Essai) {
    Write-Output "Claude Code : $claude ($(& $claude --version))"
    Write-Output "Copie de main : $main (propre)"
    Write-Output "Journal : $journal"
    Write-Output "Commande : claude $($arguments[0..3] -join ' ') --allowedTools ($($outils.Count) règles)"
    exit 0
}

New-Item -ItemType Directory -Force (Split-Path -Parent $journal) | Out-Null
Push-Location $main
try {
    "[$(Get-Date -Format s)] début de la séance de nuit ($claude)" | Out-File -FilePath $journal -Encoding utf8 -Append
    & $claude @arguments 2>&1 | Out-File -FilePath $journal -Encoding utf8 -Append
    "[$(Get-Date -Format s)] fin (code $LASTEXITCODE)" | Out-File -FilePath $journal -Encoding utf8 -Append
} finally {
    Pop-Location
}
