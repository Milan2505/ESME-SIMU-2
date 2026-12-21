// Diagnostic en temps réel (js/AnomalyMonitor.js, seuils js/AnomalyThresholds.js) : chaque détecteur déclenché par une
// anomalie provoquée, et muet sur un cas normal voisin ; rapports anonymes (js/AnomalyReport.js), envoi
// (js/ReportSender.js) et récupération groupée (tools/rapports.mjs) à travers le relais local des tests e2e.
// Lot 11 (étape 1c) : vol au banc avec chaque panne du Cessna active tour à tour : aucune anomalie, aucune lecture NaN.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AnomalyMonitor } from '../js/AnomalyMonitor.js';
import { THRESHOLDS, KINDS } from '../js/AnomalyThresholds.js';
import { anonymize, reportPayload, groupReports, browserName, MAX_REPORT_BYTES, REPORT_TOPIC } from '../js/AnomalyReport.js';
import { Failures, catalogFor } from '../js/Failures.js';
import { Systems } from '../js/Systems.js';
import { Gyros } from '../js/Gyros.js';
import { InstrumentReadings } from '../js/InstrumentReadings.js';
import { altimeterReading } from '../js/Atmosphere.js';
import { seededRandom } from '../js/Random.js';
import { makeAircraft, airborne, attitude } from './helpers/flight.js';

// Moniteur à horloge pilotée (ms)
function monitor(context = () => ({ version: 1, carte: 'campagne', avion: 'c172', pseudo: 'Secret' })) {
    const clock = { t: 100_000 };
    const found = [], snaps = [];
    const m = new AnomalyMonitor({ now: () => clock.t, context, onAnomaly: (e) => found.push(e), onSnapshot: (e) => snaps.push(e) });
    return { m, clock, found, snaps, types: () => found.map((e) => e.type) };
}

test('chaque type a une famille et une gravité', () => {
    for (const [type, [famille, gravite]] of Object.entries(KINDS)) {
        assert.ok(famille, type);
        assert.ok(['info', 'alerte', 'grave'].includes(gravite), type);
    }
});

test('même type noté une fois par période, répétitions comptées ; instantané au plus un par minute', () => {
    const { m, clock, found, snaps } = monitor();
    m.contextLost('a');
    clock.t += 10_000;
    m.contextLost('b');
    assert.equal(found.length, 1);
    assert.equal(found[0].fois, 2);
    assert.equal(snaps.length, 1);
    clock.t += THRESHOLDS.cooldown * 1000;
    m.contextLost('c');
    assert.equal(found.length, 2);
    assert.equal(snaps.length, 2);
    // (autre anomalie grave moins d'une minute après : notée, sans instantané)
    m.report('teleportation', {});
    assert.equal(snaps.length, 2);
    assert.equal(found[0].contexte.carte, 'campagne');
});

test('performance : image longue, chute d\'i/s, tâche longue, pas jugées pendant la mise en place', () => {
    const { m, clock, types } = monitor();
    m.frame(40, true);
    m.frame(200, false);
    assert.deepEqual(types(), []);
    m.settle();
    m.frame(80, true);
    assert.deepEqual(types(), []);
    clock.t += THRESHOLDS.frame.settle * 1000 + 1;
    m.frame(80, true);
    m.longTask(100);
    m.longTask(400);
    assert.deepEqual(types(), ['image-longue', 'tache-longue']);
    // i/s : 60 s à 60, puis 10 s à 12 -> chute ; 60 s à 60 puis 10 s à 50 -> rien
    const fps = (values) => { for (const v of values) { clock.t += 1000; m.fps(v, true); } };
    fps(Array(60).fill(60));
    fps(Array(10).fill(50));
    assert.ok(!types().includes('chute-ifs'));
    fps(Array(60).fill(60));
    fps(Array(10).fill(12));
    assert.ok(types().includes('chute-ifs'));
});

test('fuite de mémoire : montée sans redescendre relevée, dents de scie du ramasse-miettes ignorées', () => {
    const { m, clock, types } = monitor();
    const l = THRESHOLDS.leak;
    // dents de scie : de 200 à 400 Mo et retour, sur 6 minutes
    for (let t = 0; t <= 360; t += l.every) {
        clock.t += l.every * 1000;
        m.memory({ js: 200 + (t % 60) * 3.3, gpu: 300 });
    }
    assert.deepEqual(types(), []);
    // fuite GPU : +1 Mo par seconde, 5 minutes
    for (let t = 0; t <= l.window; t += l.every) {
        clock.t += l.every * 1000;
        m.memory({ js: 200, gpu: 300 + t });
    }
    assert.deepEqual(types(), ['fuite-memoire-gpu']);
    // autre appareil : référence oubliée
    m.resetMemory();
    assert.equal(m._memory.length, 0);
});

test('résolution ou préréglage changés en rafale', () => {
    const { m, clock, types } = monitor();
    for (let i = 0; i < THRESHOLDS.churn.count; i++) { clock.t += 5000; m.churn('resolution'); }
    assert.deepEqual(types(), []);
    m.churn('preset');
    assert.deepEqual(types(), ['resolution-rafale']);
});

// US-135 (rapport v767) : gel de 13 233 ms en vol compté dans une « image-longue » de 59 ms, aucune anomalie grave. Seuils
// de la décision de Milan du 15/12/2026 (THRESHOLDS.freeze) : en vol, plus de 1 s = grave ; au hangar, au départ, au choix
// de la carte : alerte ; plus de 5 s : grave partout
const gelContext = () => ({ version: 767, appareil: 'tablette iOS', avion: 'f15', vue: 'cabine', phase: 'vol', reglages: { preset: 'bas', auto: true } });

