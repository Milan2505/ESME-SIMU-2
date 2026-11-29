// Relief de la carte « Provence » (lot 7) : télécharge le MNT de l'IGN et le découpe en tuiles de hauteurs pour le
// site statique (data/provence/relief/), avec un fichier d'index (index.json). Outillage : rien d'ici n'est publié.
//
//   node tools/provence-relief.mjs                (téléchargement s'il manque des morceaux, puis tuiles et contrôles)
//   node tools/provence-relief.mjs --sources <dossier>
//
// Source : RGE ALTI® de l'IGN (couche WMS-R « ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES » de la Géoplateforme,
// https://data.geopf.fr/wms-r/wms, altitudes en mètres NGF-IGN69, flottants 32 bits « image/x-bil;bits=32 »), Licence
// Ouverte Etalab 2.0. Morceaux bruts (non publiés) rangés hors du dépôt, par défaut dans
// ../../ESME-SIMU-2-sources/relief/rgealti-wms/ (à côté du dossier des copies de travail) : chaque morceau est une
// requête GetMap de 2000 × 2000 points en EPSG:4326, au pas de 1/22000° en latitude et 1/16000° en longitude (~5 m) ;
// reprise : un morceau déjà là, à la bonne taille, n'est pas refait (fichier .part renommé à la fin). Commande exacte
// d'un morceau (BBOX = lat min, lon min, lat max, lon max ; voir chunkUrl) :
//   curl -A esme-simu-tools "https://data.geopf.fr/wms-r/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap
//     &LAYERS=ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES&STYLES=&CRS=EPSG:4326&BBOX=<...>&WIDTH=2000&HEIGHT=2000
//     &FORMAT=image/x-bil;bits=32" -o r<rangée>_c<colonne>.bil
// Altitudes de contrôle : service d'altimétrie de la Géoplateforme (calcul/alti, ressource ign_rge_alti_wld), réponses
// gardées dans <sources>/relief/controles.json.
//
// Tuiles (format : js/ReliefTiles.js) : pyramide de niveaux, chaque tuile fait 160 intervalles de côté (161 points,
// rangée de bord partagée avec la voisine) ; niveau 0 au pas de 100 m (tuiles de 16 km) ... niveau 3 au pas de 12,5 m
// (tuiles de 2 km), tous sur toute l'emprise (12,5 m partout : ~6 Mo de plus que 25 m, dans le budget ; la dalle la plus
// fine de js/Terrain.js va de 23 m (« Moyen ») à 11,8 m (« Très haut »)). Chaque point vaut la moyenne du MNT sur la
// maille qui l'entoure (step × step) : pas de crénelage aux niveaux grossiers (sommets un peu arrondis : voir controls).
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { createProjection, decodeTile, encodeTile, ReliefSet } from '../js/ReliefTiles.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argSources = process.argv.indexOf('--sources');
// (copie de travail dans ESME-SIMU-2-chantiers/<nom> ou dépôt ESME-SIMU-2 : le dossier des sources est à côté)
const SOURCES = argSources > 0 ? resolve(process.argv[argSources + 1])
    : resolve(ROOT, existsSync(resolve(ROOT, '../../ESME-SIMU-2-sources')) ? '../../ESME-SIMU-2-sources' : '../ESME-SIMU-2-sources', 'relief');
const RAW = resolve(SOURCES, 'rgealti-wms');
const OUT = resolve(ROOT, 'data/provence/relief');
const UA = 'esme-simu-tools';

// Origine : ARP de LFMA, AIP France AD 2 LFMA (AIRAC 26/11/2026) : 43°30'19"N 005°22'02"E, altitude de référence 368 ft
const ORIGIN = { lat0: 43 + 30 / 60 + 19 / 3600, lon0: 5 + 22 / 60 + 2 / 3600 };
// Emprise locale (m) : 50 × 40 km, décalée de 5 km vers l'est pour contenir toute la Sainte-Victoire (elle finit vers
// Pourrières, ~28 km à l'est de l'ARP) ; à l'ouest, la rive est de l'étang de Berre et Marignane (LFML)
const EXTENT = { xmin: -20000, xmax: 30000, ymin: -20000, ymax: 20000 };
const TILE_SAMPLES = 160;
const LEVELS = [100, 50, 25, 12.5];
const UNIT = 0.1;   // m par pas des entiers stockés (voir js/ReliefTiles.js)

