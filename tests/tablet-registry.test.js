// Registre de l'interface tablette (js/TabletRegistry.js) : forme des tuiles (identifiants uniques, fonctions demandées
// par chaque type, comme les lit js/TabletPanels.js) et tuiles du R44 ajoutées au lot 14 (E9) : Vne du jour lue de
// R44Limits.js (POH R44 II p. 2-1 et plaque p. 2-9, relus), masse et centrage du chargement en vol (POH p. 6-4, 2-3, 2-4),
// aide-mémoire de l'autorotation (POH p. 3-1 et 3-2, relus). Le registre est pur : on lui donne un faux simulateur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tabletRegistry, R44_AUTOROTATION_MEMO } from '../js/TabletRegistry.js';
import { r44SpeedLimits, LB } from '../js/R44Limits.js';
import { R44_DEFAULT_LOAD } from '../js/R44WeightBalance.js';
import { LESSON } from '../js/lessons/autorotation.js';
import { HELI_FLARE } from '../js/HeliInstructorPilot.js';

// Faux simulateur : seules les fonctions lues par les tuiles du R44 répondent ; les autres ne sont appelées qu'à l'appui
function fakeSim({ limits = { pressureAltitudeFt: 0, oatC: 15, massKg: 930 }, engineOff = false, load = R44_DEFAULT_LOAD } = {}) {
    const clicks = [];
    const sim = {
        controls: {}, clicks,
        heliSpeedLimits: () => r44SpeedLimits({ ...limits, engineOff }),
        r44Load: () => load,
        click: (id) => clicks.push(id),
    };
    return sim;
}
const allCategories = (registry) => registry.flatMap((main) => main.categories);
const allTiles = (registry) => allCategories(registry).flatMap((category) => category.tiles ?? []);
const tile = (registry, id) => allTiles(registry).find((t) => t.id === id);

test('forme du registre : identifiants uniques, chaque tuile a les fonctions de son type (TabletPanels.js)', () => {
    const registry = tabletRegistry(fakeSim());
    const ids = new Set();
    for (const main of registry) {
        assert.ok(main.id && main.label && Array.isArray(main.categories), main.id);
        for (const category of main.categories) {
            assert.ok(category.id && category.label, category.id);
            assert.ok(Boolean(category.element) !== Boolean(category.tiles), `${category.id} : tuiles ou contenu, pas les deux`);
        }
    }
    for (const t of allTiles(registry)) {
        assert.ok(!ids.has(t.id), `tuile en double : ${t.id}`);
        ids.add(t.id);
        assert.ok(['button', 'toggle', 'value', 'hold'].includes(t.type), `${t.id} : type ${t.type}`);
        if (t.type === 'button') assert.equal(typeof t.action, 'function', t.id);
        if (t.type === 'toggle') assert.ok(typeof t.action === 'function' && typeof t.value === 'function', t.id);
        if (t.type === 'value') assert.equal(typeof t.value, 'function', t.id);
        if (t.type === 'hold') assert.ok(typeof t.press === 'function' && typeof t.release === 'function', t.id);
    }
    const categoryIds = allCategories(registry).map((c) => c.id);
    assert.equal(new Set(categoryIds).size, categoryIds.length, 'catégorie en double');
});

test('R44 : catégories « R44 LIMITES » et « R44 AUTOROTATION » au bouton SYSTÈMES, à côté de la mise en route', () => {
    const registry = tabletRegistry(fakeSim());
    const systems = registry.find((main) => main.id === 'systemes').categories.map((c) => c.id);
    assert.ok(systems.includes('r44') && systems.includes('r44-limites') && systems.includes('r44-autorotation'), systems.join(', '));
    for (const id of ['r44-vne', 'r44-vne-off', 'r44-masse', 'r44-memo-vne', 'r44-governor']) assert.ok(tile(registry, id), id);
});