test('US-135 : gel de plus de 1 s en vol : grave, durée, vue, appareil, préréglage, dernier changement des 15 s d\'avant, instantané', () => {
    const { m, clock, found, snaps } = monitor(gelContext);
    m.change('reglage', 'preset moyen -> bas (auto)');
    clock.t += 2000;
    clock.t += 1500;                                 // gel de 1,5 s, 2 s après la baisse du préréglage
    m.freeze(1500, 'vol', 'vol', { image: 10, horsImage: 1490, parties: ['rendu 9 ms'] });
    assert.equal(found.length, 1);
    const [gel] = found;
    assert.equal(gel.type, 'gel');
    assert.equal(gel.gravite, 'grave');
    assert.equal(gel.famille, 'performance');
    assert.equal(gel.valeurs.ms, 1500);
    assert.equal(gel.valeurs.horsImage, 1490);
    assert.equal(gel.valeurs.etape, 'vol');
    assert.deepEqual(gel.valeurs.changement, { quoi: 'reglage', detail: 'preset moyen -> bas (auto)', secondesAvant: 2 });
    assert.deepEqual([gel.contexte.vue, gel.contexte.appareil, gel.contexte.avion, gel.contexte.reglages.preset], ['cabine', 'tablette iOS', 'f15', 'bas']);
    assert.equal(snaps.length, 1, 'instantané du gel');
    // Gel de 13 s, 20 s plus tard : plus long que le premier, entrée à lui (journal, envoi) ; dernier changement à plus de
    // 15 s de son début : pas joint
    clock.t += 20_000 + 13_000;
    m.freeze(13_000, 'vol');
    assert.equal(found.length, 2);
    assert.deepEqual([found[1].type, found[1].gravite, found[1].valeurs.ms, found[1].valeurs.changement], ['gel', 'grave', 13_000, null]);
    // Plus court dans la minute : compté dans l'entrée du gel de 13 s
    clock.t += 5000;
    m.freeze(1200, 'vol');
    assert.equal(found.length, 2);
    assert.deepEqual([found[1].fois, found[1].valeurs.ms, found[1].valeurs.msMax], [2, 13_000, 13_000]);
    // Changement de vue vu à l'image même du gel (fait pendant le gel) : joint, 0 s avant
    clock.t += 120_000;
    m.change('vue', 'cabine');
    m.freeze(1300, 'vol');
    assert.equal(found.length, 3);
    assert.deepEqual(found[2].valeurs.changement, { quoi: 'vue', detail: 'cabine', secondesAvant: 0 });
    // Gel de 1 s tout juste : pas un gel
    clock.t += 120_000;
    m.freeze(1000, 'vol');
    assert.equal(found.length, 3);
});

test('US-135 : hors vol (hangar, départ, choix de la carte), gel de plus de 1 s : alerte ; plus de 5 s : grave', () => {
    const t = monitor(gelContext);
    t.m.freeze(1500, 'hangar');
    t.m.freeze(1500, 'depart');
    t.m.freeze(1500, 'carte');
    t.m.freeze(1500, 'aerodrome');
    assert.deepEqual(t.found.map((e) => [e.type, e.gravite, e.valeurs.etape]), [['gel', 'alerte', 'hangar']]);
    assert.equal(t.found[0].fois, 4, 'même gravité dans la minute : comptés');
    assert.equal(t.snaps.length, 0, 'alerte : pas d\'instantané');
    t.m.freeze(6000, 'hangar');
    assert.deepEqual(t.found.map((e) => e.gravite), ['alerte', 'grave']);
    assert.equal(t.snaps.length, 1);
    // Image entre deux étapes (départ -> vol) : la plus douce des deux ; plus de 5 s : grave
    const u = monitor(gelContext);
    u.m.freeze(1500, 'vol', 'depart');
    assert.deepEqual(u.found.map((e) => [e.gravite, e.valeurs.etape]), [['alerte', 'depart -> vol']]);
    u.m.freeze(5200, 'vol', 'depart');
    assert.deepEqual(u.found.map((e) => e.gravite), ['alerte', 'grave']);
});

test('US-135 : aucun gel au chargement, au menu, à l\'écran du crash, au rejeu, ni à l\'image qui en sort', () => {
    const t = monitor(gelContext);
    for (const [phase, before] of [['chargement', 'chargement'], ['menu', 'menu'], ['crash', 'crash'], ['rejeu', 'rejeu'],
        ['vol', 'crash'], ['vol', 'rejeu'], ['hangar', 'chargement'], ['vol', 'chargement'], ['hangar', 'menu'], ['crash', 'vol']]) {
        t.m.freeze(13_000, phase, before);
    }
    assert.deepEqual(t.types(), []);
    // Cas normal voisin : même gel en plein vol, noté
    t.m.freeze(13_000, 'vol', 'vol');
    assert.deepEqual(t.types(), ['gel']);
});

test('US-135 : image-longue déjà notée dans la minute, image plus longue ensuite : durée la plus longue gardée avec la première', () => {
    const { m, clock, found } = monitor();
    clock.t += THRESHOLDS.frame.settle * 1000 + 1;
    m.frame(59, true);
    clock.t += 20_000;
    m.frame(13_233, true);
    m.frame(80, true);
    assert.equal(found.length, 1);
    assert.deepEqual([found[0].valeurs.ms, found[0].valeurs.msMax, found[0].fois], [59, 13_233, 3]);
    // (rapport réduit pour l'envoi : la durée la plus longue y reste)
    assert.equal(anonymize(found[0]).valeurs.msMax, 13_233);
});

// Vignette : luminances par case
const frame = (index, value, { turn = 0, nan = 0, aberrant = 0 } = {}) => ({ luma: new Float32Array(576).fill(value), nan, aberrant, index, turn });

test('rendu : NaN et valeurs aberrantes en sortie, erreurs WebGL', () => {
    const { m, types, found } = monitor();
    m.output(frame(1, 0.5));
    assert.deepEqual(types(), []);
    m.output(frame(2, 0.5, { nan: 3 }));
    m.output(frame(3, 0.5, { aberrant: 1 }));
    m.webglError(1282);
    assert.deepEqual(types(), ['sortie-nan', 'sortie-aberrante', 'erreur-webgl']);
    assert.equal(found[0].gravite, 'grave');
});

