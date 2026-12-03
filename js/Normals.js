// Normales nulles des modèles 3D (pur). Un sommet à normale nulle (0, 0, 0) se trouve en général sur un triangle presque
// plat (trois points presque alignés : fichiers d'origine, découpes faites au chargement) : il ne couvre presque jamais de
// point de l'image, mais quand il en couvre un, l'éclairage y calcule normalize(0) et ce point vaut NaN (relevé par le
// diagnostic en temps réel le 03/12/2026 : un point NaN de temps en temps sur l'aile du Cessna, en vue extérieure).
// Réparées au chargement : normale des sommets voisins dans ses triangles, sinon normale du triangle, sinon vers le haut.

// Répare une géométrie ; rend le nombre de normales réparées
export function repairZeroNormals(geometry) {
    const normal = geometry?.attributes?.normal, position = geometry?.attributes?.position;
    if (!normal || !position) return 0;
    const count = normal.count, zero = new Uint8Array(count);
    let zeros = 0;
    for (let i = 0; i < count; i++) {
        if (normal.getX(i) === 0 && normal.getY(i) === 0 && normal.getZ(i) === 0) { zero[i] = 1; zeros++; }
    }
    if (!zeros) return 0;
    const near = new Float64Array(count * 3), face = new Float64Array(count * 3);
    const index = geometry.index, triangles = (index ? index.count : position.count) / 3;
    const vertex = (k) => (index ? index.getX(k) : k);
    for (let t = 0; t < triangles; t++) {
        const v = [vertex(t * 3), vertex(t * 3 + 1), vertex(t * 3 + 2)];
        if (!zero[v[0]] && !zero[v[1]] && !zero[v[2]]) continue;
        const p = v.map((i) => [position.getX(i), position.getY(i), position.getZ(i)]);
        const u = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
        const w = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
        const f = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        for (let j = 0; j < 3; j++) {
            const i = v[j];
            if (!zero[i]) continue;
            for (let k = 0; k < 3; k++) face[i * 3 + k] += f[k];
            for (const o of [v[(j + 1) % 3], v[(j + 2) % 3]]) {
                if (zero[o]) continue;
                near[i * 3] += normal.getX(o); near[i * 3 + 1] += normal.getY(o); near[i * 3 + 2] += normal.getZ(o);
            }
        }
    }
    for (let i = 0; i < count; i++) {
        if (!zero[i]) continue;
        let n = [near[i * 3], near[i * 3 + 1], near[i * 3 + 2]];
        if (!(Math.hypot(...n) > 1e-12)) n = [face[i * 3], face[i * 3 + 1], face[i * 3 + 2]];
        const length = Math.hypot(...n);
        if (!(length > 1e-20)) n = [0, 1, 0];
        else n = n.map((x) => x / length);
        normal.setXYZ(i, n[0], n[1], n[2]);
    }
    normal.needsUpdate = true;
    return zeros;
}

// Répare toutes les géométries d'un objet (chacune une fois) ; rend le nombre de normales réparées
export function repairObjectNormals(root) {
    const seen = new Set();
    let repaired = 0;
    root?.traverse((o) => {
        if (!o.geometry || seen.has(o.geometry)) return;
        seen.add(o.geometry);
        repaired += repairZeroNormals(o.geometry);
    });
    return repaired;
}
