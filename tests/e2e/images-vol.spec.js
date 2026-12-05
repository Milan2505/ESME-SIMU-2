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
import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { IPHONE_CONTEXT, analyse, describeLong, flyFromHangar, openMap, playerPreset, probePage } from './images-commun.js';
import { otherBenches, waitFreeStation, watchBenches } from './poste-libre.js';

const LIMIT = 100;   // ms
const ORDER = { campagne: ['c172', 'f15', 'r44'], ville: ['f15', 'r44', 'c172'], mer: ['f15', 'c172', 'r44'], provence: ['r44', 'c172', 'f15'] };
const maps = (process.env.ESME_IMAGES_CARTES ?? Object.keys(ORDER).join(',')).split(',');
const only = process.env.ESME_IMAGES_AVIONS?.split(',');

for (const profile of ['ordinateur', 'iphone']) {
    test.describe(`profil ${profile}`, () => {
        if (profile === 'iphone') test.use(IPHONE_CONTEXT);
        for (const map of maps) {
            test(`${profile} · ${map} : première minute de vol de chaque appareil sans image de plus de ${LIMIT} ms`, async ({ context, browserName }, testInfo) => {
                test.skip(profile === 'ordinateur' && browserName !== 'chromium', 'profil ordinateur : Chromium seulement');
                // (WebKit sous Windows : ~10 i/s quoi qu'il arrive, durées non jugées ; voir l'en-tête)
                const durations = browserName !== 'webkit';
                if (!durations) testInfo.annotations.push({ type: 'durées non jugées', description: "WebKit sous Windows : rendu à ~10 i/s, durées d'image non fidèles ; jugé : programmes au premier usage en vol" });
                const log = (text) => console.log(`[images ${testInfo.project.name} ${profile}] ${text}`);
                const page = await probePage(context, { iphone: profile === 'iphone' });
                const errors = [];
                page.on('pageerror', (error) => errors.push(error.message));
                page.on('crash', () => errors.push('page plantée'));
                const { preset, renderer } = await playerPreset(page);
                log(`${map} : préréglage du joueur ${preset} (${renderer})`);
                let since = await openMap(page, { map, preset, log });
                // (ESME_IMAGES_CPU=1, Chromium : profil du processeur de chaque vol, pour nommer les fonctions des images longues)
                const cpu = process.env.ESME_IMAGES_CPU === '1' && browserName === 'chromium' ? await context.newCDPSession(page) : null;
                const results = [];
                const file = `mesures/images-vol/${testInfo.project.name}-${profile}-${map}.json`;
                const save = () => {
                    mkdirSync('mesures/images-vol', { recursive: true });
                    writeFileSync(file, JSON.stringify(results, null, 1));
                };
                for (const aircraft of ORDER[map].filter((a) => !only || only.includes(a))) {
                    const label = `${profile} ${map} ${aircraft}`;
                    const busyBefore = await waitFreeStation({ log });
                    const watch = watchBenches();   // (relevé toutes les 10 s pendant le vol : bancs intermittents)
                    let flight;
                    try { flight = await flyFromHangar(page, { aircraft, since, cpu, log }); } finally { var busyDuring = watch.stop(); }
                    const m = { profil: profile, projet: testInfo.project.name, carte: map, premier: results.length === 0, ...analyse(flight) };
                    since = null;
                    // (poste partagé avant ou pendant le vol : mesure non valable, rangée telle quelle dans le relevé)
                    m.postePartage = [...new Set([...busyBefore, ...busyDuring, ...otherBenches()])];
                    results.push(m);
                    save();
                    log(`${map} ${aircraft} (${m.preset}) : pire ${m.pire} ms, > 50 ms : ${m.plus50}, > 100 ms : ${m.plus100}, ${m.images} images en ${m.secondes} s ;`
                        + ` entrée en vol ${m.entree?.ms ?? '?'} ms ; hangar -> vol : pire ${m.hangar?.ms ?? '?'} ms (${m.hangar?.etape}, ${m.hangar?.cause})`);
                    for (const l of m.longues) log(`  ${describeLong(l)}`);
                    if (m.tailles.length) log(`  taille de l'image : ${m.tailles.map((c) => `${c.taille} à +${c.vol} s`).join(', ')}`);
                    for (const a of m.anomalies) log(`  anomalie ${a.type} ${JSON.stringify(a.valeurs)} ×${a.fois}`);
                    if (m.postePartage.length) log(`  POSTE PARTAGÉ, mesure non valable : ${m.postePartage.join(' | ')}`);
                    if (m.programmesEnVol.length) log(`  programmes au premier usage en vol : ${m.programmesEnVol.map((p) => `${p.n} à +${p.vol} s (${p.vue}${p.objets?.length ? ` : ${p.objets.join(' ; ')}` : ''})`).join(', ')}`);
                    expect.soft(m.postePartage, `${label} : poste partagé avec un autre banc, mesure non valable (à refaire poste libre)`).toEqual([]);
                    expect.soft(m.etatFin.crashed, `${label} : pas d'accident pendant la mesure`).toBe(false);
                    if (!durations) {
                        expect.soft(m.programmesEnVol, `${label} : programmes dessinés pour la première fois pendant la minute de vol`).toEqual([]);
                        continue;
                    }
                    expect.soft(m.longues.filter((l) => l.ms > LIMIT).map(describeLong), `${label} : images de plus de ${LIMIT} ms dans la première minute de vol`).toEqual([]);
                    expect.soft(m.anomalies.filter((a) => a.type === 'pas-manques').map((a) => JSON.stringify(a.valeurs)), `${label} : diagnostic « pas-manques »`).toEqual([]);
                    expect.soft(m.anomalies.filter((a) => a.type === 'image-longue' && a.dansLeVol && a.valeurs.ms > LIMIT).map((a) => JSON.stringify(a.valeurs)), `${label} : diagnostic « image-longue » > ${LIMIT} ms`).toEqual([]);
                }
                await testInfo.attach(`images-vol-${profile}-${map}.json`, { body: JSON.stringify(results, null, 1), contentType: 'application/json' });
                expect(errors, 'aucune erreur de page').toEqual([]);
            });
        }
    });
}
