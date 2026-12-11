// HUD du F-15 net (11/12/2026, chantier « nuages zéro défaut ») : la symbologie (et celle des armes, dessinée sur le même
// verre) était dessinée dans OverlayPass, avant le lissage temporel, sans écrire sa profondeur : décalée de ±0,25 px à
// chaque image, mêlée à l'historique et reprojetée à la profondeur du décor derrière elle (HUD flou, traînée en virage).
// Elle est maintenant dessinée par HudPass après le TAA et l'exposition, avec la caméra sans décalage, dans sa propre
// cible posée par la passe finale (au point où il était dans l'image de la scène : même éclat qu'avant) ; occlusion par la cabine gardée (profondeur de la scène lue
// par son shader). Captures : tools/hud-f15.mjs --zoom (--fixe, --virage=15)
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Color, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene } from 'three';
import { HudPass, FinalPass } from '../js/Graphics.js';
import { HUD_LAYER, OVERLAY_LAYER, HUD_DEPTH, markHud, markOverlay, isHud, hudRoots, overlayRoots } from '../js/Overlay.js';

afterEach(() => { delete globalThis.document; });

test('Graphics : passe du HUD après la passe TAA, le halo et l\'exposition, avant la passe finale', () => {
    const source = readFileSync(new URL('../js/Graphics.js', import.meta.url), 'utf8');
    const passes = [...source.matchAll(/this\.composer\.addPass\(([^)]*)\)/g)].map((m) => m[1]);
    const at = (name) => {
        const i = passes.findIndex((p) => p.includes(name));
        assert.ok(i >= 0, `passe ${name} ajoutée au composeur`);
        return i;
    };
    assert.ok(at('this.overlay') < at('this.taa'), 'OverlayPass avant le TAA');
    assert.ok(at('this.taa') < at('this.hudPass'), 'HUD après le TAA');
    assert.ok(at('this.bloom') < at('this.hudPass'), 'HUD après le halo');
    assert.ok(at('this.exposure') < at('this.hudPass'), 'HUD après l\'exposition automatique');
    assert.ok(at('this.hudPass') < at('this.final'), 'HUD avant la passe finale (qui le pose sur l\'image)');
    assert.match(source, /this\.hudPass\.taa = this\.taa;/, 'décalage de la caméra retiré par la passe du HUD');
});

test('passe finale : HUD posé sur l\'image lissée, là où il était dans la scène (après l\'occlusion, avant exposition et tone mapping)', () => {
    const shader = new FinalPass(null).material.fragmentShader;
    const image = shader.indexOf('gl_FragColor = texture2D( tDiffuse, vUv );'), ao = shader.indexOf('aoFactor(gl_FragColor.rgb, vUv)');
    const hud = shader.indexOf('texture2D(tHud, vUv)'), exposure = shader.indexOf('uAutoExposure > 0.0');
    const toneMapping = shader.indexOf('NeutralToneMapping( gl_FragColor.rgb )');
    assert.ok(image > 0 && ao > image && hud > ao && exposure > hud && toneMapping > exposure, 'ordre dans le shader');
    // (couleurs multipliées par l'alpha dans la cible du HUD : mélange normal, comme son dessin dans l'image de la scène)
    assert.match(shader, /gl_FragColor\.rgb = gl_FragColor\.rgb \* \(1\.0 - hud\.a\) \+ hud\.rgb;/);
});

// Renderer factice : relève chaque dessin (calques de la caméra, cible, projection, objets)
function fakeRenderer() {
    const draws = [];
    let target = null, clearColor = new Color(0x123456), clearAlpha = 1;
    const renderer = {
        autoClear: true,
        shadowMap: { autoUpdate: true },
        draws,
        clears: [],
        setRenderTarget: (t) => { target = t; },
        getRenderTarget: () => target,
        getClearColor: (c) => c.copy(clearColor),
        getClearAlpha: () => clearAlpha,
        setClearColor: (c, a) => { clearColor = new Color(c); clearAlpha = a; },
        clear: (color) => renderer.clears.push({ target, color, alpha: clearAlpha, autoClear: renderer.autoClear }),
        render: (root, camera) => draws.push({ target, layers: camera.layers.mask, e8: camera.projectionMatrix.elements[8],
            children: [...root.children], autoClear: renderer.autoClear, depth: HUD_DEPTH.uHudSceneDepth.value }),
    };
    return renderer;
}

