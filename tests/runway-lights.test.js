// Balisage de nuit (lot 15) : js/RunwayLights.js contre ses sources. Couleurs des feux bidirectionnels (OACI Annexe 14,
// 5.3.9 à 5.3.11), balisage de LFMA (AD 2 LFMA.14 : feux latéraux tous les 60 m, R / W / Y ; seuils décalés, AD 2
// LFMA.12 et .13), allumage par le pilote (AD 2 LFMA.23.2 : 3 coups 2/4, 5 coups 4/4, 7 coups éteint).
// Le vrai simulateur : tests/e2e/nuit.spec.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runwayLightPlan, PilotLighting, PCL, CAUTION_ZONE } from '../js/RunwayLights.js';
import { lfmaAirportConfig, RUNWAY_LENGTH } from '../js/Provence.js';

const lfma = lfmaAirportConfig();
const plan = runwayLightPlan({ length: RUNWAY_LENGTH, width: 30, ...lfma.lighting });
const edges = plan.filter((l) => l.kind === 'edge');
const half = RUNWAY_LENGTH / 2;

test('LFMA : feux latéraux tous les 60 m au plus, des deux côtés, d\'un bout à l\'autre (AD 2 LFMA.14)', () => {
    const left = edges.filter((l) => l.x < 0).map((l) => l.z).sort((a, b) => a - b);
    assert.equal(left[0], -half);
    assert.equal(left[left.length - 1], half);
    for (let i = 1; i < left.length; i++) assert.ok(left[i] - left[i - 1] <= 60 + 1e-9, `écart ${left[i] - left[i - 1]} m`);
    assert.equal(edges.filter((l) => l.x > 0).length, left.length);
    assert.deepEqual(lfma.lighting.displaced, { south: 232, north: 123 });
});

test('couleurs vues d\'un avion qui atterrit en 32 (piste locale 0, arrive par le sud) : rouge avant le seuil décalé, blanc, jaune en fin de piste', () => {
    const caution = Math.min(CAUTION_ZONE, RUNWAY_LENGTH / 3);
    for (const l of edges) {
        const expected = l.z > half - 232 + 0.01 ? 'R' : l.z < -half + caution ? 'Y' : 'W';
        assert.equal(l.plus, expected, `feu à z = ${l.z.toFixed(0)}`);
    }
    // … et en 14 (vu de -z) : rouge sur les 123 m avant le seuil 14, jaune sur la fin côté sud-est
    for (const l of edges) {
        const expected = l.z < -half + 123 - 0.01 ? 'R' : l.z > half - caution ? 'Y' : 'W';
        assert.equal(l.minus, expected);
    }
    assert.ok(edges.some((l) => l.plus === 'R') && edges.some((l) => l.plus === 'Y') && edges.some((l) => l.plus === 'W'));
});

test('seuils décalés : barre verte au seuil vers l\'approche, barre rouge au bout physique vers la piste', () => {
    const at = (kind, z) => plan.filter((l) => l.kind === kind && Math.abs(l.z - z) < 0.6);
    const thr32 = at('threshold', half - 232);
    assert.ok(thr32.length >= 6, 'au moins 6 feux sur la largeur (5.3.10.4)');
    assert.ok(thr32.every((l) => l.plus === 'G' && l.minus === null));
    const endSouth = at('end', half + 0.5);
    assert.ok(endSouth.length >= 6 && endSouth.every((l) => l.plus === null && l.minus === 'R'));
    const thr14 = at('threshold', -half + 123);
    assert.ok(thr14.every((l) => l.minus === 'G' && l.plus === null));
    assert.ok(at('end', -half - 0.5).every((l) => l.plus === 'R'));
});