// Grille source (EPSG:4326), morceaux de CHUNK × CHUNK points
const PER_DEG_LAT = 22000, PER_DEG_LON = 16000, CHUNK = 2000;
const NODATA = -99000;   // (le WMS rend -99999 hors des terres : la mer, au niveau 0)

const projection = createProjection(ORIGIN);

function sourceWindow() {
    // Emprise en WGS 84 (bords échantillonnés), plus une marge de 300 m
    let latMin = Infinity, latMax = -Infinity, lonMin = Infinity, lonMax = -Infinity;
    for (let k = 0; k <= 50; k++) {
        for (const [x, y] of [[k / 50, 0], [k / 50, 1], [0, k / 50], [1, k / 50]]) {
            const p = projection.toWgs84(EXTENT.xmin + x * (EXTENT.xmax - EXTENT.xmin), EXTENT.ymin + y * (EXTENT.ymax - EXTENT.ymin));
            latMin = Math.min(latMin, p.lat); latMax = Math.max(latMax, p.lat);
            lonMin = Math.min(lonMin, p.lon); lonMax = Math.max(lonMax, p.lon);
        }
    }
    const marginLat = 300 / 111130, marginLon = 300 / (111320 * Math.cos(ORIGIN.lat0 * Math.PI / 180));
    // Indices entiers de la grille source (point (r, c) centré en lat = r / PER_DEG_LAT, lon = c / PER_DEG_LON)
    const r0 = Math.floor((latMin - marginLat) * PER_DEG_LAT), r1 = Math.ceil((latMax + marginLat) * PER_DEG_LAT);
    const c0 = Math.floor((lonMin - marginLon) * PER_DEG_LON), c1 = Math.ceil((lonMax + marginLon) * PER_DEG_LON);
    const rows = Math.ceil((r1 - r0) / CHUNK), cols = Math.ceil((c1 - c0) / CHUNK);
    return { r0, c0, rows, cols, height: rows * CHUNK, width: cols * CHUNK };
}

// Morceau (rangée, colonne) : points de r0 + rangée × CHUNK (sud) à + CHUNK - 1 (nord) ; BBOX = bords des pixels
function chunkUrl(win, row, col) {
    const ra = win.r0 + row * CHUNK, ca = win.c0 + col * CHUNK;
    const bbox = [(ra - 0.5) / PER_DEG_LAT, (ca - 0.5) / PER_DEG_LON, (ra + CHUNK - 0.5) / PER_DEG_LAT, (ca + CHUNK - 0.5) / PER_DEG_LON]
        .map((v) => v.toFixed(9)).join(',');
    return 'https://data.geopf.fr/wms-r/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap'
        + '&LAYERS=ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES&STYLES=&CRS=EPSG:4326'
        + `&BBOX=${bbox}&WIDTH=${CHUNK}&HEIGHT=${CHUNK}&FORMAT=image/x-bil;bits=32`;
}

async function download(url, file, size) {
    if (existsSync(file) && statSync(file).size === size) return false;
    for (let attempt = 1; ; attempt++) {
        try {
            const response = await fetch(url, { headers: { 'User-Agent': UA } });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const bytes = new Uint8Array(await response.arrayBuffer());
            if (bytes.length !== size) throw new Error(`${bytes.length} octets au lieu de ${size} : ${new TextDecoder().decode(bytes.slice(0, 300))}`);
            writeFileSync(file + '.part', bytes);
            renameSync(file + '.part', file);
            return true;
        } catch (error) {
            if (attempt >= 5) throw error;
            console.log(`  nouvel essai (${error.message})`);
            await new Promise((done) => setTimeout(done, 3000 * attempt));
        }
    }
}

// MNT source en mémoire : Float32Array, rangée 0 au sud
async function loadSource(win) {
    mkdirSync(RAW, { recursive: true });
    const grid = new Float32Array(win.width * win.height);
    let fetched = 0;
    for (let row = 0; row < win.rows; row++) {
        for (let col = 0; col < win.cols; col++) {
            const file = resolve(RAW, `r${win.r0 + row * CHUNK}_c${win.c0 + col * CHUNK}.bil`);
            if (await download(chunkUrl(win, row, col), file, CHUNK * CHUNK * 4)) {
                fetched++;
                console.log(`  morceau ${row * win.cols + col + 1} / ${win.rows * win.cols} téléchargé`);
            }
            const data = readFileSync(file);
            const values = new Float32Array(data.buffer, data.byteOffset, CHUNK * CHUNK);
            for (let j = 0; j < CHUNK; j++) {
                // (fichier : première ligne au nord)
                const target = (row * CHUNK + (CHUNK - 1 - j)) * win.width + col * CHUNK;
                for (let i = 0; i < CHUNK; i++) {
                    const v = values[j * CHUNK + i];
                    grid[target + i] = v < NODATA ? 0 : v;
                }
            }
        }
    }
    console.log(`Source : ${win.rows * win.cols} morceaux (${fetched} téléchargés), ${win.width} × ${win.height} points`);
    return grid;
}

