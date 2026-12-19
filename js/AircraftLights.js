import {
    AdditiveBlending,
    Color,
    ConeGeometry,
    DoubleSide,
    Group,
    MathUtils,
    Mesh,
    MeshStandardMaterial,
    SphereGeometry,
    SpotLight,
    PointLight,
    CylinderGeometry,
    Raycaster,
    ShaderMaterial,
    Sprite,
    SpriteMaterial,
    Vector3
} from 'three';
import { flareTexture } from './LightFlare.js';
import { AIRCRAFT_SCALE } from './C172Model.js';
import { markOverlay } from './Overlay.js';   // (dessinés après les nuages volumiques)
import { repairZeroNormals } from './Normals.js';

// Feux extérieurs du Cessna, placés sur le modèle (repère avion : x à droite, y en haut, -z vers l'avant).
// Feux de navigation directionnels (règles OACI) : rouge à gauche et vert à droite visibles de l'avant
// jusqu'à 110° sur leur côté, blanc de queue visible de l'arrière (les 140° restants).
const deg = MathUtils.degToRad;
// Positions : les feux du modèle (C172Model.js, repère avion avant agrandissement). mesh : pièces du modèle qui
// servent de verre (elles s'allument) ; rudder : feu porté par la gouverne de direction (il la suit quand elle braque)
// Feux de navigation de bout d'aile : remontés de NAV_LIFT (verres du modèle compris), au niveau des strobes
const NAV_LIFT = 0.01;
const LIGHTS = [
    { kind: 'nav',     color: 0xff2414, position: [-5.64, 1.165 + NAV_LIFT, -2.086], sector: [deg(-110), deg(4)],  size: 1.1, mesh: ['LeftNavLight'], lift: NAV_LIFT },
    { kind: 'nav',     color: 0x18ff3c, position: [5.641, 1.169 + NAV_LIFT, -2.087], sector: [deg(-4), deg(110)],  size: 1.1, mesh: ['RightNavLight'], lift: NAV_LIFT },
    // Feu de queue : au bord de fuite de la gouverne de direction
    { kind: 'nav',     color: 0xffffff, position: [0, 1.612, 3.85],      sector: [deg(110), deg(250)], size: 0.8, mesh: ['RearNavLight'], rudder: true },
    // Anticollision : au sommet de la dérive (partie fixe, au-dessus de la gouverne)
    { kind: 'beacon',  color: 0xff1a0a, position: [0, 1.69, 3.27],                                      size: 1.6 },
    // Strobes : verre clair à part, en goutte, sur le flanc du saumon juste derrière le feu de navigation (comme sur
    // les Cessna 172) ; luminaire ajouté au modèle (voir strobeFixture)
    { kind: 'strobe',  color: 0xf2f6ff, position: [-5.652, 1.172, -1.94],                               size: 3.2 },
    { kind: 'strobe',  color: 0xf2f6ff, position: [5.652, 1.172, -1.94],                                size: 3.2 },
    // Phares dans le bord d'attaque de l'aile gauche : atterrissage (extérieur, faisceau étroit vers l'avant) et
    // roulage (intérieur, faisceau large)
    { kind: 'landing', color: 0xfff4dc, position: [-2.92, 1.143, -2.28],                                size: 3.5, mesh: ['lightlanding'] },
    { kind: 'taxi',    color: 0xfff4dc, position: [-2.807, 1.14, -2.282],                               size: 2.6, mesh: ['lighttaxi'] },
];
// Disposition des feux d'un avion : feux (ci-dessus), agrandissement du modèle, lumière de l'anticollision, faisceaux
// des phares (position de départ). Celle du Cessna par défaut ; celle du F-15 : voir F15Model.js
const CESSNA_LAYOUT = {
    lights: LIGHTS, scale: AIRCRAFT_SCALE, beaconLight: [0, 1.74, 3.27],
    beam: [-2.92, 1.14, -2.4], taxiBeam: [-2.807, 1.14, -2.4],
};
const SECTOR_FADE = deg(4);     // fondu aux limites de secteur, à l'intérieur : rien au-delà de la limite (110° / 140°)

// Verre des feux du modèle : teinté à la couleur du feu (rouge ou vert profond de jour, éclairci il paraissait
// saumon), lumineux quand le feu éclaire l'observateur (émissif, capté par le halo)
function lensMaterial(color) {
    return new MeshStandardMaterial({
        color: new Color(color).multiplyScalar(0.7), emissive: color, emissiveIntensity: 0.1,
        roughness: 0.12, metalness: 0,
    });
}

