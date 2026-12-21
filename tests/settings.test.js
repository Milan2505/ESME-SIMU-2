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

// Choix « Auto (recommandé) » dans Paramètres > Qualité (US-175, critères relus par Milan le 20/12/2026)
test('US-175 : Auto actif au premier lancement, sur téléphone, tablette et ordinateur ; valeur de la liste « auto », ligne « Auto : … »', () => {
    for (const [mobile, preset] of [[true, 'bas'], [true, 'moyen'], [false, 'haut']]) {
        storage(null);
        const settings = new Settings({ defaultPreset: preset, mobile });
        assert.equal(settings.auto, true);
        assert.equal(settings.menuValue(), 'auto');
        assert.equal(settings.preset, preset);
        assert.equal(settings.switchedToAutoNotice, '', 'premier lancement : aucun message');
    }
    storage(null);
    const settings = new Settings({ defaultPreset: 'bas' });
    assert.equal(settings.autoLabel(), 'Auto : Bas');
    // Baisse par le jeu en vol (FpsGovernor) : la ligne suit
    settings.applyPreset('tresbas', { auto: true });
    assert.equal(settings.autoLabel(), 'Auto : Très bas');
});

test('US-175 : un préréglage ou un réglage de qualité choisi coupe Auto ; « Auto (recommandé) » le reprend (préréglage de l\'appareil)', () => {
    storage(null);
    const settings = new Settings({ defaultPreset: 'moyen' });
    settings.choose('ultra');
    assert.equal(settings.auto, false);
    assert.equal(settings.preset, 'ultra');
    assert.equal(settings.menuValue(), 'ultra');
    assert.equal(settings.autoLabel(), 'Auto (recommandé)');
    settings.choose('auto');
    assert.equal(settings.auto, true);
    assert.equal(settings.preset, 'moyen', 'préréglage choisi d\'après l\'appareil');
    assert.equal(settings.values.shadows, 1024);
    assert.equal(JSON.parse(globalThis.localStorage.getItem(KEY)).auto, true, 'Auto repris : enregistré');
    // Réglage de qualité changé : Auto coupé, « Personnalisé » ; repris par la liste
    settings.set('shadows', 4096);
    assert.equal(settings.auto, false);
    assert.equal(settings.menuValue(), 'perso');
    settings.choose('auto');
    assert.equal(settings.auto, true);
    assert.equal(settings.values.shadows, 1024);
    // « Personnalisé » : Auto coupé, derniers réglages personnalisés repris
    settings.choose('perso');
    assert.equal(settings.auto, false);
    assert.equal(settings.values.shadows, 4096);
    assert.equal(settings.menuValue(), 'perso');
    // Gardé d'une visite à l'autre : Auto éteint (version 6 : plus jamais changé, même sur téléphone)
    const again = new Settings({ defaultPreset: 'moyen', mobile: true });
    assert.equal(again.auto, false);
    assert.equal(again.values.shadows, 4096);
    assert.equal(again.switchedToAutoNotice, '');
});

test('US-175 : téléphone ou tablette à Auto éteint (sauvegarde d\'avant la version 6) : Auto remis une seule fois, avec un message ; réglages d\'avant derrière « Personnalisé »', () => {
    const custom = { fps: 60, resolution: 1, antialias: 4, taa: true, shadows: 4096, clouds: 1, cloudLayer: true, terrain: 512, visibility: 6000,
        decor: 1, decorStyle: 'realiste', bloom: true, sky: 'complet', lighting: 'complet', cloudRender: 'complet' };
    storage({ version: 5, preset: 'perso', auto: false, values: { ...custom, hud: false } });
    const settings = new Settings({ defaultPreset: 'bas', mobile: true });
    assert.equal(settings.auto, true);
    assert.equal(settings.preset, 'bas');
    assert.equal(settings.values.shadows, 0);
    assert.equal(settings.values.hud, false, 'réglages hors qualité gardés');
    assert.match(settings.switchedToAutoNotice, /Personnalisé/);
    assert.match(settings.switchedToAutoNotice, /\b(vous|votre|vos)\b/, 'message au « vous »');
    assert.doesNotMatch(settings.switchedToAutoNotice, /\b(tu|ton|ta|tes)\b/);
    // Passage enregistré tout de suite : au lancement suivant, plus de message ni de changement
    const saved = JSON.parse(globalThis.localStorage.getItem(KEY));
    assert.equal(saved.version, 6);
    assert.equal(saved.auto, true);
    const next = new Settings({ defaultPreset: 'bas', mobile: true });
    assert.equal(next.switchedToAutoNotice, '');
    assert.equal(next.auto, true);
    // « Personnalisé » : réglages d'avant repris
    next.choose('perso');
    assert.equal(next.auto, false);
    assert.equal(next.preset, 'perso');
    assert.deepEqual(Object.fromEntries(Object.keys(custom).map((k) => [k, next.values[k]])), custom);
    // Puis Auto éteint par le joueur : plus jamais changé
    const later = new Settings({ defaultPreset: 'bas', mobile: true });
    assert.equal(later.auto, false);
    assert.equal(later.values.shadows, 4096);
    assert.equal(later.switchedToAutoNotice, '');
    // Préréglage nommé choisi (Haut, Auto éteint) : même passage unique
    storage({ version: 5, preset: 'haut', auto: false, values: {} });
    const tablet = new Settings({ defaultPreset: 'moyen', mobile: true });
    assert.equal(tablet.auto, true);
    assert.equal(tablet.preset, 'moyen');
    assert.notEqual(tablet.switchedToAutoNotice, '');
    tablet.choose('perso');
    assert.equal(tablet.preset, 'haut', 'réglages d\'avant : ceux de Haut');
});

test('US-175 : ordinateur à Auto éteint (sauvegarde d\'avant la version 6) : choix gardé, aucun message', () => {
    storage({ version: 5, preset: 'ultra', auto: false, values: {} });
    const settings = new Settings({ defaultPreset: 'moyen' });
    assert.equal(settings.auto, false);
    assert.equal(settings.preset, 'ultra');
    assert.equal(settings.switchedToAutoNotice, '');
    assert.equal(globalThis.localStorage.getItem(KEY), JSON.stringify({ version: 5, preset: 'ultra', auto: false, values: {} }), 'sauvegarde non touchée');
});

test('US-175 : mode test (persist faux dès la construction) : passage en Auto jamais écrit', () => {
    const before = JSON.stringify({ version: 5, preset: 'perso', auto: false, values: { shadows: 4096 } });
    storage(JSON.parse(before));
    const settings = new Settings({ defaultPreset: 'bas', mobile: true, persist: false });
    assert.equal(settings.auto, true);
    settings.choose('haut');
    assert.equal(globalThis.localStorage.getItem(KEY), before);
});

test('US-175 : qualité en clair pour le journal et les rapports : « auto (bas) », « choisie (personnalisé) »', () => {
    storage(null);
    const settings = new Settings({ defaultPreset: 'bas' });
    assert.equal(settings.qualityText(), 'auto (bas)');
    settings.applyPreset('tresbas', { auto: true });
    assert.equal(settings.qualityText(), 'auto (très bas)');
    settings.choose('haut');
    assert.equal(settings.qualityText(), 'choisie (haut)');
    settings.set('shadows', 0);
    assert.equal(settings.qualityText(), 'choisie (personnalisé)');
});