function makeSampler(win, grid) {
    // Hauteur bilinéaire au point (lat, lon)
    return (lat, lon) => {
        const r = lat * PER_DEG_LAT - win.r0, c = lon * PER_DEG_LON - win.c0;
        const j = Math.floor(r), i = Math.floor(c);
        if (j < 0 || i < 0 || j >= win.height - 1 || i >= win.width - 1) throw new Error(`hors de la source : ${lat}, ${lon}`);
        const fr = r - j, fc = c - i, k = j * win.width + i;
        const a = grid[k], b = grid[k + 1], cc = grid[k + win.width], d = grid[k + win.width + 1];
        return (a + (b - a) * fc) * (1 - fr) + (cc + (d - cc) * fc) * fr;
    };
}

// Moyenne du MNT sur la maille step × step centrée en (x, y) local : n × n points (pas ~4 m au plus)
function cellMean(sample, x, y, step) {
    const p = projection.toWgs84(x, y);
    if (step <= 5) return sample(p.lat, p.lon);
    const n = Math.ceil(step / 4);
    const dLat = 1 / 111130, dLon = 1 / (111320 * Math.cos(p.lat * Math.PI / 180));
    // (petit décalage local : sens est / nord de la grille tourné de la convergence, négligeable sur une maille)
    let sum = 0;
    for (let b = 0; b < n; b++) {
        const oy = ((b + 0.5) / n - 0.5) * step;
        for (let a = 0; a < n; a++) {
            const ox = ((a + 0.5) / n - 0.5) * step;
            sum += sample(p.lat + oy * dLat, p.lon + ox * dLon);
        }
    }
    return sum / (n * n);
}

function levelGrid(step) {
    const size = step * TILE_SAMPLES;
    return {
        cols: Math.ceil((EXTENT.xmax - EXTENT.xmin) / size),
        rows: Math.ceil((EXTENT.ymax - EXTENT.ymin) / size),
        size,
    };
}

function buildTiles(sample) {
    rmSync(OUT, { recursive: true, force: true });
    const levels = [];
    let total = 0, min = Infinity, max = -Infinity;
    for (const [level, step] of LEVELS.entries()) {
        const { cols, rows, size } = levelGrid(step);
        const dir = resolve(OUT, String(level));
        mkdirSync(dir, { recursive: true });
        const tiles = [];
        let bytes = 0, samples = 0;
        for (let ty = 0; ty < rows; ty++) {
            for (let tx = 0; tx < cols; tx++) {
                const x0 = EXTENT.xmin + tx * size, y0 = EXTENT.ymin + ty * size;
                const x1 = Math.min(x0 + size, EXTENT.xmax), y1 = Math.min(y0 + size, EXTENT.ymax);
                const width = Math.round((x1 - x0) / step) + 1, height = Math.round((y1 - y0) / step) + 1;
                const heights = new Float32Array(width * height);
                for (let j = 0; j < height; j++) {
                    for (let i = 0; i < width; i++) {
                        const h = cellMean(sample, x0 + i * step, y0 + j * step, step);
                        heights[j * width + i] = h;
                        if (h < min) min = h;
                        if (h > max) max = h;
                    }
                }
                const raw = encodeTile(heights, width, height, { unit: UNIT, offset: 0 });
                const gz = gzipSync(raw, { level: 9 });
                writeFileSync(resolve(dir, `${tx}_${ty}.bin.gz`), gz);
                tiles.push(`${tx}_${ty}`);
                bytes += gz.length;
                samples += width * height;
            }
        }
        console.log(`Niveau ${level} (pas ${step} m, tuiles de ${size / 1000} km) : ${tiles.length} tuiles, ${samples} points, `
            + `${(bytes / 1e6).toFixed(2)} Mo (${(bytes / samples).toFixed(2)} octet par point)`);
        total += bytes;
        levels.push({ level, step, tileSamples: TILE_SAMPLES, tileSize: size, cols, rows, bytes, tiles });
    }
    console.log(`Relief : ${(total / 1e6).toFixed(2)} Mo publiés`);
    return { levels, total, min, max };
}

