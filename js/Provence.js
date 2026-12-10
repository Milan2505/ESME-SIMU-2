// Carte « Provence » (lot 7) : relief réel autour d'Aix-les-Milles (LFMA), occupation du sol, aérodrome réel. Module pur
// (ni three.js ni DOM : utilisable au banc Node, tests/provence.test.js). Rien n'est chargé tant que la carte n'est pas
// choisie : simulator.js n'appelle loadProvence que sur cette carte.
//
// Repère : celui du relief (js/ReliefTiles.js, data/provence/relief/index.json) : projection conique conforme tangente à
// l'ARP de LFMA, x vers l'est, y vers le nord ; monde three.js : x = x, z = -y. L'occupation du sol (js/LandCover.js) est
// lue dans ce même repère (option projection). Le nord de la grille s'écarte du nord vrai de moins de 0,2° sur la carte
// (convergence, négligée : caps du jeu = caps sur la grille).
//
// Sources : relief © IGN – RGE ALTI® (Licence Ouverte Etalab 2.0) ; occupation du sol © les contributeurs
// d'OpenStreetMap (ODbL 1.0) ; aérodrome : AIP France (SIA), AD 2 LFMA, cycle AIRAC du 26 NOV 2026, relevé dans
// data/provence/lfma.json (tools/provence-lfma.mjs). Données d'un jeu : pas pour la navigation aérienne réelle.
import { createProjection, decodeTileFile } from './ReliefTiles.js';
import { LandCover, CLASS } from './LandCover.js';

export const PROVENCE_BASE = 'data/provence/';

// Origine du repère : ARP de LFMA, AD 2 LFMA.2 §1 (p. AD-2.LFMA-1) : 43°30'19"N 005°22'02"E (= index.json du relief)
export const ORIGIN = { lat0: 43 + 30 / 60 + 19 / 3600, lon0: 5 + 22 / 60 + 2 / 3600 };
export const PROJECTION = createProjection(ORIGIN);
// WGS 84 (degrés) -> monde three.js (m)
export function worldOf(lat, lon) {
    const p = PROJECTION.toLocal(lat, lon);
    return { x: p.x, z: -p.y };
}
// Monde -> WGS 84
export function wgs84Of(x, z) {
    return PROJECTION.toWgs84(x, -z);
}

// Emprise du relief (index.json, extent) dans le monde : x de -20 à +30 km, z de -20 à +20 km
export const EXTENT = { minX: -20000, maxX: 30000, minZ: -20000, maxZ: 20000 };
// Terrain dessiné au-delà de l'emprise (m) : relief adouci jusqu'au brouillard (voir Terrain, mode réel)
export const MARGIN = 6000;