test('seuil au bout de la piste (terrains inventés) : un même feu vert vers l\'approche, rouge vers la piste ; jaune sur le dernier tiers d\'une piste courte', () => {
    const short = runwayLightPlan({ length: 1000, width: 30, spacing: 50 });
    const south = short.filter((l) => l.kind === 'threshold' && l.z > 0);
    assert.ok(south.length >= 6 && south.every((l) => l.plus === 'G' && l.minus === 'R'));
    const yellow = short.filter((l) => l.kind === 'edge' && l.plus === 'Y').map((l) => l.z);
    assert.ok(Math.max(...yellow) < -500 + 1000 / 3 + 1e-6, 'zone jaune : 333 m, pas 600 m');
    assert.ok(!short.some((l) => l.plus === 'R' && l.kind === 'edge'), 'pas de rouge sans seuil décalé');
    // (feux supprimés là où l'on roule)
    const skipped = runwayLightPlan({ length: 1000, width: 30, spacing: 50, skipEdge: (x, z) => x > 0 && Math.abs(z) < 10 });
    assert.equal(skipped.filter((l) => l.kind === 'edge').length, short.filter((l) => l.kind === 'edge').length - 1);
});

test('PCL : 3 coups en 5 s : 2/4 ; 5 coups : 4/4 ; 7 coups : éteint ; autre nombre : rien ; extinction au bout de 15 min', () => {
    const pcl = new PilotLighting();
    const clicks = (t0, n) => { for (let i = 0; i < n; i++) pcl.click(t0 + i * 0.4); };
    assert.equal(pcl.update(0), 0);
    clicks(10, 3);
    assert.equal(pcl.update(12), 0, 'série jugée à la fin de sa fenêtre');
    assert.equal(pcl.update(10 + PCL.window + 0.1), 0.5);
    clicks(100, 5);
    assert.equal(pcl.update(106), 1);
    clicks(200, 4);
    assert.equal(pcl.update(206), 1, '4 coups : sans effet');
    clicks(300, 7);
    assert.equal(pcl.update(306), 0);
    clicks(400, 5);
    pcl.update(406);
    assert.equal(pcl.update(400 + PCL.duration - 1), 1);
    assert.equal(pcl.update(400 + PCL.window + PCL.duration + 1), 0, 'éteint au bout de 15 min');
    // Coups trop espacés : deux séries de 2, sans effet
    pcl.click(500); pcl.click(501); pcl.click(507); pcl.click(508);
    assert.equal(pcl.update(520), 0);
});

test('tour de piste de nuit (Initiation.js) : éclairage des instruments après la batterie, balisage avant le roulage', async () => {
    const { buildSteps } = await import('../js/Initiation.js');
    const day = buildSteps(1, 'fr').map((s) => s.title);
    const steps = buildSteps(1, 'fr', {}, { night: true });
    const night = steps.map((s) => s.title);
    assert.equal(night.length, day.length + 2);
    assert.ok(!day.includes('Allumer le balisage') && !day.includes('Éclairage des instruments'));
    assert.equal(night.indexOf('Éclairage des instruments'), night.indexOf('Batterie : master BAT') + 1);
    assert.ok(night.indexOf('Allumer le balisage') < night.indexOf('Demander le roulage'));
    assert.ok(night.indexOf('Allumer le balisage') > night.indexOf('Feux de navigation'));
    // Conditions : balisage en pleine brillance (5 coups) ; rhéostat à 40 % au moins
    const pcl = steps.find((s) => s.title === 'Allumer le balisage');
    assert.equal(pcl.done({ runwayLit: 0.5 }), false);
    assert.equal(pcl.done({ runwayLit: 1 }), true);
    const panel = steps.find((s) => s.title === 'Éclairage des instruments');
    assert.equal(panel.done({ sys: { panelLights: 0.2 } }), false);
    assert.equal(panel.done({ sys: { panelLights: 0.7 } }), true);
});

test('PCL : série en cours visible (pending) jusqu\'à son jugement', async () => {
    const { PilotLighting } = await import('../js/RunwayLights.js');
    const pcl = new PilotLighting();
    assert.equal(pcl.pending, false);
    for (let i = 0; i < 5; i++) pcl.click(10 + i * 0.3);
    assert.equal(pcl.pending, true);
    pcl.update(16);
    assert.equal(pcl.pending, false);
    assert.equal(pcl.level, 1);
});