// Altitudes de contrôle : points du service d'altimétrie de l'IGN (référence indépendante du WMS), sommets cherchés
// comme le point le plus haut du MNT à moins de `search` m du point donné (positions et altitudes des sommets :
// OpenStreetMap, nœuds natural=peak, relevés le 29/11/2026 ; altitudes des seuils : AIP AD 2.12)
const CONTROLS = [
    { name: 'LFMA, ARP (altitude de référence AIP : 368 ft = 112,2 m, point le plus haut de l\'aire d\'atterrissage)', lat: ORIGIN.lat0, lon: ORIGIN.lon0, expected: 112.2 },
    { name: 'LFMA, seuil 14 (AIP : 341 ft = 103,9 m)', lat: 43 + 30 / 60 + 37.56 / 3600, lon: 5 + 21 / 60 + 45.33 / 3600, expected: 103.9 },
    { name: 'LFMA, seuil 32 (AIP : 360 ft = 109,7 m)', lat: 43 + 30 / 60 + 4.16 / 3600, lon: 5 + 22 / 60 + 16.69 / 3600, expected: 109.7 },
    { name: 'Pic des Mouches (1011 m, point culminant)', lat: 43.53899, lon: 5.64545, expected: 1011, search: 150 },
    { name: 'Baou de Vespres (1010 m)', lat: 43.53172, lon: 5.61848, expected: 1010, search: 150 },
    { name: 'Croix de Provence (946 m)', lat: 43.53089, lon: 5.58004, expected: 946, search: 100 },
    { name: 'Aix-en-Provence, cours Mirabeau (~170-190 m)', lat: 43.5265, lon: 5.4474 },
    { name: 'Étang de Berre, au sud de Berre-l\'Étang (0 m)', lat: 43.450, lon: 5.160, expected: 0 },
];

async function ignAltitudes(points) {
    const cache = resolve(SOURCES, 'controles.json');
    const known = existsSync(cache) ? JSON.parse(readFileSync(cache, 'utf8')) : {};
    const missing = points.filter((p) => known[`${p.lat.toFixed(6)},${p.lon.toFixed(6)}`] === undefined);
    if (missing.length) {
        const url = 'https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json?resource=ign_rge_alti_wld&zonly=true'
            + `&lon=${missing.map((p) => p.lon.toFixed(6)).join('|')}&lat=${missing.map((p) => p.lat.toFixed(6)).join('|')}`;
        const response = await fetch(url, { headers: { 'User-Agent': UA } });
        if (!response.ok) throw new Error(`altimétrie IGN : HTTP ${response.status}`);
        const { elevations } = await response.json();
        missing.forEach((p, k) => { known[`${p.lat.toFixed(6)},${p.lon.toFixed(6)}`] = elevations[k]; });
        writeFileSync(cache, JSON.stringify(known, null, 1));
    }
    return points.map((p) => known[`${p.lat.toFixed(6)},${p.lon.toFixed(6)}`]);
}

