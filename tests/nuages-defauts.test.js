// Défauts provoqués et déterminisme du banc des nuages « zéro défaut » (tools/nuages/defauts.mjs ; docs/nuages-zero-defaut.md
// §3.3, §3.9) : ce qui se juge sans navigateur. La table des défauts (métriques attendues, admises avec leur raison), le
// critère « attendue vue » (3 fois la médiane des témoins et seuil passé), la dispersion et l'écart point à point de
// deux images. Les défauts eux-mêmes se jouent dans le moteur : node tools/nuages/defauts.mjs. tools/ n'est pas vu par
// ESLint : ce test garde aussi la syntaxe du module.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAUTS, aBouge, attendueVue, dispersion, ecartImages } from '../tools/nuages/defauts.mjs';
import { METRIQUES } from '../tools/nuages/metriques.mjs';
import * as sonde from '../tools/nuages/sonde.mjs';

test('table des défauts : métriques connues, jamais attendue et admise à la fois, chaque admise a sa raison', () => {
    const noms = Object.keys(DEFAUTS);
    assert.equal(noms.length, 10);
    for (const nom of noms) {
        const d = DEFAUTS[nom];
        assert.ok(d.description.length > 20, nom);
        assert.ok(d.attendues.length >= 1, `${nom} : aucune métrique attendue`);
        for (const m of [...d.attendues, ...Object.keys(d.admises)]) assert.ok(m in METRIQUES, `${nom} : métrique inconnue ${m}`);
        for (const m of d.attendues) assert.ok(!(m in d.admises), `${nom} : ${m} attendue et admise`);
        for (const [m, raison] of Object.entries(d.admises)) assert.ok(typeof raison === 'string' && raison.length >= 4, `${nom} : ${m} admise sans raison`);
    }
    // Chaque famille de métriques a au moins un défaut qui doit la faire monter
    const prouvees = new Set(noms.flatMap((n) => DEFAUTS[n].attendues));
    for (const m of ['scintillementFixe', 'scintillementMouvement', 'remisesInattendues', 'clignotementLointain', 'sautes', 'monteeIrregularite', 'trainees', 'traineesImages', 'pompage']) {
        assert.ok(prouvees.has(m), `${m} n'est l'attendue d'aucun défaut`);
    }
});

test('image figée : sans objet en vue cabine (la caméra tenue sort de la cabine), jouée en vue extérieure', () => {
    const d = DEFAUTS['image-figee'];
    for (const camera of ['cabine', 'changement']) assert.match(d.sansObjet({ camera }), /cabine/);
    assert.equal(d.sansObjet({ camera: 'exterieure' }), null);
    // Les autres défauts se jouent dans toutes les vues
    for (const nom of Object.keys(DEFAUTS)) if (nom !== 'image-figee') assert.equal(DEFAUTS[nom].sansObjet, undefined, nom);
});

test('métrique qui a bougé : au-delà de 2 fois l\'étendue des témoins, d\'un quart de leur médiane et de 0,05', () => {
    assert.equal(aBouge(1.2, [1, 1.01, 0.99]), false);
    assert.equal(aBouge(1.3, [1, 1.01, 0.99]), true);
    assert.equal(aBouge(0.7, [1, 1.01, 0.99]), true);
    // Témoins dispersés : la marge suit leur étendue
    assert.equal(aBouge(1.5, [1, 1.3, 0.9]), false);
    // Témoins à zéro : 0,05 au moins
    assert.equal(aBouge(0.04, [0, 0]), false);
    assert.equal(aBouge(0.06, [0, 0]), true);
    // Mesurée chez les témoins, sans objet avec le défaut (ou l'inverse) : bougé
    assert.equal(aBouge(null, [1, 1]), true);
    assert.equal(aBouge(1, [null, null]), true);
    assert.equal(aBouge(null, [null, null]), false);
});

test('attendue vue : au moins 3 fois la médiane des témoins, et son seuil passé', () => {
    const max = { limite: 1, sens: 'max' };
    assert.equal(attendueVue(4, [1, 1.1, 0.9], max), true);
    // Montée de 2,5 fois seulement : pas vue, même au-dessus du seuil
    assert.equal(attendueVue(2.5, [1, 1, 1], max), false);
    // 8 fois les témoins mais sous le seuil : le banc ne la signalerait pas
    assert.equal(attendueVue(0.8, [0.1, 0.1], max), false);
    // Témoins à zéro : seul le seuil compte
    assert.equal(attendueVue(3, [0, 0], max), true);
    assert.equal(attendueVue(0.5, [0, 0], max), false);
    // Métrique sans objet avec le défaut : pas vue
    assert.equal(attendueVue(null, [1, 1], max), false);
    // Métrique que le scénario ne juge pas (pas de seuil) : 3 fois les témoins et bougé
    assert.equal(attendueVue(0.7, [0.15, 0.16], null), true);
    assert.equal(attendueVue(0.4, [0.15, 0.16], null), false);
});

test('dispersion et écart point à point : étendue rapportée à la médiane, écart moyen et maximal de deux images', () => {
    const d = dispersion([7.689, 7.683, 7.672]);
    assert.ok(Math.abs(d.etendue - 0.017) < 1e-9 && Math.abs(d.relatif - 0.017 / 7.683) < 1e-9 && d.mediane === 7.683);
    assert.equal(dispersion([null, NaN]), null);
    assert.equal(dispersion([0, 0, 0]).relatif, 0);
    assert.equal(dispersion([0, 0, 0.2]).relatif, Infinity);
    // (valeurs sans objet écartées)
    assert.equal(dispersion([1, null, 3]).etendue, 2);
    const e = ecartImages(Float32Array.of(10, 20, 30, 40), Float32Array.of(10, 21, 30, 37));
    assert.deepEqual(e, { moyen: 1, max: 3 });
    assert.equal(ecartImages(new Uint8Array(4), new Uint8Array(5)), null);
    assert.equal(ecartImages(null, new Uint8Array(4)), null);
});

test('déterminisme : date et temps du jeu imposés à la première image de la stabilisation, les mêmes à chaque passage', () => {
    // (date de jour, loin de minuit : aucune bascule de date pendant une mesure ; temps du jeu positif)
    assert.equal(new Date(sonde.DATE_MESURE).toISOString(), '2026-06-21T12:00:00.000Z');
    assert.equal(sonde.TEMPS_JEU, 600);
});
