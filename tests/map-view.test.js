// Carte vue de dessus (js/MapView.js) : relief partagé seulement entre cartes de même emprise (audit du 30/11/2026 : la
// carte du débriefing, 16 km, reprenait l'image du relief de la carte de Provence, 60 km, découpée comme 16 km)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MapView } from '../js/MapView.js';

const map = (worldSize) => new MapView({}, { heightAt: () => 0, worldSize });

test('relief partagé entre cartes de même emprise, pas entre emprises différentes', () => {
    const game = map(60000);
    assert.equal(map(60000).shareRelief(game)._reliefSource, game);
    assert.equal(map(16000).shareRelief(game)._reliefSource ?? null, null);
});
