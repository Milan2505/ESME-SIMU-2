// Occupation du sol de la carte « Provence » (lot 7) : données OpenStreetMap (ODbL 1.0, « © les contributeurs
// d'OpenStreetMap ») prétraitées par tools/provence-osm.mjs dans data/provence/sol/ (format décrit en tête du script
// et dans index.json). Module pur : aucun accès au DOM ni à three.js, utilisable au banc Node (tests/land-cover.test.js).
//
// Repère local du jeu : x vers l'est, z vers le sud (le nord est -z), en mètres, depuis une origine WGS84 (par défaut
// le point de référence de LFMA, ORIGIN). La projection se remplace (option projection) pour suivre celle du relief.
//
// Utilisation :
//   const sol = await LandCover.load('data/provence/sol/');             // navigateur (fetch)
//   const sol = await LandCover.fromFiles(index, { grid, buildings, lines }); // octets déjà lus (banc Node)
//   sol.classAt(x, z) -> numéro de classe (CLASS.foret…), -1 hors de l'emprise ; sol.classKeyAt(x, z) -> 'foret'…
//   sol.classAtWgs84(lat, lon) ; sol.contains(x, z)
//   for (const b of sol.buildings(x0, z0, x1, z1)) : {x, z, size (m), angle (rad, depuis +x vers +z), kind, levels}
//   sol.buildingCount(x, z, rayon) ; for (const l of sol.lines({ kinds: ['autoroute'] })) : {kind, ref, name, bridge,
//   tunnel, points (Float32Array x0, z0, x1, z1…)} ; sol.places() : villes et villages {name, kind, population, x, z} ;
//   sol.waterBodies() : plans d'eau nommés {name, areaHa, x, z}.

// Classes (numéro = indice = valeur du pixel de occupation.png ; couleur = palette du PNG)
export const CLASSES = [
    { key: 'aucun', nom: 'non renseigné', color: '#c9c3a3' },
    { key: 'eau', nom: 'eau douce (lacs, bassins, rivières larges)', color: '#3d7fb8' },
    { key: 'mer', nom: 'mer et étangs salés côtiers', color: '#24578a' },
    { key: 'humide', nom: 'zone humide, salins', color: '#6f9a8a' },
    { key: 'urbain_dense', nom: 'urbain dense', color: '#8a5048' },
    { key: 'urbain', nom: 'urbain peu dense (pavillons)', color: '#c79a86' },
    { key: 'activites', nom: "zones d'activités, équipements", color: '#9c88a6' },
    { key: 'feuillus', nom: 'forêt de feuillus', color: '#4b8a36' },
    { key: 'coniferes', nom: 'forêt de conifères', color: '#25562c' },
    { key: 'foret', nom: 'forêt mixte ou essence non renseignée', color: '#356d31' },
    { key: 'garrigue', nom: 'garrigue, maquis, landes', color: '#8f9c5a' },
    { key: 'prairie', nom: 'prairies, pelouses, parcs', color: '#a9c46e' },
    { key: 'cultures', nom: 'cultures', color: '#dccd82' },
    { key: 'vignes', nom: 'vignes', color: '#9e6c8c' },
    { key: 'vergers', nom: 'vergers, oliveraies', color: '#87ad5c' },
    { key: 'roche', nom: 'roche nue, éboulis', color: '#bcb4a4' },
    { key: 'sable', nom: 'sable, plages', color: '#eadfb2' },
    { key: 'carriere', nom: 'carrières, décharges, chantiers', color: '#d4c2a6' },
    { key: 'aerodrome', nom: "enceinte d'aérodrome", color: '#b4cc94' },
    { key: 'piste', nom: "pistes, taxiways, aires de l'aérodrome", color: '#505050' },
];
export const CLASS = Object.fromEntries(CLASSES.map((c, i) => [c.key, i]));

// Types des lignes (lignes.bin) et des bâtiments (batiments.bin) : l'ordre est celui des fichiers
export const LINE_KINDS = ['autoroute', 'bretelle', 'voie_rapide', 'principale', 'secondaire', 'voie_ferree', 'lgv', 'riviere', 'canal'];
export const BUILDING_KINDS = ['maison', 'immeuble', 'activite', 'agricole', 'public', 'autre'];
export const QUANT = 1e-5;   // degré : pas des coordonnées des lignes

