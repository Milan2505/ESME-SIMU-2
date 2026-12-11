// Canvas sans tampon de profondeur (simulator.js, createRenderer, 11/12/2026 : depth: false). Permis tant que rien ne
// dessine de 3D directement dans le canvas : seule la passe finale (FinalPass, un quad plein écran, dernière passe du
// composeur, la seule à renderToScreen) y dessine ; tout le reste vise une cible de rendu. Garde-fou sur les sources :
// aucun setRenderTarget(null) dans le jeu, aucune passe ajoutée hors de Graphics.js, passe finale ajoutée en dernier. Un
// dessin à l'écran ajouté plus tard fait échouer ce test : revoir alors depth: false (sans profondeur, son test de
// profondeur passerait toujours). Image inchangée dans le vrai jeu : captures (tools/captures.mjs), tests e2e ; mémoire
// du tampon d'affichage (MemoryWatch, getContextAttributes().depth) : tests/e2e/iphone.spec.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const sources = ['simulator.js',
    ...readdirSync(new URL('js/', root), { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => `js/${f.replaceAll('\\', '/')}`)];

test('canvas créé sans tampon de profondeur', () => {
    const simulator = read('simulator.js');
    assert.match(simulator, /new THREE\.WebGLRenderer\(\{ canvas, antialias: false, depth: false \}\)/);
});

test('rien ne vise le canvas directement : aucun setRenderTarget(null), passes ajoutées par Graphics seul', () => {
    for (const file of sources) {
        const text = read(file);
        assert.doesNotMatch(text, /setRenderTarget\(\s*null\s*\)/, `${file} : dessin direct dans le canvas`);
        if (file !== 'js/Graphics.js') assert.doesNotMatch(text, /\.(addPass|insertPass)\(/, `${file} : passe ajoutée hors de Graphics.js`);
    }
});

test('passe finale ajoutée en dernier au composeur (seule à dessiner à l\'écran)', () => {
    const passes = [...read('js/Graphics.js').matchAll(/this\.composer\.addPass\(([^)]*)\)/g)].map((m) => m[1].trim());
    assert.ok(passes.length > 5);
    assert.equal(passes.at(-1), 'this.final');
    assert.equal(passes.filter((p) => p === 'this.final').length, 1);
});
