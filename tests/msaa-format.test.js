// Cible de la scène que la carte graphique sait dessiner (11/12/2026). Le MSAA de la cible de la scène (RGBA16F) était
// borné par MAX_SAMPLES seul, qui ne vaut que pour les formats du cœur de WebGL 2 : RGBA16F, dessinable par extension,
// peut admettre moins d'échantillons (pilotes mobiles), et renderbufferStorageMultisample échoue alors : cible
// incomplète, écran noir, erreur WebGL à chaque image. Aucune vérification de la cible, et cartes d'ombres de 4096 sans
// regarder MAX_TEXTURE_SIZE (2048 au moins en WebGL 2). Ici, sans carte graphique : contexte WebGL simulé (réponses de
// getInternalformatParameter et de checkFramebufferStatus choisies), objets de three.js réels pour la cible. Là où tout
// est permis (ordinateurs, iPhone récents) : mêmes réglages qu'avant (4 échantillons, ombres de 4096). Dans le vrai jeu :
// window.__sim.graphicsCaps() (maxSamples, sceneTargetFallback).
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { DepthTexture, Vector2, WebGLRenderTarget } from 'three';

afterEach(() => { delete globalThis.document; });

async function load() {
    globalThis.document ??= { hidden: false, createElement: () => ({ getContext: () => ({}) }) };
    return import('../js/Graphics.js');
}

// Contexte WebGL 2 simulé : nombres d'échantillons permis pour RGBA16F (null : contexte perdu), statut des framebuffers
const GL = { RENDERBUFFER: 0x8d41, RGBA16F: 0x881a, SAMPLES: 0x80a9, FRAMEBUFFER: 0x8d40, FRAMEBUFFER_COMPLETE: 0x8cd5,
    FRAMEBUFFER_INCOMPLETE_MULTISAMPLE: 0x8d56 };
function fakeGl({ samples = [8, 4, 2], status = GL.FRAMEBUFFER_COMPLETE } = {}) {
    const gl = { ...GL, queries: [], checks: 0, lost: false, status,
        getInternalformatParameter(target, format, name) {
            gl.queries.push([target, format, name]);
            return samples === null ? null : Int32Array.from(samples);
        },
        checkFramebufferStatus(target) {
            assert.equal(target, GL.FRAMEBUFFER);
            gl.checks++;
            return gl.status;
        },
        isContextLost: () => gl.lost,
    };
    return gl;
}

test('échantillons permis pour RGBA16F : plafond pris au format, ordinateur inchangé (4)', async () => {
    const { sceneTargetSamples } = await load();
    // Ordinateur (RTX, ANGLE) : le format admet 8, 4, 2 : 4 demandés, 4 gardés ; Moyen ou iPhone (2) : 2
    let gl = fakeGl({ samples: [8, 4, 2] });
    assert.equal(sceneTargetSamples(gl, true, 4), 4);
    assert.equal(sceneTargetSamples(gl, true, 2), 2);
    assert.deepEqual(gl.queries[0], [GL.RENDERBUFFER, GL.RGBA16F, GL.SAMPLES]);
    // Pilote mobile : RGBA16F à 2 échantillons au plus, ou aucun (alors que MAX_SAMPLES vaut 4)
    assert.equal(sceneTargetSamples(fakeGl({ samples: [2] }), true, 4), 2);
    assert.equal(sceneTargetSamples(fakeGl({ samples: [] }), true, 4), 0);
    // Contexte perdu (réponse nulle) : plafond gardé
    assert.equal(sceneTargetSamples(fakeGl({ samples: null }), true, 4), 4);
    // Cible en 8 bits (sans demi-flottants dessinables) : MAX_SAMPLES suffit, et la question sur RGBA16F, alors non
    // dessinable, serait une erreur WebGL : pas posée. Rien demandé : pas posée non plus
    gl = fakeGl({ samples: [] });
    assert.equal(sceneTargetSamples(gl, false, 4), 4);
    assert.equal(sceneTargetSamples(gl, true, 0), 0);
    assert.equal(gl.queries.length, 0);
    // Faux renderers des autres tests (sans contexte) : comme avant
    assert.equal(sceneTargetSamples(undefined, true, 4), 4);
});