async function controls(sample, index) {
    // Sommets : point le plus haut du MNT source autour du point approché (pas de 5 m)
    const points = CONTROLS.map((c) => {
        if (!c.search) return { ...c };
        let best = { h: -Infinity };
        const dLat = 5 / 111130, dLon = 5 / (111320 * Math.cos(c.lat * Math.PI / 180)), n = Math.round(c.search / 5);
        for (let b = -n; b <= n; b++) {
            for (let a = -n; a <= n; a++) {
                const lat = c.lat + b * dLat, lon = c.lon + a * dLon, h = sample(lat, lon);
                if (h > best.h) best = { h, lat, lon };
            }
        }
        return { ...c, lat: best.lat, lon: best.lon };
    });
    const ign = await ignAltitudes(points);
    // Tuiles écrites, relues et décodées comme dans le jeu
    const set = new ReliefSet(index);
    const rows = [];
    for (const [k, p] of points.entries()) {
        const { x, y } = projection.toLocal(p.lat, p.lon);
        const row = { name: p.name, lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6), x: Math.round(x), y: Math.round(y),
            expected: p.expected ?? null, ign: ign[k], source: +sample(p.lat, p.lon).toFixed(2), levels: {} };
        for (const level of set.levels) {
            const t = set.tileAt(level, x, y);
            if (!t || !level.available.has(t.key)) continue;
            if (!level.loaded.has(t.key)) {
                const gz = readFileSync(resolve(OUT, String(level.level), `${t.key}.bin.gz`));
                level.loaded.set(t.key, decodeTile(new Uint8Array(gunzipSync(gz))));
            }
            const only = new ReliefSet(index);
            only.add(level.level, t.key, level.loaded.get(t.key));
            row.levels[level.step] = +only.heightAt(x, y).toFixed(2);
        }
        rows.push(row);
    }
    for (const r of rows) {
        const cells = Object.entries(r.levels).map(([step, h]) => `${step} m : ${h.toFixed(1)}`).join(', ');
        console.log(`${r.name}\n  (${r.lat}, ${r.lon}) -> (${r.x}, ${r.y}) ; attendu ${r.expected ?? '-'}, IGN ${r.ign}, MNT ${r.source} ; tuiles ${cells}`);
    }
    return rows;
}

const win = sourceWindow();
console.log(`Fenêtre source : ${win.rows} × ${win.cols} morceaux de ${CHUNK} points ; sources dans ${RAW}`);
const grid = await loadSource(win);
const sample = makeSampler(win, grid);
const built = buildTiles(sample);
const corners = [[EXTENT.xmin, EXTENT.ymin], [EXTENT.xmax, EXTENT.ymin], [EXTENT.xmax, EXTENT.ymax], [EXTENT.xmin, EXTENT.ymax]]
    .map(([x, y]) => projection.toWgs84(x, y)).map((p) => [+p.lat.toFixed(6), +p.lon.toFixed(6)]);
const index = {
    name: 'Provence : relief réel autour de LFMA',
    projection: {
        type: 'lambert-conique-conforme-tangente', ellipsoid: 'GRS80', lat0: ORIGIN.lat0, lon0: ORIGIN.lon0, k0: 1,
        origin: 'ARP de LFMA (AIP France AD 2 LFMA, AIRAC 26/11/2026 : 43°30\'19"N 005°22\'02"E)',
        axes: 'x : m vers l\'est de la grille, y : m vers le nord de la grille ; monde three.js : x = x, z = -y',
        conversion: 'js/ReliefTiles.js : createProjection({ lat0, lon0 }).toLocal(lat, lon) / toWgs84(x, y) ; convergence(lon) = sin(lat0) × (lon - lon0) degrés',
    },
    extent: EXTENT,
    extentWgs84: { corners, note: 'coins SO, SE, NE, NO (lat, lon)' },
    altitude: { min: +built.min.toFixed(1), max: +built.max.toFixed(1), datum: 'NGF-IGN69 (m)' },
    encoding: {
        file: '<level>/<tx>_<ty>.bin.gz', format: 'ERT1 (voir js/ReliefTiles.js)', unit: UNIT, compression: 'gzip',
        tiles: 'tx vers l\'est, ty vers le nord depuis (xmin, ymin) ; rangées du sud au nord ; bords partagés',
    },
    levels: built.levels,
    bytes: built.total,
    source: {
        name: 'RGE ALTI® (IGN), mosaïque 1 m / 5 m servie par la Géoplateforme',
        service: 'https://data.geopf.fr/wms-r/wms (couche ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES, EPSG:4326, image/x-bil;bits=32, pas de ~5 m)',
        metadata: 'https://cartes.gouv.fr/rechercher-une-donnee/dataset/IGNF_RGE-ALTI',
        licence: 'Licence Ouverte Etalab 2.0',
        licenceUrl: 'https://www.etalab.gouv.fr/licence-ouverte-open-licence/',
        attribution: '© IGN – RGE ALTI®, Licence Ouverte Etalab 2.0',
        changes: 'moyenne sur des mailles de 12,5 à 100 m, reprojection locale, mer (sans donnée) à 0 m',
        tool: 'tools/provence-relief.mjs',
        date: new Date().toISOString().slice(0, 10),
    },
};
index.controls = await controls(sample, index);
writeFileSync(resolve(OUT, 'index.json'), JSON.stringify(index, null, 1) + '\n');
console.log(`Index : ${resolve(OUT, 'index.json')}`);
