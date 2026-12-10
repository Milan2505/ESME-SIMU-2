import {
    AdditiveBlending,
    BackSide,
    BoxGeometry,
    Box3,
    BufferGeometry,
    CanvasTexture,
    Color,
    CylinderGeometry,
    DoubleSide,
    Float32BufferAttribute,
    Group,
    InstancedMesh,
    MathUtils,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    MeshStandardMaterial,
    PlaneGeometry,
    PointLight,
    Points,
    PointsMaterial,
    RepeatWrapping,
    Shape,
    ShapeGeometry,
    Sprite,
    SpriteMaterial,
    SphereGeometry,
    SRGBColorSpace,
    Vector2,
    Vector3
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { flareTexture } from './LightFlare.js';
import { mergeStatic } from './MergeStatic.js';
import { releaseAfterUpload, capTextureSize, shrinkCanvas } from './CanvasMemory.js';
import { memoryLimited, memoryLimitedPhone } from './Device.js';
import { loadTexture, track } from './Loading.js';
import { frameBudget } from './FrameBudget.js';
import { MARKERS } from './ILS.js';
import { runwayLightPlan, LIGHT_COLORS } from './RunwayLights.js';

// Petit aérodrome : une piste nord-sud, un taxiway, un parking, une tour, un terminal et deux hangars.
// Tout est modélisé ici, sauf la tour et l'aérogare (modèles FlightGear, voir BUILDINGS) ; le relief est aplani
// autour (voir reliefFactor).
const RUNWAY = { x: 220, z: 0, length: 1000, width: 30 };   // (avant : 700 m)
const TAXIWAY = { minX: 235, maxX: 300, minZ: -8, maxZ: 8 };
const APRON = { minX: 300, maxX: 365, minZ: -95, maxZ: 95 };
const FLAT_ZONE = { minX: 180, maxX: 440, minZ: -540, maxZ: 540, blend: 160 };   // piste et ses abords (bouts à ±500 m)
// Enrobé entre le parking et les portes des hangars (hangars à x 380-410, z 1-29 et 48-76)
const HANGAR_APRON = { minX: 365, maxX: 381, minZ: -2, maxZ: 79 };
// Raquettes de retournement (casquettes) aux deux bouts de piste, côté est : élargissement de 17 m sur 60 m,
// biseauté côté piste, pour faire demi-tour avant de décoller (piste sans bretelle aux extrémités)
const TURN_PAD = { width: 17, length: 60, taper: 20 };
const TURN_PADS = [1, -1].map((end) => {
    const tip = RUNWAY.z + end * RUNWAY.length / 2;
    const x0 = RUNWAY.x + RUNWAY.width / 2;
    return { end, minX: x0, maxX: x0 + TURN_PAD.width, minZ: Math.min(tip, tip - end * TURN_PAD.length), maxZ: Math.max(tip, tip - end * TURN_PAD.length) };
});
// Places de stationnement : axe de chaque avion garé (3 Cessna, carpeXL, DRAVION : data/objet.csv), x du nez
// Places 1 à 7 ; occupées : 1, 2, 3 (Cessna), 5 (carpeXL), 6 (DRAVION) ; libres : 4 et 7 (départs au parking)
const STANDS = [-80, -60, -40, -20, 15, 45, 75];
// Noms des places (peints au sol, donnés par la tour) : N1 à N4 au nord du parking, H1 à H3 devant les hangars
const STAND_NAMES = ['N1', 'N2', 'N3', 'N4', 'H1', 'H2', 'H3'];
// Identité de l'aérodrome pour la tour de contrôle (code OACI fictif, en LF comme les terrains français)
const AERODROME = { icao: 'LFME', name: 'ESME', taxiway: 'A', frequencies: { ground: '121.875', tower: '118.300', approach: '120.450', info: '124.550' } };
const TAXILANE_X = 310;      // voie de circulation du parking (axe nord-sud)
// Balise VOR de l'aérodrome (VOR conventionnel : abri, plan réflecteur circulaire, antenne centrale), au nord-est
const VOR_STATION = { x: 330, z: -215, ident: 'ESM', frequency: '113.50' };
const DOOR_TRIGGER = 70;     // les portes d'un hangar s'ouvrent quand l'avion approche à moins de 70 m (s)
const DOOR_TIME = 6;         // durée d'ouverture / fermeture (s)
// (1024 px : l'original de 1772 px occupait 12 Mo de mémoire graphique pour un panneau de quelques mètres)
const LOGO = 'asset/textures/esme_logo_1024.png';
let logoTexture = null;   // (iPhone / iPad : une seule pour tous les aérodromes, au lieu d'une par aérodrome : 5 Mo de moins)
const LIGHT_HEIGHT = 0.36;   // hauteur du verre des feux de bord (feux surélevés)
const HANGARS = [{ x: 395, z: 15, name: 'ESME AÉRO-CLUB' }, { x: 395, z: 62, name: 'HANGAR 2' }]
    .map((h) => ({ ...h, minX: h.x - 15, maxX: h.x + 15, minZ: h.z - 14, maxZ: h.z + 14 }));
// Mâts d'éclairage du parking : en bordure est, derrière la queue des avions garés, entre le parking et les bâtiments.
// Mât conique en acier galvanisé sur socle béton ; en tête, 4 bras en croix avec un projecteur au bout, tourné vers le sol.
// Le 3e est aligné sur les autres, mais face à l'espace entre les deux hangars (devant le premier, il gênait l'accès aux portes)
const FLOODLIGHTS = { points: [[APRON.maxX - 2, -90], [APRON.maxX - 2, -30], [APRON.maxX - 2, 38.5], [APRON.maxX - 2, 90]] };
const MAST_HEIGHT = 15;
const FLOODLIGHT_ARM = 1.2;                              // longueur des bras (m)
const FLOODLIGHT_TILT = MathUtils.degToRad(70);          // verre : 70° sous l'horizontale, un peu vers l'extérieur
const _flareToEye = new Vector3();
const WIND_DIRECTION = 0; // le vent vient du nord (la manche à air pointe vers le sud)
// Point d'attente de la bretelle A, avant la piste (OACI : marque de type A, panneaux obligatoires)
const HOLDING_X = RUNWAY.x + 45;
const YELLOW = '#f2c200';

const _toEye = new Vector3();

function smoothstep(edge0, edge1, x) {
    const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
}

function inside(rect, x, z, margin = 0) {
    return x >= rect.minX - margin && x <= rect.maxX + margin && z >= rect.minZ - margin && z <= rect.maxZ + margin;
}

const RUNWAY_RECT = {
    minX: RUNWAY.x - RUNWAY.width / 2, maxX: RUNWAY.x + RUNWAY.width / 2,
    minZ: RUNWAY.z - RUNWAY.length / 2, maxZ: RUNWAY.z + RUNWAY.length / 2,
};

// Plan d'un aérodrome selon la longueur de sa piste (m) : piste, raquettes aux deux bouts, zone aplanie (bouts à
// ±(longueur / 2 + 40) m). 1000 m : exactement les constantes ci-dessus (ESME, AIX). Carte « Provence » : 1604 m (LFMA)
function runwayLayout(length = RUNWAY.length) {
    if (length === RUNWAY.length) return { runway: RUNWAY, rect: RUNWAY_RECT, pads: TURN_PADS, flat: FLAT_ZONE };
    const runway = { ...RUNWAY, length };
    const rect = { ...RUNWAY_RECT, minZ: RUNWAY.z - length / 2, maxZ: RUNWAY.z + length / 2 };
    const pads = [1, -1].map((end) => {
        const tip = RUNWAY.z + end * length / 2;
        const x0 = RUNWAY.x + RUNWAY.width / 2;
        return { end, minX: x0, maxX: x0 + TURN_PAD.width, minZ: Math.min(tip, tip - end * TURN_PAD.length), maxZ: Math.max(tip, tip - end * TURN_PAD.length) };
    });
    const flat = { ...FLAT_ZONE, minZ: -(length / 2 + 40), maxZ: length / 2 + 40 };
    return { runway, rect, pads, flat };
}

// phoneScale : iPhone seulement, texture réduite d'autant dès qu'elle est dessinée (voir apronTexture)
function canvasTexture(width, height, draw, { repeat = null, anisotropy = 8, phoneScale = 1 } = {}) {
    const paint = () => {
        let canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        draw(canvas.getContext('2d'), width, height);
        if (phoneScale !== 1 && memoryLimitedPhone()) canvas = shrinkCanvas(canvas, phoneScale);
        return canvas;
    };
    // Dessinée une fois : canvas libéré dès l'envoi à la carte graphique (mémoire des canvas limitée sur iPad) ;
    // redessinée après une perte du contexte WebGL (ordinateur, voir CanvasMemory)
    const texture = releaseAfterUpload(new CanvasTexture(paint()), { redraw: paint });
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = anisotropy;
    if (repeat) {
        texture.wrapS = texture.wrapT = RepeatWrapping;
        texture.repeat.set(...repeat);
    }
    return texture;
}

// Grain d'enrobé / de béton : petits points de 1 à 3 pixels, plus clairs ou plus foncés. Calculé directement sur
// les pixels (le même grain dessiné point par point avec fillRect prenait ~0,5 s au chargement)
const speckles = new Map();   // grain déjà calculé, par réglage (recopié tel quel)
function speckle(ctx, width, height, base, amount, count) {
    const key = `${width}|${height}|${base}|${amount}|${count}`;
    if (speckles.has(key)) {
        ctx.putImageData(speckles.get(key), 0, 0);
        return;
    }
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, width, height);
    const image = ctx.getImageData(0, 0, width, height);
    const data = image.data;
    for (let i = 0; i < count; i++) {
        const v = Math.random() * amount * 2 - amount;
        const alpha = Math.abs(v), target = v > 0 ? 255 * alpha : 0;
        const x0 = Math.floor(Math.random() * width), y0 = Math.floor(Math.random() * height);
        const x1 = Math.min(width, x0 + 1 + Math.round(Math.random() * 2)), y1 = Math.min(height, y0 + 1 + Math.round(Math.random() * 2));
        for (let y = y0; y < y1; y++) {
            for (let x = x0, k = (y * width + x0) * 4; x < x1; x++, k += 4) {
                data[k] = data[k] * (1 - alpha) + target;
                data[k + 1] = data[k + 1] * (1 - alpha) + target;
                data[k + 2] = data[k + 2] * (1 - alpha) + target;
            }
        }
    }
    ctx.putImageData(image, 0, 0);
    speckles.set(key, image);
}

// Marquages OACI (piste de 30 m) : seuil "piano" de 8 bandes centrées, numéros 36 / 18,
// plots de point d'aiming, axe discontinu, bandes de bord. Distances en mètres depuis chaque extrémité.
const THRESHOLD_OFFSET = 2;      // début des bandes de seuil (peigne), juste après le seuil et ses feux (avant : 6 m)
const AIMING_POINT = 240;        // point visé à l'atterrissage (PAPI et pente ILS calés dessus) : 3° -> seuil passé à ~41 ft (150 m : 26 ft, trop bas)
// Couloirs d'approche dégagés (voir Airport.terrainLimit)
const APPROACH_LENGTH = 9000;
const APPROACH_SLOPE = Math.tan(MathUtils.degToRad(2.5));

// names : [numéro peint au nord, au sud] (repère de l'aérodrome)
function runwayTexture(maxAnisotropy, names = ['18', '36'], length = RUNWAY.length) {
    const { width: w } = RUNWAY, l = length;
    return canvasTexture(256, 4096, (ctx, cw, ch) => {
        speckle(ctx, cw, ch, '#3b3c3e', 0.12, 60000);
        ctx.setTransform(cw / w, 0, 0, ch / l, 0, 0); // dessin en mètres (haut du canvas = nord)
        ctx.fillStyle = '#e8e8e8';
        // Bandes de bord (0,9 m)
        ctx.fillRect(0.5, 0, 0.9, l);
        ctx.fillRect(w - 1.4, 0, 0.9, l);

        // Marquages d'une extrémité, en coordonnées "depuis le bout de piste" (y = 0 au bout, y croissant vers le centre)
        const markings = (number) => {
            // Seuil : 4 bandes de 1,5 m de chaque côté de l'axe, espacées de 1,5 m, longues de 30 m
            for (let i = 0; i < 4; i++) {
                ctx.fillRect(w / 2 - 3 - i * 3, THRESHOLD_OFFSET, 1.5, 30);
                ctx.fillRect(w / 2 + 1.5 + i * 3, THRESHOLD_OFFSET, 1.5, 30);
            }
            // Numéro de piste (9 m de haut), lisible par l'avion qui arrive vers ce seuil
            ctx.save();
            ctx.translate(w / 2, THRESHOLD_OFFSET + 30 + 12 + 4.5);
            ctx.rotate(Math.PI);
            ctx.font = 'bold 9px DejaVu Sans Mono, monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(number, 0, 0);
            ctx.restore();
            // Plots de point d'aiming : 2 rectangles de 4 × 45 m
            ctx.fillRect(w / 2 - 6 - 4, AIMING_POINT - 10, 4, 45);
            ctx.fillRect(w / 2 + 6, AIMING_POINT - 10, 4, 45);
        };
        markings(names[0]); // extrémité nord : piste 18 (on y atterrit cap au sud)
        ctx.save();
        ctx.translate(w, l);
        ctx.rotate(Math.PI); // extrémité sud : mêmes marquages, retournés
        markings(names[1]);    // piste 36 (on y atterrit cap au nord)
        ctx.restore();

        // Axe : traits de 30 m, espaces de 20 m, entre les deux numéros
        for (let z = 75; z < l - 100; z += 50) ctx.fillRect(w / 2 - 0.45, z, 0.9, 30);
    }, { anisotropy: maxAnisotropy });
}

