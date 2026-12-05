// Calcul en flottants 32 bits comme la carte graphique (Math.fround après chaque opération), pour chiffrer hors
// navigateur ce qu'un shader perd loin de l'origine du monde (tests/volumetric-precision.test.js). Vecteurs : tableaux
// de nombres ; matrices : 16 éléments colonne par colonne (Matrix4.elements) ou 9 (mat3 du GLSL).
const f = Math.fround;

export const f32 = (v) => (typeof v === 'number' ? f(v) : Array.from(v, f));
export const add = (a, b) => a.map((v, i) => f(v + b[i]));
export const sub = (a, b) => a.map((v, i) => f(v - b[i]));
export const scale = (a, k) => a.map((v) => f(v * k));
export const divide = (a, k) => a.map((v) => f(v / k));
export const dot = (a, b) => a.reduce((s, v, i) => f(s + f(v * b[i])), 0);
export const length = (a) => f(Math.sqrt(dot(a, a)));
export const normalize = (a) => divide(a, length(a));

// Matrice × vecteur (n = 3 ou 4), éléments de la matrice arrondis comme une uniforme envoyée à la carte graphique
export function transform(m, v) {
    const n = v.length, out = [];
    for (let row = 0; row < n; row++) {
        let s = 0;
        for (let col = 0; col < n; col++) s = f(s + f(f(m[col * n + row]) * v[col]));
        out.push(s);
    }
    return out;
}
