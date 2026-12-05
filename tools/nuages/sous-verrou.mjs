// Commande lancée sous le verrou commun de la carte graphique (tools/verrou-gpu.mjs, 05/12/2026) : tests Playwright du
// chantier des nuages sur la carte graphique (nuages-rendu, stabilite, visibilite…), pour ne pas fausser la mesure d'un
// autre banc, et ne pas être faussés par lui. Le banc des nuages (banc.mjs) prend le verrou lui-même.
//
//   node tools/nuages/sous-verrou.mjs -- npx playwright test tests/e2e/nuages-rendu.spec.js --project=chromium
//
// Verrou pris avant la commande (attente : ESME_VERROU_GPU_ATTENTE minutes au plus, 60 par défaut, puis erreur qui nomme
// le tenant), rendu à sa fin ; code de sortie de la commande. La commande en hérite (ESME_VERROU_GPU) : un banc qu'elle
// lance ne l'attend pas. Commande passée à l'interpréteur du système (npx est un .cmd sous Windows) : arguments qui
// contiennent une espace mis entre guillemets.
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { prendreVerrouGpu } from '../verrou-gpu.mjs';

// Texte de la commande pour l'interpréteur (guillemets autour des arguments à espace)
export const ligneDeCommande = (args) => args.map((a) => (/\s/.test(a) && !/^".*"$/.test(a) ? `"${a}"` : a)).join(' ');

export async function sousVerrou(args, { attenteMax = Number(process.env.ESME_VERROU_GPU_ATTENTE ?? 60) * 60_000 } = {}) {
    if (!args.length) throw Object.assign(new Error('usage : node tools/nuages/sous-verrou.mjs -- <commande> [arguments]'), { usage: true });
    const ligne = ligneDeCommande(args);
    const rendre = await prendreVerrouGpu({ nom: `sous-verrou : ${ligne.slice(0, 120)}`, attenteMax });
    try {
        return await new Promise((ok) => {
            const enfant = spawn(ligne, { stdio: 'inherit', shell: true, windowsHide: true });
            enfant.on('error', (e) => { console.error(`sous-verrou : ${e.message}`); ok(1); });
            enfant.on('exit', (code, signal) => ok(code ?? (signal ? 1 : 0)));
        });
    } finally {
        rendre();
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const i = process.argv.indexOf('--');
    try {
        process.exitCode = await sousVerrou(i >= 0 ? process.argv.slice(i + 1) : process.argv.slice(2));
    } catch (e) {
        console.error(e.usage ? e.message : `sous-verrou : ${e.message}`);
        process.exitCode = e.usage ? 2 : 1;
    }
}
