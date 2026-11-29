// Relief réel en tuiles (carte « Provence », lot 7) : module pur, sans three.js ni DOM, utilisé par le jeu et par
// l'outil qui fabrique les tuiles (tools/provence-relief.mjs), testé par tests/relief-tiles.test.js.
//
// Repère local : projection conique conforme de Lambert TANGENTE au parallèle de l'origine (point de référence ARP de
// LFMA, voir data/provence/relief/index.json), ellipsoïde GRS 80 (RGF93 = WGS 84 à mieux que le mètre), facteur
// d'échelle 1 à l'origine. x : mètres vers l'est de la grille, y : mètres vers le nord de la grille, origine (0, 0) à
// l'ARP. Sur ±30 km, l'échelle reste à 1 ± 1,2e-5 (moins de 0,4 m d'écart sur 30 km) ; le nord de la grille s'écarte du
// nord vrai de convergence(lon) = sin(lat0) × (lon - lon0) (0 sur le méridien de l'ARP, ±0,2° aux bords de la carte).
// Monde three.js du simulateur : x = est, z = -nord (cap 0 = nord = -z, PI / 2 = ouest) -> toWorld / fromWorld.
//
// Format d'une tuile (fichier <niveau>/<tx>_<ty>.bin.gz, gzip) : choisi pour être exact et décodable sans bibliothèque.
// (Un PNG 16 bits lu par <img> / canvas est ramené à 8 bits par le navigateur ; un PNG RGB « Terrarium » passe par la
// gestion des couleurs du canvas, qui peut toucher aux valeurs, et se compresse moins bien que ci-dessous.)
//   en-tête de 16 octets (petit-boutiste) : « ERT1 », largeur (u16), hauteur (u16), unité (f32, m par pas), décalage
//   (f32, m) ; puis largeur × hauteur entiers v (altitude = décalage + v × unité), rangés ligne par ligne du SUD au
//   NORD, d'ouest en est. Chaque v est remplacé par son écart à la prédiction plane (gauche + bas - bas-gauche ; gauche
//   seule sur la première ligne, bas seul sur la première colonne), écart replié en entier positif (zigzag 16 bits),
//   puis rangé en deux plans d'octets (tous les octets de poids faible, puis tous ceux de poids fort) : gzip comprime
//   ainsi presque deux fois mieux que les hauteurs brutes. Les tuiles voisines partagent leur rangée de bord (pas de
//   fente entre deux tuiles).
// Décompression : DecompressionStream('gzip') (navigateurs actuels, Node 18+), seulement si les octets commencent par
// la signature gzip (un serveur qui ajoute « Content-Encoding: gzip » les rend déjà décompressés).

const MAGIC = 0x31545245;   // « ERT1 » lu en petit-boutiste
const HEADER = 16;

// GRS 80
const A = 6378137;
const F = 1 / 298.257222101;
const E = Math.sqrt(2 * F - F * F);
const DEG = Math.PI / 180;

const tIso = (phi) => {
    const s = E * Math.sin(phi);
    return Math.tan(Math.PI / 4 - phi / 2) / Math.pow((1 - s) / (1 + s), E / 2);
};

