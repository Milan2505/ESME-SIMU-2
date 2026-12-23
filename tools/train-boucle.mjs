// npm run train (US-187, décision de Milan du 23/12/2026, méthode 1) : petite boucle qui lance tools/train.mjs dans un
// processus à part et le relance avec le code neuf tant qu'il sort avec CODE_RELANCE (75, tools/train-decisions.mjs).
// Le train sort ainsi, entre deux branches seulement, quand tools/train.mjs ou un module de tools/ qu'il importe a
// changé dans sa copie depuis son démarrage ; il a rendu train.verrou avant de sortir, le nouveau processus le reprend.
// Tout autre code (erreur, FIN, --etat…) ou Ctrl+C : pas de relance, la boucle sort avec le code du train.
// Arguments transmis tels quels (npm run train -- --une-fois, --etat, --remettre US-xxx…). Testé par tests/train.test.js.
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CODE_RELANCE } from './train-decisions.mjs';

const TRAIN = join(dirname(fileURLToPath(import.meta.url)), 'train.mjs');

// Un lancement du train : rend son code de sortie (tué par un signal : 1, jamais une relance)
function lancerNode(script, args) {
    return new Promise((ok) => {
        const enfant = spawn(process.execPath, [script, ...args], { stdio: 'inherit', windowsHide: true });
        enfant.on('error', () => ok(1));
        enfant.on('exit', (code) => ok(code ?? 1));
    });
}

// Rend le code de sortie du dernier lancement (130 si Ctrl+C a coupé une relance demandée)
export async function boucle({ script = TRAIN, args = [], lancer = (a) => lancerNode(script, a), log = console.log, attenteMs = 1000,
    signaux = process } = {}) {
    let arret = false;
    // (Ctrl+C va aussi au train, du même terminal : il s'arrête de lui-même ; la boucle ne fait que ne pas relancer)
    const surArret = () => { arret = true; };
    signaux.on('SIGINT', surArret);
    signaux.on('SIGTERM', surArret);
    try {
        for (let n = 1; ; n++) {
            const code = await lancer(args);
            if (code !== CODE_RELANCE) return code;
            if (arret) return 130;
            log(`[train] code du train changé : relance n°${n} avec le code neuf`);
            if (attenteMs > 0) await new Promise((r) => setTimeout(r, attenteMs));
            if (arret) return 130;
        }
    } finally {
        signaux.off('SIGINT', surArret);
        signaux.off('SIGTERM', surArret);
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    process.exitCode = await boucle({ args: process.argv.slice(2) });
}