// Point de référence de LFMA (Aix-les-Milles), origine par défaut du repère local (« non relu » dans l'AIP : à caler
// sur l'origine du relief)
export const ORIGIN = { lat: 43.505, lon: 5.368 };

// Projection locale (plan tangent, rayons de courbure de l'ellipsoïde WGS84 à l'origine) : x est, z sud, en mètres.
// Écart à une vraie projection conforme : ~1 m à 20 km de l'origine
export function localProjection(origin = ORIGIN) {
    const a = 6378137, e2 = 6.69437999014e-3;
    const phi = origin.lat * Math.PI / 180, s = Math.sin(phi);
    const w = Math.sqrt(1 - e2 * s * s);
    const ky = a * (1 - e2) / (w * w * w) * Math.PI / 180;     // m par degré de latitude
    const kx = a / w * Math.cos(phi) * Math.PI / 180;           // m par degré de longitude
    return {
        origin,
        toLocal: (lat, lon) => [(lon - origin.lon) * kx, (origin.lat - lat) * ky],
        toWgs84: (x, z) => [origin.lat - z / ky, origin.lon + x / kx],
    };
}

// Décompression zlib (navigateur et Node 18+ : DecompressionStream)
export async function inflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

// PNG 8 bits indexé ou gris (les seuls écrits par le script) -> {width, height, data (un octet par pixel)}
export async function decodePng(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    if (dv.getUint32(0) !== 0x89504e47) throw new Error('LandCover : pas un PNG');
    let width = 0, height = 0;
    const idat = [];
    for (let p = 8; p < u8.length;) {
        const len = dv.getUint32(p), type = String.fromCharCode(...u8.subarray(p + 4, p + 8));
        if (type === 'IHDR') {
            width = dv.getUint32(p + 8); height = dv.getUint32(p + 12);
            const depth = u8[p + 16], color = u8[p + 17], interlace = u8[p + 20];
            if (depth !== 8 || (color !== 3 && color !== 0) || interlace) throw new Error('LandCover : PNG 8 bits indexé attendu');
        } else if (type === 'IDAT') idat.push(u8.subarray(p + 8, p + 8 + len));
        else if (type === 'IEND') break;
        p += 12 + len;
    }
    let total = 0;
    for (const c of idat) total += c.length;
    const z = new Uint8Array(total);
    let o = 0;
    for (const c of idat) { z.set(c, o); o += c.length; }
    const raw = await inflate(z);
    const data = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
        const f = raw[y * (width + 1)], src = y * (width + 1) + 1, dst = y * width;
        for (let x = 0; x < width; x++) {
            const v = raw[src + x];
            const a = x ? data[dst + x - 1] : 0, b = y ? data[dst - width + x] : 0, c = x && y ? data[dst - width + x - 1] : 0;
            let pred = 0;
            if (f === 1) pred = a;
            else if (f === 2) pred = b;
            else if (f === 3) pred = (a + b) >> 1;
            else if (f === 4) {
                const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
                pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
            }
            data[dst + x] = (v + pred) & 255;
        }
    }
    return { width, height, data };
}

const BUCKETS = 64;   // index spatial des bâtiments : 64 × 64 cases sur l'emprise (~0,6 km)

export class LandCover {
    // base : adresse du dossier (avec « / » final) ; options.fetch : fonction de téléchargement (par défaut fetch)
    static async load(base, options = {}) {
        const get = options.fetch ?? fetch;
        const index = await (await get(base + 'index.json')).json();
        const bytes = async (f) => new Uint8Array(await (await get(base + f)).arrayBuffer());
        const [grid, buildings, lines] = await Promise.all([bytes(index.grid.file), bytes(index.buildings.file), bytes(index.lines.file)]);
        return LandCover.fromFiles(index, { grid, buildings, lines }, options);
    }

