import {
    BufferAttribute,
    BufferGeometry,
    ClampToEdgeWrapping,
    DataTexture,
    DataUtils,
    HalfFloatType,
    LinearFilter,
    RedFormat,
    Group,
    Mesh,
    MeshStandardMaterial,
    RepeatWrapping,
    SRGBColorSpace,
    Sphere,
    Vector3,
    Vector4
} from 'three';
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js';
import { loadTexture } from './Loading.js';
import { frameBudget } from './FrameBudget.js';

// Textures CC0 de Poly Haven (https://polyhaven.com), voir asset/textures/
const TEXTURES = {
    grass: 'asset/textures/aerial_grass_rock_diff_1k.jpg',
    rock:  'asset/textures/rock_face_03_diff_1k.jpg',   // paroi photographiée de face : plaquée en triplanaire
    snow:  'asset/textures/snow_02_diff_1k.jpg',
};

// Dalles du terrain : TILE m de côté. Finesse selon la distance à la caméra : pleine (réglage « Détail du sol ») en
// deçà de LOD_DISTANCES[0], moitié jusqu'au suivant, etc. ; au-delà de la fin du brouillard, dalle cachée.
// Jupes : bord de chaque dalle prolongé vers le bas (SKIRT m), cache les fentes entre deux finesses différentes
const TILE = 1000;
const LOD_DISTANCES = [1600, 3200, 6000];
const MIN_SEGMENTS = 4;
const SKIRT = 25;
// Dalles (re)construites au plus par image, comptées en dalles de pleine finesse (une dalle de demi-finesse a quatre fois
// moins de points : un quart) : pas d'à-coup en vol. Une seule depuis le 10/12/2026 (avant : trois dalles par image,
// quelle que soit leur finesse ; 8 ms chacune en « Ultra » sur un portable branché au secteur, 40 ms les trois sur
// batterie : « relief, aérodromes, décor » en tête des images longues du relevé F9 du 10/12/2026)
const BUILD_PER_FRAME = 1;
const BUILD_AT_ONCE = 9;     // reconstruction complète (départ, saut de caméra) : dalles faites en entier tout de suite
// Construction hors de l'image (voir _buildSlice) : en vol, finesse qu'aura la dalle ANTICIPATION m plus près (1,6 s au
// F-15 à 250 m/s, 8 s au Cessna) préparée d'avance ; au plus AHEAD_MAX géométries prêtes d'avance (~0,4 Mo chacune en
// Ultra sur le relief réel), libérées quand elles ne servent plus (AHEAD_SLACK m de marge avant de les jeter)
const ANTICIPATION = 400;
const AHEAD_MAX = 8;
const AHEAD_SLACK = 400;
// Lacs : rive à 1,4 × le rayon au plus (sol relevé au-dessus de l'eau entre 1,25 et 1,4) ; profondeur au centre (m)
const LAKE_RIM = 1.4;
const LAKE_DEPTH = 8;   // (assez creux : vu de loin, la précision de profondeur ne confond pas le fond et l'eau)
// Zones sans champs (voir setFarmMask) : finesse de la carte, marge autour des villages et des bois, largeur du fondu (m)
const FARM_MASK_SIZE = 1024;
const FARM_MASK_MARGIN = -10;   // (bois : les arbres du bord sont un peu en deçà du rayon du massif)
const FARM_MASK_FADE = 30;
// Relief réel (carte « Provence », voir setReal) : profondeur de l'eau sous sa surface (m, lacs et mer de l'occupation du
// sol : fond pour les roues d'un avion posé dessus) ; hors de l'emprise du relief, le bord rejoint en REAL_FADE_OUT m des
// collines douces (REAL_OUT_HEIGHT m en moyenne), jusqu'au bout des dalles, sous le brouillard
const REAL_WATER_DEPTH = 4;
const REAL_FADE_OUT = 5000;
const REAL_OUT_HEIGHT = 150;

function smoothstep(edge0, edge1, x) {
    const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
}

// Minimum adouci (raccord sans arête entre le relief et un plafond)
function softMin(a, b, k) {
    const h = Math.max(0, Math.min(1, 0.5 + 0.5 * (b - a) / k));
    return b + (a - b) * h - k * h * (1 - h);
}

// Relief procédural : plaine au centre, collines autour, montagnes au loin ; vallées dégagées autour des pistes

// Ombre du relief lointain (chantier « rendu réaliste », effet 2 : troisième cascade, au-delà des deux cartes d'ombres) :
// carte de hauteurs autour de la caméra, marche vers le soleil par pas croissants (40 m à ~5 km). Ombre douce (pénombre
// d'environ 2°), appliquée à la lumière du soleil du sol par getShadow (redéfinie pour le seul matériau du sol : sans
// carte d'ombres active, pas d'ombre du relief non plus)
const RELIEF_N = 129, RELIEF_SIZE = 16000, RELIEF_MOVE = 3000, RELIEF_ROWS = 4;   // (pas de 125 m, origine calée dessus)
const RELIEF_FUNCS_GLSL = /* glsl */`
    float reliefHeight(vec2 xz) {
        vec2 uv = (xz - uReliefBox.xy) / uReliefBox.z;
        if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return -1e4;
        return texture2D(tReliefShadow, uv).r;
    }
    float reliefSun(vec3 p) {
        if (uReliefBox.w < 0.5 || uReliefSun.y <= 0.0) return 1.0;
        float shade = 1.0, t = 40.0;
        for (int i = 0; i < 14; i++) {
            vec3 q = p + uReliefSun * t;
            float h = reliefHeight(q.xz);
            shade = min(shade, clamp((q.y - h + t * 0.01) / (t * 0.04), 0.0, 1.0));
            t *= 1.45;
        }
        return shade;
    }
`;
// Ombre des nuages (effet 3) : point projeté vers le soleil jusqu'à l'altitude moyenne des nuages, lu dans la carte des
// nuages (q × opacité), jusqu'à 75 % de la lumière du soleil en moins sous un nuage épais
const CLOUD_SHADOW_GLSL = /* glsl */`
    float cloudShadow(vec3 p) {
        if (uCloudShadow.w < 0.5 || uReliefSun.y <= 0.02 || p.y > uCloudShadow.y) return 1.0;
        vec3 q = p + uReliefSun * (uCloudShadow.y - p.y) / uReliefSun.y;
        vec4 m = texture2D(tCloudShadow, (q.xz + uCloudShadow.x) / (2.0 * uCloudShadow.x));
        // (rampe sur toute l'empreinte en dôme : ombre douce, pas d'ellipse à bord net)
        return 1.0 - uCloudShadow.z * smoothstep(0.1, 0.9, m.r * m.a);
    }
`;
// Lumière directe du sol multipliée par l'ombre du relief et des nuages (RE_Direct de three.js redéfini pour ce seul
// matériau ; la nuit, soleil couché : facteur 1, les lumières de l'aérodrome ne sont pas touchées)
const RELIEF_APPLY_GLSL = /* glsl */`
    float terrainSunFactor = reliefSun(vTerrainPos) * cloudShadow(vTerrainPos);
    #undef RE_Direct
    #define RE_Direct(l, gp, gn, gv, gc, m, rl) { IncidentLight terrainLight = l; terrainLight.color *= terrainSunFactor; RE_Direct_Physical(terrainLight, gp, gn, gv, gc, m, rl); }
`;

