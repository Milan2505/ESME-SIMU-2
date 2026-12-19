// US-157 (sonde de l'image relue par groupes de 32 images consécutives, js/OutputProbe.js) : sensibilité de l'alerte
// « scintillement » face à celle d'avant US-157, seuils inchangés (js/AnomalyThresholds.js, flicker). Référence « avant » :
// la vraie sonde et le vrai moniteur de 3afa912 (tests/helpers/us157-avant/), branchés comme dans le jeu sur un faux
// contexte WebGL (tests/helpers/sonde-salves.js : relecture de three.js transcrite, barrière passée LAG images après sa
// pose). La sonde d'avant sautait des IMAGES une à une tant que sa relecture de 4 images était en cours : sa sensibilité
// dépendait de la cadence.
// - Banc (LAG 2 : 2 images sur 3 relues, taux mesuré, US-155 § 5) : images relues par suites de 4, 2 jugements par suite ;
//   plus courte salve alertée 35 images. C'est la sensibilité validée par test:anomalies (aucune fausse alerte).
// - Cadence basse (LAG 0 : relecture finie avant l'image suivante) : toutes les images relues et jugées ; plus courte salve
//   alertée 11 images.
// Depuis US-157, toutes les images sont relues, consécutives, à toute cadence. Jugées toutes, la plus courte salve alertée
// serait de 11 images partout ; une sur 2 : 23 images ; une sur 3 (FLICKER_EVERY, choix du 19/12/2026) : 35 images, la
// sensibilité du banc, à toute cadence (à cadence basse, 3 fois moins sensible qu'avant US-157).
// Salves d'alternance (0,3 / 0,6) au milieu d'un vol calme (0,4), décalées sur 12 images (2 cycles de l'ancienne sonde).
// NaN et valeurs aberrantes : toujours jugés image par image.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AnomalyMonitor } from '../js/AnomalyMonitor.js';
import { alertees, plusCourte, delais, relues } from './helpers/sonde-salves.js';

const BANC = 2, CADENCE_BASSE = 0;
const range = (list) => `${Math.min(...list)} à ${Math.max(...list)}`;

test('US-157 : au banc (2 images sur 3 relues avant), plus courte salve alertée de 35 images, comme la sonde d\'avant', async () => {
    const avant = { kind: 'avant', lag: BANC }, apres = { kind: 'apres', lag: BANC };
    // (régime du banc : l'ancienne sonde relit 2 images sur 3 ; la nouvelle toutes, sauf le groupe de 32 en cours)
    assert.equal(await relues(avant), 200, 'sonde d\'avant au banc : 200 images relues sur 300');
    assert.ok(await relues(apres) >= 300 - 32, 'sonde d\'aujourd\'hui : toutes les images relues');
    const table = [];
    for (const n of [10, 20, 30, 34, 35, 38, 42]) table.push(`${n} images : avant ${await alertees(avant, n)}/12, après ${await alertees(apres, n)}/12`);
    const message = table.join(' ; ');
    const minAvant = await plusCourte(avant), minApres = await plusCourte(apres);
    assert.equal(minAvant, 35, `référence d'avant (3afa912) : ${minAvant} (${message})`);
    assert.equal(minApres, minAvant, `plus courte salve alertée : ${minApres} images, ${minAvant} avant (${message})`);
    // (salves de 34 images au plus : jamais alertées, ni avant ni après ; 42 images : toujours)
    for (const n of [10, 20, 30, 34]) assert.equal(await alertees(apres, n), 0, `salve de ${n} images alertée : ${message}`);
    assert.equal(await alertees(apres, 42), 12, `salve de 42 images : ${message}`);
});

test('US-157 : à cadence basse (toutes les images relues avant), même sensibilité qu\'au banc ; avant, 11 images', async () => {
    const avant = { kind: 'avant', lag: CADENCE_BASSE }, apres = { kind: 'apres', lag: CADENCE_BASSE };
    assert.equal(await relues(avant), 300, 'sonde d\'avant à cadence basse : toutes les images relues');
    const minAvant = await plusCourte(avant), minApres = await plusCourte(apres);
    // (avant US-157, la sensibilité dépendait de la cadence : 11 images ici, 35 au banc)
    assert.equal(minAvant, 11, `référence d'avant (3afa912) à cadence basse : ${minAvant}`);
    assert.equal(minApres, 35, `plus courte salve alertée à cadence basse : ${minApres} images (35 au banc)`);
});

test('US-157 : alternance qui dure : image qui déclenche l\'alerte au même rang qu\'avant (banc)', async () => {
    const avant = await delais({ kind: 'avant', lag: BANC }), apres = await delais({ kind: 'apres', lag: BANC });
    const message = `image jugée : avant ${range(avant.jugee)}, après ${range(apres.jugee)} images ; alerte (lecture comprise) : `
        + `avant ${range(avant.alerte)}, après ${range(apres.alerte)} images`;
    // (rang de l'image fautive depuis le début de l'alternance ; l'alerte part ensuite à la lecture de son groupe de 32,
    // jusqu'à 32 + 3 images plus tard, datée de l'image fautive : tests/sonde-image.test.js)
    for (const d of apres.jugee) assert.ok(d >= Math.min(...avant.jugee) && d <= Math.max(...avant.jugee), message);
    apres.alerte.forEach((d, k) => assert.ok(d - apres.jugee[k] <= 32 + 3, message));
});

test('US-157 : NaN et valeurs aberrantes toujours relevés image par image (une seule image fautive, de tout rang)', () => {
    const CELLS = 32 * 18;
    const frame = (index, value, extra = {}) => ({ luma: new Float32Array(CELLS).fill(value), nan: 0, aberrant: 0, index, turn: 0, judged: true, ...extra });
    for (const bad of [57, 58, 59]) {
        for (const kind of ['nan', 'aberrant']) {
            const found = [];
            const m = new AnomalyMonitor({ now: () => 1e5, onAnomaly: (e) => found.push(e.type) });
            for (let i = 1; i <= 100; i++) m.output(frame(i, 0.4, i === bad ? { [kind]: 2 } : {}));
            assert.deepEqual(found, [kind === 'nan' ? 'sortie-nan' : 'sortie-aberrante'], `image ${bad}, ${kind}`);
        }
    }
});
