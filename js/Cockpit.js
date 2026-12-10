import {
    BoxGeometry,
    BufferGeometry,
    CanvasTexture,
    CircleGeometry,
    Float32BufferAttribute,
    Color,
    ExtrudeGeometry,
    Path,
    Shape,
    CylinderGeometry,
    DoubleSide,
    Group,
    MathUtils,
    Mesh,
    MeshStandardMaterial,
    PlaneGeometry,
    RepeatWrapping,
    ShaderMaterial,
    SphereGeometry,
    SpotLight,
    SRGBColorSpace,
    TorusGeometry,
    Vector3
} from 'three';
import { track } from './Loading.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { mergeStatic } from './MergeStatic.js';
import { Controls3D } from './Controls3D.js';
import { Panel172, PANEL_LAYOUT, panelPoint, panelLength, PANEL_FACE_Z } from './Panel172.js';
import { PEDESTAL_LAYOUT, Hotspots, drawPedestal, drawFuelSelector } from './PanelControls.js';
import { TANK_CAPACITY, oilPressureNeedle } from './Systems.js';
import { buildCabin, ambient, CABIN_ORIGIN, SUN_VISOR_UP } from './C172Model.js';
import { repairObjectNormals } from './Normals.js';   // (normales nulles : points NaN)

// Cabine de Cessna 172 modélisée ici, vue depuis la place gauche (pilote). Le tableau de bord est dans Panel172.js.
// Repère : origine à hauteur des yeux sur l'axe de l'avion, -z vers l'avant.
const CABIN_LIGHT = new Vector3(0, 0.2, -0.15);   // plafonnier avant (dessous de la console, au milieu ; repère cabine)
const CABIN_LIGHT_INTENSITY = 3.5;   // plafonnier réglé à fond
// Projecteur rouge de la console de plafond (lot 15) : éclaire le tableau et la cabine en rouge la nuit (vision de nuit
// gardée), réglé par le rhéostat des instruments (« non relu » : POH 172P section 7, éclairage de la cabine)
const FLOOD_LIGHT_INTENSITY = 1.6;
const DOME_COLOR = new Color(0xffe6c4), FLOOD_COLOR = new Color(0xff2a10);
const OVERHEAD = { length: 0.26, width: 0.1, depth: 0.018, lampX: 0.07, scale: 0.45 };   // console de plafond (m, avant réduction) ; lampe côté droit
const PEDAL_BRAKE_TRAVEL = 0.035;   // freins (touche B) : les pédales s'enfoncent de 3,5 cm vers l'avant...
const PEDAL_BRAKE_TILT = 0.3;       // ... et leur haut bascule de ~17° (rad)
const EYE = new Vector3(-0.2, 0.03, -0.05); // face à l'horizon artificiel, un peu penché en avant : instruments lisibles, sol visible par-dessus le tableau
// Manches : sortent du tableau par leur passage (course poussé / tiré), le volant tourne
const YOKE_TRAVEL = 0.1;          // m de chaque côté du neutre
const YOKE_TURN = Math.PI / 2;    // 90° de chaque côté
// Buffet avant le décrochage (state.buffet, 0 -> 1, RigidBodyModel) : le manche tremble, au plus ±3 mm et ±0,6° de volant,
// vers 12 Hz (sinusoïdes de fréquences non multiples ; amplitude choisie à l'œil, non sourcée)
const YOKE_BUFFET = { travel: 0.003, turn: 0.01 };
const YOKE_OUT = 0.16;            // longueur de colonne hors du tableau au neutre
// Pupitre central (molette de trim, robinet carburant) et sélecteur de réservoir au plancher : 1 280 px par mètre
const PX_PER_M = 1280;
// Face plane, dans le prolongement du bas du tableau (comme le vrai C172) ; avant, un bloc avançait de 15 cm vers les
// sièges. Haut juste sous le bossage du tableau. Étroit (15 cm) : il passe entre les palonniers (à 20 cm, il les touchait)
const PEDESTAL = { width: 0.15, height: 0.25, x: 0, y: -0.657, z: -0.744 };
// Sélecteur de réservoir : sur un caisson surélevé (~14 cm) au pied du pupitre, comme le vrai C172 ; avant, posé à plat
// au plancher, détaché du pupitre
// Étroit (14 cm) : il passe entre les palonniers de gauche et de droite sans les toucher
const FUEL_PLATE = { width: 0.14, height: 0.156, x: 0, y: -0.76, z: -0.64 };
const CONSOLE_WIDTH = 0.15;   // caisson du sélecteur et bas du pupitre, entre les palonniers
const FLOOR_Y = -0.9;
// Unités aéronautiques : la physique est en mètres et m/s, les instruments en nœuds et en pieds
const KT = 3600 / 1852;   // m/s -> nœuds
const FT = 1 / 0.3048;    // m -> pieds
const PANEL_NIGHT_LIGHT = new Color(0xffbf45); // éclairage ambré des instruments
const WHITE = new Color(0xffffff);

const deg = MathUtils.degToRad;
const RAD_TO_DEG = 180 / Math.PI;

// --- Indicateur VOR dessiné (panneau VOR de la vue extérieure) -------------------------
function polar(cx, cy, r, angle) {
    return [cx + Math.sin(angle) * r, cy - Math.cos(angle) * r];
}

function bezel(ctx, cx, cy, r) {
    const g = ctx.createRadialGradient(cx, cy, r * 0.9, cx, cy, r * 1.12);
    g.addColorStop(0, '#111');
    g.addColorStop(0.5, '#4a4d52');
    g.addColorStop(1, '#1c1d20');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0c0c0d';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
}

