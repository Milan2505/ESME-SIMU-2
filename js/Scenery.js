import {
    Box3,
    BoxGeometry,
    BufferAttribute,
    BufferGeometry,
    Color,
    ConeGeometry,
    CylinderGeometry,
    DoubleSide,
    DirectionalLight,
    Group,
    HemisphereLight,
    InstancedMesh,
    LinearMipmapLinearFilter,
    Matrix4,
    Mesh,
    MeshDepthMaterial,
    MeshLambertMaterial,
    OrthographicCamera,
    PlaneGeometry,
    Quaternion,
    RGBADepthPacking,
    Scene,
    ShaderMaterial,
    SRGBColorSpace,
    Vector3,
    WebGLRenderTarget
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Nature, sendInstances } from './Nature.js';
import { GroundLights, villageLightPlan } from './GroundLights.js';
import { frameBudget } from './FrameBudget.js';
import { decodedImage } from './Loading.js';
import { isTablet } from './Device.js';
import { signalCdnFailure } from './AnomalyMonitor.js';

// Décor réaliste (réglage « Style du décor ») : forêts d'arbres réalistes et villages autour de l'aérodrome.
// - Arbres : générés par EZ-Tree (Daniel Greenheck, licence MIT, https://github.com/dgreenheck/ez-tree), écorce et
//   feuillage texturés, allégés (moins de segments et de feuilles). Une espèce = un seul appel de dessin (instanciation).
//   Près de la caméra : arbre complet (ombres portées) ; plus loin : « imposteur », un panneau tourné vers la caméra
//   avec l'image de l'arbre pré-rendue (deux triangles au lieu de ~10 000). La répartition est refaite quand la caméra bouge.
// - Maisons : City Kit Suburban de Kenney (CC0, asset/houses), groupées en villages, un seul maillage par village.
// - Rochers et prairies fleuries : voir Nature.js.
// Tout est placé de la même façon à chaque partie (tirage à graine fixe).

// Générateur d'arbres EZ-Tree (Daniel Greenheck, licence MIT) : 4 Mo, textures comprises, depuis deux CDN l'un après
// l'autre. (Une copie servie avec le jeu a été essayée : ce fichier d'une seule ligne de 4 Mo faisait passer chaque mise
// en ligne GitHub Pages de 30 s à ~10 min, jusqu'à l'échec.) Aucun ne répond : décor sans arbres, voir _build
const EZ_TREE_URLS = [
    'https://cdn.jsdelivr.net/npm/@dgreenheck/ez-tree@1.1.0/build/ez-tree.es.js',
    'https://unpkg.com/@dgreenheck/ez-tree@1.1.0/build/ez-tree.es.js',
];
const TEXTURE_WAIT = 15000;      // ms : textures d'un arbre attendues au plus (sinon on continue, elles arriveront)
// Attentes bornées (US-173, 21/12/2026 : décor arrêté sans fin avant le premier imposteur, iPhone v1095, aucun téléchargement
// de Net.js en cours ; l'import() d'EZ-Tree et le chargement des maisons étaient les deux attentes sans borne) : passé ce
// délai sans réponse, la source suivante, puis décor sans arbres ; maisons qui ne répondent pas : village sans elles.
// (choix, non relus : EZ-Tree, ~4 Mo en 15 s à 0,27 Mo/s ; maisons : 21 GLB, chacun réessayé par Net.js 3 fois après
// 20 s sans octet)
const TREE_IMPORT_WAIT = 30000;  // ms par source du générateur d'arbres
const HOUSES_WAIT = 90000;       // ms pour toutes les maisons
// Téléphones et tablettes : textures des arbres (écorce et feuillage, 1024 × 1024 chez EZ-Tree, 16 images ~90 Mo de
// mémoire graphique) réduites à ce côté, soit ~4 fois moins. Safari ferme l'onglet sans prévenir quand la page dépasse sa
// mémoire ; de près on ne voit pas la différence sur un petit écran, et de loin les arbres sont des imposteurs
const TREE_TEXTURE_MOBILE = isTablet() ? 512 : 0;
const SPECIES = [
    { preset: 'Oak Medium', height: [12, 17], weight: 3, kind: 'leafy' },
    { preset: 'Ash Medium', height: [15, 21], weight: 3, kind: 'leafy' },
    { preset: 'Aspen Medium', height: [14, 19], weight: 2, kind: 'leafy' },
    { preset: 'Pine Medium', height: [14, 20], weight: 3, kind: 'pine' },
    { preset: 'Pine Large', height: [18, 25], weight: 2, kind: 'pine' },
];
const HOUSES = 'abcdefghijklmnopqrstu'.split('').map((c) => `asset/houses/building-type-${c}.glb`);
const HOUSE_SCALE = 12;          // modèles Kenney (~1,3 unité) -> maisons de ~15 m de long, 9 à 14 m au faîtage
const STREET = [36, 40];         // m : pas de la grille des rues (entre maisons, entre rangées)
// Sol en herbe uniquement (le terrain se peint en roche au-delà, voir Terrain.js : pente 0,12, altitude ~75 m)
const TREE_SLOPE = 0.08;         // 1 - normale.y
const HOUSE_SLOPE = 0.035;
const GRASS_TOP = 65;            // m
// Relief réel (carte « Provence ») : arbres et maisons aussi sur les versants (pentes de la Sainte-Victoire, collines)
const REAL_TREE_SLOPE = 0.3;
const REAL_HOUSE_SLOPE = 0.08;
const REAL_CELL = 500;           // m : maisons réelles regroupées par cases de ce côté (pas d'arbres ni de champs dessous)
const REAL_MERGE = 2000;         // m : cases de maisons réelles réunies en un maillage par bloc de ce côté (voir _buildHouses)
const TREE_COUNT = 9000;         // arbres des massifs par région à 100 % du réglage « Arbres et décor » (massifs denses)
const HEDGES = 30;               // haies par région (rangées d'arbres le long des champs, en plaine)
const LONE_TREES = 350;          // arbres isolés par région (en plaine)
const MAP_EDGE = 7800;           // m : rien au-delà (le terrain s'arrête à 8000 m du centre)
const REGION = 2800;             // m : demi-côté de la zone décorée autour de chaque aérodrome
const NEAR = 100;                // m : arbres complets en deçà, imposteurs au-delà
const NEAR_MAX = 12;             // arbres complets au plus, par espèce (les plus proches)
const SHADOW_RANGE = 140;        // m : arbres qui projettent une ombre (au-delà de la zone d'ombres du soleil)
const SHADOW_MAX = 400;          // par espèce
const MAX_TILT = 0.7;            // rad : inclinaison des imposteurs vers une caméra placée au-dessus
const FAR = 3600;                // m : au-delà, plus rien (brouillard, ou trop petits : imposteurs d'un pixel à cette
                                 // distance ; la zone décorée s'arrête de toute façon à ~4 km du centre de l'aérodrome)
