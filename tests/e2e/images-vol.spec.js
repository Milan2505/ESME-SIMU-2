// Première minute de vol sans image figée (04/12/2026 ; rapports v587 : F-15 sur la Ville, iPhone, 4 images de 0,4 à 1,6 s
// dans les 30 premières secondes et un trou de 11,5 s vers le hangar ; C172 sur la Campagne, ordinateur, image de 230 ms
// 6 s après le début du vol et « pas-manques » ; v589 : image de 68,5 ms 3 s après le début du vol).
// Critère : aucune image vue par le joueur de plus de 100 ms dans la première minute de vol (intervalle entre deux images
// dessinées : une image sans dessin laisse l'écran figé), pour chaque appareil (C172, F-15, R44) sur chaque carte
// (Campagne, Ville, Mer, Provence : les trois appareils sont permis partout), profils ordinateur et iPhone ; et ni
// « pas-manques » ni « image-longue » de plus de 100 ms dans le diagnostic continu (AnomalyMonitor) pendant cette minute.
// Partie par les vrais boutons, vol en temps réel (pas de setTimeScale ; attentes en temps simulé), pilote de test au pas
// de la physique, 30 s en vue extérieure, 15 s en cabine, 15 s dehors (banc images-commun.js, sonde sonde-images.js).
// Une page par carte, les appareils se suivent par le hangar ; le premier appareil de chaque carte change (ORDER) : chacun
// est mesuré au moins une fois en premier vol de la page (le cas des rapports).
// Préréglage : celui que le jeu choisirait pour ce joueur (QualityAuto.pickPreset ; le mode test, lui, impose « Bas »).
// Profils : ordinateur = Chromium (projet chromium, carte graphique) ; iPhone = réglages d'iPhone 13 à l'horizontale
// (Device.memoryLimitedPhone vrai) dans Chromium (carte graphique du PC, comme tools/scintillement.mjs --iphone) ET dans
// WebKit (projet webkit-iphone ; WebGL logiciel sous Windows : voir docs/images-premier-vol.md pour la fidélité).
// Relevé : mesures/images-vol/<projet>-<profil>-<carte>.json (et joint au rapport). Mesures : docs/images-premier-vol.md.
// Durées d'image : mesurées seul sur le poste (05/12/2026) : npm run test:images (playwright.images.config.js : un
// simulateur à la fois, hors de test:e2e et de check:full, où 3 simulateurs partagent la carte graphique). Poste libre
// (poste-libre.js) : avant chaque appareil, le banc attend la fin de tout autre banc (30 min au plus) ; un autre banc
// encore là, ou apparu pendant le vol, rend la mesure de cet appareil NON VALABLE (échec nommé « poste partagé ») : le
// seuil n'est jamais assoupli, le jeu n'est simplement pas jugé sur des images que le poste a ralenties.
// WebKit (projet webkit-iphone) : sous Windows, WebGL y tourne à ~10 i/s sur toutes les cartes (rendu logiciel, carte
// « Apple GPU » masquée) : chaque image y dure plus de 50 ms, une image de plus de 100 ms et « pas-manques » n'y disent
// rien du jeu. Les durées n'y sont donc PAS jugées (annotation du test) ; ce qui y est fidèle l'est : aucun programme
// dessiné pour la première fois pendant la minute de vol (premier usage = compilation ou attente de sa fin, la cause
// des images figées des rapports iPhone), aucun accident, aucune erreur de page. Les durées du profil iPhone sont jugées
// dans Chromium (mêmes branches du code, carte graphique du PC), au même seuil.
// ESME_IMAGES_CARTES=ville,mer et ESME_IMAGES_AVIONS=f15 : sous-ensemble, pour refaire une mesure ; ESME_IMAGES_CPU=1
// (Chromium) : profil du processeur pendant chaque vol, fonctions qui ont rempli chaque image longue (ramasse-miettes compris).
// Second joueur (05/12/2026, rapport v590 : Radeon RX 6900 XT, Ultra, Provence, multijoueur, image de 203 ms à
// l'apparition d'un second joueur) : test « multijoueur » de chaque carte et profil, partie créée par les vrais boutons
// sur un relais local (relais-local.js), premier appareil de la carte (ORDER) ; pendant sa minute de vol, trois autres
// joueurs arrivent l'un après l'autre (C172 à +5 s, F-15 à +12 s, R44 à +20 s, en vue extérieure), volent devant le joueur
// de 40 à 200 m (startRemotePlayer : feux, étiquette, F-15 complet et fusionné), et restent jusqu'à la fin. Avions
// distants du même type que le joueur et d'un autre type (le premier appareil change d'une carte à l'autre), R44 chargé
// en vol quand le joueur ne l'a pas encore pris. Même critère que le vol seul, plus aucun programme dessiné pour la
// première fois en vol dans tous les projets (durée de ce premier dessin selon la carte graphique : voir measuredFlight).
// ESME_IMAGES_MULTI=0 : sans ce test.
import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { IPHONE_CONTEXT, analyse, describeLong, flyFromHangar, openMap, openMultiMap, playerPreset, probePage, startRemotePlayer } from './images-commun.js';
import { otherBenches, waitFreeStation, watchBenches } from './poste-libre.js';
import { startRelay } from './relais-local.js';