// Strobe de bout d'aile : embase grise plate contre le saumon, verre clair bombé et allongé dans le sens de la corde
// (pointe vers l'arrière). Repère avion (avant agrandissement) ; side : -1 gauche, 1 droite. Rend le matériau du verre
function strobeFixture(group, position, side) {
    const fixture = new Group();
    fixture.position.fromArray(position);
    const base = new Mesh(new SphereGeometry(1, 24, 12), new MeshStandardMaterial({ color: 0xc4c8cc, roughness: 0.3, metalness: 0.2 }));
    base.scale.set(0.004, 0.026, 0.06);
    const lens = new Mesh(new SphereGeometry(1, 28, 16), new MeshStandardMaterial({
        color: 0xe9eef2, emissive: 0xf2f6ff, emissiveIntensity: 0.1, roughness: 0.05, metalness: 0,
        transparent: true, opacity: 0.85,
    }));
    lens.scale.set(0.014, 0.019, 0.05);
    lens.position.set(side * 0.003, 0, 0.004);
    // Bulbe vers l'avant, pointe vers l'arrière : la moitié arrière du verre est étirée
    const position_ = lens.geometry.attributes.position;
    for (let i = 0; i < position_.count; i++) {
        const z = position_.getZ(i);
        if (z > 0) position_.setZ(i, z * 1.5);
    }
    lens.geometry.computeVertexNormals();
    repairZeroNormals(lens.geometry);   // (pôles de la sphère : triangles plats, normales nulles -> points NaN)
    base.position.x = -side * 0.003;
    fixture.add(base, lens);
    group.add(fixture);
    return lens.material;
}

// Feu anticollision (beacon) sur le sommet de la dérive : embase métallique, dôme rouge transparent, ampoule et
// réflecteur fixe derrière elle (feu à double éclat, voir beaconOn). Remplace le petit dôme du modèle. Rend { reflector, glows }
function beaconFixture(group, position) {
    const fixture = new Group();
    fixture.position.set(position[0], 1.668, position[2]);
    const metal = new MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.3, metalness: 0.7 });
    const base = new Mesh(new CylinderGeometry(0.03, 0.036, 0.012, 24), metal);
    base.position.y = 0.006;
    const domeMaterial = new MeshStandardMaterial({ color: 0xc81a10, emissive: 0xff1a0a, emissiveIntensity: 0.1, roughness: 0.08,
        transparent: true, opacity: 0.7, depthWrite: false });
    const wall = new Mesh(new CylinderGeometry(0.025, 0.027, 0.03, 28, 1, true), domeMaterial);
    wall.position.y = 0.027;
    const cap = new Mesh(new SphereGeometry(0.025, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2), domeMaterial);
    cap.position.y = 0.042;
    wall.renderOrder = cap.renderOrder = 1;
    const bulbMaterial = new MeshStandardMaterial({ color: 0xffd8c8, emissive: 0xff3a20, emissiveIntensity: 0.1 });
    const bulb = new Mesh(new SphereGeometry(0.006, 12, 8), bulbMaterial);
    bulb.position.y = 0.03;
    // Réflecteur : coque derrière l'ampoule, ouverture vers +z (vers l'arrière)
    const reflector = new Group();
    reflector.position.y = 0.03;
    const shell = new Mesh(new CylinderGeometry(0.017, 0.017, 0.024, 16, 1, true, Math.PI / 2, Math.PI),
        new MeshStandardMaterial({ color: 0xe8ecef, roughness: 0.15, metalness: 0.9, side: DoubleSide }));
    reflector.add(shell);
    fixture.add(base, reflector, bulb, wall, cap);
    group.add(fixture);
    return { reflector, glows: [domeMaterial, bulbMaterial] };
}

// Feu anticollision : double éclat bref toutes les 1,1 s (décalé des strobes). Partagé avec le bruitage (simulator.js)
const BEACON_PERIOD = 1.1;
function beaconOn(time) {
    const t = (time + 0.5) % BEACON_PERIOD;
    return t < 0.06 || (t > 0.17 && t < 0.23);
}

