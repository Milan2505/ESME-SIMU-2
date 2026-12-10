// Cible de la scène et texture de profondeur (Graphics._resetSceneTarget, 10/12/2026). Rapports v650 : erreur WebGL
// 1286 (INVALID_FRAMEBUFFER_OPERATION) après un changement de préréglage, F-15 sur Provence. La texture de profondeur de
// la scène, détachée de la cible par un préréglage sans lissage temporel, ni occlusion ambiante, ni nuages volumiques,
// n'était pas libérée, ou était recréée à sa taille d'avant par le HUD du F-15 qui la lisait encore ; rattachée à une
// cible d'une autre taille (résolution automatique changée entretemps), three.js 0.174 ne refait pas son stockage :
// cible incomplète (« Attachments are not all the same size »), plus de scène à l'écran. Ici, sans carte graphique, les
// objets WebGL sont simulés comme three.js les gère ; dans le vrai jeu : tests/e2e/prereglages-vol.spec.js.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { DepthTexture, WebGLRenderTarget } from 'three';

afterEach(() => { delete globalThis.document; });

// Graphics sans rendu : cible de la scène et texture de profondeur réelles (three.js), composeur qui change la taille de
// la cible comme EffectComposer. Objets WebGL simulés comme dans three.js 0.174 (WebGLTextures) :
// - créés au premier dessin (cible) ou à la première lecture par un shader (texture), à la taille notée à ce moment ;
//   three.js pose alors son écouteur « dispose », retiré à la libération : un second dispose ne fait rien ;
// - la cible libérée libère sa texture de profondeur seulement si elle y est attachée à ce moment (deallocateRenderTarget) ;
// - cible recréée avec une texture de profondeur qui existe déjà : three.js corrige image.width et image.height, mais
//   le stockage de la texture garde sa taille (setupDepthTexture, uploadTexture : texStorage2D une seule fois).
async function bench() {
    globalThis.document ??= { hidden: false, createElement: () => ({ getContext: () => ({}) }) };
    const { Graphics } = await import('../js/Graphics.js');
    const css = { width: 960, height: 464 };
    let ratio = 1.5;
    const target = new WebGLRenderTarget(css.width * ratio, css.height * ratio, { samples: 4 });
    const depth = new DepthTexture(1, 1);
    const g = Object.create(Graphics.prototype);
    Object.assign(g, {
        composer: { renderTarget1: target, setPixelRatio(r) { target.setSize(css.width * r, css.height * r); }, setSize() {} },
        renderer: { getPixelRatio: () => ratio, setPixelRatio(r) { ratio = r; } },
        _depthTexture: depth, maxSamples: 4, _cssSize: css, autoResolution: true,
        ao: { enabled: false }, clouds3d: { enabled: false }, taa: { enabled: false },
        _updateCloudResolution() {},
    });
    const storage = new Map();   // objet WebGL simulé -> taille de son stockage
    const create = (object, size) => {
        storage.set(object, size);
        const onDispose = () => {
            object.removeEventListener('dispose', onDispose);
            storage.delete(object);
            if (object === target && target.depthTexture) target.depthTexture.dispose();
        };
        object.addEventListener('dispose', onDispose);
    };
    // Texture lue par un shader : créée si elle n'existe pas, à la taille de son image
    const sample = (texture) => { if (!storage.has(texture)) create(texture, `${texture.image.width} x ${texture.image.height}`); };
    // Une image dessinée dans la cible de la scène
    const draw = () => {
        if (storage.has(target)) return;
        create(target, `${target.width} x ${target.height}`);
        const attached = target.depthTexture;
        if (!attached) return;
        if (!storage.has(attached) || attached.image.width !== target.width || attached.image.height !== target.height) {
            attached.image.width = target.width;
            attached.image.height = target.height;
        }
        sample(attached);
    };
    // Cible complète : profondeur attachée de la même taille que la couleur (sinon INVALID_FRAMEBUFFER_OPERATION)
    const complete = () => !target.depthTexture || storage.get(target.depthTexture) === storage.get(target);
    return { g, target, depth, draw, sample, storage, complete };
}

test('préréglage sans profondeur puis avec, résolution changée entretemps : cible de la scène complète', async () => {
    const { g, target, depth, draw, sample, storage, complete } = await bench();
    // Haut : lissage temporel, profondeur attachée ; résolution automatique baissée d'un cran
    g.taa.enabled = true;
    g._updateDepth();
    assert.equal(target.depthTexture, depth);
    draw();
    g.setPixelRatio(1);
    draw();
    assert.equal(storage.get(depth), '960 x 464');
    assert.ok(complete());
    // Bas (Settings puis Graphics : résolution remise au plus haut, puis lissage temporel coupé) : profondeur détachée et
    // libérée
    g.setPixelRatio(1.5);
    g.taa.enabled = false;
    g._updateDepth();
    assert.equal(target.depthTexture, null);
    assert.ok(!storage.has(depth), 'profondeur détachée : libérée');
    draw();
    // Lue par un shader pendant qu'elle est détachée (HUD du F-15, avant le correctif de HudPass) : à la taille de la cible
    sample(depth);
    assert.equal(storage.get(depth), '1440 x 696');
    // Ultra : profondeur rattachée
    g.taa.enabled = true;
    g._updateDepth();
    draw();
    assert.equal(target.depthTexture, depth);
    assert.equal(storage.get(depth), storage.get(target));
    assert.ok(complete(), `couleur ${storage.get(target)}, profondeur ${storage.get(depth)}`);
});

test('profondeur détachée sans changement d\'échantillonnage, résolution changée, rattachée : cible complète', async () => {
    const { g, target, depth, draw, storage, complete } = await bench();
    // Réglages un par un (« Personnalisé ») : nuages volumiques seuls, coupés, résolution baissée, remis
    g.clouds3d.enabled = true;
    g._updateDepth();
    draw();
    g.clouds3d.enabled = false;
    g._updateDepth();
    assert.ok(!storage.has(depth), 'profondeur détachée : libérée (avant : gardée, three.js ne la libère que attachée)');
    draw();
    g.setPixelRatio(1.2);
    draw();
    g.clouds3d.enabled = true;
    g._updateDepth();
    draw();
    assert.equal(target.depthTexture, depth);
    assert.ok(complete(), `couleur ${storage.get(target)}, profondeur ${storage.get(depth)}`);
});

test('échantillonnage changé, fenêtre redimensionnée : profondeur refaite avec la cible', async () => {
    const { g, target, depth, draw, storage, complete } = await bench();
    g.clouds3d.enabled = true;
    g._updateDepth();
    draw();
    g.setAntialias(2);
    assert.equal(target.samples, 2);
    assert.ok(!storage.has(depth) && !storage.has(target));
    draw();
    // Même échantillonnage : rien n'est refait
    g.setAntialias(2);
    assert.ok(storage.has(depth) && storage.has(target));
    // Fenêtre agrandie (Graphics.setSize : le composeur reçoit la nouvelle taille)
    g.composer.setSize = (width, height) => target.setSize(width * 1.5, height * 1.5);
    g._quality = { goodSeconds: 0, holdUntil: 0 };
    g._autoMaxRatio = () => 1.5;
    g.setSize(1280, 720);
    assert.ok(!storage.has(depth) && !storage.has(target));
    draw();
    assert.equal(storage.get(depth), '1920 x 1080');
    assert.ok(complete());
});
