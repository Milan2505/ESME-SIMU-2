// Occlusion ambiante, moins de travail pour la même image (lot 3 de l'optimisation, 11/12/2026) :
//  - sortie anticipée de la passe AO au-delà de la portée où l'occlusion vaut exactement 1 : mêmes valeurs écrites que
//    le chemin complet (8 échantillons, puis mélange avec 1 par smoothstep), démontré ici en flottants 32 bits sous
//    toutes les façons permises d'arrondir (division à 2,5 ULP près en GLSL ES 3.0, ordre des produits, fma) ;
//  - cible AO en deux canaux (RG16F) quand EXT_color_buffer_float la rend dessinable : seuls r et g sont lus.
// Dans le vrai jeu : captures avant et après (tools/captures.mjs), écart nul attendu.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { HalfFloatType, PerspectiveCamera, RGBAFormat, RGFormat, UnsignedByteType } from 'three';
import { AOPass } from '../js/Lighting.js';

const f = Math.fround;
const bits = new Float32Array(1), ints = new Int32Array(bits.buffer);
// Flottant 32 bits voisin (positif), k pas plus haut (k > 0) ou plus bas (k < 0)
function ulps(x, k) {
    bits[0] = x;
    ints[0] += k;
    return bits[0];
}

// Arrondis permis d'une division : exacte, par l'inverse, ou jusqu'à 3 ULP de part et d'autre (GLSL ES 3.0 : 2,5 ULP)
const DIVISIONS = [(a, b) => f(a / b), (a, b) => f(a * f(1 / b)), ...[-3, -2, -1, 1, 2, 3].map((k) => (a, b) => ulps(f(a / b), k))];
const clamp01 = (x) => Math.min(1, Math.max(0, x));
// smoothstep(e0, e1, x) = t²(3 − 2t), t borné : ordres de calcul possibles
const POLYS = [
    (t) => f(f(t * t) * f(3 - f(2 * t))),
    (t) => f(t * f(t * f(3 - f(2 * t)))),
    (t) => f(f(t * t) * f(3 - f(t + t))),
    (t) => f(t * t * (3 - 2 * t)),
];
// mix(1, y, a) : forme du GLSL, forme a + t(b − a), fma
const MIXES = [
    (y, a) => f(f(1 * f(1 - a)) + f(y * a)),
    (y, a) => f(1 + f(a * f(y - 1))),
    (y, a) => f(1 + a * (y - 1)),
];

// Fin du chemin complet du shader : ao = mix(1, clamp(occ), 1 − smoothstep(e0, e1, dist)), lin = clamp(dist / portée)
function fullPathValues(dist, y, { e0, e1, range }) {
    const out = new Set();
    for (const div of DIVISIONS) {
        const t = clamp01(div(f(dist - e0), f(e1 - e0)));
        for (const poly of POLYS) {
            const a = f(1 - poly(t));
            for (const mix of MIXES) out.add(`ao ${mix(y, a)}`);
        }
        out.add(`lin ${clamp01(div(dist, range))}`);
    }
    return out;
}

function shader() {
    return new AOPass(new PerspectiveCamera()).quad.material.fragmentShader;
}

function constants(text) {
    const exit = text.match(/if \(dist >= ([\d.]+)\) \{ gl_FragColor = vec4\(1\.0, lin, 0\.0, 1\.0\); return; \}/);
    const edges = text.match(/smoothstep\(([\d.]+), ([\d.]+), dist\)/);
    const lin = text.match(/float lin = clamp\(-p\.z \/ ([\d.]+), 0\.0, 1\.0\);/);
    assert.ok(exit && edges && lin, 'sortie anticipée, effacement et distance linéaire présents dans le shader');
    return { threshold: f(Number(exit[1])), e0: Number(edges[1]), e1: Number(edges[2]), range: Number(lin[1]) };
}

test('passe AO : sortie anticipée placée après les dérivées et avant les échantillons', () => {
    const text = shader();
    const exit = text.indexOf('if (dist >= ');
    assert.ok(exit > text.indexOf('dFdy(p)'), 'dérivées calculées avant toute sortie non uniforme');
    assert.ok(exit > text.indexOf('float dist = -p.z;'));
    assert.ok(exit < text.indexOf('for (int i = 0; i < 8; i++)'), 'les 8 échantillons sautés');
    // (chemin complet inchangé : même écriture finale)
    assert.match(text, /ao = mix\(1\.0, clamp\(ao, 0\.0, 1\.0\), 1\.0 - smoothstep\(250\.0, 400\.0, dist\)\);\s*gl_FragColor = vec4\(ao, lin, 0\.0, 1\.0\);/);
});