const _eye = new Vector3();
const _hinge = new Vector3();
const _worldLight = new Vector3();
const _ray = new Vector3();
const _raycaster = new Raycaster();
const _hits = [];
// Occultation des feux : un rayon de la caméra vers chaque feu, contre le modèle de l'avion (F-15 : ~90 000 triangles).
// Refait pour chaque feu une image sur OCCLUSION_FRAMES (les feux d'un même avion à tour de rôle) : le fondu de
// visibilité (~50 ms) masque l'écart ; au-delà de OCCLUSION_RANGE, l'avion ne fait que quelques pixels : pas de test
const OCCLUSION_FRAMES = 3;
const OCCLUSION_RANGE = 4000;     // m
const FLARE_OFFSET = 0.6;
// Lumière portée par les bouts d'aile (avion du joueur, la nuit) : lueur du feu de navigation en continu,
// éclair blanc du strobe qui éclaire le sol, les objets proches et l'avion (comme le phare)
const NAV_GLOW = 2.5;          // candelas : lueur rouge / verte sur le bout d'aile et le sol juste dessous
const STROBE_FLASH = 120;      // candelas : éclair du strobe
const TIP_LIGHT_RANGE = 40;    // portée (m)       // halo avancé vers la caméra : ne traverse pas l'aile ni le fuselage (m)

// (secteurs rouge et vert prolongés de 4° au-delà de l'axe : droit devant, les deux sont pleinement visibles)
// Visibilité d'un feu dans un secteur [début, fin] d'azimut (0 = droit devant, + = vers la droite), avec un fondu
// juste avant les limites (OACI : rouge à gauche et vert à droite de 0 à 110°, blanc de queue sur les 140° restants ;
// aucun ne déborde dans le secteur voisin)
function sectorVisibility(azimuth, [start, end]) {
    const center = (start + end) / 2, half = (end - start) / 2;
    const offset = Math.abs(MathUtils.euclideanModulo(azimuth - center + Math.PI, Math.PI * 2) - Math.PI);
    return 1 - MathUtils.smoothstep(offset, half - SECTOR_FADE, half);
}

// Faisceau du phare d'atterrissage : cône de lumière additive qui s'estompe avec la distance,
// visible la nuit (poussière, humidité de l'air). Légèrement incliné vers le sol.
// length, radius : longueur et rayon au bout du cône (m) ; tilt : angle sous l'horizon
function createBeam(length = 45, radius = 7, tilt = deg(2)) {
    const geometry = new ConeGeometry(radius, length, 24, 1, true);
    geometry.translate(0, -length / 2, 0);        // sommet du cône au phare
    geometry.rotateX(Math.PI / 2 - tilt);         // pointe vers l'avant (-z), un peu vers le bas (comme le SpotLight)
    const material = new ShaderMaterial({
        uniforms: { uLength: { value: length }, uStrength: { value: 0.11 } },
        vertexShader: /* glsl */`
            varying float vAlong;
            varying float vEdge;
            void main() {
                vAlong = length(position) / ${length.toFixed(1)};
                vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
                vec3 n = normalize(normalMatrix * normal);
                vEdge = abs(dot(n, normalize(-mvPosition.xyz)));   // bords du cône plus transparents
                gl_Position = projectionMatrix * mvPosition;
            }
        `,
        fragmentShader: /* glsl */`
            uniform float uStrength;
            varying float vAlong;
            varying float vEdge;
            void main() {
                // Apparaît à partir de quelques mètres du phare (pas de voile laiteux près de l'ampoule), s'estompe au loin
                float alpha = uStrength * smoothstep(0.02, 0.25, vAlong) * (1.0 - smoothstep(0.0, 1.0, vAlong)) * vEdge;
                gl_FragColor = vec4(vec3(1.0, 0.96, 0.86) * alpha, 1.0);
            }
        `,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: DoubleSide,
    });
    const beam = new Mesh(geometry, material);
    beam.frustumCulled = false;
    return beam;
}

