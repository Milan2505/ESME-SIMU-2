// Verrou commun de mesure de la carte graphique (05/12/2026). Une mesure de durées d'image faite pendant qu'un autre banc
// charge la carte graphique ne dit rien du jeu (images longues relevées sur Ville et Mer pendant tools/nuages/banc.mjs
// d'une autre copie) : chaque banc de mesure sur carte graphique prend ce verrou avant de lancer son navigateur, et le
// rend à la fin. Un seul banc mesure à la fois, quelle que soit la copie de travail.
//
//   import { prendreVerrouGpu } from './verrou-gpu.mjs';
//   const rendre = await prendreVerrouGpu({ nom: 'mesure-vol', attenteMax: 60 * 60_000 });
//   try { ... } finally { rendre(); }
//
// Fichier : <dossier .git commun>/esme-verrou-gpu.json (git rev-parse --git-common-dir), comme les relevés de
// tools/verrou.mjs (esme-verifications) : hors de toute copie de travail (jamais versionné, jamais effacé par un
// git clean ou un changement de branche), le même pour toutes les copies git worktree du dépôt (tous les chantiers), et
// pas dans un dossier temporaire que le système peut vider pendant qu'il est tenu. Hors d'un dépôt git : dossier
// temporaire du système. Variable ESME_VERROU_GPU_FICHIER : autre fichier (tests).
// Contenu : pid, copie, commande, nom, heure, démarrage du processus et de la machine, jeton.
//
// Prise atomique : création exclusive (drapeau 'wx'). Verrou d'un processus mort repris à chaque tentative : pid absent,
// pid réutilisé par un autre processus (heure de démarrage différente), ou machine redémarrée depuis (heure de démarrage de
// la machine différente). Reprise elle-même exclusive (fichier .reprise créé en 'wx'), pour que deux bancs qui trouvent
// le même verrou mort ne le prennent pas tous les deux.
// Attente : nouvelle tentative toutes les 5 s, message qui nomme le tenant (pid, copie, commande, depuis quand) à la
// première attente puis toutes les minutes ; au-delà de attenteMax (60 min par défaut), erreur qui le nomme.
// Rendu : rendre() ; sinon à la sortie du processus, y compris sur erreur non rattrapée, Ctrl+C (SIGINT), SIGTERM et
// SIGHUP. Un processus tué sans préavis (gestionnaire des tâches) laisse le fichier : il est repris comme verrou mort.
// Processus enfants (Playwright : workers lancés par le lanceur qui a pris le verrou dans globalSetup ; série de mesures
// qui lance une mesure par processus) : variable ESME_VERROU_GPU (jeton du tenant), héritée ; un enfant qui la porte et
// trouve le verrou tenu par ce jeton, tenant vivant, ne l'attend pas (rendre() ne fait alors rien).
// Pur Node, sans dépendance.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir, uptime } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';

const ENV_JETON = 'ESME_VERROU_GPU';
const ESSAI_MS = 5_000;
const MESSAGE_MS = 60_000;
const REPRISE_MORTE_MS = 30_000;   // (fichier de reprise plus vieux : son auteur est mort pendant la reprise)
const ECART_MS = 5_000;            // (tolérance sur les heures de démarrage)
const ILLISIBLE_MS = 10_000;       // (fichier illisible plus vieux : abandonné à moitié écrit)

// Fichier du verrou (voir l'en-tête)
export function fichierVerrouGpu(cwd = process.cwd()) {
    if (process.env.ESME_VERROU_GPU_FICHIER) return resolve(process.env.ESME_VERROU_GPU_FICHIER);
    try {
        const common = execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).trim();
        return join(isAbsolute(common) ? common : resolve(cwd, common), 'esme-verrou-gpu.json');
    } catch {
        return join(tmpdir(), 'esme-verrou-gpu.json');
    }
}

// Démarrage de la machine (ms depuis 1970)
const demarrageMachine = () => Date.now() - uptime() * 1000;
// Démarrage de ce processus
const demarrageProcessus = () => Date.now() - process.uptime() * 1000;