// Projection locale : { lat0, lon0 } en degrés (origine) -> { toLocal(lat, lon), toWgs84(x, y), convergence(lon) }
function createProjection({ lat0, lon0 }) {
    const phi0 = lat0 * DEG, lambda0 = lon0 * DEG;
    const n = Math.sin(phi0);
    const m0 = Math.cos(phi0) / Math.sqrt(1 - E * E * Math.sin(phi0) ** 2);
    const aF = A * m0 / (n * Math.pow(tIso(phi0), n));
    const rho0 = aF * Math.pow(tIso(phi0), n);
    return {
        lat0, lon0,
        // WGS 84 (degrés) -> local (m)
        toLocal(lat, lon) {
            const rho = aF * Math.pow(tIso(lat * DEG), n), theta = n * (lon * DEG - lambda0);
            return { x: rho * Math.sin(theta), y: rho0 - rho * Math.cos(theta) };
        },
        // Local (m) -> WGS 84 (degrés) ; latitude par itération (converge au millimètre en 5 tours)
        toWgs84(x, y) {
            const dy = rho0 - y, rho = Math.hypot(x, dy), t = Math.pow(rho / aF, 1 / n);
            let phi = Math.PI / 2 - 2 * Math.atan(t);
            for (let k = 0; k < 8; k++) {
                const s = E * Math.sin(phi);
                phi = Math.PI / 2 - 2 * Math.atan(t * Math.pow((1 - s) / (1 + s), E / 2));
            }
            return { lat: phi / DEG, lon: (Math.atan2(x, dy) / n + lambda0) / DEG };
        },
        // Angle (degrés) du nord de la grille avec le nord vrai : cap vrai = cap sur la grille + convergence
        convergence(lon) {
            return n * (lon - lon0);
        },
    };
}

// Local (est, nord) -> monde three.js, et l'inverse
const toWorld = (x, y) => ({ x, z: -y });
const fromWorld = (x, z) => ({ x, y: -z });

// Hauteurs (Float32Array ou tableau, largeur × hauteur, du sud au nord) -> octets de la tuile (avant gzip)
function encodeTile(heights, width, height, { unit = 0.1, offset = 0 } = {}) {
    const count = width * height;
    if (heights.length !== count) throw new Error(`tuile : ${heights.length} hauteurs pour ${width} × ${height}`);
    const v = new Int32Array(count);
    for (let k = 0; k < count; k++) {
        v[k] = Math.round((heights[k] - offset) / unit);
        if (v[k] < -32768 || v[k] > 32767) throw new Error(`tuile : hauteur ${heights[k]} m hors de 16 bits (unité ${unit} m)`);
    }
    const bytes = new Uint8Array(HEADER + 2 * count);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, MAGIC, true);
    view.setUint16(4, width, true);
    view.setUint16(6, height, true);
    view.setFloat32(8, unit, true);
    view.setFloat32(12, offset, true);
    for (let j = 0; j < height; j++) {
        for (let i = 0; i < width; i++) {
            const k = j * width + i;
            const r = v[k] - predict(v, width, i, j);
            if (r < -32768 || r > 32767) throw new Error(`tuile : écart ${r} hors de 16 bits en (${i}, ${j})`);
            const z = ((r << 1) ^ (r >> 31)) & 0xffff;
            bytes[HEADER + k] = z & 0xff;
            bytes[HEADER + count + k] = z >> 8;
        }
    }
    return bytes;
}

function predict(v, width, i, j) {
    const k = j * width + i;
    if (i === 0 && j === 0) return 0;
    if (j === 0) return v[k - 1];
    if (i === 0) return v[k - width];
    return v[k - 1] + v[k - width] - v[k - width - 1];
}

// Octets de la tuile (décompressés) -> { width, height, unit, offset, values: Int16Array } ; hauteur (m) du point k :
// offset + values[k] × unit (entiers gardés tels quels : 2 octets par point en mémoire au lieu de 4, voir tileHeights)
function decodeTile(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.byteLength < HEADER || view.getUint32(0, true) !== MAGIC) throw new Error('tuile de relief : signature ERT1 absente');
    const width = view.getUint16(4, true), height = view.getUint16(6, true);
    const unit = view.getFloat32(8, true), offset = view.getFloat32(12, true);
    const count = width * height;
    if (bytes.byteLength !== HEADER + 2 * count) throw new Error(`tuile de relief : ${bytes.byteLength} octets pour ${width} × ${height}`);
    const v = new Int16Array(count);
    const low = HEADER, high = HEADER + count;
    for (let j = 0; j < height; j++) {
        for (let i = 0; i < width; i++) {
            const k = j * width + i;
            const z = bytes[low + k] | (bytes[high + k] << 8);
            v[k] = ((z >>> 1) ^ -(z & 1)) + predict(v, width, i, j);
        }
    }
    return { width, height, unit, offset, values: v };
}