// Bretelle : enrobé, axe jaune, bords jaunes, marque de point d'attente (type A : 2 lignes continues côté bretelle,
// 2 lignes en tirets côté piste). Dessin en mètres, haut du canvas = nord
const PX = 20; // pixels par mètre
function taxiwayTexture(maxAnisotropy) {
    const w = TAXIWAY.maxX - TAXIWAY.minX, h = TAXIWAY.maxZ - TAXIWAY.minZ;
    return canvasTexture(w * PX, h * PX, (ctx, cw, ch) => {
        speckle(ctx, cw, ch, '#45464a', 0.12, 90000);
        ctx.setTransform(PX, 0, 0, PX, 0, 0);
        ctx.fillStyle = YELLOW;
        // Bords et axe (élargis à 0,2 / 0,3 m : lisibles de loin)
        ctx.fillRect(0, 0.35, w, 0.2);
        ctx.fillRect(0, h - 0.55, w, 0.2);
        ctx.fillRect(0, h / 2 - 0.15, w, 0.3);
        // Point d'attente : 4 lignes de 0,3 m espacées de 0,3 m en travers de la bretelle, tirets côté piste
        const x = HOLDING_X - TAXIWAY.minX;
        for (const [offset, dashed] of [[0, true], [0.6, true], [1.2, false], [1.8, false]]) {
            if (!dashed) ctx.fillRect(x + offset, 0.55, 0.3, h - 1.1);
            else for (let z = 0.55; z < h - 0.55; z += 2) ctx.fillRect(x + offset, z, 0.3, Math.min(1, h - 0.55 - z));
        }
    }, { anisotropy: maxAnisotropy });
}

// Lignes d'entrée sur la piste (fond transparent) : quarts de cercle de l'axe de la bretelle vers l'axe de piste
const LEAD_ON = { minX: RUNWAY.x - 1, maxX: TAXIWAY.minX + 1, minZ: -17, maxZ: 17 };
function leadOnTexture() {
    const w = LEAD_ON.maxX - LEAD_ON.minX, h = LEAD_ON.maxZ - LEAD_ON.minZ;
    return canvasTexture(w * PX, h * PX, (ctx) => {
        ctx.setTransform(PX, 0, 0, PX, -LEAD_ON.minX * PX, -LEAD_ON.minZ * PX); // dessin en coordonnées monde (x, z)
        ctx.strokeStyle = YELLOW;
        ctx.lineWidth = 0.3;
        const r = TAXIWAY.minX - RUNWAY.x;
        // Vers le nord (piste 36) : centre (bord de piste, -r) ; vers le sud (piste 18) : centre (bord de piste, +r)
        ctx.beginPath();
        ctx.arc(TAXIWAY.minX, -r, r, Math.PI / 2, Math.PI);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(TAXIWAY.minX, r, r, -Math.PI / 2, -Math.PI, true);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(TAXIWAY.minX, 0);
        ctx.lineTo(LEAD_ON.maxX, 0);
        ctx.stroke();
    });
}

// Parking : dalles de béton de 5 m, ligne de bord jaune, voie de circulation (axe jaune nord-sud raccordé à la
// bretelle), et pour chaque place : ligne d'entrée courbe, barre d'arrêt, numéro, limites de place (blanc).
// Route de service (lignes blanches) entre les places et les hangars. Dessin en coordonnées monde (x, z)
const APRON_PX = 12;
function apronTexture(maxAnisotropy) {
    const w = APRON.maxX - APRON.minX, h = APRON.maxZ - APRON.minZ;
    return canvasTexture(w * APRON_PX, h * APRON_PX, (ctx, cw, ch) => {
        speckle(ctx, cw, ch, '#8b8a86', 0.08, 120000);
        ctx.setTransform(APRON_PX, 0, 0, APRON_PX, -APRON.minX * APRON_PX, -APRON.minZ * APRON_PX);
        // Joints des dalles
        ctx.strokeStyle = 'rgba(40,40,40,0.45)';
        ctx.lineWidth = 0.1;
        ctx.beginPath();
        for (let x = APRON.minX; x <= APRON.maxX; x += 5) { ctx.moveTo(x, APRON.minZ); ctx.lineTo(x, APRON.maxZ); }
        for (let z = APRON.minZ; z <= APRON.maxZ; z += 5) { ctx.moveTo(APRON.minX, z); ctx.lineTo(APRON.maxX, z); }
        ctx.stroke();
        // Bord du parking (double ligne jaune), interrompu à l'arrivée de la bretelle et vers les hangars
        ctx.strokeStyle = YELLOW;
        ctx.lineWidth = 0.2;
        const edge = (x1, z1, x2, z2) => { ctx.beginPath(); ctx.moveTo(x1, z1); ctx.lineTo(x2, z2); ctx.stroke(); };
        for (const inset of [0.6, 1]) {
            edge(APRON.minX + inset, APRON.minZ + inset, APRON.minX + inset, TAXIWAY.minZ - 1);
            edge(APRON.minX + inset, TAXIWAY.maxZ + 1, APRON.minX + inset, APRON.maxZ - inset);
            edge(APRON.minX + inset, APRON.minZ + inset, APRON.maxX - inset, APRON.minZ + inset);
            edge(APRON.minX + inset, APRON.maxZ - inset, APRON.maxX - inset, APRON.maxZ - inset);
        }
        // Voie de circulation : axe jaune raccordé à l'axe de la bretelle par deux courbes
        ctx.lineWidth = 0.3;
        edge(TAXILANE_X, APRON.minZ + 4, TAXILANE_X, APRON.maxZ - 4);
        const r = TAXILANE_X - APRON.minX;
        ctx.beginPath(); ctx.arc(APRON.minX, -r, r, Math.PI / 2, 0, true); ctx.stroke();
        ctx.beginPath(); ctx.arc(APRON.minX, r, r, -Math.PI / 2, 0); ctx.stroke();
        // Places : ligne d'entrée (courbe de 10 m depuis la voie), barre d'arrêt au nez, numéro
        STANDS.forEach((z, i) => {
            const side = z > 0 ? -1 : 1; // on arrive par le côté le plus proche de la bretelle
            ctx.lineWidth = 0.3;
            ctx.beginPath();
            ctx.moveTo(TAXILANE_X, z + side * 10);
            ctx.arc(TAXILANE_X + 10, z + side * 10, 10, Math.PI, side > 0 ? -Math.PI / 2 : Math.PI / 2, side < 0);
            ctx.lineTo(354, z);
            ctx.stroke();
            ctx.fillStyle = YELLOW;
            ctx.fillRect(331.5, z - 2, 0.5, 4);                          // barre d'arrêt (nez de l'avion)
            // Limites de la place (blanc), à mi-chemin entre deux places voisines
            ctx.fillStyle = '#eeeeee';
            for (const dz of [-9.5, 9.5]) ctx.fillRect(322, z + dz - 0.1, 34, 0.2);
            // Numéro, lisible en arrivant par la voie (vers l'est)
            ctx.save();
            ctx.translate(356.5, z);
            ctx.rotate(Math.PI / 2);
            ctx.fillStyle = YELLOW;
            ctx.font = 'bold 4px DejaVu Sans, Arial, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(STAND_NAMES[i], 0, 0);
            ctx.restore();
        });
        // Route de service (véhicules), entre les places et les hangars : deux lignes blanches discontinues
        ctx.fillStyle = '#eeeeee';
        for (const x of [358.5, 362.5]) for (let z = APRON.minZ + 2; z < APRON.maxZ - 2; z += 4) ctx.fillRect(x, z, 0.15, 2);
    // (iPhone : à mi-résolution, 2 x 2,3 Mo au lieu de 2 x 9 en mémoire graphique ; 6 px par mètre au lieu de 12,
    // encore plus fin que l'écran vu de la cabine)
    }, { anisotropy: maxAnisotropy, phoneScale: 0.5 });
}

// Raquette de retournement : bande de TURN_PAD.width m le long de la piste, biseautée du côté du milieu de piste
function turnPadGeometry(pad) {
    const tip = pad.end > 0 ? pad.maxZ : pad.minZ;
    const inner = pad.end > 0 ? pad.minZ : pad.maxZ;
    const points = [
        [pad.minX, inner], [pad.maxX, inner + pad.end * TURN_PAD.taper], [pad.maxX, tip], [pad.minX, tip],
    ].map(([x, z]) => new Vector2(x, -z));   // plan (x, -z) : tourné ensuite à plat
    const geometry = new ShapeGeometry(new Shape(points));
    // Coordonnées de texture : position dans le rectangle de la raquette (élargi à la piste pour la ligne)
    const position = geometry.attributes.position, uv = geometry.attributes.uv;
    for (let i = 0; i < position.count; i++) {
        uv.setXY(i, (position.getX(i) - pad.minX) / TURN_PAD.width, 1 - (-position.getY(i) - pad.minZ) / (pad.maxZ - pad.minZ));
    }
    return geometry;
}

// Enrobé de la raquette et ligne jaune de demi-tour : l'axe de piste s'en écarte, fait le tour de la raquette et revient
function turnPadTexture(pad, maxAnisotropy) {
    const w = TURN_PAD.width, h = pad.maxZ - pad.minZ;
    const px = 16;
    return canvasTexture(w * px, h * px, (ctx, cw, ch) => {
        speckle(ctx, cw, ch, '#3d3e41', 0.12, 30000);
        ctx.setTransform(px, 0, 0, px, -pad.minX * px, -pad.minZ * px); // coordonnées monde (x, z)
        const tip = pad.end > 0 ? pad.maxZ : pad.minZ, e = pad.end;
        const x0 = pad.minX;
        // Bords de la raquette (jaune)
        ctx.strokeStyle = YELLOW;
        ctx.lineWidth = 0.2;
        ctx.beginPath();
        ctx.moveTo(pad.maxX - 0.4, tip);
        ctx.lineTo(pad.maxX - 0.4, tip - e * (TURN_PAD.length - TURN_PAD.taper));
        ctx.lineTo(x0, tip - e * TURN_PAD.length);
        ctx.stroke();
    }, { anisotropy: maxAnisotropy });
}

// Ligne jaune de demi-tour (fond transparent, posée sur la piste et la raquette) : elle quitte l'axe de piste,
// fait le tour de la raquette en forme de goutte et revient sur l'axe dans l'autre sens
function turnLoopArea(pad) {
    return { minX: RUNWAY.x - 1, maxX: pad.maxX, minZ: pad.minZ, maxZ: pad.maxZ };
}
function turnLoopTexture(pad) {
    const area = turnLoopArea(pad);
    const px = 16;
    return canvasTexture((area.maxX - area.minX) * px, (area.maxZ - area.minZ) * px, (ctx) => {
        ctx.setTransform(px, 0, 0, px, -area.minX * px, -area.minZ * px); // coordonnées monde (x, z)
        ctx.strokeStyle = YELLOW;
        ctx.lineWidth = 0.3;
        const tip = pad.end > 0 ? pad.maxZ : pad.minZ, e = pad.end, c = RUNWAY.x;
        ctx.beginPath();
        ctx.moveTo(c, tip - e * 52);
        ctx.bezierCurveTo(c, tip - e * 36, c + 26, tip - e * 34, c + 27, tip - e * 18);
        ctx.bezierCurveTo(c + 28, tip - e * 4, c + 3, tip - e * 3, c, tip - e * 20);
        ctx.stroke();
    });
}