class Terrain {
    constructor(renderer, {
        size = 26000,         // côté du terrain (m) : deux aérodromes et leurs vallées, et assez de marge autour pour
                              // ne jamais voir le bord du monde, même à 6 km de distance de vue depuis AIX
        segments = 384,       // finesse : segments pour 6000 m (réglage « Détail du sol », comme avant les dalles)
        flatRadius = 80,      // zone plate au centre (point de départ)
        hillHeight = 15,
        mountainStart = 350,  // distance où les montagnes commencent
        mountainFull = 1100,  // distance où elles atteignent leur hauteur max
        mountainHeight = 320,
        snowHeight = 190,
        tile = 60,            // taille d'une répétition de texture (m)
        grassTint = 0x219313,
        flatten = () => 1,    // facteur de relief en (x, z) : 0 = sol plat (aérodrome), 1 = relief normal
        // Vallées sans montagnes autour des pistes : ellipses (rx, rz : demi-axes) aux bords irréguliers, allongées
        // dans l'axe de chaque piste, pour décoller et atterrir face au relief dégagé
        clearings = [],       // [{ x, z, rx, rz }]
        limit = () => Infinity, // hauteur maximale du relief en (x, z) : couloirs d'approche (voir Airport.terrainLimit)
        dips = () => 1,       // abords des aérodromes : 0 = ni creux ni ondulations (pas de talus autour de la piste), 1 = loin
        rolling = 30,         // m : ondulations douces des fonds de vallée (grandes collines arrondies)
        lakes = [],           // [{ x, z, radius }] : cuvette et plan d'eau (bord irrégulier)
        // Carte « Mer » : pleine mer partout (pas de relief ni de dalles), fond à ocean.depth m sous la surface (niveau 0) ;
        // ponts des porte-avions : platformAt(x, z) -> hauteur du pont, null hors des ponts
        ocean = null,         // { depth }
        platformAt = () => null,
        // Carte « Provence » : relief réel (données posées par setReal une fois chargées ; avant : sol plat à flatHeight),
        // dalles sur ce rectangle (monde, m) au lieu du carré de size m centré, couleurs du sol selon l'occupation du sol
        real = false,
        bounds = null,        // { minX, maxX, minZ, maxZ }
        flatHeight = 0,       // m : altitude de la zone aplanie (flatten = 0 : aérodrome)
        coverLooks = null,    // aspect du sol par classe d'occupation du sol (Provence.js, COVER_LOOK)
    } = {}) {
        this.noise = new ImprovedNoise();
        Object.assign(this, { flatRadius, hillHeight, mountainStart, mountainFull, mountainHeight, flatten, clearings, limit, dips, rolling });
        // Lacs : niveau de l'eau sous le point le plus bas de leur rive (le sol remonte tout autour)
        this.lakes = ocean ? [] : lakes.map((lake, i) => ({ ...lake, seed: 11.3 + i * 4.7 }));
        this.ocean = ocean;
        this.platformAt = platformAt;
        this.realMode = Boolean(real);
        this.real = null;          // sol réel (Provence.js, ProvenceGround) : setReal
        this.flatHeight = flatHeight;
        this.coverLooks = coverLooks;
        // Mer : un seul « lac » sans bord, au niveau 0 (l'avion s'y pose ou y coule comme sur un lac, voir simulator.js)
        this.sea = ocean ? { x: 0, z: 0, radius: Infinity, level: 0, seed: 0, sea: true } : null;
        for (const lake of this.lakes) {
            let low = Infinity;
            for (let a = 0; a < 48; a++) {
                const angle = a / 48 * Math.PI * 2, rim = LAKE_RIM * lake.radius * this._lakeWobble(lake, angle);
                low = Math.min(low, this._baseHeight(lake.x + Math.cos(angle) * rim, lake.z + Math.sin(angle) * rim));
            }
            lake.level = low - 1.6;   // (berge à 1,5 m au-dessus de l'eau au plus, sous le sol de la rive)
        }

        this.size = size;
        this.bounds = bounds ?? { minX: -size / 2, maxX: size / 2, minZ: -size / 2, maxZ: size / 2 };
        this._waterTime = { value: 0 };   // vagues de l'eau et reflets ondulants sur le fond des lacs (voir animate)
        // Zones sans champs (villages, bois) : carte de tout le terrain, 0 = champs possibles, 1 = non (voir setFarmMask)
        this._farmMask = { value: Terrain._maskTexture(new Uint8Array(1), 1) };
        this.material = this._createMaterial(renderer, { snowHeight, tile, grassTint, cover: this.realMode });
        // Groupe des dalles (scene.add(terrain.mesh) ; receiveShadow transmis aux dalles)
        // Ombre du relief lointain (voir updateReliefShadow) : texture des hauteurs, boîte (x0, z0, côté, active), soleil
        const reliefTexture = new DataTexture(new Uint16Array(RELIEF_N * RELIEF_N), RELIEF_N, RELIEF_N, RedFormat, HalfFloatType);
        reliefTexture.minFilter = reliefTexture.magFilter = LinearFilter;
        reliefTexture.wrapS = reliefTexture.wrapT = ClampToEdgeWrapping;
        this._reliefShadow = { texture: { value: reliefTexture }, box: { value: new Vector4(0, 0, 1, 0) }, sun: { value: new Vector3(0, 1, 0) },
            center: new Vector3(), job: null };
        // Ombre des nuages (voir setCloudShadow) : carte des nuages, (rayon du pavage, altitude, force, active)
        this._cloudShadow = { texture: { value: null }, box: { value: new Vector4(2800, 450, 0.6, 0) } };
        this.cloudShadowEnabled = true;
        this.mesh = new Group();
        this.mesh.name = 'terrain';
        // (mer : aucune dalle de sol, tout est sous l'eau)
        const countX = ocean ? 0 : Math.ceil((this.bounds.maxX - this.bounds.minX) / TILE);
        const countZ = ocean ? 0 : Math.ceil((this.bounds.maxZ - this.bounds.minZ) / TILE);
        // (dalle (i, j) au rang i × countZ + j : voir _near ; dist, seen : distance à la caméra et revue où elle était à
        // portée, notées par _near et update)
        this._countX = countX;
        this._countZ = countZ;
        this._tiles = [];
        for (let i = 0; i < countX; i++) {
            for (let j = 0; j < countZ; j++) {
                const x0 = this.bounds.minX + i * TILE, z0 = this.bounds.minZ + j * TILE;
                const mesh = new Mesh(new BufferGeometry(), this.material);
                mesh.receiveShadow = true;
                mesh.visible = false;
                mesh.matrixAutoUpdate = false;
                this.mesh.add(mesh);
                this._tiles.push({ x0, z0, cx: x0 + TILE / 2, cz: z0 + TILE / 2, mesh, level: -1, cache: new Map(),
                    index: this._tiles.length, dist: 0, seen: 0 });
            }
        }
        // Dalles à portée à la dernière revue (update) ; tableaux réutilisés (voir _near)
        this._inView = [];
        this._nearScratch = [];
        this._leaving = [];
        this._nearBackground = [];
        this._review = 0;
        // Construction hors de l'image (voir _buildSlice) : dalle en cours (générateur), dalles qui ont une géométrie prête
        // d'avance (t.ahead : { level, geometry }, jamais affichée telle quelle : update la prend quand il l'aurait
        // construite), index partagés par finesse (voir _tileIndex) ; menu : dernière revue au menu principal (perFrame nul)
        this._job = null;
        this._ahead = new Set();
        this._indices = new Map();
        this._menu = true;
        Object.defineProperty(this.mesh, 'receiveShadow', {
            set: (value) => { for (const t of this._tiles) t.mesh.receiveShadow = value; },
            get: () => true,
        });
        this.water = ocean ? this._createSea() : this._createWater();
        if (this.water) this.mesh.add(this.water);
        this._fullSegments = 0;
        this._viewer = new Vector3(0, 0, 0);
        this._range = 3000;
        this.setDetail(segments);
    }

    static _maskTexture(data, n) {
        const texture = new DataTexture(data, n, n, RedFormat);
        texture.magFilter = texture.minFilter = LinearFilter;
        texture.unpackAlignment = 1;   // (lignes d'un octet par pixel)
        texture.needsUpdate = true;
        return texture;
    }

    // Villages et bois (cercles { x, z, radius } posés par le décor, Scenery.js) : pas de parcelles cultivées dessous ni
    // juste autour (avant : champs de blé ou labours sous les maisons et sous les arbres). Carte de FARM_MASK_SIZE² pixels
    // (~25 m) sur tout le terrain, bord adouci ; vide : null (décor classique)
    setFarmMask(circles) {
        if (this.realMode) return;   // (relief réel : champs d'après l'occupation du sol, voir _createTile)
        const n = circles?.length ? FARM_MASK_SIZE : 1, data = new Uint8Array(n * n);
        const cell = this.size / n;
        for (const c of circles ?? []) {
            const reach = c.radius + FARM_MASK_MARGIN + FARM_MASK_FADE;
            const i0 = Math.max(0, Math.floor((c.x - reach) / cell + n / 2)), i1 = Math.min(n - 1, Math.ceil((c.x + reach) / cell + n / 2));
            const j0 = Math.max(0, Math.floor((c.z - reach) / cell + n / 2)), j1 = Math.min(n - 1, Math.ceil((c.z + reach) / cell + n / 2));
            for (let j = j0; j <= j1; j++) {
                for (let i = i0; i <= i1; i++) {
                    const x = (i + 0.5 - n / 2) * cell, z = (j + 0.5 - n / 2) * cell;
                    const d = Math.hypot(x - c.x, z - c.z) - c.radius - FARM_MASK_MARGIN;
                    const v = Math.round(255 * (1 - smoothstep(0, FARM_MASK_FADE, d)));
                    if (v > data[j * n + i]) data[j * n + i] = v;
                }
            }
        }
        this._farmMask.value.dispose();
        this._farmMask.value = Terrain._maskTexture(data, n);
    }

    // Relief réel chargé (Provence.js, ProvenceGround : relief, cover) : dalles déjà construites refaites (avant lui, sol
    // plat à flatHeight). Une seule fois, au chargement de la carte
    setReal(ground) {
        this.real = ground;
        this._cancelBuilds();
        for (const t of this._tiles) {
            for (const geometry of t.cache.values()) Terrain._free(geometry);
            t.cache.clear();
            t.keep?.clear();
            if (t.old) Terrain._free(t.old);
            t.old = null;
            t.level = -1;
            t.mesh.visible = false;
        }
        this._pending = true;
        // Ombre du relief lointain refaite sur le vrai relief (avant le 01/12/2026, calculée sur le sol plat d'avant son
        // arrivée et jamais refaite)
        this._reliefShadow.job = null;
        this._reliefShadow.box.value.w = 0;
    }

    // Finesse du maillage (réglage "Détail du sol", segments pour 6000 m) ; les collisions utilisent heightAt
    setDetail(segments) {
        const full = Math.max(MIN_SEGMENTS, Math.round(segments * TILE / 6000));
        if (full === this._fullSegments) return;
        this._fullSegments = full;
        // (construction hors de l'image en cours et géométries d'avance : à l'ancienne finesse, abandonnées)
        this._cancelBuilds();
        // Sol déjà affiché (réglage changé au menu ou en vol, par le joueur ou par la qualité automatique) : chaque dalle
        // garde à l'écran son maillage d'avant (old) jusqu'à ce que le nouveau soit construit, au rythme ordinaire de
        // update (les plus proches d'abord). Avant le 10/12/2026 : 9 dalles refaites d'un coup, plus une version
        // grossière de toutes les autres, dans l'image du changement (image de 120 ms sur secteur et de plus de 350 ms
        // processeur ralenti 3 fois, au moment même où la qualité automatique baisse parce que la machine peine)
        const shown = this._tiles.some((t) => t.level >= 0 || t.old);
        for (const t of this._tiles) {
            const displayed = t.level >= 0 && t.mesh.visible ? t.cache.get(t.level) : null;
            for (const geometry of t.cache.values()) if (geometry !== displayed) Terrain._free(geometry);
            if (displayed) {
                if (t.old) Terrain._free(t.old);
                t.old = displayed;
            } else if (t.old && !t.mesh.visible) {
                Terrain._free(t.old);
                t.old = null;
            }
            t.cache.clear();
            t.keep?.clear();   // (finesses gardées : à refaire, voir prebuild)
            t.level = -1;
        }
        // Rien d'affiché encore (mise en route) : dalles autour de la caméra faites tout de suite
        if (shown) this._pending = true;
        else this.update(this._viewer, this._range, true);
    }