// US-157 : la sonde relit l'image par groupes de 32 ; une image fautive est lue jusqu'à ~35 images plus tard. Son anomalie
// est datée et décrite par l'image fautive (at : instant et contexte pris à cette image ; apres : images entre elle et sa
// lecture), pas par la lecture
const round1 = (x) => Math.round(x * 10) / 10;
test('US-157 : sortie-nan et sortie-aberrante relues après coup, datées de l\'image fautive (instant, contexte, images après)', () => {
    for (const [kind, type] of [['nan', 'sortie-nan'], ['aberrant', 'sortie-aberrante']]) {
        const { m, clock, found } = monitor(() => ({ carte: 'lecture' }));
        const at = { t: clock.t - 580, contexte: { carte: 'image fautive', phase: 'vol' } };
        m.output({ ...frame(7, 0.5, { [kind]: 3 }), at, apres: 35 });
        assert.equal(found.length, 1, type);
        const entry = found[0];
        assert.equal(entry.type, type);
        assert.equal(entry.t, round1((clock.t - 580) / 1000), `${type} : instant de l'image fautive, pas de la lecture`);
        assert.deepEqual(entry.contexte, at.contexte, `${type} : contexte de l'image fautive`);
        assert.equal(entry.imagesApres, 35, `${type} : images entre l'image fautive et sa lecture`);
        // (sans datation, image relue aussitôt : instant et contexte de la lecture)
        const now = monitor(() => ({ carte: 'lecture' }));
        now.m.output(frame(7, 0.5, { [kind]: 3 }));
        assert.equal(now.found[0].t, round1(now.clock.t / 1000));
        assert.deepEqual(now.found[0].contexte, { carte: 'lecture' });
        assert.equal(now.found[0].imagesApres, undefined);
    }
});

test('scintillement : image qui alterne à caméra stable relevée ; mouvement régulier, rotation rapide et éclair isolé ignorés', () => {
    const { m, types } = monitor();
    let i = 0;
    // mouvement régulier : la luminance monte doucement (dérivée seconde nulle)
    for (let k = 0; k < 60; k++) m.output(frame(++i, 0.3 + k * 0.01));
    // éclair isolé toutes les 20 images
    for (let k = 0; k < 60; k++) m.output(frame(++i, k % 20 === 0 ? 3 : 0.4));
    // alternance, mais caméra qui tourne vite
    for (let k = 0; k < 60; k++) m.output(frame(++i, k % 2 ? 0.2 : 1, { turn: 2 }));
    // images non consécutives (groupe sauté) : pas jugé à travers
    for (let k = 0; k < 60; k++) m.output(frame((i += 2), k % 2 ? 0.2 : 1));
    assert.deepEqual(types(), []);
    // scintillement : une image sur deux plus claire, caméra stable (30 images, comme avant US-157 : chaque image jugée,
    // alerte dès 11 images : tests/sonde-scintillement.test.js)
    for (let k = 0; k < 30; k++) m.output(frame(++i, k % 2 ? 0.3 : 0.6));
    assert.deepEqual(types(), ['scintillement']);
});

test('nuages remis à zéro en vol sans raison attendue', () => {
    const { m, types } = monitor();
    m.cloudReset(true);
    assert.deepEqual(types(), []);
    m.cloudReset(false);
    assert.deepEqual(types(), ['nuages-remis-a-zero']);
});

// Pas de physique : avion à 50 m/s vers +x
const tick = (over = {}) => ({ dt: 1 / 120, aircraft: 'c172', before: { p: [0, 100, 0], v: [50, 0, 0] }, p: [50 / 120, 100, 0], v: [50, 0, 0],
    load: 1, ground: 0, crashed: false, onGround: false, ...over });

test('physique : NaN, vitesse, accélération, charge, téléportation, sous le sol ; vol normal et crash muets', () => {
    const { m, clock, types } = monitor();
    for (let k = 0; k < 600; k++) m.physics(tick());
    m.physics(tick({ crashed: true, p: [NaN, 0, 0] }));
    assert.deepEqual(types(), []);
    m.physics(tick({ v: [NaN, 0, 0] }));
    m.physics(tick({ v: [200, 0, 0] }));
    m.physics(tick({ load: 14 }));
    m.physics(tick({ p: [80, 100, 0] }));
    for (let k = 0; k < 3; k++) m.physics(tick({ v: [50 + 5, 0, 0] }));   // (+5 m/s en 1/120 s : 61 g, trois pas de suite)
    for (let k = 0; k < 120; k++) m.physics(tick({ p: [0, -5, 0], before: { p: [0, -5, 0], v: [50, 0, 0] } }));
    clock.t += 1000;
    assert.deepEqual(types().sort(), ['acceleration-impossible', 'charge-impossible', 'physique-nan', 'sous-le-sol', 'teleportation', 'vitesse-impossible']);
    // F-15 à 400 m/s et 8 g : normal
    const f = monitor();
    for (let k = 0; k < 120; k++) f.m.physics(tick({ aircraft: 'f15', v: [400, 0, 0], before: { p: [0, 100, 0], v: [400, 0, 0] }, p: [400 / 120, 100, 0], load: 8 }));
    assert.deepEqual(f.types(), []);
});

test('pas de physique manqués : plus d\'une seconde perdue en une minute', () => {
    const { m, clock, types } = monitor();
    for (let k = 0; k < 5; k++) { clock.t += 5000; m.missed(0.15); }
    assert.deepEqual(types(), []);
    for (let k = 0; k < 4; k++) { clock.t += 1000; m.missed(0.2); }
    assert.deepEqual(types(), ['pas-manques']);
});

// Rapport v590 (05/12/2026) : « pas-manques », 3,9 s perdues, juste après une réapparition suivant un crash. Le temps
// d'une image est celui écoulé depuis l'image d'avant : la première image jugée après des images qui ne l'étaient pas
// (écran du crash, départ, rejeu) ou après une page cachée (aucune image) porte du temps passé hors du vol jugé
const frames = ({ m, clock }) => (seconds, judged = true, ms = 16) => { clock.t += ms; m.missed(seconds, judged); };