class AircraftLights {
    // castLight : les bouts d'aile éclairent vraiment la scène (seulement pour l'avion du joueur : chaque lumière
    // alourdit le calcul de tous les matériaux)
    constructor(parent, { castLight = false, layout = CESSNA_LAYOUT } = {}) {
        this.parent = parent;
        this.group = new Group();
        this.group.scale.setScalar(layout.scale);   // positions : modèle avant agrandissement
        this.night = 0;
        this.landingLight = false;
        this.switches = null;   // interrupteurs (avion du joueur) ; null : tous les feux allumés, phare la nuit
        this.occluder = null;   // modèle de l'avion : un feu caché derrière lui n'a pas de halo
        this._lastTime = 0;
        this.lights = layout.lights.map((def) => {
            const position = new Vector3(...def.position);
            // Halo optique
            const flare = new Sprite(new SpriteMaterial({
                map: flareTexture(), color: def.color, blending: AdditiveBlending, transparent: true, depthWrite: false,
            }));
            flare.position.copy(position);
            this.group.add(markOverlay(flare));   // (halo devant les nuages volumiques : voir Overlay.js)
            // Feux portés par l'aile (bouts d'aile, phare) : recalés sur l'aile de la cabine en vue intérieure
            const wing = Math.abs(def.position[0]) > 2;
            // glows : matériaux des verres (feux du modèle, voir setOccluder ; strobes : leur propre verre)
            let glows = [];
            if (def.kind === 'strobe' && !def.mesh) glows = [strobeFixture(this.group, def.position, Math.sign(def.position[0]))];
            // (anticollision du modèle lui-même, def.mesh : son verre s'allume, pas de luminaire ajouté ; voir setOccluder)
            if (def.kind === 'beacon' && !def.mesh) {
                this.beaconFixture = beaconFixture(this.group, def.position);
                glows = this.beaconFixture.glows;
            }
            return { ...def, wing, base: position.clone(), position, glows, flare, baseColor: flare.material.color.clone(), visibility: 1 };
        });
        // Une lumière par bout d'aile : couleur du feu de navigation, blanche pendant l'éclat du strobe. Les feux sont
        // tournés vers l'extérieur : projecteur au faisceau très large (80° autour de l'axe) dirigé vers l'extérieur
        // de l'aile et un peu vers le bas ; il éclaire le sol et les objets à côté, pas le fuselage ni l'aile
        this.tipLights = !castLight ? [] : this.lights.filter((light) => light.kind === 'nav' && light.wing).map((nav) => {
            const side = Math.sign(nav.base.x);
            const light = new SpotLight(nav.color, 0, TIP_LIGHT_RANGE, MathUtils.degToRad(80), 0.6, 2);
            light.position.set(nav.base.x + side * 0.05, nav.base.y, nav.base.z);
            light.target.position.set(nav.base.x + side * 10, nav.base.y - 3, nav.base.z);
            light.visible = false;
            light.userData.navColor = new Color(nav.color);
            this.group.add(light, light.target);
            return light;
        });
        // Anticollision (avion du joueur, la nuit) : éclair rouge sur la dérive, le dessus du fuselage et le sol
        this.beaconLight = castLight && layout.beaconLight ? new PointLight(0xff2010, 0, 30, 2) : null;
        if (this.beaconLight) {
            this.beaconLight.position.fromArray(layout.beaconLight);
            this.beaconLight.visible = false;
            this.group.add(this.beaconLight);
        }
        // Faisceaux : atterrissage (long, étroit, presque à l'horizontale), roulage (court, large, plongeant)
        this.beam = markOverlay(createBeam());
        this.beam.position.fromArray(layout.beam);
        this.taxiBeam = markOverlay(createBeam(14, 6, deg(8)));
        this.taxiBeam.position.fromArray(layout.taxiBeam);
        this.taxiBeam.material.uniforms.uStrength.value = 0.05;
        for (const beam of [this.beam, this.taxiBeam]) {
            beam.visible = false;
            this.group.add(beam);
        }
        parent.add(this.group);
    }

    // night : 0 = jour (feux discrets), 1 = nuit (halos larges) ; landingLight : phare allumé
    setNight(night, landingLight = night >= 0.5) {
        this.night = night;
        this.landingLight = landingLight;
        this.beam.visible = this.taxiBeam.visible = landingLight;
        // De nuit seulement, comme le phare (voir simulator.js) : le jour, elles ne se verraient pas. La nuit, toujours
        // présentes (éteintes : intensité nulle, voir update) : un nombre de lumières qui change fait recompiler les
        // shaders de toute la scène (à-coup de plusieurs secondes à chaque interrupteur)
        this._setLightsPresent(night >= 0.5);
    }

    // Interrupteurs de la cabine : { nav, beacon, strobe, land }
    setSwitches(switches) {
        this.switches = switches;
        this.landingLight = switches.land;
        this.beam.visible = switches.land && this.night >= 0.5;
        this.taxiBeam.visible = switches.taxi && this.night >= 0.5;
        this._setLightsPresent(this.night >= 0.5);
    }

    // Lumières réelles (bouts d'aile, anticollision) présentes ou non : seulement selon la nuit, jamais selon les
    // interrupteurs (voir setNight)
    _setLightsPresent(present) {
        for (const light of this.tipLights) light.visible = present;
        if (this.beaconLight) this.beaconLight.visible = present;
    }

