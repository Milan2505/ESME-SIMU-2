// Lumières du paysage la nuit (js/GroundLights.js, lot 15) : lampadaires le long des routes en agglomération seulement,
// fenêtres allumées selon la sorte de bâtiment, plafond de mémoire, villages inventés
import test from 'node:test';
import assert from 'node:assert/strict';
import { provenceLightPlan, villageLightPlan, packLights, LAMP_SPACING, LIGHT_KINDS, GroundLights } from '../js/GroundLights.js';
import { seededRandom } from '../js/Random.js';

// Route droite de 2 km vers l'est : la moitié ouest en ville, la moitié est en champs
const road = { kind: 'principale', points: new Float32Array([0, 0, 1000, 0, 2000, 0]) };
const classKeyAt = (x) => (x < 1000 ? 'urbain' : 'cultures');
const heightAt = () => 100;

test('lampadaires : tous les 32 m, en agglomération seulement, à 8 m au-dessus du sol', async () => {
    const lights = await provenceLightPlan({ buildings: [], lines: [road], classKeyAt, heightAt, rnd: seededRandom(1) });
    const lamps = lights.filter((l) => l.kind === 'sodium' || l.kind === 'led');
    assert.ok(lamps.length >= Math.floor(1000 / LAMP_SPACING) - 1 && lamps.length <= Math.ceil(1000 / LAMP_SPACING) + 1, `${lamps.length} lampadaires`);
    assert.ok(lamps.every((l) => l.x < 1000), 'aucun lampadaire dans les champs');
    assert.ok(lamps.every((l) => l.y === 108));
    const xs = lamps.map((l) => l.x).sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) assert.ok(Math.abs(xs[i] - xs[i - 1] - LAMP_SPACING) < 1e-3, 'espacement régulier, même à la jonction des segments');
    assert.ok(lamps.some((l) => l.kind === 'led') && lamps.some((l) => l.kind === 'sodium'));
    // Autoroute, chemin, tunnel : pas éclairés
    const dark = await provenceLightPlan({ buildings: [], lines: [{ ...road, kind: 'autoroute' }, { ...road, tunnel: true }],
        classKeyAt, heightAt, rnd: seededRandom(1) });
    assert.equal(dark.length, 0);
});

test('fenêtres : plus d\'immeubles allumés que de hangars agricoles, immeubles plus hauts ; plafond respecté', async () => {
    const buildings = [];
    for (let i = 0; i < 4000; i++) buildings.push({ x: i, z: 0, kind: i % 2 ? 'immeuble' : 'agricole', levels: i % 2 ? 5 : 1 });
    const lights = await provenceLightPlan({ buildings, lines: [], classKeyAt, heightAt, rnd: seededRandom(2) });
    const tall = lights.filter((l) => l.kind === 'immeuble').length, low = lights.filter((l) => l.kind === 'fenetre').length;
    assert.ok(tall > 1500 && low < 400, `${tall} immeubles, ${low} hangars`);
    assert.ok(lights.filter((l) => l.kind === 'immeuble').every((l) => l.y === 100 + 13), 'lumière au niveau des étages');
    // Plafond (iPhone) : atteint en tirant moins de fenêtres, les lampadaires gardés
    let breaths = 0;
    const capped = await provenceLightPlan({ buildings, lines: [road], classKeyAt, heightAt, rnd: seededRandom(2), limit: 500,
        breathe: async () => { breaths++; } });
    assert.ok(capped.length <= 500 && capped.length > 400, `${capped.length} lumières`);
    assert.ok(capped.filter((l) => l.kind === 'sodium' || l.kind === 'led').length >= 30);
    assert.ok(breaths > 0, 'rend la main au navigateur pendant le calcul');
});

test('villages inventés et nuage de points : une fenêtre sur deux environ, lampadaires côté rue', () => {
    const houses = Array.from({ length: 600 }, (_, i) => ({ x: i * 20, y: 50, z: 0, facing: 0 }));
    const lights = villageLightPlan(houses, seededRandom(3));
    const windows = lights.filter((l) => l.kind === 'fenetre'), lamps = lights.filter((l) => l.kind !== 'fenetre');
    assert.ok(windows.length > 270 && windows.length < 390, `${windows.length} fenêtres`);
    assert.ok(lamps.length > 150 && lamps.length < 250, `${lamps.length} lampadaires`);
    assert.ok(lamps.every((l) => Math.abs((l.x % 20) - 9) < 1e-6 && l.z === 0), 'à 9 m devant la maison');
    const packed = packLights(lights);
    assert.equal(packed.positions.length, lights.length * 3);
    assert.deepEqual([...packed.colors.subarray(0, 3)].map((c) => Math.round(c * 100)), LIGHT_KINDS[lights[0].kind].color.map((c) => Math.round(c * 100)));
    // Nuage de points : caché de jour, montré la nuit
    const ground = new GroundLights(lights);
    assert.equal(ground.points.visible, false);
    ground.setNight(1, 10000);
    assert.equal(ground.points.visible, true);
    assert.equal(ground.material.uniforms.uFar.value, 10000);
    ground.setNight(0);
    assert.equal(ground.points.visible, false);
});