// Heure de démarrage d'un autre processus (ms), ou null si inconnue
function demarrageDe(pid) {
    try {
        if (process.platform === 'win32') {
            const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
                `$p = Get-Process -Id ${Number(pid)} -ErrorAction SilentlyContinue; if ($p -and $p.StartTime) { [DateTimeOffset]::new($p.StartTime).ToUnixTimeMilliseconds() }`],
            { encoding: 'utf8', windowsHide: true, timeout: 15_000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
            return /^\d+$/.test(out) ? Number(out) : null;
        }
        if (process.platform === 'linux') {
            // (22e champ de /proc/<pid>/stat : démarrage en tops d'horloge depuis le démarrage de la machine ; 100 par s)
            const stat = readFileSync(`/proc/${Number(pid)}/stat`, 'utf8');
            const ticks = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19]);
            return Number.isFinite(ticks) ? demarrageMachine() + ticks * 10 : null;
        }
        const out = execFileSync('ps', ['-o', 'lstart=', '-p', String(Number(pid))], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
        const t = Date.parse(out);
        return Number.isFinite(t) ? t : null;
    } catch {
        return null;
    }
}

// Processus encore là ? (EPERM : il existe, appartient à un autre utilisateur)
function pidVivant(pid) {
    if (!Number.isInteger(pid) || pid <= 0) return false;
    try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

// Le tenant décrit par `info` est-il mort ? -> raison (texte) ou null s'il vit
export function tenantMort(info) {
    if (!info || typeof info !== 'object') return 'fichier illisible';
    if (info.machine && info.machine !== hostname()) return null;   // (autre poste : jamais jugé d'ici)
    if (Number.isFinite(info.demarrageMachine) && Math.abs(info.demarrageMachine - demarrageMachine()) > 60_000) return 'machine redémarrée depuis';
    if (!pidVivant(info.pid)) return `processus ${info.pid} terminé`;
    if (info.pid === process.pid) return null;
    if (Number.isFinite(info.demarrage)) {
        const t = demarrageDe(info.pid);
        if (t !== null && Math.abs(t - info.demarrage) > ECART_MS) return `pid ${info.pid} repris par un autre processus`;
    }
    return null;
}

function lire(fichier) {
    try { return JSON.parse(readFileSync(fichier, 'utf8')); } catch (e) { return e.code === 'ENOENT' ? undefined : null; }
}

const decrire = (info) => info
    ? `pid ${info.pid}, ${info.nom ?? '?'}, copie ${info.copie ?? '?'}, commande « ${String(info.commande ?? '?').slice(0, 160)} », depuis ${info.heure ?? '?'}`
    : 'tenant illisible';

// Reprise d'un verrou mort : exclusive (fichier .reprise), et seulement si le fichier est toujours le même verrou mort
function reprendre(fichier, vu) {
    const reprise = `${fichier}.reprise`;
    try {
        writeFileSync(reprise, String(process.pid), { flag: 'wx' });
    } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        try { if (Date.now() - statSync(reprise).mtimeMs > REPRISE_MORTE_MS) unlinkSync(reprise); } catch { /* (déjà parti) */ }
        return false;
    }
    try {
        const encore = lire(fichier);
        if (encore === undefined) return true;
        const meme = encore === null ? vu === null : vu !== null && encore.jeton === vu.jeton;
        if (!meme) return false;
        unlinkSync(fichier);
        return true;
    } catch (e) {
        if (e.code === 'ENOENT') return true;
        throw e;
    } finally {
        try { unlinkSync(reprise); } catch { /* (déjà parti) */ }
    }
}

// Verrous tenus par ce processus : fichier -> { jeton, compte }
const tenus = new Map();
let gardes = false;

function rendreFichier(fichier) {
    const tenu = tenus.get(fichier);
    if (!tenu) return;
    tenus.delete(fichier);
    try {
        const info = lire(fichier);
        if (info && info.jeton === tenu.jeton) unlinkSync(fichier);
    } catch { /* (déjà parti) */ }
    if (process.env[ENV_JETON] === tenu.jeton) delete process.env[ENV_JETON];
}

const toutRendre = () => { for (const fichier of [...tenus.keys()]) rendreFichier(fichier); };

