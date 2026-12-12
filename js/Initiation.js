import {
    AdditiveBlending,
    Box3,
    CanvasTexture,
    CylinderGeometry,
    DoubleSide,
    Group,
    Mesh,
    MeshBasicMaterial,
    Path,
    Shape,
    ShapeGeometry,
    Sprite,
    SpriteMaterial,
    TorusGeometry,
    Vector3
} from 'three';
import { PANEL_LAYOUT, panelPoint, panelLength } from './Panel172.js';
import { isTablet } from './Device.js';
import { lessonById } from './lessons/index.js';
import { InstructorPilot } from './InstructorPilot.js';
import { HeliInstructorPilot } from './HeliInstructorPilot.js';
import { r44Autorotating } from './R44Limits.js';
import { grade as gradeLesson, saveProgress, recordMeasure } from './LessonGrade.js';
import { markOverlay } from './Overlay.js';   // (dessinés après les nuages volumiques)

// Mode Initiation : un moniteur accompagne l'élève de l'avion éteint au parking jusqu'à l'arrêt moteur après un tour de
// piste. À chaque étape, il dit quoi faire et pourquoi (voix + texte), la commande ou l'instrument concerné clignote et
// la caméra s'y tourne. L'étape suivante vient d'elle-même quand l'action est faite (ou l'explication finie).
// Niveau 1 : le moniteur tient la radio (l'élève pilote). Niveau 2 : l'élève fait la radio, le moniteur lui souffle
// quoi dire (le bouton du message clignote dans le panneau radio).

const KT = 1.94384;
const ADVICE_COOLDOWN = 14;     // s entre deux conseils du même type
const GUIDE_REACHED = 14;       // m : balise de roulage atteinte
const GLANCE = 3.5;             // s : en vol, coup d'œil sur la commande à manœuvrer avant de revenir dehors
const READ_PAUSE = 1.2;         // s après la fin d'une explication avant l'étape suivante

const headingDiff = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
const cap = (h) => String(Math.round(((h % 360) + 360) % 360) || 360).padStart(3, '0');
const DIGITS_FR = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf'];
const DIGITS_EN = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner'];
const capSpoken = (h) => [...cap(h)].map((d) => DIGITS_FR[d]).join(' ');
const capSpokenEn = (h) => [...cap(h)].map((d) => DIGITS_EN[d]).join(' ');

// --- Clignotement : anneau lumineux autour d'une commande ou d'un instrument (vu à travers tout) ------------------
function ringTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 40, 64, 64, 62);
    g.addColorStop(0, 'rgba(255,220,60,0)');
    g.addColorStop(0.55, 'rgba(255,220,60,1)');
    g.addColorStop(0.75, 'rgba(255,240,150,0.9)');
    g.addColorStop(1, 'rgba(255,220,60,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const texture = new CanvasTexture(canvas);
    return texture;
}

class Highlighter {
    constructor(cockpit) {
        this.cockpit = cockpit;
        this.material = new SpriteMaterial({ map: ringTexture(), color: 0xffd23c, transparent: true, depthTest: false, depthWrite: false,
            blending: AdditiveBlending, toneMapped: false });
        this.sprites = [];
        this.targets = [];
    }

    // Repère de la cabine : centre et rayon (m) d'une cible 'inst:asi' ou d'une commande ('switch:masterBat'…)
    locate(target) {
        if (target.startsWith('inst:')) {
            const p = PANEL_LAYOUT.instruments[target.slice(5)];
            if (!p) return null;
            return { center: panelPoint(p[0], p[1], 0.01), radius: panelLength(target === 'inst:tach' ? 56 : 71) };
        }
        const group = this.cockpit.group;
        group.updateMatrixWorld(true);
        const roots = [];
        group.traverse((child) => {
            if (child.userData.control === target && child.parent?.userData.control !== target) roots.push(child);
        });
        if (!roots.length) return null;
        const box = new Box3();
        for (const root of roots) box.expandByObject(root);
        if (box.isEmpty()) return null;
        const center = group.worldToLocal(box.getCenter(new Vector3()));
        const scale = group.getWorldScale(new Vector3()).x;
        const size = box.getSize(new Vector3()).length() / scale;
        return { center, radius: Math.max(0.012, Math.min(0.09, size * 0.55)) };
    }

    set(targets) {
        for (const sprite of this.sprites) sprite.removeFromParent();
        this.sprites = [];
        this.targets = [];
        for (const target of targets) {
            const where = this.locate(target);
            if (!where) continue;
            const sprite = new Sprite(this.material);
            sprite.position.copy(where.center);
            sprite.userData.radius = where.radius;
            sprite.renderOrder = 999;
            this.cockpit.group.add(markOverlay(sprite));
            this.sprites.push(sprite);
            this.targets.push({ target, ...where });
        }
    }

    update(time) {
        const pulse = 0.5 + 0.5 * Math.sin(time * 7);
        this.material.opacity = 0.35 + 0.65 * pulse;
        for (const sprite of this.sprites) sprite.scale.setScalar(sprite.userData.radius * (2.4 + 0.5 * pulse));
    }
}

// --- Balises de roulage : anneaux jaunes au sol, la prochaine pulse ------------------------------------------------
class GroundGuide {
    constructor(scene, groundHeight) {
        this.scene = scene;
        this.groundHeight = groundHeight;
        this.group = markOverlay(new Group());   // (repères devant les nuages volumiques : voir Overlay.js)
        scene.add(this.group);
        this.material = new MeshBasicMaterial({ color: 0xffd23c, transparent: true, opacity: 0.8, toneMapped: false, depthWrite: false });
        this.beamMaterial = new MeshBasicMaterial({ color: 0xffd23c, transparent: true, opacity: 0.18, toneMapped: false, depthWrite: false,
            side: DoubleSide, blending: AdditiveBlending });
        // (géométries partagées par toutes les balises : avant le 01/12/2026, recréées à chaque pose et jamais libérées)
        this.ringGeometry = new TorusGeometry(4, 0.35, 8, 40);
        this.beamGeometry = new CylinderGeometry(0.6, 0.6, 18, 12, 1, true);
        this.points = [];
    }

    set(points) {
        this.group.clear();
        this.points = points.map(([x, z]) => {
            const marker = new Group();
            marker.position.set(x, this.groundHeight(x, z) + 0.25, z);
            const ring = new Mesh(this.ringGeometry, this.material);
            ring.rotation.x = Math.PI / 2;
            const beam = new Mesh(this.beamGeometry, this.beamMaterial);
            beam.position.y = 9;
            marker.add(ring, beam);
            this.group.add(marker);
            return marker;
        });
    }

    clear() {
        this.set([]);
    }

    // Balise atteinte : elle disparaît, la suivante pulse
    update(position, time) {
        const next = this.points[0];
        if (!next) return;
        if (Math.hypot(position.x - next.position.x, position.z - next.position.z) < GUIDE_REACHED) {
            next.removeFromParent();
            this.points.shift();
            return;
        }
        this.points.forEach((marker, i) => {
            const s = i === 0 ? 1 + 0.15 * Math.sin(time * 5) : 0.6;
            marker.scale.setScalar(s);
            marker.visible = i < 3;
        });
    }

    get remaining() {
        return this.points.length;
    }
}

// --- Cadres du tour de piste : couloir en l'air à suivre, du décollage à la courte finale ------------------------------
// Sommets du circuit, par rapport au seuil de la piste du décollage : [le long de l'axe (m), vers le côté du tour de piste
// (m, à gauche ou à droite selon la piste, voir Airport.js), hauteur (ft)].
// Le premier (après l'envol) est posé devant l'avion aligné, voir FlightPath.set
// Géométrie d'un vrai tour de piste (20/11/2026) : hauteur du circuit 1 000 ft au-dessus de l'aérodrome (AIM 4-3-3 a.1) ;
// virage vent traversier commencé après le bout de piste, à 300 ft au plus sous la hauteur du circuit, donc vers 700 ft
// (AIM 4-3-3, fig. 4-3-3) ; la montée se finit en vent traversier, virage vent arrière une fois à la hauteur du circuit
// (FAA AC 90-66C § 11.7, Airplane Flying Handbook FAA-H-8083-3C p. 8-4 : voir l'étape « Virage vent arrière », qui attend
// 880 ft) ; branche vent arrière à 1/2 à 1 mile de la piste (AFH p. 8-3) : 1 000 m, dans la vallée dégagée autour de la
// piste (~1 050 m de part et d'autre de l'axe, simulator.js : clearings ; au-delà, les collines montent à 900 ft).
// Hauteurs des étapes du circuit : au-dessus de l'aérodrome (c.aal, comme à l'altimètre), pas du sol sous l'avion.
// (Avant : virage vent traversier à 600 ft et à 2 100 m ; il fallait ~900 ft/min pour faire l'étape « 900 pieds »)
// Carte « Provence » (LFMA) : tour de piste publié (VAC LFMA TXT 01, Provence.js : aerodrome.circuit) : à l'est, 1 500 ft
// QNH (1 150 ft au-dessus de la plateforme du jeu), branche vent arrière à la verticale du centre commercial (1 900 m),
// virage vent traversier en 14 au-delà de la prison de Luynes (5 000 m) ; mêmes étapes, hauteurs décalées d'autant.
// height : hauteur du circuit (ft) ; lateral : écart de la branche vent arrière (m) ; crosswind : virage vent traversier
// (m le long de l'axe)
function circuitGeometry({ height = 1000, lateral = 1000, crosswind = 2700 } = {}) {
    return [
        [450, 0, 80],                          // après l'envol
        [crosswind, 0, height - 300],          // virage vent traversier
        [crosswind, lateral, height],          // virage vent arrière
        [0, lateral, height],                  // travers du seuil : on réduit
        [-1800, lateral, height - 250],        // virage en étape de base
        [-1800, 0, 450],                       // dernier virage
        [-200, 0, 60],                         // courte finale (pente ~4°, vers le point d'aboutissement)
    ];
}
const CIRCUIT = circuitGeometry();   // ESME (et tout aérodrome sans tour de piste publié)
const CIRCUIT_TURN = 400;      // m : rayon des virages (20° d'inclinaison à 75 kt)
const LIFTOFF_RUN = 400;       // m de l'avion aligné au premier cadre
const FRAME_SPACING = 160;     // m entre deux cadres
const FRAMES_AHEAD = 10;       // cadres bien marqués devant l'avion (les suivants, plus pâles, tracent tout le circuit)
// Début de chaque virage du circuit (là où le tracé commence à tourner), pour les consignes du moniteur
function circuitTurns(points) {
    return {
        crosswind: points[1][0] - CIRCUIT_TURN,   // le long de l'axe
        downwind: points[2][1] - CIRCUIT_TURN,    // à côté de l'axe
        base: points[4][0] + CIRCUIT_TURN,        // le long de l'axe
        final: points[5][1] + CIRCUIT_TURN,       // à côté de l'axe
    };
}
const TURN_AT = circuitTurns(CIRCUIT);
// Tour de piste de la piste rw de l'aérodrome (aerodrome.circuit : heightFt, lateral, crosswind par piste) : { points,
// turnAt, height }
function circuitFor(rw, published = null) {
    if (!published) return { points: CIRCUIT, turnAt: TURN_AT, height: 1000 };
    const points = circuitGeometry({ height: published.heightFt, lateral: published.lateral, crosswind: published.crosswind?.[rw?.name] });
    return { points, turnAt: circuitTurns(points), height: published.heightFt };
}
const TURN_LEAD = 4;           // s : la consigne de virage est dite ce temps avant (le temps de l'entendre)

class FlightPath {
    constructor(scene, groundHeight) {
        this.groundHeight = groundHeight;
        this.group = markOverlay(new Group());   // (cadres devant les nuages volumiques : voir Overlay.js)
        scene.add(this.group);
        this.material = new MeshBasicMaterial({ color: 0xffd23c, transparent: true, opacity: 0.75, toneMapped: false, depthWrite: false, side: DoubleSide });
        this.farMaterial = new MeshBasicMaterial({ color: 0xffd23c, transparent: true, opacity: 0.3, toneMapped: false, depthWrite: false, side: DoubleSide });
        // Cadre de 60 × 36 m, montant de 1,2 m
        const shape = new Shape().moveTo(-30, -18).lineTo(30, -18).lineTo(30, 18).lineTo(-30, 18).closePath();
        shape.holes.push(new Path().moveTo(-28.8, -16.8).lineTo(-28.8, 16.8).lineTo(28.8, 16.8).lineTo(28.8, -16.8).closePath());
        this.geometry = new ShapeGeometry(shape);
        this.frames = [];
        this.next = 0;
    }

    get shown() {
        return this.frames.length > 0;
    }

    // Pose les cadres le long du circuit de la piste rw (coins arrondis) ; start : position de l'avion le long de l'axe
    // (aligné au milieu de la piste : le premier cadre est devant lui, pas derrière)
    set(rw, start = 0, circuit = CIRCUIT) {
        this.clear();
        const turnAt = circuitTurns(circuit);
        const field = this.groundHeight(rw.threshold.x, rw.threshold.z);
        const point = ([along, lateral, ft]) => new Vector3(
            rw.threshold.x + rw.direction.x * along + rw.circuitSide.x * lateral,
            field + ft * 0.3048,
            rw.threshold.z + rw.direction.z * along + rw.circuitSide.z * lateral);
        const first = Math.min(turnAt.crosswind - FRAME_SPACING, Math.max(circuit[0][0], start + LIFTOFF_RUN));
        const corners = [[first, 0, circuit[0][2]], ...circuit.slice(1)].map(point);
        // Tracé fin : lignes droites, virages en arc (courbe de Bézier entre l'entrée et la sortie du virage)
        const path = [corners[0]];
        for (let i = 1; i < corners.length - 1; i++) {
            const c = corners[i];
            const a = c.clone().sub(corners[i - 1]), b = corners[i + 1].clone().sub(c);
            const r = Math.min(CIRCUIT_TURN, a.length() / 2, b.length() / 2);
            const enter = c.clone().addScaledVector(a.normalize(), -r), exit = c.clone().addScaledVector(b.normalize(), r);
            for (let k = 0; k <= 8; k++) {
                const t = k / 8;
                path.push(enter.clone().multiplyScalar((1 - t) ** 2).addScaledVector(c, 2 * t * (1 - t)).addScaledVector(exit, t * t));
            }
        }
        path.push(corners[corners.length - 1]);
        // Cadres à intervalle régulier, chacun face à la trajectoire
        let carry = 0;
        for (let i = 0; i < path.length - 1; i++) {
            const from = path[i], seg = path[i + 1].clone().sub(from), length = seg.length();
            const dir = seg.clone().divideScalar(length);
            for (let d = carry; d < length; d += FRAME_SPACING) {
                const frame = new Mesh(this.geometry, this.material);
                frame.position.copy(from).addScaledVector(dir, d);
                frame.lookAt(frame.position.clone().add(dir));
                frame.userData.dir = dir;
                frame.visible = false;
                this.group.add(frame);
                this.frames.push(frame);
            }
            carry = (carry - length) % FRAME_SPACING;
            if (carry < 0) carry += FRAME_SPACING;
        }
        this.next = 0;
    }

    clear() {
        this.group.clear();
        this.frames = [];
        this.next = 0;
    }

    // Cadre franchi (dépassé, ou coupé dans un virage) : il disparaît. Tous les suivants restent affichés, jusqu'à la
    // finale : les plus proches bien marqués, les autres pâles
    update(position, time) {
        if (this.next >= this.frames.length) return;   // tous franchis (ou aucun)
        let best = this.next, bestDistance = Infinity;
        for (let i = this.next; i < Math.min(this.frames.length, this.next + 20); i++) {
            const d = this.frames[i].position.distanceTo(position);
            if (d < bestDistance) { bestDistance = d; best = i; }
        }
        const nearest = this.frames[best];
        const passed = _offset.copy(position).sub(nearest.position).dot(nearest.userData.dir) > 0;
        this.next = Math.min(this.frames.length, best + (passed ? 1 : 0));
        this.frames.forEach((frame, i) => {
            frame.visible = i >= this.next;
            frame.material = i < this.next + FRAMES_AHEAD ? this.material : this.farMaterial;
        });
        this.material.opacity = 0.6 + 0.15 * Math.sin(time * 4);
    }
}
const _offset = new Vector3();
const _up = new Vector3(0, 1, 0);
const _forward = new Vector3();

// --- Le moniteur -----------------------------------------------------------------------------------------------------
class Initiation {
    // deps : { systems, controls, avionics, atc, cockpit, airport, scene, aircraft, voices, ui, startCold, focusCabin,
    //          pilotView, isCabinView, openAtc, groundHeight, onChange }
    // Leçons du registre (lot 6, js/lessons/index.js) : startLesson(setup) -> { runway }, endLesson(), setEngineFailure(on),
    //          engineFailed(), navState() -> { vor, ils }, reviewFlight() -> écarts du vol en cours (FlightReview.review),
    //          pilotInput() -> vrai si l'élève touche aux commandes, persistProgress (faux en mode test)
    // Pannes (lot 11, étape 4 ; leçon « Pannes ») : failures (module des pannes, Failures.js, lu par c.failures),
    //          setFailure(id, on, params) (panne voulue par la leçon : outils fail / repair), readInstruments() -> lectures
    //          des instruments (c.readings, InstrumentReadings.lessonReadings), setSwitch(name, value) (gestes de la
    //          démonstration : demo(c).gestures, comme un clic dans la cabine)
    // Leçon du R44 (lot 14, E8 ; leçon dont setup.aircraft vaut 'r44') : aircraftSystems() -> systèmes de l'appareil piloté
    //          (R44Systems : régime du moteur, poignée des gaz), heliSpeedLimits() -> Vne du jour (R44Limits.r44SpeedLimits) ;
    //          contexte c.heli (_heliState), démonstration par le pilote de l'hélicoptère (HeliInstructorPilot.js, capteurs
    //          _heliSensors) au lieu de celui de l'avion
    constructor(deps) {
        Object.assign(this, deps);
        this.active = false;
        this.level = 1;
        this.cameraGuide = true;
        this.def = null;                       // leçon du registre en cours (null : tour de piste ou pilote automatique)
        this.instructor = new InstructorPilot();
        this.heliInstructor = new HeliInstructorPilot();   // (leçon du R44, lot 14, E8)
        this._demo = null;                     // le moniteur a les commandes : { index, auto, shown }
        this._touchdown = null;                // leçon du R44 : premier toucher des patins (_heliState)
        this.results = {};
        this.grade = null;
        this._crashed = false;
        this.highlighter = new Highlighter(this.cockpit);
        this.guide = new GroundGuide(this.scene, this.groundHeight);
        this.path = new FlightPath(this.scene, this.groundHeight);
        this._time = 0;
        this._startTime = 0;
        this._settleFrames = 0;
        this._htmlTargets = [];
        this._advice = new Map();
    }