    // Fichiers déjà lus (octets bruts, tels que publiés)
    static async fromFiles(index, files, options = {}) {
        const [png, buildings, lines] = await Promise.all([
            decodePng(files.grid), inflate(files.buildings), inflate(files.lines),
        ]);
        return new LandCover(index, png, buildings, JSON.parse(new TextDecoder().decode(lines)), options);
    }

    constructor(index, png, buildingBytes, lineData, { projection = localProjection() } = {}) {
        this.index = index;
        this.projection = projection;
        this.box = index.emprise;
        this.width = png.width;
        this.height = png.height;
        this.cells = png.data;
        this.dLat = index.grid.dLat;
        this.dLon = index.grid.dLon;
        this._decodeBuildings(buildingBytes);
        this._decodeLines(lineData);
        this._places = index.places.map((p) => ({ ...p, ...this._xz(p.lat, p.lon) }));
        this._waters = index.waterBodies.map((w) => ({ ...w, ...this._xz(w.lat, w.lon) }));
    }

    _xz(lat, lon) {
        const [x, z] = this.projection.toLocal(lat, lon);
        return { x, z };
    }

    // --- Occupation du sol

    classAtWgs84(lat, lon) {
        const c = Math.floor((lon - this.box.west) / this.dLon), r = Math.floor((this.box.north - lat) / this.dLat);
        if (c < 0 || r < 0 || c >= this.width || r >= this.height) return -1;
        return this.cells[r * this.width + c];
    }

    classAt(x, z) {
        const [lat, lon] = this.projection.toWgs84(x, z);
        return this.classAtWgs84(lat, lon);
    }

    classKeyAt(x, z) {
        const k = this.classAt(x, z);
        return k < 0 ? null : CLASSES[k].key;
    }

    contains(x, z) {
        return this.classAt(x, z) >= 0;
    }

    // Emprise dans le repère local (coins projetés : rectangle qui les contient)
    bounds() {
        const pts = [[this.box.south, this.box.west], [this.box.south, this.box.east], [this.box.north, this.box.west], [this.box.north, this.box.east]]
            .map(([lat, lon]) => this.projection.toLocal(lat, lon));
        return {
            minX: Math.min(...pts.map((p) => p[0])), maxX: Math.max(...pts.map((p) => p[0])),
            minZ: Math.min(...pts.map((p) => p[1])), maxZ: Math.max(...pts.map((p) => p[1])),
        };
    }

    // --- Bâtiments

    _decodeBuildings(u8) {
        const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
        if (String.fromCharCode(...u8.subarray(0, 4)) !== 'ESB1') throw new Error('LandCover : batiments.bin inconnu');
        const n = dv.getUint32(4, true);
        const b = this.box;
        const lat = new Float64Array(n), lon = new Float64Array(n);
        this.bSize = u8.slice(8 + n * 4, 8 + n * 5);
        this.bAngle = u8.slice(8 + n * 5, 8 + n * 6);
        this.bKind = u8.slice(8 + n * 6, 8 + n * 7);
        this.bLevels = u8.slice(8 + n * 7, 8 + n * 8);
        const bucket = new Uint16Array(n);
        const counts = new Uint32Array(BUCKETS * BUCKETS + 1);
        let y = 0;
        for (let i = 0; i < n; i++) {
            const qx = dv.getUint16(8 + i * 2, true);
            y += dv.getUint16(8 + n * 2 + i * 2, true);
            lon[i] = b.west + qx / 65535 * (b.east - b.west);
            lat[i] = b.south + y / 65535 * (b.north - b.south);
            const k = Math.min(BUCKETS - 1, Math.floor(qx / 65536 * BUCKETS)) + Math.min(BUCKETS - 1, Math.floor(y / 65536 * BUCKETS)) * BUCKETS;
            bucket[i] = k;
            counts[k + 1]++;
        }
        for (let k = 1; k <= BUCKETS * BUCKETS; k++) counts[k] += counts[k - 1];
        const order = new Uint32Array(n), fill = counts.slice(0, BUCKETS * BUCKETS);
        for (let i = 0; i < n; i++) order[fill[bucket[i]]++] = i;
        this.bStart = counts;
        this.bOrder = order;
        // positions locales (projection faite une fois)
        this.bX = new Float32Array(n);
        this.bZ = new Float32Array(n);
        for (let i = 0; i < n; i++) {
            const [x, z] = this.projection.toLocal(lat[i], lon[i]);
            this.bX[i] = x; this.bZ[i] = z;
        }
        this.buildingTotal = n;
    }

