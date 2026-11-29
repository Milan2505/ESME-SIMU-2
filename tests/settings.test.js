// Réglages (js/Settings.js) : modèle de vol du Cessna réaliste par défaut (21/11/2026), simplifié toujours au choix ;
// sauvegardes d'avant la version 3 (où le simplifié était le défaut, enregistré sans être choisi) -> réaliste
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Settings } from '../js/Settings.js';

const KEY = 'esme-fs-reglages';
function storage(saved) {
    const data = new Map(saved ? [[KEY, JSON.stringify(saved)]] : []);
    globalThis.localStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) };
}
afterEach(() => { delete globalThis.localStorage; });

test('modèle de vol du Cessna : réaliste par défaut, sans sauvegarde', () => {
    storage(null);
    assert.equal(new Settings().values.flightModel, 'realiste');
});

test('sauvegarde d\'avant la version 3 (simplifié, ancien défaut) : réaliste ; les autres réglages sont repris', () => {
    storage({ version: 2, preset: 'haut', values: { flightModel: 'simplifie', hud: false } });
    const settings = new Settings();
    assert.equal(settings.values.flightModel, 'realiste');
    assert.equal(settings.values.hud, false);
});

test('douceur des commandes : « Vive » par défaut ; sauvegardes d\'avant la version 5 (« Normale » puis « Très vive », anciens défauts) : « Vive » ; choisie depuis : gardée', () => {
    storage(null);
    assert.equal(new Settings().values.controlRamp, 0.5);
    storage({ version: 3, preset: 'haut', values: { controlRamp: 1, hud: false } });
    let settings = new Settings();
    assert.equal(settings.values.controlRamp, 0.5);
    assert.equal(settings.values.hud, false);
    storage({ version: 4, preset: 'haut', values: { controlRamp: 0.25 } });
    assert.equal(new Settings().values.controlRamp, 0.5);
    storage({ version: 5, preset: 'haut', values: { controlRamp: 0.25 } });
    settings = new Settings();
    assert.equal(settings.values.controlRamp, 0.25);
});

test('palonnier automatique : activé par défaut, y compris pour une sauvegarde d\'avant son ajout ; désactivé exprès : gardé', () => {
    storage(null);
    assert.equal(new Settings().values.autoRudder, true);
    storage({ version: 4, preset: 'haut', values: { hud: false } });
    assert.equal(new Settings().values.autoRudder, true);
    storage({ version: 5, preset: 'haut', values: { autoRudder: false } });
    assert.equal(new Settings().values.autoRudder, false);
});

test('simplifié choisi depuis la version 3 : gardé', () => {
    storage({ version: 3, preset: 'haut', values: { flightModel: 'simplifie' } });
    assert.equal(new Settings().values.flightModel, 'simplifie');
});

test('préréglage choisi par le jeu (29/11/2026) : celui de l\'appareil tant que le joueur n\'a pas choisi ; choix du joueur gardé', () => {
    storage(null);
    let settings = new Settings({ defaultPreset: 'ultra' });
    assert.equal(settings.preset, 'ultra');
    assert.equal(settings.auto, true);
    // Ancienne sauvegarde au préréglage par défaut d'alors (« Haut », enregistré sans être choisi) : appareil
    storage({ version: 5, preset: 'haut', values: { hud: false } });
    settings = new Settings({ defaultPreset: 'moyen' });
    assert.equal(settings.preset, 'moyen');
    assert.equal(settings.auto, true);
    assert.equal(settings.values.hud, false);
    // Choisi par le joueur : gardé, même si l'appareil en suggère un autre
    storage({ version: 5, preset: 'haut', auto: false, values: {} });
    settings = new Settings({ defaultPreset: 'ultra' });
    assert.equal(settings.preset, 'haut');
    assert.equal(settings.auto, false);
    // Le joueur change un réglage de qualité : plus de choix du jeu ; un réglage de pilotage n'y change rien
    storage(null);
    settings = new Settings({ defaultPreset: 'ultra' });
    settings.set('hud', false);
    assert.equal(settings.auto, true);
    settings.set('shadows', 1024);
    assert.equal(settings.auto, false);
    // Baisse par le jeu : reste « choisi par le jeu »
    storage(null);
    settings = new Settings({ defaultPreset: 'ultra' });
    settings.applyPreset('haut', { auto: true });
    assert.equal(settings.auto, true);
    assert.equal(JSON.parse(globalThis.localStorage.getItem(KEY)).auto, true);
});