    // --- Démarrage / arrêt ---------------------------------------------------------------------
    // lang : 'fr' ou 'en' (consignes, voix du moniteur et radio dans cette langue pendant la leçon)
    // level : 1, 2 (tour de piste), 'nuit' (tour de piste de nuit, lot 15 : niveau 1, balisage allumé par le pilote),
    // 'ap' (leçon « tenir un cap et une altitude au pilote automatique », en vol), ou l'identifiant d'une leçon du registre
    // (js/lessons/index.js : 'virages45'…)
    start(level, cameraGuide = true, lang = 'fr') {
        const builtIn = level === 'ap' || level === 'nuit';
        const def = typeof level === 'string' && !builtIn ? lessonById(level) : null;
        if (typeof level === 'string' && !builtIn && !def) throw new Error(`Leçon inconnue : ${level}`);
        this.def = def;
        this.night = level === 'nuit';
        this.lesson = def ? def.id : level === 'ap' ? 'ap' : this.night ? 'nuit' : 'circuit';
        this.level = level === 2 ? 2 : 1;
        this.cameraGuide = cameraGuide;
        this.lang = lang === 'en' ? 'en' : 'fr';
        this.active = true;
        this._radioLang = this.atc.lang;
        this.setRadioLanguage?.(this.lang);
        this.voices.preloadInstructor?.(this.lang, this.level === 2);
        // Niveau 1 : c'est le moniteur qui parle à la radio, l'élève ne dit rien : ses messages sont affichés à son nom
        this.atc.pilotLabel = this.level === 1 ? this._t('INSTRUCTEUR', 'INSTRUCTOR') : null;
        this._labels();
        this.results = {};
        this.grade = null;
        this.plan = {};
        this._marks = {};
        this._tracks = {};
        this._demo = null;
        this.instructor.reset();
        this.heliInstructor.reset();
        this._touchdown = null;
        this.tools = def ? this._tools() : null;
        this._showGrade(null);
        this.site = this._site();
        this.steps = def ? this._buildLesson(def) : this.lesson === 'ap' ? buildAutopilotSteps(this.lang) : buildSteps(this.level, this.lang, this.site, { night: this.night });
        this.index = -1;
        this._runway = null;   // piste du décollage, fixée à l'alignement : tout le tour de piste s'y rapporte
        this._owed = [];       // messages radio d'étapes passées sans avoir été faits (voir _owe)
        this.startedAt = performance.now();
        this._startTime = this._time;   // (horloge de la leçon au départ : mise en place, voir tick)
        this._settleFrames = 0;
        this.stats = { advice: 0 };
        if (def) {
            // Leçon du registre : départ décrit par la leçon (en vol, aligné, au parking), par rapport à une piste d'ESME
            const info = this.startLesson?.(def.setup ?? {}) ?? {};
            this._runway = info.runway ?? null;
            this._touchdown = null;   // (R44 : un toucher pendant la mise en place ne compte pas)
        } else if (this.lesson === 'ap') this.startAirborne();
        else this.startCold();
        if (this.night) this.setNight?.(true);   // (nuit : météo « Nuit », rendue à la fin)
        this.ui.panel.hidden = false;
        this._next();
        this.onChange?.();
    }

    stop() {
        if (!this.active) return;
        this.active = false;
        this._demo = null;
        this.instructor.reset();
        this.heliInstructor.reset();
        if (this.def) {
            this.setEngineFailure?.(false);
            this.endLesson?.();   // modèle de vol, chargement et vent d'avant la leçon rendus
        } else if (this.lesson === 'ap') this.endAirborne?.();
        if (this.night) this.setNight?.(false);
        this.voices.stopInstructor();
        this.voices.student = false;   // hors leçon : voix de pilote habituelle
        this.atc.pilotLabel = null;     // hors leçon : c'est le joueur qui parle (« VOUS »)
        // Radio rendue dans sa langue d'avant la leçon
        if (this._radioLang && this._radioLang !== this.atc.lang) this.setRadioLanguage?.(this._radioLang);
        this.highlighter.set([]);
        this.guide.clear();
        this.path.clear();
        this._setHtml([]);
        this.atc.standby = false;
        this.ui.panel.hidden = true;
        this.onChange?.();
    }

    _t(fr, en) {
        return this.lang === 'en' ? en : fr;
    }

    // Libellés des boutons du panneau dans la langue de la leçon
    _labels() {
        const b = this.ui.buttons ?? {};
        const set = (el, fr, en) => { if (el) el.textContent = this._t(fr, en); };
        set(b.next, 'Terminer ▸', 'Finish ▸');
        set(b.repeat, 'Répéter', 'Repeat');
        set(b.show, 'Montrer', 'Show');
        set(b.skipSpeech, 'Passer ▸▸', 'Skip ▸▸');
        set(b.quit, 'Quitter', 'Quit');
    }

    // --- Étapes ------------------------------------------------------------------------------------
    get step() {
        return this.steps?.[this.index] ?? null;
    }

    _next() {
        // Étape de roulage finie : ses anneaux restants disparaissent (sauf si la suivante en pose d'autres)
        const previous = this.step;
        if (previous) this._owe(previous, this._context());
        if (this._state?.glanceUntil && this.cameraGuide) this.pilotView();   // coup d'œil en cours : on revient dehors
        this.index++;
        if (previous?.guide && !this.step?.guide) this.guide.clear();
        // Le moniteur avait les commandes : il les garde pour l'étape suivante seulement quand il joue toute la leçon
        // (_autoDo des tests, bouton Passer) et qu'elle a une démonstration ; sinon il les rend
        if (this._demo) {
            if (this._demo.auto && this.step?.demo) this._demo.index = this.index;
            else this._stopDemo(this._demo.auto ? null : 'end');
        }
        const step = this.step;
        if (!step) return this.stop();
        // Bilan d'une leçon du registre : note calculée dès l'arrivée à l'étape (les mesures sont closes), sans attendre
        // que le moniteur la dise (son enter la retrouve toute faite)
        if (step.end && this.def) this._finishLesson();
        this._state = { entered: this._time, spoken: false, speaking: false, sent: 0, flags: {} };
        this.highlighter.set([]);
        this._setHtml([]);
        if (step.guide) this.guide.set(step.guide(this._context()));
        if (step.clearGuide) this.guide.clear();
        this._render();   // le moniteur parle quand le moment de l'étape arrive (voir tick)
    }

    // Étape quittée avant que son message radio soit fait (en vol, l'avion arrive déjà à l'étape suivante) : le message
    // reste dû. Niveau 1 : le moniteur le fait dès que possible ; niveau 2 : il clignote dans le panneau radio
    _owe(step, c) {
        if (!step?.radio?.ids.length || this._owed.some((o) => o.step === step)) return;
        let said = false;
        try { said = step.radio.until(c); } catch { /* situation incomplète : pas encore fait */ }
        if (!said) this._owed.push({ step, missing: 0 });
    }

    // Messages dus encore à faire : fait, ou plus proposé par la radio depuis 3 s (la phase est passée) -> oublié
    _updateOwed(c, delta) {
        const atc = this.atc;
        const usable = atc.radioOk && !atc.busy && !atc.pending && !atc.blockedBy;
        this._owed = this._owed.filter((o) => {
            try { if (o.step.radio.until(c)) return false; } catch { /* pas encore */ }
            if (usable) o.missing = atc.options.some((option) => o.step.radio.ids.includes(option.id)) ? 0 : o.missing + delta;
            return o.missing < 3;
        });
    }

    // Message radio à faire maintenant : celui de l'étape en cours, sinon le plus ancien message dû
    _dueRadio(step, c) {
        const atc = this.atc;
        const list = [];
        let current = false;
        try { current = Boolean(step.radio?.ids.length) && this._state.spoken && !step.radio.until(c); } catch { /* pas encore */ }
        if (current) list.push({ step, owed: false });
        for (const o of this._owed) list.push({ step: o.step, owed: true });
        for (const due of list) {
            const option = atc.options.find((o) => due.step.radio.ids.includes(o.id));
            if (option) return { ...due, option };
        }
        return null;
    }

    _enter() {
        const step = this.step;
        const c = this._context();
        this._state.spoken = true;
        this._state.spokenAt = this._time;
        step.enter?.(c, this);
        const targets = step.parts ? this._remainingParts(step, c) : typeof step.target === 'function' ? step.target(c) : step.target;
        const list = (Array.isArray(targets) ? targets : targets ? [targets] : []);
        this.highlighter.set(list.filter((t) => !t.startsWith('html:') && !t.startsWith('radio:')));
        this._htmlFromStep = list.filter((t) => t.startsWith('html:') || t.startsWith('radio:'));
        this._look(step);
        if (step.radio && this.level === 2) this.openAtc(true);
        this._say(typeof step.say === 'function' ? step.say(c, this) : step.say);
        this._render();
    }

    // Étape à plusieurs commandes : celles qui restent à manœuvrer, dans l'ordre
    _remainingParts(step, c) {
        const left = step.parts.filter(([, done]) => { try { return !done(c); } catch { return true; } }).map(([target]) => target);
        return left.length ? left : [step.parts[step.parts.length - 1][0]];
    }

    // La commande suivante devient la cible : elle clignote seule et la caméra s'y tourne
    _refreshParts(step, c) {
        const left = this._remainingParts(step, c);
        if (left[0] === this._state.partTarget) return;
        this._state.partTarget = left[0];
        if (!this._state.partsStarted) { this._state.partsStarted = true; return; }   // la première est posée par _enter
        this.highlighter.set(left.filter((t) => !t.startsWith('html:') && !t.startsWith('radio:')));
        this._look(step);
    }

    // Caméra : vers la commande à utiliser (vue cabine), ou place du pilote. En vol (camera 'none'), on garde les yeux
    // dehors, sauf un coup d'œil de quelques secondes sur la commande à manœuvrer (pas sur un instrument)
    _look(step) {
        if (!this.cameraGuide) return;
        const where = this._where();
        if (step.camera === 'pilot' || (!where && step.camera !== 'none')) this.pilotView();
        else if (where && step.camera !== 'none') this.focusCabin(where.center, where.radius);
        else if (step.camera === 'none' && step.flight) {
            const control = this.highlighter.targets.find((t) => !t.target.startsWith('inst:'));
            if (!control) return;
            this.focusCabin(control.center, control.radius);
            this._state.glanceUntil = this._time + GLANCE;
        }
    }

    _say(text) {
        if (!text) return;
        this.ui.text.textContent = text;
        this._state.speaking = true;
        // (jeton par phrase : une phrase interrompue ne remet plus « le moniteur parle » à faux pendant la suivante,
        // avant le 01/12/2026)
        const state = this._state, token = {};
        this._sayToken = token;
        this.voices.speakInstructor(text).finally(() => {
            if (state === this._state && this._sayToken === token) state.speaking = false;
        });
    }

    repeat() {
        const step = this.step;
        if (!step || !this._state.spoken) return;
        const c = this._context();
        this._say(typeof step.say === 'function' ? step.say(c, this) : step.say);
        // (caméra déplacée seulement avec le guidage de la caméra : avant le 01/12/2026, aussi décoché)
        if (!this.cameraGuide) return;
        const where = this._where();
        if (where && step.camera !== 'pilot') this.focusCabin(where.center, where.radius);
        if (step.camera === 'none') this._state.glanceUntil = this._time + GLANCE;
    }

    // Où regarder : la première commande, ou (frame) toutes les cibles dans la même vue (clé et compte-tours)
    _where() {
        const targets = this.highlighter.targets;
        if (!this.step?.frame || targets.length < 2) return targets[0];
        const center = new Vector3();
        for (const t of targets) center.add(t.center);
        center.divideScalar(targets.length);
        const radius = Math.max(...targets.map((t) => t.center.distanceTo(center) + t.radius));
        return { center, radius };
    }

    // Bouton « Passer » : le moniteur se tait et l'action de l'étape se fait toute seule (interrupteurs, frein, mixture,
    // mise en route, volets, trim, message radio, roulage : l'avion est posé au bout du chemin). En vol, le pilotage
    // (décollage, virages, atterrissage) reste à l'élève : l'étape passe simplement à la suivante
    skipSpeech() {
        const step = this.step;
        if (!step) return;
        if (!this._state.spoken) this._enter();   // étape pas encore commencée : elle commence et se fait aussitôt
        this.voices.stopInstructor();
        this._state.speaking = false;
        this._state.skipped = true;   // niveau 2 : la radio de l'étape se fait comme au niveau 1 (voir tick)
        this._skipping = true;        // (démonstration du moniteur : critères notés « démontré »)
        try { this._autoDo(step); } catch (error) { console.error(error); } finally { this._skipping = false; }
        if (step.flight) return this._next();
        // ATIS : coupé (ou, pas encore lancé, seulement écrit dans le journal radio) ; l'étape passe dès la fin
        if (step.atis) {
            this._state.afterDone = true;
            this.atc.skipAtis();
        }
        if (step.next) this._next();
    }

    // Action de l'étape faite à la place de l'élève : step.act, ou chaque commande à manœuvrer mise dans la bonne position
    // Leçon du registre, étape avec démonstration (step.demo) : le moniteur prend les commandes et vole l'étape (et les
    // suivantes qui en ont une) ; les tests de bout en bout jouent ainsi chaque leçon
    _autoDo(step) {
        const c = this._context();
        if (step.demo && (!this._demo || this._demo.index !== this.index)) this._startDemo({ auto: true, shown: Boolean(this._skipping) });
        if (step.act) return step.act(c, this);
        const single = typeof step.target === 'string' && step.done ? [[step.target, (cc) => step.done(cc, this._state.flags, 0)]] : [];
        for (const [target, ok] of step.parts ?? single) this._satisfy(target, ok, step);
        if (step.guide) this.teleport(step.guide(c));   // roulage : au bout des anneaux
    }

    // Commande mise dans une position qui satisfait ok(c) (essais successifs : allumé/éteint, crans de volets…)
    _satisfy(target, ok, step) {
        const sys = this.systems, ctl = this.controls;
        const check = () => { try { return ok(this._context()); } catch { return false; } };
        if (check()) return;
        const tries = {
            brake: [() => this.setBrake(true), () => this.setBrake(false)],
            'flaps:lever': [0, 1, 2, 3].map((n) => () => ctl.setFlapLevel(n)),
            mixture: [() => sys.setMixture(1), () => sys.setMixture(0)],
            throttle: [0.15, 0, 0.3, 0.6, 1].map((v) => () => { ctl.throttle = v; }),
            fuelShutoff: [() => { if (sys.fuelShutoff) sys.toggleFuelShutoff(); }],
            primer: Array.from({ length: 6 }, () => () => sys.primeStroke()),
            fuelSelector: [() => sys.turnFuelSelector(1 - sys.fuelSelector)],
            mags: [() => sys.turnMagnetos(-sys.magnetos)],
            'xpdr:mode': [() => { this.avionics.xpdr.mode = 'ALT'; }],
            trimWheel: step.flight ? [] : [() => { ctl.trim = ctl.model.aircraft.takeoffTrim; }],   // en vol : l'élève trime
        }[target] ?? (target.startsWith('switch:') ? [() => sys.toggle(target.slice(7))] : []);
        for (const attempt of tries) {
            attempt();
            if (check()) return;
        }
    }

    // Avion posé, arrêté, au bout d'un chemin de roulage (dernier point, dans l'axe du dernier tronçon), ou au cap donné
    teleport(points, heading = null) {
        const [x, z] = points[points.length - 1];
        const [px, pz] = points[points.length - 2] ?? [x, z + 1];
        const h = heading ?? Math.atan2(x - px, -(z - pz)) * 180 / Math.PI;
        this.aircraft.position.set(x, this.aircraft.position.y, z);
        this.aircraft.quaternion.setFromAxisAngle(_up, -h * Math.PI / 180);
        this.controls.placeOnGround();
        this.guide.clear();
    }

    setBrake(on) {
        this.controls.parkingBrake = this.systems.brake = on;
    }

    // Bouton Montrer : étape avec démonstration (leçons du registre) -> le moniteur prend les commandes pour l'étape (de
    // nouveau : il les rend) ; sinon, recentrer la caméra sur la commande à utiliser
    show() {
        if (this.step?.demo && this._state?.spoken) {
            if (this._demo && this._demo.index === this.index) this._stopDemo('end');
            else this._startDemo({ auto: false, shown: true });
            return;
        }
        const where = this._where();
        if (where) this.focusCabin(where.center, where.radius);
        else this.pilotView();
    }

