// Occupation du sol de la carte « Provence » (lot 7) depuis OpenStreetMap (ODbL 1.0, « © les contributeurs
// d'OpenStreetMap ») : produit les données compactes du jeu dans data/provence/sol/, lues par js/LandCover.js.
// Outillage seulement (comme package.json) : ce script n'est pas publié, le jeu ne lit que data/provence/sol/.
//
// Source : extrait Geofabrik de la région Provence-Alpes-Côte d'Azur (OSM PBF, ~390 Mo), lu par tools/osm-pbf.mjs
// (aucune dépendance). L'API Overpass publique a été essayée d'abord (29/11/2026) : surchargée (502 / 504 répétés).
//
// Commandes (depuis la racine du dépôt, Node.js LTS) :
//   node tools/provence-osm.mjs telecharger   extrait dans ../ESME-SIMU-2-sources/osm/ (hors dépôt, réutilisable ; un
//                                             fichier déjà présent est gardé), soit, à la main :
//     curl -L -A esme-simu-tools -o ../ESME-SIMU-2-sources/osm/provence-alpes-cote-d-azur-AAMMJJ.osm.pbf \
//       https://download.geofabrik.de/europe/france/provence-alpes-cote-d-azur/provence-alpes-cote-d-azur-AAMMJJ.osm.pbf
//     (AAMMJJ : date de l'extrait ; extrait utilisé : 261127, md5 dans le fichier .md5 voisin)
//   node tools/provence-osm.mjs construire    data/provence/sol/ depuis l'extrait le plus récent du dossier
//   node tools/provence-osm.mjs               les deux
// Options : --emprise=S,O,N,E (degrés WGS84, rognage de la sortie ; par défaut l'emprise large EXTRACT),
//           --pas=M (pas de la grille d'occupation en mètres, 28 par défaut), --sources=dossier de l'extrait,
//           --extrait=fichier .osm.pbf précis.
//
// Sortie (data/provence/sol/) :
//   index.json     emprise, grille, classes (couleurs), fichiers, villes et villages, plans d'eau nommés, licence
//   occupation.png grille d'occupation du sol en WGS84 (ligne 0 = nord, colonne 0 = ouest), PNG indexé 8 bits (la
//                  palette est celle des classes : l'image se regarde telle quelle)
//   batiments.bin  bâtiments (zlib) : centre, taille, orientation, type, étages ; colonnes, triés du sud au nord
//   lignes.bin     routes principales, voies ferrées, rivières et canaux (zlib, JSON) : polylignes simplifiées
//                  (Douglas-Peucker 4 m) en 1e-5 degré depuis le coin sud-ouest, codées en écarts
import { createWriteStream, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { deflateSync } from 'node:zlib';
import { CLASSES, CLASS, LINE_KINDS, BUILDING_KINDS, QUANT } from '../js/LandCover.js';
import { readPbf } from './osm-pbf.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => {
    const [k, v] = a.slice(2).split('=');
    return [k, v ?? true];
}));
const stage = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'tout';
const SOURCES = resolve(args.sources ?? resolve(ROOT, '..', '..', 'ESME-SIMU-2-sources', 'osm'));
const OUT = resolve(ROOT, 'data', 'provence', 'sol');
const USER_AGENT = 'esme-simu-tools';

// Emprise extraite : large (un autre chantier fixe celle du relief ; la sortie se rogne par --emprise)
const EXTRACT = { south: 43.32, west: 5.11, north: 43.69, east: 5.70 };
const MARGIN = 0.1;   // degré : nœuds gardés autour de l'emprise (surfaces qui la débordent)
const GEOFABRIK = 'https://download.geofabrik.de/europe/france/provence-alpes-cote-d-azur/';

// ---------------------------------------------------------------------------------------------------------------
// Téléchargement
// ---------------------------------------------------------------------------------------------------------------

async function download() {
    mkdirSync(SOURCES, { recursive: true });
    // « -latest » redirige vers l'extrait daté : nom du fichier gardé
    const res = await fetch(GEOFABRIK + 'provence-alpes-cote-d-azur-latest.osm.pbf', { headers: { 'User-Agent': USER_AGENT } });
    if (!res.ok) throw new Error(`Geofabrik : ${res.status}`);
    const name = basename(new URL(res.url).pathname);
    const file = resolve(SOURCES, name);
    if (existsSync(file)) {
        await res.body.cancel();
        console.log(`${name} déjà présent`);
        return;
    }
    console.log(`téléchargement de ${name} (${(Number(res.headers.get('content-length')) / 1e6).toFixed(0)} Mo)`);
    await pipeline(Readable.fromWeb(res.body), createWriteStream(file));
    const md5 = await fetch(GEOFABRIK + name + '.md5', { headers: { 'User-Agent': USER_AGENT } });
    if (md5.ok) writeFileSync(file + '.md5', await md5.text());
}

// ---------------------------------------------------------------------------------------------------------------
// Extraction : éléments utiles de l'emprise, au format de l'API Overpass (« out geom »)
// ---------------------------------------------------------------------------------------------------------------