function caption(ctx, cx, cy, text, size = 16) {
    ctx.fillStyle = '#d4d6d9';
    ctx.font = `${size}px DejaVu Sans Mono, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, cy);
}

// --- VOR ---------------------------------------------------------------------------

// Indicateur VOR (OBS / CDI) : rose graduée tournée pour afficher la route choisie en haut, aiguille d'écart
// (un point = 2°, butée = 10°), drapeau TO / FROM, drapeau NAV rouge sans signal, bouton OBS, indicatif et DME
function vorIndicator(ctx, cx, cy, r, vor) {
    bezel(ctx, cx, cy, r);
    const course = vor?.course ?? 0;
    // Rose graduée
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = '#e6e6e6';
    ctx.fillStyle = '#e6e6e6';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let d = 0; d < 360; d += 5) {
        const a = deg(d - course);
        const long = d % 10 === 0;
        const [x1, y1] = polar(0, 0, r * 0.97, a), [x2, y2] = polar(0, 0, r * (long ? 0.85 : 0.9), a);
        ctx.lineWidth = long ? 2.5 : 1.5;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        if (d % 30 === 0) {
            const label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[d] ?? String(d / 10);
            ctx.save();
            ctx.rotate(a);
            ctx.font = `bold ${Math.round(r * 0.17)}px DejaVu Sans Mono, monospace`;
            ctx.fillText(label, 0, -r * 0.72);
            ctx.restore();
        }
    }
    ctx.restore();
    // Repères de route : triangle en haut (route), petit en bas (réciproque)
    ctx.fillStyle = '#ffd34d';
    ctx.beginPath();
    ctx.moveTo(cx, cy - r * 0.84);
    ctx.lineTo(cx - r * 0.08, cy - r * 1.0);
    ctx.lineTo(cx + r * 0.08, cy - r * 1.0);
    ctx.fill();
    ctx.fillStyle = '#e6e6e6';
    ctx.fillRect(cx - 2, cy + r * 0.86, 4, r * 0.12);
    // Points de l'échelle d'écart
    const scale = r * 0.13;
    ctx.strokeStyle = '#e6e6e6';
    ctx.lineWidth = 2;
    for (let i = -5; i <= 5; i++) {
        if (i === 0) continue;
        ctx.beginPath();
        ctx.arc(cx + i * scale, cy + r * 0.05, 3.5, 0, Math.PI * 2);
        ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(cx, cy + r * 0.05, r * 0.08, 0, Math.PI * 2);
    ctx.stroke();

    // ILS (vor.ils) : échelle verticale de la pente à droite, un point = 1/4 de la butée
    const ils = Boolean(vor?.ils);
    const gsScale = r * 0.12, gsX = cx + r * 0.62, gsY = cy + r * 0.05;
    if (ils) {
        for (let i = -4; i <= 4; i++) {
            if (i === 0) continue;
            ctx.beginPath();
            ctx.arc(gsX, gsY + i * gsScale, 3.5, 0, Math.PI * 2);
            ctx.stroke();
        }
        ctx.fillRect(gsX - 8, gsY - 1, 16, 2);
    }

    const signal = vor?.available && !vor.overhead;
    if (signal && ils) {
        // Localizer : même aiguille que le VOR ; pente : aiguille horizontale (en haut : la pente est au-dessus)
        const x = cx + vor.localizer * scale * 5;
        ctx.strokeStyle = '#f5f5f5';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(x, cy - r * 0.55);
        ctx.lineTo(x, cy + r * 0.62);
        ctx.stroke();
        if (vor.glide) {
            const y = gsY - vor.glideslope * gsScale * 4;
            ctx.beginPath();
            ctx.moveTo(cx - r * 0.5, y);
            ctx.lineTo(cx + r * 0.5, y);
            ctx.stroke();
        } else {
            // Drapeau GS : pas de pente (passé le seuil)
            ctx.fillStyle = '#c0392b';
            ctx.fillRect(cx - r * 0.2 - 52, cy - r * 0.42 + 26, 40, 22);
            ctx.fillStyle = '#fff';
            ctx.font = 'bold 14px DejaVu Sans Mono, monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('GS', cx - r * 0.2 - 32, cy - r * 0.42 + 38);
        }
    } else if (signal) {
        // Aiguille d'écart de route
        const x = cx + vor.deviation * scale * 5;
        ctx.strokeStyle = '#f5f5f5';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(x, cy - r * 0.55);
        ctx.lineTo(x, cy + r * 0.62);
        ctx.stroke();
        // TO / FROM : triangle blanc vers le haut (TO) ou vers le bas (FROM)
        const fx = cx + r * 0.45, fy = cy - r * 0.32;
        ctx.fillStyle = '#f5f5f5';
        ctx.beginPath();
        if (vor.to) { ctx.moveTo(fx, fy - 12); ctx.lineTo(fx - 13, fy + 8); ctx.lineTo(fx + 13, fy + 8); }
        else { ctx.moveTo(fx, fy + 12); ctx.lineTo(fx - 13, fy - 8); ctx.lineTo(fx + 13, fy - 8); }
        ctx.fill();
        ctx.font = 'bold 11px DejaVu Sans Mono, monospace';
        ctx.fillText(vor.to ? 'TO' : 'FR', fx, fy + (vor.to ? 20 : -20));
    } else {
        // Drapeau NAV : pas de signal (hors de portée, ou à la verticale de la balise)
        ctx.fillStyle = '#c0392b';
        ctx.fillRect(cx + r * 0.2, cy - r * 0.42, 52, 22);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 14px DejaVu Sans Mono, monospace';
        ctx.fillText('NAV', cx + r * 0.2 + 26, cy - r * 0.42 + 12);
    }
    // Route sélectionnée, indicatif, DME
    ctx.fillStyle = '#050505';
    ctx.fillRect(cx - 30, cy - r * 0.42 - 12, 60, 24);
    ctx.fillStyle = '#ffd34d';
    ctx.font = 'bold 18px DejaVu Sans Mono, monospace';
    ctx.fillText(String(Math.round(course)).padStart(3, '0'), cx, cy - r * 0.42);
    if (ils) {
        caption(ctx, cx, cy + r * 0.38, `ILS ${vor.runway ?? ''} ${vor.frequency ?? ''}`, 12);
        caption(ctx, cx + r * 0.25, cy + r * 1.24, signal ? `${(vor.distance / 1852).toFixed(1)} NM` : 'ILS', 13);
    } else {
        caption(ctx, cx, cy + r * 0.38, vor?.ident ? `${vor.ident} ${vor.frequency}` : 'VOR', 12);
        caption(ctx, cx + r * 0.25, cy + r * 1.24, signal ? `DME ${vor.dmeNM.toFixed(1)} NM` : 'VOR', 13);
    }
    // Bouton OBS (moleté) : clic à gauche -1°, à droite +1°, molette ; touches J / K
    const kx = cx - r * 0.97, ky = cy + r, kr = Math.max(14, r * 0.32);
    ctx.fillStyle = '#2b2d31';
    ctx.beginPath();
    ctx.arc(kx, ky, kr, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#8a8e94';
    ctx.lineWidth = 2;
    for (let i = 0; i < 16; i++) {
        const [x1, y1] = polar(kx, ky, kr, i * Math.PI / 8), [x2, y2] = polar(kx, ky, kr - 4, i * Math.PI / 8);
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
    ctx.fillStyle = '#e6e6e6';
    ctx.font = 'bold 13px DejaVu Sans Mono, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('- OBS +', kx, ky);
}

// --- Pluie sur le pare-brise ---------------------------------------------------------

const windshieldShader = {
    vertexShader: /* glsl */`
        varying vec2 vUv;
        void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
    `,
    fragmentShader: /* glsl */`
        uniform float uTime;
        uniform float uIntensity;
        uniform float uSpeed;
        varying vec2 vUv;

        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

        // Une couche de gouttes : une goutte (ou rien) par case, poussée vers le haut par le vent relatif
        float drops(vec2 uv, float scale, float t, float seed) {
            vec2 grid = vec2(scale * 2.4, scale);
            vec2 g = uv * grid;
            float column = floor(g.x);
            g.y -= t * (0.3 + hash(vec2(column, seed)) * 0.7) * (0.05 + uSpeed * 0.12);
            vec2 id = floor(g);
            vec2 f = fract(g) - 0.5;
            vec2 offset = vec2(hash(id + seed), hash(id + seed + 4.1)) - 0.5;
            vec2 d = (f - offset * 0.6) * vec2(1.0, 1.0 / (1.0 + uSpeed * 0.08));
            float size = 0.05 + 0.08 * hash(id + seed + 9.3);
            float l = length(d);
            // Goutte : bord plus marqué que le centre (effet de lentille)
            float body = smoothstep(size, size * 0.6, l);
            float rim = body * smoothstep(size * 0.2, size * 0.9, l);
            return (0.35 * body + 0.65 * rim) * step(0.7, hash(id + seed + 2.7));
        }

        void main() {
            float d = max(drops(vUv, 7.0, uTime, 1.0), drops(vUv, 12.0, uTime * 1.3, 7.0) * 0.7);
            gl_FragColor = vec4(vec3(0.75, 0.8, 0.86), (0.06 + d * 0.3) * uIntensity);
            #include <colorspace_fragment>
        }
    `,
};

// --- Manche (yoke) du Cessna 172 SP -----------------------------------------------------
// Volant en « cornes de bélier » d'après le schéma : cadre en U extrudé et arrondi, deux ouvertures de part et
// d'autre du moyeu, poignées inclinées au bout des cornes. Coordonnées en px du schéma (1 557 px/m), centre du moyeu.
const YOKE_OUTER = [[0, 146], [180, 142], [262, 120], [296, 78], [292, 25], [266, -40], [228, -100], [212, -140], [206, -172],
    [172, -180], [148, -150], [134, -112], [98, -100]];
const YOKE_OPENING = [[92, -78], [128, -78], [148, -44], [176, 14], [200, 56], [192, 74], [92, 74]];

const YOKE_SCALE = 0.75;          // un peu plus petit que sur le schéma (largeur 32 cm, comme le vrai)
// Volants du Cessna 172P de FlightGear (Models/Interior/Yoke/yoke.ac, GPL-2.0 : asset/c172p-LICENCE.txt), convertis
// en GLB : origine au bout de la colonne, sur son axe (repère de la cabine). Remplacent le volant dessiné ci-dessous
// dès qu'ils sont chargés
const YOKE_URL = 'asset/c172p-yoke.glb';

function yokeGeometry() {
    const k = YOKE_SCALE / 1557;
    const shape = new Shape();
    const outline = [...YOKE_OUTER, ...YOKE_OUTER.slice().reverse().map(([x, y]) => [-x, y])];
    outline.forEach(([x, y], i) => (i ? shape.lineTo(x * k, -y * k) : shape.moveTo(x * k, -y * k)));
    for (const side of [-1, 1]) {
        const hole = new Path();
        const points = side > 0 ? YOKE_OPENING : YOKE_OPENING.slice().reverse();
        points.forEach(([x, y], i) => (i ? hole.lineTo(side * x * k, -y * k) : hole.moveTo(side * x * k, -y * k)));
        shape.holes.push(hole);
    }
    const geometry = new ExtrudeGeometry(shape, { depth: 0.026, bevelEnabled: true, bevelThickness: 0.007, bevelSize: 0.007, bevelSegments: 4, curveSegments: 8 });
    geometry.translate(0, 0, -0.013);
    return geometry;
}

// Logo du moyeu (Skyhawk SP)
function yokeLogo() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#1a1a1c';
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#5a5c60';
    ctx.font = 'bold 30px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SKYHAWK', 128, 84);
    ctx.font = 'bold 22px Arial, sans-serif';
    ctx.fillText('SP', 128, 112);
    ctx.fillRect(112, 14, 32, 38);
    ctx.fillStyle = '#1a1a1c';
    ctx.fillRect(118, 20, 8, 26);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return texture;
}

function knurlTexture(light, dark, count = 28) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 8;
    const ctx = canvas.getContext('2d');
    for (let i = 0; i < count; i++) {
        const x = (i / count) * 256, g = ctx.createLinearGradient(x, 0, x + 256 / count, 0);
        g.addColorStop(0, light);
        g.addColorStop(0.5, dark);
        g.addColorStop(1, light);
        ctx.fillStyle = g;
        ctx.fillRect(x, 0, 256 / count, 8);
    }
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.wrapS = texture.wrapT = RepeatWrapping;
    return texture;
}

// --- Cabine ------------------------------------------------------------------------

class Cockpit {
    constructor() {
        this.group = new Group();
        this.eye = EYE.clone();
        this._time = 0;
        this._smooth = { pitch: 0, roll: 0, yaw: 0, rpm: 0, slip: 0, vs: 0, oilTemp: 0 };
        this._night = 0;
        this._gyro = null;
        this.clickables = [];                         // surfaces et boutons cliquables (voir controlAt)
        this._hotspots = {};

        const plastic = new MeshStandardMaterial({ color: 0x3b3f45, roughness: 0.85 });
        const black = new MeshStandardMaterial({ color: 0x111111, roughness: 0.6 });
        const yokeBlack = new MeshStandardMaterial({ color: 0x232326, roughness: 0.38, metalness: 0.15 });

        const add = (mesh, x, y, z) => {
            mesh.position.set(x, y, z);
            this.group.add(mesh);
            return mesh;
        };

        // Tableau de bord, casquette, instruments, radios (Panel172)
        this.panel = new Panel172(this.group);
        this.clickables.push(...this.panel.clickables);
        // Intérieur moulé dans le fuselage de l'avion (garnitures, vitres, sièges, palonniers, moquette) : construit
        // dans le repère avion, ramené au repère de la cabine
        this._interior = buildCabin();
        this._interior.position.copy(CABIN_ORIGIN).negate();
        this.group.add(this._interior);

        // Éclairage de cabine (plafonnier avant) : console au toit, juste derrière le haut du pare-brise, avec un spot
        // tourné vers le tableau, les manches et les sièges avant. Allumé la nuit quand le circuit électrique est alimenté
        // (une vraie lumière : présente seulement la nuit, chaque lumière alourdit le calcul de tous les matériaux)
        this.group.add(this._buildOverheadConsole());
        this._cabinLight = new SpotLight(0xffe6c4, 0, 3, MathUtils.degToRad(75), 0.7, 2);
        this._cabinLight.position.copy(CABIN_LIGHT).add(new Vector3(OVERHEAD.lampX * OVERHEAD.scale, -0.01, 0));
        this._cabinLight.target.position.set(-0.05, -0.4, PANEL_FACE_Z + 0.1);
        this._cabinLight.visible = false;
        this.group.add(this._cabinLight, this._cabinLight.target);

        // Manches : la colonne coulisse dans son passage du tableau (poussé / tiré), le volant tourne
        const yokeShape = yokeGeometry();
        const logo = new MeshStandardMaterial({ map: yokeLogo(), roughness: 0.5 });
        const chromeShaft = new MeshStandardMaterial({ color: 0xb8bbbf, metalness: 0.85, roughness: 0.3 });
        this._yokeClickables = [];
        this.yokesVisible = true;
        this._yokes = PANEL_LAYOUT.yokes.map(({ x, y }, index) => {
            const column = new Group();
            const base = panelPoint(x, y);
            column.position.set(base.x, base.y, PANEL_FACE_Z);
            // Colonne chromée : dépasse de 16 cm au neutre, le reste est caché dans le tableau
            const shaft = new Mesh(new CylinderGeometry(0.012, 0.012, 0.42, 16), chromeShaft);   // diamètre de la colonne du modèle FlightGear
            shaft.rotation.x = Math.PI / 2;
            shaft.position.z = YOKE_OUT - 0.21;
            const wheel = new Group();
            wheel.position.z = YOKE_OUT;
            const frameMesh = new Mesh(yokeShape, yokeBlack);
            // Moyeu : bloc arrondi devant le cadre, logo
            const k = YOKE_SCALE;
            const hub = new Mesh(new RoundedBoxGeometry(0.09, 0.115, 0.05, 4, 0.012), yokeBlack);
            hub.position.set(0, -0.005, 0.012);
            const logoPlate = new Mesh(new CircleGeometry(0.026, 32), logo);
            logoPlate.scale.set(1, 0.55, 1);
            logoPlate.position.set(0, -0.04, 0.0375);
            wheel.add(frameMesh, hub, logoPlate);
            // Poignées au bout des cornes (arrondies, inclinées vers l'extérieur)
            const gripGeometry = new RoundedBoxGeometry(0.032, 0.042, 0.038, 4, 0.01);
            for (const side of [-1, 1]) {
                const grip = new Mesh(gripGeometry, yokeBlack);
                grip.position.set(side * 0.103, 0.097, 0.003);
                grip.rotation.z = -side * 0.42;
                wheel.add(grip);
            }
            // Manche gauche : bouton rouge (déconnexion du pilote automatique) et interrupteur de trim électrique
            if (index === 0) {
                const red = this._apDisconnect(new Vector3(-0.155 * k, 0.178 * k, 0.012), false);
                const rocker = new Mesh(new BoxGeometry(0.01, 0.016, 0.008), new MeshStandardMaterial({ color: 0xbfc1c4, metalness: 0.6, roughness: 0.35 }));
                rocker.position.set(-0.17 * k, 0.155 * k, 0.025);
                rocker.rotation.z = 0.42;
                wheel.add(red, rocker);
            }
            // Clic sur un manche : on le cache (pour voir le bas du tableau), clic sur son passage : il revient
            column.userData.control = 'yokes';
            column.add(shaft, wheel);
            column.traverse((child) => { if (child.isMesh) this._yokeClickables.push(child); });
            this.group.add(column);
            return { column, wheel, z: PANEL_FACE_Z };
        });
        track('instruments', 'Manches (c172p-yoke.glb)', () => this._loadYokes()).catch(() => {});   // suivi par l'écran de chargement

        // Manette des gaz (gros bouton gris moleté) et de mixture (rouge, crantée) : tirées vers le pilote = réduit /
        // appauvri ; une tige les relie au tableau
        const rodMaterial = new MeshStandardMaterial({ color: 0xaaaaaa, metalness: 0.8, roughness: 0.3 });
        const lever = (layout, control, build) => {
            const group = new Group();
            const p = panelPoint(layout.x, layout.y);
            group.position.set(p.x, p.y, PANEL_FACE_Z);
            const rod = new Mesh(new CylinderGeometry(0.005, 0.005, 0.12, 8), rodMaterial);
            rod.rotation.x = Math.PI / 2;
            rod.position.z = -0.06;
            const knob = build();
            for (const child of [rod, knob]) child.userData.control = control;
            knob.traverse((child) => { if (child.isMesh) this.clickables.push(child); });
            group.add(rod, knob);
            group.userData.control = control;
            this.group.add(group);
            // Bague de friction autour du passage
            const ring = new Mesh(new TorusGeometry(panelLength(40), 0.003, 8, 32), black);
            ring.position.set(p.x, p.y, PANEL_FACE_Z + 0.002);
            this.group.add(ring);
            return group;
        };
        this._throttle = lever(PANEL_LAYOUT.throttle, 'throttle', () => {
            const knob = new Group();
            const body = new Mesh(new CylinderGeometry(0.019, 0.019, 0.022, 32), new MeshStandardMaterial({ map: knurlTexture('#c9cbce', '#55575b'), metalness: 0.5, roughness: 0.35 }));
            body.rotation.x = Math.PI / 2;
            body.position.z = 0.011;
            const cap = new Mesh(new CylinderGeometry(0.0165, 0.0165, 0.002, 32), new MeshStandardMaterial({ color: 0x8a8d92, metalness: 0.6, roughness: 0.3 }));
            cap.rotation.x = Math.PI / 2;
            cap.position.z = 0.023;
            knob.add(body, cap);
            return knob;
        });
        this._mixture = lever(PANEL_LAYOUT.mixture, 'mixture', () => {
            const knob = new Group();
            const red = new MeshStandardMaterial({ color: 0xd2321f, roughness: 0.45, flatShading: true });
            const cog = new Mesh(new CylinderGeometry(0.024, 0.024, 0.016, 12), red);
            cog.rotation.x = Math.PI / 2;
            cog.position.z = 0.008;
            const dome = new Mesh(new CylinderGeometry(0.014, 0.016, 0.012, 24), new MeshStandardMaterial({ color: 0x9a9da2, metalness: 0.6, roughness: 0.3 }));
            dome.rotation.x = Math.PI / 2;
            dome.position.z = 0.02;
            knob.add(cog, dome);
            return knob;
        });

        // Frein de parking : poignée sous le tableau, à gauche ; tirée vers le pilote = serré
        this._brakeLever = new Group();
        const bp = panelPoint(PANEL_LAYOUT.brake.x, PANEL_LAYOUT.brake.y);
        this._brakeLever.position.set(bp.x, bp.y, PANEL_FACE_Z);
        const brakeStem = new Mesh(new CylinderGeometry(0.005, 0.005, 0.08, 8), rodMaterial);
        brakeStem.rotation.x = Math.PI / 2;
        brakeStem.position.z = -0.03;
        // Poignée gainée de cuir beige : bien visible dans l'ombre sous le tableau (un peu auto-éclairée de jour)
        const brakeHandle = new Mesh(new RoundedBoxGeometry(0.12, 0.026, 0.02, 3, 0.008),
            ambient(new MeshStandardMaterial({ color: 0xc8aa7c, roughness: 0.65, emissive: 0x4a3c28 })));
        brakeHandle.position.z = 0.012;
        brakeHandle.geometry.translate(0.02, 0, 0);
        this._brakeLever.add(brakeStem, brakeHandle);
        this._brakeLever.userData.control = 'brake';
        this.group.add(this._brakeLever);
        this.clickables.push(brakeHandle, brakeStem);

        // Pupitre central (molette de trim, robinet carburant) et sélecteur de réservoir au plancher
        this._sideMaterials = [];
        const canvasPlane = (spec, name) => {
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(spec.width * PX_PER_M);
            canvas.height = Math.round(spec.height * PX_PER_M);
            const texture = new CanvasTexture(canvas);
            texture.colorSpace = SRGBColorSpace;
            texture.anisotropy = 8;
            const material = new MeshStandardMaterial({ map: texture, emissiveMap: texture, emissive: 0xffffff, emissiveIntensity: 0.4, roughness: 0.6 });
            this._sideMaterials.push(material);
            const mesh = new Mesh(new PlaneGeometry(spec.width, spec.height), material);
            mesh.userData.surface = name;
            this.clickables.push(mesh);
            this._hotspots[name] = new Hotspots();
            return { mesh, ctx: canvas.getContext('2d'), texture };
        };
        // Pupitre : de la largeur de sa plaque, jusqu'au plancher, entre les palonniers
        {
            const top = PEDESTAL.y + PEDESTAL.height / 2;
            add(new Mesh(new BoxGeometry(CONSOLE_WIDTH, top - FLOOR_Y, 0.16), plastic), 0, (top + FLOOR_Y) / 2, PEDESTAL.z - 0.082);
        }
        this._pedestal = canvasPlane(PEDESTAL, 'pedestal');
        add(this._pedestal.mesh, PEDESTAL.x, PEDESTAL.y, PEDESTAL.z);
        this._fuelPlate = canvasPlane(FUEL_PLATE, 'fuel');
        this._fuelPlate.mesh.rotation.x = -Math.PI / 2;
        add(this._fuelPlate.mesh, FUEL_PLATE.x, FUEL_PLATE.y, FUEL_PLATE.z);
        // Caisson sous la plaque : du pied du pupitre jusqu'un peu au-delà de la plaque, côté sièges
        {
            const back = PEDESTAL.z - 0.004, front = FUEL_PLATE.z + FUEL_PLATE.height / 2 + 0.02, top = FUEL_PLATE.y - 0.002;
            add(new Mesh(new BoxGeometry(CONSOLE_WIDTH, top - FLOOR_Y, front - back), plastic), 0, (top + FLOOR_Y) / 2, (back + front) / 2);
        }

        // Commandes en 3D du sous-panneau, du pupitre et du plancher
        const pixel = (spec, cx, cy) => new Vector3(spec.x - spec.width / 2 + cx / PX_PER_M, spec.y + spec.height / 2 - cy / PX_PER_M, spec.z);
        this._controls3D = new Controls3D(this.group, {
            panelPoint,
            px: panelLength,
            layout: PANEL_LAYOUT,
            pedestalPoint: (cx, cy) => pixel(PEDESTAL, cx, cy),
            // (cx null : milieu de la plaque)
            floorPoint: (cx, cy) => new Vector3(cx === null ? FUEL_PLATE.x : FUEL_PLATE.x - FUEL_PLATE.width / 2 + cx / PX_PER_M, FUEL_PLATE.y,
                FUEL_PLATE.z - FUEL_PLATE.height / 2 + cy / PX_PER_M),
            pedestalLayout: PEDESTAL_LAYOUT,
        });
        this._controls3D.finalize();
        repairObjectNormals(this.group);   // (extrusions à coins arrondis : quelques sommets à normale nulle)
        this.clickables.push(...this._controls3D.clickables);
        this._baseClickables = this.clickables;
        this.clickables = [...this._baseClickables, ...this._yokeClickables];

        // Pare-brise : film d'eau et gouttes en cas de pluie
        const start = new Vector3(0, -0.4, -1.0), end = new Vector3(0, 0.14, -0.54);
        this.windshieldMaterial = new ShaderMaterial({
            uniforms: { uTime: { value: 0 }, uIntensity: { value: 0 }, uSpeed: { value: 0 } },
            vertexShader: windshieldShader.vertexShader,
            fragmentShader: windshieldShader.fragmentShader,
            transparent: true,
            depthWrite: false,
            side: DoubleSide,
        });
        this._windshield = new Mesh(new PlaneGeometry(0.95, start.distanceTo(end)), this.windshieldMaterial);
        this._windshield.position.copy(start).add(end).multiplyScalar(0.5);
        this._windshield.rotation.x = Math.atan2(end.z - start.z, end.y - start.y);
        this._windshield.visible = false;
        this._windshield.renderOrder = 3;
        this.group.add(this._windshield);
        this._windshield.userData.cabinOnly = true;   // pluie vue de l'intérieur seulement

        this.group.traverse((child) => {
            if (child.parent === this._interior || this._interior.getObjectById(child.id)) return;   // l'intérieur garde ses ombres
            child.castShadow = false;
            child.receiveShadow = true;
        });
        // Pièces fixes fusionnées par matériau (même image, bien moins d'appels de dessin) ; restent à part ce qui
        // bouge ou se clique : manches, gaz, mixture, frein, commandes 3D, instruments, pare-brise, surfaces cliquables
        const dynamic = new Set([this._throttle, this._mixture, this._brakeLever, this._windshield, ...this._interior.userData.pedals,
            ...this._yokes.map((yoke) => yoke.column), ...(this._controls3D._roots ?? []), ...this.panel.dynamic, ...this.clickables, this._domeBezel]);
        // Instruments : aiguilles, roses et maquettes bougent ; leurs boîtiers (enfants fixes) restent groupés
        const moving = new Set([...this.clickables, ...this._yokeClickables]);
        mergeStatic(this.group, (node) => dynamic.has(node) || moving.has(node) || node.renderOrder > 0 || this._isInstrument(node));
        // Puis, instrument par instrument, ses pièces fixes (collerette, vis, cadrans fixes) : 62 pièces, ~46 appels de
        // dessin en moins. Restent à part tout objet que Panel172 tient dans this.panel._p (aiguilles, cartes, drapeaux,
        // voyants, touches… : bougent, s'allument ou se cachent), les boutons rotatifs, et les autres boîtiers
        const roots = new Set(Object.values(this.panel._p).map((part) => part?.root ?? part?.inst?.root).filter(Boolean));
        const animated = new Set([...this.panel._spin.values()].map((knob) => knob.obj));
        const collect = (value, depth) => {
            if (!value || depth > 3) return;
            if (value.isObject3D) { if (!roots.has(value)) animated.add(value); return; }
            if (value instanceof Map) { for (const v of value.values()) collect(v, depth + 1); return; }
            if (typeof value === 'object') for (const [key, v] of Object.entries(value)) if (key !== 'root') collect(v, depth + 1);
        };
        collect(this.panel._p, 0);
        for (const root of roots) {
            mergeStatic(root, (node) => dynamic.has(node) || moving.has(node) || node.renderOrder > 0 || animated.has(node)
                || (node !== root && roots.has(node)));
        }
    }

    // Boîtier d'instrument (groupe à part : ses aiguilles et cartes bougent)
    _isInstrument(node) {
        return Object.values(this.panel._p).some((part) => part?.root === node || part?.inst?.root === node);
    }

    // Garnitures intérieures (envers de la carrosserie de l'avion chargé : voir C172Model.buildCabinShell)
    // Pièces de la cabine ramenées dans la carrosserie, sur les côtés : la casquette, le tableau et son dos, plus larges
    // que l'habitacle là où il se resserre (haut des portes, pied du pare-brise), traversaient les flancs et se
    // voyaient de l'extérieur en bandes noires. Largeur intérieure : relevée sur la peau du modèle (grille de 3 cm en
    // hauteur et en longueur) ; tout sommet plus à l'extérieur, moins 1,5 cm, y est ramené
    fitInsideHull(model) {
        const skinNames = ['fuselage', 'leftdoor', 'rightdoor', 'windowframeleftext', 'windowframerightext', 'baggagedoorexterior', 'fuselage_cowling_top'];
        const reference = model.getObjectByName('fuselage');
        if (!reference) return;
        model.updateWorldMatrix(true, true);
        this.group.updateWorldMatrix(true, true);
        const toHull = reference.matrixWorld.clone().invert();
        const CELL = 0.03, MARGIN = 0.015;
        // Clé numérique d'une case (y, z en cases, |y|, |z| < 2000) : plus rapide qu'une chaîne pour des dizaines de
        // milliers de sommets
        const cellIndex = (cy, cz) => (cy + 2048) * 4096 + cz + 2048;
        const cellKey = (y, z) => cellIndex(Math.round(y / CELL), Math.round(z / CELL));
        const half = new Map();
        const v = new Vector3();
        for (const name of skinNames) {
            const mesh = model.getObjectByName(name);
            if (!mesh?.isMesh) continue;
            const toReference = toHull.clone().multiply(mesh.matrixWorld), p = mesh.geometry.attributes.position;
            for (let i = 0; i < p.count; i++) {
                v.fromBufferAttribute(p, i).applyMatrix4(toReference);
                if (Math.abs(v.x) > 0.62) continue;   // aile (dans la même pièce que le fuselage)
                const key = cellKey(v.y, v.z);
                half.set(key, Math.max(half.get(key) ?? 0, Math.abs(v.x)));
            }
        }
        // Largeur en (y, z) : la case, sinon la plus proche autour (trous des fenêtres) ; null hors de la carrosserie.
        // Ne dépend que de la case : calculée une fois par case (gardée dans limits)
        const limits = new Map();
        const limitAt = (y, z) => {
            const cy = Math.round(y / CELL), cz = Math.round(z / CELL), key = cellIndex(cy, cz);
            if (limits.has(key)) return limits.get(key);
            let limit = null;
            for (let r = 0; r <= 4 && limit === null; r++) {
                let best = null;
                for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) {
                    if (Math.max(Math.abs(dy), Math.abs(dz)) !== r) continue;
                    const w = half.get(cellIndex(cy + dy, cz + dz));
                    if (w !== undefined) best = best === null ? w : Math.min(best, w);
                }
                if (best !== null) limit = best - MARGIN;
            }
            limits.set(key, limit);
            return limit;
        };
        // Géométries de l'avion (l'envers de la carrosserie les partage) et déjà ramenées : on n'y touche pas
        const done = new Set();
        model.traverse((child) => { if (child.isMesh) done.add(child.geometry); });
        this.group.traverse((child) => {
            if (!child.isMesh || child.isInstancedMesh || child.userData.cabinOnly) return;
            if (done.has(child.geometry)) return;
            done.add(child.geometry);
            const position = child.geometry.attributes.position;
            if (!position) return;
            const toReference = toHull.clone().multiply(child.matrixWorld), back = toReference.clone().invert();
            let changed = false;
            for (let i = 0; i < position.count; i++) {
                v.fromBufferAttribute(position, i).applyMatrix4(toReference);
                const limit = limitAt(v.y, v.z);
                if (limit === null || Math.abs(v.x) <= limit) continue;
                v.x = Math.sign(v.x) * limit;
                v.applyMatrix4(back);
                position.setXYZ(i, v.x, v.y, v.z);
                changed = true;
            }
            if (changed) {
                position.needsUpdate = true;
                child.geometry.computeBoundingBox();
                child.geometry.computeBoundingSphere();
            }
        });
    }

    addCabinShell(shell) {
        shell.position.copy(this._interior.position);
        this.group.add(shell);
        // Pare-soleil : charnières cliquables (voir toggleVisor)
        this._visors = [];
        shell.traverse((node) => {
            if (!node.userData.control?.startsWith('visor:')) return;
            this._visors[+node.userData.control.split(':')[1]] = { hinge: node, down: false };
            node.traverse((child) => { if (child.isMesh) this._baseClickables.push(child); });
        });
        this.setYokesVisible(this.yokesVisible);   // liste des surfaces cliquables refaite avec les pare-soleil
    }

    // Pare-soleil i : rabattu / relevé (pivote en douceur, voir update)
    toggleVisor(i) {
        const visor = this._visors?.[i];
        if (visor) visor.down = !visor.down;
    }

    // Film d'eau et gouttes posés sur la vraie vitre du pare-brise (pièce « glas » du modèle, la partie devant le pilote ;
    // le reste est la lunette arrière). Avant : un rectangle plat placé à l'estime, qui ne suivait pas le pare-brise
    setWindshieldGlass(model) {
        const glass = model.getObjectByName('glas');
        if (!glass?.isMesh) return;
        model.updateMatrixWorld(true);
        const toCabin = model.matrixWorld.clone().invert().multiply(glass.matrixWorld);
        const source = glass.geometry.index ? glass.geometry.toNonIndexed() : glass.geometry;
        const p = source.attributes.position;
        // Œil du pilote (repère avion) : chaque sommet est avancé de 6 mm vers lui (gouttes devant le verre, sans scintiller)
        const eye = this.eye.clone().sub(this._interior.position);
        const positions = [];
        const a = new Vector3(), b = new Vector3(), c = new Vector3();
        for (let i = 0; i < p.count; i += 3) {
            a.fromBufferAttribute(p, i).applyMatrix4(toCabin);
            b.fromBufferAttribute(p, i + 1).applyMatrix4(toCabin);
            c.fromBufferAttribute(p, i + 2).applyMatrix4(toCabin);
            if ((a.z + b.z + c.z) / 3 > eye.z) continue;   // derrière le pilote : lunette arrière
            for (const v of [a, b, c]) {
                const toEye = eye.clone().sub(v).normalize().multiplyScalar(0.006);
                positions.push(v.x + toEye.x, v.y + toEye.y, v.z + toEye.z);
            }
        }
        if (!positions.length) return;
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
        geometry.computeBoundingBox();
        // Coordonnées de texture des gouttes : largeur et hauteur du pare-brise (0 -> 1), comme sur l'ancien rectangle
        const { min, max } = geometry.boundingBox;
        const uv = [];
        for (let i = 0; i < positions.length; i += 3) {
            uv.push((positions[i] - min.x) / (max.x - min.x), (positions[i + 1] - min.y) / (max.y - min.y));
        }
        geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
        this._windshield.geometry.dispose();
        this._windshield.geometry = geometry;
        this._windshield.position.copy(this._interior.position);
        this._windshield.rotation.set(0, 0, 0);
    }

    // Bouton rouge de déconnexion du pilote automatique (commande 'kap:disc', gagne sur 'yokes' dans controlAt : il est
    // porté par le bouton lui-même, plus près que la colonne) ; facing : axe du bouton vers le pilote (sinon vertical,
    // comme sur le volant dessiné)
    _apDisconnect(position, facing) {
        const red = new Mesh(new CylinderGeometry(0.0045, 0.0045, 0.006, 16), new MeshStandardMaterial({ color: 0xd8241b, roughness: 0.4 }));
        red.position.copy(position);
        if (facing) red.rotation.x = Math.PI / 2;
        red.userData.control = 'kap:disc';
        return red;
    }

    // Volants modélisés (FlightGear) à la place des volants dessinés : même axe, même bout de colonne
    async _loadYokes() {
        const gltf = await new GLTFLoader().loadAsync(YOKE_URL);
        const models = ['LeftYoke', 'RightYoke'].map((name) => gltf.scene.getObjectByName(name));
        if (models.some((model) => !model?.isMesh)) return;
        for (const model of models) {
            model.geometry = toCreasedNormals(model.geometry, MathUtils.degToRad(30));   // arêtes vives, surfaces lisses
            repairObjectNormals(model);
            model.material.map.anisotropy = 8;
        }
        this._yokes.forEach((yoke, index) => {
            yoke.wheel.clear();
            const model = models[index].clone();
            model.position.set(0, 0, 0);
            yoke.wheel.add(model);
        });
        // Bouton rouge A/P DISC (KAP 140 Pilot's Guide : déconnexion du pilote automatique et du trim) : sur le haut de
        // la corne gauche du manche gauche, face au pilote (corne du modèle : x -0,11 à -0,08 m, y 0,071 à 0,081 m, face
        // avant z 0,042 m)
        this._yokes[0].wheel.add(this._apDisconnect(new Vector3(-0.095, 0.076, 0.044), true));
        this._yokeClickables = [];
        for (const yoke of this._yokes) yoke.column.traverse((child) => { if (child.isMesh) this._yokeClickables.push(child); });
        this._applyYokes();
    }

    // Manches visibles ou cachés (pour voir et toucher le bas du tableau, comme dans les simulateurs du commerce)
    setYokesVisible(visible) {
        this.yokesVisible = visible;
        this._applyYokes();
    }

    // Caméras rapprochées sur le tableau : manches cachés le temps de la vue, sans changer le choix du joueur
    setYokesHiddenByView(hidden) {
        this._yokesHiddenByView = hidden;
        this._applyYokes();
    }

    _applyYokes() {
        const visible = this.yokesVisible && !this._yokesHiddenByView;
        for (const yoke of this._yokes) yoke.column.visible = visible;
        this.clickables = visible ? [...this._baseClickables, ...this._yokeClickables] : this._baseClickables;
    }

    // exterior : vue extérieure (on voit l'intérieur à travers les vitres du modèle)
    setExterior(exterior) {
        this._exterior = exterior;
        this.group.traverse((child) => {
            if (child.userData.cabinOnly) child.visible = !exterior;
        });
        if (!exterior) this._windshield.visible = this.windshieldMaterial.uniforms.uIntensity.value > 0;
    }

    // Console de plafond (comme celle des Cessna) : platine ovale grise, aérateur orientable à gauche (bague, rotule,
    // buse), lampe à droite (bague crantée, verre), deux petites molettes au milieu. Face vers le bas, sous le toit
    _buildOverheadConsole() {
        const { length, width, depth, lampX, scale } = OVERHEAD;
        const group = new Group();
        group.position.set(0, CABIN_LIGHT.y + depth * scale, CABIN_LIGHT.z);   // dessus de la platine contre le toit
        group.scale.setScalar(scale);
        // Lumière ambiante de la cabine (comme les garnitures) : gris clair de jour sous le toit, éteinte la nuit
        const plastic = ambient(new MeshStandardMaterial({ color: 0xc3c6c9, roughness: 0.55, emissive: 0x55585b }));
        const dark = new MeshStandardMaterial({ color: 0x2b2c2e, roughness: 0.6 });
        const add = (geometry, material, x, y, z) => {
            const mesh = new Mesh(geometry, material);
            mesh.position.set(x, y, z);
            group.add(mesh);
            return mesh;
        };
        // Platine : rectangle à bouts en demi-cercle, bords arrondis, épaisseur vers le bas
        const r = width / 2, half = length / 2 - r;
        const outline = new Shape();
        outline.absarc(half, 0, r, -Math.PI / 2, Math.PI / 2, false);
        outline.absarc(-half, 0, r, Math.PI / 2, Math.PI * 1.5, false);
        const plate = new ExtrudeGeometry(outline, { depth: depth - 0.004, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 3, curveSegments: 24 });
        plate.rotateX(Math.PI / 2);   // contour dans le plan horizontal, épaisseur vers le bas
        add(plate, plastic, 0, 0, 0);
        const bottom = -depth - 0.002;   // face visible (dessous)
        // Lampe : bague crantée (on la tourne pour régler le plafonnier : commande cliquable), verre en retrait
        const lamp = new Group();
        lamp.position.set(lampX, bottom, 0);
        lamp.userData.control = 'domeLight';
        group.add(lamp);
        const bezel = new Group();
        lamp.add(bezel);
        const part = (parent, geometry, material, x, y, z) => {
            const mesh = new Mesh(geometry, material);
            mesh.position.set(x, y, z);
            parent.add(mesh);
            this.clickables.push(mesh);
            return mesh;
        };
        part(bezel, new CylinderGeometry(0.034, 0.034, 0.012, 32), plastic, 0, -0.006, 0);
        for (let k = 0; k < 30; k++) {
            const a = (k / 30) * Math.PI * 2;
            part(bezel, new BoxGeometry(0.004, 0.012, 0.004), plastic, Math.cos(a) * 0.035, -0.006, Math.sin(a) * 0.035);
        }
        this._domeBezel = bezel;
        this._cabinLens = new MeshStandardMaterial({ color: 0xe8e4da, roughness: 0.25, emissive: 0xffe6c4, emissiveIntensity: 0 });
        part(lamp, new CylinderGeometry(0.025, 0.025, 0.004, 28), this._cabinLens, 0, -0.011, 0);
        // Aérateur : bague, rotule, buse sombre un peu inclinée vers le pilote
        add(new CylinderGeometry(0.033, 0.033, 0.008, 28), plastic, -lampX, bottom - 0.004, 0);
        add(new SphereGeometry(0.025, 24, 16), plastic, -lampX, bottom - 0.004, 0);
        const nozzle = add(new CylinderGeometry(0.012, 0.013, 0.024, 20), dark, -lampX, bottom - 0.026, 0.003);
        nozzle.rotation.x = 0.25;
        add(new CylinderGeometry(0.008, 0.008, 0.002, 16), new MeshStandardMaterial({ color: 0x0c0c0d, roughness: 0.9 }), -lampX, bottom - 0.039, 0.006);
        // Molettes : une carrée, une crantée, enfoncées dans leur logement
        for (const [z, sides] of [[-0.02, 4], [0.02, 10]]) {
            add(new CylinderGeometry(0.009, 0.009, 0.004, 16), dark, 0, bottom - 0.001, z);
            const knob = add(new CylinderGeometry(0.0065, 0.0065, 0.008, sides), plastic, 0, bottom - 0.005, z);
            knob.rotation.y = Math.PI / sides;
        }
        return group;
    }

    // night : 0 = jour, 0,5 = tempête, 1 = nuit
    // Plafonnier (précompilation des shaders de nuit, voir simulator.js)
    get cabinLight() {
        return this._cabinLight;
    }

    setNight(night) {
        this._night = night;
    }

    // Commande sous un point touché par un rayon (intersection three.js avec this.clickables) :
    // { id, side (-1 gauche / 1 droite), vertical (-1 haut / 1 bas) } ou null
    controlAt(hit) {
        // Pièce 3D : la commande est portée par la pièce ou un de ses parents ; côté cliqué par rapport à son centre
        let root = hit.object;
        while (root && !root.userData.control && root !== this.group) root = root.parent;
        if (root?.userData.control) {
            const point = this.group.worldToLocal(hit.point.clone());
            const center = this.group.worldToLocal(root.getWorldPosition(new Vector3()));
            return { id: root.userData.control, side: point.x < center.x ? -1 : 1, vertical: point.y > center.y ? -1 : 1 };
        }
        const surface = hit.object.userData.surface;
        if (!surface || !hit.uv) return null;
        const canvas = this[surface === 'pedestal' ? '_pedestal' : '_fuelPlate'].ctx.canvas;
        return this._hotspots[surface].at(hit.uv.x * canvas.width, (1 - hit.uv.y) * canvas.height);
    }

    // Pupitre et sélecteur de réservoir : redessinés (et renvoyés à la carte graphique) seulement quand ce
    // qu'ils affichent change (trim, robinet, réservoir)
    _drawPedestal(state) {
        const trim = { deg: state.trim, min: state.trimLimits[0], max: state.trimLimits[1], takeoff: state.takeoffTrim };
        const p = this._pedestal, f = this._fuelPlate, sys = state.systems;
        // (position du trim : bille 3D, voir Controls3D ; la plaque n'est plus redessinée à chaque cran)
        const pedestalKey = `${trim.min}|${trim.max}|${trim.takeoff}|${sys.fuelShutoff}`;
        if (pedestalKey !== this._pedestalKey) {
            this._pedestalKey = pedestalKey;
            this._hotspots.pedestal.clear();
            drawPedestal(p.ctx, this._hotspots.pedestal, p.ctx.canvas.width, p.ctx.canvas.height, sys, trim);
            p.texture.needsUpdate = true;
        }
        if (sys.fuelSelector !== this._fuelKey) {
            this._fuelKey = sys.fuelSelector;
            this._hotspots.fuel.clear();
            drawFuelSelector(f.ctx, this._hotspots.fuel, f.ctx.canvas.width, f.ctx.canvas.height, sys);
            f.texture.needsUpdate = true;
        }
    }

    setRain(intensity) {
        this.windshieldMaterial.uniforms.uIntensity.value = intensity;
        this._windshield.visible = intensity > 0 && !this._exterior;
    }

    // state : valeurs de PlaneControls, des systèmes et des radios (voir simulator.js)
    update(delta, state) {
        this._time += delta;
        const s = this._smooth, sys = state.systems;
        const k = 1 - Math.exp(-10 * delta);
        s.pitch += (state.inputs.pitch - s.pitch) * k;
        s.roll += (state.inputs.roll - s.roll) * k;
        s.yaw += (state.inputs.yaw - s.yaw) * k;
        s.rpm += ((state.crashed ? 0 : sys.rpm) - s.rpm) * (1 - Math.exp(-6 * delta));
        // Bille : poussée à l'opposé de l'accélération latérale (palonnier à gauche en palier : l'avion est poussé à
        // gauche, la bille part à droite) ; centrée en virage coordonné. Butée vers 0,3 g
        const ball = MathUtils.clamp(-(state.sideAcceleration ?? 0) / 9.81 * 3.3, -1, 1);
        s.slip += (ball - s.slip) * (1 - Math.exp(-4 * delta));
        s.vs += (state.verticalSpeed - s.vs) * (1 - Math.exp(-2 * delta));   // variomètre : un peu de retard
        // Température d'huile (cadran 75-150-245 °F : 190 °F par cadran entier au-dessus de 150 °F) : plus haute sans huile
        // (Systems.oilOverheatF, panne oilPressure ; 0 sans panne)
        s.oilTemp += ((sys.running ? 0.62 + (sys.oilOverheatF ?? 0) / 190 : 0) - s.oilTemp) * (1 - Math.exp(-delta / 90));

        // Palonniers : avancent / reculent avec la direction. Freins (touche B seule : le frein de parc, lui, se serre
        // à la poignée du tableau et ne bouge pas les pédales) : les quatre pédales, ensemble, s'enfoncent vers l'avant et
        // leur haut bascule, poussé par la pointe des pieds
        s.brake = (s.brake ?? 0) + ((state.inputs.toeBrake ?? 0) - (s.brake ?? 0)) * (1 - Math.exp(-12 * delta));
        for (const pedal of this._interior.userData.pedals) {
            pedal.position.z = pedal.userData.z + pedal.userData.side * s.yaw * 0.05 - PEDAL_BRAKE_TRAVEL * s.brake;
            pedal.userData.plate.rotation.x = -0.9 - PEDAL_BRAKE_TILT * s.brake;
        }
        const buffet = Math.max(0, Math.min(1, state.buffet ?? 0)), t = this._time;
        const shakeTravel = buffet * YOKE_BUFFET.travel * (Math.sin(t * 75.4) + 0.5 * Math.sin(t * 53.1 + 1.3)) / 1.5;
        const shakeTurn = buffet * YOKE_BUFFET.turn * Math.sin(t * 81.7 + 0.4);
        for (const yoke of this._yokes) {
            yoke.column.position.z = yoke.z + s.pitch * YOKE_TRAVEL + shakeTravel;   // tiré vers le pilote pour cabrer
            yoke.wheel.rotation.z = s.roll * YOKE_TURN + shakeTurn;                  // volant tourné jusqu'à 90°
        }
        this._throttle.position.z = PANEL_FACE_Z + 0.004 + (1 - state.throttle) * 0.08;
        this._mixture.position.z = PANEL_FACE_Z + 0.004 + (1 - sys.mixture) * 0.08;
        this._controls3D.update({ systems: sys, flapLevel: state.flapLevel, flaps: state.flaps, trim: state.trim, trimLimits: state.trimLimits }, k);
        // Frein de parking : poignée tirée quand il est serré
        this._brakeLever.position.z += ((state.parkingBrake ? 0.05 : 0) + PANEL_FACE_Z - this._brakeLever.position.z) * k;
        for (const { hinge, down } of this._visors ?? []) {
            hinge.rotation.x += ((down ? hinge.userData.downAngle : SUN_VISOR_UP) - hinge.rotation.x) * (1 - Math.exp(-6 * delta));
        }
        // Éclairage des instruments : rhéostat, alimentation électrique ; ambré la nuit
        const intensity = 0.12 + (0.38 + 0.4 * this._night) * sys.panelLighting;
        const emissive = WHITE.clone().lerp(PANEL_NIGHT_LIGHT, Math.min(1, this._night * 2));
        this.panel.setLighting(emissive, intensity, this._night);
        for (const material of this._sideMaterials) material.emissiveIntensity = intensity;
        // Plafonnier avant : réglé à la lampe (bague tournée avec le réglage), circuit alimenté. La lumière elle-même
        // n'existe que quand il fait sombre (de jour, elle n'éclairerait rien de visible et coûterait à chaque image)
        const dome = sys.domeLighting ?? 0;
        const flood = this._night > 0.3 ? (sys.panelLighting ?? 0) : 0;
        const cabinLit = (dome > 0 || flood > 0) && this._night > 0.3;
        // (présente dès qu'il fait sombre, allumée ou non : nombre de lumières constant, pas de recompilation des
        // shaders de toute la scène à chaque tour de la bague)
        this._cabinLight.visible = this._night > 0.3;
        this._cabinLight.intensity = cabinLit ? CABIN_LIGHT_INTENSITY * dome + FLOOD_LIGHT_INTENSITY * flood : 0;
        // (une seule lumière pour le plafonnier blanc et le projecteur rouge : couleur mêlée selon leurs intensités)
        if (cabinLit) this._cabinLight.color.copy(DOME_COLOR).lerp(FLOOD_COLOR, FLOOD_LIGHT_INTENSITY * flood / (CABIN_LIGHT_INTENSITY * dome + FLOOD_LIGHT_INTENSITY * flood));
        this._domeBezel.rotation.y += (-(sys.domeLight ?? 0) * Math.PI * 1.5 - this._domeBezel.rotation.y) * k;
        // Verre : allumé (selon le réglage), ou translucide de jour (éclairé par la cabine), sombre la nuit lampe éteinte
        this._cabinLens.emissiveIntensity = dome > 0 ? 0.6 + 1.4 * dome : this._night < 0.3 ? 0.4 : 0;

        const u = this.windshieldMaterial.uniforms;
        u.uTime.value = this._time;
        u.uSpeed.value = state.trueSpeed ?? state.speed;   // (vitesse vraie : l'anémomètre peut être en panne, lot 11)

        // Gyroscopes entraînés par la dépression (pompe du moteur) : toupies de Gyros.js (state.gyros, lot 11) ; dépression
        // bonne et toupies lancées, attitude vraie (même calcul qu'avant le lot 11) ; sans dépression, elles ralentissent et
        // dérivent (avant le lot 11 : figées d'un coup). Sans toupies données (rejeu) : figés sans dépression, comme avant
        const gyros = state.gyros;
        if (gyros && !gyros.healthy) {
            const g = gyros.indicate(state.roll * RAD_TO_DEG, state.pitchDeg, state.heading);
            this._gyro = { roll: g.roll / RAD_TO_DEG, pitch: g.pitch + state.avionics.aiOffset * 0.8, heading: g.heading };
        } else if (sys.vacuum || !this._gyro) this._gyro = { roll: state.roll, pitch: state.pitchDeg + state.avionics.aiOffset * 0.8, heading: state.heading };
        const powered = sys.gaugesPowered;
        // (ampèremètre : charge de la batterie, ou décharge égale à la charge du réseau, Systems.amps)
        const amp = sys.ammeterNeedle ?? 0.5;
        this.panel.update(delta, {
            ...state,
            speedKt: state.speed * KT,
            altitudeFt: state.altitude * FT,
            altimeterFt: (state.altimeter ?? state.altitude) * FT,   // lecture de l'altimètre (pression statique, calage)
            vsFpm: s.vs * FT * 60,
            rpm: state.tachRpm ?? s.rpm,   // (compte-tours bloqué : InstrumentReadings.js, lot 11 ; null sans panne)
            gyro: this._gyro,
            turnRate: sys.turnCoordinatorPowered ? MathUtils.clamp(state.roll, -deg(35), deg(35)) * 0.6 : 0,
            slip: s.slip,
            engine: {
                fuelL: powered ? sys.fuel[0] / TANK_CAPACITY : 0,
                fuelR: powered ? sys.fuel[1] / TANK_CAPACITY : 0,
                egt: powered && sys.running ? Math.min(0.95, 0.25 + 0.35 * state.throttle + 0.6 * Math.max(0, 1 - sys.mixture)) : 0,
                ff: powered ? sys.fuelFlow / 19 : 0,
                oilT: powered ? s.oilTemp : 0,
                // (pression d'huile : part de la normale, Systems.oilPressure, vers 0 sous la panne ; 1 sans panne)
                oilP: powered && sys.running ? oilPressureNeedle(s.rpm) * (sys.oilPressure ?? 1) : 0,
                vac: sys.vacuum ? 0.5 + Math.min(0.05, s.rpm / 60000) : 0,
                amp,
            },
        });

        // Pupitre : redessiné quand il change
        this._drawPedestal(state);
    }
}

export { Cockpit, vorIndicator };