    // Situation pour les conditions des étapes
    _context() {
        const s = this.atc.s;
        const c = {
            sys: this.systems, controls: this.controls, avionics: this.avionics, atc: this.atc, s, level: this.level, kap: this.getKap?.(),
            altitudeFt: this.altimeterFt?.() ?? 0, dg: this.dgHeading?.() ?? this.controls.getHeading(),
            onGround: this.controls.isOnGround(), speedKt: this.controls.getIndicatedSpeed() * KT,
            groundKt: this.controls.getSpeed() * KT,   // au sol : vitesse de roulage, sans le vent de face (lu à l'anémomètre)
            agl: s?.agl ?? 0, heading: this.controls.getHeading(), flaps: this.controls.getFlapLevel(),
            throttle: this.controls.getThrottle(), rpm: this.systems.rpm, roll: this.controls.getRoll(),
            airborne: Boolean(s?.airborne), position: this.aircraft.position, index: this.index,
            atcOpen: !document.getElementById('atc').hidden,
            runwayLit: this.runwayLighting?.() ?? null,   // (balisage de l'aérodrome de la leçon : 0, 0,5 ou 1 ; PCL, lot 15)
        };
        c.lead = (c.speedKt / KT) * TURN_LEAD;   // m parcourus pendant la consigne de virage
        // Leçons du lot 6 : attitude, vario, facteur de charge, route, radionavigation (NAV 1), panne moteur
        const m = this.controls.model;
        const v = m.velocity;
        c.vs = this.controls.getVerticalSpeed() / 0.3048 * 60;                 // ft/min
        c.bank = -c.roll * 180 / Math.PI;                                       // ° (+ = à droite)
        c.pitch = (m.pitchAttitude ?? Math.atan(this.controls.getPitchRate())) * 180 / Math.PI;   // ° (+ = cabré)
        c.load = m.loadFactor ?? 1;
        c.alpha = (m.alpha ?? 0) * 180 / Math.PI;
        c.stalled = Boolean(this.controls.isStalled?.());
        // Vitesses angulaires (°/s, repère avion) : tangage (+ = cabrer), lacet (+ = nez à gauche), roulis (+ = vers la gauche)
        const w = m._angularVelocity;
        c.pitchRate = (w?.x ?? 0) * 180 / Math.PI;
        c.yawRate = (w?.y ?? 0) * 180 / Math.PI;
        c.rollRate = (w?.z ?? 0) * 180 / Math.PI;
        c.track = v && Math.hypot(v.x, v.z) > 1 ? (Math.atan2(v.x, -v.z) * 180 / Math.PI + 360) % 360 : c.heading;   // route (°)
        c.realistic = Boolean(m.realistic);
        c.nav = this.navState?.() ?? null;                                     // { vor, ils } : voir simulator.js navState
        c.engineFailed = Boolean(this.engineFailed?.());
        // Pannes (lot 11, étape 4) : c.speedKt est l'IAS VRAIE (modèle de vol) ; c.trueIas le dit pour les leçons de panne,
        // c.readings donne ce que montrent les instruments (anémomètre bouché, toupies qui dérivent…), c.failures le module
        c.trueIas = c.speedKt;
        c.failures = this.failures ?? null;
        c.readings = this.readInstruments?.() ?? null;
        c.time = this._time;
        c.lesson = this.def;
        c.plan = this.plan;
        if (this.heliLesson) c.heli = this._heliState();   // (leçon du R44, lot 14, E8)
        const rw = this._runway ?? s?.active;
        c.aal = c.agl;
        if (rw) {
            const p = this.aircraft.position;
            // Hauteur au-dessus de l'aérodrome (ft, seuil de la piste de la leçon), comme à l'altimètre calé au terrain : le
            // tour de piste se vole à 1 000 ft au-dessus du terrain, quel que soit le relief sous l'avion
            c.aal = c.agl + (this.groundHeight(p.x, p.z) - this.groundHeight(rw.threshold.x, rw.threshold.z)) / 0.3048;
            c.runway = rw;
            c.circuit = this.circuitFor(rw);
            c.along = (p.x - rw.threshold.x) * rw.direction.x + (p.z - rw.threshold.z) * rw.direction.z;
            c.lateral = (p.x - rw.threshold.x) * rw.circuitSide.x + (p.z - rw.threshold.z) * rw.circuitSide.z;   // > 0 : côté du circuit
            // Écarts par rapport à la piste : à gauche de l'axe prolongé (m, vu de l'avion qui atterrit), distance au seuil
            // (NM, > 0 avant le seuil), cap et route par rapport à l'axe (°, + = à droite de l'axe)
            c.left = (p.x - rw.threshold.x) * rw.left.x + (p.z - rw.threshold.z) * rw.left.z;
            c.distanceNm = -c.along / 1852;
            c.headingToAxis = ((c.heading - rw.heading) % 360 + 540) % 360 - 180;
            c.trackToAxis = ((c.track - rw.heading) % 360 + 540) % 360 - 180;
        }
        return c;
    }

    // Tour de piste de la piste rw sur l'aérodrome de la leçon (publié sur la carte « Provence », celui d'ESME sinon)
    circuitFor(rw) {
        return circuitFor(rw, this.atc.airport.aerodrome.circuit ?? null);
    }

    // Aérodrome de la leçon (Airport.js : repère local <-> monde des chemins de roulage)
    get field() {
        return this.atc.airport.current ?? this.atc.airport;
    }

    // Circuit de l'aérodrome pour les consignes (buildSteps) : hauteur (ft), altitude QNH lue à l'altimètre, repères
    _site() {
        const published = this.atc.airport.aerodrome.circuit;
        if (!published) return {};
        const rw = this.atc.airport.runways[0];
        const fieldFt = this.groundHeight(rw.threshold.x, rw.threshold.z) / 0.3048;
        return { height: published.heightFt, fieldFt, altitudeFt: published.altitudeFt, crosswind: published.crosswind ?? {},
            landmarks: Object.fromEntries(Object.entries(published.landmarks ?? {}).map(([k, l]) => [k, l.name])),
            name: this.atc.airport.aerodrome.name };
    }

    // --- À chaque image : ce qui se voit (cibles qui pulsent, balises de roulage, cadres du tour de piste), sur l'avion
    // montré ----------------------------------------------------------------------------------------------------------
    update(delta) {
        if (!this.active) return;
        this._frameTime = (this._frameTime ?? 0) + delta;
        this.highlighter.update(this._frameTime);
        this.guide.update(this.aircraft.position, this._frameTime);
        this.path.update(this.aircraft.position, this._frameTime);
    }

    // --- Au pas de la physique (simulator.js : lessonTick, tous les 4 pas de 1/120 s ; une fois par image quand la
    // physique est arrêtée) : étapes, conditions, mesures, radio du moniteur. Même suite de calculs à toute cadence
    // d'images (avant le 03/12/2026, par image : à 15 i/s, la leçon voyait l'avion 8 fois moins souvent qu'à 120 i/s)
    tick(delta) {
        if (!this.active) return;
        this._time += delta;
        const step = this.step;
        if (!step) return;
        // Tour de piste et leçon pilote automatique : un accident arrête l'étape en cours, et la leçon reprend du début
        // une fois l'avion remis au départ (avant le 01/12/2026, elle restait sur son étape de vol, avion au parking :
        // bloquée, ou « Posé ! freinez » au parking). (Leçons du registre : bilan tout de suite, plus bas)
        if (!this.def) {
            if (this.controls.isCrashed()) {
                if (!this._crashed) {
                    this._crashed = true;
                    this._demo = null;
                    this.voices.stopInstructor();
                    this.highlighter.set([]);
                    this.guide.clear();
                    this.path.clear();
                    this._setHtml([]);
                    this._say(this._t('Accident. On reprend la leçon depuis le début.', 'Crash. We will start the lesson again from the beginning.'));
                }
                return;
            }
            if (this._crashed) {
                const radioLang = this._radioLang;   // (langue de la radio d'avant la leçon, rendue à la fin)
                this.start(this.lesson === 'ap' ? 'ap' : this.night ? 'nuit' : this.level, this.cameraGuide, this.lang);
                this._radioLang = radioLang;
                return;
            }
        }
        // Leçon du registre qui vient d'être placée : rien (consigne, enter, mesures, démonstration) pendant la première
        // seconde et les trois premiers appels. Les instruments (cap, vitesse, hauteur) sont calculés au pas de physique
        // (PlaneControls, 1/120 s) : avant le premier pas, ils datent d'avant la mise en place (cap d'avant, vitesse nulle)
        if (this.def && (this._time - this._startTime < 1 || (this._settleFrames = (this._settleFrames ?? 0) + 1) <= 3)) return;
        // Au décollage : la piste où l'avion est aligné devient celle de la leçon (cadres, virages), même si la piste
        // en service change ensuite
        if (step.flight && !this._runway && this.atc.s) {
            const h = this.controls.getHeading();
            this._runway = this.atc.airport.runways.reduce((a, b) => (headingDiff(h, b.heading) < headingDiff(h, a.heading) ? b : a));
        }
        const c = this._context();
        // Leçon du registre : virages comptés (tools.track), et accident -> bilan tout de suite (note « Non réussi »)
        if (this.def) {
            for (const track of Object.values(this._tracks)) {
                track.total += ((c.heading - track.last) % 360 + 540) % 360 - 180;
                track.last = c.heading;
            }
            if (this.controls.isCrashed() && !step.end) {
                this._demo = null;
                this.voices.stopInstructor();
                this.index = this.steps.length - 2;
                this._next();
                return;
            }
        }
        this._updateOwed(c, delta);
        // En vol (décollage -> atterrissage) : les cadres de tout le tour de piste, devant l'avion aligné (pas dans les
        // leçons du registre)
        if (step.flight && !this.def && !this.path.shown && c.runway) this.path.set(c.runway, c.along, c.circuit.points);
        else if (!step.flight && this.path.shown) this.path.clear();
        // Conditions des étapes : une situation incomplète (avion crashé, hors de l'aérodrome…) vaut « pas encore »
        const safe = (fn) => { try { return fn(); } catch { return false; } };
        // En vol, la leçon ne s'arrête jamais : l'avion arrive au moment d'une étape suivante (virage, travers du
        // seuil…) -> on y passe directement, même si l'étape en cours attendait encore son moment ; une étape en attente
        // déjà accomplie (virage fait plus tôt) est sautée ; une étape dite passe après un délai (geste oublié)
        if (step.flight) {
            for (let k = 1; k <= 4; k++) {
                const later = this.steps[this.index + k];
                if (!later?.flight) break;
                if (later.hasWait && safe(() => later.wait(c))) {
                    for (let j = this.index; j < this.index + k; j++) this._owe(this.steps[j], c);
                    this.index += k - 1;
                    this._next();
                    return;
                }
            }
            if (!this._state.spoken && step.hasWait && step.done && safe(() => step.done(c, this._state.flags, delta))) {
                this._next();
                return;
            }
        }
        // Au sol, une seule voix à la fois : le moniteur attend la fin d'un échange radio pour parler, et la Tour attend
        // qu'il ait fini pour donner une autorisation (au niveau 1, il a la même voix que le pilote à la radio)
        this.atc.standby = Boolean(this._state.speaking) && !step.flight;
        if (!this._state.spoken) {
            const radioQuiet = !this.atc.busy && !(this.level === 1 && this.atc.pending);
            if (safe(() => step.wait(c)) && (step.urgent || radioQuiet)) this._enter();
            else {
                // Niveau 1 : instruction reçue juste à la fin de l'étape précédente (après l'atterrissage, « dégagez par
                // A », l'avion vite arrêté) : le moniteur collationne aussi entre deux étapes, sinon la radio attend le
                // collationnement, l'étape attend la radio, et la leçon reste bloquée
                if (this.level === 1 && this.atc.pending) this._autoRadio(step, c, delta);
                return;
            }
        }
        if (step.parts) this._refreshParts(step, c);
        // Mesures de l'étape (leçons du registre : critères notés)
        if (step.measure && this.tools) safe(() => step.measure(c, this.tools, delta));
        if (this._state.glanceUntil && this._time > this._state.glanceUntil) {
            this._state.glanceUntil = null;
            if (this.cameraGuide) this.pilotView();
        }
        // Commande manœuvrée, la suite se passe dehors : la cible s'éteint, retour à la vue du pilote
        if (step.lookOutWhen && !this._state.lookedOut && safe(() => step.lookOutWhen(c))) {
            this._state.lookedOut = true;
            this.highlighter.set([]);
            if (this.cameraGuide) this.pilotView();
        }
        // Action à faire une fois la consigne dite (ATIS : il ne démarre pas pendant que le moniteur parle)
        if (step.afterSay && !this._state.afterDone && !this._state.speaking) {
            this._state.afterDone = true;
            step.afterSay(c, this);
        }
        if (this.level === 1 || this._state.skipped) this._autoRadio(step, c, delta);
        else this._radioHints(step, c);
        this._adviseFlight(c);
        if ((this._htmlTick = (this._htmlTick ?? 0) + delta) > 0.25) {
            this._htmlTick = 0;
            this.refreshHtml();
        }
        // Étape faite (et le moniteur a fini sa phrase, sauf urgence en vol)
        const done = step.done ? safe(() => step.done(c, this._state.flags, delta)) : Boolean(step.radio);
        // Voix réaliste encore en téléchargement (premier lancement) : on n'attend pas qu'il ait parlé, juste le temps
        // de lire la consigne. Et quelle que soit la voix, jamais plus que le temps de dire la phrase (son bloqué par le
        // navigateur, calcul de la voix en retard : la leçon ne reste pas figée)
        const length = this.ui.text.textContent.length;
        const elapsed = this._time - (this._state.spokenAt ?? 0);
        const reading = (this.voices.status?.state === 'loading' && elapsed > 2 + length * 0.05) || elapsed > 4 + length * 0.08;
        const talked = !this._state.speaking || this._state.skipped || reading || (step.urgent && this._time - this._state.entered > 2.5);
        const radioDone = !step.radio || (safe(() => step.radio.until(c)) && !this.atc.busy && !this.atc.pending);
        // Explication sans action : l'étape suivante vient seule, une fois la consigne dite et le temps de la lire
        // (la dernière, le bilan, reste affichée : bouton Terminer)
        if (step.end) {
            this.ui.next.hidden = false;
            return;
        }
        if (step.next) {
            const read = Math.max(3, this.ui.text.textContent.length * 0.04 + (step.why ? step.why.length * 0.03 : 0));
            if (talked && this._time - this._state.spokenAt > read) {
                this._state.readUntil ??= this._time + READ_PAUSE;
                if (this._time > this._state.readUntil) this._next();
            }
            return;
        }
        if (done && radioDone && talked && this._time - this._state.entered > 0.6) {
            if (step.praise) this._praise();
            this._next();
            return;
        }
        if (step.flight && step.auto && talked && this._time - this._state.spokenAt > step.auto) this._next();
    }

    // Bouton « Terminer » (bilan de fin)
    continue() {
        const step = this.step;
        if (!(step?.next || step?.end) || !this._state.spoken) return;
        this._next();
    }

    _praise() {
        const words = this._t(['Très bien.', 'Parfait.', "C'est ça.", 'Bien.'], ['Very good.', 'Perfect.', "That's it.", 'Good.']);
        this.ui.praise.textContent = words[Math.floor(Math.random() * words.length)];
        this.ui.praise.classList.remove('visible');
        void this.ui.praise.offsetWidth;
        this.ui.praise.classList.add('visible');
    }

    // Niveau 1 : le moniteur fait la radio (appels, collationnements, changements de fréquence, transpondeur)
    _autoRadio(step, c, delta = 1 / 60) {
        const atc = this.atc;
        if (atc.busy || atc.blockedBy) return;
        if (atc.pending) {
            if (this._state.speaking && !step.flight) return;   // collationnement à la fin de sa phrase
            // ~0,7 s de jeu : le temps de réagir (avant : 40 images, soit 4 s à 10 images/s)
            this._readbackDelay = (this._readbackDelay ?? 0) + delta;
            if (this._readbackDelay > 0.7) {
                this._readbackDelay = 0;
                atc.choose('readback');
            }
            return;
        }
        this._readbackDelay = 0;
        if (atc.squawk && atc.transponder !== atc.squawk) atc.setTransponder(atc.squawk);
        if (atc.suggestion) {
            atc.setFrequency(atc.suggestion);
            return;
        }
        const due = this._dueRadio(step, c);
        // Message d'une étape passée : la radio d'abord, le moniteur s'interrompt pour le faire
        if (!due || (this._state.speaking && !due.owed)) return;
        if (due && this._time - (this._lastSend ?? -99) > 8) {
            if (this._state.speaking) this.voices.stopInstructor();
            this._lastSend = this._time;
            atc.choose(due.option.id);
        }
    }

    // Niveau 2 : l'élève fait la radio ; ce qu'il doit dire clignote dans le panneau, le moniteur le souffle
    _radioHints(step, c) {
        const atc = this.atc;
        const hints = [];
        let line = '';
        if (atc.pending && !atc.busy) {
            hints.push('html:.atc-collationner');
            line = this._t(`Collationnez : « ${atc.pending.message.text} »`, `Read back: "${atc.pending.message.text}"`);
            if (this._state.readbackHint !== atc.pending) {
                this._state.readbackHint = atc.pending;
                this.openAtc(true);
                this._say(this._t('Le contrôleur attend votre collationnement : répétez ses instructions. Cliquez sur « Collationner ».',
                    'The controller is waiting for your read-back: repeat his instructions. Click the flashing read-back box.'));
            }
        } else if (atc.suggestion && !atc.busy) {
            hints.push('html:.atc-frequence-conseil');
            line = this._t('Changez de fréquence : cliquez sur la case clignotante', 'Change frequency: click the flashing box');
            if (this._state.freqHint !== atc.suggestion) {
                this._state.freqHint = atc.suggestion;
                this.openAtc(true);
                this._say(this._t('Changez de fréquence : affichez celle du contrôleur qui vous gère maintenant, la case clignote dans le panneau radio.',
                    'Change frequency: select the controller who is now in charge of you, the box is flashing in the radio panel.'));
            }
        } else if (atc.squawk && atc.transponder !== atc.squawk && !atc.busy) {
            hints.push('html:#atc-xpdr');
            line = this._t(`Affichez ${atc.squawk} au transpondeur (case Transpondeur, puis Entrée)`, `Squawk ${atc.squawk} (Transponder box, then Enter)`);
            if (this._state.squawkHint !== atc.squawk) {
                this._state.squawkHint = atc.squawk;
                this.openAtc(true);
                this._say(this._t(`Le contrôleur vous a donné un code transpondeur : ${[...atc.squawk].join(' ')}. Tapez-le dans la case Transpondeur du panneau radio, puis Entrée. Il permet au radar de vous identifier.`,
                    `The controller gave you a transponder code: ${[...atc.squawk].join(' ')}. Type it in the Transponder box of the radio panel, then press Enter. It lets the radar identify you.`));
            }
        } else {
            const due = this._dueRadio(step, c);
            if (due) {
                hints.push(`radio:${due.option.id}`);
                line = this._t(`Dites : « ${due.option.message.text} »`, `Say: "${due.option.message.text}"`);
                // Message oublié d'une étape passée : le moniteur le rappelle, une fois
                if (due.owed && this._owedHint !== due.step) {
                    this._owedHint = due.step;
                    this.openAtc(true);
                    this._say(this._t(`N'oubliez pas le message radio « ${due.step.title} » : il clignote dans le panneau radio.`,
                        `Don't forget the "${due.step.title}" radio call: it is flashing in the radio panel.`));
                }
            } else if (step.radio && atc.busy) line = this._t('Écoutez la réponse…', 'Listen to the answer…');
        }
        this.ui.hint.textContent = line;
        this.ui.hint.hidden = !line;
        this._htmlFromHints = hints;
    }