    // Feux perdus avec leur pièce (R44 : feu blanc de queue, bout de la poutre arraché par les pales, US-153) : plus de
    // halo ; test(light) choisit les feux (light.base : position dans le repère du modèle)
    setLost(test, lost) {
        for (const light of this.lights) if (test(light)) light.lost = lost;
    }

    // Lumières réelles de l'avion (précompilation des shaders de nuit, voir simulator.js)
    get castLights() {
        return [...this.tipLights, this.beaconLight].filter(Boolean);
    }

    // Vue cabine : les feux restent sur l'aile (la même que vue de l'extérieur) ; faisceau un peu plus discret vu
    // de la cabine (on est tout près du cône)
    setCabinView(cabin) {
        this._cabin = cabin;
        // Roulage : faisceau large et proche, plus discret (sinon, devant l'avion, on est dedans et l'image blanchit)
        // Vue cabine : on est juste derrière les faisceaux, leur voile couvrait la vue : à peine visibles
        this.beam.material.uniforms.uStrength.value = cabin ? 0.03 : 0.11;
        this.taxiBeam.material.uniforms.uStrength.value = cabin ? 0.012 : 0.05;
    }

    // Modèle de l'avion : il cache les feux qui sont derrière lui, et ses feux (verres) s'allument
    setOccluder(model) {
        this.occluder = model;
        for (const name of ['Beacon']) {
            const mesh = model.getObjectByName(name);
            if (mesh) mesh.visible = false;   // remplacé par beaconFixture
        }
        for (const light of this.lights) {
            if (!light.mesh) continue;
            light.glows = [];
            for (const name of light.mesh) {
                const mesh = model.getObjectByName(name);
                if (!mesh?.isMesh) continue;
                if (light.lift && !mesh.userData.lifted) {
                    mesh.position.y += light.lift;
                    mesh.userData.lifted = true;
                }
                mesh.material = lensMaterial(light.color);   // propre à ce feu (le matériau d'origine est partagé)
                light.glows.push(mesh.material);
                // Feu porté par une pièce mobile (phares du F-15 sur la jambe du train avant) : le halo suit son verre
                if (light.follow && !light.anchor) {
                    mesh.geometry.computeBoundingBox();
                    light.anchor = mesh;
                    light.anchorCenter = mesh.geometry.boundingBox.getCenter(new Vector3());
                }
            }
        }
    }

    // Gouverne de direction (pivot sur sa charnière, voir C172Model.js) : elle porte le feu de queue (le verre du modèle
    // y est rattaché ; ici, son halo la suit). L'anticollision est sur la partie fixe de la dérive
    setRudder(pivot) {
        this.rudder = pivot;
    }

    _followRudder() {
        const pivot = this.rudder;
        if (!pivot?.parent) return;
        // Charnière dans le repère des feux
        _hinge.copy(pivot.position);
        pivot.parent.localToWorld(_hinge);
        this.group.worldToLocal(_hinge);
        for (const light of this.lights) {
            if (!light.rudder) continue;
            light.position.copy(light.base).sub(_hinge).applyQuaternion(pivot.quaternion).add(_hinge);
        }
    }

