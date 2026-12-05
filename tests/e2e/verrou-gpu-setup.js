// Playwright, globalSetup des bancs de durées d'image (npm run test:images, playwright.images.config.js ; 05/12/2026) :
// ce que fait keep-awake.js (priorité basse, pas de veille), puis le verrou commun de mesure de la carte graphique
// (tools/verrou-gpu.mjs : un seul banc de mesure à la fois, toutes copies du dépôt confondues), pris dans le processus
// principal avant les workers (qui en héritent, ESME_VERROU_GPU) et rendu à la fin du lancement (fonction rendue, appelée
// par Playwright comme globalTeardown ; sinon à la sortie du processus, Ctrl+C compris ; processus tué : verrou repris
// comme verrou mort). Attente au plus ESME_VERROU_GPU_ATTENTE minutes (60 par défaut). poste-libre.js reste le second
// filet (bancs qui ne prennent pas le verrou).
import keepAwake from './keep-awake.js';
import { prendreVerrouGpu } from '../../tools/verrou-gpu.mjs';

export default async function verrouGpuSetup() {
    const awake = keepAwake();
    const attenteMax = Number(process.env.ESME_VERROU_GPU_ATTENTE ?? 60) * 60_000;
    let rendre;
    try {
        rendre = await prendreVerrouGpu({ nom: 'test:images', attenteMax, log: (t) => console.log(t) });
    } catch (e) {
        awake?.();
        throw e;
    }
    console.log('[verrou GPU] pris par test:images');
    return () => { rendre(); awake?.(); };
}