    // Conseils en vol et au roulage (vitesse, inclinaison…), sans répéter trop souvent
    _adviseFlight(c) {
        // Leçons du registre : seulement les conseils que la leçon garde (def.advice ; un décrochage voulu n'est pas une faute)
        const allowed = this.def ? new Set(this.def.advice ?? []) : null;
        const advise = (key, condition, text) => {
            if (!condition || (allowed && !allowed.has(key))) return;
            const last = this._advice.get(key) ?? -1e9;
            if (this._time - last < ADVICE_COOLDOWN) return;
            this._advice.set(key, this._time);
            this.stats.advice++;
            this.ui.advice.textContent = text;
            this.ui.advice.classList.remove('visible');
            void this.ui.advice.offsetWidth;
            this.ui.advice.classList.add('visible');
            if (!this._state.speaking) this._say(text);
        };
        const t = (fr, en) => this._t(fr, en);
        advise('stall', c.airborne && this.controls.isNearStall(), t('Attention, vitesse trop faible ! Rendez la main : poussez un peu sur le manche, touche Z.',
            'Careful, speed too low! Ease off: push the yoke forward a little, Z key.'));
        advise('bank', c.airborne && Math.abs(c.roll) > 0.62, t("Trop incliné : revenez vers 20 à 30 degrés d'inclinaison.", 'Too much bank: come back to 20 to 30 degrees.'));
        advise('taxi', c.onGround && c.groundKt > 18 && c.s && c.s.zone !== 'runway', t('Vous roulez trop vite. Au roulage, pas plus de 10 nœuds : réduisez les gaz, freinez avec B.',
            'You are taxiing too fast. No more than 10 knots: reduce power, brake with B.'));
        advise('fast', c.airborne && c.speedKt > 125, t('Trop vite pour le tour de piste : réduisez les gaz.', 'Too fast for the circuit: reduce power.'));
        // Réchauffe carburateur (POH 172P p. 4-10, Balked Landing : plein gaz, « Carburetor Heat -- COLD », volets 20° ;
        // p. 4-9 et 4-20 : réchauffe tirée avant toute réduction importante)
        advise('carbHeatFull', c.airborne && c.sys.switches.carbHeat && c.throttle > 0.9, t('Plein gaz : repoussez la réchauffe carburateur, touche ², pour avoir toute la puissance.',
            'Full power: push the carburettor heat in, ² key, for full power.'));
        advise('carbHeatIdle', c.airborne && !c.sys.switches.carbHeat && c.throttle < 0.25 && c.aal > 200, t('Gaz réduits : tirez la réchauffe carburateur, touche ². À bas régime, le carburateur givre facilement.',
            'Power reduced: pull the carburettor heat, ² key. At low power the carburettor ices easily.'));
        const circuitFt = siteAltitude(this.site, this.site?.height ?? 1000);
        advise('low', c.airborne && c.aal < 300 && !c.s?.final && c.along !== undefined && c.along < 0, t(`Vous êtes trop bas : remettez de la puissance et remontez vers ${circuitFt} pieds.`,
            `You are too low: add power and climb back to ${circuitFt} feet.`));
    }

    // --- Éléments de la page qui clignotent (panneau radio) --------------------------------------------
    refreshHtml() {
        const list = [...(this._htmlFromStep ?? []), ...(this._htmlFromHints ?? [])];
        this._setHtml(list);
    }

    _setHtml(list) {
        for (const element of this._htmlTargets) element.classList.remove('tuto-cible');
        this._htmlTargets = [];
        if (!this.active) return;
        for (const target of list) {
            const selector = target.startsWith('radio:') ? `#atc-choix [data-option="${target.slice(6)}"]` : target.slice(5);
            for (const element of document.querySelectorAll(selector)) {
                element.classList.add('tuto-cible');
                this._htmlTargets.push(element);
            }
        }
    }

    _render() {
        const step = this.step;
        if (!step) return;
        this.ui.phase.textContent = step.phase;
        this.ui.title.textContent = step.title;
        this.ui.count.textContent = `${this.index + 1} / ${this.steps.length}`;
        this.ui.progress.style.width = `${(100 * this.index) / this.steps.length}%`;
        this.ui.why.textContent = step.why ?? '';
        this.ui.why.hidden = !step.why;
        this.ui.next.hidden = !step.end;
        // (waiting : texte, ou fonction de la situation : repère de l'aérodrome selon la piste)
        let waiting = step.waiting;
        if (typeof waiting === 'function') { try { waiting = waiting(this._context()); } catch { waiting = null; } }
        if (!this._state.spoken) this.ui.text.textContent = waiting ?? this._t('Continuez…', 'Carry on…');
        this.ui.hint.hidden = true;
    }

    // --- Leçons du registre (lot 6) ------------------------------------------------------------------
    // Outils donnés à def.build (voir js/lessons/index.js)
    _tools() {
        const EN = this.lang === 'en';
        const criterion = (key) => this.def?.criteria?.find((c) => c.key === key);
        const tools = {
            lang: this.lang, EN, KT, T: (fr, en) => (EN ? en : fr), lesson: this.def, plan: this.plan,
            wrap: (a) => ((a % 360) + 540) % 360 - 180, headingDiff, cap,
            capSay: (h) => (EN ? capSpokenEn(h) : capSpoken(h)),
            // Valeur d'un critère : la pire gardée (max, abs : la plus grande ; min : la plus petite ; bool : toutes vraies).
            // Pendant une démonstration du moniteur (Montrer, Passer), le critère est noté « démontré »
            measure: (key, value) => {
                if (value === null || value === undefined || (typeof value === 'number' && !Number.isFinite(value))) return;
                // (pire valeur de l'élève et du moniteur gardées à part : LessonGrade.recordMeasure)
                this.results[key] = recordMeasure(this.results[key], value,
                    { compare: criterion(key)?.compare ?? 'max', shown: Boolean(this._demo?.shown) });
            },
            set: (key, value) => {
                const shown = Boolean(this._demo?.shown), before = this.results[key];
                const student = shown ? before?.student ?? null : value, demo = shown ? value : before?.shown ?? null;
                this.results[key] = { value: student ?? demo, demonstrated: student === null, student, shown: demo, merged: value };
            },
            get: (key) => this.results[key]?.merged ?? this.results[key]?.value,
            mark: (name) => { this._marks[name] = this._time; },
            since: (name) => (this._marks[name] === undefined ? Infinity : this._time - this._marks[name]),
            // Degrés tournés depuis track(nom) (+ = à droite), comptés à chaque image
            track: (name) => { this._tracks[name] = { last: this.controls.getHeading(), total: 0 }; },
            turned: (name) => this._tracks[name]?.total ?? 0,
            failEngine: () => this.setEngineFailure?.(true),
            restoreEngine: () => this.setEngineFailure?.(false),
            // Pannes du module (lot 11, étape 4) : posée par la leçon (cause « lecon », reposée après la touche R, remise en
            // état à la fin de la leçon), remise en état, état
            fail: (id, params = {}) => this.setFailure?.(id, true, params),
            repair: (id) => this.setFailure?.(id, false),
            failed: (id) => Boolean(this.failures?.failed(id)),
            // Leçon du R44 : oublie le toucher gardé (c.heli.touchdown) ; le prochain toucher des patins sera relevé
            clearTouchdown: () => { this._touchdown = null; },
        };
        return tools;
    }

    // Étapes de la leçon, plus le bilan (note dite et affichée, progression enregistrée)
    _buildLesson(def) {
        const T = this.tools.T;
        const steps = def.build(this.lang, this.tools).map((step) => ({ phase: def.title?.[this.lang] ?? def.title?.fr ?? '', praise: Boolean(step.done), ...step }));
        steps.push({ phase: T('Bilan', 'Debrief'), title: T('Bilan de la leçon', 'Lesson debrief'), end: true, camera: 'pilot', urgent: true,
            enter: () => this._finishLesson(), say: () => this._gradeSpeech() });
        for (const step of steps) {
            step.hasWait = Boolean(step.wait);
            step.wait ??= () => true;
        }
        return steps;
    }

    // Note de la leçon : critères mesurés et écarts du débriefing (FlightReview) retenus par la leçon, crash toujours
    _finishLesson() {
        if (this.grade || !this.def) return this.grade;
        const kinds = new Set([...(this.def.reviewKinds ?? []), 'crash']);
        let deviations = [];
        try { deviations = (this.reviewFlight?.() ?? []).filter((d) => kinds.has(d.kind)); } catch (error) { console.warn('Bilan :', error); }
        // Accident sans écart relevé (vol trop court pour le carnet) : compté quand même
        if (this.controls.isCrashed() && !deviations.some((d) => d.kind === 'crash')) deviations.push({ kind: 'crash', severity: 'severe', message: this._t('Accident.', 'Crash.'), t: 0 });
        this.grade = gradeLesson({ criteria: this.def.criteria ?? [], results: this.results, deviations, lang: this.lang });
        this.grade.lesson = this.def.id;
        // (mode test : rien n'est écrit, la progression des essais précédents reste en mémoire)
        const persist = this.persistProgress !== false;
        this.progress = saveProgress(this.def.id, this.grade, { persist, progress: persist ? undefined : this.progress });
        this._showGrade(this.grade);
        return this.grade;
    }

    _gradeSpeech() {
        const g = this.grade;
        if (!g) return '';
        const missed = g.details.filter((d) => d.ok === false).map((d) => d.label);
        const shown = g.details.filter((d) => d.demonstrated).length;
        return this._t(
            `Leçon terminée : ${g.score} sur 100, ${g.mention}. ${missed.length ? `À travailler : ${missed.join(', ')}.` : g.passed ? 'Tous les critères sont tenus.' : ''}${shown ? ` ${shown} critère${shown > 1 ? 's' : ''} montré${shown > 1 ? 's' : ''} par le moniteur, non noté${shown > 1 ? 's' : ''}.` : ''}${g.penalties.length ? ` ${g.penalties.length} écart${g.penalties.length > 1 ? 's' : ''} relevé${g.penalties.length > 1 ? 's' : ''} au débriefing.` : ''}`,
            `Lesson complete: ${g.score} out of 100, ${g.mention}. ${missed.length ? `To work on: ${missed.join(', ')}.` : g.passed ? 'All criteria met.' : ''}${shown ? ` ${shown} criteri${shown > 1 ? 'a' : 'on'} shown by the instructor, not graded.` : ''}${g.penalties.length ? ` ${g.penalties.length} deviation${g.penalties.length > 1 ? 's' : ''} found in the debrief.` : ''}`);
    }

    // Tableau des critères dans le panneau du moniteur (ui.grade, facultatif) ; null : caché
    _showGrade(g) {
        const box = this.ui.grade;
        if (!box) return;
        box.replaceChildren();
        box.hidden = !g;
        if (!g) return;
        const fmt = (v, unit) => (typeof v === 'number' ? `${Math.round(v * 10) / 10}${unit ? ` ${unit}` : ''}` : v === true ? this._t('oui', 'yes') : v === false ? this._t('non', 'no') : '—');
        const head = document.createElement('p');
        head.className = `moniteur-note-total ${g.passed ? 'reussi' : 'echec'}`;
        head.textContent = `${g.score} / 100 · ${g.mention}`;
        box.append(head);
        const table = document.createElement('table');
        for (const d of g.details) {
            const row = table.insertRow();
            row.className = d.demonstrated ? 'montre' : d.ok ? 'tenu' : 'manque';
            row.insertCell().textContent = d.demonstrated ? '◆' : d.ok ? '✓' : '✗';
            row.insertCell().textContent = d.label;
            const sign = { max: '≤', min: '≥', abs: '±', bool: '' }[d.compare] ?? '';
            row.insertCell().textContent = d.compare === 'bool' ? fmt(d.value) : `${fmt(d.value, d.unit)} (${sign}${fmt(d.limit, d.unit)})`;
            row.title = d.source;
        }
        box.append(table);
        if (g.penalties.length) {
            const p = document.createElement('p');
            p.className = 'moniteur-note-ecarts';
            p.textContent = g.penalties.map((x) => `−${x.points} : ${x.message}`).join(' · ');
            box.append(p);
        }
    }

    // Le moniteur prend les commandes (démonstration de l'étape) ; auto : il joue la leçon (tests, Passer) ; shown : les
    // critères mesurés pendant ce temps sont notés « démontré »
    _startDemo({ auto = false, shown = true } = {}) {
        this._demo = { index: this.index, auto, shown };
        this.instructor.reset();
        this.heliInstructor.reset();
        if (!auto) this._notice(this._t("J'ai les commandes : regardez, je vous montre.", 'I have control: watch, I will show you.'));
    }

    _stopDemo(reason = null) {
        if (!this._demo) return;
        this._demo = null;
        this.instructor.reset();
        this.heliInstructor.reset();
        if (reason === 'student') this._notice(this._t('Vous avez les commandes.', 'You have control.'));
        else if (reason === 'end') this._notice(this._t('À vous : vous avez les commandes.', 'Your turn: you have control.'));
    }

    _notice(text) {
        const el = this.ui.advice;
        if (el) {
            el.textContent = text;
            el.classList.remove('visible');
            void el.offsetWidth;
            el.classList.add('visible');
        }
        if (!this._state?.speaking) this.voices.speakInstructor?.(text)?.catch?.(() => {});
    }

    // Sortie du moniteur pour le canal du pilote automatique (simulator.js, à chaque pas avant la physique) : null quand il
    // n'a pas les commandes. sensors : ceux du KAP 140 plus side (voir InstructorPilot.js). Les gaz sont posés ici
    instructorOutput(dt, sensors) {
        if (!this.active || !this._demo) return null;
        const step = this.step;
        if (!step?.demo || this._demo.index !== this.index || this.controls.isCrashed()) return null;
        // L'élève touche aux commandes : il les reprend
        if (this.pilotInput?.()) {
            this._stopDemo('student');
            return null;
        }
        let plan;
        try { plan = step.demo(this._context(), this.tools); } catch { plan = null; }
        if (!plan) return null;
        this._gestures(plan);
        // Leçon du R44 (lot 14, E8) : pilote de l'hélicoptère, capteurs du R44 (même calcul au banc et en jeu) ; collectif
        // (throttle) et poignée des gaz (grip) posés ici
        const heli = this.heliLesson;
        const out = heli ? this.heliInstructor.update(dt, this._heliSensors(), plan) : this.instructor.update(dt, sensors, plan);
        if (out && out.throttle !== null && out.throttle !== undefined) this.controls.throttle = out.throttle;
        if (heli && out && out.grip !== null && out.grip !== undefined) this.aircraftSystems?.()?.setGrip?.(out.grip);
        return out;
    }

    // --- Leçon du R44 (lot 14, E8 ; js/lessons/autorotation.js) -------------------------------------------------------
    // Leçon du registre faite sur le R44 (setup.aircraft)
    get heliLesson() {
        return this.def?.setup?.aircraft === 'r44';
    }

    // Hauteur du bas des patins au-dessus du sol sous l'appareil (m) : origine du modèle moins sa hauteur posé (minAltitude,
    // R44 : bas des tubes des patins), sur l'état du calcul (au pas de la physique)
    _skidHeight() {
        const p = this.aircraft.position;
        return p.y - this.groundHeight(p.x, p.z) - (this.controls.model.minAltitude ?? 0);
    }

    // Capteurs du pilote de l'hélicoptère (HeliInstructorPilot.js) : valeurs vraies du modèle et des systèmes
    _heliSensors() {
        const m = this.controls.model, sys = this.aircraftSystems?.() ?? this.systems;
        return { iasKt: (m.indicatedSpeed ?? 0) / 0.514444, vy: m.velocity.y, agl: this._skidHeight(), gs: Math.hypot(m.velocity.x, m.velocity.z),
            rotor: m.rotorPercent ?? 100, collective: m.throttle, grip: sys?.grip, onGround: Boolean(m.onGround) };
    }

    // État du R44 pour les étapes et les critères de la leçon (c.heli) : hauteur des patins (ft), régimes (%), autorotation
    // (R44Limits.r44Autorotating : moteur arrêté ou aiguilles séparées), collectif, poignée, vitesse sol (kt), vario vrai
    // (ft/min), Vne moteur coupé du jour (KIAS ; null : vol interdit), premier toucher des patins (taux, vitesse sol, rotor,
    // assiette : relevés à l'événement 'touchdown' du modèle, au pas où il arrive)
    _heliState() {
        const m = this.controls.model, sys = this.aircraftSystems?.() ?? this.systems;
        if (m && !(this._touchdownWatched ??= new WeakSet()).has(m)) {
            this._touchdownWatched.add(m);
            m.addEventListener?.('touchdown', (e) => {
                if (!this.active || !this.heliLesson || this._touchdown || this.controls.model !== m) return;
                _forward.set(0, 0, -1).applyQuaternion(this.aircraft.quaternion);
                this._touchdown = { fpm: e.impact / 0.3048 * 60, gsKt: Math.hypot(m.velocity.x, m.velocity.z) / 0.514444, rotor: m.rotorPercent,
                    pitch: Math.asin(Math.max(-1, Math.min(1, _forward.y))) * 180 / Math.PI, time: this._time };
            });
        }
        const rotor = m.rotorPercent ?? 0, engine = sys?.enginePercent ?? 0, running = Boolean(sys?.running);
        const limits = this.heliSpeedLimits?.() ?? null;
        return {
            agl: this._skidHeight() / 0.3048, rotor, engine, running, autorotating: r44Autorotating({ running, enginePercent: engine, rotorPercent: rotor }),
            collective: m.throttle, grip: sys?.grip ?? null, governor: Boolean(sys?.switches?.governor),
            gsKt: Math.hypot(m.velocity.x, m.velocity.z) / 0.514444, vsFpm: m.velocity.y / 0.3048 * 60, onGround: Boolean(m.onGround),
            vneOff: limits?.engineOff ?? null, touchdown: this._touchdown,
        };
    }

    get demonstrating() {
        return Boolean(this._demo);
    }

    // Gestes de la démonstration (lot 11, étape 4) : plan.gestures = [{ at (s depuis que l'étape est dite), name
    // (interrupteur de Systems.switches : 'avionics', 'masterBat', 'pitotHeat'…), value }], chacun fait une fois par
    // étape, par la dépendance setSwitch (js/sim/Lessons.js : comme un clic dans la cabine). InstructorPilot.js reste pur
    // (gouvernes, trim et gaz seulement)
    _gestures(plan) {
        const list = plan.gestures;
        const state = this._state;
        if (!list?.length || !this.setSwitch || !state?.spoken) return;
        const done = (state.gestures ??= new Set());
        const elapsed = this._time - (state.spokenAt ?? this._time);
        list.forEach((gesture, i) => {
            if (done.has(i) || elapsed < (gesture.at ?? 0)) return;
            done.add(i);
            this.setSwitch(gesture.name, gesture.value);
        });
    }

    // Fin : bilan
    summary() {
        if (this.def) {
            const g = this.grade;
            return g ? this._t(`${this.def.title?.fr ?? this.def.id} : ${g.score}/100, ${g.mention}.`, `${this.def.title?.en ?? this.def.id}: ${g.score}/100, ${g.mention}.`) : '';
        }
        const minutes = Math.round((performance.now() - this.startedAt) / 60000);
        return this._t(`Vol terminé en ${minutes} minute${minutes > 1 ? 's' : ''}, ${this.stats.advice} conseil${this.stats.advice > 1 ? 's' : ''} du moniteur en cours de route.`,
            `Flight completed in ${minutes} minute${minutes > 1 ? 's' : ''}, with ${this.stats.advice} piece${this.stats.advice > 1 ? 's' : ''} of advice from your instructor along the way.`);
    }
}

