// Playwright, globalSetup de TOUT lancement (playwright.config.js, dont héritent toutes les configurations : test:e2e,
// test:initiation, test:chargement, test:anomalies, test:images, et `npx playwright test` lancé à la main) : ce que fait
// keep-awake.js (priorité basse, pas de veille), puis le verrou commun de la carte graphique (tools/verrou-gpu.mjs : un
// seul banc sur la carte graphique à la fois, toutes copies du dépôt confondues), pris dans le processus principal avant
// les workers (qui en héritent, ESME_VERROU_GPU) et rendu à la fin du lancement (fonction rendue, appelée par Playwright
// comme globalTeardown ; sinon à la sortie du processus, Ctrl+C compris ; processus tué : verrou repris comme verrou mort).
// Lancement enfant du tenant (check:full, qui tient le verrou et lance npm run test:e2e ; outil de mesure qui lance
// Playwright) : verrou hérité par ESME_VERROU_GPU, sans attente. Attente au plus ESME_VERROU_GPU_ATTENTE minutes (240 par
// défaut, comme check:full : test:anomalies le tient plus d'une heure), puis échec qui nomme le tenant.
// Historique : pris par test:images seul (05/12/2026), puis par tout lancement (11/12/2026 : test:e2e lancé seul et les
// autres bancs tournaient pendant le check:full d'une autre copie ; lot 8 : deux check:full rouges, tests sensibles au
// temps sans rapport avec le lot). Testé par tests/verrou-gpu-tous.test.js. poste-libre.js reste le second filet.
import { basename } from 'node:path';
import keepAwake from './keep-awake.js';
import { prendreVerrouGpu } from '../../tools/verrou-gpu.mjs';

export default async function verrouGpuSetup(config) {
    const awake = keepAwake();
    const attenteMax = Number(process.env.ESME_VERROU_GPU_ATTENTE ?? 240) * 60_000;
    const nom = `playwright (${basename(config?.configFile ?? 'playwright.config.js')})`;
    let rendre;
    try {
        rendre = await prendreVerrouGpu({ nom, attenteMax, log: (t) => console.log(t) });
    } catch (e) {
        awake?.();
        throw e;
    }
    return () => { rendre(); awake?.(); };
}