// Hauteurs (m) de toute la tuile, du sud au nord
function tileHeights(tile) {
    const heights = new Float32Array(tile.values.length);
    for (let k = 0; k < heights.length; k++) heights[k] = tile.offset + tile.values[k] * tile.unit;
    return heights;
}

const isGzip = (bytes) => bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;

// Octets d'un fichier .bin.gz (ArrayBuffer ou Uint8Array) -> tuile décodée
async function decodeTileFile(data) {
    let bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    if (isGzip(bytes)) {
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    }
    return decodeTile(bytes);
}

// Hauteur interpolée (bilinéaire) en (u, v) : indices fractionnaires de colonne et de rangée, bornés à la tuile
function sampleTile(tile, u, v) {
    const { width, height, values } = tile;
    u = Math.min(Math.max(u, 0), width - 1);
    v = Math.min(Math.max(v, 0), height - 1);
    const i = Math.min(Math.floor(u), width - 2), j = Math.min(Math.floor(v), height - 2);
    const fu = u - i, fv = v - j, k = j * width + i;
    const a = values[k], b = values[k + 1], c = values[k + width], d = values[k + width + 1];
    return tile.offset + tile.unit * ((a + (b - a) * fu) * (1 - fv) + (c + (d - c) * fu) * fv);
}

// Jeu de tuiles décrit par index.json : quelle tuile couvre un point, adresse des fichiers, hauteur au point d'après
// les tuiles déjà chargées (le niveau le plus fin qui couvre le point). Le chargement (fetch) reste à l'appelant.
// Niveau : { level, step (m), tileSamples (intervalles par tuile), cols, rows, tiles: ["tx_ty", ...] }
class ReliefSet {
    constructor(index, baseUrl = '') {
        this.index = index;
        this.baseUrl = baseUrl;
        this.projection = createProjection(index.projection);
        const { xmin, ymin, xmax, ymax } = index.extent;
        Object.assign(this, { xmin, ymin, xmax, ymax });
        // Niveaux du plus fin au plus grossier
        this.levels = [...index.levels].sort((a, b) => a.step - b.step).map((l) => ({ ...l, available: new Set(l.tiles), loaded: new Map() }));
    }

    level(id) {
        return this.levels.find((l) => l.level === id);
    }

    // Tuile (tx, ty) du niveau qui contient le point local (x, y) ; null hors de l'emprise
    tileAt(level, x, y) {
        if (x < this.xmin || x > this.xmax || y < this.ymin || y > this.ymax) return null;
        const size = level.step * level.tileSamples;
        const tx = Math.min(Math.floor((x - this.xmin) / size), level.cols - 1);
        const ty = Math.min(Math.floor((y - this.ymin) / size), level.rows - 1);
        return { tx, ty, key: `${tx}_${ty}`, x0: this.xmin + tx * size, y0: this.ymin + ty * size };
    }

    url(level, key) {
        return `${this.baseUrl}${level.level}/${key}.bin.gz`;
    }

    // Tuile décodée (decodeTileFile) rangée pour heightAt
    add(levelId, key, tile) {
        this.level(levelId).loaded.set(key, tile);
    }

    // Hauteur (m) au point local (x, y) d'après le niveau le plus fin chargé qui le couvre ; null si aucune tuile
    heightAt(x, y) {
        for (const level of this.levels) {
            const t = this.tileAt(level, x, y);
            const tile = t && level.loaded.get(t.key);
            if (tile) return sampleTile(tile, (x - t.x0) / level.step, (y - t.y0) / level.step);
        }
        return null;
    }
}

export { createProjection, toWorld, fromWorld, encodeTile, decodeTile, decodeTileFile, tileHeights, sampleTile, ReliefSet };