    // Chaque image : finesse de chaque dalle selon sa distance à viewer ; range : distance de dessin (brouillard)
    // all : reconstruire tout de suite les BUILD_AT_ONCE dalles les plus proches (au départ, saut de caméra) ; perFrame :
    // dalles construites au plus dans cette image, comptées en dalles de pleine finesse (voir BUILD_PER_FRAME ; une dalle
    // qui dépasse ce qui reste attend l'image suivante, sauf si rien n'a encore été construit dans celle-ci).
    // Menu principal : aucune (0), elles le sont en arrière-plan, une par tranche (_buildInBackground) ; avant,
    // trois d'un coup dans l'image pendant le survol (~12 ms chacune : images de 50 à 60 ms, relevé du 29/11/2026)
    // Ombre du relief lointain (éclairage complet, ombres actives) : carte de hauteurs de RELIEF_N × RELIEF_N points sur
    // RELIEF_SIZE m autour de la caméra, remplie par tranches de RELIEF_ROWS rangées par image (heightAt), refaite quand la
    // caméra s'éloigne de plus de RELIEF_MOVE m du centre ; le shader du sol y cherche, vers le soleil, une crête plus
    // haute que lui (montagnes : ombre sur les vallées au soleil bas, jusqu'à ~8 km)
    // Ombre des nuages sur le sol (rendu des nuages léger et complet) : carte des nuages (CloudMap.js, texture), rayon du
    // pavage, altitude moyenne des nuages
    setCloudShadow(texture, radius, altitude) {
        const c = this._cloudShadow;
        c.texture.value = texture;
        c.box.value.set(radius, altitude, 0.75, 1);
    }

    updateReliefShadow(viewer, sunDirection, enabled) {
        this._cloudShadow.box.value.w = this.cloudShadowEnabled && this._cloudShadow.texture.value ? 1 : 0;
        const r = this._reliefShadow;
        r.sun.value.copy(sunDirection);
        if (!enabled) {
            r.box.value.w = 0;
            r.job = null;
            return;
        }
        if (!r.job && (r.box.value.w === 0 || Math.hypot(viewer.x - r.center.x, viewer.z - r.center.z) > RELIEF_MOVE)) {
            const step = RELIEF_SIZE / (RELIEF_N - 1);
            const x0 = Math.round(viewer.x / step) * step - RELIEF_SIZE / 2, z0 = Math.round(viewer.z / step) * step - RELIEF_SIZE / 2;
            r.job = { x0, z0, row: 0, data: new Uint16Array(RELIEF_N * RELIEF_N) };
        }
        const job = r.job;
        if (!job) return;
        const step = RELIEF_SIZE / (RELIEF_N - 1);
        for (let n = 0; n < RELIEF_ROWS && job.row < RELIEF_N; n++, job.row++) {
            for (let i = 0; i < RELIEF_N; i++) {
                job.data[job.row * RELIEF_N + i] = DataUtils.toHalfFloat(this.heightAt(job.x0 + i * step, job.z0 + job.row * step));
            }
        }
        if (job.row < RELIEF_N) return;
        // Carte complète : échangée d'un coup avec la précédente
        r.texture.value.image.data = job.data;
        r.texture.value.needsUpdate = true;
        r.box.value.set(job.x0, job.z0, RELIEF_SIZE, 1);
        r.center.set(job.x0 + RELIEF_SIZE / 2, 0, job.z0 + RELIEF_SIZE / 2);
        r.job = null;
    }

    update(viewer, range = this._range, all = false, perFrame = BUILD_PER_FRAME) {
        // Menu principal ou vol (pas d'après une reconstruction complète : départ, image de préchauffage) ; retour au menu :
        // construction d'avance en cours abandonnée (au menu, l'arrière-plan reprend les dalles voulues, voir _nextJob)
        if (!all && (perFrame === 0) !== this._menu) {
            this._menu = perFrame === 0;
            if (this._menu) this._job = null;
        }
        // Rien à revoir tant que la caméra n'a pas bougé de 50 m (et que tout est construit)
        if (!all && !this._pending && this._viewer.distanceToSquared(viewer) < 2500 && Math.abs(range - this._range) < 50) return;
        // Saut de caméra (autre aérodrome choisi) : tout de suite en entier, plutôt que des trous dans le sol
        if (this._viewer.distanceToSquared(viewer) > 1500 * 1500) all = true;
        this._viewer.copy(viewer);
        this._range = range;
        this._pending = false;
        const allowed = all ? BUILD_AT_ONCE : perFrame;
        let budget = allowed;
        // (perFrame nul : au plus deux versions grossières de dalles jamais affichées par image ; les autres aux suivantes)
        let coarse = perFrame === 0 && !all ? 2 : Infinity;
        // Les plus proches d'abord (la dalle sous l'avion est prête en premier). Seulement les dalles à portée, prises dans
        // la fenêtre d'indices autour de la caméra (voir _near ; avant le 11/12/2026 : toutes les dalles de la carte triées
        // à chaque revue, 3 224 sur Provence, 676 sur Campagne). Même ordre qu'avant, donc mêmes dalles construites, dans le
        // même ordre, aux mêmes finesses (tests/terrain-dalles.test.js : ancien et nouvel algorithme comparés)
        const reach = range + TILE * 0.75;
        const near = this._near(viewer, reach, this._nearScratch);
        const review = ++this._review;
        for (const t of near) {
            const d = t.dist;
            t.seen = review;
            t.mesh.visible = t.level >= 0 || !!t.old;
            let level = LOD_DISTANCES.findIndex((limit) => d < limit);
            if (level < 0) level = LOD_DISTANCES.length;
            if (level === t.level) continue;
            if (!t.cache.has(level)) {
                // Pas de budget : on garde la finesse actuelle (ou une plus grossière déjà prête) pour l'instant
                const cost = 0.25 ** level;
                if (budget <= 0 || (cost > budget && budget < allowed)) {
                    this._pending = true;   // à finir aux images suivantes
                    if (perFrame === 0 && !all) this._buildInBackground();
                    if (t.level < 0 && !t.old) {
                        // Rien d'affiché : la version la plus grossière (vite faite), plutôt qu'un trou dans le sol
                        let any = [...t.cache.keys()].sort((a, b) => b - a)[0];
                        if (any === undefined && coarse-- <= 0) continue;
                        if (any === undefined) {
                            any = LOD_DISTANCES.length;
                            t.cache.set(any, this._take(t, any));
                        }
                        this._show(t, any);
                    }
                    continue;
                }
                // (dalle construite ici, dans l'image, ou prise toute prête dans l'arrière-plan, voir _take : budget compté
                // pareil, donc mêmes dalles affichées aux mêmes images qu'avant la construction hors de l'image)
                budget -= cost;
                t.cache.set(level, this._take(t, level));
            }
            this._show(t, level);
        }
        // Dalles sorties de la portée depuis la revue précédente : cachées, maillage d'avant libéré (old : gardé à l'écran
        // en attendant le nouveau après un changement de finesse, voir setDetail). Seules celles-là peuvent être affichées
        // ou garder un maillage d'avant (update seul affiche une dalle, et seulement à portée) ; prises dans l'ordre d'avant
        // (après toutes les dalles à portée, les plus proches d'abord)
        const leaving = this._leaving;
        leaving.length = 0;
        for (const t of this._inView) {
            if (t.seen === review) continue;
            t.dist = this._distance(t, viewer);
            leaving.push(t);
        }
        leaving.sort(Terrain._closer);
        for (const t of leaving) {
            if (t.old) {
                Terrain._free(t.old);
                t.old = null;
            }
            t.mesh.visible = false;
        }
        this._nearScratch = this._inView;
        this._inView = near;
        // En vol : construction hors de l'image relancée (dalles voulues qui manquent, puis celles d'un peu plus près)
        if (!this._menu) this._kick();
    }

    // Dalles à moins de reach m de viewer (distance au bord, voir _distance), les plus proches d'abord, dans out (vidé ;
    // dist : leur distance). Seulement la fenêtre d'indices qui peut en contenir (une dalle de marge de chaque côté),
    // parcourue dans l'ordre de _tiles : à distance égale, même ordre que le tri de toutes les dalles d'avant (tri stable)
    _near(viewer, reach, out) {
        out.length = 0;
        const { minX, minZ } = this.bounds;
        const i0 = Math.max(0, Math.floor((viewer.x - reach - minX) / TILE) - 1);
        const i1 = Math.min(this._countX - 1, Math.floor((viewer.x + reach - minX) / TILE) + 1);
        const j0 = Math.max(0, Math.floor((viewer.z - reach - minZ) / TILE) - 1);
        const j1 = Math.min(this._countZ - 1, Math.floor((viewer.z + reach - minZ) / TILE) + 1);
        for (let i = i0; i <= i1; i++) {
            for (let j = j0; j <= j1; j++) {
                const t = this._tiles[i * this._countZ + j];
                const d = this._distance(t, viewer);
                if (!(d < reach)) continue;
                t.dist = d;
                out.push(t);
            }
        }
        return out.sort(Terrain._closer);
    }

    // Plus proche d'abord ; à distance égale, rang dans _tiles
    static _closer(a, b) {
        return a.dist - b.dist || a.index - b.index;
    }

    // Construit d'avance (écran de chargement) les dalles vues depuis chacun des points donnés, à la finesse qu'elles y
    // auront, et les garde : le saut de la caméra vers un aérodrome, un hangar ou un départ n'a plus rien à construire
    // (avant : jusqu'à 9 dalles d'un coup, une image figée). Construction par tranches courtes, entre les images du menu
    // (voir FrameBudget ; avant : morceaux de 25 ms, plusieurs d'affilée avec le reste du chargement) ; onProgress(0 -> 1)
    async prebuild(points, range = this._range, onProgress) {
        const wanted = new Map();   // dalle -> finesses
        for (const p of points) {
            for (const t of this._tiles) {
                const d = this._distance(t, p);
                if (d >= range + TILE * 0.75) continue;
                let level = LOD_DISTANCES.findIndex((limit) => d < limit);
                if (level < 0) level = LOD_DISTANCES.length;
                if (!wanted.has(t)) wanted.set(t, new Set());
                wanted.get(t).add(level);
            }
        }
        const jobs = [...wanted].flatMap(([t, levels]) => [...levels].map((level) => [t, level]));
        await frameBudget.nextSlice();
        for (const [i, [t, level]] of jobs.entries()) {
            (t.keep ??= new Set()).add(level);
            if (!t.cache.has(level)) t.cache.set(level, this._take(t, level));
            if (frameBudget.overBudget()) {
                onProgress?.((i + 1) / jobs.length);
                await frameBudget.nextSlice();
            }
        }
        onProgress?.(1);
        this._pending = true;   // revoir l'affichage à la prochaine image
    }