// Points du plan type (repère de l'aérodrome, Airport.js : ESME = monde) -> monde de l'aérodrome de la leçon
const onField = (c, points) => points.map(([x, z]) => {
    const field = c.atc.airport.current ?? c.atc.airport;
    const p = field.toWorld(x, z);
    return [p.x, p.z];
});
const fieldLocal = (c, x, z) => (c.atc.airport.current ?? c.atc.airport).toLocal(x, z);
// Altitude dite par le moniteur pour une hauteur au-dessus du terrain (ft) : la hauteur elle-même à ESME (terrain à
// l'altitude 0 : l'altimètre la lit) ; carte « Provence » : l'altitude QNH lue à l'altimètre, arrondie à 50 ft
const siteAltitude = (site, aal) => (site?.fieldFt ? Math.round((aal + site.fieldFt) / 50) * 50 : aal);

// Anneaux de roulage du point d'attente à l'alignement : la voie de circulation rejoint la piste en son milieu ; on entre
// sur la piste, on la remonte jusqu'au seuil de la piste en service (à côté de l'axe), demi-tour, arrêt aligné sur l'axe
const LINEUP_PATH = [[500, 22], [470, 8], [370, 8], [270, 8], [170, 8], [80, 10], [40, 10], [22, 0], [40, -10], [70, 0]];
const LINEUP_AT = 70;   // m : point d'alignement, après le seuil
function lineUpGuide(c) {
    const rw = c.s ? c.atc.departureRunway : null;
    if (!rw) return [];
    // Côté de la piste où se trouve l'avion (celui de la voie de circulation)
    const side = (c.position.x - rw.threshold.x) * rw.left.x + (c.position.z - rw.threshold.z) * rw.left.z > 0 ? 1 : -1;
    return LINEUP_PATH.map(([along, lateral]) => [rw.threshold.x + rw.direction.x * along + rw.left.x * lateral * side,
        rw.threshold.z + rw.direction.z * along + rw.left.z * lateral * side]);
}
// Distance au seuil de la piste du départ, le long de l'axe (m)
const alongDeparture = (c) => {
    const rw = c.atc.departureRunway;
    return (c.position.x - rw.threshold.x) * rw.direction.x + (c.position.z - rw.threshold.z) * rw.direction.z;
};

