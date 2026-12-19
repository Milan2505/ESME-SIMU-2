// US-157 (sonde de l'image relue par groupes de 32 images consécutives, js/OutputProbe.js) : le scintillement doit être
// jugé comme avant, en durée et en sensibilité, seuils inchangés (js/AnomalyThresholds.js, flicker). Avant US-157, la
// sonde relisait des groupes de 4 images, et environ un groupe sur 3 était sauté (relecture précédente pas finie) : le
// moniteur jugeait donc environ une image sur 2 (deux jugements par groupe de 4 lu, aucun à travers un groupe sauté).
// Avec toutes les images consécutives, la plus courte salve alertée passait de 23 à 11 images (relecteur indépendant,
// 19/12/2026). Salves d'alternance (0,3 / 0,6) au milieu d'un vol calme (0,4), décalées sur les 12 phases possibles par
// rapport aux groupes d'avant ; avant : échantillonnage d'avant, chaque triplet consécutif jugé (flickerEvery = 1) ;
// après : toutes les images, jugement par défaut. NaN et valeurs aberrantes : toujours jugés image par image.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AnomalyMonitor } from '../js/AnomalyMonitor.js';

const CELLS = 32 * 18;
const frame = (index, value, extra = {}) => ({ luma: new Float32Array(CELLS).fill(value), nan: 0, aberrant: 0, index, turn: 0, judged: true, ...extra });

// Échantillonnage d'avant : groupes de 4 images consécutives, 2 lus sur 3
const before = (i) => Math.floor((i - 1) / 4) % 3 !== 2;
const all = () => true;

// Salve de n images à partir de l'image 101 + offset : alerte « scintillement » ou non
function alerts(n, offset, sampled, every) {
    const found = [];
    const m = new AnomalyMonitor({ now: () => 1e5, onAnomaly: (e) => found.push(e.type) });
    if (every !== undefined) m.flickerEvery = every;
    const start = 101 + offset;
    for (let i = 1; i <= 400; i++) {
        if (!sampled(i)) continue;
        const burst = i >= start && i < start + n;
        m.output(frame(i, burst ? (i % 2 ? 0.3 : 0.6) : 0.4));
    }
    return found.includes('scintillement');
}
const avant = (n, offset) => alerts(n, offset, before, 1);
const apres = (n, offset) => alerts(n, offset, all);
const OFFSETS = Array.from({ length: 12 }, (_, k) => k);
const shortest = (judge) => {
    for (let n = 1; n <= 200; n++) if (OFFSETS.some((o) => judge(n, o))) return n;
    return null;
};

test('US-157 : salves de scintillement de 10, 12, 20, 23 et 30 images jugées comme avant (groupes de 4, 2 lus sur 3)', () => {
    const table = [];
    for (const n of [10, 12, 20, 23, 30]) {
        const a = OFFSETS.filter((o) => avant(n, o)).length, b = OFFSETS.filter((o) => apres(n, o)).length;
        table.push(`${n} images : avant ${a}/12, après ${b}/12`);
    }
    const message = table.join(' ; ');
    // (salves courtes : jamais alertées, ni avant ni après ; salve de 30 images : toujours, avant comme après)
    for (const n of [10, 12, 20]) for (const o of OFFSETS) assert.equal(apres(n, o), false, `salve de ${n} images (décalage ${o}) alertée : ${message}`);
    for (const n of [10, 12, 20]) for (const o of OFFSETS) assert.equal(avant(n, o), false, `référence d'avant : ${message}`);
    for (const o of OFFSETS) assert.equal(apres(30, o), true, `salve de 30 images (décalage ${o}) non alertée : ${message}`);
    for (const o of OFFSETS) assert.equal(avant(30, o), true, `référence d'avant : ${message}`);
    // (plus courte salve alertée : la même qu'avant, 23 images, et non 11)
    const minAvant = shortest(avant), minApres = shortest(apres);
    assert.equal(minAvant, 23, `référence d'avant : ${minAvant}`);
    assert.equal(minApres, minAvant, `plus courte salve alertée : ${minApres} images après, ${minAvant} avant (${message})`);
});

test('US-157 : durée jugée inchangée : alternance qui dure alertée au bout du même nombre d\'images qu\'avant', () => {
    // (délai entre le début de l'alternance et l'alerte, sur les 12 phases des groupes d'avant : 24 à 30 images avant)
    const delay = (offset, sampled, every) => {
        let at = null, i;
        const m = new AnomalyMonitor({ now: () => 1e5, onAnomaly: (e) => { if (e.type === 'scintillement' && at === null) at = i; } });
        if (every !== undefined) m.flickerEvery = every;
        const start = 101 + offset;
        for (i = 1; i <= 400 && at === null; i++) if (sampled(i)) m.output(frame(i, i >= start ? (i % 2 ? 0.3 : 0.6) : 0.4));
        return at - start;
    };
    const a = OFFSETS.map((o) => delay(o, before, 1)), b = OFFSETS.map((o) => delay(o, all));
    const message = `avant : ${a.join(', ')} ; après : ${b.join(', ')} images`;
    for (const d of b) assert.ok(d >= Math.min(...a) && d <= Math.max(...a), message);
});

test('US-157 : NaN et valeurs aberrantes toujours relevés image par image (une seule image fautive, paire ou impaire)', () => {
    for (const bad of [57, 58]) {
        for (const kind of ['nan', 'aberrant']) {
            const found = [];
            const m = new AnomalyMonitor({ now: () => 1e5, onAnomaly: (e) => found.push(e.type) });
            for (let i = 1; i <= 100; i++) m.output(frame(i, 0.4, i === bad ? { [kind]: 2 } : {}));
            assert.deepEqual(found, [kind === 'nan' ? 'sortie-nan' : 'sortie-aberrante'], `image ${bad}, ${kind}`);
        }
    }
});
