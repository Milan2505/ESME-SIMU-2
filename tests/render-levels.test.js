// Chantier « rendu réaliste » : chaque effet a ses niveaux (coupé, léger, complet) rattachés aux préréglages ; un
// préréglage plus riche n'a jamais un niveau plus bas, et les appareils faibles (Bas, préréglage mobile) ont la version
// légère des effets, pas rien (docs/rendu-realiste.md)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, OPTIONS } from '../js/Settings.js';
import { PRESET_ORDER } from '../js/QualityAuto.js';

// Effets du chantier : réglage et ordre de ses niveaux
const EFFECTS = {
    sky: ['coupe', 'leger', 'complet'],
    lighting: ['coupe', 'leger', 'complet'],
    cloudRender: ['coupe', 'leger', 'complet'],
};

test('chaque préréglage règle chaque effet, avec un niveau proposé dans Paramètres', () => {
    for (const [key, levels] of Object.entries(EFFECTS)) {
        assert.deepEqual(OPTIONS[key].choices.map(([value]) => value), levels, `${key} : niveaux du menu`);
        for (const name of PRESET_ORDER) assert.ok(levels.includes(PRESETS[name][key]), `${name} : ${key} = ${PRESETS[name][key]}`);
    }
});

test('niveaux croissants avec le préréglage ; Bas (préréglage mobile) a au moins la version légère', () => {
    for (const [key, levels] of Object.entries(EFFECTS)) {
        const ranks = PRESET_ORDER.map((name) => levels.indexOf(PRESETS[name][key]));
        for (let i = 1; i < ranks.length; i++) assert.ok(ranks[i] >= ranks[i - 1], `${key} : ${PRESET_ORDER[i]} sous ${PRESET_ORDER[i - 1]}`);
        assert.ok(ranks[PRESET_ORDER.indexOf('bas')] >= 1, `${key} : Bas sans version légère`);
        assert.equal(PRESETS.ultra[key], levels.at(-1), `${key} : Ultra au niveau complet`);
    }
});