test('pas manqués : l\'image de la réapparition après un crash n\'est pas comptée, les longues images qui la suivent si', () => {
    const t = monitor(), frame = frames(t);
    for (let k = 0; k < 60; k++) frame(0);
    for (let k = 0; k < 300; k++) frame(0, false);   // écran du crash, 5 s : images non jugées
    frame(3.9, true, 4000);                          // réapparition : première image jugée, 4 s après la précédente
    for (let k = 0; k < 60; k++) frame(0);
    assert.deepEqual(t.types(), [], 'image de la réapparition comptée');
    // De vraies longues images juste après l'image de la réapparition : comptées
    const u = monitor(), next = frames(u);
    for (let k = 0; k < 300; k++) next(0, false);
    next(3.9, true, 4000);
    next(1.2, true, 1300);                           // deuxième image jugée : vraie longue image en vol
    assert.deepEqual(u.types(), ['pas-manques']);
    assert.equal(u.found[0].valeurs.perdues, 1.2);
});

test('pas manqués : page de nouveau visible (aucune image pendant qu\'elle était cachée), première image non comptée', () => {
    const t = monitor(), frame = frames(t);
    for (let k = 0; k < 60; k++) frame(0);
    t.m.transition();                                // visibilitychange
    frame(3.9, true, 4000);
    for (let k = 0; k < 60; k++) frame(0);
    assert.deepEqual(t.types(), []);
    frame(1.5, true, 1600);                          // vraie longue image ensuite : comptée
    assert.deepEqual(t.types(), ['pas-manques']);
});

test('pas manqués : cas normal voisin, une longue image en plein vol sans transition est comptée', () => {
    const t = monitor(), frame = frames(t);
    for (let k = 0; k < 60; k++) frame(0);
    frame(3.9, true, 4000);
    assert.deepEqual(t.types(), ['pas-manques']);
    assert.equal(t.found[0].valeurs.perdues, 3.9);
});

test('chargement : fichier en échec, lent, essais en rafale, CDN', () => {
    const { m, clock, types } = monitor();
    m.net('reseau-fini', { url: 'asset/a.glb', ms: 800 });
    assert.deepEqual(types(), []);
    m.net('reseau-echec', { url: 'asset/b.glb', status: 404, ms: 20, attempts: 3 });
    m.net('reseau-echec', { url: 'asset/c.glb', status: 404, ms: 20, attempts: 3 });
    m.net('reseau-fini', { url: 'asset/d.glb', ms: 30_000 });
    for (let k = 0; k <= THRESHOLDS.net.retries.count; k++) { clock.t += 1000; m.net('reseau-essai', { url: 'asset/e.glb' }); }
    m.cdn('arbres', 'Failed to fetch');
    assert.deepEqual(types(), ['fichier-echec', 'fichier-echec', 'fichier-lent', 'essais-rafale', 'cdn-indisponible']);
});

test('CDN : gravité donnée par le service (voix : repli qui marche, « info »), sinon celle de KINDS', () => {
    const { m } = monitor();
    m.cdn('arbres', 'Failed to fetch');
    m.cdn('voix', 'Failed to fetch', 'info');
    m.cdn('voix', 'Failed to fetch', 'info');   // (même service : compté dans fois, pas une seconde anomalie)
    assert.deepEqual(m.entries.map((e) => [e.valeurs.service, e.gravite, e.fois]), [['arbres', 'alerte', 1], ['voix', 'info', 2]]);
});

test('multijoueur : messages refusés, saccades d\'un avion distant, débit anormal', () => {
    const { m, clock, types } = monitor();
    m.rejected(5);
    for (let k = 0; k < 200; k++) m.remoteStep('a', 5, 300, 1 / 60);   // (vol régulier à 300 m/s)
    m.remoteRate('a', 35, 5);
    assert.deepEqual(types(), []);
    clock.t += 1000;
    m.rejected(THRESHOLDS.multi.rejected.count);
    for (let k = 0; k <= THRESHOLDS.multi.jerk.count; k++) { clock.t += 500; m.remoteStep('b', 400, 100, 1 / 60); }
    m.remoteRate('c', 300, 5);
    assert.deepEqual(types(), ['messages-rejetes', 'saccade-distant', 'debit-anormal']);
});

test('erreurs JavaScript : chaque message noté une fois par période ; grave au-delà de 5 messages différents', () => {
    const { m, found } = monitor();
    m.error('erreur-js', 'a');
    m.error('erreur-js', 'a');
    m.error('promesse-rejetee', 'b');
    assert.equal(found.length, 2);
    for (const x of ['c', 'd', 'e', 'f']) m.error('erreur-js', x);
    assert.equal(found.at(-1).gravite, 'grave');
    assert.equal(found[0].gravite, 'alerte');
});

