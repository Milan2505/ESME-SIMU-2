// npm run pousser (US-007, décision de Milan du 15/12/2026) : seule façon de pousser une branche de chantier vers
// origin, pour que l'intégration continue (.github/workflows/check.yml) la teste avant la fusion. git push reste refusé
// dans .claude/settings.json ; main ne bouge que par npm run fusion.
// Règles : aucun argument accepté (ni --force, ni branche, ni remote) ; branche courante seulement, dont le nom commence
// par « chantier/ » (jamais main, jamais de « + », de « : », d'espace ni de « .. ») ; puis exactement
// git push origin HEAD:refs/heads/<branche courante> (avance rapide seulement côté serveur : pas de --force).
// Testé par tests/pousser.test.js (dépôt jetable avec un origin nu).
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const BRANCHE = /^chantier\/[A-Za-z0-9._/-]+$/;

// Raison du refus (texte), ou null si la branche peut être poussée
export function refusPousser(args, branche) {
    if (args.length > 0) return `aucun argument accepté (reçu : ${args.join(' ')}) : npm run pousser pousse la branche courante, rien d'autre`;
    if (!branche || branche === 'HEAD') return 'tête détachée : extraire une branche chantier/<nom>';
    if (branche === 'main' || branche.endsWith('/main')) return 'main ne se pousse pas : npm run fusion seulement';
    if (/[+:\s]|\.\./.test(branche)) return `nom de branche refusé : ${branche}`;
    if (!BRANCHE.test(branche)) return `seules les branches chantier/<nom> se poussent (branche courante : ${branche})`;
    return null;
}

// Arguments de git push pour une branche acceptée
export function argumentsPush(branche) {
    return [ 'push', 'origin', `HEAD:refs/heads/${branche}` ];
}

export function pousser({ cwd = process.cwd(), args = [], stdio = 'inherit', log = console.log } = {}) {
    const branche = execFileSync('git', [ 'rev-parse', '--abbrev-ref', 'HEAD' ], { cwd, encoding: 'utf8' }).trim();
    const refus = refusPousser(args, branche);
    if (refus) {
        log(`npm run pousser : refusé, ${refus}`);
        return { ok: false, refus };
    }
    log(`npm run pousser : git ${argumentsPush(branche).join(' ')}`);
    execFileSync('git', argumentsPush(branche), { cwd, stdio });
    return { ok: true, branche };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    try {
        const { ok } = pousser({ args: process.argv.slice(2) });
        process.exit(ok ? 0 : 1);
    } catch (e) {
        console.error(`npm run pousser : échec de git push (${e.status ?? e.message})`);
        process.exit(1);
    }
}