test('HudPass : HUD dessiné sans décalage de la caméra, seul sur son calque, dans sa cible effacée, posé par la passe finale', () => {
    const scene = new Scene(), camera = new PerspectiveCamera(60, 16 / 9, 0.1, 1000);
    const hud = new Mesh(undefined, new MeshBasicMaterial({ transparent: true, depthWrite: false }));
    const smoke = new Mesh(undefined, new MeshBasicMaterial({ transparent: true, depthWrite: false }));
    scene.add(markHud(hud), markOverlay(smoke));
    const pass = new HudPass(scene, camera);
    const final = { uniforms: { tHud: { value: null }, uHud: { value: 0 } } };
    // (TAA factice : caméra décalée, comme pendant composer.render ; restoreCamera la remet)
    const taa = { restoreCamera() { camera.projectionMatrix.elements[8] = 0; } };
    camera.projectionMatrix.elements[8] = 0.003;
    Object.assign(pass, { taa, final, depthTexture: { isDepthTexture: true } });
    pass.setSize(640, 360);
    const renderer = fakeRenderer();
    pass.render(renderer, null, null);
    assert.equal(renderer.draws.length, 1);
    const draw = renderer.draws[0];
    assert.equal(draw.target, pass.target, 'dans la cible du HUD, pas dans l\'image lue par le TAA');
    assert.equal(draw.layers, 1 << HUD_LAYER, 'calque du HUD seul');
    assert.equal(draw.e8, 0, 'caméra sans décalage');
    assert.deepEqual(draw.children, [hud], 'HUD seul (fumée : OverlayPass)');
    assert.equal(draw.depth, 1, 'profondeur de la scène lue (occlusion par les montants)');
    assert.equal(renderer.clears.length, 1);
    assert.ok(renderer.clears[0].target === pass.target && renderer.clears[0].alpha === 0, 'cible effacée, transparente');
    assert.equal(final.uniforms.uHud.value, 1);
    assert.equal(final.uniforms.tHud.value, pass.target.texture);
    assert.equal(HUD_DEPTH.uHudSceneTexel.value.x, 1 / 640);
    // Réglages du renderer rendus
    assert.ok(renderer.autoClear === true && renderer.shadowMap.autoUpdate === true && camera.layers.mask === 1);
    // Vue extérieure (HUD caché) : rien de dessiné, rien de posé
    hud.visible = false;
    pass.render(renderer, null, null);
    assert.equal(renderer.draws.length, 1);
    assert.ok(final.uniforms.uHud.value === 0 && final.uniforms.tHud.value === null);
    // Sans profondeur de la scène (préréglage sans TAA) : HUD dessiné quand même, profondeur demandée à Graphics
    hud.visible = true;
    pass.depthTexture = null;
    pass.render(renderer, null, null);
    assert.ok(renderer.draws[1].depth === 0 && pass.needsDepth === true);
});

test('HUD hors d\'OverlayPass : calque à part, même sous un objet marqué après les nuages', () => {
    assert.notEqual(HUD_LAYER, OVERLAY_LAYER);
    const scene = new Scene(), group = new Group();
    const hud = new Mesh(undefined, new MeshBasicMaterial({ transparent: true, depthWrite: false }));
    group.add(markHud(hud));
    scene.add(markOverlay(group));
    assert.ok(isHud(hud));
    assert.ok(hudRoots(scene).includes(hud));
    assert.ok(overlayRoots(scene).includes(group));
    assert.equal(hud.layers.mask, 1 << HUD_LAYER, 'pas sur le calque d\'OverlayPass');
});

test('matière du HUD : fragment caché par la profondeur de la scène (montants de la cabine)', () => {
    const material = new MeshBasicMaterial({ transparent: true });
    markHud(new Mesh(undefined, material));
    const shader = { uniforms: {}, fragmentShader: 'void main() {\n\tgl_FragColor = vec4(1.0);\n}' };
    material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.tHudSceneDepth, HUD_DEPTH.tHudSceneDepth);
    assert.match(shader.fragmentShader, /texture2D\(tHudSceneDepth, gl_FragCoord\.xy \* uHudSceneTexel\)\.r < gl_FragCoord\.z\) discard;/);
    assert.ok(material.customProgramCacheKey().includes('hud'));
});

test('F-15 : symbologie du HUD marquée pour HudPass ; simulator.js ne la remet pas dans OverlayPass en cabine', async () => {
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({}) }) };
    const { F15Cockpit } = await import('../js/F15Cockpit.js');
    const cockpit = new F15Cockpit();
    assert.ok(isHud(cockpit.hud.mesh));
    const source = readFileSync(new URL('../simulator.js', import.meta.url), 'utf8');
    const fn = source.match(/function updateCabinOverlay\(\) \{([\s\S]*?)\n\}/)?.[1];
    assert.match(fn, /\|\| isHud\(o\)\) return;/);
});