const isSurface = (t) => t.natural === 'coastline' || surfaceClass(t) !== null;
const isBuilding = (t) => t.building !== undefined && t.building !== 'no';

function extract(file) {
    const t0 = Date.now();
    const ext = { south: EXTRACT.south - MARGIN, north: EXTRACT.north + MARGIN, west: EXTRACT.west - MARGIN, east: EXTRACT.east + MARGIN };
    // 1er passage : relations multipolygones de surface, chemins membres
    const relations = [];
    const memberWays = new Set();
    readPbf(file, {
        relation(id, tags, members) {
            if (tags.type !== 'multipolygon' || !isSurface(tags)) return;
            relations.push({ type: 'relation', id, tags, members });
            for (const m of members) if (m.type === 'way') memberWays.add(m.ref);
        },
    });
    console.log(`  ${relations.length} relations de surface (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    // 2e passage : nœuds de l'emprise élargie (fichier trié par identifiant : recherche dichotomique), chemins
    let cap = 1 << 22, n = 0;
    let ids = new Float64Array(cap), lats = new Float64Array(cap), lons = new Float64Array(cap);
    const out = { surfaces: [], batiments: [], lignes: [], lieux: [] };
    const memberGeom = new Map();
    const find = (id) => {
        let lo = 0, hi = n - 1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1, v = ids[mid];
            if (v === id) return mid;
            if (v < id) lo = mid + 1; else hi = mid - 1;
        }
        return -1;
    };
    const geom = (refs) => {
        const g = [];
        for (const r of refs) {
            const i = find(r);
            if (i >= 0) g.push({ lat: lats[i], lon: lons[i] });
        }
        return g;
    };
    readPbf(file, {
        node(id, lat, lon, tags) {
            if (lat < ext.south || lat > ext.north || lon < ext.west || lon > ext.east) return;
            if (n === cap) {
                cap *= 2;
                const grow = (a) => { const b = new Float64Array(cap); b.set(a); return b; };
                ids = grow(ids); lats = grow(lats); lons = grow(lons);
            }
            ids[n] = id; lats[n] = lat; lons[n] = lon; n++;
            if (tags?.place && /^(city|town|village|hamlet|suburb)$/.test(tags.place) && inBox({ lat, lon }, EXTRACT)) {
                out.lieux.push({ type: 'node', id, lat, lon, tags });
            }
        },
        way(id, tags, refs) {
            const building = isBuilding(tags), surface = !building && isSurface(tags), line = lineKind(tags) !== null;
            const member = memberWays.has(id);
            if (!building && !surface && !line && !member) return;
            const g = geom(refs);
            if (g.length < 2) return;
            if (member) memberGeom.set(id, g);
            if (!g.some((p) => inBox(p, EXTRACT))) return;
            const el = { type: 'way', id, tags, geometry: g };
            if (building) out.batiments.push(el);
            if (surface) out.surfaces.push(el);
            if (line) out.lignes.push(el);
        },
    });
    for (const r of relations) {
        const members = r.members.filter((m) => m.type === 'way' && memberGeom.has(m.ref)).map((m) => ({ ...m, geometry: memberGeom.get(m.ref) }));
        if (members.some((m) => m.geometry.some((p) => inBox(p, EXTRACT)))) out.surfaces.push({ ...r, members });
    }
    console.log(`  ${n} nœuds, ${out.surfaces.length} surfaces, ${out.batiments.length} bâtiments, ${out.lignes.length} lignes, ${out.lieux.length} lieux (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    return out;
}

function latestExtract() {
    if (args.extrait) return resolve(args.extrait);
    const files = readdirSync(SOURCES).filter((f) => /^provence-alpes-cote-d-azur-\d{6}\.osm\.pbf$/.test(f)).sort();
    if (!files.length) throw new Error(`aucun extrait dans ${SOURCES} : node tools/provence-osm.mjs telecharger`);
    return resolve(SOURCES, files.at(-1));
}

// ---------------------------------------------------------------------------------------------------------------
// Construction
// ---------------------------------------------------------------------------------------------------------------

// Classe d'une surface d'après ses étiquettes ; null : ignorée. layer : 0 occupation, 1 eau, 2 aéroport (dessinés
// dans cet ordre ; dans une couche, les grandes surfaces d'abord, les petites par-dessus)
function surfaceClass(t) {
    const lu = t.landuse, nat = t.natural;
    if (t.aeroway === 'runway' || t.aeroway === 'taxiway' || t.aeroway === 'apron') return [CLASS.piste, 2];
    if (t.aeroway === 'aerodrome') return [CLASS.aerodrome, 0];
    if (nat === 'water' || t.waterway === 'riverbank' || lu === 'reservoir' || lu === 'basin') return [CLASS.eau, 1];
    if (nat === 'wetland' || lu === 'salt_pond') return [CLASS.humide, 1];
    if (lu === 'forest' || nat === 'wood') {
        if (t.leaf_type === 'broadleaved') return [CLASS.feuillus, 0];
        if (t.leaf_type === 'needleleaved') return [CLASS.coniferes, 0];
        return [CLASS.foret, 0];
    }
    if (nat === 'scrub' || nat === 'heath') return [CLASS.garrigue, 0];
    if (nat === 'bare_rock' || nat === 'scree' || nat === 'shingle' || nat === 'cliff') return [CLASS.roche, 0];
    if (nat === 'beach' || nat === 'sand') return [CLASS.sable, 0];
    if (nat === 'grassland' || lu === 'meadow' || lu === 'grass' || lu === 'village_green' || lu === 'recreation_ground'
        || t.leisure === 'park' || t.leisure === 'golf_course' || t.leisure === 'garden' || lu === 'cemetery') return [CLASS.prairie, 0];
    if (t.leisure === 'pitch') return [CLASS.prairie, 0];
    if (lu === 'farmland' || lu === 'farmyard' || lu === 'greenhouse_horticulture' || lu === 'plant_nursery' || lu === 'allotments') return [CLASS.cultures, 0];
    if (lu === 'vineyard') return [CLASS.vignes, 0];
    if (lu === 'orchard') return [CLASS.vergers, 0];
    if (lu === 'residential') return [CLASS.urbain, 0];
    if (lu === 'industrial' || lu === 'commercial' || lu === 'retail' || lu === 'railway' || lu === 'military'
        || lu === 'garages' || lu === 'depot' || lu === 'port' || lu === 'education' || lu === 'institutional'
        || lu === 'religious') return [CLASS.activites, 0];
    if (lu === 'quarry' || lu === 'landfill' || lu === 'construction' || lu === 'brownfield') return [CLASS.carriere, 0];
    return null;
}

// Grille WGS84 : pas en degrés pour ~pas mètres (le pas en longitude suit la latitude moyenne)
function makeGrid(box, step) {
    const latMid = (box.south + box.north) / 2;
    const dLat = step / 111320, dLon = step / (111320 * Math.cos(latMid * Math.PI / 180));
    // pas arrondis à 1e-7 degré (écrits dans index.json)
    const rLat = Math.round(dLat * 1e7) / 1e7, rLon = Math.round(dLon * 1e7) / 1e7;
    const width = Math.ceil((box.east - box.west) / rLon), height = Math.ceil((box.north - box.south) / rLat);
    return { ...box, dLat: rLat, dLon: rLon, width, height, east: box.west + width * rLon, south: box.north - height * rLat };
}

// Anneaux d'une surface (fermés) en coordonnées de grille (colonne, ligne, flottants)
function ringsOf(el, grid) {
    const toGrid = (p) => [(p.lon - grid.west) / grid.dLon, (grid.north - p.lat) / grid.dLat];
    if (el.type === 'way') return el.geometry ? [el.geometry.map(toGrid)] : [];
    // relation : chemins assemblés bout à bout (pair-impair : rôles outer / inner inutiles au remplissage)
    const parts = el.members.filter((m) => m.type === 'way' && m.geometry && m.geometry.length > 1).map((m) => m.geometry.map(toGrid));
    return assembleRings(parts);
}

function assembleRings(parts) {
    const key = (p) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`;
    const rings = [];
    const open = [];
    for (const p of parts) (key(p[0]) === key(p[p.length - 1]) ? rings : open).push(p);
    while (open.length) {
        let ring = open.pop();
        for (let grown = true; grown && key(ring[0]) !== key(ring[ring.length - 1]);) {
            grown = false;
            const end = key(ring[ring.length - 1]);
            for (let i = 0; i < open.length; i++) {
                const o = open[i];
                if (key(o[0]) === end) ring = ring.concat(o.slice(1));
                else if (key(o[o.length - 1]) === end) ring = ring.concat(o.slice(0, -1).reverse());
                else continue;
                open.splice(i, 1);
                grown = true;
                break;
            }
        }
        rings.push(ring);   // anneau resté ouvert (données incomplètes) : fermé par un segment droit
    }
    return rings;
}

function ringArea(r) {
    let a = 0;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]);
    return Math.abs(a / 2);
}

// Remplissage pair-impair : cellules dont le centre est dans les anneaux
function fillRings(rings, grid, cb) {
    let minY = Infinity, maxY = -Infinity;
    for (const r of rings) for (const p of r) { minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
    const r0 = Math.max(0, Math.floor(minY - 0.5) + 1), r1 = Math.min(grid.height - 1, Math.ceil(maxY - 0.5));
    if (r1 < r0) return;
    const rows = new Map();
    for (const ring of rings) {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const [x0, y0] = ring[j], [x1, y1] = ring[i];
            if (y0 === y1) continue;
            const lo = Math.min(y0, y1), hi = Math.max(y0, y1);
            const a = Math.max(r0, Math.ceil(lo - 0.5)), b = Math.min(r1, Math.ceil(hi - 0.5) - 1);
            for (let r = a; r <= b; r++) {
                const y = r + 0.5;
                const x = x0 + (y - y0) * (x1 - x0) / (y1 - y0);
                let list = rows.get(r);
                if (!list) rows.set(r, list = []);
                list.push(x);
            }
        }
    }
    for (const [r, xs] of rows) {
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
            const c0 = Math.max(0, Math.ceil(xs[k] - 0.5)), c1 = Math.min(grid.width - 1, Math.ceil(xs[k + 1] - 0.5) - 1);
            for (let c = c0; c <= c1; c++) cb(r * grid.width + c);
        }
    }
}

// Segment épais (pistes et taxiways tracés en lignes) : cellules à moins de half (en cellules) du segment
function strokeLine(pts, half, grid, cb) {
    for (let i = 1; i < pts.length; i++) {
        const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
        const cMin = Math.max(0, Math.floor(Math.min(x0, x1) - half)), cMax = Math.min(grid.width - 1, Math.ceil(Math.max(x0, x1) + half));
        const rMin = Math.max(0, Math.floor(Math.min(y0, y1) - half)), rMax = Math.min(grid.height - 1, Math.ceil(Math.max(y0, y1) + half));
        const dx = x1 - x0, dy = y1 - y0, len2 = dx * dx + dy * dy || 1e-12;
        for (let r = rMin; r <= rMax; r++) {
            for (let c = cMin; c <= cMax; c++) {
                const px = c + 0.5 - x0, py = r + 0.5 - y0;
                const t = Math.max(0, Math.min(1, (px * dx + py * dy) / len2));
                if (Math.hypot(px - t * dx, py - t * dy) <= half) cb(r * grid.width + c);
            }
        }
    }
}

// Ligne de cellules 4-connexe (côte : barrière sans fuite en diagonale)
function supercover(pts, grid, cb) {
    for (let i = 1; i < pts.length; i++) {
        let [x0, y0] = pts[i - 1];
        const [x1, y1] = pts[i];
        let c = Math.floor(x0), r = Math.floor(y0);
        const c1 = Math.floor(x1), r1 = Math.floor(y1);
        const sx = Math.sign(x1 - x0), sy = Math.sign(y1 - y0);
        const tdx = sx ? Math.abs(1 / (x1 - x0)) : Infinity, tdy = sy ? Math.abs(1 / (y1 - y0)) : Infinity;
        let tx = sx ? (sx > 0 ? c + 1 - x0 : x0 - c) * tdx : Infinity, ty = sy ? (sy > 0 ? r + 1 - y0 : y0 - r) * tdy : Infinity;
        for (let n = 0; n < 1e6; n++) {
            if (c >= 0 && r >= 0 && c < grid.width && r < grid.height) cb(r * grid.width + c);
            if (c === c1 && r === r1) break;
            if (tx < ty) { tx += tdx; c += sx; } else { ty += tdy; r += sy; }
        }
    }
}

// Mer : côtes en barrière ; chaque composante connexe est mer si plus de points de côte la voient à droite (OSM : la
// terre à gauche du sens de la côte) qu'à gauche
function seaMask(coasts, grid) {
    const n = grid.width * grid.height;
    const barrier = new Uint8Array(n);
    for (const pts of coasts) supercover(pts, grid, (i) => { barrier[i] = 1; });
    const label = new Int32Array(n).fill(-1);
    const stack = new Int32Array(n);
    let count = 0;
    for (let s = 0; s < n; s++) {
        if (barrier[s] || label[s] >= 0) continue;
        let top = 0;
        stack[top++] = s;
        label[s] = count;
        while (top) {
            const i = stack[--top];
            const c = i % grid.width;
            const nb = [c > 0 ? i - 1 : -1, c < grid.width - 1 ? i + 1 : -1, i - grid.width, i + grid.width];
            for (const j of nb) {
                if (j < 0 || j >= n || barrier[j] || label[j] >= 0) continue;
                label[j] = count;
                stack[top++] = j;
            }
        }
        count++;
    }
    const votes = new Int32Array(count);
    for (const pts of coasts) {
        for (let i = 1; i < pts.length; i++) {
            const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
            const len = Math.hypot(x1 - x0, y1 - y0);
            if (len < 1e-9) continue;
            // à droite dans la grille (ligne vers le bas = sud) : (dx, dy) tourné de +90° -> (-dy, dx)
            const nx = -(y1 - y0) / len, ny = (x1 - x0) / len;
            const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
            for (const [side, sgn] of [[1, 1], [-1, -1]]) {
                const c = Math.floor(mx + nx * 1.5 * sgn), r = Math.floor(my + ny * 1.5 * sgn);
                if (c < 0 || r < 0 || c >= grid.width || r >= grid.height) continue;
                const l = label[r * grid.width + c];
                if (l >= 0) votes[l] += side;
            }
        }
    }
    const sea = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
        if (label[i] >= 0) sea[i] = votes[label[i]] > 0 ? 1 : 0;
    }
    // cellules de la côte : mer si un voisin l'est (ligne de côte rendue côté mer, sans liseré de terre)
    for (let i = 0; i < n; i++) {
        if (!barrier[i]) continue;
        const c = i % grid.width;
        if ((c > 0 && sea[i - 1] && !barrier[i - 1]) || (c < grid.width - 1 && sea[i + 1] && !barrier[i + 1])) sea[i] = 2;
    }
    let any = false;
    for (let i = 0; i < n; i++) if (sea[i]) { sea[i] = 1; any = true; }
    return any ? sea : null;
}

// PNG indexé 8 bits (filtre « aucun » ou « haut » choisi par ligne), palette des classes
function crc32(buf) {
    let c, crc = 0xffffffff;
    for (let n = 0; n < buf.length; n++) {
        c = (crc ^ buf[n]) & 0xff;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        crc = (crc >>> 8) ^ c;
    }
    return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
}
function encodePng(width, height, data, palette) {
    const raw = Buffer.alloc((width + 1) * height);
    for (let y = 0; y < height; y++) {
        raw[y * (width + 1)] = 0;
        Buffer.from(data.buffer, data.byteOffset + y * width, width).copy(raw, y * (width + 1) + 1);
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8; ihdr[9] = 3; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
    const plte = Buffer.alloc(palette.length * 3);
    palette.forEach((hex, i) => { plte.writeUIntBE(parseInt(hex.slice(1), 16), i * 3, 3); });
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', ihdr), chunk('PLTE', plte), chunk('IDAT', deflateSync(raw, { level: 9, memLevel: 9 })), chunk('IEND', Buffer.alloc(0)),
    ]);
}

// Repère local métrique pour les calculs du script (orientation, surfaces, simplification)
function localMeters(lat0, lon0) {
    const ky = 111320, kx = 111320 * Math.cos(lat0 * Math.PI / 180);
    return (p) => [(p.lon - lon0) * kx, (lat0 - p.lat) * ky];
}

function douglasPeucker(pts, tol) {
    if (pts.length < 3) return pts.map((_, i) => i);
    const keep = new Uint8Array(pts.length);
    keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
        const [a, b] = stack.pop();
        const [ax, ay] = pts[a], [bx, by] = pts[b];
        const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
        let best = -1, dist = tol;
        for (let i = a + 1; i < b; i++) {
            const d = len < 1e-9 ? Math.hypot(pts[i][0] - ax, pts[i][1] - ay) : Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / len;
            if (d > dist) { dist = d; best = i; }
        }
        if (best >= 0) { keep[best] = 1; stack.push([a, best], [best, b]); }
    }
    const out = [];
    for (let i = 0; i < pts.length; i++) if (keep[i]) out.push(i);
    return out;
}

function buildingKind(t) {
    const b = t.building;
    if (['house', 'detached', 'semidetached_house', 'bungalow', 'terrace', 'villa', 'residential', 'cabin', 'hut'].includes(b)) return BUILDING_KINDS.indexOf('maison');
    if (b === 'apartments' || b === 'dormitory') return BUILDING_KINDS.indexOf('immeuble');
    if (['industrial', 'warehouse', 'commercial', 'retail', 'office', 'hangar', 'supermarket', 'service', 'manufacture'].includes(b)) return BUILDING_KINDS.indexOf('activite');
    if (['farm', 'farm_auxiliary', 'barn', 'greenhouse', 'stable', 'shed', 'cowshed'].includes(b)) return BUILDING_KINDS.indexOf('agricole');
    if (['church', 'chapel', 'cathedral', 'school', 'university', 'hospital', 'public', 'civic', 'government', 'train_station', 'stadium', 'sports_hall'].includes(b)) return BUILDING_KINDS.indexOf('public');
    return BUILDING_KINDS.indexOf('autre');
}

function lineKind(t) {
    const h = t.highway;
    if (h === 'motorway') return 'autoroute';
    if (h === 'motorway_link' || h === 'trunk_link' || h === 'primary_link') return 'bretelle';
    if (h === 'trunk') return 'voie_rapide';
    if (h === 'primary') return 'principale';
    if (h === 'secondary') return 'secondaire';
    if (t.railway === 'rail' || t.railway === 'light_rail') {
        if (t.highspeed === 'yes') return 'lgv';
        return 'voie_ferree';
    }
    if (t.waterway === 'river') return 'riviere';
    if (t.waterway === 'canal') return 'canal';
    return null;
}

const inBox = (p, b) => p.lat >= b.south && p.lat <= b.north && p.lon >= b.west && p.lon <= b.east;

function build() {
    const file = latestExtract();
    const stamp = basename(file).match(/(d{2})(d{2})(d{2}).osm.pbf$/);
    const osmDate = stamp ? `20${stamp[1]}-${stamp[2]}-${stamp[3]}` : null;
    console.log(`extrait ${basename(file)}`);
    const data = extract(file);
    const box = args.emprise
        ? Object.fromEntries(['south', 'west', 'north', 'east'].map((k, i) => [k, Number(args.emprise.split(',')[i])]))
        : { ...EXTRACT };
    const grid = makeGrid(box, Number(args.pas ?? 28));
    const N = grid.width * grid.height;
    const latMid = (grid.south + grid.north) / 2, lonMid = (grid.west + grid.east) / 2;
    const toM = localMeters(latMid, lonMid);
    console.log(`grille ${grid.width} × ${grid.height} (${(grid.dLat * 111320).toFixed(1)} m)`);

    // --- Surfaces
    const surfaces = [];
    const coasts = [];
    for (const el of data.surfaces) {
        const t = el.tags ?? {};
        if (t.natural === 'coastline' && el.type === 'way') {
            coasts.push(el.geometry.map((p) => [(p.lon - grid.west) / grid.dLon, (grid.north - p.lat) / grid.dLat]));
            continue;
        }
        const cls = surfaceClass(t);
        if (!cls) continue;
        const [klass, layer] = cls;
        const isLine = el.type === 'way' && (t.aeroway === 'runway' || t.aeroway === 'taxiway')
            && el.geometry && (el.geometry[0].lat !== el.geometry.at(-1).lat || el.geometry[0].lon !== el.geometry.at(-1).lon);
        if (isLine) {
            const width = Number.parseFloat(t.width) || (t.aeroway === 'runway' ? 30 : 15);
            surfaces.push({ klass, layer: 3, area: 0, line: el.geometry.map((p) => [(p.lon - grid.west) / grid.dLon, (grid.north - p.lat) / grid.dLat]), half: Math.max(0.5, width / 2 / (grid.dLat * 111320)) });
            continue;
        }
        if (el.type === 'way' && (t.natural === 'cliff')) continue;   // falaise tracée en ligne : sans surface
        const rings = ringsOf(el, grid);
        if (!rings.length) continue;
        surfaces.push({ klass, layer, area: rings.reduce((s, r) => s + ringArea(r), 0), rings, name: t.name, el });
    }
    surfaces.sort((a, b) => a.layer - b.layer || b.area - a.area);
    const cover = new Uint8Array(N);
    for (const s of surfaces) {
        if (s.line) strokeLine(s.line, s.half, grid, (i) => { cover[i] = s.klass; });
        else fillRings(s.rings, grid, (i) => { cover[i] = s.klass; });
    }
    const sea = seaMask(coasts, grid);
    if (sea) for (let i = 0; i < N; i++) if (sea[i]) cover[i] = CLASS.mer;

    // --- Bâtiments
    const buildings = [];
    const builtArea = new Float64Array(N);   // surface bâtie par cellule (m²), moyennée ensuite sur une fenêtre glissante
    for (const el of data.batiments) {
        if (el.type !== 'way' || !el.geometry || el.geometry.length < 4) continue;
        const pts = el.geometry.map(toM);
        let a = 0, cx = 0, cy = 0;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
            const f = pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
            a += f; cx += (pts[j][0] + pts[i][0]) * f; cy += (pts[j][1] + pts[i][1]) * f;
        }
        if (Math.abs(a) < 1e-6) continue;
        cx /= 3 * a; cy /= 3 * a;
        const area = Math.abs(a / 2);
        if (area < 6) continue;
        const lon = lonMid + cx / (111320 * Math.cos(latMid * Math.PI / 180)), lat = latMid - cy / 111320;
        if (!inBox({ lat, lon }, grid)) continue;
        // orientation : côté le plus long, angle compté depuis l'est vers le sud (repère du jeu x est, z sud), 0-180°
        let best = 0, angle = 0;
        for (let i = 1; i < pts.length; i++) {
            const dx = pts[i][0] - pts[i - 1][0], dy = pts[i][1] - pts[i - 1][1], l = Math.hypot(dx, dy);
            if (l > best) { best = l; angle = Math.atan2(dy, dx); }
        }
        let deg = angle * 180 / Math.PI;
        deg = ((deg % 180) + 180) % 180;
        const levels = Math.min(255, Math.max(0, Math.round(Number.parseFloat(el.tags?.['building:levels']) || 0)));
        buildings.push({ lat, lon, size: Math.min(255, Math.round(Math.sqrt(area))), angle: Math.round(deg / 180 * 256) % 256, kind: buildingKind(el.tags ?? {}), levels });
        const c = Math.floor((lon - grid.west) / grid.dLon), r = Math.floor((grid.north - lat) / grid.dLat);
        if (c >= 0 && r >= 0 && c < grid.width && r < grid.height) builtArea[r * grid.width + c] += area;
    }
    // Urbain dense / peu dense d'après la part bâtie autour de la cellule (fenêtre de 2 * WIN + 1 cellules de côté,
    // ~140 m : somme par image intégrale) ; bâti sans landuse : urbain
    const WIN = 2, W1 = grid.width + 1;
    const integral = new Float64Array(W1 * (grid.height + 1));
    for (let r = 0; r < grid.height; r++) {
        let row = 0;
        for (let c = 0; c < grid.width; c++) {
            row += builtArea[r * grid.width + c];
            integral[(r + 1) * W1 + c + 1] = integral[r * W1 + c + 1] + row;
        }
    }
    const shareAt = (r, c) => {
        const r0 = Math.max(0, r - WIN), r1 = Math.min(grid.height, r + WIN + 1), c0 = Math.max(0, c - WIN), c1 = Math.min(grid.width, c + WIN + 1);
        const sum = integral[r1 * W1 + c1] - integral[r0 * W1 + c1] - integral[r1 * W1 + c0] + integral[r0 * W1 + c0];
        return sum / (cellArea * (r1 - r0) * (c1 - c0));
    };
    const cellArea = (grid.dLat * 111320) * (grid.dLon * 111320 * Math.cos(latMid * Math.PI / 180));
    for (let r = 0; r < grid.height; r++) {
        for (let c = 0; c < grid.width; c++) {
            const i = r * grid.width + c;
            const share = shareAt(r, c);
            const k = cover[i];
            if (k === CLASS.urbain && share > 0.2) cover[i] = CLASS.urbain_dense;
            else if ((k === CLASS.aucun || k === CLASS.prairie || k === CLASS.cultures) && share > 0.1) cover[i] = share > 0.25 ? CLASS.urbain_dense : CLASS.urbain;
        }
    }

    // bâtiments triés du sud au nord, quantifiés sur 16 bits dans l'emprise
    buildings.sort((a, b) => a.lat - b.lat || a.lon - b.lon);
    const nb = buildings.length;
    const qx = (lon) => Math.min(65535, Math.round((lon - grid.west) / (grid.east - grid.west) * 65535));
    const qy = (lat) => Math.min(65535, Math.round((lat - grid.south) / (grid.north - grid.south) * 65535));
    const bin = Buffer.alloc(8 + nb * 8);
    bin.write('ESB1', 0, 'ascii');
    bin.writeUInt32LE(nb, 4);
    let prevY = 0;
    for (let i = 0; i < nb; i++) {
        const b = buildings[i];
        const y = qy(b.lat);
        bin.writeUInt16LE(qx(b.lon), 8 + i * 2);
        bin.writeUInt16LE(y - prevY, 8 + nb * 2 + i * 2);   // écart avec le précédent (tri du sud au nord)
        prevY = y;
        bin[8 + nb * 4 + i] = b.size;
        bin[8 + nb * 5 + i] = b.angle;
        bin[8 + nb * 6 + i] = b.kind;
        bin[8 + nb * 7 + i] = b.levels;
    }

    // --- Lignes
    const kinds = LINE_KINDS;
    const strings = [''];
    const stringIndex = new Map([['', 0]]);
    const str = (s) => {
        if (!s) return 0;
        if (!stringIndex.has(s)) { stringIndex.set(s, strings.length); strings.push(s); }
        return stringIndex.get(s);
    };
    const lines = [];
    const ox = Math.round(grid.west / QUANT), oy = Math.round(grid.south / QUANT);
    for (const el of data.lignes) {
        const t = el.tags ?? {};
        const kind = lineKind(t);
        if (!kind || !el.geometry || t.service || t.railway === 'abandoned' || t.usage === 'military') continue;
        if (t.tunnel === 'yes' && kind === 'canal') continue;   // canal de Provence en galerie : invisible
        // morceaux dans l'emprise (avec le point d'avant et d'après, pour rejoindre le bord)
        let run = [];
        const runs = [];
        el.geometry.forEach((p, i) => {
            const inside = inBox(p, grid);
            const nearIn = inside || inBox(el.geometry[i - 1] ?? p, grid) || inBox(el.geometry[i + 1] ?? p, grid);
            if (nearIn) run.push(p); else if (run.length) { runs.push(run); run = []; }
        });
        if (run.length) runs.push(run);
        for (const r of runs) {
            if (r.length < 2) continue;
            const keep = douglasPeucker(r.map(toM), 4);
            const flat = [kinds.indexOf(kind), str(t.ref), str(t.name), t.tunnel === 'yes' ? 2 : t.bridge === 'yes' ? 1 : 0];
            let px = 0, py = 0;
            keep.forEach((k, j) => {
                const x = Math.round(r[k].lon / QUANT) - ox, y = Math.round(r[k].lat / QUANT) - oy;
                flat.push(j ? x - px : x, j ? y - py : y);
                px = x; py = y;
            });
            lines.push(flat);
        }
    }

    // --- Lieux nommés
    const places = data.lieux
        .filter((el) => el.tags?.name && inBox(el, grid))
        .map((el) => ({
            name: el.tags.name, kind: el.tags.place,
            lat: Math.round(el.lat * 1e5) / 1e5, lon: Math.round(el.lon * 1e5) / 1e5,
            population: Number.parseInt(String(el.tags.population ?? '').replace(/\s/g, ''), 10) || null,
        }))
        .sort((a, b) => (b.population ?? 0) - (a.population ?? 0) || a.name.localeCompare(b.name, 'fr'));

    // --- Plans d'eau nommés (surface d'au moins 2 ha dans l'emprise)
    const waters = new Map();
    for (const s of surfaces) {
        if (s.klass !== CLASS.eau || !s.name) continue;
        let n = 0, sx = 0, sy = 0, minC = Infinity, maxC = -Infinity, minR = Infinity, maxR = -Infinity;
        fillRings(s.rings, grid, (i) => {
            const r = Math.floor(i / grid.width), c = i % grid.width;
            n++; sx += c; sy += r;
            minC = Math.min(minC, c); maxC = Math.max(maxC, c); minR = Math.min(minR, r); maxR = Math.max(maxR, r);
        });
        const ha = n * cellArea / 1e4;
        if (ha < 2) continue;
        const w = waters.get(s.name) ?? { name: s.name, cells: 0, sx: 0, sy: 0, box: [Infinity, Infinity, -Infinity, -Infinity] };
        w.cells += n; w.sx += sx; w.sy += sy;
        w.box = [Math.min(w.box[0], minR), Math.min(w.box[1], minC), Math.max(w.box[2], maxR), Math.max(w.box[3], maxC)];
        waters.set(s.name, w);
    }
    const r5 = (v) => Math.round(v * 1e5) / 1e5;
    const waterBodies = [...waters.values()].map((w) => ({
        name: w.name,
        lat: r5(grid.north - (w.sy / w.cells + 0.5) * grid.dLat), lon: r5(grid.west + (w.sx / w.cells + 0.5) * grid.dLon),
        areaHa: Math.round(w.cells * cellArea / 1e4),
        bbox: [r5(grid.north - (w.box[2] + 1) * grid.dLat), r5(grid.west + w.box[1] * grid.dLon), r5(grid.north - w.box[0] * grid.dLat), r5(grid.west + (w.box[3] + 1) * grid.dLon)],
    })).sort((a, b) => b.areaHa - a.areaHa);

    // --- Écriture
    mkdirSync(OUT, { recursive: true });
    const png = encodePng(grid.width, grid.height, cover, CLASSES.map((c) => c.color));
    writeFileSync(resolve(OUT, 'occupation.png'), png);
    writeFileSync(resolve(OUT, 'batiments.bin'), deflateSync(bin, { level: 9 }));
    writeFileSync(resolve(OUT, 'lignes.bin'), deflateSync(Buffer.from(JSON.stringify({ strings, lines })), { level: 9 }));
    const counts = new Array(CLASSES.length).fill(0);
    for (let i = 0; i < N; i++) counts[cover[i]]++;
    const index = {
        format: 1,
        description: "Occupation du sol de la carte Provence (lot 7), produite par tools/provence-osm.mjs, lue par js/LandCover.js",
        source: `OpenStreetMap, extrait Geofabrik Provence-Alpes-Côte d'Azur (${GEOFABRIK}${basename(file)})`,
        osmDate,
        attribution: '© les contributeurs d\'OpenStreetMap',
        licence: 'ODbL 1.0 (Open Database License), https://opendatacommons.org/licenses/odbl/1-0/ ; données : https://www.openstreetmap.org/copyright',
        commande: 'node tools/provence-osm.mjs' + (args.emprise ? ` --emprise=${args.emprise}` : '') + (args.pas ? ` --pas=${args.pas}` : ''),
        emprise: { south: r7(grid.south), west: r7(grid.west), north: r7(grid.north), east: r7(grid.east) },
        grid: { file: 'occupation.png', width: grid.width, height: grid.height, dLat: grid.dLat, dLon: grid.dLon, stepMeters: Number(args.pas ?? 28), origin: 'coin nord-ouest, ligne 0 = nord' },
        classes: CLASSES.map((c, i) => ({ id: i, key: c.key, nom: c.nom, color: c.color, part: Math.round(counts[i] / N * 10000) / 100 })),
        buildings: { file: 'batiments.bin', count: nb, format: 'zlib ; « ESB1 », nombre (u32) ; colonnes : x u16 (ouest -> est sur l\'emprise), écart de y u16 (sud -> nord), taille u8 (racine de la surface, m), angle u8 (côté le plus long, 256 = 180°, depuis l\'est vers le sud), type u8, étages u8 (0 inconnu)', kinds: BUILDING_KINDS },
        lines: { file: 'lignes.bin', count: lines.length, quant: QUANT, format: 'zlib ; JSON {strings, lines} ; ligne : [type, ref, nom, 0 | 1 pont | 2 tunnel, x0, y0, dx, dy…] en 1e-5 degré depuis le coin sud-ouest (arrondi)', kinds: LINE_KINDS },
        places,
        waterBodies,
    };
    writeFileSync(resolve(OUT, 'index.json'), JSON.stringify(index, null, 1) + '\n');
    const size = (f) => statSync(resolve(OUT, f)).size;
    const total = ['index.json', 'occupation.png', 'batiments.bin', 'lignes.bin'].reduce((s, f) => s + size(f), 0);
    console.log(`occupation.png ${(size('occupation.png') / 1e6).toFixed(2)} Mo, batiments.bin ${(size('batiments.bin') / 1e6).toFixed(2)} Mo (${nb}), lignes.bin ${(size('lignes.bin') / 1e6).toFixed(2)} Mo (${lines.length}), index.json ${(size('index.json') / 1e3).toFixed(0)} ko : ${(total / 1e6).toFixed(2)} Mo`);
    console.log(CLASSES.map((c, i) => `${c.key} ${(counts[i] / N * 100).toFixed(1)} %`).join(', '));
}
const r7 = (v) => Math.round(v * 1e7) / 1e7;

if (stage === 'telecharger' || stage === 'tout') await download();
if (stage === 'construire' || stage === 'tout') build();