const LIMIT = 100;   // ms
const ORDER = { campagne: ['c172', 'f15', 'r44'], ville: ['f15', 'r44', 'c172'], mer: ['f15', 'c172', 'r44'], provence: ['r44', 'c172', 'f15'] };
const maps = (process.env.ESME_IMAGES_CARTES ?? Object.keys(ORDER).join(',')).split(',');
const only = process.env.ESME_IMAGES_AVIONS?.split(',');
// Arrivée des autres joueurs (s de vol) et leur appareil
const ARRIVALS = [{ at: 5, aircraft: 'c172' }, { at: 12, aircraft: 'f15' }, { at: 20, aircraft: 'r44' }];

// Un vol mesuré (poste libre avant et pendant) et jugé : rend la mesure
async function measuredFlight({ page, testInfo, profile, map, aircraft, since, cpu, events, results, file, multi, durations, log }) {
    const label = `${profile} ${map} ${aircraft}${multi ? ' (multijoueur)' : ''}`;
    const busyBefore = await waitFreeStation({ log });
    const watch = watchBenches();   // (relevé toutes les 10 s pendant le vol : bancs intermittents)
    let flight, busyDuring;
    try { flight = await flyFromHangar(page, { aircraft, since, cpu, events, log }); } finally { busyDuring = watch.stop(); }
    const m = { profil: profile, projet: testInfo.project.name, carte: map, multijoueur: multi, premier: results.length === 0, ...analyse(flight) };
    // (poste partagé avant ou pendant le vol : mesure non valable, rangée telle quelle dans le relevé)
    m.postePartage = [...new Set([...busyBefore, ...busyDuring, ...otherBenches()])];
    results.push(m);
    mkdirSync('mesures/images-vol', { recursive: true });
    writeFileSync(file, JSON.stringify(results, null, 1));
    log(`${map} ${aircraft} (${m.preset}) : pire ${m.pire} ms, > 50 ms : ${m.plus50}, > 100 ms : ${m.plus100}, ${m.images} images en ${m.secondes} s ;`
        + ` entrée en vol ${m.entree?.ms ?? '?'} ms ; hangar -> vol : pire ${m.hangar?.ms ?? '?'} ms (${m.hangar?.etape}, ${m.hangar?.cause})`);
    if (m.arrivees) log(`  autres joueurs (créé / prêt, s de vol) : ${Object.entries(m.arrivees).map(([id, a]) => `${id} ${a.cree} / ${a.pret}`).join(', ')}`);
    for (const l of m.longues) log(`  ${describeLong(l)}`);
    if (m.tailles.length) log(`  taille de l'image : ${m.tailles.map((c) => `${c.taille} à +${c.vol} s`).join(', ')}`);
    for (const a of m.anomalies) log(`  anomalie ${a.type} ${JSON.stringify(a.valeurs)} ×${a.fois}`);
    if (m.postePartage.length) log(`  POSTE PARTAGÉ, mesure non valable : ${m.postePartage.join(' | ')}`);
    if (m.programmesEnVol.length) log(`  programmes au premier usage en vol : ${m.programmesEnVol.map((p) => `${p.n} à +${p.vol} s (${p.vue}${p.objets?.length ? ` : ${p.objets.join(' ; ')}` : ''})`).join(', ')}`);
    expect.soft(m.postePartage, `${label} : poste partagé avec un autre banc, mesure non valable (à refaire poste libre)`).toEqual([]);
    expect.soft(m.etatFin.crashed, `${label} : pas d'accident pendant la mesure`).toBe(false);
    if (multi) expect.soft(Object.values(m.arrivees ?? {}).filter((a) => a.pret !== null).length, `${label} : autres joueurs montrés`).toBe(ARRIVALS.length);
    // (multijoueur : programmes dessinés pour la première fois en vol jugés aussi ici. Même mécanisme, durée selon la carte
    // graphique : 50 à 70 ms sur la RTX du banc, 203 ms dans le rapport v590 sur une Radeon RX 6900 XT ; voir
    // docs/images-premier-vol.md, cause K)
    if (!durations || multi) {
        expect.soft(m.programmesEnVol, `${label} : programmes dessinés pour la première fois pendant la minute de vol`).toEqual([]);
        if (!durations) return m;
    }
    expect.soft(m.longues.filter((l) => l.ms > LIMIT).map(describeLong), `${label} : images de plus de ${LIMIT} ms dans la première minute de vol`).toEqual([]);
    expect.soft(m.anomalies.filter((a) => a.type === 'pas-manques').map((a) => JSON.stringify(a.valeurs)), `${label} : diagnostic « pas-manques »`).toEqual([]);
    expect.soft(m.anomalies.filter((a) => a.type === 'image-longue' && a.dansLeVol && a.valeurs.ms > LIMIT).map((a) => JSON.stringify(a.valeurs)), `${label} : diagnostic « image-longue » > ${LIMIT} ms`).toEqual([]);
    return m;
}

