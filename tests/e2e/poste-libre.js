// Poste libre pour une mesure de durées d'image (05/12/2026, tests/e2e/images-vol.spec.js) : les images « hors image »
// (fil principal inactif, processus graphique occupé) des mesures du 04/12/2026 venaient d'un autre banc de rendu lancé
// sur le même poste (tools/nuages/banc.mjs d'une autre copie, carte graphique pleine). Une mesure faite pendant qu'un
// autre simulateur tourne ne dit rien du jeu : le banc attend que le poste soit libre avant de mesurer, et déclare la
// mesure non valable si un autre banc a tourné pendant (au lieu de juger le jeu sur des images que le poste a ralenties).
// Le seuil des images n'est jamais touché : seule la validité de la mesure est vérifiée.
// Autres bancs reconnus (ligne de commande des processus, sauf ceux de ce lancement Playwright) : lanceurs Playwright,
// bancs de rendu de tools/ (nuages, mesure-*, scintillement, stabilité, captures, diagnostic, sonde) et navigateurs
// pilotés par Playwright (dossier ms-playwright). Un banc ou un lanceur n'est compté qu'avec un navigateur parmi ses
// descendants (05/12/2026) : un banc qui attend le verrou commun de la carte graphique (tools/verrou-gpu.mjs, tenu par la
// mesure) ne la charge pas ; compté, il bloquait la mesure 30 min puis la rendait non valable. Interpréteurs de commandes (bash, sh, cmd, PowerShell) jamais comptés :
// une commande qui ne fait que nommer un banc (grep, lecture d'un journal) ne charge pas le poste, et un banc lancé par
// un interpréteur se voit par son propre processus (node, navigateur). Windows (PowerShell, Get-CimInstance) ; ailleurs : ps.
import { execFileSync } from 'node:child_process';

const SHELLS = new Set(['bash', 'sh', 'dash', 'zsh', 'cmd', 'powershell', 'pwsh']);
// (programme lancé : premier mot de la ligne de commande, entre guillemets ou non, sans dossier ni .exe)
const program = (cmd) => (cmd.match(/^\s*"([^"]*)"|^\s*(\S+)/)?.slice(1).find(Boolean) ?? '').split(/[\\/]/).pop().replace(/\.exe$/i, '').toLowerCase();
const isShell = (cmd) => SHELLS.has(program(cmd));
const BENCH = /tools[\\/](nuages[\\/]banc|mesure-[\w-]+|scintillement|stabilite|captures|diagnostic|sonde-[\w-]+|hud-f15|cabine-transparents)\.mjs|@playwright[\\/]test[\\/]cli\.js|playwright[\\/]cli\.js|ms-playwright[\\/]/i;

// Processus : [{ pid, ppid, cmd }]
function processes() {
    if (process.platform === 'win32') {
        const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
            'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)`t$($_.ParentProcessId)`t$($_.CommandLine)" }'],
        { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
        return out.split(/\r?\n/).filter(Boolean).map((l) => {
            const [pid, ppid, ...cmd] = l.split('\t');
            return { pid: Number(pid), ppid: Number(ppid), cmd: cmd.join('\t') };
        });
    }
    const out = execFileSync('ps', ['-eo', 'pid=,ppid=,args='], { encoding: 'utf8' });
    return out.split('\n').filter(Boolean).map((l) => {
        const m = l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/);
        return m ? { pid: Number(m[1]), ppid: Number(m[2]), cmd: m[3] } : null;
    }).filter(Boolean);
}

// Autres bancs en cours (lignes de commande abrégées) : tout processus reconnu (BENCH) qui n'est ni un ancêtre de ce
// processus (lanceur Playwright de ce lancement) ni un descendant de son lanceur (ce worker, ses navigateurs)
export function otherBenches() {
    let list;
    try { list = processes(); } catch { return []; }   // (liste des processus impossible : rien à dire)
    return benchesAmong(list, process.pid);
}

// Même chose sur une liste de processus donnée [{ pid, ppid, cmd }], vue du processus self (pur : tests/poste-libre.test.js)
export function benchesAmong(list, self) {
    const byPid = new Map(list.map((p) => [p.pid, p]));
    const ancestors = new Set();
    for (let pid = self; pid && byPid.has(pid) && !ancestors.has(pid); pid = byPid.get(pid).ppid) ancestors.add(pid);
    // (les nôtres : ancêtres et descendants du lanceur Playwright de ce lancement, ou de ce processus à défaut)
    const roots = [...ancestors].filter((pid) => /playwright/i.test(byPid.get(pid).cmd));
    const ours = new Set([...ancestors]);
    const stack = [...roots, self];   // (descendants de ce processus compris : ses navigateurs)
    while (stack.length) {
        const pid = stack.pop();
        for (const p of list) if (p.ppid === pid && !ours.has(p.pid)) { ours.add(p.pid); stack.push(p.pid); }
    }
    const browser = (p) => /ms-playwright/i.test(p.cmd);
    // (un banc sans navigateur ne charge pas la carte graphique : en attente du verrou commun tools/verrou-gpu.mjs, ou pas
    // encore lancé ; compté seulement s'il a un navigateur parmi ses descendants)
    const children = new Map();
    for (const p of list) children.set(p.ppid, [...(children.get(p.ppid) ?? []), p]);
    const seen = new Set();
    const hasBrowser = (pid) => (children.get(pid) ?? []).some((c) => !seen.has(c.pid) && (seen.add(c.pid), browser(c) || hasBrowser(c.pid)));
    return list.filter((p) => !ours.has(p.pid) && !isShell(p.cmd) && BENCH.test(p.cmd))
        // (un navigateur d'un autre banc compte une fois : son processus principal, sans --type=)
        .filter((p) => !browser(p) || !/--type=/.test(p.cmd))
        .filter((p) => { seen.clear(); return browser(p) || hasBrowser(p.pid); })
        .map((p) => `${p.pid} ${p.cmd.replace(/\s+/g, ' ').slice(0, 160)}`);
}

// Attend que le poste soit libre (aucun autre banc), au plus `maxMs` ; rend la liste des bancs encore là (vide : libre)
export async function waitFreeStation({ maxMs = 30 * 60_000, everyMs = 30_000, log = () => {} } = {}) {
    const end = Date.now() + maxMs;
    let others = otherBenches();
    while (others.length && Date.now() < end) {
        log(`poste partagé, mesure en attente : ${others.join(' | ')}`);
        await new Promise((resolve) => setTimeout(resolve, everyMs));
        others = otherBenches();
    }
    return others;
}