    update(camera, time) {
        const delta = Math.min(0.1, Math.max(0, time - this._lastTime));
        this._lastTime = time;
        _eye.copy(camera.position);
        this.group.updateWorldMatrix(true, false);
        this.group.worldToLocal(_eye);                      // repère des feux (agrandi avec l'avion)
        const occluder = this._cabin ? null : this.occluder; // pas de test en cabine (modèle caché, sauf l'hélice)
        const beacon = beaconOn(time);
        const strobe = time % 1.4;                          // strobes : double éclat toutes les 1,4 s
        const strobeOn = strobe < 0.05 || (strobe > 0.16 && strobe < 0.21);
        const sw = this.switches ?? { nav: true, beacon: true, strobe: true, land: this.landingLight, taxi: this.landingLight };
        this._followRudder();
        for (const light of this.lights) {
            if (!light.anchor?.parent) continue;
            light.anchor.updateWorldMatrix(true, false);
            light.position.copy(light.anchorCenter).applyMatrix4(light.anchor.matrixWorld);
            this.group.worldToLocal(light.position);
        }
        if (this.beaconLight?.visible) {
            // Pas en vue cabine : la lumière traverse le toit (pas d'ombres) et faisait des éclairs rouges sur le tableau
            this.beaconLight.intensity = beacon && sw.beacon && !this._cabin ? 6 : 0;
        }
        for (const light of this.tipLights) {
            const flash = strobeOn && sw.strobe;
            if (flash) light.color.setRGB(1, 1, 1);
            else light.color.copy(light.userData.navColor);
            light.intensity = flash ? STROBE_FLASH : sw.nav ? NAV_GLOW : 0;
        }

        this._frame = (this._frame ?? 0) + 1;
        for (const [index, light] of this.lights.entries()) {
            // (feu perdu avec sa pièce : setLost)
            if (light.lost) {
                light.flare.visible = false;
                continue;
            }
            const toEye = _eye.clone().sub(light.position);
            const distance = toEye.length();
            let intensity;
            const enabled = light.kind === 'landing' ? sw.land : sw[light.kind];   // taxi : sw.taxi
            if (!enabled) {
                intensity = 0;
            } else if (light.kind === 'nav') {
                // Angle vu depuis le centre de l'avion, comme sur le schéma des secteurs : de près, depuis le bout d'aile, un
                // observateur droit devant serait de l'autre côté de l'axe et ne verrait ni le rouge ni le vert
                intensity = sectorVisibility(Math.atan2(_eye.x, -_eye.z), light.sector);
            } else if (light.kind === 'landing' || light.kind === 'taxi') {
                // Faisceau vers l'avant : éblouit quand on est dans l'axe, invisible de côté et de l'arrière (roulage :
                // faisceau large, visible sur un angle plus grand)
                const facing = -toEye.z / Math.max(distance, 0.01);
                intensity = Math.pow(Math.max(0, facing), light.kind === 'taxi' ? 2 : 4);
            } else if (light.kind === 'beacon') {
                intensity = beacon ? 1 : 0;
            } else {
                intensity = strobeOn ? 1 : 0;
            }

            // Occultation par l'avion : rayon de la caméra vers le feu, fondu rapide pour éviter le clignotement
            let target = 1;
            if (occluder && intensity > 0.02) {
                _worldLight.copy(light.position).applyMatrix4(this.group.matrixWorld);
                _ray.subVectors(_worldLight, camera.position);
                const far = _ray.length() - 0.35; // le feu est fixé contre la carlingue : on ne teste pas les derniers cm
                if (far >= OCCLUSION_RANGE) light.occlusion = 1;
                else if (light.occlusion === undefined || (this._frame + index) % OCCLUSION_FRAMES === 0) {
                    _raycaster.set(camera.position, _ray.normalize());
                    _raycaster.far = Math.max(0, far);
                    _hits.length = 0;
                    light.occlusion = _raycaster.intersectObject(occluder, true, _hits).length ? 0 : 1;
                }
                target = light.occlusion;
            }
            light.visibility += (target - light.visibility) * Math.min(1, delta * 20);
            intensity *= light.kind === 'strobe' ? target : light.visibility; // l'éclair d'un strobe est trop bref pour un fondu

            // Verre toujours en place : teinté quand le feu ne nous éclaire pas (hors secteur, entre deux éclats),
            // très lumineux sinon (au-delà de 1 : capté par le halo du bloom). Feux colorés de jour : éclat modéré (un
            // rouge saturé très lumineux vire à l'orange au rendu ; le halo suffit à les voir) ; strobe : éclair blanc
            const peak = light.kind === 'strobe' || light.kind === 'landing' || light.kind === 'taxi' ? 3 : 0.8 + 2.2 * this.night;
            let glow = 0.1 + peak * Math.min(1, intensity * 1.5);
            // Feu de navigation vu hors de son secteur (règle OACI : invisible) : le verre garde à peine une lueur la
            // nuit, sous le seuil du halo (avant : presque pleine luminosité, le feu semblait visible de partout)
            if (light.kind === 'nav' && sw.nav) glow = Math.max(glow, 0.1 + 0.2 * this.night);
            for (const material of light.glows) material.emissiveIntensity = glow;
            light.flare.visible = intensity > 0.02;
            if (!light.flare.visible) continue;
            light.flare.position.copy(light.position).addScaledVector(toEye, FLARE_OFFSET / Math.max(distance, 0.01));
            const brightness = (1.2 + 2.3 * this.night) * intensity;
            light.flare.material.color.copy(light.baseColor).multiplyScalar(brightness);
            // Halo plus large la nuit ; grossit un peu avec la distance pour rester visible de loin
            const size = light.size * (0.45 + 0.55 * this.night) * (1 + distance * 0.012);
            light.flare.scale.setScalar(size * (0.6 + 0.4 * intensity));
        }
    }
}

export { AircraftLights, beaconOn };
