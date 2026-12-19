// US-157 (sonde de l'image relue par groupes de 32 images consécutives, js/OutputProbe.js) : sensibilité de l'alerte
// « scintillement » face à celle d'avant US-157, aux taux de relecture réels, seuils inchangés (js/AnomalyThresholds.js,
// flicker). Référence « avant » : la vraie sonde et le vrai moniteur de 3afa912 (tests/helpers/us157-avant/), branchés
// comme dans le jeu sur un faux contexte WebGL (tests/helpers/sonde-salves.js : relecture de three.js transcrite,
// barrière passée 0 ou 1 image après sa pose). La sonde d'avant sautait une IMAGE chaque fois que sa relecture de 4
// images n'était pas finie à l'image suivante.
// Taux réels (relevés « sonde : {lectures, images} » de l'e2e anomalies.spec, 58 check:full de ce poste du 12 au
// 19/12/2026, sorties/chaine/logs/check-full-*.log : 95 à 99 % des images relues, 98,5 % au milieu) : régimes joués ici,
// 96 % (une image sautée toutes les 25) et 99 % (toutes les 101), plus « toutes relues » (relecture finie avant l'image
// suivante).
// Avant US-157, dans ces trois régimes : plus courte salve alertée de 11 images. Depuis US-157, toutes les images sont
// relues, consécutives ; jugées toutes (FLICKER_EVERY = 1, js/AnomalyMonitor.js) : 11 images, et chaque salve alertée
// avant l'est encore, à la même image ou plus tôt ; une sur 2 : 23 images, une sur 3 : 35 (rouge ici).
// En information (docs/recherches/US-155-cadence-basse.md) : au taux de mesure-vol (2 images sur 3 relues, Intel, Bas
// non plafonné, pas dans les tests), la sonde d'avant n'alertait qu'à partir de 35 images.
// (borne : un jugement voit l'alternance seulement si l'image du milieu ou une voisine est dans la salve, n + 2 jugements
// au plus pour une salve de n images ; l'alerte en demande plus de 12 sur 24 : aucune salve de moins de 11 images ne peut
// être alertée, ni avant ni après ; la plus courte salve alertée se lit donc sur les salves de 10 à 14 images)
// NaN et valeurs aberrantes : toujours jugés image par image.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AnomalyMonitor } from '../js/AnomalyMonitor.js';
import { decalages, delais, relues, lagTous } from './helpers/sonde-salves.js';

const range = (n) => Array.from({ length: n }, (_, k) => k);
const span = (list) => `${Math.min(...list)} à ${Math.max(...list)}`;
const TAILLES = [10, 11, 12, 13, 14];
// (décalages : une période entière de l'ancienne sonde ; start : assez d'images calmes avant la salve pour 24 jugements)
const REGIMES = [
    { nom: 'toutes relues', lag: 0, offsets: range(12), avantRelues: 300 },
    { nom: '96 % relues', lag: lagTous(6), offsets: range(25), start: 31, avantRelues: 288 },
    { nom: '99 % relues', lag: lagTous(25), offsets: range(101), start: 31, avantRelues: 296 },
];

// Salves de 10 à 14 images : décalages alertés, avant et après
async function tableau(regime) {
    const avant = { kind: 'avant', ...regime }, apres = { kind: 'apres', ...regime };
    const rows = [];
    for (const n of TAILLES) rows.push({ n, avant: await decalages(avant, n), apres: await decalages(apres, n) });
    const plusCourte = (k) => rows.find((r) => r[k].length)?.n ?? null;
    const texte = rows.map((r) => `${r.n} images : avant ${r.avant.length}, après ${r.apres.length} sur ${regime.offsets.length}`).join(' ; ');
    return { rows, avant: plusCourte('avant'), apres: plusCourte('apres'), texte };
}

for (const regime of REGIMES) {
    test(`US-157 : ${regime.nom} avant, plus courte salve alertée de 11 images avant et après, aucune salve alertée avant perdue`, async () => {
        const avant = { kind: 'avant', ...regime }, apres = { kind: 'apres', ...regime };
        assert.equal(await relues(avant), regime.avantRelues, `sonde d'avant : ${regime.avantRelues} images relues sur 300`);
        assert.ok(await relues(apres) >= 300 - 32, 'sonde d\'aujourd\'hui : toutes les images relues, sauf le groupe de 32 en cours');
        const t = await tableau(regime);
        assert.equal(t.avant, 11, `référence d'avant (3afa912) : ${t.avant} (${t.texte})`);
        assert.equal(t.apres, t.avant, `plus courte salve alertée : ${t.apres} images, ${t.avant} avant (${t.texte})`);
        for (const r of t.rows) {
            // (chaque décalage alerté avant l'est encore ; toutes relues, les mêmes exactement ; dès 11 images, tous)
            for (const o of r.avant) assert.ok(r.apres.includes(o), `salve de ${r.n} images au décalage ${o} : alertée avant, pas après (${t.texte})`);
            if (regime.lag === 0) assert.deepEqual(r.apres, r.avant, `toutes relues, salve de ${r.n} images : mêmes décalages alertés (${t.texte})`);
            assert.equal(r.apres.length, r.n >= 11 ? regime.offsets.length : 0, `salve de ${r.n} images : ${t.texte}`);
        }
    });
}

test('US-157 : alternance qui dure : image qui déclenche l\'alerte au même rang qu\'avant, ou plus tôt', async () => {
    for (const regime of REGIMES.slice(0, 2)) {
        const avant = await delais({ kind: 'avant', ...regime }), apres = await delais({ kind: 'apres', ...regime });
        const message = `${regime.nom} : image jugée avant ${span(avant.jugee)}, après ${span(apres.jugee)} images ; alerte `
            + `(lecture comprise) avant ${span(avant.alerte)}, après ${span(apres.alerte)} images`;
        // (rang de l'image fautive depuis le début de l'alternance ; l'alerte part ensuite à la lecture de son groupe de 32,
        // jusqu'à 32 + 3 images plus tard, datée de l'image fautive : tests/sonde-image.test.js)
        if (regime.lag === 0) assert.deepEqual(apres.jugee, avant.jugee, message);
        apres.jugee.forEach((d, k) => assert.ok(d <= avant.jugee[k] && d >= Math.min(...avant.jugee), message));
        apres.alerte.forEach((d, k) => assert.ok(d - apres.jugee[k] <= 32 + 3, message));
    }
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