test('rapport anonyme : liste fermée de champs, adresses sans hôte, taille bornée ; regroupement', () => {
    const { m, found } = monitor(() => ({ version: 544, appareil: 'ordinateur', carte: 'mer', avion: 'f15', pseudo: 'Secret', partie: 'ABCDEF', ip: '1.2.3.4',
        reglages: { preset: 'haut', motDePasse: 'x' }, position: [1, 2, 3] }));
    m.net('reseau-echec', { url: 'https://exemple.github.io/ESME/asset/b.glb?h=12', status: 404 });
    const r = anonymize(found[0]);
    const text = JSON.stringify(r);
    for (const secret of ['Secret', 'ABCDEF', '1.2.3.4', 'motDePasse', 'exemple.github.io', '?h=']) assert.ok(!text.includes(secret), secret);
    assert.equal(r.valeurs.url, 'ESME/asset/b.glb');
    assert.deepEqual(r.contexte.reglages, { preset: 'haut' });
    const payload = reportPayload({ ...found[0], valeurs: { long: 'x'.repeat(10_000), liste: Array(100).fill('y'.repeat(150)) } }, 'session1');
    assert.ok(payload.length <= MAX_REPORT_BYTES);
    assert.equal(browserName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36'), 'Chrome 141 / Windows');
    const messages = [
        { session: 's1', rapport: { type: 'scintillement', gravite: 'grave', fois: 2, contexte: { appareil: 'ordinateur', version: 544, carte: 'mer' } } },
        { session: 's2', rapport: { type: 'scintillement', gravite: 'grave', fois: 1, contexte: { appareil: 'ordinateur', version: 544, carte: 'ville' } } },
        { session: 's3', rapport: { type: 'scintillement', gravite: 'grave', fois: 1, contexte: { appareil: 'téléphone iOS', version: 544 } } },
        { session: 's1', rapport: { type: 'fichier-echec', gravite: 'alerte', fois: 1, contexte: { appareil: 'ordinateur', version: 543 } } },
        { bizarre: true },
    ];
    const groups = groupReports(messages);
    assert.equal(groups.length, 3);
    assert.equal(groups[0].type, 'scintillement');
    assert.equal(groups[0].sessions, 2);
    assert.equal(groups[0].fois, 3);
    assert.deepEqual(groups[0].cartes.sort(), ['mer', 'ville']);
});

test('envoi automatique (ReportSender) puis récupération groupée (tools/rapports.mjs) par un relais local', async () => {
    const { startRelay } = await import('./e2e/relais-local.js');
    const { ReportSender } = await import('../js/ReportSender.js');
    const { collect } = await import('../tools/rapports.mjs');
    const relay = await startRelay();
    try {
        const sender = new ReportSender({ brokers: [relay.url], version: 544 });
        const { found } = monitor(() => ({ version: 544, appareil: 'ordinateur', carte: 'campagne', avion: 'c172', pseudo: 'Secret' }));
        const m2 = new AnomalyMonitor({ now: () => 0, context: () => ({ version: 544, appareil: 'ordinateur', pseudo: 'Secret' }), onAnomaly: (e) => found.push(e) });
        m2.contextLost('test');
        m2.error('erreur-js', 'x');
        assert.equal(await sender.send(found[0]), true);
        assert.equal(await sender.send(found[0]), false);   // (un rapport par type et par session)
        assert.equal(await sender.send(found[1]), true);
        const topics = [...relay.retained.keys()];
        assert.equal(topics.length, 2);
        assert.ok(topics.every((t) => t.startsWith(`${REPORT_TOPIC}/544/`)));
        assert.ok(![...relay.retained.values()].some((p) => p.toString().includes('Secret')));
        const messages = await collect({ brokers: [relay.url], seconds: 1 });
        assert.equal(messages.length, 2);
        assert.ok(messages.every((x) => x.session === sender.session));
        assert.deepEqual(groupReports(messages).map((g) => g.type).sort(), ['contexte-perdu', 'erreur-js']);
    } finally {
        await relay.close();
    }
});

test('US-135 : gel envoyé par l\'envoi automatique ; un gel plus long que le dernier envoyé part aussi, pas un plus court', async () => {
    const { startRelay } = await import('./e2e/relais-local.js');
    const { ReportSender } = await import('../js/ReportSender.js');
    const { collect } = await import('../tools/rapports.mjs');
    const relay = await startRelay();
    try {
        const sender = new ReportSender({ brokers: [relay.url], version: 767 });
        const { m, clock, found } = monitor(gelContext);
        m.freeze(1500, 'vol');
        clock.t += 20_000;
        m.freeze(13_233, 'vol');
        clock.t += 61_000;
        m.freeze(1200, 'vol');
        assert.deepEqual(found.map((e) => e.valeurs.ms), [1500, 13_233, 1200]);
        assert.equal(await sender.send(found[0]), true);
        assert.equal(await sender.send(found[1]), true, 'gel plus long que le premier : envoyé');
        assert.equal(await sender.send(found[2]), false, 'gel plus court que le plus long envoyé : gardé');
        const messages = await collect({ brokers: [relay.url], seconds: 1 });
        assert.deepEqual(messages.map((x) => x.rapport.valeurs.ms).sort((a, b) => a - b), [1500, 13_233]);
        assert.ok(messages.every((x) => x.rapport.type === 'gel' && x.rapport.gravite === 'grave' && x.rapport.contexte.vue === 'cabine'));
    } finally {
        await relay.close();
    }
});

// US-155 (iPhone 16 Pro, F-15 sur Provence, 16/12/2026) : cadence basse qui dure, jamais notée (le diagnostic ne voyait que
// les images isolées et la chute relative « chute-ifs »). Seuils validés par Milan le 16/12/2026 (THRESHOLDS.cadence) : en
// vol, moyenne glissante sous 30 i/s pendant plus de 10 s = alerte, sous 20 i/s = grave ; hors vol, information.
// Moniteur nourri une fois par seconde, comme js/sim/Diagnostic.js (anomalySecond) : cadence(i/s, étape, options)
const cadenceContext = () => ({ version: 955, appareil: 'téléphone iOS', carte: 'provence', avion: 'f15', vue: 'cabine', phase: 'vol', reglages: { preset: 'bas', auto: true } });
const MESURES = { js: 19, appels: 420, triangles: 1800, resolution: 1.5, taille: '402x874', preset: 'bas', auto: true, qualite: 'auto (bas)',
    nuages: '0.5 leger', carte: 'provence', avion: 'f15', vue: 'cabine' };
// secondes de cadence `fps` à l'étape `phase` (une mesure par seconde) ; rend les entrées notées pendant ce temps
function cadenceSeconds(t, seconds, fps, phase = 'vol', options = {}) {
    const before = t.found.length;
    for (let i = 0; i < seconds; i++) {
        t.clock.t += 1000;
        t.m.cadence(fps, phase, { mesures: MESURES, ...options });
    }
    return t.found.slice(before);
}

test('US-155 : en vol, moyenne sous 30 i/s plus de 10 s : alerte ; sous 20 i/s : grave (instantané) ; 10 s tout juste : rien', () => {
    const t = monitor(cadenceContext);
    assert.deepEqual(cadenceSeconds(t, 10, 25), [], '10 s à 25 i/s : pas encore plus de 10 s');
    const [alerte] = cadenceSeconds(t, 1, 25);
    assert.ok(alerte, '11e seconde à 25 i/s : alerte');
    assert.deepEqual([alerte.type, alerte.famille, alerte.gravite, alerte.valeurs.ifs, alerte.valeurs.seuil], ['cadence-basse', 'performance', 'alerte', 25, 30]);
    assert.equal(t.snaps.length, 0, 'alerte : pas d\'instantané');
    // Plus bas encore, dans la même minute : grave, entrée à elle (pas comptée dans l'alerte), instantané
    // (moyenne des 10 dernières secondes sous 20 i/s à la 6e seconde à 15 i/s : (4 × 25 + 6 × 15) / 10 = 19)
    const graves = cadenceSeconds(t, 11, 15);
    assert.deepEqual(graves.map((e) => [e.type, e.gravite, e.valeurs.ifs, e.valeurs.seuil]), [['cadence-basse', 'grave', 19, 20]]);
    assert.equal(t.snaps.length, 1, 'grave : instantané');
    assert.equal(t.snaps[0].type, 'cadence-basse');
    // 30 i/s tout juste, 20 i/s tout juste : pas sous le seuil
    const u = monitor(cadenceContext);
    assert.deepEqual(cadenceSeconds(u, 30, 30), []);
    const v = monitor(cadenceContext);
    assert.deepEqual(cadenceSeconds(v, 30, 20).map((e) => e.gravite), ['alerte']);
    // Moyenne glissante : des images à 60 et à 10 en alternance (35 i/s en moyenne) : rien
    const w = monitor(cadenceContext);
    for (let i = 0; i < 30; i++) cadenceSeconds(w, 1, i % 2 ? 60 : 10);
    assert.deepEqual(w.types(), []);
});

test('US-155 : reprise : cadence remontée, rien de plus ; nouvelle chute : de nouveau plus de 10 s sous le seuil avant une anomalie', () => {
    const t = monitor(cadenceContext);
    cadenceSeconds(t, 60, 60);
    // Chute courte (5 s à 15 i/s) dans un vol à 60 i/s : moyenne des 10 s à 37,5 : rien
    assert.deepEqual(cadenceSeconds(t, 5, 15), []);
    cadenceSeconds(t, 20, 60);
    // Vraie chute de 60 à 15 i/s : alerte quand la moyenne des 10 dernières secondes passe sous 30 (7e seconde : 28,5),
    // grave sous 20 (9e seconde : 19,5)
    assert.deepEqual(cadenceSeconds(t, 9, 15).map((e) => [e.gravite, e.valeurs.ifs]), [['alerte', 28.5], ['grave', 19.5]]);
    // Toujours à 15 i/s : la suivante plus de 10 s après seulement, comptée dans l'entrée de la grave (même minute)
    assert.deepEqual(cadenceSeconds(t, 10, 15), []);
    assert.deepEqual(t.found.map((e) => e.fois), [1, 1]);
    cadenceSeconds(t, 1, 15);
    assert.deepEqual(t.found.map((e) => e.fois), [1, 2]);
    // Cadence remontée pendant plus d'une minute : rien de plus
    assert.deepEqual(cadenceSeconds(t, 70, 60), []);
    // Nouvelle chute : rien tant que la moyenne des 10 dernières secondes reste au-dessus du seuil ((4 × 60 + 6 × 15) / 10
    // = 33), puis alerte et grave, entrées nouvelles (plus d'une minute après les premières)
    assert.deepEqual(cadenceSeconds(t, 6, 15), []);
    assert.deepEqual(cadenceSeconds(t, 3, 15).map((e) => e.gravite), ['alerte', 'grave']);
    assert.equal(t.found.length, 4);
});

test('US-155 : hors vol (hangar, départ, carte, aérodrome, menu, chargement) : information ; crash, rejeu, onglet caché, temps accéléré, sortie du chargement : pas jugés', () => {
    for (const phase of ['hangar', 'depart', 'carte', 'aerodrome', 'menu', 'chargement']) {
        const t = monitor(cadenceContext);
        const found = cadenceSeconds(t, 11, 12, phase);
        assert.deepEqual(found.map((e) => [e.type, e.gravite, e.valeurs.etape]), [['cadence-basse', 'info', phase]], phase);
        assert.equal(t.snaps.length, 0, `${phase} : pas d'instantané`);
    }
    for (const phase of ['crash', 'rejeu']) assert.deepEqual(cadenceSeconds(monitor(cadenceContext), 30, 12, phase), [], phase);
    // Fenêtre à cheval sur le départ et le vol : la plus douce des deux (information)
    const t = monitor(cadenceContext);
    cadenceSeconds(t, 5, 12, 'depart');
    assert.deepEqual(cadenceSeconds(t, 6, 12, 'vol').map((e) => [e.gravite, e.valeurs.etape]), [['info', 'depart -> vol']]);
    // Seconde non jugée (onglet caché, temps accéléré, première seconde après l'écran de chargement : judged faux) : la
    // mesure repart de zéro
    const u = monitor(cadenceContext);
    cadenceSeconds(u, 6, 12);
    cadenceSeconds(u, 1, 0, 'vol', { judged: false });
    assert.deepEqual(cadenceSeconds(u, 10, 12), [], 'plus de 10 s jugées de suite exigées');
    assert.deepEqual(cadenceSeconds(u, 1, 12).map((e) => e.gravite), ['grave']);
    // Page de nouveau visible ou réponse à une boîte confirm() (transition) : aussi
    const v = monitor(cadenceContext);
    cadenceSeconds(v, 8, 12);
    v.m.transition();
    assert.deepEqual(cadenceSeconds(v, 8, 12), []);
    // Changement de résolution ou de préréglage (settle : la résolution automatique en fait toutes les 5 s quand la cadence
    // est basse) : la mesure continue, l'anomalie est notée
    const w = monitor(cadenceContext);
    for (let i = 0; i < 3; i++) { cadenceSeconds(w, 4, 12); w.m.settle(); }
    assert.deepEqual(w.types(), ['cadence-basse']);
});

test('US-155 : limite d\'images du joueur (30 i/s : Bas, Très bas, menu) : seuil à 90 % de la limite quand elle est plus basse', () => {
    const t = monitor(cadenceContext);
    assert.deepEqual(cadenceSeconds(t, 30, 29, 'vol', { cap: 30 }), [], 'limité à 30, 29 i/s : pas une alerte');
    const [e] = cadenceSeconds(t, 11, 26, 'vol', { cap: 30 });
    assert.deepEqual([e.gravite, e.valeurs.seuil, e.valeurs.limite], ['alerte', 27, 30]);
    // Limite à 60 ou sans limite : seuils de Milan
    const u = monitor(cadenceContext);
    assert.deepEqual(cadenceSeconds(u, 11, 29, 'vol', { cap: 60 }).map((x) => x.valeurs.seuil), [30]);
    // Grave : 20 i/s, sous 90 % de toute limite proposée
    const v = monitor(cadenceContext);
    assert.deepEqual(cadenceSeconds(v, 11, 19, 'vol', { cap: 30 }).map((x) => [x.gravite, x.valeurs.seuil]), [['grave', 20]]);
});

test('US-155 : détail de la cause probable (JS, appels, triangles, résolution, qualité, nuages, carte, avion, vue) ; message au « vous »', async () => {
    const { cadenceMessage } = await import('../js/AnomalyMonitor.js');
    const t = monitor(cadenceContext);
    // 18 i/s (55,6 ms par image), 19 ms de JS : le processeur n'en prend qu'un tiers : carte graphique
    const [e] = cadenceSeconds(t, 11, 18);
    assert.equal(e.gravite, 'grave');
    assert.deepEqual(e.valeurs, {
        ifs: 18, min: 18, seuil: 20, limite: 0, secondes: 11, etape: 'vol',
        js: 19, appels: 420, triangles: 1800, resolution: 1.5, taille: '402x874', preset: 'bas', auto: true, qualite: 'auto (bas)',
        nuages: '0.5 leger', carte: 'provence', avion: 'f15', vue: 'cabine', partJs: 0.34, cause: 'carte graphique',
    });
    // JS de 45 ms par image à 18 i/s : processeur
    const u = monitor(cadenceContext);
    const [p] = cadenceSeconds(u, 11, 18, 'vol', { mesures: { ...MESURES, js: 45 } });
    assert.deepEqual([p.valeurs.cause, p.valeurs.partJs], ['processeur', 0.81]);
    // Moyennes des 10 dernières secondes (i/s, JS, appels de dessin) et plus faible cadence
    const v = monitor(cadenceContext);
    for (let i = 0; i < 11; i++) { v.clock.t += 1000; v.m.cadence(i % 2 ? 16 : 22, 'vol', { mesures: { ...MESURES, js: i % 2 ? 10 : 30, appels: 100 * i } }); }
    assert.deepEqual([v.found[0].valeurs.ifs, v.found[0].valeurs.min, v.found[0].valeurs.js, v.found[0].valeurs.appels], [19, 16, 20, 550]);
    // Rapport anonyme : le détail y reste en entier, sous la taille bornée
    const anon = anonymize(e);
    assert.deepEqual(anon.valeurs, e.valeurs);
    assert.ok(reportPayload(e, 'abc').length <= MAX_REPORT_BYTES);
    // Message au joueur : au « vous », cadence mesurée, que faire ; grave : où voir le détail
    const grave = cadenceMessage(e), alerte = cadenceMessage({ ...e, gravite: 'alerte', valeurs: { ...e.valeurs, ifs: 25 } });
    assert.match(grave, /18 images par seconde/);
    assert.match(grave, /\bvous\b/i);
    assert.match(grave, /Paramètres/);
    assert.match(grave, /panneau P/);
    assert.match(alerte, /25 images par seconde/);
    assert.match(alerte, /\bvous\b/i);
    assert.doesNotMatch(`${grave} ${alerte}`, /\btu\b|\bton\b|\btes\b/i, 'jamais de tutoiement');
    // Qualité déjà au plus bas : autre conseil
    assert.match(cadenceMessage({ ...e, valeurs: { ...e.valeurs, preset: 'tresbas' } }), /déjà au plus bas/);
    // Information (hors vol) : aucun message
    assert.equal(cadenceMessage({ ...e, gravite: 'info' }), null);
});

test('US-155 : envoi automatique : une cadence-basse grave part même après l\'alerte du même type ; pas deux graves', async () => {
    const { startRelay } = await import('./e2e/relais-local.js');
    const { ReportSender } = await import('../js/ReportSender.js');
    const relay = await startRelay();
    try {
        const sender = new ReportSender({ brokers: [relay.url], version: 955 });
        const t = monitor(cadenceContext);
        const [alerte] = cadenceSeconds(t, 11, 25);
        const [grave] = cadenceSeconds(t, 11, 15);
        t.clock.t += 61_000;
        const [grave2] = cadenceSeconds(t, 11, 12);
        assert.deepEqual([alerte, grave, grave2].map((e) => e.gravite), ['alerte', 'grave', 'grave']);
        assert.equal(await sender.send(alerte), true);
        assert.equal(await sender.send(grave), true, 'grave après l\'alerte du même type : envoyée');
        assert.equal(await sender.send(grave2), false, 'seconde grave du même type : gardée');
    } finally {
        await relay.close();
    }
});

test('sonde de l\'image : défilement du sol compté comme mouvement de la caméra (passage bas et rapide : pas de scintillement jugé)', async () => {
    const { OutputProbePass } = await import('../js/OutputProbe.js');
    const { PerspectiveCamera } = await import('three');
    const motion = (height, step) => {
        const probe = new OutputProbePass();
        probe.camera = new PerspectiveCamera();
        probe.groundHeight = () => 0;
        probe.camera.position.set(0, height, 0);
        probe.camera.updateMatrixWorld();
        probe._turn();
        probe.camera.position.z -= step;
        probe.camera.updateMatrixWorld();
        const turn = probe._turn();
        probe.dispose();
        return turn;
    };
    const limit = THRESHOLDS.flicker.turn;
    // 187 kt à 30 images/s (3,2 m par image) à 16 m au-dessus de la mer : le sol défile, jugement suspendu
    assert.ok(motion(16, 3.2) > limit);
    // 100 kt à 60 images/s à 4 500 ft : sol presque immobile, jugé
    assert.ok(motion(1370, 0.86) < limit);
});

// Lot 11 (pannes programmables, règle commune du lot : diagnostic continu sans anomalie nouvelle) : vol au banc du modèle
// réaliste, systèmes, pannes et lectures des instruments branchés comme simulator.js (systemsTick : pannes, systèmes,
// copies dans le modèle de vol, lectures), moniteur nourri à chaque pas comme js/sim/Diagnostic.js (anomalyAfterTick).
// Chaque panne du Cessna active tour à tour (instrument figé, moteur arrêté volontairement, gyros qui dérivent, tension
// qui tombe, pression d'impact nulle) : aucune anomalie, aucune lecture NaN ou infinie
test('lot 11 : chaque panne du Cessna active tour à tour : aucune anomalie, aucune lecture NaN ou infinie', () => {
    const STEP = 1 / 120, QNH = 1013.25;
    const cases = [];
    const entryOf = (id) => catalogFor('c172').find((e) => e.id === id);
    for (const entry of catalogFor('c172')) {
        const values = Object.entries(entry.params ?? {})[0];
        if (!values) cases.push({ id: entry.id, params: {} });
        else if (entry.id === 'instrument') for (const v of values[1]) cases.push({ id: entry.id, params: { [values[0]]: v } });
        else cases.push({ id: entry.id, params: { [values[0]]: values[1][0] } });
    }
    cases.push({ id: 'pitot', params: { cause: 'insectes' }, descend: true });   // (pression d'impact nulle en descente)
    cases.push({ id: 'static', params: {}, altStatic: true });                   // (prise de secours ouverte)
    let zeroImpact = false;
    for (const c of cases) {
        const fixture = airborne(makeAircraft({ model: 'realiste' }), { altitude: 1500, speed: 50, throttle: 0.7 });
        const m = fixture.model;
        const failures = new Failures({ aircraft: 'c172', random: seededRandom(3) });
        const systems = new Systems();
        systems.failures = failures;
        systems.setWeather(30, -15);
        Object.assign(systems.switches, { land: true, taxi: true, pitotHeat: false, altStatic: Boolean(c.altStatic) });
        const readings = new InstrumentReadings({ gyros: new Gyros() });
        const random = seededRandom(4);
        const clock = { t: 100_000 };
        const found = [];
        const monitor = new AnomalyMonitor({ now: () => clock.t, onAnomaly: (e) => found.push(e) });
        assert.ok(failures.trigger(c.id, c.params), `${c.id} : déclenchée`);
        // (volets : levier sorti à 30° après la panne : un volet figé rentré, l'autre qui sort ; bloqués : rien ne bouge)
        if (entryOf(c.id).group === 'volets') {
            m.setFlapLevel(3);
            m.flapsPowered = systems.flapsPowered;   // (copiés aussi dans la boucle, après le pas, comme systemsTick)
            m.flapJammedSide = systems.flapJammedSide;
        }
        let previous = null;
        const what = `${c.id} ${JSON.stringify(c.params)}`;
        for (let i = 0; i < 40 * 120; i++) {
            // Pilote : ailes à plat, assiette selon la vitesse (plané si le moteur s'arrête), descente pour le Pitot bouché
            const a = attitude(fixture);
            const target = c.descend ? -8 : Math.max(-8, Math.min(8, (m.indicatedSpeed - 45) * 0.6));
            const rate = previous ? { bank: (a.bank - previous.bank) / STEP, pitch: (a.pitch - previous.pitch) / STEP } : { bank: 0, pitch: 0 };
            previous = a;
            m.controls.roll = Math.max(-1, Math.min(1, -2.5 * a.bank - 1.2 * rate.bank));
            m.controls.pitch = Math.max(-1, Math.min(1, 0.05 + 0.06 * (target - a.pitch * 180 / Math.PI) - 0.04 * rate.pitch * 180 / Math.PI));
            const before = { p: fixture.object.position.toArray(), v: m.velocity.toArray() };
            m.step(STEP);
            failures.tick(STEP, { heightFt: fixture.object.position.y / 0.3048, iasKt: m.indicatedSpeed / 0.514444, onGround: false });
            systems.update(STEP, c.descend ? 0 : 0.7, m.airspeed, m.rpm);
            m.enginePower = systems.power;
            m.mixture = systems.mixture ?? 1;
            m.intakeDensity = systems.intakeDensity ?? 1;
            m.flapsPowered = systems.flapsPowered;
            m.flapJammedSide = systems.flapJammedSide ?? null;
            const truth = { cas: m.calibratedSpeed, ias: m.indicatedSpeed, altitude: fixture.object.position.y, qnh: QNH, setting: QNH, deltaT: 0,
                flaps: m.flaps, verticalSpeed: m.velocity.y, roll: a.bank * 180 / Math.PI, pitch: a.pitch * 180 / Math.PI, heading: a.heading, rpm: systems.rpm };
            readings.update(STEP, truth, { failures, systems, random });
            monitor.physics({ dt: STEP, aircraft: 'c172', before, p: fixture.object.position.toArray(), v: m.velocity.toArray(),
                load: m.loadFactor ?? 1, ground: 0, crashed: m.crashed, onGround: m.onGround });
            clock.t += STEP * 1000;
            const g = readings.gyros.indicate(truth.roll, truth.pitch, truth.heading);
            const read = [readings.readIas(truth.ias), readings.readAltimeter(altimeterReading(truth.altitude, QNH, QNH)),
                readings.readVerticalSpeed(truth.verticalSpeed), readings.readRpm(systems.rpm), g.roll, g.pitch, g.heading,
                systems.volts, systems.amps, systems.ammeterNeedle, systems.suctionInHg, systems.oilPsi, systems.oilTempF, systems.power,
                ...Object.values(readings.sampleFields(truth))];
            if (!read.every(Number.isFinite)) assert.fail(`${what} : lecture non finie au pas ${i} : ${read}`);
            if (c.descend && readings.readings.ias === 0) zeroImpact = true;
        }
        assert.equal(m.crashed, false, `${what} : pas d'écrasement au banc`);
        assert.deepEqual(found.map((e) => e.type), [], `${what} : aucune anomalie`);
        if (c.id === 'engine') assert.equal(systems.running, false, 'moteur arrêté volontairement');
        if (c.id === 'flapsSplit') assert.deepEqual(m.flapsSide, [0, 1], 'volet gauche figé rentré, droit sorti');
        if (c.id === 'flapsJam') assert.equal(m.flaps, 0, 'volets bloqués rentrés');
    }
    assert.ok(zeroImpact, 'pression d\'impact nulle atteinte (Pitot bouché en descente) : IAS lue 0, pas NaN');
    assert.ok(cases.length >= 22, `${cases.length} cas`);
});