test('passe AO : au-delà du seuil, le chemin complet écrit exactement (1, 1, 0, 1), quel que soit l\'arrondi', () => {
    const c = constants(shader());
    // (marge sur la fin de l'effacement : t = (seuil − e0) / (e1 − e0) dépasse 1 bien au-delà de l'erreur d'arrondi, donc
    // t borné vaut 1 exactement, smoothstep 1, mix(1, y, 0) = 1 ; idem pour lin)
    assert.ok(c.threshold > c.e1 && c.threshold > c.range);
    const dists = [c.threshold, ulps(c.threshold, 1), ulps(c.threshold, 7), f(c.threshold + 0.5), f(437.3), 500, 1000, f(4321.7), 1e4, 1e5, 4e5];
    // (occlusion du chemin complet bornée dans [0, 1] et finie : profondeurs lues finies, normale unitaire, longueur ≥ 1e-3)
    const ys = [...Array.from({ length: 17 }, (_, i) => i / 16), f(0.3), f(0.7), f(1e-7), ulps(1, -1)];
    for (const dist of dists) {
        for (const y of ys) {
            assert.deepEqual([...fullPathValues(dist, y, c)].sort(), ['ao 1', 'lin 1'], `dist ${dist}, occlusion ${y}`);
        }
    }
});

test('passe AO : sans marge, à 400 m pile, une division arrondie par défaut laisserait ao = 1 − 2⁻²⁴', () => {
    // (raison du seuil au-dessus de 400 m : la sortie à 400 m n'aurait pas été la même image au bit près)
    const values = fullPathValues(400, 0, { e0: 250, e1: 400, range: 400 });
    assert.ok([...values].some((v) => v.startsWith('ao ') && v !== 'ao 1'));
});

const extensions = (...names) => ({ has: (name) => names.includes(name) });
const aoTexture = (options) => new AOPass(new PerspectiveCamera(), options).target.texture;

test('cible AO : RG16F seulement avec EXT_color_buffer_float, sinon comme avant', () => {
    let t = aoTexture({ halfFloat: true, extensions: extensions('EXT_color_buffer_float') });
    assert.deepEqual([t.format, t.type], [RGFormat, HalfFloatType]);
    t = aoTexture({ halfFloat: true, extensions: extensions('EXT_color_buffer_float', 'EXT_color_buffer_half_float') });
    assert.deepEqual([t.format, t.type], [RGFormat, HalfFloatType]);
    // (seulement EXT_color_buffer_half_float : RG16F dessinable non garanti en WebGL 2)
    t = aoTexture({ halfFloat: true, extensions: extensions('EXT_color_buffer_half_float') });
    assert.deepEqual([t.format, t.type], [RGBAFormat, HalfFloatType]);
    // (extensions inconnues, bancs d'essai : comme avant)
    t = aoTexture({ halfFloat: true });
    assert.deepEqual([t.format, t.type], [RGBAFormat, HalfFloatType]);
    // (sans demi-flottants : 8 bits RGBA, comme avant)
    t = aoTexture({ halfFloat: false, extensions: extensions('EXT_color_buffer_float') });
    assert.deepEqual([t.format, t.type], [RGBAFormat, UnsignedByteType]);
    t = aoTexture();
    assert.deepEqual([t.format, t.type], [RGBAFormat, UnsignedByteType]);
});

test('cible AO : Graphics lui donne les extensions de la carte graphique', () => {
    const source = readFileSync(new URL('../js/Graphics.js', import.meta.url), 'utf8');
    assert.match(source, /new AOPass\(camera, \{ halfFloat: this\.halfFloat, extensions \}\)/);
});

test('cible AO : seuls ses canaux r et g sont lus (b et a absents d\'une cible RG)', () => {
    const files = ['simulator.js', ...readdirSync(new URL('../js/', import.meta.url), { recursive: true }).filter((n) => n.endsWith('.js')).map((n) => `js/${n.replaceAll('\\', '/')}`)];
    let reads = 0;
    for (const file of files) {
        const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
        for (const m of source.matchAll(/\b(?:texture2D|texture|texelFetch|textureLod)\s*\(\s*tAO\b[^;]*/g)) {
            reads++;
            assert.match(m[0], /\)\s*\.(?:rg|r|g)\b/, `${file} : ${m[0]}`);
        }
    }
    assert.ok(reads >= 2, 'lectures de tAO trouvées (aoFactor)');
});