    // Construction hors de l'image, par tranches (voir FrameBudget : une tranche s'arrête dès qu'elle a duré SLICE_MS ;
    // une dalle s'y construit pas à pas, voir _tileSteps). Au menu principal : dalles qui manquent à la vue (finesse voulue
    // pas encore construite), les plus proches d'abord ; update les affiche à l'image suivante (voir perFrame). En vol :
    // les mêmes, puis la finesse qu'aura chaque dalle ANTICIPATION m plus près ; update les prend toutes prêtes là où il
    // les aurait construites dans l'image (voir _take). Avant le 11/12/2026 : une dalle entière par tranche au menu (~12 ms
    // d'affilée en Ultra) et, en vol, toujours construite dans l'image (12 à 14 ms toutes les 3 à 20 s sur secteur)
    async _buildInBackground() {
        if (this._building) return;
        this._building = true;
        try {
            for (;;) {
                await frameBudget.nextSlice();
                if (!this._buildSlice()) break;
            }
        } finally {
            this._building = false;
        }
    }

    // En vol, à chaque revue (update) : arrière-plan relancé s'il s'était arrêté faute de travail
    _kick() {
        this._buildInBackground();
    }

    // Une tranche : la dalle en cours avancée pas à pas jusqu'à over() (tranche écoulée), ou une nouvelle commencée
    // (_nextJob) ; finie, elle est remise (_deliver). Faux : rien à construire
    _buildSlice(over = () => frameBudget.overBudget()) {
        let job = this._job;
        if (!job) {
            job = this._nextJob();
            if (!job) return false;
            this._job = job;
        }
        for (;;) {
            const step = job.steps.next();
            if (step.done) {
                this._job = null;
                this._deliver(job.t, job.level, step.value);
                return true;
            }
            if (over()) return true;
        }
    }

    // Une dalle d'arrière-plan d'un coup (au menu : la plus proche des dalles à portée dont la finesse voulue manque,
    // comme une tranche d'avant le 11/12/2026) ; faux : rien ne manque
    _buildNext() {
        return this._buildSlice(() => false);
    }

    // Prochaine dalle à construire hors de l'image, les plus proches d'abord : finesse voulue qui manque ; en vol, sinon,
    // finesse qu'elle aura ANTICIPATION m plus près. Géométries d'avance devenues inutiles (dalle hors de portée, finesse
    // déjà au cache, plus grossière que la voulue ou trop fine pour la distance) libérées d'abord (avant le 11/12/2026 :
    // toutes les dalles de la carte triées à chaque tranche, voir _near)
    _nextJob() {
        const viewer = this._viewer, reach = this._range + TILE * 0.75, menu = this._menu;
        for (const t of this._ahead) {
            const { level } = t.ahead, d = this._distance(t, viewer);
            if (!(d < reach) || t.cache.has(level) || level > Terrain._level(d)
                || level < Terrain._level(Math.max(0, d - ANTICIPATION - AHEAD_SLACK))) this._dropAhead(t);
        }
        if (!menu && this._ahead.size >= AHEAD_MAX) return null;
        for (const t of this._near(viewer, reach, this._nearBackground)) {
            const level = Terrain._level(t.dist);
            if (level !== t.level && !t.cache.has(level)) {
                if (t.ahead?.level !== level) return this._startJob(t, level);
                // (déjà prête d'avance : en vol, update la prendra ; au menu, remise tout de suite)
                if (menu) return { t, level, steps: Terrain._ready(this._takeAhead(t)) };
            }
            if (menu) continue;
            const ahead = Terrain._level(Math.max(0, t.dist - ANTICIPATION));
            if (ahead < level && ahead !== t.level && !t.cache.has(ahead) && t.ahead?.level !== ahead) return this._startJob(t, ahead);
        }
        return null;
    }

    _startJob(t, level) {
        return { t, level, steps: this._tileSteps(t, Math.max(MIN_SEGMENTS, this._fullSegments >> level)) };
    }

    // Dalle finie hors de l'image : au menu, mise au cache (update l'affiche à l'image suivante, comme avant) ; en vol,
    // gardée à part (t.ahead) jusqu'à ce que update la veuille (voir _take). Déjà construite entre-temps : libérée
    _deliver(t, level, geometry) {
        if (t.cache.has(level)) {
            Terrain._free(geometry);
        } else if (this._menu) {
            t.cache.set(level, geometry);
            this._pending = true;
        } else {
            this._dropAhead(t);
            t.ahead = { level, geometry };
            this._ahead.add(t);
        }
    }

    // Géométrie de la dalle à la finesse level, voulue tout de suite (dans l'image) : prête d'avance, ou construction en
    // cours de cette dalle finie ici, sinon construite ici. Même géométrie dans les trois cas (même générateur, mêmes
    // valeurs : tests/terrain-dalles.test.js)
    _take(t, level) {
        if (t.ahead?.level === level) return this._takeAhead(t);
        const job = this._job;
        if (job && job.t === t && job.level === level) {
            this._job = null;
            return Terrain._finish(job.steps);
        }
        return this._createTile(t, Math.max(MIN_SEGMENTS, this._fullSegments >> level));
    }

    _takeAhead(t) {
        const { geometry } = t.ahead;
        t.ahead = null;
        this._ahead.delete(t);
        return geometry;
    }

    _dropAhead(t) {
        if (!t.ahead) return;
        Terrain._free(t.ahead.geometry);
        t.ahead = null;
        this._ahead.delete(t);
    }

    // setDetail, setReal : construction en cours abandonnée (ancienne finesse, ancien relief), géométries d'avance libérées
    _cancelBuilds() {
        this._job = null;
        for (const t of this._ahead) {
            Terrain._free(t.ahead.geometry);
            t.ahead = null;
        }
        this._ahead.clear();
    }

    // Finesse voulue à la distance d (0 : pleine ; LOD_DISTANCES.length : la plus grossière)
    static _level(d) {
        const level = LOD_DISTANCES.findIndex((limit) => d < limit);
        return level < 0 ? LOD_DISTANCES.length : level;
    }

    // Construction déjà finie (géométrie prête) : un seul pas, terminé
    static _ready(geometry) {
        return { next: () => ({ done: true, value: geometry }) };
    }

    // Générateur mené jusqu'au bout : sa valeur
    static _finish(steps) {
        for (;;) {
            const step = steps.next();
            if (step.done) return step.value;
        }
    }

    // Géométrie d'une dalle libérée : index partagé détaché d'abord (voir _tileIndex ; sinon three.js détruirait le tampon
    // de toutes les dalles de même finesse)
    static _free(geometry) {
        geometry.setIndex(null);
        geometry.dispose();
    }

    _show(tile, level) {
        // Finesses plus fines que celle affichée : libérées (mémoire), refaites si l'on revient près de la dalle ; sauf
        // celles construites d'avance autour des aérodromes (voir prebuild)
        for (const [k, geometry] of tile.cache) {
            if (k < level && !tile.keep?.has(k)) {
                Terrain._free(geometry);
                tile.cache.delete(k);
            }
        }
        if (tile.old) Terrain._free(tile.old);
        tile.old = null;
        tile.level = level;
        tile.mesh.geometry = tile.cache.get(level);
        tile.mesh.visible = true;
    }

    // Distance horizontale de viewer au bord de la dalle (0 dedans)
    _distance(t, p) {
        const dx = Math.max(t.x0 - p.x, 0, p.x - (t.x0 + TILE));
        const dz = Math.max(t.z0 - p.z, 0, p.z - (t.z0 + TILE));
        return Math.hypot(dx, dz);
    }

    // Dalle de n × n segments : hauteurs sur une grille élargie d'un rang (normales par différences centrales, sans
    // raccord visible avec la voisine), plus une jupe sur les quatre bords. D'une traite : voir _tileSteps
    _createTile(t, n) {
        return Terrain._finish(this._tileSteps(t, n));
    }