test('Vne du jour lue de R44Limits.js : plaque p. 2-9, -10 KIAS au-delà de 2 200 lb, -30 KIAS moteur coupé (POH, relus)', () => {
    const value = (options, id = 'r44-vne') => tile(tabletRegistry(fakeSim(options)), id).value();
    const heavy = 2500 * LB;
    // Niveau de la mer : 130 KIAS (p. 2-1, plaque ligne 0 ft) ; 2 500 lb : 120 ; moteur coupé : 100 (p. 2-1)
    assert.equal(value({ limits: { pressureAltitudeFt: 0, oatC: 15, massKg: 930 } }), '130 KIAS');
    assert.equal(value({ limits: { pressureAltitudeFt: 0, oatC: 15, massKg: heavy } }), '120 KIAS');
    assert.equal(value({ limits: { pressureAltitudeFt: 0, oatC: 15, massKg: heavy } }, 'r44-vne-off'), '100 KIAS');
    // Case 6 000 ft / +10 °C de la plaque : 117 KIAS ; 2 500 lb : 107 ; moteur coupé : 87
    const hot = { pressureAltitudeFt: 6000, oatC: 10 };
    assert.equal(value({ limits: { ...hot, massKg: 930 } }), '117 KIAS');
    assert.equal(value({ limits: { ...hot, massKg: heavy } }), '107 KIAS');
    assert.equal(value({ limits: { ...hot, massKg: heavy } }, 'r44-vne-off'), '87 KIAS');
    assert.equal(value({ limits: { ...hot, massKg: heavy } }, 'r44-memo-vne'), '87 KIAS');
    // Autorotation : la Vne qui s'applique est celle du moteur coupé, dite comme telle
    assert.equal(value({ limits: { ...hot, massKg: heavy }, engineOff: true }), '87 KIAS (MOTEUR COUPÉ)');
    // Entre les cases (D9 : interpolation linéaire) : 5 000 ft / +15 °C = moyenne de 124 et 115 = 119,5 -> 119 (vers le bas)
    assert.equal(value({ limits: { pressureAltitudeFt: 5000, oatC: 15, massKg: 930 } }), '119 KIAS');
    // Case vide (12 000 ft / +20 °C) : vol interdit
    assert.equal(value({ limits: { pressureAltitudeFt: 12000, oatC: 20, massKg: 930 } }), 'VOL INTERDIT');
    assert.equal(value({ limits: { pressureAltitudeFt: 12000, oatC: 20, massKg: 930 } }, 'r44-vne-off'), 'VOL INTERDIT');
});

test('masse et centrage du R44 : chargement en vol, enveloppe p. 2-4 ; appui : fenêtre « Masse et centrage »', () => {
    // Chargement par défaut : 930 kg à 96,7 in (POH p. 6-4 ; D46 de docs/lot-14-r44.md)
    const sim = fakeSim();
    const masse = tile(tabletRegistry(sim), 'r44-masse');
    assert.equal(masse.value(), '930 KG · 96,7 IN');
    masse.action();
    assert.deepEqual(sim.clicks, ['masse-bouton']);
    // Carburant brûlé : plus léger, centrage plus avant (réservoirs en arrière du centrage, p. 6-1)
    const burnt = tile(tabletRegistry(fakeSim({ load: { ...R44_DEFAULT_LOAD, fuelMain: 5, fuelAux: 0 } })), 'r44-masse').value();
    const [kg, arm] = burnt.match(/^(\d+) KG · ([\d,]+) IN$/).slice(1).map((v) => Number(v.replace(',', '.')));
    assert.ok(kg < 930 && arm < 96.7, burnt);
    // Hors de l'enveloppe avant (250 + 250 lb, 100 lb de bagages avant, 1 gal : ~90 in < 92 in, p. 2-4)
    const forward = { ...R44_DEFAULT_LOAD, pilot: 250 * LB, copilot: 250 * LB, baggageFront: 100 * LB, fuelMain: 1, fuelAux: 0 };
    assert.match(tile(tabletRegistry(fakeSim({ load: forward })), 'r44-masse').value(), /HORS LIMITES$/);
});

test('aide-mémoire de l\'autorotation : chiffres du POH p. 3-2 (relu), les mêmes que la leçon et sa démonstration', () => {
    const registry = tabletRegistry(fakeSim());
    const text = (id) => tile(registry, id).value();
    // POH R44 II p. 3-2 : plané ~70 KIAS, rotor 97-108 % au collectif, arrondi vers 40 ft, remise à plat vers 8 ft,
    // collectif juste avant le toucher ; p. 3-1 : collectif en bas tout de suite
    assert.equal(text('r44-memo-collectif'), 'EN BAS TOUT DE SUITE');
    assert.equal(text('r44-memo-plane'), '~70 KIAS');
    assert.equal(text('r44-memo-rotor'), '97-108 %');
    assert.equal(text('r44-memo-arrondi'), '~40 FT');
    assert.equal(text('r44-memo-plat'), '~8 FT (CYCLIQUE AVANT)');
    assert.equal(text('r44-memo-amorti'), 'JUSTE AVANT LE TOUCHER');
    // Même source que la leçon « Autorotation » (critères) et l'arrondi de sa démonstration
    assert.equal(LESSON.glide, 70);
    assert.deepEqual([LESSON.rotorMin, LESSON.rotorMax], [97, 108]);
    assert.deepEqual([HELI_FLARE.h1, HELI_FLARE.h2], [40, 8]);
    assert.equal(R44_AUTOROTATION_MEMO.length, registry.find((m) => m.id === 'systemes').categories.find((c) => c.id === 'r44-autorotation').tiles.length - 1);
});