// Rendu à la sortie : 'exit' (fin normale, process.exit, erreur non rattrapée) et signaux. Sur un signal, si personne
// d'autre ne l'écoute, le processus sort comme il l'aurait fait sans nous (code 128 + numéro du signal) ; sinon (lanceur
// Playwright, qui a son propre arrêt propre) on rend le verrou et on le laisse faire.
function poserGardes() {
    if (gardes) return;
    gardes = true;
    process.on('exit', toutRendre);
    for (const [signal, numero] of [['SIGINT', 2], ['SIGTERM', 15], ['SIGHUP', 1]]) {
        const garde = () => {
            toutRendre();
            if (process.listeners(signal).every((l) => l === garde)) process.exit(128 + numero);
        };
        try { process.on(signal, garde); } catch { /* (signal inconnu sur ce système) */ }
    }
}

const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

// Prend le verrou -> rendre() (rendu idempotent). nom : banc (pour le message des autres) ; attenteMax : ms au plus
// d'attente, puis erreur ; log : messages d'attente (console.log par défaut) ; essaiMs : délai entre deux tentatives.
export async function prendreVerrouGpu({ nom = 'banc', attenteMax = 60 * 60_000, log = (t) => console.log(t), essaiMs = ESSAI_MS, fichier } = {}) {
    fichier ??= fichierVerrouGpu();
    // (déjà tenu par ce processus : compté, rendu au dernier rendre())
    const deja = tenus.get(fichier);
    if (deja) {
        deja.compte++;
        let fait = false;
        return () => { if (fait) return; fait = true; if (--deja.compte <= 0) rendreFichier(fichier); };
    }
    const debut = Date.now();
    let dernierMessage = 0;
    for (;;) {
        const jeton = `${process.pid}-${randomBytes(8).toString('hex')}`;
        const info = {
            pid: process.pid, nom, copie: process.cwd(), commande: process.argv.join(' '), heure: new Date().toISOString(),
            demarrage: demarrageProcessus(), demarrageMachine: demarrageMachine(), machine: hostname(), jeton,
        };
        try {
            writeFileSync(fichier, JSON.stringify(info, null, 2), { flag: 'wx' });
            tenus.set(fichier, { jeton, compte: 1 });
            process.env[ENV_JETON] = jeton;
            poserGardes();
            let fait = false;
            return () => {
                if (fait) return;
                fait = true;
                const tenu = tenus.get(fichier);
                if (tenu && tenu.jeton === jeton && --tenu.compte <= 0) rendreFichier(fichier);
            };
        } catch (e) {
            if (e.code !== 'EEXIST') throw e;
        }
        const tenant = lire(fichier);
        if (tenant === undefined) continue;   // (rendu entre-temps)
        // (enfant du tenant : verrou hérité)
        if (tenant && process.env[ENV_JETON] && tenant.jeton === process.env[ENV_JETON] && !tenantMort(tenant)) return () => {};
        // (fichier illisible : peut-être en cours d'écriture par celui qui vient de le créer ; mort seulement s'il est vieux)
        let mort = tenantMort(tenant);
        if (tenant === null) {
            try { if (Date.now() - statSync(fichier).mtimeMs < ILLISIBLE_MS) mort = null; } catch { continue; }
        }
        if (mort) {
            if (reprendre(fichier, tenant)) log(`[verrou GPU] verrou mort repris (${mort}) : ${decrire(tenant)}`);
            continue;
        }
        const attendu = Date.now() - debut;
        // (message d'attente écrit avant de renoncer : le premier tour peut dépasser à lui seul une attente courte, car
        // tenantMort interroge PowerShell, lent sur un poste chargé ; check:full du 06/12/2026, tests/verrou-gpu.test.js)
        if (!dernierMessage || Date.now() - dernierMessage >= MESSAGE_MS) {
            dernierMessage = Date.now();
            log(`[verrou GPU] ${nom} attend la carte graphique, tenue par ${decrire(tenant)} (attente ${Math.round(attendu / 1000)} s / ${Math.round(attenteMax / 1000)} s ; fichier ${fichier})`);
        }
        if (attendu >= attenteMax) {
            throw new Error(`[verrou GPU] carte graphique occupée depuis plus de ${Math.round(attenteMax / 1000)} s par un autre banc (${decrire(tenant)}) ; fichier ${fichier}`);
        }
        await attendre(Math.min(essaiMs, Math.max(0, attenteMax - attendu)));
    }
}
