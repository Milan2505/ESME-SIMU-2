// Cibles brutes de la passe des nuages -> images 8 bits (instantané d'une anomalie grave et relevé F9, Diagnostic.js) :
// couleur (demi-flottants ramenés en 8 bits, tons compressés v / (1 + v), gamma 2,2) et, à part, canal alpha en gris ;
// lignes de WebGL (de bas en haut) remises de haut en bas. Même résultat que la boucle d'avant (DataUtils.fromHalfFloat
// de three.js à chaque canal de chaque point), par des tables de 65 536 valeurs : quelques ms au lieu de centaines pour
// une cible de 1180 × 788.
// Pur : aucun accès au navigateur ni à three.js (tests/instantane.test.js) ; importé aussi par le fil de calcul des
// instantanés (SnapshotWorker.js, US-155 : conversion et encodage hors du fil principal).

// Demi-flottant (IEEE 754 binaire16, entier de 16 bits) -> nombre, comme DataUtils.fromHalfFloat de three.js
export function halfToFloat(bits) {
    const sign = bits & 0x8000 ? -1 : 1, exponent = (bits >> 10) & 0x1f, fraction = bits & 0x3ff;
    if (exponent === 0) return sign * 2 ** -14 * (fraction / 1024);
    if (exponent === 31) return fraction ? NaN : sign * Infinity;
    return sign * 2 ** (exponent - 15) * (1 + fraction / 1024);
}

// (valeur -> 8 bits ; NaN : 0, comme Uint8ClampedArray le faisait avant)
const tone = (v) => Math.round(255 * Math.min(1, Math.max(0, v / (1 + v))) ** (1 / 2.2)) || 0;
const unit = (v) => Math.round(255 * Math.min(1, Math.max(0, v))) || 0;

// Tables valeur brute -> 8 bits (couleur, alpha), une par type de cible, faites au premier usage
const tables = new Map();
function tablesFor(half) {
    let t = tables.get(half);
    if (!t) {
        const n = half ? 65536 : 256, value = half ? halfToFloat : (i) => i / 255;
        t = { color: new Uint8Array(n), alpha: new Uint8Array(n) };
        for (let i = 0; i < n; i++) {
            const v = value(i);
            t.color[i] = tone(v);
            t.alpha[i] = unit(v);
        }
        tables.set(half, t);
    }
    return t;
}

// Lignes [y0, y1) de l'image (de haut en bas) d'une cible brute de w × h points RGBA (raw : Uint16Array de
// demi-flottants si half, sinon Uint8Array) : color et alpha (RGBA 8 bits, w × h × 4, opaques) remplis
export function targetRows(raw, w, h, half, color, alpha, y0 = 0, y1 = h) {
    const t = tablesFor(half), tc = t.color, ta = t.alpha;
    for (let y = y0; y < y1; y++) {
        let src = (h - 1 - y) * w * 4, dst = y * w * 4;
        for (let x = 0; x < w; x++, src += 4, dst += 4) {
            color[dst] = tc[raw[src]];
            color[dst + 1] = tc[raw[src + 1]];
            color[dst + 2] = tc[raw[src + 2]];
            color[dst + 3] = 255;
            const a = ta[raw[src + 3]];
            alpha[dst] = a;
            alpha[dst + 1] = a;
            alpha[dst + 2] = a;
            alpha[dst + 3] = 255;
        }
    }
}
