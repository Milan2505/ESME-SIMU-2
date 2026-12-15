// npm run pousser (US-007, décision de Milan du 15/12/2026) : seule façon de pousser une branche de chantier vers
// origin, pour que l'intégration continue (.github/workflows/check.yml) la teste avant la fusion. git push reste refusé
// dans .claude/settings.json ; main ne bouge que par npm run fusion.
// Règles : aucun argument accepté (ni --force, ni branche, ni remote) ; branche courante seulement, dont le nom commence
// par « chantier/ » (jamais main, jamais de « + », de « : », d'espace ni de « .. ») ; puis exactement
// git push --no-verify --no-follow-tags --no-recurse-submodules <adresse fixe du dépôt> <sha de HEAD>:refs/heads/<branche>
// (avance rapide seulement : pas de --force ; adresse fixe, pas « origin » : aucun réglage remote.origin.* ne compte ;
// sha lu une seule fois : rien ne change entre les contrôles et le push). Garde-fous de la relecture de sécurité du 15/12/2026 :
//   - variables GIT_* retirées de l'environnement de git (configuration injectée par GIT_CONFIG_COUNT/KEY/VALUE,
//     GIT_CONFIG_PARAMETERS…) ; hooks coupés pour ce push (--no-verify et core.hooksPath vers un dossier vide absolu
//     créé pour l'occasion : un chemin relatif se résoudrait dans la copie, où un hook pourrait être déposé) ;
//   - adresse de push d'origin exigée (remote get-url --push --all, insteadOf et pushInsteadOf compris) et aucune
//     réécriture url.<x>.insteadOf ou pushInsteadOf : jamais vers un autre dépôt ;
//   - aucun fichier de .github/ changé par rapport au main du serveur (lu par ls-remote, pas par origin/main local) :
//     un workflow d'une branche poussée tournerait sur GitHub avec ses propres droits ; un changement de .github/
//     n'arrive sur le serveur que par npm run fusion (relu, check:full).
// Testé par tests/pousser.test.js (dépôt jetable avec un origin nu).
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BRANCHE = /^chantier\/[A-Za-z0-9._/-]+$/;
export const DEPOT = 'https://github.com/Milan2505/ESME-SIMU-2.git';

// Raison du refus (texte), ou null si la branche peut être poussée
export function refusPousser(args, branche) {
    if (args.length > 0) return `aucun argument accepté (reçu : ${args.join(' ')}) : npm run pousser pousse la branche courante, rien d'autre`;
    if (!branche || branche === 'HEAD') return 'tête détachée : extraire une branche chantier/<nom>';
    if (branche === 'main' || branche.endsWith('/main')) return 'main ne se pousse pas : npm run fusion seulement';
    if (/[+:\s]|\.\./.test(branche)) return `nom de branche refusé : ${branche}`;
    if (!BRANCHE.test(branche)) return `seules les branches chantier/<nom> se poussent (branche courante : ${branche})`;
    return null;
}

// Arguments de git push pour une branche acceptée (sansHooks : dossier vide absolu)
export function argumentsPush(branche, sha, depot, sansHooks) {
    return [ '-c', `core.hooksPath=${sansHooks}`, 'push', '--no-verify', '--no-follow-tags', '--no-recurse-submodules', depot,
        `${sha}:refs/heads/${branche}` ];
}

// Environnement de git sans aucune variable GIT_* (configuration et chemins injectés)
export function environnementPropre(env = process.env) {
    return Object.fromEntries(Object.entries(env).filter(([ k ]) => !/^GIT_/i.test(k)));
}

export function pousser({ cwd = process.cwd(), args = [], stdio = 'inherit', log = console.log, depot = DEPOT } = {}) {
    const env = environnementPropre();
    const git = (...a) => execFileSync('git', a, { cwd, encoding: 'utf8', env, stdio: [ 'ignore', 'pipe', 'pipe' ] }).trim();
    const refuser = (refus) => { log(`npm run pousser : refusé, ${refus}`); return { ok: false, refus }; };

    const branche = git('rev-parse', '--abbrev-ref', 'HEAD');
    const refus = refusPousser(args, branche);
    if (refus) return refuser(refus);

    // Dépôt de destination : origin seulement, sans réécriture d'adresse
    let reecritures = '';
    try { reecritures = git('config', '--get-regexp', '^url\\.'); } catch { /* (aucune : code 1) */ }
    if (reecritures) return refuser(`réécriture d'adresse git (url.<x>.insteadOf) présente : ${reecritures.split('\n')[0]}`);
    const adresses = git('remote', 'get-url', '--push', '--all', 'origin').split('\n').map((s) => s.trim()).filter(Boolean);
    if (adresses.length !== 1 || adresses[0] !== depot) return refuser(`adresse de push d'origin inattendue : ${adresses.join(', ')} (attendu : ${depot})`);

    // Aucun changement de .github/ par rapport au main du serveur
    const ligne = git('ls-remote', depot, 'refs/heads/main');
    const mainServeur = ligne.split(/\s+/)[0];
    if (!/^[0-9a-f]{40}$/.test(mainServeur)) return refuser('main du serveur illisible (ls-remote)');
    try { git('cat-file', '-e', `${mainServeur}^{commit}`); } catch { return refuser(`main du serveur (${mainServeur.slice(0, 7)}) absente en local : git fetch puis rebase sur main`); }
    const sha = git('rev-parse', '--verify', 'HEAD^{commit}');
    const github = git('diff', '--name-only', mainServeur, sha, '--', '.github');
    if (github) return refuser(`la branche change .github/ (${github.split('\n').join(', ')}) : ces fichiers n'arrivent sur le serveur que par npm run fusion`);

    const sansHooks = mkdtempSync(join(tmpdir(), 'esme-pousser-sans-hooks-'));
    try {
        const a = argumentsPush(branche, sha, depot, sansHooks);
        log(`npm run pousser : git ${a.slice(2).join(' ')}`);
        execFileSync('git', a, { cwd, stdio, env });
    } finally {
        rmSync(sansHooks, { recursive: true, force: true });
    }
    return { ok: true, branche, sha };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    try {
        const { ok } = pousser({ args: process.argv.slice(2) });
        process.exit(ok ? 0 : 1);
    } catch (e) {
        console.error(`npm run pousser : échec de git (${e.status ?? e.message})`);
        process.exit(1);
    }
}