const RELAYOUT = 35;             // m de déplacement de la caméra avant de refaire la répartition
const KEY_INDEX = 2 ** 20;       // clé de tri d'un arbre : distance au carré (1/16 m²) × KEY_INDEX + indice (voir _layoutTrees)
const TILT_TAN = Math.tan(MAX_TILT), TILT_SIN = Math.sin(MAX_TILT), TILT_COS = Math.cos(MAX_TILT);
const IMPOSTOR_SIZE = 256;
const UP = new Vector3(0, 1, 0);
// Palette Kenney (Textures/colormap.png) : 16 colonnes x 4 rangées de cases [colonne, rangée], rangée 0 en haut.
// Les toits d'origine (bleus, roses, violets) sont repeints en tuiles et en ardoise, tirés selon leur poids
const ROOFS = [
    { cell: [10, 2], weight: 0.3 },    // tuile brun-rouge
    { cell: [4, 3], weight: 0.25 },    // tuile terre cuite
    { cell: [5, 3], weight: 0.15 },    // tuile terre cuite foncée
    { cell: [11, 2], weight: 0.1 },    // tuile vieillie
    { cell: [8, 3], weight: 0.12 },    // ardoise
    { cell: [2, 2], weight: 0.08 },    // ardoise foncée
];
// Couleurs de la palette trop vives pour un village (vert pomme, bleu ciel, violet, rose… : murs, volets, portes)
// ramenées à des teintes réelles : crépis crème, ocre, beige, blanc cassé ; volets vert sauge, gris-bleu, rouge sombre ;
// gris neutres (pierre, ardoise). [colonne, rangée, couleur sRGB visée]
const REALISTIC_CELLS = [
    [0, 1, 0x8a9a6b], [1, 1, 0x7d8c60],     // vert pomme -> volets vert sauge
    [2, 1, 0xe8d6a8], [3, 1, 0xe2cf9e],     // jaune vif -> crépi jaune pâle
    [4, 1, 0xd8b58e], [5, 1, 0xd0ab84],     // orange -> ocre clair
    [6, 1, 0x96483b], [7, 1, 0xa3523f],     // rouge vif -> brique, volets rouge sombre
    [8, 1, 0x7f8c97], [9, 1, 0x75828d],     // bleu vif -> volets gris-bleu
    [10, 1, 0xece8df], [11, 1, 0xdedacf],   // bleu ciel -> blanc cassé
    [12, 1, 0xd2c5ae], [13, 1, 0xc6b8a1],   // violet -> beige
    [14, 1, 0xe3c7b1], [15, 1, 0xd8bba5],   // rose -> rose-beige (crépi)
    [0, 2, 0x8e8b85], [1, 2, 0x7d7a74],     // gris bleuté -> gris neutre
    [4, 2, 0xbab5ab], [5, 2, 0xc4bfb5],     // lavande -> pierre
    [6, 2, 0xf0ece4], [7, 2, 0xe6e2d8],     // blanc pur -> blanc cassé
    [2, 3, 0x8a9a6b], [3, 3, 0x7d8c60],     // vert -> vert sauge
    [2, 2, 0x4c4d50], [3, 2, 0x4a4b4e],     // ardoise bleu marine -> ardoise gris anthracite (toits, clocher)
    [8, 3, 0x56575a], [9, 3, 0x56575a],
    [10, 3, 0x6c6964], [11, 3, 0x6c6964],   // gris bleuté foncé -> gris
    [12, 3, 0x9a968e], [13, 3, 0x9a968e],
];
const WALL_CELL = [14, 2];           // crépi crème (église)
const SLATE_CELL = [8, 3];

function paletteCell(uv, i) {
    return Math.min(15, Math.floor(uv.getX(i) * 16)) + 16 * Math.min(3, Math.floor(uv.getY(i) * 4));
}

// Cases de la palette qui servent de toit dans un modèle : surtout peintes sur des faces en pente
function roofCells(geometry) {
    const pos = geometry.attributes.position, normal = geometry.attributes.normal, uv = geometry.attributes.uv;
    const index = geometry.index, count = index ? index.count : pos.count;
    const sloped = new Map(), total = new Map();
    const a = new Vector3(), b = new Vector3(), c = new Vector3();
    for (let t = 0; t < count; t += 3) {
        const [i, j, k] = index ? [index.getX(t), index.getX(t + 1), index.getX(t + 2)] : [t, t + 1, t + 2];
        a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, j); c.fromBufferAttribute(pos, k);
        const area = b.sub(a).cross(c.sub(a)).length() / 2;
        const cell = paletteCell(uv, i);
        total.set(cell, (total.get(cell) ?? 0) + area);
        const ny = normal.getY(i);
        if (ny > 0.25 && ny < 0.97) sloped.set(cell, (sloped.get(cell) ?? 0) + area);
    }
    return new Set([...sloped].filter(([cell, area]) => area > 0.35 * total.get(cell)).map(([cell]) => cell));
}

// Repeint les cases de toit vers une autre case (même position dans la case : le dégradé est conservé)
function repaint(uv, cells, [col, row]) {
    for (let i = 0; i < uv.count; i++) {
        const cell = paletteCell(uv, i);
        if (!cells.has(cell)) continue;
        uv.setXY(i, uv.getX(i) + (col - cell % 16) / 16, uv.getY(i) + (row - Math.floor(cell / 16)) / 4);
    }
}

// Repeint la palette des maisons (REALISTIC_CELLS) : chaque pixel d'une case est multiplié par (couleur visée /
// couleur moyenne de la case), le dégradé de la case est conservé. Rend une nouvelle image (la texture d'origine du
// modèle n'est pas lue ailleurs)
function realisticPalette(image) {
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0);
    const cw = canvas.width / 16, ch = canvas.height / 4;
    for (const [col, row, hex] of REALISTIC_CELLS) {
        const x = Math.round(col * cw), y = Math.round(row * ch), w = Math.round(cw), h = Math.round(ch);
        const cell = ctx.getImageData(x, y, w, h), d = cell.data;
        const mean = [0, 0, 0];
        for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) mean[c] += d[i + c];
        const target = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
        const k = mean.map((m, c) => target[c] / Math.max(1, m / (d.length / 4)));
        for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = Math.min(255, d[i + c] * k[c]);
        ctx.putImageData(cell, x, y);
    }
    return canvas;
}

function pickRoof(rnd) {
    let r = rnd() * ROOFS.reduce((sum, roof) => sum + roof.weight, 0);
    for (const roof of ROOFS) if ((r -= roof.weight) <= 0) return roof.cell;
    return ROOFS[0].cell;
}

// Matériau des maillages qui ne servent qu'à projeter une ombre : rien à l'écran (sommets envoyés hors du champ, aucun
// pixel calculé) ; la passe d'ombre utilise leur customDepthMaterial
const SHADOW_ONLY = new ShaderMaterial({
    vertexShader: 'void main() { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); }',
    fragmentShader: 'void main() { gl_FragColor = vec4(0.0); }',
    side: DoubleSide
});

// Copie d'un attribut (en flottants) : chaque maison placée transforme sa propre copie, pas les sommets du modèle
function floats(attribute) {
    const size = attribute.itemSize, array = new Float32Array(attribute.count * size);
    for (let i = 0; i < attribute.count; i++) for (let c = 0; c < size; c++) array[i * size + c] = attribute.getComponent(i, c);
    return new BufferAttribute(array, size);
}

// Promesse attendue au plus ms : sinon rejetée (« aucune réponse »), la promesse d'origine laissée à elle-même (US-173)
function bounded(promise, ms, what) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`${what} : aucune réponse en ${Math.round(ms / 1000)} s`)), ms);
        promise.then((value) => { clearTimeout(timer); resolve(value); }, (error) => { clearTimeout(timer); reject(error); });
    });
}