for (const profile of ['ordinateur', 'iphone']) {
    test.describe(`profil ${profile}`, () => {
        if (profile === 'iphone') test.use(IPHONE_CONTEXT);
        for (const map of maps) {
            for (const multi of [false, true]) {
                if (multi && process.env.ESME_IMAGES_MULTI === '0') continue;
                const title = multi
                    ? `${profile} · ${map} · multijoueur : arrivée de trois autres joueurs (C172, F-15, R44) en vol sans image de plus de ${LIMIT} ms`
                    : `${profile} · ${map} : première minute de vol de chaque appareil sans image de plus de ${LIMIT} ms`;
                test(title, async ({ context, browserName }, testInfo) => {
                    test.skip(profile === 'ordinateur' && browserName !== 'chromium', 'profil ordinateur : Chromium seulement');
                    const aircraftList = ORDER[map].filter((a) => !only || only.includes(a)).slice(0, multi ? 1 : undefined);
                    test.skip(!aircraftList.length, 'aucun appareil choisi (ESME_IMAGES_AVIONS)');
                    // (WebKit sous Windows : ~10 i/s quoi qu'il arrive, durées non jugées ; voir l'en-tête)
                    const durations = browserName !== 'webkit';
                    if (!durations) testInfo.annotations.push({ type: 'durées non jugées', description: "WebKit sous Windows : rendu à ~10 i/s, durées d'image non fidèles ; jugé : programmes au premier usage en vol" });
                    const log = (text) => console.log(`[images ${testInfo.project.name} ${profile}${multi ? ' multi' : ''}] ${text}`);
                    const page = await probePage(context, { iphone: profile === 'iphone' });
                    const errors = [];
                    page.on('pageerror', (error) => errors.push(error.message));
                    page.on('crash', () => errors.push('page plantée'));
                    const relay = multi ? await startRelay() : null;
                    const remotes = [];
                    try {
                        const { preset, renderer } = await playerPreset(page);
                        log(`${map} : préréglage du joueur ${preset} (${renderer})`);
                        let since, code = null;
                        if (multi) ({ since, code } = await openMultiMap(page, { map, preset, relay: relay.url, log }));
                        else since = await openMap(page, { map, preset, log });
                        // (ESME_IMAGES_CPU=1, Chromium : profil du processeur de chaque vol, pour nommer les fonctions des images longues)
                        const cpu = process.env.ESME_IMAGES_CPU === '1' && browserName === 'chromium' ? await context.newCDPSession(page) : null;
                        const results = [];
                        const file = `mesures/images-vol/${testInfo.project.name}-${profile}-${map}${multi ? '-multi' : ''}.json`;
                        for (const aircraft of aircraftList) {
                            const events = multi ? ARRIVALS.map(({ at, aircraft: type }, i) => ({
                                at, name: `arrivee-${type}`,
                                run: async () => remotes.push(await startRemotePlayer(page, { url: relay.url, code, id: `distant00${i + 1}${type}`.slice(0, 10), aircraft: type })),
                            })) : [];
                            await measuredFlight({ page, testInfo, profile, map, aircraft, since, cpu, events, results, file, multi, durations, log });
                            since = null;
                        }
                        await testInfo.attach(`images-vol-${profile}-${map}${multi ? '-multi' : ''}.json`, { body: JSON.stringify(results, null, 1), contentType: 'application/json' });
                        // Mémoire de l'iPhone en multijoueur (06/12/2026) : F-15 chargé à l'entrée de la partie sur téléphone et
                        // tablette (simulator.js, événement status), trois autres joueurs arrivés ; même budget que
                        // tests/e2e/iphone.spec.js (window.__sim.overBudget, MemoryInventory.IPHONE_BUDGET)
                        if (multi && profile === 'iphone') {
                            const memory = await page.evaluate(() => ({ total: window.__sim.memory().total, over: window.__sim.overBudget() }));
                            log(`mémoire après l'arrivée des autres joueurs : ${Math.round(memory.total / 1048576 * 10) / 10} Mo`);
                            expect(memory.over.map((o) => `${o.poste} ${Math.round(o.octets / 1048576)} Mo > ${Math.round(o.max / 1048576)} Mo`), 'multijoueur : sous le budget iPhone').toEqual([]);
                        }
                    } finally {
                        for (const remote of remotes) await remote.stop().catch(() => {});
                        await relay?.close();
                    }
                    expect(errors, 'aucune erreur de page').toEqual([]);
                });
            }
        }
    });
}
