// HUD du F-15 net (06/12/2026) : avec le lissage temporel, le HUD et la symbologie des armes (hudSymbols, sur le même
// verre) étaient dessinés par OverlayPass, avant la passe TAA, sans profondeur : décalés de ±0,25 px, mélangés à
// l'historique et reprojetés à la profondeur du décor (flou, traînée sur l'horizon en virage). HudPass les dessine après
// la passe TAA, le halo et la mesure de l'exposition, caméra remise sans décalage, hors de l'historique du TAA ; le verre
// du collimateur et les autres transparents restent dans OverlayPass ; profondeur de la scène testée dans leur shader.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Scene } from 'three';

afterEach(() => { delete globalThis.document; });

test('ordre des passes : TAA, halo, exposition, puis HUD, puis sonde et passe finale', () => {
    const source = readFileSync(new URL('../js/Graphics.js', import.meta.url), 'utf8');
    const at = (pass) => {
        const i = source.indexOf(`this.composer.addPass(${pass});`);
        assert.ok(i > 0, `${pass} ajoutée au composeur`);
        return i;
    };
    const order = ['this.overlay', 'this.taa', 'this.bloom', 'this.exposure', 'this.hud', 'this.probe', 'this.final'].map(at);
    assert.deepEqual([...order].sort((a, b) => a - b), order, 'HUD après TAA, halo et exposition, avant la sonde et la passe finale');
    // Avec le lissage temporel actif : HUD retiré d'OverlayPass, dessiné par HudPass
    assert.match(source, /this\.hud\.active = this\.taa\.enabled && Boolean\(depth\);/);
    assert.match(source, /this\.overlay\.skipHud = this\.hud\.active;/);
});

test('HUD du F-15 : marqué HUD, shader caché par la profondeur de la scène', async () => {
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({}) }) };
    const { F15Cockpit } = await import('../js/F15Cockpit.js');
    const { isHud, isOverlay } = await import('../js/Overlay.js');
    const cockpit = new F15Cockpit();
    assert.ok(isHud(cockpit.hud.mesh) && isOverlay(cockpit.hud.mesh), 'HUD : après les nuages, et après le TAA');
    const material = cockpit.hud.mesh.material;
    const shader = { uniforms: {}, fragmentShader: 'void main() {\n}' };
    material.onBeforeCompile(shader);
    assert.match(shader.fragmentShader, /if \(uHudDepth > 0\.5 && gl_FragCoord\.z > texture2D\(tHudDepth, gl_FragCoord\.xy \/ uHudSize\)\.r \+ 1e-6\) discard;/,
        'caché par les montants de la cabine (profondeur de la scène)');
    assert.ok('tHudDepth' in shader.uniforms && 'uHudDepth' in shader.uniforms);
});

test('HudPass : image lissée copiée hors de l\'historique, HUD dessiné dessus sans décalage, la suite lit cette cible', async () => {
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({}) }) };
    const { HudPass } = await import('../js/Graphics.js');
    const { markHud, markOverlay, HUD_UNIFORMS } = await import('../js/Overlay.js');
    const scene = new Scene(), camera = new PerspectiveCamera();
    const hud = markHud(new Mesh(new PlaneGeometry(), new MeshBasicMaterial({ transparent: true })));
    const glass = markOverlay(new Mesh(new PlaneGeometry(), new MeshBasicMaterial({ transparent: true })));
    scene.add(hud, glass);
    const pass = new HudPass(scene, camera);
    const events = [];
    pass.taa = { restoreCamera: () => events.push('caméra sans décalage') };
    pass.composer = { readBuffer: null };
    const taaOutput = { texture: { name: 'historique TAA' }, width: 1280, height: 720 };
    const free = { texture: {}, width: 1280, height: 720 };
    const renderer = {
        autoClear: true, shadowMap: { autoUpdate: true },
        setRenderTarget: (target) => events.push(target === free ? 'cible libre' : `cible ${target?.texture?.name}`),
        render: (root) => events.push(`dessin ${root.children.map((o) => (o === hud ? 'HUD' : 'autre')).join(',')}, profondeur ${HUD_UNIFORMS.uHudDepth.value} (${HUD_UNIFORMS.tHudDepth.value?.name}), depthTest ${hud.material.depthTest}`),
    };
    pass._copy.render = () => events.push(`copie ${pass._copy.material.uniforms.tDiffuse.value.name}`);
    // Inactive (sans lissage temporel) : rien
    pass.render(renderer, free, taaOutput);
    assert.deepEqual(events, []);
    pass.active = true;
    pass.depthTexture = { name: 'profondeur' };
    pass.render(renderer, free, taaOutput);
    assert.deepEqual(events, ['cible libre', 'copie historique TAA', 'caméra sans décalage', 'dessin HUD, profondeur 1 (profondeur), depthTest false']);
    assert.equal(pass.composer.readBuffer, free, 'sonde et passe finale lisent l\'image avec le HUD');
    assert.equal(HUD_UNIFORMS.uHudDepth.value, 0);
    // (profondeur de la scène lue pendant ce dessin seulement : gardée par les matières du HUD, three.js la recréait à leur
    // dessin suivant par OverlayPass, à son ancienne taille, une fois détachée de la cible ; erreur WebGL 1286 au retour
    // d'un préréglage qui la rattache, voir Graphics._resetSceneTarget)
    assert.equal(HUD_UNIFORMS.tHudDepth.value, null, 'profondeur de la scène rendue après le dessin');
    assert.deepEqual(HUD_UNIFORMS.uHudSize.value, { x: 1280, y: 720 });
    assert.equal(hud.material.depthTest, true, 'réglages des matières remis');
    assert.equal(renderer.autoClear, true);
    assert.equal(camera.layers.mask, 1);
    pass.dispose();
});