// Graphics sans rendu : cible de la scène réelle (three.js), framebuffer multi-échantillonné simulé comme three.js le
// range dans ses propriétés (créé au premier dessin, nouveau après chaque libération de la cible)
async function bench(gl) {
    const { Graphics } = await load();
    const target = new WebGLRenderTarget(1440, 696, { samples: 4 });
    const properties = new Map();
    let current = null, freed = 0;
    target.addEventListener('dispose', () => { freed++; properties.delete(target); });
    const renderer = {
        properties: { get: (object) => { if (!properties.has(object)) properties.set(object, {}); return properties.get(object); } },
        getContext: () => gl,
        getRenderTarget: () => current,
        setRenderTarget(t) { current = t; },
        capabilities: { isWebGL2: true },
    };
    const g = Object.create(Graphics.prototype);
    Object.assign(g, { renderer, composer: { renderTarget1: target }, _depthTexture: new DepthTexture(1, 1), maxSamples: 4 });
    // Une image dessinée : three.js crée le framebuffer de la cible s'il n'existe pas, puis la vérification
    const draw = () => {
        const props = renderer.properties.get(target);
        if (target.samples > 0) props.__webglMultisampledFramebuffer ??= { id: Math.random() };
        g._checkSceneTarget();
    };
    return { g, target, draw, freed: () => freed, current: () => current };
}

test('cible de la scène complète : vérifiée une fois par création, rien ne change', async () => {
    const gl = fakeGl();
    const { g, target, draw, freed, current } = await bench(gl);
    draw();
    assert.equal(gl.checks, 1);
    // Images suivantes : même framebuffer, pas de nouvelle vérification (checkFramebufferStatus attend la carte graphique)
    for (let i = 0; i < 10; i++) draw();
    assert.equal(gl.checks, 1);
    assert.equal(target.samples, 4);
    assert.equal(g.maxSamples, 4);
    assert.equal(freed(), 0);
    assert.equal(current(), null, 'cible du moment remise');
    assert.equal(g.sceneTargetFallback, undefined);
    // Cible recréée (taille, échantillonnage, retour du contexte) : vérifiée de nouveau
    g._resetSceneTarget();
    draw();
    assert.equal(gl.checks, 2);
    assert.equal(target.samples, 4);
});

test('cible de la scène incomplète : repli sans MSAA pour la session, cible refaite', async () => {
    const gl = fakeGl({ status: GL.FRAMEBUFFER_INCOMPLETE_MULTISAMPLE });
    const { g, target, draw, freed } = await bench(gl);
    const warn = console.warn;
    const warnings = [];
    console.warn = (...args) => warnings.push(args.join(' '));
    try {
        draw();
    } finally {
        console.warn = warn;
    }
    assert.equal(target.samples, 0);
    assert.equal(g.maxSamples, 0);
    assert.equal(freed(), 1, 'cible libérée : three.js la recrée sans MSAA à la prochaine image');
    assert.match(g.sceneTargetFallback, /MSAA 4 refusé \(0x8d56\)/);
    assert.equal(warnings.length, 1);
    // Sans MSAA : plus rien à vérifier ; un préréglage qui redemande 4 échantillons reste à 0
    draw();
    assert.equal(gl.checks, 1);
    g.setAntialias(4);
    assert.equal(target.samples, 0);
});

test('contexte perdu ou statut sans valeur : aucun repli, vérifiée au retour', async () => {
    const gl = fakeGl({ status: 0 });
    const { g, target, draw } = await bench(gl);
    gl.lost = true;
    draw();
    assert.equal(gl.checks, 0, 'contexte perdu : pas de vérification');
    gl.lost = false;
    // (statut 0 : erreur de l'appel, pas une cible incomplète)
    draw();
    assert.equal(gl.checks, 1);
    assert.equal(target.samples, 4);
    assert.equal(g.maxSamples, 4);
});

test('cartes d\'ombres au plus MAX_TEXTURE_SIZE ; 4096 gardé là où la carte graphique le permet', async () => {
    const { Graphics } = await load();
    const light = () => ({ castShadow: true, visible: true, userData: { shadowSize: 100 }, shadow: { mapSize: new Vector2(2048, 2048), map: null } });
    const make = (maxTextureSize) => {
        const g = Object.create(Graphics.prototype);
        Object.assign(g, { renderer: { shadowMap: { enabled: true }, capabilities: { maxTextureSize } },
            maxShadowSize: Infinity, sunLight: light(), detailLight: light(), _setShadowSize() {} });
        return g;
    };
    const small = make(2048);
    small.setShadows(4096);
    assert.equal(small.sunLight.shadow.mapSize.x, 2048);
    assert.equal(small.detailLight.shadow.mapSize.x, 2048);
    small.setShadows(1024);
    assert.equal(small.sunLight.shadow.mapSize.x, 1024);
    const desktop = make(16384);
    desktop.setShadows(4096);
    assert.equal(desktop.sunLight.shadow.mapSize.x, 4096);
    // (faux renderers sans capacités, autres tests : comme avant)
    const bare = make(undefined);
    bare.setShadows(4096);
    assert.equal(bare.sunLight.shadow.mapSize.x, 4096);
});
