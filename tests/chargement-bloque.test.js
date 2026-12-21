// Chargement bloqué dans le jeu (US-173, 21/12/2026) : décor de la v1095 arrêté sans fin, « La connexion est peut-être
// très lente » affiché alors qu'aucun téléchargement n'était en cours depuis 162 s.
// - Écran de chargement (js/Loading.js, problemMessage) : élément sans avancement ni octet reçu depuis 45 s, aucun
//   téléchargement de Net.js en cours ni en file : le message dit que l'élément est bloqué dans le jeu, avec sa sous-étape
//   (« décor : générateur d'arbres »), et propose de recharger ; téléchargement en cours ou en file : message d'avant ;
//   fichier en échec : message d'avant. Sous-étape et avancement dans le rapport (describeItem, pendingReport).
// - Décor (js/Scenery.js) : générateur d'arbres EZ-Tree qui ne répond jamais (import sans fin) : attente bornée, source
//   suivante, puis décor sans arbres ; maisons qui ne répondent jamais : attente bornée, village sans elles. Le décor
//   continue dans les deux cas (promesses résolues).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';

let Loading, Scenery;
before(async () => {
    globalThis.location ??= { href: 'https://exemple.github.io/ESME-SIMU-2/index.html', origin: 'https://exemple.github.io' };
    globalThis.document ??= { hidden: false, baseURI: 'https://exemple.github.io/ESME-SIMU-2/index.html', createElement: () => ({ getContext: () => ({}) }) };
    Loading = await import('../js/Loading.js');
    ({ Scenery } = await import('../js/Scenery.js'));
});

const item = (over) => ({ step: 'decor', name: 'Forêts et villages (arbres générés)', fraction: 0, state: 'loading', since: performance.now() - 50_000, ...over });

test('élément bloqué sans téléchargement en cours : bloqué dans le jeu, sous-étape dite, recharger', () => {
    const decor = item({ sub: 'générateur d\'arbres et maisons', fraction: 0 });
    const { text, blocked } = Loading.problemMessage({ failed: [], stalled: [decor] }, [decor], { active: 0, queued: 0 });
    assert.equal(blocked, true);
    assert.match(text, /Le chargement de « Forêts et villages \(arbres générés\) » est bloqué dans le jeu \(décor : générateur d'arbres et maisons\)/);
    assert.match(text, /votre connexion n'y est pour rien/);
    assert.match(text, /Rechargez le simulateur/);
    assert.doesNotMatch(text, /connexion est peut-être très lente/);
});

test('téléchargement en cours ou en file : message de la connexion lente, inchangé', () => {
    const decor = item({ sub: 'maisons' });
    for (const net of [{ active: 1, queued: 0 }, { active: 0, queued: 3 }]) {
        const { text, blocked } = Loading.problemMessage({ failed: [], stalled: [decor] }, [decor], net);
        assert.equal(blocked, false);
        assert.equal(text, 'Le chargement ne progresse plus (Forêts et villages (arbres générés)). La connexion est peut-être très lente.');
    }
});

test('fichier en échec : message d\'avant (fichier, HTTP, essais)', () => {
    const avion = item({ step: 'avion', name: 'Cessna', state: 'failed', error: Object.assign(new Error('x'), { url: 'asset/c172p.glb', status: 503, attempts: 3 }) });
    const { text, blocked } = Loading.problemMessage({ failed: [avion], stalled: [] }, [avion], { active: 0, queued: 0 });
    assert.equal(blocked, false);
    assert.equal(text, 'Impossible de charger : asset/c172p.glb (HTTP 503, 3 essais). Vérifiez la connexion Internet, puis réessayez.');
});

test('rapport : élément décrit avec sa sous-étape et son avancement ; progress note la sous-étape', () => {
    const tracked = Loading.track('decor', 'Forêts et villages (arbres générés)', new Promise(() => {}));
    Loading.progress(tracked.item, 0.3, 'placement des arbres');
    const decrit = Loading.pendingReport().find((i) => i.name === 'Forêts et villages (arbres générés)');
    assert.equal(decrit.sub, 'décor : placement des arbres');
    assert.equal(decrit.fraction, 0.3);
    assert.equal(decrit.step, 'decor');
});

function scenery(options) {
    const s = Object.create(Scenery.prototype);
    return Object.assign(s, { trees: true, treeImportWait: 40, housesWait: 40 }, options);
}

test('EZ-Tree qui ne répond jamais : source suivante après l\'attente bornée, puis décor sans arbres', async () => {
    const asked = [], subs = [];
    const s = scenery();
    const t0 = performance.now();
    const result = await s._loadTreeModule((f, sub) => subs.push(sub), (href) => { asked.push(href); return new Promise(() => {}); });
    assert.ok(result.error, 'échec rendu, pas d\'attente sans fin');
    assert.match(result.error.message, /aucune réponse/);
    assert.equal(asked.length, 2, 'les deux sources essayées');
    assert.ok(performance.now() - t0 < 2000);
    assert.match(subs.join(' | '), /source 2 sur 2/);
});

test('EZ-Tree : première source muette, seconde qui répond : générateur chargé', async () => {
    const Tree = class {};
    let n = 0;
    const result = await scenery()._loadTreeModule(() => {}, () => (++n === 1 ? new Promise(() => {}) : Promise.resolve({ Tree })));
    assert.equal(result.Tree, Tree);
});

test('maisons qui ne répondent jamais : attente bornée, village sans elles, le décor continue', async () => {
    const s = scenery();
    const models = await s._loadHouses(() => new Promise(() => {}));
    assert.deepEqual(models, []);
    assert.equal(s.housesMissing, 21);
    // (une maison qui répond est gardée)
    const scene = { name: 'maison' };
    const some = await scenery()._loadHouses((url) => (url.endsWith('-a.glb') ? Promise.resolve({ scene }) : new Promise(() => {})));
    assert.deepEqual(some, [scene]);
});