    // La même dalle pas à pas (générateur : une rangée de la grille ou de sommets par pas, valeur finale : la géométrie),
    // pour la construire par tranches hors de l'image (voir _buildSlice). Mêmes calculs, dans le même ordre, que d'une
    // traite : rien ne change entre deux pas (finesse et relief : construction abandonnée par setDetail et setReal)
    *_tileSteps(t, n) {
        const step = TILE / n, side = n + 1, row = n + 3;
        const heights = new Float32Array(row * row);
        // Facteur de relief (flatten) et lac de chaque point de la grille (relief procédural), eau (relief réel) : calculés
        // une fois pour la hauteur et gardés pour les sommets (put). Fonctions pures, même point : mêmes valeurs (avant le
        // 11/12/2026, recalculés pour chaque sommet : lakeAt deux fois, flatten une, waterAt une)
        const real = this.realMode;
        const reliefs = new Float64Array(row * row);
        const lakes = !real && this.lakes.length ? new Array(row * row) : null;
        const waters = real ? new Float64Array(row * row) : null;
        for (let j = -1; j <= n + 1; j++) {
            // (relief réel : la surface de l'eau est dessinée par le sol lui-même, à son niveau ; ailleurs, fond des lacs)
            for (let i = -1; i <= n + 1; i++) {
                const x = t.x0 + i * step, z = t.z0 + j * step, k = (j + 1) * row + (i + 1);
                const f = reliefs[k] = this.flatten(x, z);
                if (real) {
                    // (comme heightAt)
                    const water = waters[k] = this.real ? this.real.cover.waterAt(x, z) : 0;
                    heights[k] = this._realHeight(x, z, water, f);
                } else {
                    // (comme groundAt(x, z))
                    const lake = this.lakeAt(x, z);
                    if (lakes) lakes[k] = lake;
                    heights[k] = this.groundAt(x, z, lake, f);
                }
            }
            yield;
        }
        const h = (i, j) => heights[(j + 1) * row + (i + 1)];
        const vertexCount = side * side + 4 * side;
        const positions = new Float32Array(vertexCount * 3), normals = new Float32Array(vertexCount * 3);
        // Profondeur d'eau au sommet (m, -1 hors des lacs) : fond de lac (sable, reflets) seulement à l'intérieur de la
        // vraie rive. Avant, le shader testait un simple cercle autour du lac : un sol plus bas que l'eau à côté du lac
        // (pente qui descend hors de la cuvette) se couvrait de sable et de reflets, comme une flaque au milieu de l'herbe
        const lakeDepth = new Float32Array(vertexCount);
        // Terres cultivées (0 -> 1) : parcelles de champs (voir le shader) sur les fonds de vallée plats, loin des pistes et
        // des lacs. Calculé ici, une fois par sommet : rien de plus à faire par pixel pour savoir où sont les champs
        const farm = new Float32Array(vertexCount);
        // Relief réel : couleur de l'occupation du sol (rgb, part) et (eau, roche) par sommet (voir Provence.js, COVER_LOOK)
        const cover = real ? new Float32Array(vertexCount * 4) : null;
        const coverExtra = real ? new Float32Array(vertexCount * 2) : null;
        const n3 = new Vector3();
        const put = (index, i, j, y) => {
            const x = t.x0 + i * step, z = t.z0 + j * step, k = (j + 1) * row + (i + 1);
            positions[index * 3] = x;
            positions[index * 3 + 1] = y;
            positions[index * 3 + 2] = z;
            n3.set(h(i - 1, j) - h(i + 1, j), 2 * step, h(i, j - 1) - h(i, j + 1)).normalize();
            normals[index * 3] = n3.x;
            normals[index * 3 + 1] = n3.y;
            normals[index * 3 + 2] = n3.z;
            if (cover) {
                // (relief réel : pas de fond de lac, l'eau est la surface du sol)
                const look = this._look(x, z);
                cover.set(look.tint, index * 4);
                cover[index * 4 + 3] = look.amount;
                const water = waters[k];
                coverExtra[index * 2] = water;
                coverExtra[index * 2 + 1] = look.rock ?? 0;
                lakeDepth[index] = -1;
                farm[index] = (look.farm ?? 0) * (1 - water) * smoothstep(0.55, 0.95, reliefs[k]) * smoothstep(0.93, 0.985, n3.y);
                return;
            }
            const lake = lakes ? lakes[k] : null;
            lakeDepth[index] = lake ? lake.level - y : -1;
            // (champs arrêtés à 60 m de la rive : dans le lac, a fortiori à moins de 60 m de sa rive)
            const shore = lakes !== null && (lake !== null || this.lakeAt(x, z, 60) !== null);
            farm[index] = shore ? 0 : smoothstep(0.55, 0.95, reliefs[k]) * smoothstep(0.955, 0.99, n3.y)
                * (1 - smoothstep(45, 110, y));
        };
        for (let j = 0; j <= n; j++) {
            for (let i = 0; i <= n; i++) put(j * side + i, i, j, h(i, j));
            yield;
        }
        // Jupes : bords nord (j = 0), sud (j = n), ouest (i = 0), est (i = n)
        const skirtBase = side * side;
        const edges = [
            (k) => [k, 0], (k) => [k, n], (k) => [0, k], (k) => [n, k],
        ];
        edges.forEach((edge, e) => {
            for (let k = 0; k <= n; k++) {
                const [i, j] = edge(k);
                put(skirtBase + e * side + k, i, j, h(i, j) - SKIRT);
            }
        });
        yield;
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(positions, 3));
        geometry.setAttribute('normal', new BufferAttribute(normals, 3));
        geometry.setAttribute('aLakeDepth', new BufferAttribute(lakeDepth, 1));
        geometry.setAttribute('aFarm', new BufferAttribute(farm, 1));
        if (cover) {
            geometry.setAttribute('aCover', new BufferAttribute(cover, 4));
            geometry.setAttribute('aCoverExtra', new BufferAttribute(coverExtra, 2));
        }
        geometry.setIndex(this._tileIndex(n));
        let minY = Infinity, maxY = -Infinity;
        for (let k = 1; k < positions.length; k += 3) { minY = Math.min(minY, positions[k]); maxY = Math.max(maxY, positions[k]); }
        geometry.boundingSphere = new Sphere(new Vector3(t.cx, (minY + maxY) / 2, t.cz), Math.hypot(TILE / 2 * Math.SQRT2, (maxY - minY) / 2));
        return geometry;
    }

    // Index des triangles d'une dalle de n × n segments (jupes comprises) : le même pour toutes les dalles de même
    // finesse, fait une fois et partagé (un seul tampon sur la carte graphique ; avant le 11/12/2026 : refait pour chaque
    // dalle, 47 430 entiers en Ultra). À détacher avant de libérer une géométrie (voir _free)
    _tileIndex(n) {
        let index = this._indices.get(n);
        if (index) return index;
        const side = n + 1, skirtBase = side * side;
        const edges = [
            (k) => [k, 0], (k) => [k, n], (k) => [0, k], (k) => [n, k],
        ];
        const indices = [];
        for (let j = 0; j < n; j++) {
            for (let i = 0; i < n; i++) {
                const a = j * side + i, b = a + 1, c = a + side, d = c + 1;
                indices.push(a, c, b, b, c, d);
            }
        }
        // Jupe : bande verticale entre le bord et son double abaissé, dessinée des deux côtés
        edges.forEach((edge, e) => {
            for (let k = 0; k < n; k++) {
                const [i0, j0] = edge(k), [i1, j1] = edge(k + 1);
                const top0 = j0 * side + i0, top1 = j1 * side + i1;
                const low0 = skirtBase + e * side + k, low1 = low0 + 1;
                indices.push(top0, low0, top1, top1, low0, low1, top0, top1, low0, top1, low1, low0);
            }
        });
        // (type d'entiers choisi par three.js comme avant : setIndex d'un tableau)
        index = new BufferGeometry().setIndex(indices).index;
        this._indices.set(n, index);
        return index;
    }

    // Hauteur de la surface au point (x, z) : sol, ou eau d'un lac. Pour poser les objets et pour les collisions
    heightAt(x, z) {
        if (this.ocean) return this.platformAt(x, z) ?? 0;
        if (this.realMode) {
            // (relief réel : surface de l'eau là où l'eau domine, fond ailleurs : rive en pente douce, sans marche)
            return this._realHeight(x, z, this.real ? this.real.cover.waterAt(x, z) : 0);
        }
        const lake = this.lakeAt(x, z);
        const ground = this.groundAt(x, z, lake);
        return lake && ground < lake.level ? lake.level : ground;
    }

    // Relief réel : hauteur de la surface au point (x, z), water : part d'eau en ce point ; f : flatten(x, z) s'il est déjà
    // calculé (voir _tileSteps)
    _realHeight(x, z, water, f) {
        const surface = this._realSurface(x, z, f);
        // (continue à 0,5 : creux d'au plus 0,5 m au bord, nul aux deux bouts ; avant le 01/12/2026, marche de 2 m sur
        // toutes les rives)
        return surface - REAL_WATER_DEPTH * water * Math.max(0, 1 - 2 * water);
    }

    // Lac en (x, z) (null hors des lacs et de leurs rives) ; margin : m autour de la rive
    lakeAt(x, z, margin = 0) {
        if (this.ocean) return this.platformAt(x, z) === null ? this.sea : null;
        if (this.realMode) {
            // Relief réel : eau de l'occupation du sol (lacs, étang de Berre, mer), surface au niveau du relief ; margin :
            // eau à moins de margin m (quatre points autour)
            const cover = this.real?.cover;
            if (!cover) return null;
            const wet = cover.waterAt(x, z) >= 0.5 || (margin > 0 && [[margin, 0], [-margin, 0], [0, margin], [0, -margin]]
                .some(([dx, dz]) => cover.waterAt(x + dx, z + dz) >= 0.5));
            return wet ? { x, z, radius: Infinity, level: this._realSurface(x, z), real: true } : null;
        }
        for (const lake of this.lakes) {
            const dx = x - lake.x, dz = z - lake.z, reach = lake.radius * LAKE_RIM * 1.3 + margin;
            if (dx * dx + dz * dz < reach * reach && Math.hypot(dx, dz) < lake.radius * LAKE_RIM * this._lakeWobble(lake, Math.atan2(dz, dx)) + margin) return lake;
        }
        return null;
    }

    // Hauteur du sol (fond des lacs compris) : maillage du terrain ; relief : flatten(x, z) s'il est déjà calculé
    groundAt(x, z, lake = this.realMode ? null : this.lakeAt(x, z), relief) {
        if (this.ocean) return this.platformAt(x, z) ?? -this.ocean.depth;
        if (this.realMode) return this.real ? this._realSurface(x, z) - REAL_WATER_DEPTH * this.real.cover.waterAt(x, z) : this.flatHeight;
        const base = this._baseHeight(x, z, relief);
        if (!lake) return base;
        // Cuvette. s : distance à la rive (m, positive dehors). Pente douce de part et d'autre de la ligne d'eau (8 à 10 %) :
        // le maillage (une maille de ~16 m) la suit sans marches ; fond plat à LAKE_DEPTH, berge rejoignant le relief
        const dx = x - lake.x, dz = z - lake.z;
        const radius = lake.radius * this._lakeWobble(lake, Math.atan2(dz, dx));
        const s = Math.hypot(dx, dz) - radius;
        if (s < 0) return lake.level - Math.min(LAKE_DEPTH, 0.3 + -s * 0.2);
        const bank = lake.level + Math.min(s * 0.1, 1.5);
        const dry = Math.max(base, lake.level + 1.5);
        return bank + (dry - bank) * smoothstep(0, 0.35 * radius, s);
    }

    // Relief réel : altitude du sol (surface de l'eau comprise) ; zone aplanie (flatten = 0 : aérodrome) à flatHeight ;
    // hors de l'emprise, le bord rejoint des collines douces (sauf la mer, qui reste à son niveau) ; flat : flatten(x, z)
    // s'il est déjà calculé
    _realSurface(x, z, flat) {
        if (!this.real) return this.flatHeight;
        const relief = this.real.relief;
        let h = relief.heightAt(x, z);
        const out = relief.outside(x, z);
        if (out > 0 && h > 1) {
            const far = REAL_OUT_HEIGHT + 90 * this.noise.noise(x / 4000, z / 4000, 1.3) + 35 * this.noise.noise(x / 1300, z / 1300, 2.7);
            h += (far - h) * smoothstep(0, REAL_FADE_OUT, out);
        }
        const f = flat ?? this.flatten(x, z);
        return f < 1 ? this.flatHeight + (h - this.flatHeight) * f : h;
    }

    // Aspect du sol en (x, z) (Provence.js, COVER_LOOK : classe hors de l'occupation du sol -> « non renseigné »)
    _look(x, z) {
        const looks = this.coverLooks;
        if (!this.real || !looks) return looks?.[0] ?? { tint: [0, 0, 0], amount: 0 };
        return looks[this.real.cover.classAt(x, z)] ?? looks[0];
    }

    // Plans d'eau de tous les lacs (un seul maillage) : grille polaire jusqu'à 1,3 × le rayon (sous la berge relevée).
    // Chaque sommet porte la profondeur réelle de l'eau (niveau - fond, négative sur la berge) : l'eau s'efface exactement
    // là où le fond affleure (avant : fondu à un rayon fixe, un voile bleuté restait posé sur la pente de la rive)
    _createWater() {
        if (!this.lakes.length) return null;
        const SIDES = 72, RINGS = 28, positions = [], depth = [], indices = [];
        for (const lake of this.lakes) {
            const center = positions.length / 3;
            positions.push(lake.x, lake.level, lake.z);
            depth.push(lake.level - this.groundAt(lake.x, lake.z, lake));
            for (let r = 1; r <= RINGS; r++) {
                // Anneaux resserrés vers la rive (là où la profondeur varie vite)
                const t = Math.sqrt(r / RINGS);
                for (let a = 0; a < SIDES; a++) {
                    const angle = a / SIDES * Math.PI * 2, rim = t * 1.3 * lake.radius * this._lakeWobble(lake, angle);
                    const x = lake.x + Math.cos(angle) * rim, z = lake.z + Math.sin(angle) * rim;
                    positions.push(x, lake.level, z);
                    depth.push(lake.level - this.groundAt(x, z, this.lakeAt(x, z) ?? lake));
                }
            }
            const ring = (r, a) => center + 1 + (r - 1) * SIDES + (a % SIDES);
            for (let a = 0; a < SIDES; a++) {
                indices.push(center, ring(1, a + 1), ring(1, a));
                for (let r = 1; r < RINGS; r++) {
                    indices.push(ring(r, a), ring(r, a + 1), ring(r + 1, a));
                    indices.push(ring(r, a + 1), ring(r + 1, a + 1), ring(r + 1, a));
                }
            }
        }
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
        geometry.setAttribute('aDepth', new BufferAttribute(new Float32Array(depth), 1));
        geometry.setAttribute('normal', new BufferAttribute(new Float32Array(positions.length).map((v, i) => (i % 3 === 1 ? 1 : 0)), 3));
        geometry.setIndex(indices);
        geometry.computeBoundingSphere();
        const mesh = new Mesh(geometry, this._waterMaterial());
        mesh.name = 'lacs';
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        return mesh;
    }

    // Mer : un grand plan d'eau profonde (60 km de côté, au-delà du brouillard), opaque (aucun fond dessous à montrer).
    // Découpé en grille : mailles de 150 m sur la zone de jeu (±11 km), 1 km au-delà. Avant, deux triangles de 60 km :
    // la position interpolée sur ces triangles géants (vagues, reflet, dFdx) manquait de précision et la mer
    // tremblait quand la caméra bougeait
    _createSea() {
        const half = 30000, near = 11000;
        const axis = [];
        for (let c = -half; c < half; c += Math.abs(c) < near ? 150 : 1000) axis.push(c);
        axis.push(half);
        const n = axis.length;
        const positions = new Float32Array(n * n * 3), normals = new Float32Array(n * n * 3);
        for (let j = 0; j < n; j++) {
            for (let i = 0; i < n; i++) {
                const k = (j * n + i) * 3;
                positions[k] = axis[i];
                positions[k + 2] = axis[j];
                normals[k + 1] = 1;
            }
        }
        const index = new Uint32Array((n - 1) * (n - 1) * 6);
        let q = 0;
        for (let j = 0; j < n - 1; j++) {
            for (let i = 0; i < n - 1; i++) {
                const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
                index.set([a, c, b, b, c, d], q);
                q += 6;
            }
        }
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(positions, 3));
        geometry.setAttribute('aDepth', new BufferAttribute(new Float32Array(n * n).fill(this.ocean.depth), 1));
        geometry.setAttribute('normal', new BufferAttribute(normals, 3));
        geometry.setIndex(new BufferAttribute(index, 1));
        geometry.computeBoundingSphere();
        const material = this._waterMaterial();
        material.color.set(0x123a52);
        material.transparent = false;
        const mesh = new Mesh(geometry, material);
        mesh.name = 'mer';
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        return mesh;
    }

    // Eau : bleu profond vue de haut, reflet du ciel à l'horizon (Fresnel, couleur du brouillard = horizon), petites
    // vagues qui animent le reflet du soleil (voir animate)
    _waterMaterial() {
        // Rive : l'eau s'efface en transparence juste avant (fond peu profond visible). Sans ce fondu, vu de loin, l'eau et
        // le sol presque au même niveau se disputaient l'écran (bord qui tremble) et le bord net crénelait. Repoussée un
        // peu en profondeur : près de la rive, le sol passe devant. Recul proportionnel à la distance (0,05 %, voir
        // project_vertex) et non polygonOffset : ses « units » valent ~d² (précision du tampon de profondeur), soit ~5 m à
        // 1,5 km -> l'eau passait derrière le fond du lac (8 m plus bas) par bandes (pas de « factor » non plus : il
        // grandit avec l'angle de vue)
        const material = new MeshStandardMaterial({ color: 0x173f4d, roughness: 0.06, metalness: 0, transparent: true });
        const time = this._waterTime;
        material.onBeforeCompile = (shader) => {
            shader.uniforms.uWaterTime = time;
            shader.vertexShader = shader.vertexShader
                .replace('#include <common>', `#include <common>
                    attribute float aDepth;
                    varying float vDepth;
                    varying vec3 vWaterPos;`)
                .replace('#include <begin_vertex>', `#include <begin_vertex>
                    vDepth = aDepth;
                    vWaterPos = (modelMatrix * vec4(position, 1.0)).xyz;`)
                .replace('#include <project_vertex>', `#include <project_vertex>
                    gl_Position = projectionMatrix * vec4(mvPosition.xyz * 1.0005, 1.0);`);
            shader.fragmentShader = shader.fragmentShader
                .replace('#include <common>', `#include <common>
                    uniform float uWaterTime;
                    varying float vDepth;
                    varying vec3 vWaterPos;
                    // Pente d'une vague : direction, longueur d'onde (m), vitesse, amplitude de pente
                    // Taille d'un pixel sur l'eau (m) : une vague plus courte que ~3 pixels est effacée (sinon, de loin, elle
                    // scintille et dessine des moirés)
                    float waterFoot;
                    vec2 wave(vec2 p, vec2 dir, float length, float speed, float slope) {
                        float k = 6.2832 / length;
                        float fade = 1.0 - smoothstep(length * 0.04, length * 0.18, waterFoot);
                        return dir * slope * fade * cos(dot(dir, p) * k + uWaterTime * speed);
                    }`)
                // De loin, l'eau devient moins lisse : le reflet du soleil s'étale au lieu de scintiller
                .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
                    waterFoot = max(length(dFdx(vWaterPos.xz)), length(dFdy(vWaterPos.xz)));
                    roughnessFactor = mix(roughnessFactor, 0.5, smoothstep(0.08, 1.2, waterFoot));`)
                .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
                    vec2 waterSlope = wave(vWaterPos.xz, vec2(0.8, 0.6), 9.0, 1.7, 0.035)
                        + wave(vWaterPos.xz, vec2(-0.5, 0.87), 5.3, 2.3, 0.03)
                        + wave(vWaterPos.xz, vec2(0.17, -0.98), 3.1, 3.1, 0.022)
                        + wave(vWaterPos.xz, vec2(-0.94, -0.34), 17.0, 1.1, 0.03);
                    vec3 waterNormal = normalize(vec3(-waterSlope.x, 1.0, -waterSlope.y));
                    normal = normalize((viewMatrix * vec4(waterNormal, 0.0)).xyz);`)
                .replace('#include <opaque_fragment>', `
                    vec3 waterView = normalize(cameraPosition - vWaterPos);
                    float fresnel = 0.03 + 0.97 * pow(1.0 - clamp(dot(waterNormal, waterView), 0.0, 1.0), 5.0);
                    #ifdef USE_FOG
                        vec3 waterSky = fogColor;
                        // (atmosphère physique : ciel calculé dans la direction réfléchie ; la couleur fixe du brouillard,
                        // plus claire que l'horizon une fois exposée, donnait une mer pâle, plus claire que le ciel)
                        if (uAtmoMode > 0.5) {
                            vec3 waterRefl = reflect(-waterView, waterNormal);
                            waterRefl.y = max(waterRefl.y, 0.0105);
                            waterSky = mix(atmoSkyTexel(atmoSkyUV(normalize(waterRefl), uAtmoSun)) * uAtmoHaze.w, fogColor, uAtmoHaze.z);
                        }
                    #else
                        vec3 waterSky = vec3(0.62, 0.72, 0.8);
                    #endif
                    outgoingLight = mix(outgoingLight, waterSky * 0.9, clamp(fresnel, 0.0, 0.9));
                    // Hauts-fonds clairs et transparents (on voit le fond), eau profonde sombre et presque opaque ; rien
                    // là où le fond affleure (ligne d'eau sur la berge)
                    float waterDeep = smoothstep(0.4, 6.0, vDepth);
                    outgoingLight = mix(outgoingLight * vec3(0.9, 1.25, 1.15), outgoingLight, waterDeep);
                    diffuseColor.a *= smoothstep(0.02, 0.6, vDepth) * mix(0.42, 0.95, waterDeep);
                    #include <opaque_fragment>`);
        };
        return material;
    }

    // Vagues des lacs (time : s)
    animate(time) {
        if (this._waterTime) this._waterTime.value = time;
    }

    // Bord irrégulier d'un lac : rayon relatif selon la direction (ne dépend que de l'angle)
    _lakeWobble(lake, angle) {
        return 1 + 0.2 * this.noise.noise(Math.cos(angle) * 1.4, Math.sin(angle) * 1.4, lake.seed)
            + 0.08 * this.noise.noise(Math.cos(angle) * 4, Math.sin(angle) * 4, lake.seed + 2);
    }

    // Relief sans les lacs ; relief : flatten(x, z) s'il est déjà calculé
    _baseHeight(x, z, relief = this.flatten(x, z)) {
        if (relief <= 0) return 0;
        const r = Math.hypot(x, z);

        // Collines : bruit doux
        let hills = 0, amp = 1, freq = 1 / 250;
        for (let o = 0; o < 3; o++) {
            hills += this.noise.noise(x * freq, z * freq, 0.5) * amp;
            amp *= 0.5; freq *= 2;
        }

        // Montagnes (pas calculées au fond des vallées). Massifs : bruit doux élevé au carré, sommets isolés et vallées
        // ouvertes entre eux ; crêtes et ravines (bruit "en crêtes") seulement sur les hauteurs. Avant, le bruit en
        // crêtes seul donnait un plateau en nid d'abeille, criblé de cuvettes fermées
        const valley = this._clearingFactor(x, z) * smoothstep(this.mountainStart, this.mountainFull, r);
        let mountains = 0;
        if (valley > 0) {
            let massif = 0, total = 0;
            amp = 1; freq = 1 / 1800;
            for (let o = 0; o < 3; o++) {
                massif += this.noise.noise(x * freq, z * freq, 7.3) * amp;
                total += amp;
                amp *= 0.5; freq *= 2;
            }
            massif = smoothstep(-0.5, 0.42, massif / total);   // rarement saturé : pas de sommet plat
            let ridges = 0;
            total = 0;
            amp = 1; freq = 1 / 450;
            for (let o = 0; o < 4; o++) {
                const ridge = 1 - Math.abs(this.noise.noise(x * freq, z * freq, 3.9));
                ridges += ridge * ridge * amp;
                total += amp;
                amp *= 0.5; freq *= 2;
            }
            ridges /= total;
            // Contreforts : bosses arrondies entre les massifs (pas de fond de vallée parfaitement plat)
            const foothills = Math.max(0, this.noise.noise(x / 380, z / 380, 5.2) + 0.5 * this.noise.noise(x / 170, z / 170, 6.4) + 0.15);
            mountains = Math.pow(massif, 1.6) * (0.55 + 0.9 * ridges * massif) + 0.22 * foothills * (1 - massif);
        }

        // Ondulations : grandes collines arrondies (pentes douces, herbe), effacées aux abords des aérodromes
        const around = this.dips(x, z);
        const rolling = around > 0 ? (this.noise.noise(x / 1300, z / 1300, 2.1) + 0.35 * this.noise.noise(x / 560, z / 560, 4.6) + 0.25)
            * this.rolling * around : 0;
        let height = relief * (hills * this.hillHeight * smoothstep(this.flatRadius, this.flatRadius * 4, r)
            + mountains * this.mountainHeight * valley + rolling);
        if (height < 0) height *= around;
        // Couloirs d'approche : le relief ne dépasse pas le plafond (raccord adouci sur 30 m), sans jamais creuser
        // sous le niveau de la piste (sinon talus le long de la piste et au bout des seuils)
        const cap = this.limit(x, z);
        if (cap === Infinity) return height;
        // Sous le plafond : creux et bosses, plus marqués loin du seuil où le plafond est haut (avant : relief rabattu
        // en un plan incliné parfaitement lisse). Les bosses ne font que creuser : le couloir reste dégagé
        let bumps = 0.5;
        amp = 0.7; freq = 1 / 300;
        for (let o = 0; o < 4; o++) {
            bumps += this.noise.noise(x * freq, z * freq, 8.8 + o) * amp;
            amp *= 0.55; freq *= 2.3;
        }
        const rough = Math.min(60, Math.max(0, cap + 15) * 0.5) * Math.min(1, Math.max(0, bumps));
        return Math.max(softMin(height, cap - rough, 30), Math.min(height, 0));
    }

    // 0 au fond des vallées des pistes, 1 hors des vallées (montagnes normales), fondu sur leurs bords
    _clearingFactor(x, z) {
        let factor = 1;
        for (const c of this.clearings) {
            const dx = (x - c.x) / c.rx, dz = (z - c.z) / c.rz;
            const d = Math.hypot(dx, dz);
            if (d > 2) continue;
            // Bord irrégulier : rayon qui varie avec la direction (grandes et petites ondulations) et le lieu
            const angle = Math.atan2(dz, dx);
            const wobble = 1 + 0.22 * this.noise.noise(Math.cos(angle) * 1.6, Math.sin(angle) * 1.6, 3.7)
                + 0.1 * this.noise.noise(x / 300, z / 300, 9.1);
            factor = Math.min(factor, smoothstep(0.75, 1.3, d / wobble));
        }
        return factor;
    }

    _createMaterial(renderer, { snowHeight, tile, grassTint, cover = false }) {
        const textures = {};
        for (const [name, url] of Object.entries(TEXTURES)) {
            textures[name] = loadTexture('terrain', url, (texture) => {
                texture.colorSpace = SRGBColorSpace;
                texture.wrapS = texture.wrapT = RepeatWrapping;
                texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy()); // au-delà : coûteux en plein écran (6 lectures de texture par pixel), gain à peine visible
            });
        }

        const material = new MeshStandardMaterial({ roughness: 1 });
        // Relief réel : couleur du sol selon l'occupation du sol (attributs aCover, aCoverExtra : voir _createTile) ; un seul
        // matériau par carte, les autres cartes gardent exactement leur shader
        if (cover) material.defines = { TERRAIN_COVER: '' };
        const tint = new Vector3(...[16, 8, 0].map((shift) => ((grassTint >> shift) & 0xff) / 255));

        // Mélange herbe / roche / neige selon la pente et l'altitude
        material.onBeforeCompile = (shader) => {
            Object.assign(shader.uniforms, {
                tReliefShadow: this._reliefShadow.texture,
                uReliefBox: this._reliefShadow.box,
                uReliefSun: this._reliefShadow.sun,
                tCloudShadow: this._cloudShadow.texture,
                uCloudShadow: this._cloudShadow.box,
                tGrass: { value: textures.grass },
                tRock: { value: textures.rock },
                tSnow: { value: textures.snow },
                uGrassTint: { value: tint },
                uTile: { value: tile },
                uSnowHeight: { value: snowHeight },
                uWaterTime: this._waterTime,
                tFarmMask: this._farmMask,
                uFarmMaskScale: { value: 1 / this.size },
            });

            shader.vertexShader = shader.vertexShader
                .replace('#include <common>', `#include <common>
                    attribute float aLakeDepth;
                    attribute float aFarm;
                    varying float vLakeDepth;
                    varying float vFarm;
                    varying vec3 vTerrainPos;
                    varying vec3 vTerrainNormal;
                    #ifdef TERRAIN_COVER
                        attribute vec4 aCover;
                        attribute vec2 aCoverExtra;
                        varying vec4 vCover;
                        varying vec2 vCoverExtra;
                    #endif`)
                .replace('#include <begin_vertex>', `#include <begin_vertex>
                    #ifdef TERRAIN_COVER
                        vCover = aCover;
                        vCoverExtra = aCoverExtra;
                    #endif
                    vLakeDepth = aLakeDepth;
                    vFarm = aFarm;
                    vTerrainPos = (modelMatrix * vec4(position, 1.0)).xyz;
                    vTerrainNormal = normalize(mat3(modelMatrix) * normal);`);

            shader.fragmentShader = shader.fragmentShader
                .replace('#include <lights_pars_begin>', `#include <lights_pars_begin>
                    ${RELIEF_FUNCS_GLSL}
                    ${CLOUD_SHADOW_GLSL}`)
                .replace('#include <lights_fragment_begin>', `${RELIEF_APPLY_GLSL}
                    #include <lights_fragment_begin>`)
                .replace('#include <common>', `#include <common>
                    uniform sampler2D tReliefShadow;
                    uniform vec4 uReliefBox;
                    uniform vec3 uReliefSun;
                    uniform sampler2D tCloudShadow;
                    uniform vec4 uCloudShadow;
                    uniform sampler2D tGrass;
                    uniform sampler2D tRock;
                    uniform sampler2D tSnow;
                    uniform vec3 uGrassTint;
                    uniform float uTile;
                    uniform float uSnowHeight;
                    uniform float uWaterTime;
                    uniform sampler2D tFarmMask;
                    uniform float uFarmMaskScale;
                    varying float vLakeDepth;
                    varying float vFarm;
                    varying vec3 vTerrainPos;
                    varying vec3 vTerrainNormal;
                    #ifdef TERRAIN_COVER
                        varying vec4 vCover;        // occupation du sol : couleur (rgb), part de cette couleur (a)
                        varying vec2 vCoverExtra;   // part d'eau, part de roche
                    #endif

                    // Hasard reproductible (0 -> 1) d'une cellule, sans sin() (précision des GPU mobiles)
                    float terrainHash(vec2 p) {
                        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
                        p3 += dot(p3, p3.yzx + 33.33);
                        return fract((p3.x + p3.y) * p3.z);
                    }
                    // Bruit de valeur lissé (0 -> 1) : grandes taches de couleur des prairies
                    float terrainNoise(vec2 p) {
                        vec2 i = floor(p), f = fract(p);
                        f = f * f * (3.0 - 2.0 * f);
                        return mix(mix(terrainHash(i), terrainHash(i + vec2(1.0, 0.0)), f.x),
                            mix(terrainHash(i + vec2(0.0, 1.0)), terrainHash(i + vec2(1.0, 1.0)), f.x), f.y);
                    }

                    // Couleur de l'herbe, détail de la photo gardé mais teinte réaliste (vue d'avion : vert terne, varié) :
                    // - prairies : taches d'herbe grasse, sèche et sombre (bruit à 2 échelles, ~700 m et ~170 m) ;
                    // - terres cultivées (vFarm, fonds de vallée plats) : parcelles de 120 à 330 m en rangées (champs verts,
                    //   blé mûr, labours avec sillons, chaume, colza), bordées de haies sombres.
                    // Tout en calcul (aucune texture de plus) ; fins détails (haies, sillons) fondus au loin, où un pixel
                    // couvre plusieurs mètres (pas de moirage)
                    vec3 grassColor(vec3 photo, vec3 pos, float footprint) {
                        float detail = clamp(dot(photo, vec3(0.3, 0.59, 0.11)) * 9.0, 0.5, 1.6);
                        vec2 p = pos.xz;
                        float n = terrainNoise(p / 700.0) * 0.65 + terrainNoise(p / 170.0 + 17.0) * 0.35;
                        vec3 meadow = mix(vec3(0.052, 0.088, 0.027), vec3(0.090, 0.126, 0.040), smoothstep(0.30, 0.50, n));
                        meadow = mix(meadow, vec3(0.135, 0.135, 0.065), smoothstep(0.58, 0.80, n));   // herbe sèche
                        vec3 color = meadow;
                        // Terres cultivées, sauf sous les villages et les bois (carte lue sans dérivées : dans un "if")
                        float farmland = vFarm > 0.01 ? vFarm * (1.0 - textureLod(tFarmMask, pos.xz * uFarmMaskScale + 0.5, 0.0).r) : 0.0;
                        if (farmland > 0.01) {
                            // Grille de parcelles tournée (pas dans l'axe des pistes), bords légèrement ondulés
                            vec2 q = mat2(0.906, 0.423, -0.423, 0.906) * p;
                            q += 14.0 * vec2(sin(q.y * 0.0093), sin(q.x * 0.0107));
                            float rowSize = 190.0;
                            float row = floor(q.y / rowSize);
                            float width = mix(120.0, 330.0, terrainHash(vec2(row, 3.7)));
                            float along = q.x + terrainHash(vec2(row, 9.1)) * width;
                            float column = floor(along / width);
                            float kind = terrainHash(vec2(column, row));
                            vec2 local = vec2(fract(along / width) * width, fract(q.y / rowSize) * rowSize);
                            float edge = min(min(local.x, width - local.x), min(local.y, rowSize - local.y));
                            vec3 field = kind < 0.32 ? vec3(0.070, 0.125, 0.026)          // culture verte
                                : kind < 0.48 ? vec3(0.200, 0.165, 0.070)                 // blé mûr
                                : kind < 0.64 ? vec3(0.105, 0.080, 0.050)                 // labour
                                : kind < 0.80 ? vec3(0.165, 0.150, 0.090)                 // chaume
                                : kind < 0.84 ? vec3(0.220, 0.205, 0.045)                 // colza
                                : meadow;                                                  // pâture
                            float fine = 1.0 - smoothstep(0.6, 2.5, footprint);
                            // Sillons (labours, chaume) : lignes tous les 3 m dans la longueur de la parcelle
                            if (kind >= 0.50 && kind < 0.82) field *= 1.0 - 0.22 * fine * smoothstep(0.3, 1.0, abs(sin(local.y * 1.05)));
                            // Haie ou chemin au bord : bande sombre de ~4 m (au loin : teinte moyenne)
                            float hedge = (1.0 - smoothstep(2.0, 4.0 + footprint, edge)) * mix(0.25, 1.0, fine);
                            field = mix(field, vec3(0.030, 0.050, 0.020), hedge * step(0.5, terrainHash(vec2(column, row) + 5.3)) * 0.85);
                            color = mix(meadow, field, farmland);
                        }
                        #ifdef TERRAIN_COVER
                            // Couleur de l'occupation du sol (garrigue, bois, villes…) sur l'herbe, détail de la photo gardé
                            color = mix(color, vCover.rgb * (0.85 + 0.3 * terrainNoise(p / 90.0 + 3.1)), vCover.a);
                        #endif
                        return color * detail;
                    }

                    // Deux échelles mélangées pour casser la répétition vue de haut.
                    // Dérivées explicites (textureGrad) : la lecture peut se faire dans un "if"
                    vec3 terrainSample(sampler2D tex, vec2 uv, vec2 dx, vec2 dy) {
                        return mix(textureGrad(tex, uv, dx, dy).rgb, textureGrad(tex, uv * 0.13, dx * 0.13, dy * 0.13).rgb, 0.5);
                    }

                    // Roche en projection triplanaire : plaquée vue de dessus, la texture s'étirait en traînées sur les
                    // pentes raides. Poids très contrastés : un seul plan lu sur la plupart des pixels, deux dans les
                    // transitions (les plans de poids négligeable ne sont pas lus)
                    vec3 rockSample(sampler2D tex, vec3 pos, vec3 n, vec3 dx, vec3 dy) {
                        vec3 w = pow(abs(n), vec3(8.0));
                        w = max(w / (w.x + w.y + w.z) - 0.05, 0.0);
                        w /= w.x + w.y + w.z;
                        vec3 color = vec3(0.0);
                        if (w.x > 0.0) color += w.x * terrainSample(tex, pos.zy, dx.zy, dy.zy);
                        if (w.y > 0.0) color += w.y * terrainSample(tex, pos.xz, dx.xz, dy.xz);
                        if (w.z > 0.0) color += w.z * terrainSample(tex, pos.xy, dx.xy, dy.xy);
                        // Un peu désaturée et grisée : roche de montagne, raccord avec la neige
                        return mix(color, vec3(dot(color, vec3(0.3, 0.55, 0.15))), 0.45) * 1.1;
                    }`)
                .replace('#include <map_fragment>', `
                    vec2 terrainUv = vTerrainPos.xz / uTile;
                    vec2 uvDx = dFdx(terrainUv), uvDy = dFdy(terrainUv);
                    vec3 rockPos = vTerrainPos / uTile;
                    vec3 rockDx = dFdx(rockPos), rockDy = dFdy(rockPos);   // hors des "if" (dérivées)
                    vec3 terrainNormal = normalize(vTerrainNormal);

                    float slope = 1.0 - terrainNormal.y;
                    float rockAmount = clamp(smoothstep(0.12, 0.3, slope)
                        + smoothstep(uSnowHeight * 0.4, uSnowHeight * 0.8, vTerrainPos.y), 0.0, 1.0);
                    #ifdef TERRAIN_COVER
                        // Relief réel : roche nue de l'occupation du sol (barres, éboulis), pentes raides un peu moins
                        // minérales (garrigue et pins s'accrochent aux versants)
                        rockAmount = clamp(smoothstep(0.2, 0.42, slope) + vCoverExtra.y * 0.85, 0.0, 1.0) * (1.0 - vCoverExtra.x);
                    #endif
                    float snowAmount = smoothstep(uSnowHeight, uSnowHeight + 40.0, vTerrainPos.y)
                        * (1.0 - smoothstep(0.35, 0.6, slope));

                    // Herbe / roche / neige : chaque texture n'est lue que là où elle est visible
                    // (la plaine ne lit que l'herbe : 2 lectures au lieu de 6)
                    float grassWeight = (1.0 - rockAmount) * (1.0 - snowAmount);
                    float rockWeight = rockAmount * (1.0 - snowAmount);
                    vec3 terrainColor = vec3(0.0);
                    if (grassWeight > 0.0) {
                        vec3 grass = terrainSample(tGrass, terrainUv, uvDx, uvDy);
                        float footprint = length(vec2(length(uvDx), length(uvDy))) * uTile;   // m couverts par un pixel
                        terrainColor += grassWeight * grassColor(grass, vTerrainPos, footprint);
                    }
                    if (rockWeight > 0.0) terrainColor += rockWeight * rockSample(tRock, rockPos, terrainNormal, rockDx, rockDy);
                    if (snowAmount > 0.0) terrainColor += snowAmount * terrainSample(tSnow, terrainUv, uvDx, uvDy);
                    #ifdef TERRAIN_COVER
                        // Eau (lacs, étang de Berre, mer) : bleu profond vu de haut, reflet du ciel en rasant (Fresnel, couleur
                        // du brouillard = horizon), comme l'eau des lacs du jeu ; le sol dessine lui-même sa surface
                        float coverWater = smoothstep(0.35, 0.65, vCoverExtra.x);
                        if (coverWater > 0.0) {
                            vec3 toEye = normalize(cameraPosition - vTerrainPos);
                            float fresnel = 0.03 + 0.97 * pow(1.0 - clamp(toEye.y, 0.0, 1.0), 5.0);
                            #ifdef USE_FOG
                                vec3 skyTint = fogColor;
                            #else
                                vec3 skyTint = vec3(0.62, 0.72, 0.8);
                            #endif
                            vec3 water = mix(vec3(0.0086, 0.0497, 0.0742), skyTint * 0.55, clamp(fresnel, 0.0, 0.85));
                            terrainColor = mix(terrainColor, water, coverWater);
                        }
                    #endif

                    // Fond des lacs : sable et vase, taches d'algues, reflets ondulants de la lumière à travers les vagues ;
                    // plus sombre et bleu-vert avec la profondeur
                    float lakeDepth = vLakeDepth;   // (calculée par sommet, dans la vraie rive : voir _createTile)
                    float underwater = smoothstep(-0.3, 0.5, lakeDepth);
                    if (underwater > 0.0) {
                        float grain = dot(terrainSample(tGrass, terrainUv * 0.7, uvDx * 0.7, uvDy * 0.7), vec3(0.33));
                        vec3 sand = vec3(0.62, 0.56, 0.42) * (0.75 + 0.6 * grain);
                        float algae = smoothstep(0.45, 0.62, dot(terrainSample(tGrass, terrainUv * 0.09, uvDx * 0.09, uvDy * 0.09), vec3(0.33)) + 0.15 * grain);
                        vec3 bed = mix(sand, vec3(0.2, 0.3, 0.16), algae * smoothstep(0.8, 3.0, lakeDepth));
                        vec2 cp = vTerrainPos.xz * 0.55;
                        float caustic = pow(abs(sin(cp.x + uWaterTime * 0.9 + sin(cp.y * 0.8 - uWaterTime * 0.6) * 1.4)
                            * sin(cp.y * 1.1 - uWaterTime * 0.7 + sin(cp.x * 0.7 + uWaterTime * 0.8) * 1.2)), 8.0);
                        bed += vec3(0.5, 0.55, 0.45) * caustic * (1.0 - smoothstep(0.5, 5.0, lakeDepth)) * (1.0 - smoothstep(0.02, 0.4, length(uvDx)));
                        bed *= mix(vec3(1.0), vec3(0.45, 0.62, 0.66), smoothstep(0.0, ${LAKE_DEPTH}.0, lakeDepth));
                        // Très loin (> ~2 km), la précision du tampon de profondeur ne sépare plus le fond de l'eau, 8 m
                        // au-dessus : le fond profond prend la couleur de l'eau, il ne perce plus en bandes claires
                        float bedFar = smoothstep(1500.0, 2500.0, distance(vTerrainPos, cameraPosition)) * smoothstep(1.0, 3.0, lakeDepth);
                        bed = mix(bed, vec3(0.0086, 0.0497, 0.0742), bedFar);   // (couleur de l'eau, 0x173f4d en linéaire)
                        terrainColor = mix(terrainColor, bed, underwater);
                    }
                    diffuseColor.rgb *= terrainColor;`);
        };
        return material;
    }
}

export { Terrain };