// Panneau d'aérodrome : cases côte à côte { text, bg, fg, width (m), size, border }, hauteur 0,8 m
function signTexture(panels, height = 0.8) {
    const total = panels.reduce((sum, p) => sum + p.width, 0);
    const px = 128;
    return canvasTexture(Math.round(total * px), Math.round(height * px), (ctx, cw, ch) => {
        let x = 0;
        for (const panel of panels) {
            const w = panel.width * px;
            ctx.fillStyle = panel.bg;
            ctx.fillRect(x, 0, w, ch);
            if (panel.border) {
                ctx.strokeStyle = panel.fg;
                ctx.lineWidth = 5;
                ctx.strokeRect(x + 9, 9, w - 18, ch - 18);
            }
            ctx.fillStyle = panel.fg;
            ctx.font = `bold ${panel.size ?? 64}px DejaVu Sans, Arial, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(panel.text, x + w / 2, ch / 2 + 3, w - 24);
            x += w;
        }
    });
}

// Bardage métallique nervuré (bacs acier) : nervures verticales, `ribs` par mètre sur `width` m ; `lines` joints horizontaux
function claddingTexture(base, ribs, width, { lines = 0 } = {}) {
    const texture = canvasTexture(128, 64, (ctx, w, h) => {
        ctx.fillStyle = base;
        ctx.fillRect(0, 0, w, h);
        for (let x = 0; x < w; x++) {
            const v = Math.sin((x / w) * Math.PI * 2);
            ctx.fillStyle = v > 0.6 ? 'rgba(255,255,255,0.18)' : v < -0.5 ? 'rgba(0,0,0,0.22)' : 'rgba(0,0,0,0)';
            ctx.fillRect(x, 0, 1, h);
        }
        if (lines) {
            ctx.fillStyle = 'rgba(0,0,0,0.3)';
            ctx.fillRect(0, 0, w, 2);
        }
    });
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.repeat.set(width * ribs, lines || 1);
    return texture;
}

function sockTexture() {
    return canvasTexture(64, 64, (ctx, w, h) => {
        for (let i = 0; i < 5; i++) {
            ctx.fillStyle = i % 2 ? '#f4f4f4' : '#ff5a12';
            ctx.fillRect(0, (i * h) / 5, w, h / 5);
        }
    });
}

// Tour et aérogare de chaque aérodrome : modèles de la base de scènes FlightGear (asset/airport, convertis par
// asset/blender/build_airport.py ; GPL-2.0, voir asset/airport/LICENSE.txt), centre de leur emprise en (x, z) dans le
// repère de l'aérodrome, à l'est du parking. Façade principale tournée vers le parking (ouest) : quart de tour.
// night : décalage (u, v) de la version de nuit dans la texture (fenêtres allumées, comme dans FlightGear) ;
// beacon : feu d'obstacle décalé de (dx, dz) du centre, sur le fût (tour au bout de son bâtiment)
const BUILDING_ROTATION = -Math.PI / 2;
const BUILDINGS = {
    // ESME : tour moderne (vigie vitrée sur un fût, 25 m) et aérogare à bandeau vitré
    esme: [{ model: 'Tour_Controle', x: 395, z: -82, tower: true }, { model: 'generic-terminal', x: 396.5, z: -40 }],
    // Aix-en-Provence : tour cylindrique et son aile de bureaux (38 m, Rzeszów), aérogare vitrée (Chōfu)
    montval: [{ model: 'tower_EPRZ', x: 392, z: -92.5, tower: true, beacon: [0, -17.15], night: [0, 0.5] },
        { model: 'RJTF-terminal', x: 396.5, z: -40, night: [0.5, 0] }],
};
const buildingModels = new Map();   // url -> promesse du modèle (partagé entre les aérodromes)
const loadBuilding = (name) => {
    const url = `asset/airport/${name}.glb`;
    if (!buildingModels.has(url)) {
        // Échec (réseau) : oublié, pour qu'un nouvel essai (écran de chargement) le retélécharge
        // (iPhone : textures des bâtiments en 512 au plus, vus de loin sur un petit écran : ~15 Mo de moins)
        buildingModels.set(url, new GLTFLoader().loadAsync(url).then(async (gltf) => {
            if (memoryLimitedPhone()) await capTextureSize(gltf.scene, 512);
            return gltf.scene;
        }, (error) => {
            buildingModels.delete(url);
            throw error;
        }));
    }
    return buildingModels.get(url);
};

// Balises NDB (ADF), OACI Annexe 10 vol. I § 3.4 (190 à 1750 kHz, indicatif morse) : ndb, la balise de l'aérodrome
// (repère de l'aérodrome, à l'écart de la piste) ; locators, un radiophare d'alignement (L) à la radioborne extérieure de
// chaque ILS (§ 3.4.7.1), par nom de piste. Portées : 25 NM pour la balise de terrain, 15 NM pour les locators (couverture
// nominale de 10 à 25 NM des locators, § 3.4.4 ; non relu pour ALM)
const NDB_RANGE = 46000;
const LOCATOR_RANGE = 28000;
const NDB_LOCAL = { x: 150, z: -260 };   // (à l'ouest de la piste, en face du parking)

// Identité de chaque aérodrome. Tous ont le même plan (piste de 1000 m, bretelle, parking, deux hangars, tour,
// terminal, VOR) : il est dessiné dans le repère de l'aérodrome (piste nord-sud, voir les constantes ci-dessus), puis
// placé (position) et tourné (rotation autour de la verticale, en quarts de tour : les boîtes de collision restent
// alignées sur les axes) dans le monde. Une rotation de -PI / 2 donne une piste est-ouest (09 / 27)
const AIRPORTS = {
    esme: {
        id: 'esme', label: 'ESME', position: { x: 0, z: 0 }, rotation: 0,
        aerodrome: AERODROME, speech: { fr: 'Esmé', en: 'Ezmay' },
        vor: { ident: VOR_STATION.ident, frequency: VOR_STATION.frequency }, ils: '110.30',
        // (fictifs : indicatifs et fréquences choisis libres, distincts des NDB réels de la région : ALM 413, MAR 383, OB 395)
        ndb: { ident: 'EM', khz: 344 }, locators: { 36: { ident: 'EN', khz: 318 }, 18: { ident: 'ES', khz: 328 } },
        hangars: ['ESME AÉRO-CLUB', 'HANGAR 2'],
        parked: [['origine', 'F-GKTA'], ['vert', 'F-HBLU'], ['orange', 'F-GMOZ']],
        lakes: [{ x: -150, z: -1100, radius: 210 }, { x: 680, z: 980, radius: 170 }],
        circuitSide: -1,   // tour de piste du côté opposé aux bâtiments (repère de l'aérodrome : x < 0, à l'ouest)
        description: 'Aérodrome de l\'école, au fond de la vallée',
    },
    montval: {
        // Piste au centre en (5200, -4300) : à ~3,6 NM au sud-est d'ESME, dans sa propre vallée
        id: 'montval', label: 'AIX', position: { x: 5200, z: -4520 }, rotation: -Math.PI / 2,
        aerodrome: { icao: 'LFMA', name: 'Aix en Provence', taxiway: 'B', frequencies: { ground: '121.700', tower: '119.250', approach: '120.900', info: '123.500' } },
        speech: { fr: 'Aix-en-Provence', en: 'Aix en Provence' },
        vor: { ident: 'MTV', frequency: '115.20' }, ils: '109.70',
        // NDB réel d'Aix-les-Milles (ALM 413 kHz, sur le terrain : SkyVector 2026) ; locators fictifs
        ndb: { ident: 'ALM', khz: 413 }, locators: { '09': { ident: 'AW', khz: 338 }, 27: { ident: 'AE', khz: 352 } },
        hangars: ['AÉRO-CLUB AIX', 'HANGAR 2'],
        parked: [['bleu', 'F-GDVM'], ['jaune', 'F-HMTV'], ['violet', 'F-GJPA']],
        lakes: [{ x: -300, z: -620, radius: 190 }, { x: 640, z: 800, radius: 230 }],
        circuitSide: -1,   // côté opposé aux bâtiments
        description: 'Terrain de montagne, piste est-ouest',
    },
};
const CARDINALS = ['nord', 'est', 'sud', 'ouest'];
const cardinal = (deg) => CARDINALS[Math.round(((deg % 360) + 360) % 360 / 90) % 4];
const runwayName = (deg) => String(Math.round(((deg % 360) + 360) % 360 / 10) || 36).padStart(2, '0');

// Boîte de collision d'un aérodrome tourné hors des quarts de tour : garde sa boîte dans le repère de l'aérodrome
// (local) ; min / max deviennent sa boîte englobante dans le monde (rangement des obstacles, FlightModel), et la distance
// d'un point (seul test des modèles de vol) est mesurée dans le repère de l'aérodrome. Boîte vide (porte de hangar
// ouverte, makeEmpty) : rien à percuter
const _orientedPoint = new Vector3();
function orientedDistance(point) {
    if (this.isEmpty()) return Infinity;
    return this.local.distanceToPoint(_orientedPoint.copy(point).applyMatrix4(this.inverse));
}
function orientBox(box, matrix, inverse) {
    box.local = box.clone();
    box.inverse = inverse;
    box.applyMatrix4(matrix);
    box.distanceToPoint = orientedDistance;
    return box;
}

class Airport {
    constructor(config = AIRPORTS.esme) {
        this.config = config;
        this.id = config.id;
        this.label = config.label;
        this.description = config.description;
        this.group = new Group();
        this.obstacles = [];         // boîtes à ne pas percuter (bâtiments, mâts…), repère monde
        this.parkedPlanes = [];      // avions garés : matrices monde (Matrix4), collision à leur forme (PlaneCollision.js)
        this._worldObstacles = 0;    // boîtes déjà passées du repère de l'aérodrome au repère monde
        // Placement dans le monde : (x, z) local -> monde, et l'inverse ; caps (degrés, 0 = nord) : monde = local - rotation
        const rotation = config.rotation ?? 0;
        this.rotation = rotation;
        this._cos = Math.cos(rotation);
        this._sin = Math.sin(rotation);
        this._ox = config.position.x;
        this._oz = config.position.z;
        this._rotationDeg = MathUtils.radToDeg(rotation);
        // Altitude de la plateforme (m, y du monde) : 0 sur les cartes inventées ; carte « Provence » : altitude réelle de
        // LFMA (tout le plan, plat, y est posé : piste, parking, bâtiments, PAPI, boîtes de collision)
        this.elevation = config.elevation ?? 0;
        // Caméra « tour » (lot 16, js/CameraShots.js) : œil de la vigie, repère monde. Donné par la carte (LFMA : position
        // réelle de la tour, Provence.js), sinon posé au chargement du modèle de la tour (voir _placeBuilding)
        this.towerView = config.towerView ? { ...config.towerView } : null;
        // Plan au gré de la longueur de la piste (voir runwayLayout)
        this._lay = runwayLayout(config.runwayLength);
        // Rotation hors des quarts de tour (LFMA : 34,35°) : boîtes de collision orientées (voir orientBox), et non plus
        // leur boîte englobante alignée sur les axes, trop grande
        this._oblique = Math.abs(Math.sin(2 * rotation)) > 1e-6;
        this._matrix = new Matrix4().makeRotationY(rotation).setPosition(this._ox, this.elevation, this._oz);
        const world = (x, z) => this.toWorld(x, z);
        const vector = (x, y, z) => { const p = world(x, z); return new Vector3(p.x, y + this.elevation, p.z); };

        // Pistes, dans le repère de l'aérodrome (PAPI) puis dans le monde (tour, ILS, carte, départs)
        this._localRunways = [
            { heading: 0, threshold: new Vector3(RUNWAY.x, 0, RUNWAY.z + this._lay.runway.length / 2), direction: new Vector3(0, 0, -1) },
            { heading: 180, threshold: new Vector3(RUNWAY.x, 0, RUNWAY.z - this._lay.runway.length / 2), direction: new Vector3(0, 0, 1) },
        ];
        for (const runway of this._localRunways) {
            runway.aimPoint = runway.threshold.clone().addScaledVector(runway.direction, AIMING_POINT);
            runway.left = new Vector3(runway.direction.z, 0, -runway.direction.x);
        }
        // Tour de piste : toujours du même côté du terrain (circuitSide), donc main gauche pour une piste, main droite
        // pour l'autre. Nom : tiré du cap vrai, sauf nom imposé (config.runwayNames, dans l'ordre des pistes locales : cap
        // local 0 puis 180), celui de l'AIP quand la déclinaison magnétique le fait différer (LFMA : 14/32)
        this.runways = this._localRunways.map((r, i) => {
            const heading = ((r.heading - this._rotationDeg) % 360 + 360) % 360;
            const direction = this.directionToWorld(r.direction);
            const left = new Vector3(direction.z, 0, -direction.x);   // à gauche de l'avion qui atterrit
            const circuit = r.left.x * (config.circuitSide ?? -1) > 0 ? 'left' : 'right';
            return {
                name: config.runwayNames?.[i] ?? runwayName(heading), heading, airport: this, length: this._lay.runway.length, ilsFrequency: config.ils,
                threshold: vector(r.threshold.x, 0, r.threshold.z), direction,
                aimPoint: vector(r.aimPoint.x, 0, r.aimPoint.z),
                left,
                circuit,                                                       // 'left' (main gauche) ou 'right'
                circuitSide: left.clone().multiplyScalar(circuit === 'left' ? 1 : -1),   // vers le tour de piste
            };
        });
        this._localRunways.forEach((r, i) => { r.name = this.runways[i].name; });
        this.runwayLength = this._lay.runway.length;
        const startLocal = { x: RUNWAY.x, z: RUNWAY.z + this._lay.runway.length / 2 - 15 };
        this.start = world(startLocal.x, startLocal.z);   // seuil de la première piste
        // Points de départ (écran de choix) : seuils de piste, avion prêt à décoller ; places de parking libres,
        // avion éteint. heading : rotation autour de la verticale (0 = nord, PI / 2 = ouest). Identifiants d'ESME
        // inchangés (l'initiation part de « stand4 ») ; ceux des autres terrains préfixés
        const prefix = config.id === 'esme' ? '' : `${config.id}-`;
        const spawnAt = (id, name, detail, x, z, heading, extra = {}) => {
            const p = world(x, z);
            return { id: prefix + id, name, detail, x: p.x, z: p.z, heading: heading + rotation, airport: this, ...extra };
        };
        const [rw1, rw2] = this.runways;
        const facing = { nord: 'au nord', est: 'à l\'est', sud: 'au sud', ouest: 'à l\'ouest' };
        const runwaySpawn = (rw) => `Seuil ${cardinal(rw.heading + 180)}, face ${facing[cardinal(rw.heading)]} · prêt à décoller`;
        this.spawns = [
            spawnAt(`rwy${rw1.name}`, `Piste ${rw1.name}`, runwaySpawn(rw1), startLocal.x, startLocal.z, 0, { cold: false }),
            spawnAt(`rwy${rw2.name}`, `Piste ${rw2.name}`, runwaySpawn(rw2), RUNWAY.x, RUNWAY.z - this._lay.runway.length / 2 + 15, Math.PI, { cold: false }),
            spawnAt('stand4', `Parking ${STAND_NAMES[3]}`, 'Avion éteint : à mettre en route', 336, STANDS[3], Math.PI / 2, { cold: true, stand: STAND_NAMES[3] }),
            spawnAt('stand7', `Parking ${STAND_NAMES[6]}`, 'Avion éteint : à mettre en route', 336, STANDS[6], Math.PI / 2, { cold: true, stand: STAND_NAMES[6] }),
        ];
        // Départs propres à l'aérodrome (carte « Provence » : en vol), donnés dans le monde : { id, name, detail, x, z, heading, air }
        for (const extra of config.spawns ?? []) this.spawns.push({ ...extra, id: prefix + extra.id, airport: this, cold: false });
        // Tour de contrôle (ATC.js) : identité du terrain, places (libres : celles des départs au parking)
        this.aerodrome = { ...config.aerodrome, speech: config.speech, holdingX: HOLDING_X,
            stands: STANDS.map((z, i) => ({ name: STAND_NAMES[i], ...world(336, z), free: i === 3 || i === 6 })) };
        // Balise VOR (antenne à 6,5 m de haut)
        // (config.vor.world : station hors de l'aérodrome, à sa position réelle dans le monde, sans bâtiment dessiné)
        this.vor = { ...config.vor, ...(config.vor.world ?? world(VOR_STATION.x, VOR_STATION.z)), y: (config.vor.world?.y ?? this.elevation) + 6.5 };
        delete this.vor.world;
        this.ilsFrequency = config.ils;
        // Balises NDB (ADF) : { ident, khz, position (Vector3, monde), range (m), kind: 'ndb' | 'locator', runway? } ;
        // ndb : position de la balise du terrain (ancien accesseur, gardé)
        this.ndbs = [];
        if (config.ndb) {
            // (config.ndb.world : position réelle dans le monde)
            const { world: at, ...ndb } = config.ndb;
            this.ndbs.push({ ...ndb, kind: 'ndb', range: NDB_RANGE, position: at ? new Vector3(at.x, this.elevation, at.z) : vector(NDB_LOCAL.x, 0, NDB_LOCAL.z) });
        }
        for (const runway of this.runways) {
            const locator = config.locators?.[runway.name];
            if (!locator) continue;
            const position = runway.threshold.clone().addScaledVector(runway.direction, -MARKERS.OM.distance);
            this.ndbs.push({ ...locator, kind: 'locator', runway: runway.name, range: LOCATOR_RANGE, position });
        }
        this.ndb = this.ndbs[0]?.position ?? vector(RUNWAY.x, 0, RUNWAY.z);
        this._hangars = [];          // portes animées et éclairage intérieur, voir updateHangars
        // Centre de chaque hangar (portes côté parking) ; spot : avion présenté au milieu, nez vers les portes
        this.hangars = HANGARS.map((h, i) => ({
            ...world(h.x, h.z), name: config.hangars[i] ?? h.name,
            spot: { ...world(h.x + 2, h.z), heading: Math.PI / 2 + rotation },
        }));
        // Contours pour la carte (MapView.js), dans le monde
        // (corners : les quatre coins dans le monde, pour un aérodrome tourné hors des quarts de tour)
        this.mapShapes = [{ ...TAXIWAY, kind: 'asphalt' }, { ...APRON, kind: 'asphalt' }, { ...HANGAR_APRON, kind: 'asphalt' },
            ...this._lay.pads.map((pad) => ({ ...pad, kind: 'asphalt' })), { ...this._lay.rect, kind: 'runway' }].map((s) => ({ ...s, ...this.rectToWorld(s),
            corners: [[s.minX, s.minZ], [s.maxX, s.minZ], [s.maxX, s.maxZ], [s.minX, s.maxZ]].map(([x, z]) => world(x, z)) }));
        // Centre de l'aérodrome (choix du départ, carte) et rayon autour duquel il est dessiné
        this.center = vector(300, 0, 0);
        // Lacs des abords (Terrain.js : cuvette et plan d'eau), dans le monde
        this.lakes = (config.lakes ?? []).map((lake) => ({ ...world(lake.x, lake.z), radius: lake.radius }));
        this._papi = [];
        this._night = 0;
        this._time = 0;
        this._eye = new Vector3();
        this._pilotEye = new Vector3();
    }

    // --- Repère de l'aérodrome <-> monde ----------------------------------------------------------------------
    toWorld(x, z) {
        return { x: this._ox + x * this._cos + z * this._sin, z: this._oz - x * this._sin + z * this._cos };
    }

    toLocal(x, z) {
        const dx = x - this._ox, dz = z - this._oz;
        return { x: dx * this._cos - dz * this._sin, z: dx * this._sin + dz * this._cos };
    }

    directionToWorld(v) {
        return new Vector3(v.x * this._cos + v.z * this._sin, 0, -v.x * this._sin + v.z * this._cos);
    }

    rectToWorld(rect) {
        const a = this.toWorld(rect.minX, rect.minZ), b = this.toWorld(rect.maxX, rect.maxZ);
        return { minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x), minZ: Math.min(a.z, b.z), maxZ: Math.max(a.z, b.z) };
    }

    // Boîtes de collision ajoutées depuis le dernier appel : repère de l'aérodrome -> monde
    _obstaclesToWorld() {
        this._inverse ??= this._matrix.clone().invert();
        for (let i = this._worldObstacles; i < this.obstacles.length; i++) {
            if (this._oblique) orientBox(this.obstacles[i], this._matrix, this._inverse);
            else this.obstacles[i].applyMatrix4(this._matrix);
        }
        for (const hangar of this._hangars) {
            if (hangar.doorWorld) continue;
            hangar.doorBox.applyMatrix4(this._matrix);   // (la porte elle-même est dans obstacles ; boîte englobante seule : elle
                                                         // y est recopiée, sa forme orientée reste celle de la porte)
            hangar.doorWorld = true;
        }
        this._worldObstacles = this.obstacles.length;
    }

    // 0 au milieu de l'aérodrome (sol plat), 1 loin autour (relief normal)
    reliefFactor(x, z) {
        const p = this.toLocal(x, z);
        const dx = Math.max(this._lay.flat.minX - p.x, 0, p.x - this._lay.flat.maxX);
        const dz = Math.max(this._lay.flat.minZ - p.z, 0, p.z - this._lay.flat.maxZ);
        return smoothstep(0, this._lay.flat.blend, Math.hypot(dx, dz));
    }

    // 0 au bord de l'aérodrome, 1 à 450 m : creux et ondulations du relief s'y effacent (pas de talus autour de la piste)
    dipFactor(x, z) {
        const p = this.toLocal(x, z);
        const dx = Math.max(this._lay.flat.minX - p.x, 0, p.x - this._lay.flat.maxX);
        const dz = Math.max(this._lay.flat.minZ - p.z, 0, p.z - this._lay.flat.maxZ);
        return smoothstep(0, 450, Math.hypot(dx, dz));
    }

    // Zone où l'on ne place pas d'arbres ni de rochers
    contains(x, z, margin = 0) {
        const p = this.toLocal(x, z);
        return inside(this._lay.flat, p.x, p.z, margin);
    }

    surfaceAt(x, z) {
        ({ x, z } = this.toLocal(x, z));
        return inside(this._lay.rect, x, z) || inside(TAXIWAY, x, z) || inside(APRON, x, z) || inside(HANGAR_APRON, x, z)
            || this._lay.pads.some((pad) => inside(pad, x, z)) || HANGARS.some((h) => inside(h, x, z)) ? 'asphalt' : 'grass';
    }

    // Zone de l'aérodrome pour la tour : 'runway' (piste et raquettes), 'entry' (entre le point d'attente et la
    // piste), 'taxiway', 'apron' (parking, hangars) ou 'grass'
    zoneAt(x, z) {
        ({ x, z } = this.toLocal(x, z));
        if (inside(this._lay.rect, x, z) || this._lay.pads.some((pad) => inside(pad, x, z))) return 'runway';
        if (inside(LEAD_ON, x, z) || (inside(TAXIWAY, x, z) && x < HOLDING_X)) return 'entry';
        if (inside(TAXIWAY, x, z)) return 'taxiway';
        if (inside(APRON, x, z) || inside(HANGAR_APRON, x, z) || HANGARS.some((h) => inside(h, x, z))) return 'apron';
        return 'grass';
    }

    // Avion sur la bretelle, près du point d'attente (tour : « prêt au point d'attente »)
    nearHolding(x, z) {
        const zone = this.zoneAt(x, z);
        return (zone === 'taxiway' || zone === 'entry') && this.toLocal(x, z).x < HOLDING_X + 20;
    }

    // Nom de la place de parking où se trouve l'avion (null hors des places)
    standAt(x, z) {
        ({ x, z } = this.toLocal(x, z));
        if (x < 318 || x > 360) return null;
        let best = null, bestDistance = 10;
        STANDS.forEach((sz, i) => {
            if (Math.abs(z - sz) < bestDistance) [best, bestDistance] = [STAND_NAMES[i], Math.abs(z - sz)];
        });
        return best;
    }

    // Couloirs d'approche et de départ : hauteur maximale du relief en (x, z) (Infinity hors des couloirs). Sous une
    // pente de 2,5° qui part du seuil (le plan d'approche de 3° passe au moins ~50 m au-dessus à 5 km), dans un couloir
    // qui s'évase (300 m de part et d'autre de l'axe au seuil, +15 % de la distance), aux flancs remontant de 1 pour 3
    terrainLimit(x, z) {
        let limit = Infinity;
        for (const rw of this.runways) {
            const dx = x - rw.threshold.x, dz = z - rw.threshold.z;
            const before = -(dx * rw.direction.x + dz * rw.direction.z);   // distance avant le seuil, dans l'axe
            if (before < -this._lay.runway.length || before > APPROACH_LENGTH) continue;
            const lateral = Math.abs(dx * rw.left.x + dz * rw.left.z);
            const along = Math.max(0, before);
            const halfWidth = 300 + along * 0.15;
            const cap = along * APPROACH_SLOPE - 15 + Math.max(0, lateral - halfWidth) / 3;
            if (cap < limit) limit = cap;
        }
        return limit;
    }

    build(renderer) {
        const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
        this._buildGround(maxAnisotropy);
        this._buildBuildings();
        this._buildWindsock();
        this._buildLights();
        this._buildPapi();
        if (!this.config.vor.world) this._buildVor();   // (station hors de l'aérodrome : pas de bâtiment)
        this.group.traverse((child) => {
            if (child.isMesh) {
                child.receiveShadow = true;
                child.castShadow = !child.userData.flat;
            }
        });
        // Pièces fixes fusionnées par matériau (~240 appels de dessin -> ~60, même image) ; restent à part ce qui
        // bouge : vantaux des portes de hangar, feu à éclats de la tour, manche à air
        const dynamic = new Set([this._beacon, this._sockPivot, ...this._hangars.flatMap((h) => h.panels.map((panel) => panel.mesh))]);
        mergeStatic(this.group, (node) => dynamic.has(node));
        // Tout est dessiné dans le repère de l'aérodrome : placé maintenant dans le monde (et ses boîtes de collision)
        this.group.position.set(this._ox, this.elevation, this._oz);
        this.group.rotation.y = this.rotation;
        this.group.updateMatrixWorld(true);
        this._obstaclesToWorld();
        return this.group;
    }

    // Vraies lumières (plafonniers des hangars) : seulement sur l'aérodrome où l'on vole. Le nombre de lumières de la
    // scène reste le même (pas de recompilation des matériaux) et chacune coûte sur tous les pixels. (Rangées hors du
    // groupe de l'aérodrome, voir AirportNetwork.build : son masquage ne les retire pas de la scène)
    setLightsEnabled(enabled) {
        for (const hangar of this._hangars) hangar.lights[3].visible = enabled;
    }

    // Aérodrome dessiné seulement à portée de vue (au-delà du brouillard : rien à dessiner, ombres comprises)
    setVisibleFrom(position, range) {
        const visible = Math.hypot(position.x - this.center.x, position.z - this.center.z) < range;
        this.group.visible = visible;
        return visible;
    }

    // Avions garés sur le parking : copies du Cessna du joueur, repeintes
    // paint(avion, livrée, immatriculation) : peint une copie du modèle
    addParkedPlanes(model, wheelHeight, paint) {
        const spots = [-80, -60, -40].map((z, i) => ({ x: 338, z, livery: this.config.parked[i][0], registration: this.config.parked[i][1] }));
        const parked = new Group();
        for (const spot of spots) {
            const plane = model.clone();
            plane.visible = true;
            plane.traverse((child) => { if (child.isMesh) child.castShadow = !child.material.transparent; });
            paint(plane, spot.livery, spot.registration);
            const holder = new Group();
            holder.position.set(spot.x, wheelHeight - 0.01, spot.z); // roues posées sur le parking
            holder.rotation.y = Math.PI / 2;           // nez vers la piste (ouest)
            holder.add(plane);
            parked.add(holder);
            holder.updateMatrix();
            this.parkedPlanes.push(this._matrix.clone().multiply(holder.matrix));   // (fusionnés ensuite : position gardée ici)
        }
        this.group.add(parked);
        const shown = this.group.visible;
        this.group.visible = true;   // (mergeStatic ignore les pièces cachées : aérodrome peut-être hors de vue)
        mergeStatic(parked);   // les 3 avions garés : une pièce par matériau
        this.group.visible = shown;
        this._obstaclesToWorld();
    }

    // Mâts d'éclairage du parking. La nuit : verres lumineux, halo sur chaque projecteur et flaque de lumière au sol
    // (simulées : de vraies lumières seraient calculées pour chaque pixel de la scène, très coûteux)
    addFloodlights() {
        // Peu métalliques : sans reflet d'environnement dans la scène, un vrai métal paraît noir
        const steel = new MeshStandardMaterial({ color: 0xb9bec2, metalness: 0.25, roughness: 0.5 });
        // La nuit, les projecteurs éclairent leur propre mât : lumière chaude sur la tête (moyeu, bras, étriers) et le haut
        // du mât, qui s'estompe en descendant, et un peu le pied, éclairé par le sol (simulée selon la hauteur : pas de
        // vraie lumière, trop coûteuse)
        this._mastGlow = { value: 0 };
        steel.onBeforeCompile = (shader) => {
            shader.uniforms.uMastGlow = this._mastGlow;
            shader.vertexShader = shader.vertexShader
                .replace('#include <common>', `#include <common>
                    varying float vMastY;
                    varying float vMastUp;`)
                .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
                    vMastY = ( modelMatrix * vec4( transformed, 1.0 ) ).y;
                    vMastUp = normalize( ( modelMatrix * vec4( objectNormal, 0.0 ) ).xyz ).y;`);
            shader.fragmentShader = shader.fragmentShader
                .replace('#include <common>', `#include <common>
                    uniform float uMastGlow;
                    varying float vMastY;
                    varying float vMastUp;`)
                .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
                    // Projecteurs tournés vers le sol : faces du dessous et flancs seulement, rien sur le dessus des bras
                    float mastFacing = smoothstep( 0.4, -0.5, vMastUp );
                    float mastLight = smoothstep( ${(MAST_HEIGHT - 3.5).toFixed(1)}, ${(MAST_HEIGHT - 0.3).toFixed(1)}, vMastY );
                    // Pied : reflet de la flaque de lumière au sol
                    mastLight = mastLight * mastLight * mastFacing + 0.25 * smoothstep( 2.5, 0.0, vMastY );
                    totalEmissiveRadiance += uMastGlow * vec3( 1.0, 0.85, 0.63 ) * diffuseColor.rgb * mastLight;`);
        };
        const housing = new MeshStandardMaterial({ color: 0x55595d, metalness: 0.2, roughness: 0.55 });
        const concrete = new MeshStandardMaterial({ color: 0x9a978f, roughness: 0.95 });
        // Verre : l'ampoule et son réflecteur vus à travers (noyau éclatant, réflecteur plus doux autour). La nuit, au-delà
        // de 1 : halo du bloom, comme les feux de piste et de l'avion
        const bulb = canvasTexture(64, 64, (ctx, w, h) => {
            ctx.fillStyle = '#6e6658';
            ctx.fillRect(0, 0, w, h);
            const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w * 0.55);
            g.addColorStop(0, '#ffffff');
            g.addColorStop(0.18, '#fff6e4');
            g.addColorStop(0.45, '#c9b38c');
            g.addColorStop(1, '#6e6658');
            ctx.fillStyle = g;
            ctx.fillRect(2, 2, w - 4, h - 4);
        });
        const glass = new MeshStandardMaterial({ color: 0xd8d4c8, roughness: 0.2, emissive: 0xfff1d6, emissiveMap: bulb, emissiveIntensity: 0 });
        this._floodlightGlass = glass;
        const H = MAST_HEIGHT;
        this._floodlights = [];   // { position, normal } de chaque verre (repère monde) : éclat vu de face
        const masts = new Group();
        this.group.add(masts);
        for (const [fx, z] of FLOODLIGHTS.points) {
            const mast = new Group();
            mast.position.set(fx, 0, z);
            const add = (geometry, material, x, y, zz) => {
                const mesh = new Mesh(geometry, material);
                mesh.position.set(x, y, zz);
                mesh.castShadow = mesh.receiveShadow = true;
                mast.add(mesh);
                return mesh;
            };
            // Socle béton, platine et tiges, mât conique à 12 pans, trappe de visite
            add(new CylinderGeometry(0.5, 0.55, 0.5, 16), concrete, 0, 0.2, 0);
            add(new CylinderGeometry(0.32, 0.32, 0.04, 12), steel, 0, 0.47, 0);
            add(new CylinderGeometry(0.09, 0.19, H - 0.5, 12), steel, 0, 0.5 + (H - 0.5) / 2, 0);
            add(new BoxGeometry(0.02, 0.4, 0.14), steel, -0.18, 1.2, 0).rotation.z = -0.02;
            // Tête : chapeau, moyeu, 4 bras en croix
            add(new CylinderGeometry(0.12, 0.1, 0.12, 12), steel, 0, H + 0.06, 0);
            add(new CylinderGeometry(0.14, 0.14, 0.16, 12), steel, 0, H - 0.12, 0);
            for (let k = 0; k < 4; k++) {
                const a = k * Math.PI / 2, dx = Math.cos(a), dz = Math.sin(a);
                const arm = add(new BoxGeometry(FLOODLIGHT_ARM, 0.07, 0.07), steel, dx * FLOODLIGHT_ARM / 2, H - 0.12, dz * FLOODLIGHT_ARM / 2);
                arm.rotation.y = -a;
                // Projecteur : boîtier plat sur étrier, au bout du bras ; verre (côté -x du boîtier) tourné vers le sol
                const lamp = new Group();
                lamp.position.set(dx * (FLOODLIGHT_ARM + 0.05), H - 0.32, dz * (FLOODLIGHT_ARM + 0.05));
                lamp.rotation.order = 'YZX';   // inclinaison (z) puis orientation vers l'extérieur (y)
                lamp.rotation.set(0, Math.atan2(dz, -dx), FLOODLIGHT_TILT);
                const body = new Mesh(new BoxGeometry(0.16, 0.42, 0.52), housing);
                const fins = new Mesh(new BoxGeometry(0.05, 0.36, 0.46), housing);
                fins.position.x = 0.1;
                const lens = new Mesh(new BoxGeometry(0.01, 0.36, 0.46), glass);
                lens.position.x = -0.085;
                for (const m of [body, fins, lens]) { m.castShadow = true; lamp.add(m); }
                for (const side of [-1, 1]) {
                    const yoke = new Mesh(new BoxGeometry(0.03, 0.05, 0.02), steel);
                    yoke.position.set(0.03, 0.2, side * 0.27);
                    lamp.add(yoke);
                }
                mast.add(lamp);
                // Éclat de l'ampoule : au centre du verre, visible quand on regarde le verre de face
                lamp.updateMatrix();
                const position = new Vector3(-0.1, 0, 0).applyMatrix4(lamp.matrix).add(mast.position);
                const normal = new Vector3(-1, 0, 0).applyQuaternion(lamp.quaternion);
                const flare = new Sprite(new SpriteMaterial({
                    map: flareTexture(), color: 0xffe2b8, blending: AdditiveBlending, transparent: true, depthWrite: false,
                }));
                flare.visible = false;
                this.group.add(flare);
                this._floodlights.push({ position, normal, flare });
            }
            masts.add(mast);
            // Obstacle : le mât seul (la tête est trop haut pour un avion qui roule)
            this.obstacles.push(new Box3(new Vector3(fx - 0.5, 0, z - 0.5), new Vector3(fx + 0.5, H, z + 0.5)));
        }

        mergeStatic(masts);

        // Flaque de lumière : disque dégradé posé sur le béton, un par mât
        const pool = canvasTexture(128, 128, (ctx, w, h) => {
            const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
            g.addColorStop(0, 'rgba(255,220,170,1)');
            g.addColorStop(0.5, 'rgba(255,210,150,0.45)');
            g.addColorStop(1, 'rgba(255,200,140,0)');
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, w, h);
        });
        // Décalage de profondeur plus fort que celui des surfaces (béton, asphalte : -2, voir _buildGround),
        // sinon la flaque reste cachée sous le parking et n'éclaire que l'herbe autour
        this._poolMaterial = new MeshBasicMaterial({
            map: pool, transparent: true, depthWrite: false, blending: AdditiveBlending,
            polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
        });
        // Centrée sous le mât (les 4 projecteurs éclairent tout autour)
        for (const [fx, z] of FLOODLIGHTS.points) {
            this._flat(new PlaneGeometry(38, 38), this._poolMaterial, fx, 0.04, z);
        }
        this._obstaclesToWorld();
        this.setNight(this._night);
    }

    // night : 0 = jour, 1 = nuit (feux et fenêtres allumés)
    setNight(night) {
        this._night = night;
        this._applyRunwayLighting();
        for (const material of this._glowingMaterials) material.emissiveIntensity = 0.05 + 1.6 * night;
        if (this._floodlightGlass) {
            // Allumés seulement quand il fait sombre (nuit, et un peu par temps d'orage)
            this._floodlightGlass.emissiveIntensity = night > 0.2 ? 0.3 + 3 * night : 0.05;
            this._poolMaterial.visible = night > 0.2;
            this._poolMaterial.opacity = 0.4 * night;
            this._mastGlow.value = night > 0.2 ? 0.3 * night : 0;   // reflet discret : au-delà, l'acier clair sature en blanc
        }
    }

    // Balisage de piste et de taxiway et PAPI allumés par le pilote la nuit (lot 15, PCL : js/RunwayLights.js) : level 0
    // (éteint), 0,5 (brillance 2/4), 1 (4/4). Le jour, toujours allumés et discrets. Feux éteints : dessinés en noir (pas
    // cachés : leur programme reste celui compilé au chargement, pas de compilation en vol quand on les rallume)
    setRunwayLighting(level) {
        this.runwayLighting = level;
        this._applyRunwayLighting();
    }

    get litFactor() {
        const night = this._night ?? 0;
        return night > 0.2 ? this.runwayLighting ?? 1 : 1;
    }

    _applyRunwayLighting() {
        if (!this.lightsMaterial) return;
        const night = this._night ?? 0, lit = this.litFactor;
        this.lightsMaterial.size = (1.6 + 1.6 * night) * (0.6 + 0.4 * lit);
        this.lightsMaterial.color.setScalar((0.6 + 2.4 * night) * lit);
        // Verres des feux de bord : colorés le jour, lumineux la nuit (au-delà de 1 : halo du bloom)
        if (this._lensMaterial) this._lensMaterial.color.setScalar(0.75 + 2.5 * night * lit);
    }

    // Éclat des projecteurs du parking (comme les phares de l'avion) : seulement quand on regarde le verre de face. Ils
    // visent le sol : vus d'en dessous, ils éblouissent ; de côté, un éclat faible ; de dessus ou de dos, rien
    _updateFloodlights(camera) {
        if (!this._floodlights) return;
        const on = this._night > 0.2;
        for (const light of this._floodlights) {
            const toEye = _flareToEye.copy(camera.position).sub(light.position);
            const distance = toEye.length();
            toEye.divideScalar(Math.max(distance, 0.01));
            const intensity = on ? Math.pow(Math.max(0, light.normal.dot(toEye)), 3) : 0;
            light.flare.visible = intensity > 0.02;
            if (!light.flare.visible) continue;
            light.flare.position.copy(light.position).addScaledVector(toEye, 0.3);   // devant le verre (pas caché par lui)
            light.flare.material.color.set(0xffe2b8).multiplyScalar((1.2 + 2.3 * this._night) * intensity);
            light.flare.scale.setScalar(2.4 * (1 + distance * 0.012) * (0.6 + 0.4 * intensity));
        }
    }

    // windDirection : d'où vient le vent (°, 0 = nord) ; la manche à air s'oriente sous le vent
    // pilotEye : position de l'œil du pilote (couleur des PAPI) ; sinon la caméra
    // (camera et pilotEye : repère monde ; PAPI, projecteurs et manche à air sont calculés dans celui de l'aérodrome)
    update(delta, windStrength, camera, windDirection = WIND_DIRECTION, pilotEye = null) {
        if (!this.group.visible) return;
        const local = (world, out) => {
            const p = this.toLocal(world.x, world.z);
            return out.set(p.x, world.y - this.elevation, p.z);
        };
        if (camera) camera = { position: local(camera.position, this._eye) };
        if (pilotEye) pilotEye = local(pilotEye, this._pilotEye);
        if (this._sockPivot) {
            const target = -(windDirection + this._rotationDeg) * Math.PI / 180;
            const diff = Math.atan2(Math.sin(target - this._sockPivot.rotation.y), Math.cos(target - this._sockPivot.rotation.y));
            this._sockPivot.rotation.y += diff * Math.min(1, delta * 1.5);
        }
        this._updatePapi(camera, pilotEye);
        this._updateFloodlights(camera);
        this._time += delta;
        const t = this._time;
        // Manche à air : se gonfle avec le vent, flotte en rafales
        const droop = MathUtils.lerp(1.2, 0.08, windStrength) + Math.sin(t * 7) * 0.05 * (1 + windStrength);
        this._sock.rotation.x = droop; // > 0 : la manche pend vers le sol
        this._sock.rotation.z = Math.sin(t * 2.3) * 0.12 * (0.3 + windStrength);
        // Feu d'obstacle rouge clignotant en haut de la tour
        this._beacon.visible = this._beaconPlaced && Math.sin(t * Math.PI) > 0;
    }

    // PAPI : 4 feux à gauche de la piste, au niveau du point visé. Chaque feu est blanc si l'on est
    // au-dessus de son angle, rouge en dessous : sur la bonne pente (3°), 2 blancs + 2 rouges.
    _buildPapi() {
        const housing = new MeshStandardMaterial({ color: 0x2b2b2b, roughness: 0.6 });
        const angles = [3.5, 3.17, 2.83, 2.5]; // du feu le plus proche de la piste au plus éloigné
        for (const runway of this._localRunways) {
            angles.forEach((angle, i) => {
                const position = runway.aimPoint.clone().addScaledVector(runway.left, RUNWAY.width / 2 + 15 + i * 9);
                const box = new Mesh(new BoxGeometry(1.4, 0.7, 1.4), housing);
                box.position.copy(position).setY(0.35);
                const light = new Sprite(new SpriteMaterial({
                    map: flareTexture(), blending: AdditiveBlending, transparent: true, depthWrite: false, fog: false,
                }));
                light.position.copy(position).setY(0.5).addScaledVector(runway.direction, -0.8);
                this.group.add(box, light);
                this._papi.push({ light, runway, angle: MathUtils.degToRad(angle) });
            });
        }
    }

    // Couleur vue de l'œil du pilote (pas de la caméra : en vue extérieure, elle suit l'avion plus haut et les feux
    // restaient toujours blancs) ; visibilité et taille à l'écran vues de la caméra
    _updatePapi(camera, pilotEye = null) {
        if (!camera) return;
        for (const papi of this._papi) {
            if (pilotEye) {
                const fromPilot = _toEye.subVectors(pilotEye, papi.light.position);
                const pilotBefore = -fromPilot.dot(papi.runway.direction);
                papi.pilotAbove = pilotBefore <= 0 || Math.atan2(fromPilot.y, Math.hypot(fromPilot.x, fromPilot.z)) > papi.angle;
            }
            const toEye = _toEye.subVectors(camera.position, papi.light.position);
            const before = -toEye.dot(papi.runway.direction);   // distance en amont du feu, dans l'axe d'approche
            // Optique directionnelle : visible seulement depuis l'approche ; la nuit, allumé par le pilote (PCL, lot 15)
            const lit = this.litFactor;
            const visible = lit > 0 && before > 0 && Math.abs(toEye.dot(papi.runway.left)) < before * 0.6;
            papi.light.visible = visible;
            if (!visible) continue;
            const above = pilotEye ? papi.pilotAbove : Math.atan2(toEye.y, Math.hypot(toEye.x, toEye.z)) > papi.angle;
            papi.light.material.color.set(above ? 0xffffff : 0xff2010).multiplyScalar((2 + 4 * this._night) * lit);
            // Taille quasi constante à l'écran : reste visible de loin
            papi.light.scale.setScalar(Math.max(2.5, toEye.length() * 0.012));
        }
    }

    _flat(geometry, material, x, y, z, rotationY = 0) {
        geometry.rotateX(-Math.PI / 2);
        const mesh = new Mesh(geometry, material);
        mesh.position.set(x, y, z);
        mesh.rotation.y = rotationY;
        mesh.userData.flat = true;
        this.group.add(mesh);
        return mesh;
    }

    _buildGround(maxAnisotropy) {
        // Décalage de profondeur : évite le scintillement avec le terrain juste dessous
        const surface = (map, color = 0xffffff) => new MeshStandardMaterial({
            map, color, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
        });

        this._flat(new PlaneGeometry(RUNWAY.width, this._lay.runway.length), surface(runwayTexture(maxAnisotropy, [this._localRunways[1].name, this._localRunways[0].name], this._lay.runway.length)),
            RUNWAY.x, 0.02, RUNWAY.z);

        // Bretelle (taxiway) avec ses marques jaunes : axe, bords, point d'attente
        this._flat(new PlaneGeometry(TAXIWAY.maxX - TAXIWAY.minX, TAXIWAY.maxZ - TAXIWAY.minZ), surface(taxiwayTexture(maxAnisotropy)),
            (TAXIWAY.minX + TAXIWAY.maxX) / 2, 0.015, (TAXIWAY.minZ + TAXIWAY.maxZ) / 2);
        // Lignes d'entrée sur la piste : l'axe jaune de la bretelle tourne vers l'axe de piste, dans les deux sens
        const leadOn = new MeshStandardMaterial({
            map: leadOnTexture(), transparent: true, depthWrite: false, roughness: 0.95,
            polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
        });
        this._flat(new PlaneGeometry(LEAD_ON.maxX - LEAD_ON.minX, LEAD_ON.maxZ - LEAD_ON.minZ), leadOn,
            (LEAD_ON.minX + LEAD_ON.maxX) / 2, 0.03, (LEAD_ON.minZ + LEAD_ON.maxZ) / 2);

        // Parking en dalles de béton, avec ses marques (voie de circulation, places, numéros, route de service)
        this._flat(new PlaneGeometry(APRON.maxX - APRON.minX, APRON.maxZ - APRON.minZ), surface(apronTexture(maxAnisotropy)),
            (APRON.minX + APRON.maxX) / 2, 0.015, (APRON.minZ + APRON.maxZ) / 2);
        // Enrobé jusqu'aux portes des hangars
        const asphalt = (w, h) => canvasTexture(256, 256, (ctx, cw, ch) => speckle(ctx, cw, ch, '#45464a', 0.12, 8000), { repeat: [w / 10, h / 10] });
        const hw = HANGAR_APRON.maxX - HANGAR_APRON.minX, hh = HANGAR_APRON.maxZ - HANGAR_APRON.minZ;
        this._flat(new PlaneGeometry(hw, hh), surface(asphalt(hw, hh)),
            (HANGAR_APRON.minX + HANGAR_APRON.maxX) / 2, 0.016, (HANGAR_APRON.minZ + HANGAR_APRON.maxZ) / 2);
        // Raquettes de retournement aux bouts de piste, avec la ligne jaune de demi-tour
        for (const pad of this._lay.pads) {
            this._flat(turnPadGeometry(pad), surface(turnPadTexture(pad, maxAnisotropy)), 0, 0.017, 0);
            const area = turnLoopArea(pad);
            this._flat(new PlaneGeometry(area.maxX - area.minX, area.maxZ - area.minZ), new MeshStandardMaterial({
                map: turnLoopTexture(pad), transparent: true, depthWrite: false, roughness: 0.95,
                polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
            }), (area.minX + area.maxX) / 2, 0.03, (area.minZ + area.maxZ) / 2);
        }
    }

    _buildBuildings() {
        this._glowingMaterials = [];
        // Feu d'obstacle rouge clignotant en haut de la tour (placé quand son modèle est chargé)
        this._beacon = new Mesh(new BoxGeometry(0.5, 0.5, 0.5), new MeshStandardMaterial({
            color: 0xff0000, emissive: 0xff0000, emissiveIntensity: 4,
        }));
        this._beacon.visible = false;
        this.group.add(this._beacon);
        for (const building of BUILDINGS[this.id] ?? BUILDINGS.esme) this._loadBuilding(building);

        // Hangars métalliques : toit à deux pans, bardage nervuré, portes coulissantes entrouvertes vers le parking
        HANGARS.forEach((h, i) => this._buildHangar(h.x, h.z, this.hangars[i].name));
        this._buildSigns();
    }

    // Hangar de 30 × 28 m (x, z : centre), murs de 8 m, faîtage à 10,5 m ; portes côté ouest (parking)
    _buildHangar(x, z, name) {
        const D = 30, W = 28, H = 8, RIDGE = 10.5;
        const hangar = new Group();
        hangar.position.set(x, 0, z);
        const metal = (map, extra = {}) => new MeshStandardMaterial({ map, metalness: 0.35, roughness: 0.6, ...extra });
        const wallMaterial = metal(claddingTexture('#c9d0d6', 4, D));
        const endMaterial = metal(claddingTexture('#c9d0d6', 4, W), { side: DoubleSide });
        const roofMaterial = metal(claddingTexture('#5f6873', 3, D + 1), { metalness: 0.45, roughness: 0.5 });
        const doorMaterial = metal(claddingTexture('#f1f3f4', 5, 4.5, { lines: 4 }), { metalness: 0.3, roughness: 0.55 });
        const trim = new MeshStandardMaterial({ color: 0x2d3e50, roughness: 0.6 });
        const add = (geometry, material, px, py, pz) => {
            const mesh = new Mesh(geometry, material);
            mesh.position.set(px, py, pz);
            hangar.add(mesh);
            return mesh;
        };
        // Murs latéraux et mur du fond
        for (const side of [-1, 1]) add(new BoxGeometry(D, H, 0.3), wallMaterial, 0, H / 2, side * W / 2);
        add(new BoxGeometry(0.3, H, W), endMaterial, D / 2, H / 2, 0);
        // Pignons (triangles sous le toit), devant et derrière
        const gable = new Shape([new Vector2(-W / 2, H), new Vector2(W / 2, H), new Vector2(0, RIDGE)]);
        for (const [px, angle] of [[-D / 2, -Math.PI / 2], [D / 2, Math.PI / 2]]) {
            add(new ShapeGeometry(gable), endMaterial, px, 0, 0).rotation.y = angle;
        }
        // Toit à deux pans (débord de 0,6 m)
        const run = W / 2 + 0.6, rise = RIDGE - H + 0.1;
        const slope = Math.atan2(rise, run);
        const translucent = new MeshStandardMaterial({ color: 0xcfe0e8, roughness: 0.3, metalness: 0.1 });
        for (const side of [-1, 1]) {
            add(new BoxGeometry(D + 1, 0.15, Math.hypot(run, rise)), roofMaterial, 0, H + rise / 2, side * run / 2).rotation.x = side * slope;
            // Gouttière le long de l'avant-toit, descente au coin avant
            add(new BoxGeometry(D + 1, 0.2, 0.25), trim, 0, H - 0.05, side * (W / 2 + 0.55));
            add(new BoxGeometry(0.15, H, 0.15), trim, -D / 2 + 0.3, H / 2, side * (W / 2 + 0.55));
            // Bandeau éclairant en haut des murs latéraux (plaques translucides)
            add(new BoxGeometry(D - 4, 0.9, 0.05), translucent, 0, H - 1.1, side * (W / 2 + 0.16));
        }
        // Faîtière
        add(new BoxGeometry(D + 1, 0.25, 0.6), trim, 0, RIDGE + 0.1, 0);
        // Façade : linteau au-dessus des portes, poteaux d'angle, rail des portes
        add(new BoxGeometry(0.5, H - 7.2, W), trim, -D / 2, 7.2 + (H - 7.2) / 2, 0);
        for (const side of [-1, 1]) add(new BoxGeometry(0.5, 7.2, 0.4), trim, -D / 2, 3.6, side * (W / 2 - 0.2));
        add(new BoxGeometry(0.3, 0.2, W), trim, -D / 2 - 0.1, 7.15, 0);
        // Portes coulissantes : 6 vantaux de 4,5 m sur 3 rails parallèles ; ouvertes, ils s'empilent aux deux bouts
        // (ouverture de 18 m), fermés ils se suivent sur toute la largeur. Animés par updateHangars
        const panelZ = (i) => -W / 2 + 0.4 + 2.25 + i * 4.53;
        const panels = [0, 1, 2, 3, 4, 5].map((i) => {
            const left = i < 3, track = left ? i : 5 - i;
            const mesh = add(new BoxGeometry(0.2, 7.1, 4.5), doorMaterial, -D / 2 + 0.1 + track * 0.25, 3.55, panelZ(i));
            return { mesh, closedZ: panelZ(i), openZ: panelZ(left ? 0 : 5) };
        });
        // Intérieur sombre, vu par l'ouverture
        // Intérieur : murs sombres, sol blanc (résine époxy, brillante)
        // Intérieur : bardage clair aux murs, plafond, sol blanc ; pas de face côté portes (elle boucherait l'ouverture
        // vue de l'intérieur). Faces de la boîte : +x (fond), -x (portes), +y (plafond), -y (sol), +z, -z
        const innerWall = new MeshStandardMaterial({ map: claddingTexture('#c3c8cd', 4, D), roughness: 0.8, side: BackSide, emissive: 0xfff6e8, emissiveIntensity: 0 });
        const innerEnd = new MeshStandardMaterial({ map: claddingTexture('#c3c8cd', 4, W), roughness: 0.8, side: BackSide, emissive: 0xfff6e8, emissiveIntensity: 0 });
        const innerCeiling = new MeshStandardMaterial({ color: 0xa9adb2, roughness: 0.9, side: BackSide, emissive: 0xfff6e8, emissiveIntensity: 0 });
        const floor = new MeshStandardMaterial({ color: 0xeef0f2, roughness: 0.35, metalness: 0.05, side: BackSide, emissive: 0xfff6e8, emissiveIntensity: 0 });
        const noFace = new MeshBasicMaterial({ visible: false });
        const interior = add(new BoxGeometry(D - 0.8, H - 0.3, W - 0.8), [innerEnd, noFace, innerCeiling, floor, innerWall, innerWall],
            0.2, (H - 0.3) / 2 + 0.05, 0); // sol 5 cm au-dessus du terrain (sinon l'herbe apparaît dedans)
        interior.userData.flat = true; // pas d'ombre portée
        // Plafonniers : 3 rangées de rampes LED sous le toit, allumées quand les portes s'ouvrent
        const ceiling = new MeshStandardMaterial({ color: 0xdddddd, emissive: 0xfff6e8, emissiveIntensity: 0 });
        for (const lz of [-8, 0, 8]) for (const lx of [-9, -3, 3, 9]) add(new BoxGeometry(3, 0.12, 0.35), ceiling, lx, H - 0.45, lz);
        // Porte de service sur le côté
        add(new BoxGeometry(1, 2.1, 0.08), trim, -D / 2 + 4, 1.05, W / 2 + 0.17);
        // Vraie lumière sous le plafond (éclaire l'avion rentré au hangar), allumée avec les plafonniers
        const lamp3d = new PointLight(0xfff3e2, 0, 30, 2);
        lamp3d.position.set(0, H - 1.2, 0);
        hangar.add(lamp3d);
        // Enseigne sur le linteau, logo ESME sur le pignon et sur les murs latéraux, projecteurs (allumés la nuit)
        const signMap = signTexture([{ text: name, bg: '#1c2c3c', fg: '#ffffff', width: 12, size: 64 }], 0.75);
        const signMaterial = new MeshStandardMaterial({ map: signMap, emissiveMap: signMap, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.6 });
        add(new PlaneGeometry(12, 0.75), signMaterial, -D / 2 - 0.27, 7.6, 0).rotation.y = -Math.PI / 2;
        const logo = new MeshStandardMaterial({ map: this._logoTexture(), transparent: true, alphaTest: 0.5, roughness: 0.6 });
        add(new PlaneGeometry(2.3, 2.3), logo, -D / 2 - 0.05, H + 1.15, 0).rotation.y = -Math.PI / 2;
        for (const side of [-1, 1]) add(new PlaneGeometry(5.5, 5.5), logo, 6, 3.8, side * (W / 2 + 0.17)).rotation.y = side > 0 ? 0 : Math.PI;
        const lamp = new MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff1d6, emissiveIntensity: 0 });
        for (const side of [-1, 1]) add(new BoxGeometry(0.5, 0.25, 0.8), lamp, -D / 2 - 0.5, 8.2, side * 8);
        this._glowingMaterials.push(signMaterial, lamp);

        this.group.add(hangar);
        hangar.updateMatrixWorld(true);
        // Obstacles : murs, toit, linteau et vantaux empilés ; la porte ne bloque que fermée (on peut entrer)
        const box = (minX, maxX, minY, maxY, minZ, maxZ) => new Box3(new Vector3(x + minX, minY, z + minZ), new Vector3(x + maxX, maxY, z + maxZ));
        const stack = W / 2 - (-panelZ(0) - 2.25);   // les vantaux empilés occupent 4,9 m de chaque côté
        this.obstacles.push(
            box(D / 2 - 0.2, D / 2 + 0.2, 0, H, -W / 2, W / 2),                      // fond
            box(-D / 2, D / 2, 0, H, W / 2 - 0.2, W / 2 + 0.2),                      // murs latéraux
            box(-D / 2, D / 2, 0, H, -W / 2 - 0.2, -W / 2 + 0.2),
            box(-D / 2 - 0.5, D / 2 + 0.5, H, RIDGE + 0.3, -W / 2 - 0.6, W / 2 + 0.6), // toit
            box(-D / 2 - 0.3, -D / 2 + 0.8, 7.2, H, -W / 2, W / 2),                  // linteau
            box(-D / 2 - 0.1, -D / 2 + 0.8, 0, 7.2, W / 2 - stack, W / 2),           // vantaux empilés
            box(-D / 2 - 0.1, -D / 2 + 0.8, 0, 7.2, -W / 2, -W / 2 + stack),
        );
        const door = box(-D / 2 - 0.1, -D / 2 + 0.8, 0, 7.2, -W / 2, W / 2);
        this.obstacles.push(door);
        this._hangars.push({
            front: new Vector3(x - D / 2, 0, z), panels, open: 0, door, doorBox: door.clone(),
            lights: [ceiling, [innerWall, innerEnd, innerCeiling], floor, lamp3d],
        });
    }

    _logoTexture() {
        const load = () => loadTexture('aerodromes', LOGO, (texture) => {
            texture.colorSpace = SRGBColorSpace;
            texture.anisotropy = 4;
        });
        // (ailleurs : une par aérodrome, comme avant ; partagée, l'ordre de dessin changeait 1 pixel au loin)
        if (!memoryLimited()) return (this._logo ??= load());
        logoTexture ??= load();
        return logoTexture;
    }

    // Portes des hangars : s'ouvrent quand l'avion approche, se referment quand il s'éloigne ; les plafonniers
    // s'allument avec l'ouverture. position : avion du joueur
    updateHangars(delta, position) {
        if (position) {
            const p = this.toLocal(position.x, position.z);
            position = this._eye.set(p.x, position.y - this.elevation, p.z);
        }
        for (const hangar of this._hangars) {
            const near = position && position.distanceTo(hangar.front) < DOOR_TRIGGER;
            const target = near ? 1 : 0;
            if (hangar.open === target) continue;
            hangar.open = Math.min(1, Math.max(0, hangar.open + (near ? 1 : -1) * delta / DOOR_TIME));
            const t = hangar.open * hangar.open * (3 - 2 * hangar.open);   // départ et arrivée en douceur
            for (const panel of hangar.panels) panel.mesh.position.z = MathUtils.lerp(panel.closedZ, panel.openZ, t);
            // La porte ne bloque plus l'avion une fois grande ouverte
            if (hangar.open > 0.95) hangar.door.makeEmpty();
            else hangar.door.copy(hangar.doorBox);
            const [ceiling, walls, floor, lamp] = hangar.lights;
            ceiling.emissiveIntensity = 3 * t;
            for (const wall of walls) wall.emissiveIntensity = 0.05 * t;
            floor.emissiveIntensity = 0.12 * t;
            lamp.intensity = 45 * t;
        }
    }

    // Panneaux du point d'attente, de chaque côté de la bretelle, tournés vers les avions qui viennent du parking :
    // obligatoire (rouge) "36 - 18" (convention OACI : le numéro de gauche est le seuil situé à gauche ; en roulant
    // vers la piste, cap à l'ouest, le seuil 36 est à gauche, au sud), position "A" (noir), information
    // "TORA 1000 m" (longueur de piste utilisable au décollage, jaune). Éclairés la nuit
    _buildSigns() {
        const red = { text: `${this._localRunways[0].name} - ${this._localRunways[1].name}`, bg: '#c8102e', fg: '#ffffff', width: 1.9 };
        const location = { text: 'A', bg: '#111111', fg: YELLOW, width: 0.8, border: true };
        const info = { text: `TORA ${this._lay.runway.length} m`, bg: YELLOW, fg: '#111111', width: 2.6, size: 54 };
        const back = new MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.8 });
        const post = new MeshStandardMaterial({ color: 0x9a9a9a, roughness: 0.5, metalness: 0.4 });
        const place = (panels, z) => {
            const width = panels.reduce((sum, p) => sum + p.width, 0);
            const map = signTexture(panels);
            const face = new MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.6 });
            this._glowingMaterials.push(face);
            // Faces de la boîte (+x, -x, +y, -y, +z, -z) : +x, vers le parking, porte le panneau
            const box = new Mesh(new BoxGeometry(0.25, 0.8, width), [face, back, back, back, back, back]);
            box.position.set(HOLDING_X + 3, 0.9, z);
            this.group.add(box);
            for (const side of [-1, 1]) {
                const leg = new Mesh(new BoxGeometry(0.08, 0.5, 0.08), post);
                leg.position.set(HOLDING_X + 3, 0.25, z + side * (width / 2 - 0.3));
                this.group.add(leg);
            }
        };
        const margin = TAXIWAY.maxZ + 4;
        place([red, location], margin);                // à gauche en roulant vers la piste (au sud)
        place([location, red, info], -margin - 1.4);   // à droite (au nord)
    }

    // Tour ou aérogare (modèle chargé à part, ajouté quand il arrive) : boîte de collision, verres allumés la nuit,
    // feu d'obstacle sur le toit de la tour
    // Suivi par l'écran de chargement (nouvel essai : on recharge et on place le bâtiment s'il manque)
    _loadBuilding(building) {
        track('aerodromes', `${building.model} (${this.aerodrome?.icao ?? this.id})`, () => this._placeBuilding(building)).catch(() => {});
    }

    _placeBuilding({ model, x, z, tower, beacon = [0, 0], night }) {
        return loadBuilding(model).then((source) => {
            const building = source.clone();
            building.position.set(x, 0, z);
            building.rotation.y = BUILDING_ROTATION;
            building.traverse((child) => {
                if (!child.isMesh) return;
                child.castShadow = child.receiveShadow = true;
                if (night && child.material.map) {
                    // Version de nuit de la texture en lumière propre, allumée la nuit (voir setNight)
                    child.material = child.material.clone();
                    child.material.emissiveMap = child.material.map.clone();
                    child.material.emissiveMap.offset.set(...night);
                    child.material.emissive = new Color(0xffffff);
                    child.material.emissiveIntensity = 0.05 + 1.6 * (this._night ?? 0);
                    // Verres semi-transparents dans la texture : le reste de la pièce reste opaque (profondeur écrite)
                    child.material.depthWrite = true;
                    this._glowingMaterials.push(child.material);
                }
                if (!child.material.name.startsWith('Vitrage')) return;
                // Verres : teintés le jour, éclairés de l'intérieur la nuit (propres à cet aérodrome, voir setNight)
                // (sans la texture du modèle, qui les teintait en brun)
                child.material = child.material.clone();
                Object.assign(child.material, { map: null, opacity: 0.65, metalness: 0.4, roughness: 0.1 });
                child.material.color.set(0x5d7a8e);
                child.material.emissive = new Color(0xffe2a8);
                child.material.emissiveIntensity = 0.05 + 1.6 * (this._night ?? 0);
                this._glowingMaterials.push(child.material);
                child.castShadow = false;
            });
            const box = new Box3().setFromObject(building);   // (pas encore rattaché : repère de l'aérodrome)
            // Caméra « tour » : devant la vigie, côté piste (ouest de l'emprise, repère de l'aérodrome), 2 m hors du modèle
            // (pas derrière ses vitres), 4 m sous son sommet (choix du jeu, non relu : hauteur de la vigie)
            if (tower && !this.config.towerView) {
                const p = this.toWorld(box.min.x - 2, z);
                this.towerView = { x: p.x, z: p.z, y: this.elevation + box.max.y - 4 };
            }
            this.group.add(building);
            this.obstacles.push(box);
            this._obstaclesToWorld();
            if (tower) {
                this._beacon.position.set(x + beacon[0], box.max.y + 0.25, z + beacon[1]);
                this._beaconPlaced = true;
            }
        });
    }

    _addObstacle(mesh) {
        mesh.updateMatrixWorld(true);
        this.obstacles.push(new Box3().setFromObject(mesh));
    }

    _buildWindsock() {
        const pole = new Mesh(new CylinderGeometry(0.08, 0.12, 6, 8), new MeshStandardMaterial({ color: 0xdddddd }));
        pole.position.set(255, 3, -300);
        this.group.add(pole);

        // Pivot en haut du mât, la manche pend vers le bas sans vent et s'oriente sous le vent
        const pivot = new Group();
        pivot.position.set(255, 5.9, -300);
        pivot.rotation.y = -WIND_DIRECTION * Math.PI / 180;
        this._sockPivot = pivot;
        this._sock = new Group();
        // Tronc de cône ouvert : large à l'entrée (mât), étroit au bout, axe vers +z (le sud)
        const cone = new CylinderGeometry(0.18, 0.45, 3.5, 12, 1, true);
        cone.translate(0, 1.75, 0);
        cone.rotateX(Math.PI / 2);
        const sock = new Mesh(cone, new MeshStandardMaterial({ map: sockTexture(), side: DoubleSide, roughness: 0.9 }));
        this._sock.add(sock);
        pivot.add(this._sock);
        this.group.add(pivot);
    }

    _buildLights() {
        const positions = [], colors = [], backColors = [];
        const lights = [];     // { x, z, color, kind } : feux surélevés (support, boîtier, verre)
        const rgb = (code) => (code ? LIGHT_COLORS[code] : [0, 0, 0]);
        // plus : couleur vue de +z (avion de la piste locale 0, qui arrive par le sud) ; minus : vue de -z (js/RunwayLights.js)
        const add = (x, z, plus, minus = plus, kind = 'runway') => {
            positions.push(x, LIGHT_HEIGHT + 0.05, z);
            colors.push(...rgb(plus));
            backColors.push(...rgb(minus));
            lights.push({ x, z, color: new Color(...rgb(plus ?? minus)), kind });
        };

        // Balisage de piste (lot 15, js/RunwayLights.js : OACI Annexe 14) : feux de bord blancs, jaunes en fin de piste,
        // rouges avant un seuil décalé ; seuil vert vers l'approche, extrémité rouge vers la piste. Espacement : la carte
        // (LFMA : 60 m, seuils décalés de 232 m et 123 m, AD 2 LFMA.14 et .12), sinon 50 m (terrains inventés).
        // Côté est : pas de feu au milieu des raccordements (bretelle, raquettes de retournement), on y roule
        const onPavement = (x, z) => inside(TAXIWAY, x, z, 2) || this._lay.pads.some((pad) => inside(pad, x, z, 2));
        const lighting = this.config.lighting ?? {};
        const plan = runwayLightPlan({
            x: RUNWAY.x, z: RUNWAY.z, length: this._lay.runway.length, width: RUNWAY.width,
            spacing: lighting.spacing ?? 50, displaced: lighting.displaced ?? {},
            skipEdge: (x, z) => x > RUNWAY.x && onPavement(x, z),
        });
        for (const light of plan) add(light.x, light.z, light.plus, light.minus, light.kind);
        // Taxiway : feux bleus (plus bas), omnidirectionnels
        for (let x = TAXIWAY.minX + 5; x <= TAXIWAY.maxX; x += 10) {
            add(x, TAXIWAY.minZ - 1, 'B', 'B', 'taxi');
            add(x, TAXIWAY.maxZ + 1, 'B', 'B', 'taxi');
        }

        // Halo (la nuit) : points lumineux à la hauteur des verres. Feux bidirectionnels : couleur selon le côté d'où on les
        // regarde (attribut colorMinus, vu de -z du repère de l'aérodrome ; éteint dans un sens : noir, rien d'ajouté)
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
        geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
        geometry.setAttribute('colorMinus', new Float32BufferAttribute(backColors, 3));
        this.lightsMaterial = new PointsMaterial({
            size: 1.5, map: flareTexture(), vertexColors: true, transparent: true,
            depthWrite: false, blending: AdditiveBlending,
        });
        this.lightsMaterial.onBeforeCompile = (shader) => {
            shader.vertexShader = shader.vertexShader
                .replace('#include <common>', '#include <common>\nattribute vec3 colorMinus;')
                .replace('#include <color_vertex>', /* glsl */`#include <color_vertex>
                    {
                        // (axe +z du repère de l'aérodrome, dans le monde ; fondu de ±6° autour de la perpendiculaire)
                        vec3 toEye = normalize(cameraPosition - (modelMatrix * vec4(position, 1.0)).xyz);
                        float side = dot(toEye, normalize(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0)));
                        vColor.rgb = mix(colorMinus, vColor.rgb, smoothstep(-0.1, 0.1, side));
                    }`);
        };
        this.group.add(new Points(geometry, this.lightsMaterial));

        // Feux surélevés (comme les vrais feux de balisage) : embase vissée au sol, tige jaune cassable (un avion qui
        // la heurte la casse sans dommage), boîtier noir, verre bombé coloré. Dessinés en instances : un appel par pièce
        const parts = [
            { geometry: new CylinderGeometry(0.11, 0.13, 0.04, 12), material: new MeshStandardMaterial({ color: 0x5c5f63, roughness: 0.7, metalness: 0.4 }), y: 0.02 },
            { geometry: new CylinderGeometry(0.025, 0.03, 1, 8), material: new MeshStandardMaterial({ color: 0xe0b400, roughness: 0.6 }), stem: true },
            { geometry: new CylinderGeometry(0.075, 0.06, 0.08, 14), material: new MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.5, metalness: 0.3 }), y: LIGHT_HEIGHT - 0.07 },
            { geometry: new SphereGeometry(0.068, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), lens: true, y: LIGHT_HEIGHT - 0.035 },
        ];
        this._lensMaterial = new MeshBasicMaterial({ color: 0xffffff, toneMapped: true });
        const matrix = new Matrix4();
        for (const part of parts) {
            const mesh = new InstancedMesh(part.geometry, part.lens ? this._lensMaterial : part.material, lights.length);
            lights.forEach((light, i) => {
                const top = light.kind === 'taxi' ? LIGHT_HEIGHT - 0.1 : LIGHT_HEIGHT;   // feux de taxiway plus bas
                const drop = LIGHT_HEIGHT - top;
                if (part.stem) matrix.makeScale(1, top - 0.1, 1).setPosition(light.x, (top - 0.1) / 2 + 0.03, light.z);
                else matrix.makeTranslation(light.x, part.y - drop, light.z);
                mesh.setMatrixAt(i, matrix);
                if (part.lens) mesh.setColorAt(i, light.color.clone().lerp(new Color(1, 1, 1), 0.15));
            });
            mesh.castShadow = !part.lens;
            this.group.add(mesh);
        }
    }

    // VOR conventionnel : abri technique blanc, plan réflecteur circulaire (contrepoids) sur pieds, antenne centrale
    // sous radôme conique, couronne d'antennes de mesure et feu d'obstacle rouge au sommet
    _buildVor() {
        const { x, z } = VOR_STATION;   // (repère de l'aérodrome)
        const { ident, frequency } = this.config.vor;
        const vor = new Group();
        vor.position.set(x, 0, z);
        const white = new MeshStandardMaterial({ color: 0xf2f2f0, roughness: 0.7 });
        const metal = new MeshStandardMaterial({ color: 0xb9bec4, roughness: 0.45, metalness: 0.6 });
        const dark = new MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.6 });
        const add = (geometry, material, px, py, pz) => {
            const mesh = new Mesh(geometry, material);
            mesh.position.set(px, py, pz);
            vor.add(mesh);
            return mesh;
        };
        // Abri technique (sous le plan réflecteur), porte et climatiseur
        add(new BoxGeometry(4, 2.6, 4), white, 0, 1.3, 0);
        add(new BoxGeometry(0.05, 2, 0.9), dark, 2.02, 1, 0.8);
        add(new BoxGeometry(0.4, 0.6, 0.8), metal, 2.2, 0.9, -0.8);
        // Plan réflecteur : disque grillagé de 14 m sur pieds, à 3,4 m
        add(new CylinderGeometry(7, 7, 0.12, 40), metal, 0, 3.4, 0);
        for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2;
            add(new CylinderGeometry(0.08, 0.08, 3.4, 6), metal, Math.cos(a) * 5.5, 1.7, Math.sin(a) * 5.5);
        }
        // Couronne d'antennes (petits mâts) au bord du disque
        for (let i = 0; i < 20; i++) {
            const a = (i / 20) * Math.PI * 2;
            add(new CylinderGeometry(0.03, 0.03, 0.8, 5), white, Math.cos(a) * 6.6, 3.85, Math.sin(a) * 6.6);
        }
        // Antenne centrale : socle et radôme conique blanc ("salière")
        add(new CylinderGeometry(0.7, 0.9, 0.9, 20), white, 0, 3.9, 0);
        add(new CylinderGeometry(0.15, 0.75, 1.8, 20), white, 0, 5.25, 0);
        const beacon = add(new SphereGeometry(0.15, 10, 8), new MeshStandardMaterial({ color: 0xff2010, emissive: 0xff2010, emissiveIntensity: 0.5 }), 0, 6.3, 0);
        this._glowingMaterials.push(beacon.material);
        // Panneau d'identification
        const map = signTexture([{ text: `VOR ${ident} ${frequency}`, bg: '#ffffff', fg: '#111111', width: 3.2, size: 44 }], 0.6);
        add(new PlaneGeometry(3.2, 0.6), new MeshStandardMaterial({ map, roughness: 0.7 }), 2.03, 2.1, -0.1).rotation.y = Math.PI / 2;

        this.group.add(vor);
        vor.updateMatrixWorld(true);
        this.obstacles.push(new Box3().setFromObject(vor).expandByScalar(-0.5));
    }
}

// Ensemble des aérodromes : même interface qu'un aérodrome seul. Les questions sur un lieu (surface, zone, relief,
// place de parking…) vont à l'aérodrome qui s'y trouve ; tour de contrôle, ILS, départs et hangar suivent
// l'aérodrome choisi (current, voir setCurrent). Les boîtes de collision sont celles de tous
class AirportNetwork extends EventTarget {
    // create(config) : fabrique d'un terrain (porte-avions de la carte « Mer », voir Carrier.js)
    constructor(configs = Object.values(AIRPORTS), create = (config) => new Airport(config)) {
        super();
        this.list = configs.map(create);
        this.current = this.list[0];
        this.group = new Group();
        this.group.name = 'aerodromes';
    }

    get main() { return this.list[0]; }
    get start() { return this.main.start; }
    get obstacles() { return this.list.flatMap((a) => a.obstacles); }
    get parkedPlanes() { return this.list.flatMap((a) => a.parkedPlanes); }
    get runways() { return this.current.runways; }
    get allRunways() { return this.list.flatMap((a) => a.runways); }
    get runwayLength() { return this.current.runwayLength; }
    get spawns() { return this.current.spawns; }
    get allSpawns() { return this.list.flatMap((a) => a.spawns); }
    get aerodrome() { return this.current.aerodrome; }
    get vor() { return this.current.vor; }
    get vors() { return this.list.map((a) => a.vor); }
    get hangars() { return this.current.hangars; }
    get mapShapes() { return this.list.flatMap((a) => a.mapShapes); }
    get lakes() { return this.list.flatMap((a) => a.lakes); }
    get ndb() { return this.current.ndb; }
    // Toutes les balises NDB (balises de terrain et locators) ; ndbByKhz : la balise sur cette fréquence (kHz entiers),
    // la plus proche de (x, z) si plusieurs, ou null
    get ndbs() { return this.list.flatMap((a) => a.ndbs ?? []); }
    ndbByKhz(khz, x = 0, z = 0) {
        let best = null, bestDistance = Infinity;
        for (const ndb of this.ndbs) {
            if (ndb.khz !== khz) continue;
            const d = Math.hypot(x - ndb.position.x, z - ndb.position.z);
            if (d < bestDistance) [best, bestDistance] = [ndb, d];
        }
        return best;
    }

    // Aérodrome choisi (départs, tour, ILS) ; ses plafonniers seuls sont de vraies lumières
    setCurrent(airport) {
        if (typeof airport === 'string' || typeof airport === 'number') airport = this.byId(airport);
        if (!airport || airport === this.current) return;
        this.current = airport;
        for (const a of this.list) a.setLightsEnabled(a === airport);
        this.dispatchEvent(new Event('change'));
    }

    byId(id) {
        return typeof id === 'number' ? this.list[id] : this.list.find((a) => a.id === id);
    }

    // Aérodrome à cet endroit (dans sa zone aplanie), sinon null
    at(x, z, margin = 0) {
        return this.list.find((a) => a.contains(x, z, margin)) ?? null;
    }

    nearest(x, z) {
        let best = this.list[0], bestDistance = Infinity;
        for (const a of this.list) {
            const d = Math.hypot(x - a.center.x, z - a.center.z);
            if (d < bestDistance) [best, bestDistance] = [a, d];
        }
        return best;
    }

    reliefFactor(x, z) {
        let factor = 1;
        for (const a of this.list) factor = Math.min(factor, a.reliefFactor(x, z));
        return factor;
    }

    dipFactor(x, z) {
        let factor = 1;
        for (const a of this.list) factor = Math.min(factor, a.dipFactor(x, z));
        return factor;
    }

    terrainLimit(x, z) {
        let limit = Infinity;
        for (const a of this.list) limit = Math.min(limit, a.terrainLimit(x, z));
        return limit;
    }

    contains(x, z, margin = 0) { return this.list.some((a) => a.contains(x, z, margin)); }
    // Pont d'un porte-avions en (x, z) : sa hauteur, sinon null (Terrain.platformAt, carte « Mer »)
    platformAt(x, z) {
        for (const a of this.list) {
            const deck = a.platformAt?.(x, z) ?? null;
            if (deck !== null) return deck;
        }
        return null;
    }
    carrierAt(x, z) { return this.list.find((a) => a.isCarrier && a.platformAt(x, z) !== null) ?? null; }
    surfaceAt(x, z) { return this.at(x, z)?.surfaceAt(x, z) ?? 'grass'; }
    zoneAt(x, z) { return this.at(x, z)?.zoneAt(x, z) ?? 'grass'; }
    standAt(x, z) { return this.at(x, z)?.standAt(x, z) ?? null; }
    nearHolding(x, z) { return this.at(x, z)?.nearHolding(x, z) ?? false; }

    // Dans l'axe d'une piste, jusqu'à 3 km de son milieu (pas d'arbres ni de maisons : approche dégagée)
    inCorridor(x, z) {
        for (const rw of this.allRunways) {
            const mx = rw.threshold.x + rw.direction.x * rw.length / 2, mz = rw.threshold.z + rw.direction.z * rw.length / 2;
            const dx = x - mx, dz = z - mz;
            if (Math.abs(dx * rw.left.x + dz * rw.left.z) < 150 && Math.abs(dx * rw.direction.x + dz * rw.direction.z) < 3000) return true;
        }
        return false;
    }

    build(renderer) {
        for (const a of this.list) this.group.add(a.build(renderer));
        // Plafonniers des hangars (vraies lumières) sortis du groupe de leur aérodrome, à la même place dans le monde :
        // un aérodrome caché par setVisibleFrom (vue de l'autre terrain, vol loin de lui) ôtait ses lumières de la scène,
        // et chaque matériau changeait de variante de shader (deux fois plus de programmes compilés, à-coup en vol). Au-delà
        // de la distance de dessin, ce qu'elles éclairent (30 m autour) n'est pas dessiné : même image
        this.group.updateMatrixWorld(true);
        for (const a of this.list) for (const hangar of a._hangars ?? []) this.group.attach(hangar.lights[3]);
        for (const a of this.list) a.setLightsEnabled(a === this.current);
        // Grain d'enrobé : cache vidé une fois les aérodromes construits (~14 Mo d'ImageData gardés jusqu'à la fin de la
        // session avant le 01/12/2026 ; recalculé s'il resservait)
        speckles.clear();
        return this.group;
    }

    // (un aérodrome à la fois, chacun au début d'une image du menu : ~20 ms qui ne se découpent pas, voir FrameBudget)
    async addParkedPlanes(model, wheelHeight, paint) {
        for (const a of this.list) {
            await frameBudget.afterFrame();
            a.addParkedPlanes(model, wheelHeight, paint);
        }
    }
    addFloodlights() { for (const a of this.list) a.addFloodlights(); }
    setNight(night) { for (const a of this.list) a.setNight(night); }

    // Chaque image : aérodromes hors de vue cachés (range : distance de dessin), animations des autres
    update(delta, windStrength, camera, windDirection, pilotEye, range = Infinity) {
        for (const a of this.list) {
            if (a.setVisibleFrom(camera.position, range)) a.update(delta, windStrength, camera, windDirection, pilotEye);
        }
    }

    updateHangars(delta, position) { for (const a of this.list) a.updateHangars(delta, position); }
}

export { Airport, AirportNetwork, AIRPORTS };
