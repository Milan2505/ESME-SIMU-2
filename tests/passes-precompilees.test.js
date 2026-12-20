// Programmes du post-traitement lancés d'avance (Graphics.precompilePasses, première image du menu) : chaque passe qui
// dessine en vol y figure. US-014 (20/12/2026) : la copie de l'image lissée de HudPass (HUD du F-15 après le lissage
// temporel) n'y était pas ; son programme était compilé au premier passage en cabine du F-15, à +30 s du vol
// (test:images, profil ordinateur, Ultra, les quatre cartes : « hors scène (tDiffuse) », programme créé 0,0 s avant).
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Mesh, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial } from 'three';

afterEach(() => { delete globalThis.document; });

// Graphics réduit à ce que lit precompilePasses ; rend les matières passées à renderer.compile et leur cible
async function precompiled({ taa }) {
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({}) }) };
    const { Graphics, HudPass } = await import('../js/Graphics.js');
    const compiled = [];
    let target = null;
    const renderer = {
        getRenderTarget: () => target,
        setRenderTarget: (t) => { target = t; },
        compile: (object) => { compiled.push([object.material, target]); return new Set([object.material]); },
    };
    const material = (name) => Object.assign(new ShaderMaterial(), { name });
    const writeBuffer = { name: 'writeBuffer' }, readBuffer = { name: 'readBuffer' };
    const hud = new HudPass(new Scene(), new PerspectiveCamera());
    const finalMaterial = material('finale');
    const graphics = {
        renderer,
        hud,
        composer: { renderToScreen: true, writeBuffer, readBuffer },
        final: { fsQuad: { _mesh: new Mesh(new PlaneGeometry(), finalMaterial), render: () => {} }, render() {}, material: finalMaterial, renderToScreen: true },
        bloom: { enabled: false },
        ao: { enabled: false },
        clouds3d: { enabled: false },
        taa: { enabled: taa, quad: { material: material('taa') }, targets: [{ name: 'historique' }] },
        probe: {},
        exposure: { enabled: false },
    };
    const materials = Graphics.prototype.precompilePasses.call(graphics);
    return { compiled, materials, hud, writeBuffer };
}

test('lissage temporel actif : copie de HudPass compilée d\'avance, pour la cible où elle dessine', async () => {
    const { compiled, materials, hud, writeBuffer } = await precompiled({ taa: true });
    const copy = compiled.find(([m]) => m === hud._copy.material);
    assert.ok(copy, 'copie de l\'image lissée (HudPass) compilée avec les passes');
    assert.equal(copy[1], writeBuffer, 'dans une cible du composeur, comme en vol (variante sans tone mapping)');
    assert.ok(materials.has(hud._copy.material), 'rendue à warmUp : premier usage fait avant la première image');
});

// Compilée d'avance seulement, la copie était encore dessinée pour la première fois en vol (+30,6 s, Ville, ordinateur,
// sonde de test:images : « programme créé 81,0 s avant ») : HudPass.warm la dessine une fois dans la cible du
// préchauffage (appelé par WorldLoading.drawOnce, voir tests/prechauffage-particules.test.js)
test('HudPass.warm : copie dessinée une fois dans la cible donnée, source vide, cible remise ; rien sans lissage temporel', async () => {
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({}) }) };
    const { HudPass } = await import('../js/Graphics.js');
    const pass = new HudPass(new Scene(), new PerspectiveCamera());
    const events = [], warmTarget = { name: 'préchauffage' }, current = { name: 'courante' };
    let target = current;
    const renderer = { getRenderTarget: () => target, setRenderTarget: (t) => { target = t; } };
    pass._copy.material.uniforms.tDiffuse.value = { name: 'ancienne image' };
    pass._copy.render = () => events.push(`copie de ${pass._copy.material.uniforms.tDiffuse.value?.name ?? 'rien'} dans ${target.name}`);
    pass.taa = { enabled: false };
    pass.warm(renderer, warmTarget);
    assert.deepEqual(events, [], 'sans lissage temporel : HudPass ne dessine jamais');
    pass.taa.enabled = true;
    pass.warm(renderer, warmTarget);
    assert.deepEqual(events, ['copie de rien dans préchauffage']);
    assert.equal(target, current, 'cible remise');
});

test('sans lissage temporel : HudPass ne dessine rien, sa copie n\'est pas compilée', async () => {
    const { compiled, hud } = await precompiled({ taa: false });
    assert.ok(!compiled.some(([m]) => m === hud._copy.material));
});