// --- LFMA (data/provence/lfma.json, vérifié par tests/provence.test.js) -------------------------------------------------
// Bouts de la piste revêtue (1604 × 30 m, AD 2 LFMA.12) : seuil 14 reculé de 123 m, seuil 32 prolongé de 232 m le long
// de l'axe (AD 2 LFMA.13, distances déclarées), calculés par tools/provence-lfma.mjs (pistes[0].bouts_calcules)
export const RUNWAY_ENDS = { nw: { lat: 43.5113476, lon: 5.3617331 }, se: { lat: 43.4994311, lon: 5.3729219 } };
export const RUNWAY_LENGTH = 1604;   // m (AD 2 LFMA.12)
// Altitude de la plateforme du jeu (piste plane) : moyenne des seuils, 14 : 341 ft (103,9 m) et 32 : 360 ft (109,7 m)
// (AD 2 LFMA.12) ; le relief IGN donne 103,9 et 110,7 m. L'altitude de l'aérodrome (368 ft, 112,2 m) est le point le
// plus haut de l'aire d'atterrissage
export const ELEVATION = 107;
// Nom des pistes : caps vrais 145,65° / 325,65° (AD 2 LFMA.12) ; nom publié de l'AIP en vigueur : 14/32 (renommée le
// 01 OCT 2026, AMDT 10/26, déclinaison 2,6° E), imposé à Airport.js (runwayNames) : le cap vrai donnerait 15/33
const runwayWorld = (() => {
    const a = worldOf(RUNWAY_ENDS.nw.lat, RUNWAY_ENDS.nw.lon), b = worldOf(RUNWAY_ENDS.se.lat, RUNWAY_ENDS.se.lon);
    const dx = b.x - a.x, dz = b.z - a.z;
    return { center: { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }, heading: (Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360, length: Math.hypot(dx, dz) };
})();
export const RUNWAY = runwayWorld;   // { center (monde), heading (° vers le sud-est, 145,65), length }

// Placement du plan type d'Airport.js (piste nord-sud en x = 220 du repère de l'aérodrome, bâtiments à l'est) : piste
// tournée sur son cap réel, bâtiments au nord-est de la piste (côté des postes de stationnement réels, et du tour de
// piste, à l'est : VAC TXT 01), milieu de la piste à sa place. Rotation : cap monde = cap local - rotation
const ROTATION = (180 - RUNWAY.heading) * Math.PI / 180;   // (piste locale 180 -> 145,65°)
const RUNWAY_LOCAL_X = 220;
const POSITION = { x: RUNWAY.center.x - RUNWAY_LOCAL_X * Math.cos(ROTATION), z: RUNWAY.center.z + RUNWAY_LOCAL_X * Math.sin(ROTATION) };

// Sommets et repères de la Sainte-Victoire (OpenStreetMap ; altitudes IGN, voir tests/relief-tiles.test.js)
export const LANDMARKS = {
    picDesMouches: { name: 'Pic des Mouches', lat: 43.5390, lon: 5.6450, elevation: 1011 },
    croixDeProvence: { name: 'Croix de Provence', lat: 43.5318, lon: 5.5886, elevation: 946 },
    aix: { name: 'Aix-en-Provence', lat: 43.52984, lon: 5.44747 },
};

// Départ en vol : à 4 500 ft (1 372 m, ~360 m au-dessus de la crête), à 5 km à l'ouest-sud-ouest de la Croix de
// Provence, cap 080 : au-dessus de la Croix, puis le long de la crête vers le Pic des Mouches (au 080 de la Croix)
const SAINTE_VICTOIRE_START = (() => {
    const croix = worldOf(LANDMARKS.croixDeProvence.lat, LANDMARKS.croixDeProvence.lon);
    return { x: croix.x - 5000, z: croix.z + 5000 * Math.tan(10 * Math.PI / 180) };
})();

// Points de compte rendu VFR (VAC LFMA TXT 03, AIRAC du 26 NOV 2026 ; data/provence/lfma.json, points_vfr) : entry = point
// d'entrée et de sortie de la CTR ; AS et AW : sur instruction de la Tour seulement
export const VFR_POINTS = [
    { id: 'AN', name: "tour de guet d'Éguilles", lat: 43.563889, lon: 5.336389, entry: true },
    { id: 'AT', name: "carrefour est d'Éguilles", lat: 43.5725, lon: 5.391944, entry: true },
    { id: 'AE', name: 'cheminée de Gardanne', lat: 43.48, lon: 5.485278, entry: true },
    { id: 'AR', name: 'bretelle A8 Aix-Ouest', lat: 43.526944, lon: 5.402222, entry: true },
    { id: 'AS', name: 'ouest de Cabriès', lat: 43.445, lon: 5.372222, entry: false },
    { id: 'AW', name: 'aqueduc de Roquefavour', lat: 43.516111, lon: 5.311944, entry: false },
];
// Zone de la Tour (CTR AIX, classe D, SFC-2500 ft, AD 2 LFMA.17) : son contour (9 points) tient entre 3,1 et 4,4 NM de
// l'ARP ; le jeu la ramène à un cercle de 4 NM (ATC.js : zoneNm), les points d'entrée sont à sa limite (2 à 5,3 NM)
export const CTR_RADIUS_NM = 4;
// Tour de piste publié (VAC TXT 01) : à l'est, 1 500 ft AMSL ; hauteur au-dessus de la plateforme du jeu (107 m, 351 ft)
export const CIRCUIT_ALTITUDE_FT = 1500;
// Repères du tour de piste (OpenStreetMap, tools/provence-reperes.mjs ; data/provence/lfma.json, reperes) : prison de
// Luynes (départ en 14 : virer au-delà ; arrivée en 32 : l'éviter) et centre commercial (Carrefour des Milles, 1,9 km à
// l'est de l'axe) survolé en vent arrière
export const CIRCUIT_LANDMARKS = {
    prison: { name: { fr: 'la prison de Luynes', en: 'Luynes prison' }, lat: 43.479706, lon: 5.401293 },
    mall: { name: { fr: 'le centre commercial', en: 'the shopping centre' }, lat: 43.505805, lon: 5.395884 },
};
// Géométrie du tour de piste de l'initiation à LFMA (Initiation.js, circuitGeometry) : branche vent arrière à la
// verticale du centre commercial (1 944 m de l'axe : 1 900 m) ; en 14, virage vent traversier au-delà
// de la prison (4 708 m après le seuil 14 : 5 000 m) ; en 32, monter dans l'axe puis virer (2 700 m, comme à ESME)
const LFMA_CIRCUIT = { altitudeFt: CIRCUIT_ALTITUDE_FT, heightFt: Math.round(CIRCUIT_ALTITUDE_FT - ELEVATION / 0.3048), lateral: 1900, crosswind: { 14: 5000 } };
// Tour de contrôle de LFMA (caméra « tour », lot 16) : position réelle, nœud aeroway=tower d'OpenStreetMap (n° 8768375299,
// au milieu du bâtiment way/88763235, cadastre DGI ; ODbL 1.0, extrait relevé le 29/11/2026 dans
// ESME-SIMU-2-sources/lfma/osm-aeroway-lfma.json), au sud-ouest de la piste comme sur la carte d'aérodrome de l'AIP (AD 2
// LFMA, ADC : « TWR » près du NDB). Elle tombe hors de la plateforme aplanie du plan type du jeu (169 m à l'ouest de
// l'axe) : seule la caméra y est, le modèle de la tour reste à sa place du plan type. Hauteur de l'œil au-dessus du sol :
// 15 m, non relu (ni l'AIP ni OSM ne la donnent)
export const TOWER = { lat: 43.5039766, lon: 5.3661191, eyeHeight: 15 };

export function lfmaAirportConfig() {
    const ndb = worldOf(43 + 30 / 60 + 28.0 / 3600, 5 + 22 / 60 + 0.7 / 3600);   // NDB ALM, AD 2 LFMA.19
    const mrm = worldOf(43 + 22 / 60 + 38.4 / 3600, 5 + 19 / 60 + 35.2 / 3600);  // VOR-DME MRM, ENR 4.1 p. 4.1-5
    return {
        id: 'lfma', label: 'LFMA', position: POSITION, rotation: ROTATION, elevation: ELEVATION, runwayLength: RUNWAY_LENGTH,
        towerView: { ...worldOf(TOWER.lat, TOWER.lon), height: TOWER.eyeHeight },
        // Balisage (lot 15, js/RunwayLights.js) : feux latéraux LIL tous les 60 m, rouge / blanc / jaune, extrémités
        // rouges (AD 2 LFMA.14) ; seuils décalés (AD 2 LFMA.12 et .13, voir RUNWAY_ENDS) : seuil 32 (piste locale 0, qui
        // arrive par le bout sud-est) à 232 m du bout, seuil 14 à 123 m. Pas de balisage d'approche ni axial (AD 2 LFMA.14)
        lighting: { spacing: 60, displaced: { south: 232, north: 123 } },
        runwayNames: ['32', '14'],   // pistes locales 0 et 180 : noms de l'AIP (voir plus haut), et non 33 / 15 du cap vrai
        // Fréquences : AD 2 LFMA.18 (p. AD-2.LFMA-5) ; approche : PROVENCE Approche 124.355 ; info : SIV PROVENCE 124.355
        // (AD 2 LFML.18) ; ATIS 136.230. Plan au sol : celui du jeu (simplifié), pas celui de LFMA
        aerodrome: { icao: 'LFMA', name: 'Aix-les-Milles', taxiway: 'A',
            frequencies: { ground: '121.605', tower: '118.755', approach: '124.355', info: '124.355', atis: '136.230' },
            // Indicatif des stations (AD 2 LFMA.18) : « AIX Sol », « AIX Tour » ; approche et information : PROVENCE (124.355)
            callsign: 'Aix', stationNames: { approach: { fr: 'Provence', en: 'Provence' }, info: { fr: 'Provence', en: 'Provence', word: { fr: 'Information', en: 'Information' } } },
            // ATC.js : rayon de la zone de la Tour, points VFR (monde), tour de piste publié (altitude QNH dite à la radio)
            zoneNm: CTR_RADIUS_NM,
            vfrPoints: VFR_POINTS.map((p) => ({ id: p.id, name: p.name, entry: p.entry, ...worldOf(p.lat, p.lon) })),
            circuit: { ...LFMA_CIRCUIT, landmarks: Object.fromEntries(Object.entries(CIRCUIT_LANDMARKS).map(([k, l]) => [k, { name: l.name, ...worldOf(l.lat, l.lon) }])) } },
        speech: { fr: 'Aix', en: 'Aix' },
        // Pas de VOR ni d'ILS à LFMA (AD 2 LFMA.19) : NAV sur MRM (Marseille, ~14 km au sud), ADF sur ALM (sur le terrain)
        vor: { ident: 'MRM', frequency: '108.80', world: { ...mrm, y: 20 } }, ils: null,   // (hauteur de l'antenne MRM : non relue)
        ndb: { ident: 'ALM', khz: 413, world: ndb }, locators: {},
        hangars: ['AÉRO-CLUB', 'HANGAR 2'],
        parked: [['bleu', 'F-GDVM'], ['jaune', 'F-HMTV'], ['violet', 'F-GJPA']],
        lakes: [],
        circuitSide: 1,   // tour de piste à l'est (côté des bâtiments du plan) : main gauche en 14, main droite en 32 (VAC TXT 01)
        description: 'Aix-les-Milles, relief réel, Sainte-Victoire à l\'est',
        // Menu principal : survol de la piste, à ~600 m au-dessus du terrain (voir updateCamera)
        menuView: { radius: 1500, height: ELEVATION + 420, target: [0, ELEVATION + 20, 0] },
        spawns: [{ id: 'sainte-victoire', name: 'En vol · Sainte-Victoire', detail: '4 500 ft, cap à l\'est, le long de la montagne',
            ...SAINTE_VICTOIRE_START, heading: -80 * Math.PI / 180, air: { altitudeFt: 4500, speedKt: 100, headingDeg: 80 } }],
    };
}

// --- Relief : une grille (niveau le plus fin chargé) ----------------------------------------------------------------
// Tuiles d'un niveau (index.json) réunies en une seule grille d'entiers (décimètres) : lecture bilinéaire rapide (modèle
// de vol, dalles du terrain). Niveau 3 : 12,5 m, 4 001 × 3 201 points, 25,6 Mo en mémoire
export class ReliefGrid {
    constructor(index, levelId = 3) {
        const level = index.levels.find((l) => l.level === levelId);
        if (!level) throw new Error(`relief : niveau ${levelId} absent`);
        this.index = index;
        this.level = level;
        this.step = level.step;
        this.xmin = index.extent.xmin;
        this.ymin = index.extent.ymin;
        this.width = level.cols * level.tileSamples + 1;
        this.height = level.rows * level.tileSamples + 1;
        this.values = new Int16Array(this.width * this.height);   // décimètres, rangées du sud au nord
        this.loaded = 0;
    }

    get tileCount() {
        return this.level.tiles.length;
    }

    url(base, key) {
        return `${base}relief/${this.level.level}/${key}.bin.gz`;
    }

    // Tuile décodée (decodeTile) recopiée dans la grille
    put(key, tile) {
        const [tx, ty] = key.split('_').map(Number), n = this.level.tileSamples;
        for (let v = 0; v < tile.height; v++) {
            const row = (ty * n + v) * this.width + tx * n;
            for (let u = 0; u < tile.width; u++) {
                this.values[row + u] = Math.round((tile.offset + tile.values[v * tile.width + u] * tile.unit) * 10);
            }
        }
        this.loaded++;
    }

    get complete() {
        return this.loaded >= this.tileCount;
    }

    contains(x, z) {
        const u = (x - this.xmin) / this.step, v = (-z - this.ymin) / this.step;
        return u >= 0 && v >= 0 && u <= this.width - 1 && v <= this.height - 1;
    }

    // Altitude (m) au point du monde (x, z), bornée à l'emprise (hors d'elle : celle du bord le plus proche)
    heightAt(x, z) {
        let u = (x - this.xmin) / this.step, v = (-z - this.ymin) / this.step;
        u = Math.min(Math.max(u, 0), this.width - 1);
        v = Math.min(Math.max(v, 0), this.height - 1);
        const i = Math.min(Math.floor(u), this.width - 2), j = Math.min(Math.floor(v), this.height - 2);
        const fu = u - i, fv = v - j, k = j * this.width + i, w = this.width, a = this.values;
        return 0.1 * ((a[k] + (a[k + 1] - a[k]) * fu) * (1 - fv) + (a[k + w] + (a[k + w + 1] - a[k + w]) * fu) * fv);
    }

    // Distance (m) du point au bord de l'emprise (0 dedans)
    outside(x, z) {
        const y = -z, x1 = this.xmin + (this.width - 1) * this.step, y1 = this.ymin + (this.height - 1) * this.step;
        return Math.hypot(Math.max(this.xmin - x, 0, x - x1), Math.max(this.ymin - y, 0, y - y1));
    }
}

// --- Occupation du sol : grille du repère local -----------------------------------------------------------------------
// Classes de LandCover (grille WGS 84 de 28 m) rééchantillonnées sur une grille du repère local (step m, mêmes axes que le
// relief) : lecture directe, sans projection inverse à chaque sommet du terrain. Hors de l'emprise d'OSM : -1
export class CoverGrid {
    constructor(landCover, { step = 25, extent = EXTENT } = {}) {
        this.step = step;
        this.xmin = extent.minX;
        this.ymin = -extent.maxZ;
        this.width = Math.round((extent.maxX - extent.minX) / step);
        this.height = Math.round((extent.maxZ - extent.minZ) / step);
        this.cells = new Int8Array(this.width * this.height);
        // Projection inverse sur une maille de 1 km, interpolée entre ses nœuds (écart < 1 cm : projection très douce)
        const coarse = 1000, cw = Math.ceil(this.width * step / coarse) + 1, ch = Math.ceil(this.height * step / coarse) + 1;
        const lat = new Float64Array(cw * ch), lon = new Float64Array(cw * ch);
        for (let j = 0; j < ch; j++) {
            for (let i = 0; i < cw; i++) {
                const p = PROJECTION.toWgs84(this.xmin + i * coarse, this.ymin + j * coarse);
                lat[j * cw + i] = p.lat;
                lon[j * cw + i] = p.lon;
            }
        }
        for (let j = 0; j < this.height; j++) {
            const gy = ((j + 0.5) * step) / coarse, j0 = Math.min(Math.floor(gy), ch - 2), fy = gy - j0;
            for (let i = 0; i < this.width; i++) {
                const gx = ((i + 0.5) * step) / coarse, i0 = Math.min(Math.floor(gx), cw - 2), fx = gx - i0;
                const k = j0 * cw + i0;
                const la = (lat[k] * (1 - fx) + lat[k + 1] * fx) * (1 - fy) + (lat[k + cw] * (1 - fx) + lat[k + cw + 1] * fx) * fy;
                const lo = (lon[k] * (1 - fx) + lon[k + 1] * fx) * (1 - fy) + (lon[k + cw] * (1 - fx) + lon[k + cw + 1] * fx) * fy;
                this.cells[j * this.width + i] = landCover.classAtWgs84(la, lo);
            }
        }
    }

    // Classe de la maille qui contient (x, z) (monde), bornée à la grille
    classAt(x, z) {
        const i = Math.min(Math.max(Math.floor((x - this.xmin) / this.step), 0), this.width - 1);
        const j = Math.min(Math.max(Math.floor((-z - this.ymin) / this.step), 0), this.height - 1);
        return this.cells[j * this.width + i];
    }

    // Part d'eau (0 -> 1) en (x, z) : interpolée entre les centres des quatre mailles voisines (rive sans marche)
    waterAt(x, z) {
        const u = (x - this.xmin) / this.step - 0.5, v = (-z - this.ymin) / this.step - 0.5;
        const i = Math.min(Math.max(Math.floor(u), 0), this.width - 2), j = Math.min(Math.max(Math.floor(v), 0), this.height - 2);
        const fu = Math.min(Math.max(u - i, 0), 1), fv = Math.min(Math.max(v - j, 0), 1);
        const c = this.cells, w = this.width, k = j * w + i;
        const wet = (n) => (c[n] === CLASS.eau || c[n] === CLASS.mer ? 1 : 0);
        return (wet(k) * (1 - fu) + wet(k + 1) * fu) * (1 - fv) + (wet(k + w) * (1 - fu) + wet(k + w + 1) * fu) * fv;
    }
}

// Aspect du sol par classe (Terrain.js, mode réel) : tint (couleur, linéaire, comme les teintes de l'herbe du shader) et
// amount (0 : herbe du jeu, 1 : couleur seule), farm (parcelles cultivées du shader), rock (roche), trees (essences des
// bois de Scenery.js : 'leafy', 'pine', 'mixed', 'sparse' ; density : part des points tirés gardés)
export const COVER_LOOK = [
    /* aucun        */ { tint: [0.112, 0.108, 0.06], amount: 0.7 },   // (non renseigné : herbe sèche, friches)
    /* eau          */ { tint: [0.02, 0.05, 0.07], amount: 1 },
    /* mer          */ { tint: [0.02, 0.05, 0.07], amount: 1 },
    /* humide       */ { tint: [0.06, 0.09, 0.06], amount: 0.7 },
    /* urbain_dense */ { tint: [0.24, 0.21, 0.18], amount: 0.92 },
    /* urbain       */ { tint: [0.17, 0.16, 0.12], amount: 0.6 },
    /* activites    */ { tint: [0.23, 0.23, 0.22], amount: 0.85 },
    /* feuillus     */ { tint: [0.035, 0.065, 0.022], amount: 0.75, trees: 'leafy', density: 1 },
    /* coniferes    */ { tint: [0.03, 0.055, 0.025], amount: 0.75, trees: 'pine', density: 1 },
    /* foret        */ { tint: [0.035, 0.06, 0.024], amount: 0.75, trees: 'mixed', density: 1 },
    /* garrigue     */ { tint: [0.085, 0.092, 0.05], amount: 0.8, trees: 'sparse', density: 0.12 },
    /* prairie      */ { tint: [0.09, 0.105, 0.045], amount: 0.45 },
    /* cultures     */ { tint: [0.15, 0.13, 0.07], amount: 0.35, farm: 1 },
    /* vignes       */ { tint: [0.11, 0.09, 0.055], amount: 0.65, farm: 0.4 },
    /* vergers      */ { tint: [0.075, 0.095, 0.04], amount: 0.6, farm: 0.3 },
    /* roche        */ { tint: [0.3, 0.29, 0.26], amount: 0.5, rock: 1 },
    /* sable        */ { tint: [0.42, 0.38, 0.27], amount: 1 },
    /* carriere     */ { tint: [0.45, 0.42, 0.36], amount: 0.95 },
    /* aerodrome    */ { tint: [0.1, 0.11, 0.05], amount: 0.4 },
    /* piste        */ { tint: [0.1, 0.11, 0.05], amount: 0.4 },   // (pistes dessinées par Airport.js)
];

// Sol réel de la carte pour Terrain.js : altitude (relief, bord adouci hors de l'emprise), classe et eau
export class ProvenceGround {
    constructor(relief, cover, landCover) {
        Object.assign(this, { relief, cover, landCover });
        this.extent = EXTENT;
    }
}

// Téléchargement de la carte (relief du niveau voulu, occupation du sol) ; onProgress(0 -> 1). Requêtes par lots de
// `parallel` : le chargement du reste du jeu continue à côté
export async function loadProvence({ base = PROVENCE_BASE, level = 3, fetch: get = fetch, onProgress, parallel = 8 } = {}) {
    const json = async (url) => {
        const response = await get(url);
        if (!response.ok) throw new Error(`${url} : HTTP ${response.status}`);
        return response.json();
    };
    const bytes = async (url) => {
        const response = await get(url);
        if (!response.ok) throw new Error(`${url} : HTTP ${response.status}`);
        return new Uint8Array(await response.arrayBuffer());
    };
    const index = await json(`${base}relief/index.json`);
    const relief = new ReliefGrid(index, level);
    const total = relief.tileCount + 3;
    let done = 0;
    const tick = () => onProgress?.(++done / total);
    const landCover = LandCover.load(`${base}sol/`, {
        fetch: get, projection: { toLocal: (lat, lon) => { const p = PROJECTION.toLocal(lat, lon); return [p.x, -p.y]; }, toWgs84: (x, z) => { const p = PROJECTION.toWgs84(x, -z); return [p.lat, p.lon]; } },
    }).then((cover) => { tick(); tick(); tick(); return cover; });
    const keys = [...relief.level.tiles];
    const worker = async () => {
        for (let key = keys.shift(); key !== undefined; key = keys.shift()) {
            relief.put(key, await decodeTileFile(await bytes(relief.url(base, key))));
            tick();
        }
    };
    await Promise.all(Array.from({ length: parallel }, worker));
    const sol = await landCover;
    return new ProvenceGround(relief, new CoverGrid(sol), sol);
}

export const ATTRIBUTION = {
    relief: '© IGN – RGE ALTI®, Licence Ouverte Etalab 2.0',
    osm: '© les contributeurs d\'OpenStreetMap (ODbL 1.0)',
    aip: 'AIP France (SIA), AD 2 LFMA : données d\'un jeu, pas pour la navigation réelle',
};