// Tirage pseudo-aléatoire à graine fixe (mulberry32)
function random(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

class Scenery {
    // terrain : { heightAt(x, z) } ; airport : { contains(x, z, marge) } ; corridor(x, z) : vrai dans l'axe d'approche
    // regions : centres des zones décorées (une par aérodrome), carrés de REGION m de demi-côté
    // trees : false = sans arbres, donc sans le générateur EZ-Tree du CDN (mode test, hors réseau : voir simulator.js)
    // Carte « Provence » (relief et occupation du sol réels) : cover() rend (promesse) { lookAt(x, z) (Provence.js,
    // COVER_LOOK : essences des bois), buildings(x0, z0, x1, z1) (bâtiments d'OpenStreetMap, LandCover.js) } ; les bois
    // suivent alors les forêts réelles, les maisons sont posées sur les bâtiments réels (au plus houseMax par région), sur
    // des pentes plus fortes et à toute altitude ; edge : rectangle du monde décoré ; regionSize : demi-côté des régions
    // (m). Sans cover : décor inventé autour des aérodromes, comme avant
    constructor(scene, { renderer, terrain, airport, corridor, regions = [{ x: 0, z: 0 }], trees = true, cover = null,
        edge = { minX: -MAP_EDGE, maxX: MAP_EDGE, minZ: -MAP_EDGE, maxZ: MAP_EDGE }, regionSize = REGION, houseMax = Infinity,
        treeCount = TREE_COUNT, treeImportWait = TREE_IMPORT_WAIT, housesWait = HOUSES_WAIT } = {}) {
        Object.assign(this, { scene, renderer, terrain, airport, corridor, regions, trees, cover, edge, regionSize, houseMax, treeCount,
            treeImportWait, housesWait });
        this._cover = null;
        this._grassTop = cover ? Infinity : GRASS_TOP;
        this._treeSlope = cover ? REAL_TREE_SLOPE : TREE_SLOPE;
        this._houseSlope = cover ? REAL_HOUSE_SLOPE : HOUSE_SLOPE;
        this.group = new Group();
        this.group.name = 'decor-realiste';
        this.group.visible = false;
        scene.add(this.group);
        this.density = 1;
        this.obstacles = [];
        this.species = [];
        this.villages = [];
        this.ready = false;
        this._lastLayout = null;
    }

    // Construit tout (une seule fois) ; rend une promesse
    // onProgress (facultatif) : avancement 0 -> 1 (écran de chargement). Échec : rejeté, refait au prochain appel
    build() {
        this._building ??= this._build().catch((error) => {
            console.error('Décor réaliste indisponible :', error);
            this._building = null;
            this._attempts = (this._attempts ?? 0) + 1;
            throw error;
        });
        return this._building;
    }

    async _build() {
        const rnd = random(1729);
        if (this.cover) this._cover = await this.cover();   // (carte « Provence » : occupation du sol chargée d'abord)
        const villages = this._cover ? this._realVillages(rnd) : this._placeVillages(rnd);
        // (sous-étape : dite par l'écran de chargement s'il reste bloqué, au journal et dans le rapport, US-173)
        const report = (fraction, sub = null) => this.onProgress?.(fraction, sub);
        report(0, 'générateur d\'arbres et maisons');
        const [treeLoaded, houseModels] = await Promise.all([this._loadTreeModule(report), this._loadHouses()]);
        const Tree = treeLoaded.error ? null : treeLoaded.Tree ?? null;
        if (treeLoaded.error) signalCdnFailure('arbres', treeLoaded.error);
        this.treesMissing = !Tree;
        report(0.3, 'maisons');
        // Construction par tranches courtes, en rendant la main au navigateur entre elles : l'image du menu, dessinée
        // pendant ce temps, ne fige pas (voir FrameBudget ; avant : morceaux de 30 à 80 ms, plusieurs d'affilée)
        const breathe = () => frameBudget.nextSlice();
        await breathe();
        await this._buildHouses(villages, houseModels, rnd);
        report(0.3, 'rochers et fleurs');
        await breathe();
        // Rochers et fleurs : tirage à part (les arbres restent à leur place)
        const nature = new Nature(this.group, { terrain: this.terrain, renderer: this.renderer, rnd: random(4242),
            free: (x, z, margin) => this._free(x, z, villages, margin), grass: (x, z, slope) => this._grass(x, z, slope),
            regions: this.regions, real: Boolean(this._cover) });
        await nature.build(frameBudget);
        this.nature = nature;
        report(0.3, 'placement des arbres');
        await breathe();
        const trees = this._cover ? await this._realTrees(rnd, villages) : await this._placeTrees(rnd, villages);
        // Ni champs ni labours sous les villages et les bois (voir Terrain.setFarmMask)
        this._farmFree = [...villages, ...this._patches];
        if (this.group.visible) {
            this._farmMaskShown = true;
            this.terrain.setFarmMask?.(this._farmFree);
        }
        report(0.4);
        await breathe();
        for (const [index, def] of (Tree ? SPECIES : []).entries()) {
            const species = `arbres, espèce ${index + 1} sur ${SPECIES.length}`;
            report(0.4 + 0.6 * index / SPECIES.length, `${species} : génération`);
            const source = new Tree();
            source.loadPreset(def.preset);
            const o = source.options;
            o.seed = 101 + index * 37;
            // Allègement (~6 000 triangles) : branches moins découpées ; feuilles moins nombreuses mais plus grandes, seuil de
            // transparence plus bas (sinon, de loin, les textures réduites rongent les feuilles et l'arbre paraît nu)
            for (const k of Object.keys(o.branch.sections)) o.branch.sections[k] = Math.max(3, Math.round(o.branch.sections[k] * 0.5));
            for (const k of Object.keys(o.branch.segments)) o.branch.segments[k] = Math.max(3, Math.round(o.branch.segments[k] * 0.6));
            o.leaves.count = Math.max(1, Math.round(o.leaves.count * 0.35));
            o.leaves.size *= 1.8;
            o.leaves.alphaTest = Math.min(o.leaves.alphaTest, 0.3);
            source.generate();
            await breathe();
            // Feuillage : éclairage Lambert (bien moins coûteux que Phong, des milliers de feuilles se recouvrent), vent conservé
            const phong = source.leavesMesh.material;
            const leaves = new MeshLambertMaterial({ name: 'leaves', map: phong.map, color: phong.color.clone().multiplyScalar(1.35),
                side: DoubleSide, alphaTest: phong.alphaTest });
            leaves.onBeforeCompile = phong.onBeforeCompile;
            source.leavesMesh.material = leaves;
            this._instancedLeaves(leaves);
            report(0.4 + 0.6 * index / SPECIES.length, `${species} : textures`);
            await this._texturesLoaded(source);
            if (TREE_TEXTURE_MOBILE) this._shrinkTextures(source, TREE_TEXTURE_MOBILE);
            await this._uploadTextures(source);
            report(0.4 + 0.6 * index / SPECIES.length, `${species} : imposteur`);
            this.species.push(await this._makeSpecies(source, def, trees.filter((t) => t.species === index)));
            report(0.4 + 0.6 * (index + 1) / SPECIES.length);
            await breathe();
        }
        this.ready = true;
        this._lastLayout = null;
        this.setDensity(this.density);
    }

    // Le shader de vent des feuilles d'EZ-Tree remplace le calcul de position sans la matrice d'instance : toutes les
    // feuilles d'une espèce tombaient au même endroit. On l'ajoute (sans effet sur un arbre seul)
    _instancedLeaves(material) {
        const original = material.onBeforeCompile;
        material.onBeforeCompile = (shader, renderer) => {
            original.call(material, shader, renderer);
            shader.vertexShader = shader.vertexShader.replace('mvPosition = modelViewMatrix * mvPosition;',
                `#ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
        #endif
        mvPosition = modelViewMatrix * mvPosition;`);
        };
        material.customProgramCacheKey = () => 'ez-tree-leaves-instanced';
        material.needsUpdate = true;
    }

    _texturesLoaded(tree) {
        const maps = [];
        tree.traverse((child) => {
            for (const key of ['map', 'normalMap', 'roughnessMap', 'aoMap']) if (child.material?.[key]) maps.push(child.material[key]);
        });
        const start = performance.now();
        return Promise.all(maps.map((map) => new Promise((resolve) => {
            // (au plus TEXTURE_WAIT ms : une image qui n'arrive pas ne bloque plus le chargement indéfiniment)
            const check = () => (map.image && (map.image.complete ?? true) && (map.image.width || map.image.naturalWidth))
                || performance.now() - start > TEXTURE_WAIT ? resolve() : setTimeout(check, 30);
            check();
        })));
    }

    // Textures d'un arbre décodées hors du fil principal (decodedImage), puis envoyées à la carte graphique une par
    // tranche (voir FrameBudget). Avant : décodées et envoyées au premier rendu de l'imposteur, ~50 ms d'un coup par espèce
    async _uploadTextures(tree) {
        const maps = new Set();
        tree.traverse((child) => {
            for (const key of ['map', 'normalMap', 'roughnessMap', 'aoMap']) if (child.material?.[key]) maps.add(child.material[key]);
        });
        for (const map of maps) {
            if (this._uploaded?.has(map)) continue;
            (this._uploaded ??= new WeakSet()).add(map);
            if (map.image && map.version > 0) {
                const decoded = await decodedImage(map, map.image);
                if (decoded !== map.image) {
                    map.image = decoded;
                    map.needsUpdate = true;
                }
            }
            await frameBudget.nextSlice();
            if (this.renderer.getContext().isContextLost()) continue;   // (envoyée à son premier rendu, au retour du contexte)
            try { this.renderer.initTexture(map); } catch { /* envoyée au premier rendu */ }
        }
    }

    // Textures d'un arbre ramenées à size pixels de côté au plus (voir TREE_TEXTURE_MOBILE). L'image d'origine est lâchée
    // (la texture garde la copie réduite) ; une texture partagée entre espèces n'est réduite qu'une fois
    _shrinkTextures(tree, size) {
        this._shrunk ??= new WeakSet();
        tree.traverse((child) => {
            for (const key of ['map', 'normalMap', 'roughnessMap', 'aoMap']) {
                const texture = child.material?.[key];
                const image = texture?.image;
                const w = image?.naturalWidth || image?.width, h = image?.naturalHeight || image?.height;
                if (!texture || this._shrunk.has(texture) || !w || !h || Math.max(w, h) <= size) continue;
                this._shrunk.add(texture);
                const k = size / Math.max(w, h);
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.round(w * k));
                canvas.height = Math.max(1, Math.round(h * k));
                canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
                texture.image = canvas;
                texture.needsUpdate = true;
            }
        });
    }

    // --- Placement --------------------------------------------------------------------------------------------
    _free(x, z, villages, margin = 0) {
        const half = this.regionSize, edge = this.edge;
        if (!this.regions.some((r) => Math.abs(x - r.x) <= half && Math.abs(z - r.z) <= half)) return false;
        if (x < edge.minX || x > edge.maxX || z < edge.minZ || z > edge.maxZ) return false;   // (bord du terrain)
        if (this.airport.contains(x, z, 60)) return false;
        if (this.corridor(x, z)) return false;
        if (this.terrain.lakeAt?.(x, z, 8)) return false;
        return !villages.some((v) => Math.hypot(x - v.x, z - v.z) < v.radius + margin);
    }

    // Vrai si le sol en (x, z) est de l'herbe assez plate : pente (1 - normale.y) sous maxSlope, sous la roche
    _grass(x, z, maxSlope) {
        const h = this.terrain.heightAt(x, z);
        if (h > this._grassTop) return false;
        const e = 6;
        const dx = this.terrain.heightAt(x + e, z) - this.terrain.heightAt(x - e, z);
        const dz = this.terrain.heightAt(x, z + e) - this.terrain.heightAt(x, z - e);
        return 1 - 2 * e / Math.hypot(dx, 2 * e, dz) < maxSlope;
    }

    // Villages : en plaine (fond de vallée, autour de l'aérodrome), là où presque tout le disque est plat
    _placeVillages(rnd) {
        const villages = [];
        // 4 villages par région, tirés à tour de rôle dans chacune
        const wanted = 4 * this.regions.length;
        for (let tries = 0; villages.length < wanted && tries < 3000 * this.regions.length; tries++) {
            const region = this.regions[villages.length % this.regions.length];
            const x = region.x + (rnd() * 2 - 1) * 2600, z = region.z + (rnd() * 2 - 1) * 2600;
            const radius = 130 + rnd() * 70;
            if (!this._free(x, z, villages, radius + 250) || this.airport.contains(x, z, radius + 200)) continue;
            let flat = 0, total = 0;
            for (let r = 0; r <= radius; r += radius / 3) {
                for (let a = 0; a < Math.PI * 2; a += Math.PI / 4) {
                    total++;
                    if (this._grass(x + Math.cos(a) * r, z + Math.sin(a) * r, HOUSE_SLOPE)) flat++;
                }
            }
            if (flat / total > 0.85) villages.push({ x, z, radius });
        }
        return villages;
    }

    // Carte « Provence » : maisons sur les bâtiments réels (OpenStreetMap) de chaque région, groupées par cases de REAL_CELL
    // m (un maillage par case : écartées d'un bloc hors champ). Bâtiments d'habitation seulement (maisons, immeubles,
    // autres), de taille d'une maison ; au plus houseMax par région, tirés au hasard (les plus serrés restent denses : Aix)
    _realVillages(rnd) {
        const villages = [];
        const half = this.regionSize;
        for (const region of this.regions) {
            const found = [];
            for (const b of this._cover.buildings(region.x - half, region.z - half, region.x + half, region.z + half)) {
                if (b.kind === 'activite' || b.kind === 'agricole' || b.size < 6 || b.size > 40) continue;
                if (this.airport.contains(b.x, b.z, 60) || this.corridor(b.x, b.z)) continue;
                found.push({ ...b, order: rnd() });
            }
            found.sort((a, b) => a.order - b.order);
            const cells = new Map();
            for (const b of found.slice(0, this.houseMax)) {
                const key = `${Math.floor(b.x / REAL_CELL)}_${Math.floor(b.z / REAL_CELL)}`;
                if (!cells.has(key)) cells.set(key, []);
                cells.get(key).push(b);
            }
            for (const houses of cells.values()) {
                const x = houses.reduce((s, h) => s + h.x, 0) / houses.length, z = houses.reduce((s, h) => s + h.z, 0) / houses.length;
                const radius = Math.max(60, ...houses.map((h) => Math.hypot(h.x - x, h.z - z))) + 15;
                villages.push({ x, z, radius, houses, real: true });
            }
        }
        return villages;
    }

    // Carte « Provence » : arbres tirés au hasard dans chaque région, gardés là où l'occupation du sol porte un bois
    // (essence et densité : Provence.js, COVER_LOOK), hors des cases de maisons ; quelques arbres isolés ailleurs
    async _realTrees(rnd, villages) {
        const trees = [];
        const half = this.regionSize;
        const kinds = { leafy: [false], pine: [true], mixed: [false, true], sparse: [true, false, true] };
        const pick = (pine) => {
            const candidates = SPECIES.map((s, i) => i).filter((i) => (SPECIES[i].kind === 'pine') === pine);
            let total = candidates.reduce((sum, i) => sum + SPECIES[i].weight, 0), r = rnd() * total;
            for (const i of candidates) if ((r -= SPECIES[i].weight) <= 0) return i;
            return candidates[0];
        };
        // (cases de maisons : pas d'arbres sous les maisons, mais les bois qui les bordent restent)
        const houseFree = (x, z) => !villages.some((v) => (x - v.x) ** 2 + (z - v.z) ** 2 < (v.radius * 0.6) ** 2);
        for (const region of this.regions) {
            for (let k = 0, tries = 0; k < this.treeCount && tries < this.treeCount * 12; tries++) {
                if (frameBudget.overBudget()) await frameBudget.nextSlice();
                const x = region.x + (rnd() * 2 - 1) * half, z = region.z + (rnd() * 2 - 1) * half;
                const look = this._cover.lookAt(x, z);
                const keep = look.trees ? look.density ?? 1 : 0.004;   // (arbres isolés dans les champs et les friches)
                if (rnd() >= keep || !this._free(x, z, [], 10) || !houseFree(x, z) || !this._grass(x, z, this._treeSlope)) continue;
                const choices = kinds[look.trees ?? 'mixed'];
                const species = pick(choices[Math.floor(rnd() * choices.length)]);
                const [h0, h1] = SPECIES[species].height;
                // (garrigue : arbres plus petits, pins d'Alep)
                const scale = look.trees === 'sparse' ? 0.55 + 0.25 * rnd() : 1;
                trees.push({ x, z, species, height: (h0 + (h1 - h0) * rnd()) * scale, angle: rnd() * Math.PI * 2, order: rnd() });
                k++;
            }
        }
        this._patches = [];
        return trees.sort((a, b) => a.order - b.order);
    }

    // (par tranches : voir FrameBudget ; même tirage, dans le même ordre)
    async _placeTrees(rnd, villages) {
        // Massifs : centres et rayons tirés, puis arbres dans chaque massif (plus serrés au centre)
        const patches = [];
        // 30 massifs par région, plus 20 dans la plaine autour de l'aérodrome (entre 250 et 1500 m de son centre)
        const wanted = 50 * this.regions.length;
        for (let tries = 0; patches.length < wanted && tries < 2000 * this.regions.length; tries++) {
            const region = this.regions[patches.length % this.regions.length];
            const plain = patches.length >= 30 * this.regions.length;
            const a = rnd() * Math.PI * 2, d = 250 + rnd() * 1250;
            const x = plain ? region.x + Math.cos(a) * d : region.x + (rnd() * 2 - 1) * 2600;
            const z = plain ? region.z + Math.sin(a) * d : region.z + (rnd() * 2 - 1) * 2600;
            if (frameBudget.overBudget()) await frameBudget.nextSlice();
            if (!this._free(x, z, villages, 40) || !this._grass(x, z, TREE_SLOPE)) continue;
            patches.push({ x, z, radius: 80 + rnd() * 160, pine: rnd() < 0.4 });
        }
        this._patches = patches;
        const weights = SPECIES.map((s) => s.weight);
        const pick = (pine) => {
            const candidates = SPECIES.map((s, i) => i).filter((i) => (SPECIES[i].kind === 'pine') === pine || rnd() < 0.12);
            let total = candidates.reduce((sum, i) => sum + weights[i], 0), r = rnd() * total;
            for (const i of candidates) if ((r -= weights[i]) <= 0) return i;
            return candidates[0];
        };
        const area = patches.reduce((sum, p) => sum + p.radius * p.radius, 0);
        const trees = [];
        for (const p of patches) {
            const count = Math.round(TREE_COUNT * this.regions.length * p.radius * p.radius / area);
            for (let k = 0, tries = 0; k < count && tries < count * 4; tries++) {
                if (frameBudget.overBudget()) await frameBudget.nextSlice();
                const r = p.radius * Math.sqrt(rnd()) * (0.6 + 0.4 * rnd()), a = rnd() * Math.PI * 2;
                const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
                if (!this._free(x, z, villages, 15) || !this._grass(x, z, TREE_SLOPE)) continue;
                const species = pick(p.pine);
                const [h0, h1] = SPECIES[species].height;
                trees.push({ x, z, species, height: h0 + (h1 - h0) * rnd(), angle: rnd() * Math.PI * 2, order: rnd() });
                k++;
            }
        }
        // Haies (rangées irrégulières d'arbres, légèrement courbes) et arbres isolés : la plaine autour des aérodromes
        const tree = (x, z, pine) => {
            if (!this._free(x, z, villages, 15) || !this._grass(x, z, TREE_SLOPE)) return;
            const species = pick(pine);
            const [h0, h1] = SPECIES[species].height;
            trees.push({ x, z, species, height: (h0 + (h1 - h0) * rnd()) * (0.75 + 0.25 * rnd()), angle: rnd() * Math.PI * 2, order: rnd() });
        };
        for (const region of this.regions) {
            for (let h = 0; h < HEDGES; h++) {
                const a = rnd() * Math.PI * 2, d = 220 + rnd() * 1800;
                let x = region.x + Math.cos(a) * d, z = region.z + Math.sin(a) * d;
                let heading = rnd() * Math.PI;
                const length = 150 + rnd() * 350, bend = (rnd() - 0.5) * 0.004;
                for (let s = 0; s < length;) {
                    if (frameBudget.overBudget()) await frameBudget.nextSlice();
                    tree(x + (rnd() - 0.5) * 3, z + (rnd() - 0.5) * 3, rnd() < 0.15);
                    const step = 7 + rnd() * 4;
                    x += Math.cos(heading) * step; z += Math.sin(heading) * step;
                    heading += bend * step;
                    s += step;
                }
            }
            for (let k = 0; k < LONE_TREES; k++) {
                if (frameBudget.overBudget()) await frameBudget.nextSlice();
                const a = rnd() * Math.PI * 2, d = 180 + rnd() * 2200;
                tree(region.x + Math.cos(a) * d, region.z + Math.sin(a) * d, rnd() < 0.3);
            }
        }
        // Ordre aléatoire : le réglage de densité garde les premiers, répartis partout
        return trees.sort((a, b) => a.order - b.order);
    }

    // --- Arbres -----------------------------------------------------------------------------------------------
    async _makeSpecies(source, def, trees) {
        const box = new Box3().setFromObject(source);
        const sourceHeight = box.max.y - box.min.y;
        const width = Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
        // Matrice de chaque arbre (l'arbre généré mesure sourceHeight : ramené à sa hauteur tirée)
        const matrices = trees.map((t) => {
            const s = t.height / sourceHeight;
            const y = this.terrain.heightAt(t.x, t.z) - 0.3;
            return new Matrix4().compose(new Vector3(t.x, y, t.z), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), t.angle), new Vector3(s, s, s));
        });
        const full = [source.branchesMesh, source.leavesMesh].map((mesh) => {
            const instanced = new InstancedMesh(mesh.geometry, mesh.material, Math.min(NEAR_MAX, trees.length) || 1);
            instanced.castShadow = false;   // ombre portée par l'image de l'arbre entier (voir shadow), bien moins chère
            instanced.receiveShadow = true;
            instanced.frustumCulled = false;
            instanced.count = 0;
            this.group.add(instanced);
            return instanced;
        });
        const impostor = await this._impostor(source, box, sourceHeight, width, trees.length);
        // Ombres de tous les arbres proches (feuillage compris) : deux panneaux croisés avec l'image de l'imposteur,
        // invisibles à l'écran. Bien moins cher que les milliers de feuilles, et les imposteurs n'ont plus à s'en charger
        const crossed = mergeGeometries([0, Math.PI / 2].map((angle) => impostor.geometry.clone().rotateY(angle)));
        // La passe d'ombre recopie map et alphaTest du matériau du maillage dans son customDepthMaterial : le matériau
        // invisible les porte aussi (sans eux, chaque arbre projetait l'ombre pleine de ses panneaux, des rectangles)
        const shadowMaterial = SHADOW_ONLY.clone();
        shadowMaterial.map = impostor.material.map;
        shadowMaterial.alphaTest = 0.45;
        const shadow = new InstancedMesh(crossed, shadowMaterial, Math.min(SHADOW_MAX, trees.length) || 1);
        shadow.customDepthMaterial = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, map: impostor.material.map, alphaTest: 0.45 });
        shadow.castShadow = true;
        shadow.frustumCulled = false;
        shadow.count = 0;
        this.group.add(shadow);
        // Obstacles : tronc et houppier (boîte autour de la couronne, un peu resserrée)
        const obstacles = trees.map((t, i) => {
            const s = t.height / sourceHeight, half = width * s * 0.3;
            const p = new Vector3().setFromMatrixPosition(matrices[i]);
            return new Box3(new Vector3(p.x - half, p.y, p.z - half), new Vector3(p.x + half, p.y + t.height, p.z + half));
        });
        return { source, trees, matrices, full, impostor, shadow, obstacles };
    }

    // Imposteur : l'arbre rendu de profil dans une texture, posé sur un panneau tourné vers la caméra (voir update).
    // Normales vers le haut : il s'éclaire comme le feuillage vu d'en haut (pas de face noire à contre-jour)
    // (shaders de la vue de l'imposteur compilés en arrière-plan avant son premier rendu : avant, ~40 ms figées par espèce)
    async _impostor(source, box, height, width, count) {
        const target = new WebGLRenderTarget(IMPOSTOR_SIZE, IMPOSTOR_SIZE * 2);
        target.texture.colorSpace = SRGBColorSpace;
        // Mipmaps : au loin, un imposteur ne lit qu'une petite version de l'image (sinon le cache de texture déborde)
        target.texture.generateMipmaps = true;
        target.texture.minFilter = LinearMipmapLinearFilter;
        const scene = new Scene();
        scene.add(new HemisphereLight(0xffffff, 0x8a8a7a, 2.2));
        const light = new DirectionalLight(0xffffff, 1.6);
        light.position.set(0.4, 1, 1);
        scene.add(light);
        const holder = new Group();
        holder.add(source.branchesMesh.clone(), source.leavesMesh.clone());
        scene.add(holder);
        const half = Math.max(width / 2, height / 4) * 1.02;
        const camera = new OrthographicCamera(-half, half, box.max.y * 1.01, box.max.y * 1.01 - half * 4, 0.1, 1000);
        camera.position.set((box.min.x + box.max.x) / 2, 0, 500);
        camera.lookAt(camera.position.x, 0, 0);
        const draw = () => {
            const renderer = this.renderer, previous = renderer.getRenderTarget(), clear = renderer.getClearAlpha();
            const color = renderer.getClearColor(new Color());
            renderer.setRenderTarget(target);
            renderer.setClearColor(0x000000, 0);
            renderer.clear();
            renderer.render(scene, camera);
            renderer.setRenderTarget(previous);
            renderer.setClearColor(color, clear);
        };
        {
            const renderer = this.renderer, previous = renderer.getRenderTarget();
            renderer.setRenderTarget(target);   // (variante des shaders de ce rendu)
            const compiling = renderer.compileAsync(scene, camera);
            renderer.setRenderTarget(previous);
            await Promise.race([compiling, new Promise((resolve) => setTimeout(resolve, 8000))]);
            await frameBudget.nextSlice();
        }
        draw();
        (this._impostorDraws ??= []).push(draw);
        // Un panneau (largeur 2 * half, hauteur 4 * half), pied à la base de l'image
        const bottom = box.max.y * 1.01 - half * 4;
        const geometry = new PlaneGeometry(half * 2, half * 4);
        geometry.translate(0, bottom + half * 2, 0);
        const normals = geometry.attributes.normal;
        for (let i = 0; i < normals.count; i++) normals.setXYZ(i, 0, 1, 0);
        const material = new MeshLambertMaterial({ map: target.texture, alphaTest: 0.45, side: DoubleSide });
        const mesh = new InstancedMesh(geometry, material, count || 1);
        mesh.frustumCulled = false;
        // Ni ombres reçues ni portées : tous sont hors de la zone d'ombres du soleil (ombres portées : voir shadow)
        mesh.receiveShadow = mesh.castShadow = false;
        mesh.count = 0;
        this.group.add(mesh);
        return mesh;
    }

    // --- Maisons ----------------------------------------------------------------------------------------------
    // (chacune attendue au plus housesWait : une maison qui ne répond pas manque au village, le décor continue ; US-173)
    async _loadHouses(load = (url) => (this._gltf ??= new GLTFLoader()).loadAsync(url)) {
        const models = await Promise.all(HOUSES.map((url) => bounded(Promise.resolve().then(() => load(url)), this.housesWait, `maison ${url}`)
            .then((g) => g.scene).catch((error) => {
                if (/aucune réponse/.test(error?.message)) console.warn(error.message);
                return null;
            })));
        this.housesMissing = models.filter((m) => !m).length;
        return models.filter(Boolean);
    }

    // Générateur d'arbres EZ-Tree : chaque source à tour de rôle (nouvel essai après un échec : autre adresse, le navigateur
    // peut garder en mémoire l'import raté), chacune attendue au plus treeImportWait (US-173). Toutes en échec ou muettes :
    // { error }, le décor se fait quand même (maisons, rochers, fleurs), sans arbres
    _loadTreeModule(report = () => {}, load = (href) => import(href)) {
        if (this.trees === false) return Promise.resolve({ Tree: null });
        return (async () => {
            let failure;
            for (const [index, url] of EZ_TREE_URLS.entries()) {
                if (index) report(0, `générateur d'arbres, source ${index + 1} sur ${EZ_TREE_URLS.length}`);
                try {
                    const href = new URL(this._attempts ? `${url}?essai=${this._attempts}` : url, document.baseURI).href;
                    return await bounded(Promise.resolve().then(() => load(href)), this.treeImportWait, `générateur d'arbres (${url})`);
                } catch (error) {
                    failure = error;
                    console.warn(`Générateur d'arbres indisponible (${url}) :`, error);
                }
            }
            throw failure;
        })().catch((error) => ({ error }));
    }

    // (par tranches : voir FrameBudget ; même tirage, dans le même ordre)
    async _buildHouses(villages, models, rnd) {
        if (!models.length) return;
        const boxes = models.map((model) => { model.updateMatrixWorld(true); return new Box3().setFromObject(model); });
        const roofs = models.map((model) => {
            const cells = new Set();
            model.traverse((child) => { if (child.isMesh) for (const cell of roofCells(child.geometry)) cells.add(cell); });
            return cells;
        });
        let material = null;
        const lit = [];                 // (maisons des villages inventés : leurs lumières de nuit, GroundLights.js)
        const realBlocks = new Map();   // (carte « Provence » : géométries des cases de maisons, par bloc de REAL_MERGE m)
        for (const v of villages) {
            // Un seul maillage par village (toutes les maisons partagent la même texture) : 5 appels de dessin en tout,
            // et un village hors champ (ou hors de la zone d'ombre) est écarté d'un bloc
            const parts = [];
            // Rues : grille de 24 m, maisons tournées vers la rue
            const angle = rnd() * Math.PI;
            const cos = Math.cos(angle), sin = Math.sin(angle);
            // Maisons d'un village : sur la grille des rues ; carte « Provence » : sur les bâtiments réels (v.houses : centre,
            // taille, orientation du bâtiment, de +x vers +z)
            const spots = v.houses ? v.houses.map((h) => ({ x: h.x, z: h.z, facing: -h.angle + (rnd() < 0.5 ? 0 : Math.PI), size: h.size }))
                : (function* grid() {
                    for (let i = -6; i <= 6; i++) {
                        for (let j = -6; j <= 6; j++) {
                            // Alignement imparfait : maisons plus ou moins en retrait de la rue
                            const u = i * STREET[0] + (rnd() - 0.5) * 6, w = j * STREET[1] + (rnd() - 0.5) * 5;
                            // Place de l'église au centre ; plus clairsemé vers le bord du village
                            const edge = Math.hypot(u, w) / v.radius;
                            if (edge > 1 || Math.hypot(u, w) < 34 || rnd() < 0.15 + 0.45 * edge * edge) continue;
                            yield { x: v.x + u * cos - w * sin, z: v.z + u * sin + w * cos, j };
                        }
                    }
                })();
            for (const spot of spots) {
                {   // (bloc gardé : corps de l'ancienne double boucle des rues)
                    if (frameBudget.overBudget()) await frameBudget.nextSlice();
                    const { x, z } = spot;
                    if (this.airport.contains(x, z, 60) || this.corridor(x, z) || !this._grass(x, z, this._houseSlope)) continue;
                    // (tirée ici, après les refus : même tirage qu'avant pour les villages inventés)
                    const facing = spot.facing ?? angle + (spot.j % 2 ? 0 : Math.PI) + (rnd() - 0.5) * 0.08;
                    const k = Math.floor(rnd() * models.length), box = boxes[k], roof = pickRoof(rnd);
                    // Tailles un peu variées (bâtiment réel : selon sa surface) ; posée au plus bas des quatre coins (pas de
                    // maison qui flotte sur une pente)
                    const scale = spot.size ? HOUSE_SCALE * Math.min(1.35, Math.max(0.7, spot.size / 13)) : HOUSE_SCALE * (0.88 + rnd() * 0.24);
                    const r = (box.max.x - box.min.x) * scale / 2;
                    const y = Math.min(...[[r, r], [-r, r], [r, -r], [-r, -r], [0, 0]].map(([dx, dz]) => this.terrain.heightAt(x + dx, z + dz)));
                    const m = new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(UP, facing),
                        new Vector3(scale, scale, scale));
                    models[k].traverse((child) => {
                        if (!child.isMesh) return;
                        // Éclairage Lambert : les maisons Kenney n'ont qu'une texture de couleurs, le PBR n'apporte rien
                        if (!material) {
                            const map = child.material.map;
                            if (map?.image) {
                                map.image = realisticPalette(map.image);
                                map.needsUpdate = true;
                            }
                            material = new MeshLambertMaterial({ map, color: child.material.color });
                        }
                        const g = new BufferGeometry();
                        for (const name of ['position', 'normal', 'uv']) g.setAttribute(name, floats(child.geometry.attributes[name]));
                        if (child.geometry.index) g.setIndex(child.geometry.index);
                        repaint(g.attributes.uv, roofs[k], roof);
                        parts.push(g.applyMatrix4(new Matrix4().multiplyMatrices(m, child.matrixWorld)));
                    });
                    this.obstacles.push(box.clone().applyMatrix4(m));
                    if (!v.real) lit.push({ x, y, z, facing });
                }
            }
            if (!parts.length) continue;
            if (!v.real) this._church(v, angle, parts);   // (bâtiments réels : pas d'église inventée)
            await frameBudget.nextSlice();
            if (v.real) {
                // (bâtiments réels : cases de REAL_CELL réunies par blocs de REAL_MERGE, voir plus bas)
                const key = `${Math.floor(v.x / REAL_MERGE)}_${Math.floor(v.z / REAL_MERGE)}`;
                if (!realBlocks.has(key)) realBlocks.set(key, []);
                realBlocks.get(key).push(mergeGeometries(parts));
                continue;
            }
            const mesh = new Mesh(mergeGeometries(parts), material);
            mesh.receiveShadow = true;
            mesh.geometry.computeBoundingSphere();
            this.group.add(mesh);
            this.villages.push(mesh);
        }
        // Carte « Provence » : un maillage par bloc de REAL_MERGE m (et non par case de 500 m : ~380 maillages sur Aix,
        // parcourus et testés contre le champ de vue à chaque image, -0,5 ms par image, i/s 13 % sous ceux de Campagne ;
        // tools/mesure-vol.mjs). Matrice fixe (identité : sommets déjà dans le monde)
        for (const geometries of realBlocks.values()) {
            await frameBudget.nextSlice();
            const geometry = geometries.length > 1 ? mergeGeometries(geometries) : geometries[0];
            if (geometries.length > 1) for (const g of geometries) g.dispose();
            const mesh = new Mesh(geometry, material);
            mesh.receiveShadow = true;
            mesh.matrixAutoUpdate = false;
            mesh.geometry.computeBoundingSphere();
            this.group.add(mesh);
            this.villages.push(mesh);
        }
        this._houseObstacles = this.obstacles.slice();
        // Lumières des villages inventés (Provence : celles des bâtiments réels, posées par simulator.js)
        if (lit.length) {
            this.groundLights = new GroundLights(villageLightPlan(lit, random(2718)));
            this.group.add(this.groundLights.points);
            this.groundLights.setNight(this.night ?? 0, this.nightFar);
        }
    }

    // Nuit (lot 15) : lumières des villages ; night : 0 (jour) à 1 ; far : visibilité (m)
    setNight(night, far) {
        this.night = night;
        this.nightFar = far;
        this.groundLights?.setNight(night, far);
    }

    // Église au centre du village : nef crépie, toit de tuiles à deux pans, clocher carré et flèche d'ardoise.
    // Formes simples peintes avec la palette des maisons (même matériau, même maillage que le village)
    _church(v, angle, parts) {
        const ground = Math.min(...[[0, 0], [15, 15], [-15, 15], [15, -15], [-15, -15]]
            .map(([dx, dz]) => this.terrain.heightAt(v.x + dx, v.z + dz)));
        const place = new Matrix4().compose(new Vector3(v.x, ground, v.z), new Quaternion().setFromAxisAngle(UP, angle),
            new Vector3(1, 1, 1));
        const box = new Box3();
        const add = (geometry, [col, row]) => {
            const uv = geometry.attributes.uv;
            for (let i = 0; i < uv.count; i++) uv.setXY(i, (col + 0.5) / 16, (row + 0.3) / 4);
            geometry.applyMatrix4(place);
            geometry.computeBoundingBox();
            box.union(geometry.boundingBox);
            parts.push(geometry);
        };
        // Nef (12 x 26 m, murs de 10 m) et son toit : prisme à section triangulaire, axe le long de la nef
        add(new BoxGeometry(12, 10, 26).translate(0, 5, -4), WALL_CELL);
        add(new CylinderGeometry(7.6, 7.6, 27.5, 3).rotateX(-Math.PI / 2).scale(1, 0.7, 1).translate(0, 12.7, -4), ROOFS[0].cell);
        // Clocher devant la nef, flèche pyramidale
        add(new BoxGeometry(7, 24, 7).translate(0, 12, 11), WALL_CELL);
        add(new ConeGeometry(5.2, 13, 4).rotateY(Math.PI / 4).translate(0, 30.5, 11), SLATE_CELL);
        this.obstacles.push(box);
    }

    // --- Réglages et image ------------------------------------------------------------------------------------
    // Part des arbres affichés (réglage « Arbres et décor »)
    // Après une perte du contexte WebGL : les textures des imposteurs reviennent vides (arbres lointains invisibles)
    redrawImpostors() {
        for (const draw of this._impostorDraws ?? []) draw();
    }

    setDensity(density) {
        this.density = density;
        this._lastLayout = null;
        if (!this.ready) return;
        this.obstacles = [...(this._houseObstacles ?? [])];
        for (const sp of this.species) this.obstacles.push(...sp.obstacles.slice(0, this._shown(sp)));
        if (this.nature) {
            this.nature.setDensity(density);
            this.obstacles.push(...this.nature.obstacles);
        }
    }

    _shown(species) {
        return Math.round(species.trees.length * this.density);
    }

    setVisible(visible) {
        this.group.visible = visible;
        // Champs : arrêtés aux villages et aux bois de ce décor ; décor classique (celui-ci caché) : partout
        if (this._farmFree && this._farmMaskShown !== visible) {
            this._farmMaskShown = visible;
            this.terrain.setFarmMask?.(visible ? this._farmFree : null);
        }
        if (visible) this.build().catch(() => { /* signalé par build ; refait au prochain appel */ });
    }

    // camera : position (monde) ; time : s (vent dans les feuillages) ; shadowCenter : centre de la zone d'ombres du
    // décor (au sol, sous l'avion : voir Graphics.update), la caméra si absent
    update(cameraPosition, time, shadowCenter = cameraPosition) {
        if (!this.ready || !this.group.visible) return;
        for (const sp of this.species) sp.source.update(time);
        this.nature?.animate(time);
        // Ombres des maisons seulement dans la zone d'ombres (ailleurs : passe d'ombre inutile)
        for (const village of this.villages) {
            const sphere = village.geometry.boundingSphere;
            village.castShadow = sphere.center.distanceTo(shadowCenter) < sphere.radius + SHADOW_RANGE;
        }
        // Rien au-delà de la fin du brouillard (par paliers de 200 m : à refaire quand la météo ou un nuage le change)
        const farthest = Math.min(FAR, Math.ceil((this.scene.fog?.far ?? FAR) / 200) * 200);
        if (this._lastLayout && this._lastLayout.distanceTo(cameraPosition) < RELAYOUT && this._lastShadow.distanceTo(shadowCenter) < RELAYOUT
            && farthest === this._layoutFar) return;
        this._lastLayout = cameraPosition.clone();
        this._lastShadow = shadowCenter.clone();
        this._layoutFar = farthest;
        this.nature?.layout(cameraPosition, farthest);
        this._layoutTrees(cameraPosition, shadowCenter, farthest);
    }

    // Répartition des arbres de chaque espèce : complets (les NEAR_MAX plus proches en deçà de near), imposteurs tournés
    // vers la caméra (tous les autres jusqu'à farthest, du plus proche au plus loin), ombres portées (près de
    // shadowCenter). Refaite tous les RELAYOUT m : une fois par seconde à 60 kt, sur ~21 000 arbres (carte Campagne).
    // Sans objet créé ni trigonométrie par arbre : positions et tailles lues dans un tableau fait une fois (_places),
    // tri numérique natif sur une clé « distance, indice », panneau écrit directement dans le tampon des instances
    // (avant le 10/12/2026 : un objet et deux atan2 par arbre, tris par fonction de comparaison, quaternions et
    // Matrix4.compose : 5,5 ms par répartition, pire 42 ms (ramasse-miettes) ; à présent 1,85 ms, pire 2,9 ms, mesurés par
    // tools/mesure-repartition-arbres.mjs sur un portable branché au secteur ; davantage sur batterie ou sur téléphone.
    // Même résultat, positions à 5e-4 m près : tests/scenery-repartition.test.js)
    _layoutTrees(cameraPosition, shadowCenter, farthest) {
        const near = this.near ?? NEAR, near2 = near * near, far2 = farthest * farthest, shadow2 = SHADOW_RANGE * SHADOW_RANGE;
        const cx = cameraPosition.x, cy = cameraPosition.y, cz = cameraPosition.z;
        for (const sp of this.species) {
            const [branches, leaves] = sp.full, { impostor, shadow } = sp;
            const { data, keys } = this._places(sp);
            const shown = this._shown(sp);
            const shadowArray = shadow.instanceMatrix.array, shadowMax = shadow.instanceMatrix.count;
            let shadowCount = 0, kept = 0, close = 0;
            for (let i = 0; i < shown; i++) {
                const x = data[i * 4], z = data[i * 4 + 2];
                const dx = x - cx, dy = data[i * 4 + 1] - cy, dz = z - cz, d2 = dx * dx + dy * dy + dz * dz;
                if (d2 > far2) continue;
                // Ombre portée : arbres proches du centre de la zone d'ombres (distance au sol)
                const sx = x - shadowCenter.x, sz = z - shadowCenter.z;
                if (sx * sx + sz * sz < shadow2 && shadowCount < shadowMax) shadowArray.set(sp.matrices[i].elements, 16 * shadowCount++);
                if (d2 < near2) close++;
                // (clé : distance au carré, au 1/16 m² près, puis indice de l'arbre)
                keys[kept++] = Math.floor(d2 * 16) * KEY_INDEX + i;
            }
            const sorted = keys.subarray(0, kept).sort();
            // Arbres complets : les plus proches ; le surplus passe en imposteurs
            const nearCount = Math.min(close, branches.instanceMatrix.count);
            const branchArray = branches.instanceMatrix.array, leafArray = leaves.instanceMatrix.array;
            for (let k = 0; k < nearCount; k++) {
                const elements = sp.matrices[sorted[k] % KEY_INDEX].elements;
                branchArray.set(elements, 16 * k);
                leafArray.set(elements, 16 * k);
            }
            // Imposteurs du plus proche au plus loin : les pixels cachés par un arbre déjà dessiné sont écartés avant
            // le calcul d'éclairage (les forêts vues de biais se recouvrent sur des dizaines d'épaisseurs)
            const out = impostor.instanceMatrix.array;
            for (let k = nearCount, o = 0; k < kept; k++, o += 16) {
                const i = sorted[k] % KEY_INDEX;
                billboardInto(out, o, data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3], cx, cy, cz);
            }
            branches.count = leaves.count = nearCount;
            impostor.count = kept - nearCount;
            shadow.count = shadowCount;
            // (seulement les instances dessinées : voir sendInstances)
            for (const mesh of [branches, leaves, impostor, shadow]) sendInstances(mesh.instanceMatrix, mesh.count);
        }
    }

    // Position et taille de chaque arbre d'une espèce (x, y, z, échelle), et tampon des clés de tri : faits une fois
    _places(sp) {
        if (sp.places?.count === sp.matrices.length) return sp.places;
        const count = sp.matrices.length;
        if (count >= KEY_INDEX) throw new Error(`Scenery : trop d'arbres d'une espèce (${count})`);
        const data = new Float32Array(count * 4);
        const scale = new Vector3();
        for (let i = 0; i < count; i++) {
            const e = sp.matrices[i].elements;
            data[i * 4] = e[12];
            data[i * 4 + 1] = e[13];
            data[i * 4 + 2] = e[14];
            data[i * 4 + 3] = scale.setFromMatrixScale(sp.matrices[i]).x;
        }
        sp.places = { count, data, keys: new Float64Array(count) };
        return sp.places;
    }
}