// --- Le programme : de l'avion éteint au parking à l'arrêt moteur après un tour de piste ----------------------------
// Étape : { phase, title, say (texte ou fonction), why, target (commande(s), 'inst:…', 'html:…', 'radio:…'),
//   camera ('pilot' | 'none'), done (c, flags, delta), wait (c) : moment où le moniteur parle, next (explication sans
//   action : la suite vient une fois la consigne dite), end (bilan : bouton Terminer),
//   radio { ids, until } : message radio à faire passer (niveau 1 : par le moniteur), guide (balises de roulage),
//   urgent (en vol : on n'attend pas la fin de la phrase), praise, frame (toutes les cibles dans la même vue),
//   lookOutWhen (c) : commande faite, la caméra revient à la vue du pilote }
// site (Initiation._site) : tour de piste publié de l'aérodrome (carte « Provence ») ; {} : ESME, consignes d'origine
// night (lot 15) : tour de piste de nuit : éclairage des instruments et balisage allumé par le pilote (PCL) en plus
function buildSteps(level, lang = 'fr', site = {}, { night = false } = {}) {
    const L1 = level === 1;
    // Hauteurs du circuit (ft au-dessus du terrain) et altitudes dites (QNH sur la carte « Provence ») : H = 1000 à ESME
    const H = site.height ?? 1000;
    const A = (aal) => siteAltitude(site, aal);
    const lm = site.landmarks ?? {};
    const lmName = (k) => (lm[k] ? (lang === 'en' ? lm[k].en : lm[k].fr) : null);
    const published = (c) => Boolean(site.crosswind?.[c.runway?.name]);   // virage vent traversier publié pour cette piste
    const EN = lang === 'en';
    const T = (fr, en) => (EN ? en : fr);
    const capSay = (h) => (EN ? capSpokenEn(h) : capSpoken(h));
    // Piste dite comme à la radio : « piste trois six » / « runway three six »
    // Côté du tour de piste de la piste de la leçon : virages, touche d'inclinaison, caps des branches
    const right = (c) => c.runway?.circuit === 'right';
    const hand = (c) => (right(c) ? T('droite', 'right') : T('gauche', 'left'));
    const bankKey = (c) => (right(c) ? 'D' : 'Q');
    const turned = (c, deg) => c.runway.heading + (right(c) ? deg : -deg);   // cap après un virage de deg° côté circuit
    const rwySay = (rw) => T(`piste ${[...rw.name].map((d) => DIGITS_FR[d]).join(' ')}`, `runway ${[...rw.name].map((d) => DIGITS_EN[d]).join(' ')}`);
    const steps = [];
    const siteIntro = site.altitudeFt ? T(` Nous sommes à ${site.name} : le tour de piste se fait à l'est de la piste, à ${site.altitudeFt} pieds au QNH, soit ${Math.round(H / 50) * 50} pieds au-dessus du terrain.`,
        ` We are at ${site.name}: the circuit is flown east of the runway, at ${site.altitudeFt} feet on the QNH, which is ${Math.round(H / 50) * 50} feet above the airfield.`) : '';
    // Gestes des 900 pieds faits : volets rentrés, phare d'atterrissage éteint
    const after900 = (c) => c.flaps === 0 && !c.sys.switches.land;
    // Phases : clé (les étapes en vol avancent d'elles-mêmes) et nom affiché
    const PH = {
        intro: T('Présentation', 'Introduction'), prestart: T('Avant la mise en route', 'Before start'), start: T('Mise en route', 'Engine start'),
        taxi: T('Roulage', 'Taxi'), before: T('Avant le décollage', 'Before take-off'), takeoff: T('Décollage', 'Take-off'),
        circuit: T('Tour de piste', 'Traffic circuit'), landing: T('Atterrissage', 'Landing'), after: T("Après l'atterrissage", 'After landing'),
        shutdown: T('Arrêt', 'Shutdown'),
    };
    const FLIGHT = new Set(['takeoff', 'circuit', 'landing']);
    const add = (key, step) => steps.push({ phase: PH[key], flight: FLIGHT.has(key), praise: Boolean(step.done), ...step });
    const radio = (key, { title, ids, until, say1, say2, why, ...rest }) => add(key, {
        title, why, radio: { ids, until }, say: L1 ? say1 : say2, ...rest,
    });

    // --- Présentation -------------------------------------------------------------------------------
    let P = 'intro';
    add(P, { title: T('Bienvenue à bord', 'Welcome aboard'), next: true, camera: 'pilot',
        say: L1 ? T("Bonjour et bienvenue ! Je suis votre moniteur. Aujourd'hui, nous allons faire un tour de piste complet : mise en route, roulage, décollage, tour de piste, atterrissage et retour au parking. Je m'occupe de la radio, vous vous concentrez sur le pilotage.",
            "Hello and welcome! I'm your flight instructor. Today we'll fly a complete traffic circuit: engine start, taxi, take-off, circuit, landing and back to the parking. I'll handle the radio, you focus on flying.") + siteIntro
            : T("Bonjour et bienvenue ! Je suis votre moniteur. Aujourd'hui, nous allons faire un tour de piste complet, et cette fois c'est vous qui parlez aux contrôleurs. Je vous soufflerai quoi dire à chaque étape.",
                "Hello and welcome! I'm your flight instructor. Today we'll fly a complete traffic circuit, and this time you'll talk to the controllers yourself. I'll tell you what to say at each step.") + siteIntro,
        why: T('Astuce : la caméra se tourne vers chaque commande à utiliser, et celle-ci clignote en jaune. Le bouton Montrer la retrouve, Répéter me fait redire la consigne.',
            'Tip: the camera turns towards each control you need, and it flashes yellow. Show finds it again, Repeat makes me say the instruction again.') });
    add(P, { title: T('Regarder autour de soi', 'Looking around'), next: true, camera: 'pilot',
        say: T('Pour regarder autour de vous, glissez avec la souris. La molette zoome. Les touches 1 à 9 donnent des vues rapprochées du tableau de bord, et C recentre la vue. On clique sur les boutons et interrupteurs pour les manœuvrer.',
            'To look around, drag with the mouse. The wheel zooms. Keys 1 to 9 give close-up views of the instrument panel, and C re-centres the view. You click on knobs and switches to operate them.') });
    add(P, { title: T('Les instruments de vol', 'The flight instruments'), next: true, target: ['inst:asi', 'inst:ai', 'inst:alt'],
        say: T("Voici les trois instruments les plus importants. À gauche, l'anémomètre : la vitesse par rapport à l'air, en nœuds. Au centre, l'horizon artificiel : l'attitude de l'avion, nez haut ou bas, ailes inclinées. À droite, l'altimètre : l'altitude, en pieds.",
            'Here are the three most important instruments. On the left, the airspeed indicator: our speed through the air, in knots. In the middle, the attitude indicator: nose up or down, wings banked. On the right, the altimeter: our altitude, in feet.'),
        why: T('Vitesse, assiette, altitude : ce trio se surveille en permanence.', 'Speed, attitude, altitude: keep an eye on these three all the time.') });
    add(P, { title: T('Les autres instruments', 'The other instruments'), next: true, target: ['inst:tc', 'inst:dg', 'inst:vsi'],
        say: T("En dessous : l'indicateur de virage avec sa bille, qui doit rester au centre ; le conservateur de cap, qui donne la direction ; et le variomètre, qui dit si l'on monte ou si l'on descend.",
            'Below them: the turn coordinator with its ball, which should stay centred; the heading indicator, which gives our direction; and the vertical speed indicator, which tells us if we are climbing or descending.') });

    // --- Avant la mise en route ---------------------------------------------------------------------------
    P = 'prestart';
    add(P, { title: T('Frein de parking', 'Parking brake'), target: 'brake', done: (c) => c.controls.parkingBrake,
        say: T("Première vérification : le frein de parking doit être serré, sinon l'avion avancera dès la mise en route. Il clignote sous le tableau : s'il est desserré, cliquez dessus.",
            'First check: the parking brake must be set, otherwise the aeroplane will move as soon as the engine starts. It is flashing under the panel: if it is released, click on it.'),
        why: T('Un avion qui démarre frein desserré peut rouler tout seul vers un obstacle.', 'An aeroplane started with the brake off can roll into an obstacle on its own.') });
    add(P, { title: T('Batterie : master BAT', 'Battery: master BAT'), target: 'switch:masterBat', done: (c) => c.sys.switches.masterBat,
        say: T("On met l'avion sous tension. Cliquez sur la moitié droite de l'interrupteur rouge MASTER, marquée BAT.",
            "Let's power up the aeroplane. Click the right half of the red MASTER switch, marked BAT."),
        why: T('La batterie alimente le démarreur, la radio et les instruments électriques.', 'The battery powers the starter, the radio and the electric instruments.') });
    if (night) {
        add(P, { title: T('Éclairage des instruments', 'Instrument lighting'), target: 'panelLights', done: (c) => c.sys.panelLights >= 0.4,
            act: (c) => c.sys.setPanelLights(0.7),
            say: T("Il fait nuit : montez l'éclairage des instruments, le rhéostat sous le tableau, touche L (Maj + L pour baisser) ou la molette. Assez pour lire les aiguilles, pas plus : un tableau trop brillant éblouit et cache le dehors.",
                "It is night: turn up the instrument lighting, the dimmer below the panel, L key (Shift + L to dim) or the mouse wheel. Enough to read the needles, no more: a panel that is too bright dazzles you and hides the outside."),
            why: T("L'œil met une demi-heure à s'habituer au noir et le perd en un instant devant une lumière vive : le projecteur rouge du plafond éclaire la cabine sans gâcher la vision de nuit.",
                'The eye takes half an hour to adapt to darkness and loses it in an instant to a bright light: the red overhead flood light lights the cabin without spoiling night vision.') });
    }
    add(P, { title: T('Feu anticollision', 'Beacon'), target: 'switch:beacon', done: (c) => c.sys.switches.beacon,
        say: T("Allumez le feu anticollision : l'interrupteur BCN, dans la rangée du bas.", 'Switch on the anti-collision beacon: the BCN switch, in the bottom row.'),
        why: T('Ce feu rouge tournant prévient les personnes autour que le moteur va démarrer.', 'This rotating red light warns people around that the engine is about to start.') });
    add(P, { title: T('Avionique', 'Avionics'), target: 'switch:avionics', done: (c) => c.sys.switches.avionics,
        say: T("Allumez l'avionique : la moitié gauche de l'interrupteur blanc AVIONICS, marquée BUS 1. Elle alimente la radio et le transpondeur.",
            'Switch on the avionics: the left half of the white AVIONICS switch, marked BUS 1. It powers the radio and the transponder.') });
    // iPad : pas de barre de menus, la fenêtre radio s'ouvre par le bouton RADIO (panneaux de la tablette)
    const tablet = isTablet();
    add(P, { title: T('Afficher la radio', 'Show the radio'), target: tablet ? 'html:.tb-principal[data-principal="radio"], [data-tuile="fenetre-radio"]' : 'html:#atc-bouton', camera: 'none', done: (c) => c.atcOpen, act: (c, t) => t.openAtc(true),
        say: tablet
            ? T("Affichez le panneau radio : touchez RADIO en haut à droite, encadré en jaune, puis TOUR et FENÊTRE RADIO. Les messages échangés avec le contrôleur s'y affichent.",
                'Show the radio panel: tap RADIO at the top right, framed in yellow, then TOUR and FENÊTRE RADIO. The messages exchanged with the controller appear there.')
            : T("Affichez le panneau radio : dans la barre de menus en haut, cliquez sur Tour, encadré en jaune. Les messages échangés avec le contrôleur s'y affichent. Si la barre est cachée, la touche Échap la fait réapparaître.",
                'Show the radio panel: in the menu bar at the top, click Tour, framed in yellow. The messages exchanged with the controller appear there. If the bar is hidden, the Escape key brings it back.'),
        why: T('Le panneau radio garde la trace écrite de chaque message : utile si on a mal entendu.', 'The radio panel keeps a written record of every message: useful if you missed something.') });
    if (L1) {
        add(P, { title: T("Écouter l'ATIS", 'Listen to the ATIS'), camera: 'pilot', afterSay: (c) => c.atc.playAtis(), praise: false, atis: true,
            done: (c) => c.atc.log.some((l) => l.from === 'atis') && !c.atc.busy,
            say: T("Avant d'appeler, on écoute l'ATIS : le bulletin météo enregistré de l'aérodrome. Il donne la piste en service, le vent et le calage altimétrique. Écoutez bien.",
                'Before calling, we listen to the ATIS: the recorded weather broadcast of the airfield. It gives the runway in use, the wind and the altimeter setting. Listen carefully.') });
    } else {
        add(P, { title: T("Écouter l'ATIS", 'Listen to the ATIS'), target: 'html:#atc-atis', enter: (c, t) => t.openAtc(true), atis: true,
            done: (c) => c.atc.log.some((l) => l.from === 'atis') && !c.atc.busy,
            say: T("Avant d'appeler, on écoute l'ATIS : le bulletin météo enregistré. Dans le panneau radio, cliquez sur Écouter l'ATIS. Retenez sa lettre : vous la donnerez au contrôleur.",
                'Before calling, we listen to the ATIS: the recorded weather broadcast. In the radio panel, click the ATIS button. Remember its letter: you will give it to the controller.') });
    }
    // Calage altimétrique (lot 3) : QNH de l'ATIS dans la fenêtre de Kollsman ; l'altimètre lit alors l'altitude du terrain
    add(P, { title: T('Calage altimétrique', 'Altimeter setting'), target: 'baro', frame: true,
        act: (c) => { c.avionics.baro = c.atc.qnh; },
        done: (c) => Math.abs(c.avionics.baro - c.atc.qnh) <= 1,
        say: (c) => T(`L'ATIS a donné le QNH : ${c.atc.qnh} hectopascals. Affichez-le dans la petite fenêtre de l'altimètre : molette sur le bouton en bas à gauche de l'altimètre, Maj pour aller de 10 en 10. L'altimètre indique alors l'altitude du terrain.`,
            `The ATIS gave the QNH: ${c.atc.qnh} hectopascals. Set it in the altimeter's small window: mouse wheel on the knob at the bottom left of the altimeter, Shift for steps of 10. The altimeter then reads the airfield elevation.`),
        why: T("L'altimètre mesure la pression de l'air, qui change avec la météo. Calé sur le QNH du jour, il donne l'altitude au-dessus de la mer ; une erreur d'un hectopascal, c'est environ 30 pieds de faux.",
            "The altimeter measures air pressure, which changes with the weather. Set to the day's QNH, it reads altitude above the sea; one hectopascal wrong is about 30 feet of error.") });
    radio(P, { title: T('Demander la mise en route', 'Request start-up'), ids: ['startupFirst', 'startup'], until: (c) => c.atc.state !== 'idle',
        why: T("On ne démarre pas sans l'accord du contrôleur au sol.", "We don't start the engine without the ground controller's approval."),
        say1: T("J'appelle le contrôleur Sol pour demander la mise en route. Écoutez l'échange : indicatif, position, information ATIS reçue, puis la demande.",
            "I'm calling Ground to request start-up. Listen to the call: call sign, position, ATIS information received, then the request."),
        say2: T('Appelez le contrôleur Sol pour demander la mise en route. Le message est déjà rédigé : cliquez sur la case qui clignote dans le panneau radio.',
            'Call Ground to request start-up. The message is ready: click the flashing box in the radio panel.') });

    // --- Mise en route ------------------------------------------------------------------------------
    P = 'start';
    add(P, { title: T("Robinet d'essence", 'Fuel shut-off valve'), target: 'fuelShutoff', done: (c) => !c.sys.fuelShutoff,
        say: T("Vérifiez le robinet d'essence : le bouton rouge au pied du tableau doit être enfoncé. S'il est tiré, cliquez dessus.",
            'Check the fuel shut-off valve: the red knob at the bottom of the panel must be pushed in. If it is pulled out, click on it.') });
    add(P, { title: T('Sélecteur de réservoirs', 'Fuel selector'), target: 'fuelSelector', done: (c) => c.sys.fuelSelector === 1,
        say: T("Le sélecteur de réservoirs, au plancher, doit être sur BOTH : on prend l'essence des deux ailes.", 'The fuel selector, on the floor, must be on BOTH: we take fuel from both wings.') });
    add(P, { title: T('Mixture plein riche', 'Mixture rich'), target: 'mixture', done: (c) => c.sys.mixture >= 0.95,
        say: T('Poussez la mixture à fond : la manette rouge. Cliquez sur sa moitié haute, ou appuyez plusieurs fois sur U.', 'Push the mixture fully in: the red knob. Click its upper half, or press U several times.'),
        why: T('Mixture : le dosage air-essence. Plein riche pour démarrer et au sol.', 'The mixture sets the fuel-air ratio. Full rich for starting and on the ground.') });
    // Amorçage : check-lists du 172P, « Prime — AS REQUIRED (2 to 6 strokes; none if engine is warm) » (page du POH non
    // relue). Le 172P n'a pas de pompe électrique (avant le 03/12/2026, une étape FUEL PUMP fictive)
    add(P, { title: T('Amorçage : 3 coups', 'Prime: 3 strokes'), target: 'primer', done: (c) => c.sys.primeStrokes >= 3 || c.sys.running,
        say: T("Amorcez le moteur : le bouton PRIMER, à gauche des interrupteurs. Cliquez trois fois dessus : chaque clic tire et repousse le piston, qui injecte un peu d'essence dans les cylindres.",
            'Prime the engine: the PRIMER knob, left of the switches. Click it three times: each click pulls and pushes the plunger, which squirts a little fuel into the cylinders.'),
        why: T("Moteur froid, un peu d'essence injectée directement l'aide à partir du premier coup. Deux à six coups selon la température, aucun si le moteur est encore chaud. Le 172 n'a pas de pompe électrique : l'essence descend des ailes par gravité.",
            'A cold engine starts first time with a little fuel squirted straight in. Two to six strokes depending on the temperature, none if the engine is still warm. The 172 has no electric pump: fuel flows down from the wings by gravity.') });
    add(P, { title: T('Gaz : un centimètre', 'Throttle: open slightly'), target: 'throttle', done: (c) => c.throttle >= 0.05 && c.throttle <= 0.35,
        say: T('Ouvrez un peu les gaz : un clic sur le haut de la manette noire, ou la barre Espace un court instant.', 'Open the throttle slightly: one click on the top of the black knob, or a short press on the space bar.'),
        why: T("Un filet de gaz aide le moteur à partir, sans qu'il s'emballe.", 'A little throttle helps the engine start without racing.') });
    add(P, { title: T('Démarrage : clé sur START', 'Start: key to START'), target: 'mags', done: (c) => c.sys.running,
        act: (c) => { if (!c.sys.running) c.sys.turnMagnetos(4 - c.sys.magnetos); },
        say: T("Regardez dehors que personne n'est près de l'hélice, puis tournez la clé jusqu'à START : cliquez sur sa droite plusieurs fois, ou utilisez la molette. Si le moteur ne part pas, recommencez.",
            "Look outside to make sure nobody is near the propeller, then turn the key to START: click its right side several times, or use the mouse wheel. If the engine doesn't start, try again."),
        why: T('La clé passe par OFF, R, L, BOTH puis START, qui lance le démarreur.', 'The key goes through OFF, R, L, BOTH and then START, which cranks the starter.') });
    add(P, { title: T('Volets 10°', 'Flaps 10°'), target: 'flaps:lever', done: (c) => c.flaps === 1,
        say: T('Le moteur tourne ! Sortez le premier cran de volets, 10 degrés : touche G, ou cliquez sur le bas du levier des volets. Ils restent sortis pour le décollage.',
            'The engine is running! Set the first stage of flap, 10 degrees: G key, or click the bottom of the flap lever. They stay down for take-off.'),
        why: T("Au décollage, les volets donnent plus de portance : l'avion quitte le sol plus tôt et à plus faible vitesse.",
            'For take-off, the flaps give more lift: the aeroplane leaves the ground sooner and at a lower speed.') });
    add(P, { title: T('Alternateur', 'Alternator'), target: 'switch:masterAlt', done: (c) => c.sys.switches.masterAlt,
        say: T("Branchez l'alternateur : la moitié gauche de l'interrupteur MASTER, marquée ALT. C'est lui qui recharge la batterie.",
            'Switch on the alternator: the left half of the MASTER switch, marked ALT. It charges the battery.') });
    add(P, { title: T('Feux de navigation', 'Navigation lights'), target: 'switch:nav', done: (c) => c.sys.switches.nav,
        say: T("Allumez les feux de navigation, NAV : rouge à gauche, vert à droite, blanc à l'arrière.", 'Switch on the NAV lights: red on the left, green on the right, white at the tail.') });
    add(P, { title: T('Transpondeur', 'Transponder'), target: 'xpdr:mode', done: (c) => c.avionics.xpdr.mode === 'ALT',
        say: T('Passez le transpondeur sur ALT : cliquez sur la droite de son sélecteur, deux fois.', 'Set the transponder to ALT: click the right side of its selector twice.'),
        why: T('Le transpondeur répond au radar en donnant notre code et notre altitude.', 'The transponder answers the radar with our code and our altitude.') });

    // Nuit : tour fermée, balisage éteint ; le pilote l'allume à la radio (PCL : 3, 5 ou 7 coups d'alternat sur la
    // fréquence de la tour, AIP AD 2 LFMA.23.2 ; durée de 15 min non relue pour la France)
    if (night) {
        add(P, { title: T('Allumer le balisage', 'Turn on the runway lights'), target: 'html:#atc-bouton', camera: 'none',
            done: (c) => (c.runwayLit ?? 0) >= 1, act: (c, t) => t.activateRunwayLights?.(),
            say: T("La nuit, la tour est fermée et le balisage de la piste est éteint. On l'allume nous-mêmes à la radio : affichez la fréquence de la tour sur COM 1, faites cinq coups d'alternat en moins de cinq secondes, touche N, puis revenez sur la fréquence du Sol. Les feux s'allument en pleine brillance pour un quart d'heure ; trois coups : brillance réduite ; sept : extinction.",
                "At night the tower is closed and the runway lights are off. We turn them on ourselves by radio: set the tower frequency on COM 1, make five clicks within five seconds, N key, then go back to the Ground frequency. The lights come on at full intensity for a quarter of an hour; three clicks: low intensity; seven: off."),
            why: T("Feux blancs le long de la piste, jaunes sur les 600 derniers mètres, verts au seuil vus de l'approche, rouges au bout ; le PAPI indique le plan.",
                'White lights along the runway, yellow over the last 600 metres, green at the threshold seen from the approach, red at the end; the PAPI shows the glide path.') });
    }

    // --- Roulage --------------------------------------------------------------------------------------
    P = 'taxi';
    radio(P, { title: T('Demander le roulage', 'Request taxi'), ids: ['taxiFirst', 'taxi'], until: (c) => ['taxi', 'holding', 'lineup', 'takeoff'].includes(c.atc.state),
        why: T("Le contrôleur indique le chemin jusqu'au point d'attente de la piste en service.", 'The controller gives the route to the holding point of the runway in use.'),
        say1: T("J'annonce au Sol que nous sommes prêts à rouler. Écoutez bien le chemin qu'il nous donne.", "I'm telling Ground we are ready to taxi. Listen carefully to the route he gives us."),
        say2: T("Annoncez au Sol que vous êtes prêt à rouler. Écoutez bien sa réponse, puis collationnez-la : on répète toujours une instruction pour montrer qu'on l'a comprise.",
            'Tell Ground you are ready to taxi. Listen carefully to the answer, then read it back: we always repeat an instruction to show we understood it.') });
    add(P, { title: T('Phare de roulage', 'Taxi light'), target: 'switch:taxi', done: (c) => c.sys.switches.taxi,
        say: T('Allumez le phare de roulage, TAXI.', 'Switch on the TAXI light.') });
    add(P, { title: T('Desserrer le frein', 'Release the brake'), target: 'brake', done: (c) => !c.controls.parkingBrake,
        say: T('Desserrez le frein de parking en cliquant dessus.', 'Release the parking brake by clicking on it.') });
    add(P, { title: T("Rouler jusqu'au point d'attente", 'Taxi to the holding point'), camera: 'pilot',
        guide: (c) => onField(c, [[312, -20], [312, 0], [272, 0]]),   // dernier anneau juste avant la ligne d'attente (x = 265)
        act: (c, t) => t.teleport(onField(c, [[312, 0], [272, 0]])),
        done: (c) => c.s?.nearHolding && c.groundKt < 4,
        say: T("Suivez les anneaux jaunes jusqu'au point d'attente. Gaz avec Espace et Ctrl, direction avec A et E, freins avec B. Au roulage, on ne dépasse pas la vitesse d'un homme qui court : environ 10 nœuds. Arrêtez-vous au dernier anneau, avant la piste.",
            'Follow the yellow rings to the holding point. Throttle with Space and Ctrl, steering with A and E, brakes with B. When taxiing, no faster than a running man: about 10 knots. Stop at the last ring, before the runway.'),
        why: T("Le point d'attente est la limite à ne pas franchir sans l'autorisation de la Tour.", 'The holding point is the line you must not cross without clearance from the Tower.') });

    // --- Avant le décollage ------------------------------------------------------------------------------
    P = 'before';
    add(P, { title: T('Frein de parking', 'Parking brake'), target: 'brake', done: (c) => c.controls.parkingBrake, clearGuide: true,
        say: T('Serrez le frein de parking pour les essais moteur.', 'Set the parking brake for the engine run-up.') });
    add(P, { title: T('Essai moteur : 1700 tours', 'Run-up: 1700 RPM'), target: ['throttle', 'inst:tach'], done: (c) => c.rpm > 1600,
        act: (c, t) => { t.setBrake(true); c.controls.throttle = 0.55; },
        say: T("Mettez les gaz jusqu'à environ 1700 tours par minute, lus au compte-tours qui clignote.", 'Open the throttle to about 1700 RPM, read on the flashing tachometer.') });
    // Chutes de régime mesurées pendant l'essai (redites par le moniteur à l'étape suivante)
    const mag = { base: 0, l: 0, r: 0 };
    add(P, { title: T('Essai des magnétos', 'Magneto check'), target: ['inst:tach', 'mags'], frame: true,
        act: (c, t) => {   // chutes habituelles d'un moteur en bon état
            Object.assign(mag, { base: c.rpm, l: 80, r: 110 });
            Object.assign(t._state.flags, { l: true, r: true });
            c.sys.turnMagnetos(3 - c.sys.magnetos);
        },
        done: (c, f) => {
            const m = c.sys.magnetos;
            if (m === 3 && !f.r && !f.l) { mag.base = c.rpm; mag.l = mag.r = 0; }
            if (m === 1) { f.r = true; mag.r = Math.max(mag.r, mag.base - c.rpm); }
            if (m === 2) { f.l = true; mag.l = Math.max(mag.l, mag.base - c.rpm); }
            return f.r && f.l && m === 3;
        },
        say: T("Essai des magnétos. Gardez l'œil sur le compte-tours. Tournez la clé d'un cran vers la gauche, sur L, d'un clic à gauche de la clé : le régime doit baisser, de 150 tours par minute au plus. Attendez qu'il se stabilise, puis un cran de plus, sur R : même chose, et pas plus de 50 tours d'écart avec L. Revenez enfin sur BOTH : le régime remonte. Clic à droite de la clé pour revenir.",
            'Magneto check. Keep your eye on the tachometer. Turn the key one notch left, to L, by clicking its left side: the RPM should drop, by 150 RPM at most. Let it settle, then one more notch, to R: same again, and no more than 50 RPM difference from L. Finally go back to BOTH: the RPM comes back up. Click the right side of the key to turn it back.'),
        why: T("Chaque cylindre a deux bougies, chacune allumée par sa propre magnéto. Sur une seule magnéto, une seule étincelle par cylindre : le mélange brûle moins vite, le moteur perd un peu de puissance, d'où une petite chute. Chute trop forte ou moteur qui tousse : bougie encrassée ou magnéto défaillante, on ne part pas. Aucune chute du tout : la magnéto ne se coupe plus, elle pourrait démarrer le moteur toute seule si on tourne l'hélice à la main.",
            "Each cylinder has two spark plugs, each fired by its own magneto. On a single magneto there is only one spark per cylinder: the mixture burns more slowly, the engine loses a little power, hence a small drop. Too big a drop or a rough engine: fouled plug or faulty magneto, we don't go. No drop at all: the magneto no longer switches off, and it could start the engine by itself if someone turns the propeller by hand.") });
    // Essai de la réchauffe carburateur (POH 172P p. 4-7, Before Takeoff : « Carburetor Heat -- CHECK (for RPM drop) ») :
    // tirée quelques secondes, chute mesurée (sans glace ~100 tr/min ; chute puis remontée : il y avait de la glace)
    const carb = { base: 0, drop: 0, low: 0, ice: false };
    add(P, { title: T('Essai de la réchauffe', 'Carburettor heat check'), target: ['inst:tach', 'switch:carbHeat'], frame: true,
        act: (c, t) => {
            Object.assign(carb, { base: c.rpm, drop: 100, ice: false });
            Object.assign(t._state.flags, { on: true, t: 5 });
            if (c.sys.switches.carbHeat) c.sys.toggle('carbHeat');
        },
        done: (c, f, dt) => {
            const on = c.sys.switches.carbHeat;
            if (!on && !f.on) { carb.base = c.rpm; carb.drop = 0; carb.low = c.rpm; }
            if (on) {
                f.on = true;
                f.t = (f.t ?? 0) + dt;
                carb.low = Math.min(carb.low || c.rpm, c.rpm);
                carb.drop = Math.max(carb.drop, carb.base - c.rpm);
                if (c.rpm > carb.low + 40) carb.ice = true;   // le régime remonte réchauffe tirée : la glace a fondu
            }
            return f.on && f.t > 4 && !on;
        },
        say: T("Essai de la réchauffe carburateur. Gardez l'œil sur le compte-tours. Tirez la tirette CARB HEAT, à gauche de la manette des gaz, d'un clic ou touche ² : le régime doit baisser d'une centaine de tours. Attendez cinq secondes, puis repoussez-la : le régime revient.",
            'Carburettor heat check. Keep your eye on the tachometer. Pull the CARB HEAT knob, left of the throttle, with a click or the ² key: the RPM should drop by about a hundred. Wait five seconds, then push it back in: the RPM comes back.'),
        why: T("L'air réchauffé autour de l'échappement est moins dense : le moteur perd un peu de puissance, d'où la chute. Pas de chute : la réchauffe ne marche pas. Chute puis remontée : il y avait de la glace dans le carburateur, l'air chaud l'a fondue.",
            'Air warmed around the exhaust is less dense: the engine loses a little power, hence the drop. No drop: the heat is not working. A drop then a rise: there was ice in the carburettor and the warm air melted it.') });
    add(P, { title: T('Gaz réduits', 'Throttle idle'), target: 'throttle', done: (c) => c.throttle < 0.12,
        say: () => {
            const l = Math.round(mag.l / 10) * 10, r = Math.round(mag.r / 10) * 10, gap = Math.abs(l - r), h = Math.round(carb.drop / 10) * 10;
            const ice = carb.ice ? T(' : il y avait un peu de glace, elle a fondu', ': there was a little ice, it melted') : '';
            return T(`Chute de ${l} tours sur L, ${r} sur R, ${gap} d'écart : moins de 150 et moins de 50, les deux magnétos sont bonnes. Réchauffe : ${h} tours de chute${ice}. Réduisez les gaz : touche Ctrl ou bas de la manette.`,
                `A drop of ${l} RPM on L, ${r} on R, ${gap} apart: under 150 and under 50, both magnetos are good. Carburettor heat: a drop of ${h} RPM${ice}. Throttle back to idle: Ctrl key or the bottom of the knob.`);
        } });
    add(P, { title: T('Trim au repère décollage', 'Trim to take-off'), target: 'trimWheel',
        done: (c) => Math.abs(c.controls.getTrim() - c.controls.getTakeoffTrim()) < 1.5,
        say: T('Vérifiez le trim : la petite roue sur le pupitre, entre les sièges. Son index doit être sur le repère TAKE OFF. Touches W et X pour le régler, ou la molette sur la roue.',
            'Check the trim: the small wheel on the pedestal, between the seats. Its pointer must be on the TAKE OFF mark. W and X keys to adjust it, or the mouse wheel on the trim wheel.'),
        why: T("Le trim règle la vitesse que l'avion garde manche lâché. Au repère décollage, il monte tout seul vers la bonne vitesse après l'envol.",
            'The trim sets the speed the aeroplane holds hands-off. On the take-off mark, it climbs at the right speed on its own after lift-off.') });
    add(P, { title: T('Phare et strobes', 'Landing light and strobes'), parts: [['switch:land', (c) => c.sys.switches.land], ['switch:strobe', (c) => c.sys.switches.strobe]],
        done: (c) => c.sys.switches.land && c.sys.switches.strobe,
        say: T("Allumez le phare d'atterrissage, LAND, et les feux à éclats, STROBE : on doit nous voir de loin.",
            'Switch on the LAND light and the STROBE lights: we must be seen from far away.') });
    radio(P, { title: T("Demande d'alignement", 'Request line up'), ids: ['lineupHold', 'lineupFirst'], until: (c) => ['holding', 'lineup', 'takeoff'].includes(c.atc.state),
        why: T("Au point d'attente, on appelle la Tour, qui gère la piste : on lui demande l'alignement. Le départ, on l'annoncera une fois aligné.",
            'At the holding point, we call the Tower, which controls the runway: we request line up. We will report ready for departure once lined up.'),
        say1: T("J'appelle la Tour pour demander l'alignement. Écoutons sa réponse.", "I'm calling the Tower to request line up. Let's listen to the answer."),
        say2: T("Appelez la Tour pour demander l'alignement, puis collationnez sa réponse.", 'Call the Tower to request line up, then read back the answer.') });
    add(P, { title: T("Autorisés à s'aligner", 'Cleared to line up'), camera: 'pilot', praise: false,
        wait: (c) => c.atc.state !== 'holding', waiting: T("La Tour nous fait attendre au point d'attente : du trafic utilise la piste. Restez arrêté.",
            'The Tower is holding us short: there is traffic using the runway. Stay where you are.'),
        done: (c) => ['lineup', 'takeoff'].includes(c.atc.state) && !c.atc.pending && !c.atc.busy,
        say: T("La Tour nous autorise à remonter la piste et à nous aligner : on entre sur la piste, on va jusqu'au seuil, mais on ne décolle pas encore.",
            'The Tower clears us to backtrack and line up: we enter the runway and go to the threshold, but we do not take off yet.') });
    add(P, { title: T('Frein desserré, alignement', 'Line up'), target: 'brake', lookOutWhen: (c) => !c.controls.parkingBrake, guide: lineUpGuide,
        act: (c, t) => { t.setBrake(false); t.teleport(lineUpGuide(c), c.atc.departureRunway.heading); },
        done: (c) => !c.controls.parkingBrake && c.s?.zone === 'runway' && headingDiff(c.heading, c.atc.departureRunway.heading) < 15 && c.groundKt < 5
            && alongDeparture(c) < LINEUP_AT + 80,
        say: (c) => T(`Desserrez le frein, puis suivez les anneaux jaunes : entrez sur la piste et remontez-la, doucement, jusqu'au seuil de la ${rwySay(c.atc.departureRunway)}. Là, demi-tour, et alignez-vous sur l'axe, face au cap ${capSay(c.atc.departureRunway.heading)}. Arrêtez-vous au dernier anneau : freins avec B.`,
            `Release the brake, then follow the yellow rings: enter the runway and backtrack, slowly, to the threshold of ${rwySay(c.atc.departureRunway)}. There, turn around and line up on the centre line, heading ${capSay(c.atc.departureRunway.heading)}. Stop at the last ring: brakes with B.`),
        why: T("La voie de circulation arrive au milieu de la piste : on remonte jusqu'au seuil pour avoir toute la longueur de piste devant soi au décollage. S'aligner bien droit évite de partir de travers en prenant de la vitesse.",
            'The taxiway joins the middle of the runway: we backtrack to the threshold to have the whole runway length ahead for take-off. Lining up straight keeps us from veering off as we pick up speed.') });
    radio(P, { title: T('Prêt au départ', 'Ready for departure'), ids: ['readyRunway', 'readyFirst'], camera: 'pilot',
        until: (c) => c.atc.state === 'takeoff', done: (c) => c.atc.state === 'takeoff' && !c.atc.pending,
        why: T("Aligné, on annonce prêt au départ. La Tour n'autorise le décollage que si la piste est libre et que personne n'est en finale ; elle donne le vent et le compte rendu à faire : vent arrière, main gauche ou main droite selon la piste.",
            'Once lined up, we report ready for departure. The Tower only clears us if the runway is clear and nobody is on final; it gives the wind and the report to make: downwind, left- or right-hand depending on the runway.'),
        say1: T("Nous sommes alignés. Gardez les freins, touche B. J'annonce à la Tour que nous sommes prêts au départ, et je collationnerai l'autorisation.",
            "We are lined up. Hold the brakes, B key. I'm telling the Tower we are ready for departure, and I'll read back the clearance."),
        say2: T("Nous sommes alignés. Gardez les freins, touche B. Annoncez à la Tour que vous êtes prêt au départ, puis collationnez l'autorisation de décollage.",
            'We are lined up. Hold the brakes, B key. Tell the Tower you are ready for departure, then read back the take-off clearance.') });

    // --- Décollage et tour de piste -----------------------------------------------------------------------
    P = 'takeoff';
    add(P, { title: T('Plein gaz', 'Full power'), camera: 'pilot', urgent: true, target: 'inst:asi',
        done: (c) => c.airborne,
        say: T("Plein gaz : maintenez la barre Espace. Gardez l'axe avec A et E. À 55 nœuds sur l'anémomètre, tirez doucement sur le manche, touche S, pour décoller.",
            'Full power: hold the space bar. Keep the centre line with A and E. At 55 knots on the airspeed indicator, gently pull back on the yoke, S key, to take off.') });
    add(P, { title: T('Montée', 'Climb'), camera: 'none', urgent: true, target: 'inst:asi',
        done: (c) => c.aal > 300,
        say: T("Vous volez ! Gardez 75 nœuds en montée : nez plus haut si l'on va trop vite, plus bas si l'on ralentit. Passez dans les cadres jaunes : ils dessinent tout le tour de piste.",
            "You're flying! Hold 75 knots in the climb: nose up if we're too fast, nose down if we slow down. Fly through the yellow frames: they trace the whole circuit.") });
    P = 'circuit';
    add(P, { title: T('Trim de montée', 'Climb trim'), target: 'trimWheel', camera: 'none', urgent: true, auto: 14,
        done: (c, f, dt) => (f.t = (f.t ?? 0) + (Math.abs(c.controls.getInputs().pitch) < 0.05 ? dt : 0)) > 4,
        say: T("Soulagez le manche avec le trim : touches W pour piquer, X pour cabrer, jusqu'à ce que l'avion tienne ses 75 nœuds tout seul, sans que vous teniez le manche.",
            'Take the pressure off the yoke with the trim: W for nose down, X for nose up, until the aeroplane holds 75 knots on its own, hands off.'),
        why: T("Le trim annule l'effort sur le manche : l'avion garde sa vitesse tout seul, vous pilotez plus finement et sans fatigue.",
            'The trim removes the force on the yoke: the aeroplane keeps its speed by itself, so you fly more precisely and without tiring.') });
    add(P, { title: T('Virage vent traversier', 'Crosswind turn'), camera: 'none', urgent: true, target: 'inst:dg', auto: 35,
        wait: (c) => c.along > c.circuit.turnAt.crosswind - c.lead && c.aal > H - 350,
        waiting: (c) => (published(c) && lmName('prison') ? T(`Continuez la montée droit devant, dans les cadres : on ne vire qu'au-delà de ${lmName('prison')}, devant nous.`, `Keep climbing straight ahead, through the frames: we only turn once past ${lmName('prison')}, ahead of us.`)
            : T(`Continuez la montée droit devant, dans les cadres, vers ${A(H - 300)} pieds.`, `Keep climbing straight ahead, through the frames, to ${A(H - 300)} feet.`)),
        done: (c) => headingDiff(c.heading, turned(c, 90)) < 20,
        say: (c) => T(`${published(c) && lmName('prison') ? `Nous avons passé ${lmName('prison')}. ` : ''}Virage à ${hand(c)} maintenant, en suivant les cadres : cap ${capSay(turned(c, 90))}, avec 20 degrés d'inclinaison. Touche ${bankKey(c)} pour incliner, et un peu de S pour tenir le nez. Continuez de monter vers ${A(H)} pieds.`,
            `${published(c) && lmName('prison') ? `We are past ${lmName('prison')}. ` : ''}Turn ${hand(c)} now, following the frames: heading ${capSay(turned(c, 90))}, with 20 degrees of bank. ${bankKey(c)} key to bank, and a little S to hold the nose up. Keep climbing to ${A(H)} feet.`) });
    add(P, { id: 'climbChecks', title: T(`${A(H - 100)} pieds : volets, phare`, `${A(H - 100)} feet: flaps, light`), camera: 'none', urgent: true, auto: 25,
        parts: [['flaps:lever', (c) => c.flaps === 0], ['switch:land', (c) => !c.sys.switches.land]],
        // En vent traversier, virage fini (un avion qui monte bien passe 880 ft pendant le virage : il ne saute pas ce virage).
        // Même seuil que la fin du virage (20°) : à 30°, de nuit (air froid, meilleure montée), cette étape commençait avant
        // que le virage soit validé (tests/e2e/initiation-nuit.spec.js, 11/12/2026)
        wait: (c) => c.aal > H - 120 && c.lateral > 100 && headingDiff(c.heading, turned(c, 90)) < 20, waiting: T('Continuez la montée à 75 nœuds.', 'Keep climbing at 75 knots.'),
        done: after900,
        say: T(`${A(H - 100)} pieds : rentrez les volets, touche T. Puis éteignez le phare d'atterrissage, LAND.`,
            `${A(H - 100)} feet: retract the flaps, T key. Then switch off the LAND light.`),
        why: T("Loin du sol, le phare ne sert plus ; volets rentrés, l'avion traîne moins et monte mieux.",
            'Away from the ground, the landing light is no longer needed; with the flaps up, the aeroplane has less drag and climbs better.') });
    const step900 = steps.at(-1);
    add(P, { title: T('Virage vent arrière', 'Downwind turn'), camera: 'none', urgent: true, target: 'inst:dg', auto: 40,
        // La leçon attend la fin de l'étape « 900 pieds » (seuil inchangé) : un avion qui monte moins bien continue en vent
        // traversier jusqu'à la hauteur du circuit (AC 90-66C § 11.7), et l'étape « 900 pieds » n'est jamais sautée
        wait: (c) => c.lateral > c.circuit.turnAt.downwind - c.lead && c.along > 200 && c.index > steps.indexOf(step900), waiting: T(`Continuez en vent traversier, montée vers ${A(H)} pieds.`, `Continue on crosswind, climbing to ${A(H)} feet.`),
        done: (c) => c.s?.downwind || headingDiff(c.heading, c.runway.heading + 180) < 20,
        say: (c) => T(`Virage à ${hand(c)} maintenant : cap ${capSay(c.runway.heading + 180)}, la branche vent arrière. La piste doit défiler à ${hand(c)}, parallèle.${lmName('mall') ? ` La branche passe à la verticale de ${lmName('mall')}, au travers de la piste.` : ''}`,
            `Turn ${hand(c)} now: heading ${capSay(c.runway.heading + 180)}, the downwind leg. The runway should slide by on our ${hand(c)}, parallel.${lmName('mall') ? ` The leg passes over ${lmName('mall')}, abeam the runway.` : ''}`) });
    radio(P, { title: T('Report vent arrière', 'Downwind report'), ids: ['downwind'], until: (c) => ['downwind', 'continue', 'landing', 'touchgo'].includes(c.atc.state), camera: 'none', auto: 25,
        say1: T("J'annonce notre position à la Tour : vent arrière.", "I'm reporting our position to the Tower: downwind."),
        say2: T('Annoncez votre position à la Tour : vent arrière. Le message clignote dans le panneau radio.', 'Report your position to the Tower: downwind. The message is flashing in the radio panel.') });
    add(P, { title: T("Palier : assiette d'attente", 'Level off: holding attitude'), camera: 'none', target: ['inst:alt', 'throttle'], urgent: true, auto: 20,
        done: (c) => c.aal > H - 200 && c.rpm < 2250,
        say: T(`À ${A(H)} pieds, passez en palier, en assiette d'attente : réduisez la puissance vers 2100 tours et gardez le nez juste au-dessus de l'horizon. La vitesse se stabilise vers 85 nœuds, le variomètre revient à zéro.`,
            `At ${A(H)} feet, level off in the holding attitude: reduce power to about 2100 RPM and keep the nose just above the horizon. The speed settles around 85 knots, the vertical speed back to zero.`),
        why: site.altitudeFt ? T(`L'assiette d'attente : un palier à vitesse réduite, qui laisse le temps de préparer l'atterrissage sans arriver trop vite. Ici, le tour de piste publié se fait à ${site.altitudeFt} pieds au QNH : l'altimètre, calé au QNH, les affiche.`,
            `The holding attitude: level flight at reduced speed, which leaves time to prepare the landing without arriving too fast. Here the published circuit is flown at ${site.altitudeFt} feet on the QNH: the altimeter, set to the QNH, shows them.`)
            : T("L'assiette d'attente : un palier à vitesse réduite, qui laisse le temps de préparer l'atterrissage sans arriver trop vite. Le tour de piste se fait à 1000 pieds au-dessus du terrain.",
                'The holding attitude: level flight at reduced speed, which leaves time to prepare the landing without arriving too fast. The circuit is flown 1000 feet above the airfield.') });
    add(P, { title: T('Trim en palier', 'Level trim'), target: 'trimWheel', camera: 'none', urgent: true, auto: 15,
        done: (c, f, dt) => (f.t = (f.t ?? 0) + (Math.abs(c.controls.getInputs().pitch) < 0.05 && Math.abs(c.aal - H) < 250 ? dt : 0)) > 4,
        say: T(`Retrimez pour le palier : W ou X jusqu'à ce que l'avion reste à ${A(H)} pieds manche lâché. Le variomètre doit rester sur zéro.`,
            `Re-trim for level flight: W or X until the aeroplane stays at ${A(H)} feet hands off. The vertical speed should stay at zero.`) });
    // (réchauffe tirée avant de réduire : POH 172P p. 4-9, Before Landing, « Carburetor Heat -- ON (apply full heat before
    // reducing power) », et p. 4-20)
    add(P, { title: T('Vent arrière : phare, réchauffe, volets', 'Downwind: light, carb heat, flaps'), camera: 'none', auto: 30,
        parts: [['switch:land', (c) => c.sys.switches.land], ['mixture', (c) => c.sys.mixture >= 0.95],
            ['switch:carbHeat', (c) => c.sys.switches.carbHeat], ['flaps:lever', (c) => c.flaps >= 1]],
        done: (c) => c.sys.switches.land && c.sys.mixture >= 0.95 && c.sys.switches.carbHeat && c.flaps >= 1,
        say: T("Vérifications vent arrière : allumez le phare d'atterrissage, mixture plein riche, tirez la réchauffe carburateur, touche ², puis sortez un cran de volets, 10 degrés : touche G.",
            'Downwind checks: switch on the landing light, mixture full rich, pull the carburettor heat, ² key, then set one stage of flap, 10 degrees: G key.'),
        why: T("On prépare l'atterrissage : phare pour être vu, réchauffe tirée avant de réduire (moteur presque au ralenti, le carburateur givre le plus facilement), premier cran de volets pour ralentir avant l'approche.",
            'We prepare for landing: light to be seen, carburettor heat on before reducing power (at low power the carburettor ices most easily), first stage of flap to slow down before the approach.') });
    add(P, { title: T('Travers du seuil : réduire', 'Abeam the threshold: reduce'), camera: 'none', urgent: true, target: 'throttle', auto: 20,
        wait: (c) => c.along < 50 && c.lateral > 250, waiting: T(`Continuez en vent arrière, à ${A(H)} pieds.`, `Continue downwind at ${A(H)} feet.`),
        done: (c) => c.throttle < 0.4 && c.sys.switches.carbHeat,
        say: T('Nous passons le bout de la piste : réchauffe tirée, réduisez les gaz vers 1500 tours pour commencer la descente. Laissez la vitesse descendre vers 70 nœuds, puis trimez pour la garder : touche X.',
            'We are passing the end of the runway: reduce power to about 1500 RPM to start the descent. Let the speed come back to 70 knots, then trim to hold it: X key.') });
    add(P, { title: T('Virage en étape de base', 'Base turn'), camera: 'none', urgent: true, target: 'inst:dg', auto: 35,
        wait: (c) => c.along < c.circuit.turnAt.base + c.lead && c.lateral > 250, waiting: T('Continuez en descente douce, 70 nœuds.', 'Continue a gentle descent at 70 knots.'),
        done: (c) => headingDiff(c.heading, turned(c, -90)) < 25,
        // (carte « Provence », piste 32 : la prison de Luynes, plus loin dans l'axe, ne se survole pas : VAC TXT 01)
        say: (c) => T(`Virage à ${hand(c)} maintenant, en étape de base : cap ${capSay(turned(c, -90))}, en suivant les cadres.${lmName('prison') && !published(c) ? ` On vire avant ${lmName('prison')}, qu'on ne survole pas.` : ''}`,
            `Turn ${hand(c)} now onto base leg: heading ${capSay(turned(c, -90))}, following the frames.${lmName('prison') && !published(c) ? ` We turn before ${lmName('prison')}, which we do not overfly.` : ''}`) });
    add(P, { title: T('Volets 20°', 'Flaps 20°'), target: 'flaps:lever', camera: 'none', urgent: true, auto: 15, done: (c) => c.flaps >= 2,
        say: T('Sortez un deuxième cran de volets, 20 degrés : touche G.', 'Set a second stage of flap, 20 degrees: G key.'),
        why: T("Plus de volets : l'avion vole plus lentement et descend plus fort, sans prendre de vitesse.", 'More flap: the aeroplane flies slower and descends more steeply without picking up speed.') });
    add(P, { title: T('Dernier virage', 'Final turn'), camera: 'none', urgent: true, auto: 40,
        wait: (c) => c.lateral < c.circuit.turnAt.final + c.lead && c.along < -1000, waiting: T(`Étape de base : descente vers ${A(500)} pieds, 70 nœuds, dans les cadres.`, `Base leg: descend to ${A(500)} feet, 70 knots, through the frames.`),
        done: (c) => Boolean(c.s?.final),
        say: (c) => T(`Dernier virage à ${hand(c)} maintenant : cap ${capSay(c.runway.heading)}, alignez-vous sur l'axe de la piste.`,
            `Final turn to the ${hand(c)} now: heading ${capSay(c.runway.heading)}, line up with the runway centre line.`) });
    add(P, { title: T('Volets pleins', 'Full flaps'), target: 'flaps:lever', camera: 'none', urgent: true, auto: 12, done: (c) => c.flaps >= 3,
        say: T('Volets pleins, 30 degrés : touche G. Puis retrimez pour 65 nœuds, touche X.', 'Full flaps, 30 degrees: G key. Then re-trim for 65 knots, X key.') });
    radio(P, { title: T('Report finale', 'Final report'), ids: ['finalFull'], until: (c) => ['landing', 'continue'].includes(c.atc.state), camera: 'none', auto: 25,
        say1: T("J'annonce que nous sommes en finale pour un atterrissage complet.", "I'm reporting final for a full stop landing."),
        say2: T("Annoncez la finale pour un atterrissage complet, puis collationnez l'autorisation d'atterrir.", 'Report final for a full stop, then read back the landing clearance.') });
    add(P, { title: T('Finale', 'Final approach'), camera: 'none', urgent: true, target: 'inst:asi',
        done: (c) => c.agl < 60,
        say: T('Gardez 65 nœuds. Visez le début de la piste : il doit rester fixe dans le pare-brise. Les gaz règlent la pente.',
            'Hold 65 knots. Aim at the start of the runway: it should stay fixed in the windscreen. Power controls the glide path.'),
        why: T('Les lampes du PAPI, à gauche de la piste : deux blanches et deux rouges, vous êtes sur la bonne pente.', 'The PAPI lights, left of the runway: two white and two red means you are on the glide path.') });
    P = 'landing';
    add(P, { title: T('Arrondi', 'Flare'), camera: 'none', urgent: true, done: (c) => c.onGround,
        say: T("Gaz tout réduits, touche Ctrl. Tout près du sol, tirez progressivement pour garder l'avion en l'air le plus longtemps possible : il se pose tout seul.",
            'Throttle to idle, Ctrl key. Just above the ground, gradually pull back to keep the aeroplane flying as long as possible: it will settle on its own.') });
    add(P, { title: T('Freinage', 'Braking'), camera: 'none', urgent: true, done: (c) => c.onGround && c.groundKt < 12,
        say: T("Posé ! Gardez l'axe avec A et E, et freinez avec B.", 'Touchdown! Keep the centre line with A and E, and brake with B.') });

    // --- Après l'atterrissage -------------------------------------------------------------------------------
    P = 'after';
    add(P, { title: T('Dégager la piste', 'Vacate the runway'), camera: 'none',
        guide: (c) => onField(c, [[250, 0], [275, 0]]),
        act: (c, t) => t.teleport(onField(c, [[250, 0], [275, 0]])),
        // Sur la bretelle après le point d'attente, ou déjà sur le parking ; une sortie par l'herbe ne compte pas
        done: (c) => c.s?.zone === 'taxiway' || c.s?.zone === 'apron',
        say: (c) => {
            const [[tx, tz]] = onField(c, [[275, 0]]);
            const left = c.runway && (tx - c.runway.threshold.x) * c.runway.left.x + (tz - c.runway.threshold.z) * c.runway.left.z > 0;
            return T(`Dégagez la piste par la voie de circulation au milieu, à ${left ? 'gauche' : 'droite'} : roulez doucement jusqu'au deuxième anneau jaune, après le point d'attente.`,
                `Vacate the runway via the taxiway in the middle, on the ${left ? 'left' : 'right'}: taxi slowly to the second yellow ring, past the holding point.`);
        } });
    radio(P, { title: T('Piste dégagée', 'Runway vacated'), ids: ['vacated'], until: (c) => ['toGround', 'taxiIn'].includes(c.atc.state) || c.atc.freq === 'ground',
        say1: T("J'annonce à la Tour que la piste est dégagée. Elle va nous renvoyer vers le Sol.", "I'm telling the Tower we have vacated the runway. It will send us to Ground."),
        say2: T('Annoncez à la Tour que la piste est dégagée, puis passez sur la fréquence du Sol.', 'Report runway vacated to the Tower, then change to the Ground frequency.') });
    // (POH 172P p. 4-10, After Landing : volets rentrés, « Carburetor Heat -- COLD »)
    add(P, { title: T('Volets, phares', 'Flaps and lights'), parts: [['flaps:lever', (c) => c.flaps === 0], ['switch:carbHeat', (c) => !c.sys.switches.carbHeat], ['switch:land', (c) => !c.sys.switches.land], ['switch:strobe', (c) => !c.sys.switches.strobe]],
        done: (c) => c.flaps === 0 && !c.sys.switches.carbHeat && !c.sys.switches.land && !c.sys.switches.strobe,
        say: T("Rentrez les volets, touche T, repoussez la réchauffe carburateur, touche ², et éteignez le phare d'atterrissage et les strobes.", 'Retract the flaps, T key, push the carburettor heat back in, ² key, and switch off the landing light and the strobes.') });
    radio(P, { title: T('Retour au parking', 'Taxi to parking'), ids: ['groundIn'], until: (c) => c.atc.state === 'taxiIn',
        say1: T('Je demande au Sol le roulage vers le parking.', "I'm asking Ground for taxi to the parking."),
        say2: T('Appelez le Sol pour rouler vers le parking.', 'Call Ground for taxi to the parking.') });
    add(P, { title: T("Rouler jusqu'au parking", 'Taxi to the stand'), camera: 'pilot',
        guide: (c) => {
            const found = c.atc.aerodrome.stands.find((st) => st.name === c.atc.assignedStand);
            const stand = found ? fieldLocal(c, found.x, found.z) : { x: 336, z: -20 };
            const points = onField(c, [[285, 0], [312, 0], [312, stand.z], [334, stand.z]]);
            return fieldLocal(c, c.position.x, c.position.z).x > 290 ? points.slice(1) : points;   // déjà sur la voie du parking : pas de retour en arrière
        },
        done: (c) => c.s?.stand === c.atc.assignedStand && c.groundKt < 2,
        say: (c) => T(`Suivez les anneaux jusqu'à la place ${c.atc.assignedStand}, et arrêtez-vous dessus.`, `Follow the rings to stand ${c.atc.assignedStand} and stop on it.`) });

    // --- Arrêt -------------------------------------------------------------------------------------------
    P = 'shutdown';
    add(P, { title: T('Frein de parking', 'Parking brake'), target: 'brake', clearGuide: true, done: (c) => c.controls.parkingBrake,
        say: T('Serrez le frein de parking.', 'Set the parking brake.') });
    radio(P, { title: T('Fin de vol à la radio', 'End of flight call'), ids: ['parked'], until: (c) => !c.atc.contact,
        say1: T("J'annonce au Sol que nous sommes au parking et que nous quittons la fréquence.", "I'm telling Ground we are parked and leaving the frequency."),
        say2: T('Annoncez au Sol que vous êtes au parking et quittez la fréquence.', 'Tell Ground you are parked and leave the frequency.') });
    add(P, { title: T('Phare de roulage', 'Taxi light'), target: 'switch:taxi', done: (c) => !c.sys.switches.taxi,
        say: T('Éteignez le phare de roulage.', 'Switch off the taxi light.') });
    add(P, { title: T('Avionique coupée', 'Avionics off'), parts: [['switch:avionics', (c) => !c.sys.switches.avionics], ['switch:avionics2', (c) => !c.sys.switches.avionics2]], done: (c) => !c.sys.switches.avionics && !c.sys.switches.avionics2,
        say: T("Coupez l'avionique, les deux moitiés de l'interrupteur AVIONICS.", 'Switch off the avionics, both halves of the AVIONICS switch.'),
        why: T("On l'éteint avant le moteur : les variations de tension pourraient abîmer la radio.", 'We switch it off before the engine: voltage spikes could damage the radio.') });
    add(P, { title: T('Arrêt du moteur : mixture', 'Engine stop: mixture'), target: 'mixture', done: (c) => !c.sys.running,
        say: T("On arrête le moteur en tirant la mixture à fond, sur l'étouffoir : touche Y maintenue, ou bas de la manette rouge.",
            'We stop the engine by pulling the mixture fully out, to idle cut-off: hold the Y key, or click the bottom of the red knob.'),
        why: T("Couper l'essence plutôt que l'allumage vide les cylindres : pas de retour de flamme.", 'Cutting the fuel rather than the ignition empties the cylinders: no backfire.') });
    add(P, { title: T('Magnétos sur OFF', 'Magnetos OFF'), target: 'mags', done: (c) => c.sys.magnetos === 0,
        say: T('Tournez la clé sur OFF : clic à gauche de la clé.', 'Turn the key to OFF: click the left side of the key.') });
    add(P, { title: T('Master coupé', 'Master off'), parts: [['switch:beacon', (c) => !c.sys.switches.beacon], ['switch:nav', (c) => !c.sys.switches.nav], ['switch:masterAlt', (c) => !c.sys.switches.masterAlt], ['switch:masterBat', (c) => !c.sys.switches.masterBat]],
        done: (c) => !c.sys.switches.masterBat && !c.sys.switches.masterAlt,
        say: T("Éteignez les feux, puis coupez le MASTER, BAT et ALT. L'avion est arrêté.", 'Switch off the lights, then the MASTER, BAT and ALT. The aeroplane is shut down.') });
    add(P, { title: T('Bravo !', 'Well done!'), end: true, camera: 'pilot',
        say: (c, tutorial) => T(`Bravo, vous avez réalisé votre premier tour de piste complet ! ${tutorial.summary()} ${L1 ? "Quand vous serez à l'aise, essayez le niveau 2 : c'est vous qui ferez la radio." : 'Vous savez maintenant piloter et parler aux contrôleurs : essayez un vol en solo !'}`,
            `Well done, you have flown your first complete circuit! ${tutorial.summary()} ${L1 ? 'When you feel comfortable, try level 2: you will handle the radio yourself.' : 'You can now fly and talk to the controllers: try a solo flight!'}`) });
    for (const step of steps) {
        step.hasWait = Boolean(step.wait);
        step.wait ??= () => true;
    }
    return steps;
}

