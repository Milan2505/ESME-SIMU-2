// Bruit bleu (pur, tests/blue-noise.test.js) : tableau n × n de rangs répartis de 0 à 255, chaque seuil donnant des
// points aussi éloignés que possible les uns des autres (méthode « void-and-cluster » d'Ulichney, 1993, sur un tore :
// le tableau se répète sans couture). Sert au décalage de départ de la marche des nuages volumiques : avec un bruit
// blanc (hachage), l'erreur du décalage tombe dans toutes les fréquences, en grain visible ; avec un bruit bleu, elle
// tombe dans les hautes fréquences, que la moyenne du voisinage 3 × 3 et l'historique effacent.
// Tirage à graine (même tableau à chaque chargement : mêmes images en mode test).

const SIGMA = 1.5;      // écart type du noyau gaussien (pixels), valeur d'Ulichney
const RADIUS = 6;       // noyau tronqué à 4 écarts types

export function blueNoise(n = 64, seed = 12345) {
    const size = n * n;
    let s = seed >>> 0;
    const rand = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const kernel = [];
    for (let dy = -RADIUS; dy <= RADIUS; dy++) for (let dx = -RADIUS; dx <= RADIUS; dx++) {
        kernel.push(dx, dy, Math.exp(-(dx * dx + dy * dy) / (2 * SIGMA * SIGMA)));
    }
    const ones = new Uint8Array(size), energy = new Float32Array(size);
    const splat = (i, sign) => {
        const x = i % n, y = (i / n) | 0;
        for (let k = 0; k < kernel.length; k += 3) {
            const xx = (x + kernel[k] + n) % n, yy = (y + kernel[k + 1] + n) % n;
            energy[yy * n + xx] += sign * kernel[k + 2];
        }
    };
    const set = (i, v) => { if (ones[i] !== v) { ones[i] = v; splat(i, v ? 1 : -1); } };
    // Amas le plus serré (point à 1 de plus forte énergie) ; plus grand vide (point à 0 de plus faible énergie)
    const tightest = () => { let best = -1, e = -Infinity; for (let i = 0; i < size; i++) if (ones[i] && energy[i] > e) { e = energy[i]; best = i; } return best; };
    const largestVoid = () => { let best = -1, e = Infinity; for (let i = 0; i < size; i++) if (!ones[i] && energy[i] < e) { e = energy[i]; best = i; } return best; };

    // Motif de départ : 10 % de points au hasard, puis chaque point de l'amas le plus serré déplacé dans le plus grand
    // vide jusqu'à ce que rien ne bouge
    const initial = Math.max(1, Math.round(size * 0.1));
    while (ones.reduce((a, b) => a + b, 0) < initial) set(Math.floor(rand() * size), 1);
    for (let guard = 0; guard < size * 4; guard++) {
        const c = tightest();
        set(c, 0);
        const v = largestVoid();
        if (v === c) { set(c, 1); break; }
        set(v, 1);
    }
    const start = ones.slice();
    const rank = new Uint32Array(size);
    // Rangs des points du motif : on retire l'amas le plus serré, du dernier rang au premier
    let count = initial;
    while (count > 0) {
        const c = tightest();
        set(c, 0);
        rank[c] = --count;
    }
    // Puis les autres : on remplit le plus grand vide, du motif de départ jusqu'au tableau plein
    for (let i = 0; i < size; i++) set(i, start[i]);
    count = initial;
    while (count < size) {
        const v = largestVoid();
        set(v, 1);
        rank[v] = count++;
    }
    const out = new Uint8Array(size);
    for (let i = 0; i < size; i++) out[i] = Math.floor((rank[i] * 256) / size);
    return out;
}
