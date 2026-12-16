// Banc des anomalies dans les tests de bout en bout (US-135, relecture indépendante du 15/12/2026) : « aucune alerte »
// jugé sur ce que le test met à l'épreuve, pas sur le banc lui-même.
// - Toute la session est jugée, avant la mise en vol comprise (comme sur main) : seconde relecture du 15/12/2026, une
//   marque t0 après la mise en vol écartait aussi les alertes d'autres types et les vrais gels au hangar et au départ
//   (alertes selon la décision de Milan). Au hangar et au départ, un banc chargé fait des images de plusieurs secondes
//   (tests/e2e/sim-time.js), notées en « gel » (alerte) depuis US-135 : seul le banc chargé les laisse de côté.
// - Banc chargé (SwiftShader, ou plus d'un simulateur en parallèle) : le « gel » y est laissé de côté, comme l'image
//   longue (« images longues du banc chargé : simple information »). npm run test:anomalies (anomalies-vol.spec.js) juge
//   toujours les gels (option gel : true).
// - US-155 : la « cadence-basse » (moyenne sous 30 i/s plus de 10 s en vol) est aussi l'affaire du banc chargé
//   (SwiftShader : ~10 i/s ; trois simulateurs à la fois) : laissée de côté avec le gel, jugée avec lui sinon.
// Pur (tests/anomalies-banc.test.js) ; les specs passent la page et testInfo par tests/e2e/anomalies-commun.js.

// Vrai si le banc est chargé : rendu logiciel (ESME_E2E_GPU=0, posé par tests/e2e/gpu-detect.js) ou plusieurs
// simulateurs à la fois (workers : testInfo.config.workers, --workers compris)
export function loadedBench({ env = process.env, workers = 1 } = {}) {
    return env.ESME_E2E_GPU === '0' || workers > 1;
}

// Types qui mesurent le banc lui-même quand il est chargé (gel : US-135 ; cadence-basse : US-155)
export const BENCH_TYPES = ['gel', 'cadence-basse'];

// Entrées de gravité alerte ou grave de toute la session ; gel : false -> types de BENCH_TYPES laissés de côté
export function alertsOf(entries, { gel = true } = {}) {
    return entries.filter((e) => e.gravite !== 'info' && (gel || !BENCH_TYPES.includes(e.type)));
}