// Leçon « tenir un cap et une altitude au pilote automatique » (lot 4) : départ en vol à 3 000 ft au-dessus d'ESME, KAP 140
// (KAP140.js ; Pilot's Guide 006-18034-0000, supplément S15 du 172R). Pas de radio. Le contexte c donne kap (le pilote
// automatique), dg (cap du conservateur), altitudeFt (altimètre)
function buildAutopilotSteps(lang = 'fr') {
    const T = (fr, en) => (lang === 'en' ? en : fr);
    const steps = [];
    const PHASE = T('Pilote automatique', 'Autopilot');
    const add = (step) => steps.push({ phase: PHASE, flight: false, praise: Boolean(step.done), ...step });
    const wrap = (a) => ((a % 360) + 540) % 360 - 180;
    const press = (button) => (c, t) => t.kapPress(button);
    const plan = { heading: 0, altitude: 3000 };   // cap et altitude de la leçon (fixés en vol)
    // Tenue mesurée : secondes passées dans les tolérances (±50 ft, ±3°)
    const holding = (c) => Math.abs(c.altitudeFt - c.kap.altTarget) < 50 && Math.abs(wrap(c.dg - c.avionics.hdgBug)) < 3;

    add({ title: T('Le pilote automatique', 'The autopilot'), next: true, camera: 'pilot',
        say: T("Nous sommes en vol, à 3000 pieds au-dessus de l'aérodrome. Aujourd'hui, le pilote automatique : le Bendix King KAP 140, deux axes. Il tient les ailes, un cap ou une route, une vitesse verticale ou une altitude, en agissant sur les gouvernes comme vous le feriez, et il trime tout seul. Vous restez le commandant de bord : vous le surveillez, et vous savez le couper.",
            "We are flying at 3000 feet above the airfield. Today: the autopilot, the Bendix King KAP 140 two-axis. It holds the wings, a heading or a course, a vertical speed or an altitude, by moving the controls as you would, and it trims by itself. You remain the pilot in command: you monitor it, and you know how to switch it off.") });
    add({ title: T('Le KAP 140 sous tension', 'KAP 140 powered'), target: ['breaker:autopilot', 'kap:ap'], camera: 'none',
        act: (c) => { if (!c.sys.breakers.autopilot) c.sys.toggle('autopilot'); },
        done: (c) => c.kap.ready,
        say: T("Le KAP 140 est dans la pile radio, sous les NAV/COM. Il est alimenté par la barre avionique et le disjoncteur AUTO PILOT, enfoncé. À la mise sous tension, il se teste : PFT, puis tous ses segments et une alarme. Pas d'engagement possible avant la fin du test.",
            "The KAP 140 is in the radio stack, under the NAV/COMs. It is powered by the avionics bus and the AUTO PILOT circuit breaker, pushed in. When powered, it tests itself: PFT, then all its segments and an alarm. It cannot be engaged before the test is over.") });
    add({ title: T('Curseur de cap', 'Heading bug'), target: 'hdgBug', camera: 'none',
        enter: (c) => { plan.heading = Math.round(c.dg); },
        act: (c) => { c.avionics.hdgBug = Math.round(c.dg); },
        done: (c) => Math.abs(wrap(c.avionics.hdgBug - c.dg)) < 5,
        say: T("Calez le curseur de cap, le repère orange du conservateur de cap, sur le cap actuel : molette sur le bouton HDG en bas à droite du conservateur.",
            'Set the heading bug, the orange mark on the heading indicator, to the current heading: mouse wheel on the HDG knob at the bottom right of the heading indicator.') });
    add({ title: T('Engager : AP', 'Engage: AP'), target: 'kap:ap', camera: 'none', act: press('ap'),
        done: (c) => c.kap.engaged,
        say: T("Appuyez sur AP. Le pilote automatique s'engage en ROL, ailes à plat, et en VS : il garde la vitesse verticale du moment. Gardez les mains près du manche.",
            'Press AP. The autopilot engages in ROL, wings level, and in VS: it keeps the current vertical speed. Keep your hands near the yoke.'),
        why: T("Le bouton rouge du manche, A/P DISC, le coupe à tout moment ; touche ù au clavier.", 'The red button on the yoke, A/P DISC, disconnects it at any time; ù key on the keyboard.') });
    add({ title: T('Mode HDG', 'HDG mode'), target: 'kap:hdg', camera: 'none', act: press('hdg'),
        done: (c) => c.kap.engaged && c.kap.lateral === 'HDG',
        say: T('Appuyez sur HDG : il suit maintenant le curseur de cap.', 'Press HDG: it now follows the heading bug.') });
    add({ title: T('Mode ALT', 'ALT mode'), target: 'kap:alt', camera: 'none', act: press('alt'),
        done: (c) => c.kap.engaged && c.kap.vertical === 'ALT',
        enter: (c) => { plan.altitude = Math.round(c.altitudeFt / 10) * 10; },
        say: T("Appuyez sur ALT : il tient l'altitude du moment, lue à l'altimètre.", 'Press ALT: it holds the current altitude, read on the altimeter.') });
    add({ title: T('Il tient cap et altitude', 'Holding heading and altitude'), camera: 'pilot',
        done: (c, f, dt) => (f.t = holding(c) ? (f.t ?? 0) + dt : 0) > 30,
        say: T("Lâchez le manche et observez pendant trente secondes : altitude à 50 pieds près, cap à 3 degrés près. Le manche bouge tout seul : ce sont les servos. Le trim aussi tourne de temps en temps : le servo de trim décharge la profondeur.",
            'Let go of the yoke and watch for thirty seconds: altitude within 50 feet, heading within 3 degrees. The yoke moves by itself: those are the servos. The trim wheel turns now and then too: the trim servo unloads the elevator.') });
    add({ title: T('Nouveau cap : 90° à droite', 'New heading: 90° right'), target: 'hdgBug', camera: 'none',
        act: (c) => { c.avionics.hdgBug = (plan.heading + 90) % 360; },
        done: (c) => Math.abs(wrap(c.avionics.hdgBug - (plan.heading + 90))) < 5,
        say: () => T(`Tournez le curseur de 90 degrés vers la droite, au cap ${Math.round((plan.heading + 90) % 360) || 360}. Le pilote automatique vire au taux standard, trois degrés par seconde : un demi-tour de cadran en une minute.`,
            `Turn the bug 90 degrees right, to heading ${Math.round((plan.heading + 90) % 360) || 360}. The autopilot turns at standard rate, three degrees per second: half the dial in one minute.`) });
    add({ title: T('Virage au pilote automatique', 'Autopilot turn'), camera: 'pilot',
        done: (c, f, dt) => (f.t = holding(c) ? (f.t ?? 0) + dt : 0) > 10,
        say: T("Regardez-le virer : inclinaison d'une quinzaine de degrés, altitude tenue. Il redresse tout seul en arrivant sur le cap.",
            'Watch it turn: about fifteen degrees of bank, altitude held. It rolls out by itself as it reaches the heading.') });
    add({ title: T('Altitude choisie : 1000 ft plus haut', 'Selected altitude: 1000 ft higher'), target: 'kap:sel:outer', camera: 'none',
        act: (c) => { c.kap.selected = plan.altitude + 1000; c.kap.altArm = true; },
        done: (c) => Math.abs(c.kap.selected - (plan.altitude + 1000)) <= 100,
        say: T("Affichez l'altitude choisie, 1000 pieds plus haut : grand bouton à droite du KAP 140, à la molette (1000 pieds par cran ; le petit : 100 pieds). ALT ARM s'allume : il capturera cette altitude.",
            'Set the selected altitude 1000 feet higher: the large knob on the right of the KAP 140, with the mouse wheel (1000 feet per click; the small one: 100 feet). ALT ARM comes on: it will capture that altitude.') });
    add({ title: T('Montée : plein gaz, VS 500', 'Climb: full power, VS 500'), target: ['throttle', 'kap:alt', 'kap:up'], camera: 'none',
        act: (c) => { c.controls.throttle = 1; if (c.kap.vertical === 'ALT') c.kap.press('alt', { vs: 0 }); c.kap.vsTarget = 500; c.kap.altArm = true; },
        done: (c) => c.throttle > 0.9 && c.kap.vertical === 'VS' && c.kap.vsTarget >= 400 && c.kap.altArm,
        say: T("Mettez plein gaz : le KAP 140 ne touche pas aux gaz. Puis appuyez sur ALT pour repasser en VS, et sur UP cinq fois : 500 pieds par minute de montée (100 par appui ; le premier appui affiche la valeur).",
            "Open the throttle fully: the KAP 140 doesn't touch the throttle. Then press ALT to go back to VS, and UP five times: 500 feet per minute climb (100 per press; the first press shows the value)."),
        why: T("En montée, surveillez la vitesse : trop de vitesse verticale pour la puissance, et l'avion ralentit jusqu'au décrochage. Le pilote automatique ne s'en occupe pas.",
            "In the climb, watch the airspeed: too much vertical speed for the power, and the aeroplane slows down to the stall. The autopilot doesn't care.") });
    add({ title: T("Capture de l'altitude", 'Altitude capture'), camera: 'pilot',
        done: (c, f, dt) => (f.t = c.kap.vertical === 'ALT' && Math.abs(c.altitudeFt - c.kap.selected) < 50 ? (f.t ?? 0) + dt : 0) > 5,
        say: T("Il monte à 500 pieds par minute. À l'approche, ALT ARM s'éteint et ALT s'allume : il arrondit et se met en palier sur l'altitude choisie.",
            'It climbs at 500 feet per minute. On the way in, ALT ARM goes out and ALT comes on: it levels off on the selected altitude.') });
    add({ title: T('Puissance de croisière', 'Cruise power'), target: 'throttle', camera: 'none',
        act: (c) => { c.controls.throttle = 0.7; },
        done: (c) => c.throttle < 0.8,
        say: T('En palier, réduisez vers 2300 tours, la puissance de croisière.', 'Level now: reduce to about 2300 RPM, cruise power.') });
    add({ title: T('Déconnecter : A/P DISC', 'Disconnect: A/P DISC'), target: 'kap:disc', camera: 'none', act: press('disc'),
        done: (c) => !c.kap.engaged,
        say: T("Reprenez la main : tenez le manche, puis appuyez sur le bouton rouge A/P DISC du manche, touche ù. L'alarme sonne deux secondes et AP clignote : le pilote automatique est coupé, c'est vous qui pilotez.",
            "Take over: hold the yoke, then press the red A/P DISC button on the yoke, ù key. The alarm sounds for two seconds and AP flashes: the autopilot is off, you are flying."),
        why: T("Toujours le manche en main avant de couper : l'avion peut être un peu hors de trim.", 'Always hold the yoke before disconnecting: the aeroplane may be slightly out of trim.') });
    add({ title: T('Bravo !', 'Well done!'), end: true, camera: 'pilot',
        say: T("Bravo ! Vous savez engager le pilote automatique, lui donner un cap et une altitude, monter vers une altitude choisie et le couper. Rappelez-vous : il ne surveille ni la vitesse ni les gaz, c'est votre travail.",
            "Well done! You can engage the autopilot, give it a heading and an altitude, climb to a selected altitude and disconnect it. Remember: it watches neither the airspeed nor the throttle, that's your job.") });
    for (const step of steps) {
        step.hasWait = Boolean(step.wait);
        step.wait ??= () => true;
    }
    return steps;
}

export { Initiation, buildSteps, buildAutopilotSteps, CIRCUIT, TURN_AT, circuitFor, circuitGeometry };