// Panneau d'un imposteur écrit dans out à partir de l'indice o (matrice 4 × 4, colonnes d'abord) : au pied (x, y, z),
// taille s, tourné vers la caméra (cx, cy, cz) autour de la verticale et penché vers elle si elle est au-dessus (de
// MAX_TILT au plus), pivot au pied. Même matrice que compose(pied, lacet × inclinaison, taille), sans angle calculé :
// sinus et cosinus du lacet et de l'inclinaison viennent directement des longueurs
function billboardInto(out, o, x, y, z, s, cx, cy, cz) {
    const dx = cx - x, dy = cy - y, dz = cz - z;
    const h = Math.sqrt(dx * dx + dz * dz);
    const sinYaw = h > 0 ? dx / h : 0, cosYaw = h > 0 ? dz / h : 1;
    let sinTilt = 0, cosTilt = 1;
    if (dy > 0) {
        if (dy > h * TILT_TAN) {
            sinTilt = TILT_SIN;
            cosTilt = TILT_COS;
        } else {
            const r = Math.sqrt(dy * dy + h * h);
            sinTilt = dy / r;
            cosTilt = h / r;
        }
    }
    out[o] = cosYaw * s; out[o + 1] = 0; out[o + 2] = -sinYaw * s; out[o + 3] = 0;
    out[o + 4] = -sinYaw * sinTilt * s; out[o + 5] = cosTilt * s; out[o + 6] = -cosYaw * sinTilt * s; out[o + 7] = 0;
    out[o + 8] = sinYaw * cosTilt * s; out[o + 9] = sinTilt * s; out[o + 10] = cosYaw * cosTilt * s; out[o + 11] = 0;
    out[o + 12] = x; out[o + 13] = y; out[o + 14] = z; out[o + 15] = 1;
}

export { Scenery, billboardInto };
