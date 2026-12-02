// Playwright, globalSetup (processus principal du lancement, avant les workers et les navigateurs) :
//  1. Priorité basse (01/12/2026, PC utilisable pendant les tests) : le processus principal passe sous la priorité
//     normale ; sous Windows, un processus créé par un processus de priorité « inférieure à la normale » en hérite
//     (CreateProcess) : workers, Chromium, WebKit et tous leurs sous-processus. Le poste reste réactif, les tests prennent
//     le temps processeur laissé libre. Ailleurs (Linux, macOS) : nice 10, hérité de même.
//  2. Pas de mise en veille du poste pendant les tests. Sous Windows, la veille moderne (événement Kernel-Power 506) fige
//     Chromium au bout de quelques minutes d'inactivité : l'initiation complète (~15 min) restait bloquée jusqu'au réveil
//     et échouait (20/11/2026). Un processus PowerShell appelle SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED |
//     ES_DISPLAY_REQUIRED) et s'arrête avec les tests : aucun réglage du poste n'est modifié. Ailleurs que sous Windows :
//     sans effet.
import { spawn } from 'node:child_process';
import { constants, setPriority } from 'node:os';

export default function keepAwake() {
    try {
        setPriority(constants.priority.PRIORITY_BELOW_NORMAL);
    } catch { /* priorité refusée : les tests tournent quand même, à priorité normale */ }
    if (process.platform !== 'win32') return undefined;
    const script = [
        'Add-Type -Name Veille -Namespace Essais -MemberDefinition \'[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);\'',
        '[Essais.Veille]::SetThreadExecutionState([uint32]"0x80000003") | Out-Null',
        `Wait-Process -Id ${process.pid} -ErrorAction SilentlyContinue`,
    ].join('; ');
    let child = null;
    try {
        child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { stdio: 'ignore', windowsHide: true });
        child.on('error', () => { /* PowerShell absent : les tests tournent quand même */ });
    } catch { /* idem */ }
    return () => { try { child?.kill(); } catch { /* déjà arrêté */ } };
}