    _bucketRange(x0, z0, x1, z1) {
        const b = this.box;
        let latMin = Infinity, latMax = -Infinity, lonMin = Infinity, lonMax = -Infinity;
        for (const [x, z] of [[x0, z0], [x0, z1], [x1, z0], [x1, z1]]) {
            const [lat, lon] = this.projection.toWgs84(x, z);
            latMin = Math.min(latMin, lat); latMax = Math.max(latMax, lat); lonMin = Math.min(lonMin, lon); lonMax = Math.max(lonMax, lon);
        }
        const f = (v, lo, hi) => Math.max(0, Math.min(BUCKETS - 1, Math.floor((v - lo) / (hi - lo) * BUCKETS)));
        return [f(lonMin, b.west, b.east), f(latMin, b.south, b.north), f(lonMax, b.west, b.east), f(latMax, b.south, b.north)];
    }

    // Bâtiments dont le centre est dans le rectangle local [x0, x1] × [z0, z1]
    *buildings(x0 = -Infinity, z0 = -Infinity, x1 = Infinity, z1 = Infinity) {
        const lo = (v) => Number.isFinite(v) ? v : (v < 0 ? -1e7 : 1e7);
        const [c0, r0, c1, r1] = this._bucketRange(lo(x0), lo(z0), lo(x1), lo(z1));
        for (let r = r0; r <= r1; r++) {
            for (let c = c0; c <= c1; c++) {
                const k = r * BUCKETS + c;
                for (let j = this.bStart[k]; j < this.bStart[k + 1]; j++) {
                    const i = this.bOrder[j];
                    const x = this.bX[i], z = this.bZ[i];
                    if (x < x0 || x > x1 || z < z0 || z > z1) continue;
                    yield {
                        x, z, size: this.bSize[i], angle: this.bAngle[i] / 256 * Math.PI,
                        kind: BUILDING_KINDS[this.bKind[i]], levels: this.bLevels[i],
                    };
                }
            }
        }
    }

    // Nombre de bâtiments à moins de radius mètres de (x, z)
    buildingCount(x, z, radius) {
        let n = 0;
        for (const b of this.buildings(x - radius, z - radius, x + radius, z + radius)) {
            if ((b.x - x) ** 2 + (b.z - z) ** 2 <= radius * radius) n++;
        }
        return n;
    }

    // --- Lignes : routes, voies ferrées, rivières, canaux

    _decodeLines({ strings, lines }) {
        const ox = Math.round(this.box.west / QUANT), oy = Math.round(this.box.south / QUANT);
        this._lines = lines.map((l) => {
            const n = (l.length - 4) / 2;
            const points = new Float32Array(n * 2);
            let px = 0, py = 0;
            for (let j = 0; j < n; j++) {
                px = j ? px + l[4 + j * 2] : l[4];
                py = j ? py + l[5 + j * 2] : l[5];
                const [x, z] = this.projection.toLocal((py + oy) * QUANT, (px + ox) * QUANT);
                points[j * 2] = x; points[j * 2 + 1] = z;
            }
            return { kind: LINE_KINDS[l[0]], ref: strings[l[1]], name: strings[l[2]], bridge: l[3] === 1, tunnel: l[3] === 2, points };
        });
    }

    // kinds : types voulus (tous par défaut)
    *lines({ kinds } = {}) {
        for (const l of this._lines) if (!kinds || kinds.includes(l.kind)) yield l;
    }

    // --- Lieux

    places() {
        return this._places;
    }

    place(name) {
        return this._places.find((p) => p.name === name) ?? null;
    }

    waterBodies() {
        return this._waters;
    }

    get attribution() {
        return this.index.attribution;
    }
}
