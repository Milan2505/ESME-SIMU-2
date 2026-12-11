// Cibles de rendu d'un effet coupé rendues à la carte graphique (Graphics, 10/12/2026). Avant : cartes d'ombres, cibles
// du lissage temporel (et seconde cible du composeur, où seul le HUD du F-15 est dessiné), des nuages volumiques, du
// halo et de l'occlusion ambiante gardées quand le réglage ou le préréglage coupait l'effet, jusqu'au changement de
// taille suivant : la mémoire d'un préréglage dépendait de ceux d'avant (F-15 sur Provence, 1440 × 696 : cibles de rendu
// en Bas, 94 Mo après Haut, 318 Mo après Ultra, les deux cartes d'ombres de 4096 restant en mémoire ; 30 Mo pour un Bas
// choisi dès le départ). Ici, sans carte graphique : chaque cible reçoit « dispose » (three.js libère alors ses objets
// WebGL et les recrée au prochain dessin). Dans le vrai jeu : tests/e2e/prereglages-vol.spec.js.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Vector2, WebGLRenderTarget } from 'three';

afterEach(() => { delete globalThis.document; });

async function bench() {
    globalThis.document ??= { hidden: false, createElement: () => ({ getContext: () => ({}) }) };
    const { Graphics } = await import('../js/Graphics.js');
    const freed = [];
    const target = (name) => {
        const t = new WebGLRenderTarget(4, 4);
        t.addEventListener('dispose', () => freed.push(name));
        return t;
    };
    const light = (name) => ({ castShadow: true, visible: true, userData: { shadowSize: 100 }, shadow: { mapSize: new Vector2(512, 512), map: null }, name });
    const g = Object.create(Graphics.prototype);
    Object.assign(g, {
        renderer: { shadowMap: { enabled: true }, capabilities: { isWebGL2: true }, toneMapping: 0, toneMappingExposure: 1 },
        maxShadowSize: Infinity, sunLight: light('soleil'), detailLight: light('carte fine'),
        allowTemporalAA: true, halfFloat: true,
        taa: { enabled: true, targets: [target('lissage 1'), target('lissage 2')], reset() {} },
        ao: { enabled: true, target: target('occlusion') },
        clouds3d: { enabled: true, current: target('nuages'), targets: [target('nuages historique 1'), target('nuages historique 2')], reset() {}, prepare() {}, onOutput() {} },
        bloom: { enabled: true, renderTargetBright: target('halo clair'), renderTargetsHorizontal: [target('halo h1'), target('halo h2')], renderTargetsVertical: [target('halo v1'), target('halo v2')] },
        final: { uniforms: { uBloom: { value: 1 }, uAutoExposure: { value: 1 }, uSaturation: { value: 1 } } },
        environment: { setLevel() {} }, exposure: { enabled: true, reset() {} }, scene: {},
        composer: { renderTarget2: target('seconde cible du composeur') },
        _setShadowSize() {}, _updateDepth() {}, _updateAO() {}, _updateCloudResolution() {},
        // (lumière du ciel calculée dès le réglage de l'éclairage, 11/12/2026 : sans carte graphique, rien à calculer)
        updateEnvironment() {},
    });
    // (carte d'ombres créée par three.js au premier dessin des ombres)
    const drawShadows = () => {
        for (const l of [g.sunLight, g.detailLight]) if (l.castShadow && !l.shadow.map) l.shadow.map = target(`ombres ${l.name} ${l.shadow.mapSize.x}`);
    };
    return { g, freed, drawShadows };
}

test('ombres coupées : cartes d\'ombres rendues, recréées à leur retour', async () => {
    const { g, freed, drawShadows } = await bench();
    g.setShadows(4096);
    drawShadows();
    assert.deepEqual(freed, []);
    g.setShadows(0);
    assert.deepEqual(freed, ['ombres soleil 4096', 'ombres carte fine 4096']);
    assert.equal(g.sunLight.shadow.map, null);
    assert.equal(g.detailLight.shadow.map, null);
    assert.equal(g.renderer.shadowMap.enabled, false);
    assert.equal(g.sunLight.castShadow, false);
    // Coupées deux fois : rien de plus
    g.setShadows(0);
    assert.equal(freed.length, 2);
    // Retour à la même finesse : three.js recrée les cartes (map nulle), rien à libérer
    g.setShadows(4096);
    assert.equal(freed.length, 2);
    drawShadows();
    assert.equal(g.sunLight.shadow.map.width, 4);
    // Autre finesse : comme avant, cartes refaites à la bonne taille
    g.setShadows(2048);
    assert.deepEqual(freed.slice(2), ['ombres soleil 4096', 'ombres carte fine 4096']);
    assert.equal(g.sunLight.shadow.mapSize.x, 2048);
});

test('lissage temporel, occlusion ambiante, nuages volumiques, halo coupés : leurs cibles rendues', async () => {
    const { g, freed } = await bench();
    // Effets gardés : rien n'est libéré
    g.setTemporalAA(true);
    g.setLightingLevel('complet');
    g.setCloudLevel('complet', 1);
    g.setBloom(true);
    assert.deepEqual(freed, []);
    g.setTemporalAA(false);
    assert.deepEqual(freed.splice(0), ['lissage 1', 'lissage 2', 'seconde cible du composeur']);
    g.setLightingLevel('leger');
    assert.deepEqual(freed.splice(0), ['occlusion']);
    g.setCloudLevel('leger', 0.5);
    assert.deepEqual(freed.splice(0), ['nuages', 'nuages historique 1', 'nuages historique 2']);
    g.setBloom(false);
    assert.deepEqual(freed.splice(0), ['halo clair', 'halo h1', 'halo h2', 'halo v1', 'halo v2']);
});
