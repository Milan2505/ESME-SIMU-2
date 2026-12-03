import {
    AdditiveBlending,
    BoxGeometry,
    CanvasTexture,
    Color,
    ConeGeometry,
    CylinderGeometry,
    DoubleSide,
    DynamicDrawUsage,
    Group,
    InstancedMesh,
    MathUtils,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    MeshStandardMaterial,
    PlaneGeometry,
    Quaternion,
    Sprite,
    SpriteMaterial,
    SRGBColorSpace,
    Vector3
} from 'three';
import { sharedAudioContext, audioOutput, loadSound } from './AudioUnlock.js';
import { SmokeTrail, puffTexture } from './Damage.js';
import { Billboards } from './Billboards.js';
import { markOverlay } from './Overlay.js';   // (dessinés après les nuages volumiques)

// Armement du F-15 :
// - canon M61A1 Vulcan de 20 mm (comme le vrai F-15C : six tubes rotatifs dans l'emplanture de l'aile droite,
//   940 obus, 6 000 coups/min soit 100 par seconde, 1 030 m/s à la sortie du tube ; ~0,3 s pour lancer les tubes).
//   Chaque obus est simulé (vitesse de l'avion + vitesse de sortie, pesanteur, petite dispersion), avec son traceur ;
//   le tireur décide des coups au but sur les avions qu'il voit (formes de PlaneCollision.js) et les envoie au joueur
//   touché (Multiplayer.sendHit), qui en subit les dégâts (Damage.js) ;
// - missiles air-sol AGM-65 Maverick (4) : tirés sur la croix rouge posée au sol (mode air-sol), ils y arrivent
//   exactement (trajectoire calculée d'avance de l'avion jusqu'à la croix, en piqué sur la fin), propulsés jusqu'à
//   ~320 m/s. Chez les autres joueurs, le même missile refait la même trajectoire (même départ, même croix).
// Repère avion : x à droite, y en haut, nez vers -z (comme FlightModel et PlaneCollision).

const deg = MathUtils.degToRad;
const GRAVITY = 9.81;

const GUN = {
    rounds: 940,
    rate: 100,                        // obus par seconde
    velocity: 1030,                   // m/s (sortie du tube)
    spinUp: 0.3,                      // s avant le premier obus
    dispersion: 0.0035,               // rad (~3,5 mrad : gerbe de ~2 m à 600 m)
    elevation: deg(1),                // ligne de tir un peu au-dessus de l'axe de l'avion (harmonisation)
    life: 2.5,                        // s : au-delà, l'obus s'autodétruit (~2,5 km)
    muzzle: new Vector3(1.75, 0.75, -1.4),   // emplanture de l'aile droite
};
const MISSILE = {
    count: 4,
    maxSpeed: 320,                    // m/s : vitesse de croisière du missile…
    boost: 180,                       // … ou au moins la vitesse de l'avion + boost (m/s) : il part toujours devant
                                      // (avant : plafonné à 320 m/s, un F-15 plus rapide le rattrapait et le dépassait)
    acceleration: 110,                // m/s² (moteur-fusée ; avant 75)
    minRange: 300,                    // m
    maxRange: 16000,                  // m
    offBoresight: deg(110),           // la croix ne doit pas être derrière l'avion
    rails: [new Vector3(-2.6, -0.55, 1.2), new Vector3(2.6, -0.55, 1.2)],   // pylônes sous les ailes
    terminalDive: deg(30),            // piqué minimal sur la croix
};
// Missile air-air AIM-9 Sidewinder (autodirecteur infrarouge) : verrouillage automatique d'un avion devant le nez,
// puis il le poursuit (navigation avec anticipation, virage limité), fusée de proximité
const AAM = {
    maxSpeed: 850,                    // m/s (~Mach 2,5)
    acceleration: 300,                // m/s² (moteur-fusée)
    minRange: 300,                    // m
    maxRange: 8000,                   // m
    seeker: deg(6),                   // cône où l'autodirecteur accroche une cible (avant 25°, puis 10° : trop facile ;
                                      // il faut maintenant vraiment viser l'avion)
    keep: deg(10),                    // il la garde jusqu'à cet angle
    lockTime: 2.2,                    // s pour verrouiller (garder l'avion dans le cercle)
    turnG: 28,                        // facteur de charge maxi du missile
    burn: 2.5,                        // s de propulsion
    drag: 55,                         // m/s² de perte de vitesse en vol plané
    turnDrag: 270,                    // m/s² de plus en virage maxi (tiré de loin, une cible qui vire serré l'épuise)
    minSpeed: 280,                    // m/s : en dessous, plus de guidage
    life: 20,                         // s : au-delà, autodestruction
    fuse: 12,                         // m : fusée de proximité
    reload: 4,                        // s entre deux tirs (avant 0,5 s : on pouvait arroser l'ennemi de missiles)
    coldHit: 0.8,                     // chance de toucher une cible sans postcombustion (voir hitChance)
    heatTime: 1,                      // s : la chaleur vue par l'autodirecteur suit la postcombustion avec ce retard
};
// Chance qu'un AIM-9 arrivé à portée de sa fusée touche vraiment (0 -> 1), selon la postcombustion de la cible (0 -> 1,
// moyennée sur la fin du vol, voir heatTime) : l'autodirecteur infrarouge suit la chaleur des tuyères ; sans
// postcombustion, la signature thermique est bien plus faible (il la suit moins bien) : AAM.coldHit ; en pleine
// postcombustion : toujours
function hitChance(heat) {
    return AAM.coldHit + (1 - AAM.coldHit) * MathUtils.clamp(heat, 0, 1);
}
// Relief entre nous et un avion : l'autodirecteur ne le voit pas à travers une colline ou une montagne. Hauteur du sol
// relevée tous les LOS.step m le long de la ligne de visée (hors des LOS.end premiers et derniers mètres : avion au sol
// ou en rase-mottes) ; masqué si la ligne passe sous le sol + LOS.clearance. Refait tous les LOS.every s par avion
const LOS = { step: 80, end: 40, clearance: 2, every: 0.15 };
const AAM_ZONES = ['f', 'f', 'eL', 'eR', 'wL', 'wR', 't', 'c'];
// Leurres infrarouges (flares) : une salve de 4, éjectés l'un après l'autre (FLARE.interval), puis FLARE.cooldown s
// avant la salve suivante. Chaque missile air-air qui nous poursuit a une chance de partir sur un leurre (decoyChance) :
// plus grande quand le missile est à moyenne distance et derrière nous (il voit les leurres se séparer de l'avion, face
// aux tuyères), plus faible en postcombustion (les réacteurs brillent bien plus qu'un leurre), nulle à moins de 250 m
// (trop tard : il ne se laisse plus tromper). Au mieux (missile derrière, à moyenne distance, sans postcombustion) :
// ~75 % par salve ; ~45 % en postcombustion ou missile de face
const FLARE = { count: 8, interval: 0.15, cooldown: 3, life: 4, decoy: 0.75, minRange: 250, maxRange: 5000 };

// Chance qu'une salve trompe un missile : distance (m), aspect (-1 : missile droit devant, 1 : droit derrière),
// postcombustion (0 -> 1)
function decoyChance(distance, aspect, afterburner) {
    if (distance < FLARE.minRange || distance > FLARE.maxRange) return 0;
    const range = distance < 600 ? (distance - FLARE.minRange) / (600 - FLARE.minRange)
        : distance > 2500 ? 1 - 0.6 * (distance - 2500) / (FLARE.maxRange - 2500) : 1;
    const rear = 0.6 + 0.4 * Math.max(0, aspect);
    const engines = 1 - 0.4 * MathUtils.clamp(afterburner, 0, 1);
    return FLARE.decoy * range * rear * engines;
}
const WEAPON_ORDER = ['gun', 'aa', 'missile'];
const MAX_BULLETS = 500;
// Missiles des autres joueurs en vol chez nous, au plus (chacun : maillage et traînée de fumée de 20 à 120 s). Audit du
// 01/12/2026 : sans plafond, une pluie de messages « missile » d'un joueur malveillant figeait la page
const MAX_REMOTE_MISSILES = 16;
const UNLIMITED = true;              // munitions illimitées (obus et missiles ne s'épuisent pas)
// Rythme du combat (munitions illimitées) : le canon chauffe, le missile se recharge
const HEAT_TIME = 4;                  // s de tir continu jusqu'à la surchauffe (~400 obus)
const COOL_RATE = 0.35;               // refroidissement (fraction par seconde, détente lâchée)
const COOLED = 0.3;                   // après une surchauffe : le canon retire sous ce niveau
const MISSILE_RELOAD = 3;             // s entre deux missiles air-sol (avant 0,5 s)
// (le missile parti réapparaît sur son pylône quand le suivant est prêt)
const HIT_FLUSH = 0.1;                // s : coups au but regroupés avant envoi
const TRACER_COLOR = 0xffb347;

// Formes des avions pour les coups au but (repère avion), avec la partie touchée (voir Damage.js) ; reprises des boîtes
// de collision (PlaneCollision.js). Ordre : les plus précises d'abord
const HIT_BOXES = {
    f15: [
        { box: [-1.6, 1.6, -0.7, 1.5, -9.8, 9.4], zone: (p) => (p.z > 3 ? (p.x < 0 ? 'eL' : 'eR') : p.z < -4.5 && p.y > 0.4 ? 'c' : 'f') },
        { box: [-6.3, 6.3, 0.3, 0.9, -0.3, 5.6], zone: (p) => (p.x < 0 ? 'wL' : 'wR') },
        { box: [-4.2, 4.2, -0.05, 0.2, 6.4, 9.7], zone: () => 't' },
        { box: [-1.85, -1.6, 0.26, 3.5, 5.3, 8.45], zone: () => 't' },
        { box: [1.6, 1.85, 0.26, 3.5, 5.3, 8.45], zone: () => 't' },
    ],
    c172: [
        { box: [-0.65, 0.65, -0.6, 1.45, -5.15, 3.3], zone: (p) => (p.z < -3.3 ? 'eL' : p.z < -0.5 ? 'c' : 'f') },
        { box: [-6.65, 6.65, 0.95, 1.5, -2.85, -0.85], zone: (p) => (Math.abs(p.x) < 0.65 ? 'c' : p.x < 0 ? 'wL' : 'wR') },
        { box: [-2.1, 2.1, 0.15, 0.4, 2.3, 3.25], zone: () => 't' },
        { box: [-0.15, 0.15, 0.25, 2.05, 2.6, 4.6], zone: () => 't' },
    ],
};
const HIT_RANGE = 14;   // m : au-delà de cette distance du centre de l'avion, le segment de l'obus est ignoré

const _a = new Vector3(), _b = new Vector3(), _d = new Vector3(), _v = new Vector3(), _q = new Quaternion();
const _m = new Matrix4(), _scale = new Vector3(), _z = new Vector3(0, 0, 1);
const _fwd = new Vector3(), _up = new Vector3(), _right = new Vector3(), _p = new Vector3(), _back = new Vector3();

// Segment [a, b] (repère avion) contre une boîte : fraction du segment au premier contact, ou null
function segmentBox(a, b, box) {
    let t0 = 0, t1 = 1;
    for (let axis = 0; axis < 3; axis++) {
        const start = a.getComponent(axis), dir = b.getComponent(axis) - start;
        const min = box[axis * 2], max = box[axis * 2 + 1];
        if (Math.abs(dir) < 1e-9) {
            if (start < min || start > max) return null;
            continue;
        }
        let near = (min - start) / dir, far = (max - start) / dir;
        if (near > far) [near, far] = [far, near];
        t0 = Math.max(t0, near);
        t1 = Math.min(t1, far);
        if (t0 > t1) return null;
    }
    return t0;
}

// Texture de la croix rouge posée au sol (cible des missiles)
function crossTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.strokeStyle = 'rgba(255, 30, 30, 1)';
    ctx.lineCap = 'round';
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.moveTo(48, 48); ctx.lineTo(208, 208);
    ctx.moveTo(208, 48); ctx.lineTo(48, 208);
    ctx.stroke();
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(128, 128, 112, 0, Math.PI * 2);
    ctx.stroke();
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return texture;
}

function glowTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.3, 'rgba(255,220,150,0.8)');
    g.addColorStop(1, 'rgba(255,140,40,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return texture;
}

// Petits effets d'impact : éclairs (obus qui touchent un avion) et poussière (obus qui tapent le sol). Deux lots de
// particules (voir Billboards.js) : deux appels de dessin en tout (avant : un par éclair et par nuage de poussière)
const SPARK_COLOR = new Color(0xffd080).multiplyScalar(4);
const DUST_COLOR = new Color(0x8a7a60);
class Impacts {
    constructor(group, glow) {
        const particle = () => ({ alive: false, age: 0, life: 0.15, size: 3, position: new Vector3() });
        this._sparks = Array.from({ length: 40 }, particle);
        this._dust = Array.from({ length: 60 }, particle);
        this._sparkBatch = new Billboards(40, { map: glow, additive: true });
        this._dustBatch = new Billboards(60, { map: glow });
        this._sparkBatch.visible = this._dustBatch.visible = false;
        group.add(this._dustBatch, this._sparkBatch);
        this._nextSpark = 0;
        this._nextDust = 0;
        this._active = false;
    }

    spark(position, size = 3) {
        const s = this._sparks[this._nextSpark];
        this._nextSpark = (this._nextSpark + 1) % this._sparks.length;
        s.position.copy(position);
        Object.assign(s, { alive: true, age: 0, life: 0.12 + Math.random() * 0.08, size: size * (0.7 + Math.random() * 0.6) });
        this._active = true;
    }

    dust(position) {
        const s = this._dust[this._nextDust];
        this._nextDust = (this._nextDust + 1) % this._dust.length;
        s.position.copy(position);
        s.position.y += 1;
        Object.assign(s, { alive: true, age: 0, life: 0.8 + Math.random() * 0.6, size: 3 + Math.random() * 3 });
        this.spark(position, 2);
    }

    update(delta) {
        if (!this._active) return;
        let alive = 0;
        const sparks = this._sparkBatch;
        sparks.begin();
        for (const s of this._sparks) {
            if (!s.alive) continue;
            s.age += delta;
            if (s.age >= s.life) { s.alive = false; continue; }
            alive++;
            sparks.add(s.position, s.size * (1 - s.age / s.life * 0.5), SPARK_COLOR.r, SPARK_COLOR.g, SPARK_COLOR.b, 1 - s.age / s.life);
        }
        sparks.end();
        const dust = this._dustBatch;
        dust.begin();
        for (const s of this._dust) {
            if (!s.alive) continue;
            s.age += delta;
            const t = s.age / s.life;
            if (t >= 1) { s.alive = false; continue; }
            alive++;
            s.position.y += 1.5 * delta;
            dust.add(s.position, s.size * (0.5 + 1.5 * t), DUST_COLOR.r, DUST_COLOR.g, DUST_COLOR.b, 0.7 * (1 - t));
        }
        dust.end();
        this._active = alive > 0;
    }
}

// Flamme du moteur des missiles : un matériau par couleur, partagé par tous les missiles et jamais libéré. Avant, chaque
// missile avait le sien et le libérait en disparaissant : si c'était le dernier à se servir de ce shader, three.js le
// détruisait, et le missile suivant le recompilait à la première image où il entrait dans la vue (jeu figé ~0,1 à 1 s,
// surtout sur iPad, où Safari ne compile pas en arrière-plan). Mesuré en partie à deux : à chaque AIM-9 reçu
const _flameMaterials = new Map();
function flameMaterial(glow, color, strength) {
    const key = `${color}/${strength}`;
    if (!_flameMaterials.has(key)) {
        const material = new SpriteMaterial({ map: glow, color, blending: AdditiveBlending, transparent: true, depthWrite: false });
        material.color.multiplyScalar(strength);
        _flameMaterials.set(key, material);
    }
    return _flameMaterials.get(key);
}

// Missile AGM-65 : corps blanc, quatre ailettes, jet du moteur ; trajectoire = courbe de Bézier cubique de la
// position de tir à la croix, parcourue à la vitesse du missile (table des longueurs d'arc)
class Missile {
    constructor(scene, mesh, glow, { from, velocity, target, ownerId, ownerName, own }) {
        this.scene = scene;
        this.ownerId = ownerId;
        this.ownerName = ownerName;
        this.own = own;
        this.target = target.clone();
        this.object = mesh.clone();
        this.object.userData.transient = true;   // (objet passager : voir countSceneObjects dans simulator.js)
        this.flame = markOverlay(new Sprite(flameMaterial(glow, 0xffa040, 5)));
        this.flame.scale.setScalar(2.2);
        this.flame.position.set(0, 0, 1.4);
        this.object.add(this.flame);
        scene.add(this.object);
        this.trail = new SmokeTrail(scene, { count: 160, color: 0xd8d8d8, size: 2.2, life: 5 });
        this.speed = Math.max(120, velocity.length());
        this.topSpeed = Math.max(MISSILE.maxSpeed, this.speed + MISSILE.boost);
        this.age = 0;
        this.travelled = 0;
        this.done = false;
        this.exploded = false;
        this.position = from.clone();

        // Courbe : départ dans l'axe de la vitesse de l'avion, arrivée en piqué sur la croix
        const p0 = from.clone(), p3 = target.clone();
        const length = p0.distanceTo(p3);
        const start = velocity.lengthSq() > 1 ? velocity.clone().normalize() : p3.clone().sub(p0).normalize();
        const flat = p3.clone().sub(p0).setY(0);
        if (flat.lengthSq() < 1) flat.copy(start).setY(0);
        if (flat.lengthSq() < 1e-6) flat.set(0, 0, -1);
        flat.normalize();
        const line = Math.atan2(p0.y - p3.y, Math.hypot(p3.x - p0.x, p3.z - p0.z));
        const dive = Math.max(MISSILE.terminalDive, line);
        const end = flat.multiplyScalar(Math.cos(dive)).add(new Vector3(0, -Math.sin(dive), 0)).normalize();
        this.points = [p0, p0.clone().addScaledVector(start, length * 0.35), p3.clone().addScaledVector(end, -length * 0.35), p3];
        // Table des longueurs d'arc
        this._lut = [0];
        this._samples = 96;
        let previous = p0.clone(), total = 0;
        for (let i = 1; i <= this._samples; i++) {
            const point = this._bezier(i / this._samples, new Vector3());
            total += point.distanceTo(previous);
            this._lut.push(total);
            previous = point;
        }
        this.length = total;
        this._place(0);
    }

    _bezier(t, target) {
        const [p0, p1, p2, p3] = this.points;
        const u = 1 - t;
        return target.set(0, 0, 0)
            .addScaledVector(p0, u * u * u)
            .addScaledVector(p1, 3 * u * u * t)
            .addScaledVector(p2, 3 * u * t * t)
            .addScaledVector(p3, t * t * t);
    }

    // Paramètre de la courbe pour une distance parcourue
    _param(distance) {
        const lut = this._lut;
        if (distance >= this.length) return 1;
        let lo = 0, hi = lut.length - 1;
        while (hi - lo > 1) {
            const mid = (lo + hi) >> 1;
            if (lut[mid] < distance) lo = mid; else hi = mid;
        }
        const f = (distance - lut[lo]) / Math.max(1e-6, lut[hi] - lut[lo]);
        return (lo + f) / this._samples;
    }

    _place(distance) {
        const t = this._param(distance);
        this._bezier(t, this.position);
        this._bezier(Math.min(1, t + 0.002), _b);
        _d.subVectors(_b, this.position);
        if (_d.lengthSq() < 1e-8) {
            this._bezier(Math.max(0, t - 0.002), _b);
            _d.subVectors(this.position, _b);
        }
        this.object.position.copy(this.position);
        if (_d.lengthSq() > 1e-8) this.object.quaternion.setFromUnitVectors(_z.set(0, 0, -1), _d.normalize());
    }

    // ground(x, z) : hauteur du sol ; true quand le missile explose
    update(delta, ground) {
        if (this.exploded) {
            this.trail.update(delta, this.position, 0);
            this.done = this.trail.empty;
            return false;
        }
        this.age += delta;
        this.speed = Math.min(this.topSpeed, this.speed + MISSILE.acceleration * delta);
        this.travelled += this.speed * delta;
        this._place(this.travelled);
        this.flame.scale.setScalar(1.8 + Math.random() * 0.8);
        this.trail.update(delta, this.position, 0.75, false);
        // Arrivé sur la croix ; ou relief sur le chemin (colline entre l'avion et la croix)
        const arrived = this.travelled >= this.length;
        const hitGround = !arrived && this.position.distanceTo(this.target) > 30 && this.position.y < ground(this.position.x, this.position.z);
        if (arrived || hitGround || this.age > 120) {
            if (arrived) this.position.copy(this.target);
            this.exploded = true;
            this.scene.remove(this.object);
            return true;
        }
        return false;
    }

    get timeToImpact() {
        return Math.max(0, (this.length - this.travelled) / Math.max(1, this.speed));
    }

    dispose() {
        this.scene.remove(this.object);
        // (matériau de la flamme partagé, gardé : voir flameMaterial)
        this.trail.dispose();
    }
}

// Missile air-air : vole droit devant à la sortie du rail, puis rallie sa cible en visant le point où elle sera
// (anticipation), avec un virage limité par son facteur de charge ; explose à moins de AAM.fuse m de la cible
class AAMissile {
    constructor(scene, mesh, glow, { from, velocity, targetId, missileId, ownerId, ownerName, own }) {
        this.scene = scene;
        this.targetId = targetId;
        this.id = missileId ?? null;
        this.decoy = null;             // leurre poursuivi à la place de l'avion : { position, velocity }
        this.ownerId = ownerId;
        this.ownerName = ownerName;
        this.own = own;
        this.object = mesh.clone();
        this.object.userData.transient = true;   // (objet passager : voir countSceneObjects dans simulator.js)
        this.object.scale.setScalar(1.2);
        this.flame = markOverlay(new Sprite(flameMaterial(glow, 0xffb060, 6)));
        this.flame.position.set(0, 0, 1.4);
        this.object.add(this.flame);
        scene.add(this.object);
        this.trail = new SmokeTrail(scene, { count: 220, color: 0xe6e6e6, size: 1.8, life: 6 });
        this.position = from.clone();
        this.speed = Math.max(150, velocity.length());
        this.direction = velocity.lengthSq() > 1 ? velocity.clone().normalize() : new Vector3(0, 0, -1);
        this.age = 0;
        this.exploded = false;
        this.done = false;
        this.miss = Infinity;          // distance à la cible au moment de l'explosion
        this._aim = new Vector3();
        this._last = new Vector3();
    }

    // target : { position, velocity } ou null (cible perdue) ; true quand le missile explose
    update(delta, ground, target) {
        if (this.exploded) {
            this.trail.update(delta, this.position, 0);
            this.done = this.trail.empty;
            return false;
        }
        this.age += delta;
        // Moteur-fusée : pousse AAM.burn s, puis le missile perd de la vitesse (traînée), d'autant plus qu'il vire.
        // Trop lent : il ne peut plus manœuvrer et tombe (une cible qui vire serré au bon moment l'épuise)
        if (this.age < AAM.burn) this.speed = Math.min(AAM.maxSpeed, this.speed + AAM.acceleration * delta);
        else this.speed = Math.max(0, this.speed - (AAM.drag + AAM.turnDrag * (this._turning ?? 0)) * delta);
        this._turning = 0;
        if (this.speed < AAM.minSpeed) target = null;   // plus assez d'énergie : guidage perdu
        // Guidage (après 0,3 s de vol droit : dégagement de l'avion)
        if (target && this.age > 0.3) {
            const distance = this.position.distanceTo(target.position);
            const time = distance / Math.max(100, this.speed);
            this._aim.copy(target.position).addScaledVector(target.velocity, time).sub(this.position).normalize();
            const angle = this.direction.angleTo(this._aim);
            const maxTurn = AAM.turnG * 9.81 / this.speed * delta;
            if (angle > 1e-5) this.direction.lerp(this._aim, Math.min(1, maxTurn / angle)).normalize();
            this._turning = Math.min(1, angle / Math.max(1e-6, maxTurn));   // part du virage maxi utilisée
        }
        if (!target) {   // sans guidage : il pique
            this.direction.y -= 0.15 * delta;
            this.direction.normalize();
        }
        this._last.copy(this.position);
        this.position.addScaledVector(this.direction, this.speed * delta);
        this.object.position.copy(this.position);
        this.object.quaternion.setFromUnitVectors(_z.set(0, 0, -1), this.direction);
        this.flame.scale.setScalar(1.6 + Math.random() * 0.8);
        this.trail.update(delta, this.position, 0.6, false);
        // Fusée de proximité : point du trajet le plus proche de la cible
        if (target) {
            _d.subVectors(this.position, this._last);
            const t = MathUtils.clamp(_d.dot(_v.subVectors(target.position, this._last)) / Math.max(1e-6, _d.lengthSq()), 0, 1);
            _a.copy(this._last).addScaledVector(_d, t);
            const miss = _a.distanceTo(target.position);
            // (dans le rayon de la fusée : explose au point le plus proche, pas dès l'entrée dans le rayon)
            if (miss <= AAM.fuse && t < 1) {
                this.miss = miss;
                this.position.copy(_a);
                return this._explode();
            }
        }
        if (this.position.y < ground(this.position.x, this.position.z) || this.age > AAM.life) return this._explode();
        return false;
    }

    _explode() {
        this.exploded = true;
        this.scene.remove(this.object);
        return true;
    }

    dispose() {
        this.scene.remove(this.object);
        // (matériau de la flamme partagé, gardé : voir flameMaterial)
        this.trail.dispose();
    }
}

// Sons synthétisés : rafale du canon (« brrrt » à 100 coups/s, en boucle tant qu'on tire), départ du missile
// Son du canon : enregistrement du M61A1 du F-15 de FlightGear (asset/sounds/LICENSE.txt), « BRRRT » continu joué en
// boucle tant que le canon tire (sa fin, qui s'éteint, est laissée de côté). Avant : un son synthétisé, surtout une note
// à 85 Hz que les haut-parleurs de téléphone, de tablette et d'ordinateur portable ne rendent presque pas : on
// n'entendait rien sous le bruit des réacteurs
const GUN_SAMPLE = 'asset/sounds/f15/m61a1.wav';
const GUN_LOOP = [0.05, 1.45];   // s : partie continue de l'enregistrement
const GUN_LEVEL = { outside: 0.6, cabin: 0.45, remote: 0.6 };
// Autres sons de combat enregistrés (même source) : départ de missile, obus qui frappent le fuselage, explosion de missile
const COMBAT_SAMPLES = { launch: 'aim-discharge', strike: 'fuselage-strike', explosion: 'aim-explosion' };
// Détecteur d'alerte radar (RWR, famille ALR-56 du F-15) : tonalités du vrai système (documentation reprise par Falcon
// BMS et DCS) : nouvelle menace (« new guy ») = 3 salves en 1,5 s ; radar en veille qui nous balaie = brève salve à
// chaque passage ; verrouillage = tonalité continue ; tir de missile = 1 000 Hz, 100 ms oui / 100 ms non pendant 2 s,
// repris toutes les 15 s plus grave (515 Hz) tant que le missile vole vers nous
const RWR = { emitter: 1350, sweep: 2.2, launch: 1000, recycle: 515, recycleEvery: 15 };

class WeaponSounds {
    constructor() {
        this.ctx = null;
    }

    // Enregistrement du canon chargé d'avance (F-15 choisi) : prêt dès la première rafale
    preload() {
        this._init();
    }

    // Enregistrement chargé : les deux boucles (notre canon, celui des autres) passent dessus sans s'interrompre
    _loadSample() {
        this._sample ??= loadSound(this.ctx, GUN_SAMPLE).then((buffer) => {
            this.gunBuffer = buffer;
            this.sampled = true;
            for (const loop of [this.own, this.remote]) this._restart(loop);
        }).catch(() => { /* son synthétisé conservé */ });
        this.samples ??= {};
        for (const [key, file] of Object.entries(COMBAT_SAMPLES)) {
            loadSound(this.ctx, `asset/sounds/f15/${file}.wav`).then((buffer) => { this.samples[key] = buffer; }).catch(() => {});
        }
    }

    // Son enregistré joué une fois (null : pas encore chargé)
    _playSample(key, volume, delay = 0) {
        const buffer = this.samples?.[key];
        if (!buffer || !this.ctx || this.ctx.state !== 'running' || volume <= 0) return null;
        const source = this.ctx.createBufferSource();
        source.buffer = buffer;
        const gain = this.ctx.createGain();
        gain.gain.value = volume;
        source.connect(gain).connect(this.master);
        source.start(this.ctx.currentTime + delay);
        return source;
    }

    // Obus ennemis qui frappent notre avion
    strike(volume = 1) {
        if (this._init()) this._playSample('strike', 0.9 * volume);
    }

    // Explosion d'un missile (volume selon la distance) ; false : pas encore chargée (le jeu joue alors son bruit d'explosion)
    explosion(volume, delay = 0) {
        return Boolean(this._init() && this._playSample('explosion', volume, delay));
    }

    _source() {
        const source = this.ctx.createBufferSource();
        source.buffer = this.gunBuffer;
        source.loop = true;
        if (this.sampled) [source.loopStart, source.loopEnd] = GUN_LOOP;
        return source;
    }

    _restart(loop) {
        const source = this._source();
        source.connect(loop.filter);
        source.start(0, this.sampled ? GUN_LOOP[0] : 0);
        loop.source.stop();
        loop.source.disconnect();
        loop.source = source;
    }

    _init() {
        if (this.ctx) return true;
        try {
            this.ctx = sharedAudioContext();
        } catch {
            return false;
        }
        const ctx = this.ctx, rate = ctx.sampleRate;
        this.master = ctx.createGain();
        this.master.gain.value = 0.9;
        this.master.connect(audioOutput());
        // Rafale : 50 coups (0,5 s), chacun un claquement grave et un souffle
        const period = Math.round(rate / GUN.rate);
        const gun = ctx.createBuffer(1, period * 50, rate);
        const data = gun.getChannelData(0);
        let low = 0;
        for (let i = 0; i < data.length; i++) {
            const phase = (i % period) / period;
            const env = Math.exp(-phase * 5);
            low += ((Math.random() * 2 - 1) - low) * 0.3;
            data[i] = (low * 0.8 + Math.sin(i / rate * Math.PI * 2 * 85) * 0.5) * env;
        }
        this.gunBuffer = gun;
        // Souffle du moteur-fusée (3 s)
        const whoosh = ctx.createBuffer(1, rate * 3, rate);
        const w = whoosh.getChannelData(0);
        let smooth = 0;
        for (let i = 0; i < w.length; i++) {
            const t = i / rate;
            smooth += ((Math.random() * 2 - 1) - smooth) * 0.15;
            w[i] = smooth * Math.min(1, t * 20) * Math.exp(-t * 0.9) * 1.6;
        }
        this.whooshBuffer = whoosh;
        this.own = this._loop(1);
        this.remote = this._loop(0);
        this._loadSample();
        return true;
    }

    _loop(gainValue) {
        const source = this._source();
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 6000;
        const gain = this.ctx.createGain();
        gain.gain.value = 0;
        source.connect(filter).connect(gain).connect(this.master);
        source.start();
        return { source, gain, filter, level: gainValue };
    }

    // own : notre canon (0 -> 1) ; remote : canon des autres (0 -> 1, selon la distance) ; cabin : son étouffé
    update(own, remote, cabin) {
        if (!this.ctx) {
            if (own <= 0 && remote <= 0) return;
            if (!this._init()) return;
        }
        const now = this.ctx.currentTime;
        // (son synthétisé, en attendant l'enregistrement : niveaux d'avant)
        const L = this.sampled ? GUN_LEVEL : { outside: 0.8, cabin: 0.55, remote: 0.8 };
        // En cabine : étouffé par la verrière et le casque, mais toujours fort (le canon est dans l'emplanture de l'aile)
        this.own.gain.gain.setTargetAtTime(own * (cabin ? L.cabin : L.outside), now, 0.02);
        this.own.filter.frequency.setTargetAtTime(cabin ? 2500 : 6000, now, 0.05);
        this.remote.gain.gain.setTargetAtTime(remote * L.remote, now, 0.03);
        this.remote.filter.frequency.setTargetAtTime(1200 + 3000 * remote, now, 0.05);
    }

    // Salve de tonalité du RWR (fréquence en Hz, début et durée en s, volume) : onde carrée adoucie (casque)
    _tone(frequency, start, duration, volume) {
        const ctx = this.ctx;
        const osc = ctx.createOscillator();
        osc.type = 'square';
        osc.frequency.value = frequency;
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 3200;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(volume, start + 0.004);
        gain.gain.setValueAtTime(volume, start + duration - 0.006);
        gain.gain.linearRampToValueAtTime(0, start + duration);
        osc.connect(filter).connect(gain).connect(this.master);
        osc.start(start);
        osc.stop(start + duration + 0.02);
    }

    // Alerte radar (RWR). state : 'off', 'search' (un radar nous balaie), 'lock' (verrouillés) ; source : qui (nouvelle
    // menace : « new guy ») ; incoming : nombre de missiles air-air en vol vers nous
    rwr(state, source = '', incoming = 0) {
        if ((state === 'off' && !incoming && !this._lockTone) || !this._init() || this.ctx.state !== 'running') {
            if (state === 'off') this._rwrSource = '';
            if (!incoming) this._incoming = 0;
            return;
        }
        const ctx = this.ctx, now = ctx.currentTime;
        // Nouvelle menace : 3 salves en 1,5 s
        if (state !== 'off' && source !== this._rwrSource) {
            for (let i = 0; i < 3; i++) this._tone(RWR.emitter, now + i * 0.5, 0.3, 0.1);
            this._rwrNext = now + 1.5 + RWR.sweep;
        }
        this._rwrSource = state === 'off' ? '' : source;
        // Radar en veille : brève salve à chaque passage du faisceau sur nous
        if (state === 'search' && now >= (this._rwrNext ?? 0)) {
            this._tone(RWR.emitter, now, 0.14, 0.08);
            this._rwrNext = now + RWR.sweep;
        }
        // Verrouillage : tonalité continue (le radar de tir reste sur nous)
        if (state === 'lock' && !this._lockTone) {
            const osc = ctx.createOscillator();
            osc.type = 'square';
            osc.frequency.value = RWR.emitter;
            const filter = ctx.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.value = 3200;
            const gain = ctx.createGain();
            gain.gain.setValueAtTime(0, now);
            gain.gain.linearRampToValueAtTime(0.07, now + 0.02);
            osc.connect(filter).connect(gain).connect(this.master);
            osc.start(now);
            this._lockTone = { osc, gain };
        } else if (state !== 'lock' && this._lockTone) {
            this._lockTone.gain.gain.setTargetAtTime(0, now, 0.02);
            this._lockTone.osc.stop(now + 0.1);
            this._lockTone = null;
        }
        // Tir de missile sur nous : 1 000 Hz haché pendant 2 s ; repris toutes les 15 s à 515 Hz tant qu'il vole
        if (incoming > (this._incoming ?? 0)) {
            for (let t = 0; t < 2; t += 0.2) this._tone(RWR.launch, now + t, 0.1, 0.16);
            this._recycleAt = now + RWR.recycleEvery;
        } else if (incoming && now >= (this._recycleAt ?? Infinity)) {
            for (let t = 0; t < 2; t += 0.2) this._tone(RWR.recycle, now + t, 0.1, 0.14);
            this._recycleAt = now + RWR.recycleEvery;
        }
        if (!incoming) this._recycleAt = Infinity;
        this._incoming = incoming;
    }

    // Autodirecteur de l'AIM-9 dans le casque : 'off', 'search' (grondement grave), 'lock' (tonalité aiguë)
    // Signal de l'autodirecteur de l'AIM-9 dans le casque, comme le vrai : 'search' (rien devant : grondement grave et
    // faible), 'track' (une cible chaude dans le cercle : « brrrrrr » plus fort, qui monte pendant le verrouillage ;
    // progress 0 -> 1), 'lock' (verrouillé : sifflement aigu continu)
    seeker(state, progress = 0) {
        if (state !== 'off' && !this._init()) return;
        if (!this.ctx) return;
        if (!this._seeker) {
            const ctx = this.ctx;
            // Son grave et râpeux (dent de scie filtrée), haché par une modulation d'amplitude : « brrrr »
            const osc = ctx.createOscillator();
            osc.type = 'sawtooth';
            const filter = ctx.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.value = 1400;
            const chop = ctx.createGain();
            chop.gain.value = 0.5;
            const lfo = ctx.createOscillator();
            lfo.type = 'square';
            lfo.frequency.value = 26;
            const depth = ctx.createGain();
            depth.gain.value = 0.5;
            lfo.connect(depth).connect(chop.gain);
            const gain = ctx.createGain();
            gain.gain.value = 0;
            osc.connect(filter).connect(chop).connect(gain).connect(this.master);
            osc.start();
            lfo.start();
            this._seeker = { osc, lfo, depth, filter, gain };
        }
        // « Brrrr » de l'autodirecteur : faible et grave sans cible ; une cible chaude dans le cercle le rend plus fort et
        // plus aigu, d'autant plus qu'elle est près du centre (signal) et que le verrouillage avance (progress) ;
        // verrouillé : sifflement aigu continu. Niveaux relevés : il se perdait sous le bruit des réacteurs
        const now = this.ctx.currentTime, k = this._seeker;
        const signal = this.seekerSignal ?? 0;
        const strength = Math.min(1, 0.35 * signal + 0.65 * progress);
        const level = { off: 0, search: 0.06, track: 0.12 + 0.2 * strength, lock: 0.26 }[state] ?? 0;
        k.gain.gain.setTargetAtTime(level, now, 0.04);
        k.osc.frequency.setTargetAtTime(state === 'lock' ? 1150 : state === 'track' ? 160 + 360 * strength : 115, now, 0.05);
        k.lfo.frequency.setTargetAtTime(state === 'track' ? 22 + 16 * strength : 18, now, 0.05);
        k.depth.gain.setTargetAtTime(state === 'lock' ? 0.05 : 0.5, now, 0.05);
        k.filter.frequency.setTargetAtTime(state === 'lock' ? 4000 : 900 + 1600 * strength, now, 0.05);
    }

    whoosh(volume = 1) {
        if (!this._init()) return;
        // Enregistrement du départ d'un missile (F-15 de FlightGear) ; en attendant : souffle synthétisé
        if (this._playSample('launch', 0.9 * volume)) return;
        const source = this.ctx.createBufferSource();
        source.buffer = this.whooshBuffer;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 1800;
        const gain = this.ctx.createGain();
        gain.gain.value = volume;
        source.connect(filter).connect(gain).connect(this.master);
        source.start();
    }
}

// Leurres : boules de magnésium éjectées sous l'avion l'une après l'autre, qui brûlent ~4 s en tombant, vite freinées
// par l'air, chacune avec sa traînée de fumée blanche (comme les vrais). Deux lots de particules (voir Billboards.js) :
// deux appels de dessin pour tous les leurres et leurs fumées
const FLARE_COLOR = new Color(0xfff4d8).multiplyScalar(10);   // > 1 : halo du bloom
const FLARE_SMOKE = new Color(0xe4e4e4);
const FLARE_PUFFS = 2000;
class Flares {
    constructor(group, glow, puff) {
        this._flares = Array.from({ length: 48 }, () => ({ alive: false, age: 0, smoke: 0, position: new Vector3(), velocity: new Vector3() }));
        this._puffs = Array.from({ length: FLARE_PUFFS }, () => ({ alive: false, age: 0, life: 1, position: new Vector3() }));
        this._pending = [];            // leurres de la salve pas encore éjectés : { at, elapsed, position, velocity }
        this._batch = new Billboards(48, { map: glow, additive: true });
        this._smoke = new Billboards(FLARE_PUFFS, { map: puff });
        this._batch.visible = this._smoke.visible = false;
        group.add(this._smoke, this._batch);
        this._next = 0;
        this._nextPuff = 0;
        this._active = false;
    }

    // Salve : leurres éjectés par paires, un à gauche et un à droite (lance-leurres de chaque côté du fuselage, comme
    // sur le vrai F-15), une paire toutes les FLARE.interval s, le long de la trajectoire de l'avion (position et
    // vitesse au début de la salve). Ils s'écartent en V de part et d'autre de l'avion en tombant
    burst(position, velocity, count = FLARE.count) {
        for (let i = 0; i < count; i++) {
            this._pending.push({ at: (i >> 1) * FLARE.interval, elapsed: 0, side: i % 2 ? 1 : -1,
                position: position.clone(), velocity: velocity.clone() });
        }
        this._active = true;
    }

    // side : -1 gauche, 1 droite (par rapport à la trajectoire de l'avion : même éjection chez tous les joueurs, qui
    // ne reçoivent que la position et la vitesse de la salve)
    _eject(position, velocity, side) {
        const flare = this._flares[this._next];
        this._next = (this._next + 1) % this._flares.length;
        _right.copy(velocity).cross(_up.set(0, 1, 0));
        if (_right.lengthSq() < 1e-6) _right.set(1, 0, 0);
        _right.normalize();
        flare.position.copy(position).addScaledVector(_right, side * 1.2);   // (de chaque côté du fuselage)
        flare.age = 0;
        flare.smoke = 0;
        // Éjectés sur le côté (~30 m/s) et vers le bas, avec une partie de la vitesse de l'avion
        flare.velocity.copy(velocity).multiplyScalar(0.7)
            .addScaledVector(_right, side * (26 + Math.random() * 10))
            .add(_v.set((Math.random() - 0.5) * 6, -14 - Math.random() * 8, (Math.random() - 0.5) * 6));
        flare.alive = true;
    }

    update(delta) {
        if (!this._active) return;
        for (let i = this._pending.length - 1; i >= 0; i--) {
            const p = this._pending[i];
            p.elapsed += delta;
            if (p.elapsed < p.at) continue;
            this._eject(p.position.addScaledVector(p.velocity, p.elapsed), p.velocity, p.side);   // (l'avion a avancé depuis)
            this._pending.splice(i, 1);
        }
        let alive = this._pending.length;
        const batch = this._batch;
        batch.begin();
        for (const d of this._flares) {
            if (!d.alive) continue;
            d.age += delta;
            if (d.age >= FLARE.life) { d.alive = false; continue; }
            alive++;
            d.velocity.multiplyScalar(Math.exp(-1.8 * delta));   // légers : vite freinés par l'air
            d.velocity.y -= 9.81 * delta;
            d.position.addScaledVector(d.velocity, delta);
            // Fumée : une bouffée tous les ~2 m parcourus (traînée continue même à la sortie, quand le leurre est rapide)
            d.smoke -= delta;
            if (d.smoke <= 0) {
                d.smoke = MathUtils.clamp(2 / Math.max(1, d.velocity.length()), 0.012, 0.05);
                const puff = this._puffs[this._nextPuff];
                this._nextPuff = (this._nextPuff + 1) % FLARE_PUFFS;
                puff.position.copy(d.position);
                puff.age = 0;
                puff.life = 2.5 + Math.random();
                puff.alive = true;
            }
            const burn = 1 - d.age / FLARE.life;   // s'éteint peu à peu
            batch.add(d.position, (2.2 + Math.random() * 1.6) * (0.5 + 0.5 * burn), FLARE_COLOR.r, FLARE_COLOR.g, FLARE_COLOR.b, Math.min(1, burn * 3));
        }
        batch.end();
        const smoke = this._smoke;
        smoke.begin();
        for (let k = 0; k < FLARE_PUFFS; k++) {
            const p = this._puffs[(this._nextPuff + k) % FLARE_PUFFS];
            if (!p.alive) continue;
            p.age += delta;
            const t = p.age / p.life;
            if (t >= 1) { p.alive = false; continue; }
            alive++;
            p.position.y += 0.6 * delta;
            smoke.add(p.position, 2.4 + 5 * t, FLARE_SMOKE.r, FLARE_SMOKE.g, FLARE_SMOKE.b, 0.45 * Math.min(1, t * 10) * (1 - t));
        }
        smoke.end();
        this._active = alive > 0;
    }
}

class Weapons extends EventTarget {
    // terrain : hauteur du sol (heightAt)
    constructor(scene, { terrain }) {
        super();
        this.scene = scene;
        this.terrain = terrain;
        this.group = new Group();
        scene.add(this.group);
        const glow = glowTexture();
        this._glow = glow;
        this.impacts = new Impacts(this.group, glow);
        this.flares = new Flares(this.group, glow, puffTexture());
        this.flareReload = 0;          // s avant la salve de leurres suivante
        this.threat = 'off';           // alerte radar (RWR) : 'off', 'search' (accroché), 'lock' (verrouillé)
        this._aaCount = 0;
        this.sounds = new WeaponSounds();

        this.ammo = GUN.rounds;
        this.missiles = MISSILE.count;
        this.trigger = false;          // détente tenue
        this.firing = false;           // obus qui partent (envoyé aux autres joueurs)
        this.selected = 'gun';         // arme choisie : 'gun' (canon) ou 'missile'
        this.switchFlash = 0;          // s : animation du changement d'arme (affichage)
        this.heat = 0;                 // chauffe du canon (0 -> 1)
        this.overheated = false;       // surchauffe : le canon ne tire plus jusqu'à refroidissement
        this.reload = 0;               // s avant que le missile suivant soit prêt
        this.aaReload = 0;             // s avant que le missile air-air suivant soit prêt
        this.gunKey = false;           // touche → tenue : canon, quelle que soit l'arme choisie
        this.stores = null;            // missiles visibles sur les pylônes (F15Stores.js) : { aa: [g, d], ag: [g, d] }
        this._side = { aa: 0, ag: 0 }; // pylône du prochain tir (alterne gauche / droite)
        this._storeTimers = [];        // missiles partis, qui réapparaissent sur leur pylône
        this.aaInFlight = [];          // missiles air-air en vol (les nôtres et ceux des autres)
        this.lockId = null;            // avion accroché par l'autodirecteur (identifiant du joueur)
        this.lockName = '';
        this.lockProgress = 0;         // 0 -> 1 : verrouillage en cours
        this.locked = false;           // verrouillé : tirez
        this.target = null;            // point du sol sous la croix rouge (mode missile) ; null : rien
        this.targetLocked = false;
        this.inFlight = [];            // missiles en vol
        this.hitMarker = 0;            // s : nos obus viennent de toucher un avion
        this._spin = 0;                // tubes lancés (0 -> 1)
        this._roundTimer = 0;
        this._railIndex = 0;
        this._pendingHits = new Map(); // 'id|canon' ou 'id|missile' -> { id, kind, zones, at (ms : premier coup) }
        this._hitTimer = 0;
        this._remoteFire = new Map();  // id -> temps jusqu'au prochain obus des autres joueurs

        // Obus : tableau fixe, traceurs dessinés en une fois (boîtes allongées, épaisseur selon la distance)
        this._bullets = Array.from({ length: MAX_BULLETS }, () => ({
            alive: false, own: false, age: 0, position: new Vector3(), previous: new Vector3(), velocity: new Vector3(),
        }));
        this._nextBullet = 0;
        const tracerMaterial = new MeshBasicMaterial({ color: TRACER_COLOR, toneMapped: false, transparent: true, opacity: 0.95,
            blending: AdditiveBlending, depthWrite: false });
        tracerMaterial.color.multiplyScalar(3);   // > 1 : halo du bloom
        this.tracers = new InstancedMesh(new BoxGeometry(1, 1, 1), tracerMaterial, MAX_BULLETS);
        this.tracers.instanceMatrix.setUsage(DynamicDrawUsage);
        this.tracers.frustumCulled = false;
        this.tracers.count = 0;
        this.group.add(markOverlay(this.tracers));

        // Éclair de bouche du canon
        this.muzzleFlash = new Sprite(new SpriteMaterial({ map: glow, color: 0xffc070, blending: AdditiveBlending, transparent: true, depthWrite: false }));
        this.muzzleFlash.material.color.multiplyScalar(4);
        this.muzzleFlash.visible = false;
        this.group.add(markOverlay(this.muzzleFlash));

        // Croix rouge au sol (toujours dessinée par-dessus le relief, taille selon la distance)
        this.cross = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({
            map: crossTexture(), transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false, side: DoubleSide,
        }));
        this.cross.rotation.x = -Math.PI / 2;
        this.cross.renderOrder = 20;
        this.cross.visible = false;
        this.group.add(markOverlay(this.cross));

        // Modèle du missile (cloné à chaque tir)
        const missile = new Group();
        const white = new MeshStandardMaterial({ color: 0xe8e8e0, roughness: 0.5, metalness: 0.2 });
        const dark = new MeshStandardMaterial({ color: 0x3a3f44, roughness: 0.6 });
        const body = new Mesh(new CylinderGeometry(0.153, 0.153, 2.2, 12), white);
        body.rotation.x = Math.PI / 2;
        const nose = new Mesh(new ConeGeometry(0.153, 0.35, 12), dark);   // autodirecteur
        nose.rotation.x = -Math.PI / 2;
        nose.position.z = -1.27;
        missile.add(body, nose);
        for (let i = 0; i < 4; i++) {
            const fin = new Mesh(new BoxGeometry(0.02, 0.36, 0.5), white);
            const angle = i * Math.PI / 2 + Math.PI / 4;
            fin.position.set(Math.cos(angle) * 0.3, Math.sin(angle) * 0.3, 0.8);
            fin.rotation.z = angle - Math.PI / 2;
            missile.add(fin);
            const wing = new Mesh(new BoxGeometry(0.02, 0.3, 0.9), white);
            wing.position.set(Math.cos(angle) * 0.28, Math.sin(angle) * 0.28, -0.1);
            wing.rotation.z = angle - Math.PI / 2;
            missile.add(wing);
        }
        missile.traverse((o) => { if (o.isMesh) o.castShadow = true; });
        this._missileMesh = missile;
        // Copie cachée gardée dans la scène : ses shaders sont compilés au chargement avec le reste (voir compileScene
        // dans simulator.js) ; avant, le premier missile tiré de la partie figeait le jeu le temps de les compiler
        const warm = missile.clone();
        warm.visible = false;
        this.group.add(warm);
        // Flammes des deux missiles (matériaux partagés, voir flameMaterial) : dessinées dès le départ, de taille nulle
        // (aucun pixel), pour que leur shader soit compilé au préchauffage, dans les conditions réelles du dessin. Cachées
        // comme la copie ci-dessus, elles étaient préparées dans une variante différente : le premier AIM-9 reçu recompilait
        for (const flame of [new Sprite(flameMaterial(glow, 0xffa040, 5)), new Sprite(flameMaterial(glow, 0xffb060, 6))].map(markOverlay)) {
            flame.scale.setScalar(1e-6);
            flame.frustumCulled = false;
            this.group.add(flame);
        }
    }

    // Réarmement complet (nouveau départ)
    rearm() {
        this.ammo = GUN.rounds;
        this.missiles = MISSILE.count;
        this.trigger = false;
        this.firing = false;
        this._spin = 0;
        this.targetLocked = false;
        this.target = null;            // (nouveau départ : plus de croix)
        this.heat = 0;
        this.overheated = false;
        this.reload = 0;
        this.aaReload = 0;
        this.gunKey = false;
        for (const store of this._storeTimers) store.mesh.visible = true;
        this._storeTimers.length = 0;
        this._resetLock();
    }

    // Missiles visibles sous les ailes (F15Stores.js)
    setStores(stores) {
        this.stores = stores;
    }

    // Point de départ d'un missile : celui du pylône (il disparaît, puis réapparaît : rechargé), sinon un rail fixe
    _launchPoint(kind, aircraft) {
        const side = this._side[kind];
        this._side[kind] = 1 - side;
        const mesh = this.stores?.[kind]?.[side];
        if (mesh) {
            aircraft.updateMatrixWorld(true);
            const point = mesh.getWorldPosition(new Vector3());
            mesh.visible = false;
            this._storeTimers.push({ mesh, time: kind === 'aa' ? AAM.reload : MISSILE_RELOAD });
            return point;
        }
        return MISSILE.rails[side].clone().applyQuaternion(aircraft.quaternion).add(aircraft.position);
    }

    _resetLock() {
        if (this.locked) this.dispatchEvent(new CustomEvent('lockLost'));
        this.lockId = null;
        this.lockName = '';
        this.lockProgress = 0;
        this.locked = false;
    }

    // Change d'arme (canon <-> missile) ; arme donnée : celle-là
    select(weapon = WEAPON_ORDER[(WEAPON_ORDER.indexOf(this.selected) + 1) % WEAPON_ORDER.length]) {
        if (weapon === this.selected) return;
        this._resetLock();
        this.selected = weapon;
        this.trigger = false;
        this.switchFlash = 0.5;
        this.target = null;
        this.dispatchEvent(new CustomEvent('select', { detail: { weapon } }));
    }

    _message(text) {
        this.dispatchEvent(new CustomEvent('message', { detail: { text } }));
    }

    // Point du sol sous un rayon (origine, direction normalisée), ou null jusqu'à maxDistance
    groundPoint(origin, direction, maxDistance = MISSILE.maxRange + 4000, target = new Vector3()) {
        const height = (x, z) => this.terrain.heightAt(x, z);
        let t = 0, previous;
        while (t < maxDistance) {
            const step = 4 + t * 0.01;
            previous = t;
            t += step;
            _p.copy(origin).addScaledVector(direction, t);
            if (_p.y <= height(_p.x, _p.z)) {
                // Affinage par dichotomie entre les deux derniers pas
                let lo = previous, hi = t;
                for (let i = 0; i < 12; i++) {
                    const mid = (lo + hi) / 2;
                    _p.copy(origin).addScaledVector(direction, mid);
                    if (_p.y <= height(_p.x, _p.z)) hi = mid; else lo = mid;
                }
                target.copy(origin).addScaledVector(direction, hi);
                target.y = height(target.x, target.z);
                return target;
            }
        }
        return null;
    }

    // Rayon de la caméra passant par un point de l'écran (ndc : -1 -> 1 ; null : centre)
    _rayFrom(camera, ndc) {
        _a.setFromMatrixPosition(camera.matrixWorld);
        _b.set(ndc?.x ?? 0, ndc?.y ?? 0, 0.5).unproject(camera).sub(_a).normalize();
        return [_a.clone(), _b.clone()];
    }

    // Mode missile : la croix suit le point visé (souris, ou centre de l'écran)
    aim(camera, ndc) {
        const [origin, direction] = this._rayFrom(camera, ndc);
        this.target = this.groundPoint(origin, direction, MISSILE.maxRange + 4000, this.target ?? new Vector3());
    }

    // Pose la croix au point visé (clic)
    lockAt(camera, ndc) {
        const [origin, direction] = this._rayFrom(camera, ndc);
        const point = this.groundPoint(origin, direction);
        if (!point) return this._message('Pas de sol sous la croix');
        this.target = point;
        this.targetLocked = true;
    }

    unlock() {
        this.targetLocked = false;
    }

    // Missile sur le point du sol visé à l'écran (ndc ; null : croix actuelle) : il y arrive exactement
    fireMissileAt(camera, ndc, aircraft, velocity, ownId, ownName) {
        if (ndc) this.aim(camera, ndc);
        return this.fireMissile(aircraft, velocity, ownId, ownName);
    }

    // Tir d'un missile sur la croix ; aircraft : objet de l'avion, velocity : sa vitesse (m/s)
    fireMissile(aircraft, velocity, ownId, ownName) {
        if (this.missiles <= 0) return this._message('Plus de missiles');
        if (this.reload > 0) return false;   // (pylône suivant pas encore prêt : jauge sur la carte de l'arme)
        if (!this.target) return this._message('Visez le sol : la croix rouge montre où ira le missile');
        const range = aircraft.position.distanceTo(this.target);
        if (range < MISSILE.minRange) return this._message('Cible trop proche');
        if (range > MISSILE.maxRange) return this._message(`Cible hors de portée (${(range / 1000).toFixed(1)} km > 16 km)`);
        _fwd.set(0, 0, -1).applyQuaternion(aircraft.quaternion);
        _d.subVectors(this.target, aircraft.position).normalize();
        if (_fwd.angleTo(_d) > MISSILE.offBoresight) return this._message("Croix trop en arrière de l'avion");
        const from = this._launchPoint('ag', aircraft);
        const data = { from, velocity: velocity.clone(), target: this.target.clone() };
        if (!UNLIMITED) this.missiles--;
        this.reload = MISSILE_RELOAD;
        this._launch({ ...data, ownerId: ownId, ownerName: ownName, own: true });
        this.dispatchEvent(new CustomEvent('missile', { detail: data }));
        // (la croix reste posée : on peut tirer plusieurs missiles au même endroit)
        return true;
    }

    // Autodirecteur : accroche l'avion le plus proche de l'axe du nez (dans le cône, à portée), le verrouille en
    // AAM.lockTime ; événements 'lock' (verrouillé : « LOCK LOCK ») et 'lockLost'
    _updateLock(delta, own, targets) {
        if (this.selected !== 'aa' || !own.armed) {
            if (this.lockId || this.lockProgress) this._resetLock();
            return;
        }
        _fwd.set(0, 0, -1).applyQuaternion(own.aircraft.quaternion);
        const angleTo = (t) => {
            const distance = t.group.position.distanceTo(own.aircraft.position);
            if (distance < AAM.minRange * 0.5 || distance > AAM.maxRange) return Infinity;
            const angle = _fwd.angleTo(_d.subVectors(t.group.position, own.aircraft.position));
            // (relief vérifié seulement pour un avion près du cercle : quelques avions au plus)
            return angle <= AAM.keep && this.masked(t, own.aircraft.position) ? Infinity : angle;
        };
        let current = this.lockId ? targets.find((t) => t.id === this.lockId) : null;
        // Signal de l'autodirecteur (0 -> 1) : cible près du centre du cercle (le « brrrr » s'intensifie, voir seeker)
        this.sounds.seekerSignal = current ? Math.max(0, 1 - angleTo(current) / AAM.seeker) : 0;
        if (current && angleTo(current) > AAM.keep) current = null;
        if (!current) {
            if (this.lockId) this._resetLock();
            let best = null, bestAngle = AAM.seeker;
            for (const t of targets) {
                const angle = angleTo(t);
                if (angle < bestAngle) { best = t; bestAngle = angle; }
            }
            if (!best) return;
            this.lockId = best.id;
            this.lockName = best.name;
            this.lockProgress = 0;
            current = best;
        }
        this.lockProgress = Math.min(1, this.lockProgress + delta / AAM.lockTime);
        if (this.lockProgress >= 1 && !this.locked) {
            this.locked = true;
            this.dispatchEvent(new CustomEvent('lock', { detail: { id: current.id, name: current.name } }));
        }
    }

    // Avion caché par le relief (voir LOS) ; résultat gardé LOS.every s par avion. Sert aussi au viseur (WeaponHud : ni
    // triangle ni cadre sur un avion caché derrière une colline)
    masked(target, from) {
        this._los ??= new Map();
        const now = performance.now() / 1000;
        const known = this._los.get(target.id);
        if (known && now - known.time < LOS.every) return known.masked;
        const to = target.group.position;
        const length = from.distanceTo(to);
        const steps = Math.ceil(length / LOS.step);
        let masked = false;
        for (let i = 1; i < steps && !masked; i++) {
            const along = i / steps * length;
            if (along < LOS.end || length - along < LOS.end) continue;
            const k = i / steps;
            const x = from.x + (to.x - from.x) * k, y = from.y + (to.y - from.y) * k, z = from.z + (to.z - from.z) * k;
            masked = y < this.terrain.heightAt(x, z) + LOS.clearance;
        }
        if (this._los.size > 64) this._los.clear();
        this._los.set(target.id, { time: now, masked });
        return masked;
    }

    // Tir d'un missile air-air sur l'avion verrouillé
    fireAA(aircraft, velocity, ownId, ownName) {
        if (!this.locked || !this.lockId) return this._message('Pas de verrouillage : gardez un avion dans le cercle');
        if (this.aaReload > 0) return false;
        const from = this._launchPoint('aa', aircraft);
        const data = { from, velocity: velocity.clone(), targetId: this.lockId, missileId: `${ownId}-${++this._aaCount}` };
        this.aaReload = AAM.reload;
        this._launchAA({ ...data, ownerId: ownId, ownerName: ownName, own: true });
        this.dispatchEvent(new CustomEvent('aamissile', { detail: data }));
        return true;
    }

    // Salve de leurres (touche ←) ; ownId : notre identifiant ; afterburner : postcombustion (0 -> 1). Missiles air-air
    // qui nous poursuivent : chacun a ses chances de partir sur un leurre (decoyChance ; décidé ici, envoyé aux autres
    // pour qu'ils voient la même chose)
    dropFlares(aircraft, velocity, ownId, { afterburner = 0 } = {}) {
        if (this.flareReload > 0) return null;
        this.flareReload = FLARE.cooldown;
        const position = _a.set(0, -0.8, 4).applyQuaternion(aircraft.quaternion).add(aircraft.position).clone();
        this.flares.burst(position, velocity);
        const decoyed = [];
        _back.set(0, 0, 1).applyQuaternion(aircraft.quaternion);   // vers l'arrière de l'avion
        for (const missile of this.aaInFlight) {
            if (missile.targetId !== ownId || missile.exploded || missile.decoy || !missile.id) continue;
            const distance = missile.position.distanceTo(aircraft.position);
            const aspect = _d.subVectors(missile.position, aircraft.position).normalize().dot(_back);
            if (Math.random() < decoyChance(distance, aspect, afterburner)) decoyed.push(missile.id);
        }
        this._decoy(decoyed, position, velocity);
        const detail = { position, velocity: velocity.clone(), decoyed };
        this.dispatchEvent(new CustomEvent('flares', { detail }));
        return detail;
    }

    // Leurres d'un autre joueur : on les voit, et les missiles leurrés chez lui le sont aussi chez nous
    addRemoteFlares(position, velocity, decoyed) {
        this.flares.burst(position, velocity);
        this._decoy(decoyed, position, velocity);
    }

    _decoy(ids, position, velocity) {
        for (const missile of this.aaInFlight) {
            if (!missile.id || !ids.includes(missile.id) || missile.decoy) continue;
            missile.decoy = { position: position.clone(), velocity: velocity.clone().multiplyScalar(0.6).add(_v.set(0, -20, 0)) };
            if (missile.own) this._message('Votre missile est parti sur un leurre !');
        }
    }

    // Missile air-air tiré par un autre joueur (refait chez nous, sur la même cible)
    addRemoteAA(data, ownerId, ownerName, listener) {
        if (this.aaInFlight.filter((m) => !m.own && !m.exploded).length >= MAX_REMOTE_MISSILES) return;
        const missile = this._launchAA({ ...data, ownerId, ownerName, own: false });
        const distance = listener ? missile.position.distanceTo(listener) : 0;
        this.sounds.whoosh(MathUtils.clamp(80 / Math.max(1, distance), 0, 0.8));
    }

    _launchAA(options) {
        const missile = new AAMissile(this.scene, this._missileMesh, this._glow, options);
        this.aaInFlight.push(missile);
        if (options.own) this.sounds.whoosh(1);
        return missile;
    }

    // Missile tiré par un autre joueur (même trajectoire que chez lui)
    addRemoteMissile(data, ownerId, ownerName, listener) {
        if (this.inFlight.filter((m) => !m.own && !m.exploded).length >= MAX_REMOTE_MISSILES) return;
        const missile = this._launch({ ...data, ownerId, ownerName, own: false });
        const distance = listener ? missile.position.distanceTo(listener) : 0;
        this.sounds.whoosh(MathUtils.clamp(80 / Math.max(1, distance), 0, 0.8));
    }

    _launch(options) {
        const missile = new Missile(this.scene, this._missileMesh, this._glow, options);
        this.inFlight.push(missile);
        // Nos missiles : point d'impact marqué au sol (croix fixe) jusqu'à l'explosion
        if (options.own) {
            missile.marker = this.cross.clone();
            missile.marker.userData.transient = true;   // (objet passager : voir countSceneObjects dans simulator.js)
            missile.marker.position.copy(options.target);
            missile.marker.position.y += 0.3;
            missile.marker.visible = true;
            this.group.add(missile.marker);
        }
        if (options.own) this.sounds.whoosh(1);
        return missile;
    }

    _spawnBullet(origin, velocity, own) {
        const bullet = this._bullets[this._nextBullet];
        this._nextBullet = (this._nextBullet + 1) % MAX_BULLETS;
        bullet.alive = true;
        bullet.own = own;
        bullet.age = 0;
        bullet.position.copy(origin);
        bullet.previous.copy(origin);
        bullet.velocity.copy(velocity);
    }

    // Un obus tiré depuis un avion (matrice monde, vitesse) ; décalage dans la rafale (s) pour répartir les obus
    // tirés pendant une même image
    _shoot(matrix, velocity, own, offset) {
        _q.setFromRotationMatrix(_m.extractRotation(matrix));
        _fwd.set(0, 0, -1).applyQuaternion(_q);
        _up.set(0, 1, 0).applyQuaternion(_q);
        _right.set(1, 0, 0).applyQuaternion(_q);
        const elevation = GUN.elevation + (Math.random() - 0.5) * 2 * GUN.dispersion;
        const drift = (Math.random() - 0.5) * 2 * GUN.dispersion;
        _d.copy(_fwd).addScaledVector(_up, elevation).addScaledVector(_right, drift).normalize();
        _v.copy(velocity).addScaledVector(_d, GUN.velocity);
        _a.copy(GUN.muzzle).applyMatrix4(matrix).addScaledVector(_v, offset);
        this._spawnBullet(_a, _v, own);
    }

    // Point où seront nos obus à une distance donnée (pipper du HUD) : position de l'avion, vitesse, pesanteur
    bulletPoint(aircraft, velocity, range, target = new Vector3()) {
        _fwd.set(0, 0, -1).applyQuaternion(aircraft.quaternion);
        _up.set(0, 1, 0).applyQuaternion(aircraft.quaternion);
        _d.copy(_fwd).addScaledVector(_up, GUN.elevation).normalize();
        const t = range / GUN.velocity;
        target.copy(GUN.muzzle).applyQuaternion(aircraft.quaternion).add(aircraft.position)
            .addScaledVector(velocity, t).addScaledVector(_d, GUN.velocity * t);
        target.y -= 0.5 * GRAVITY * t * t;
        return target;
    }

    // Temps de vol d'un obus jusqu'à une distance (s)
    static flightTime(range) {
        return range / GUN.velocity;
    }

    // À chaque image.
    // own : { aircraft, velocity, armed (F-15 en vol), id, name } ; camera ;
    // targets : avions des autres joueurs [{ id, name, type, group }] (coups au but) ;
    // shooters : autres joueurs qui tirent [{ id, matrix, velocity }] (traceurs seulement)
    update(delta, { own, camera, targets = [], shooters = [], cabin = false }) {
        const ground = (x, z) => this.terrain.heightAt(x, z);

        // Notre canon : les tubes se lancent, puis 100 obus par seconde tant que la détente est tenue
        this.switchFlash = Math.max(0, this.switchFlash - delta);
        this.reload = Math.max(0, this.reload - delta);
        this.aaReload = Math.max(0, this.aaReload - delta);
        this.flareReload = Math.max(0, this.flareReload - delta);
        this.flares.update(delta);
        // Missiles air-air en vol vers nous (pas ceux partis sur un leurre)
        let incoming = 0;
        if (own.id) for (const m of this.aaInFlight) if (m.targetId === own.id && !m.exploded && !m.decoy) incoming++;
        this.sounds.rwr(this.threat, this.threatName ?? '', incoming);
        this._updateLock(delta, own, targets);
        this.sounds.seeker(this.selected === 'aa' && own.armed ? (this.locked ? 'lock' : this.lockId ? 'track' : 'search') : 'off', this.lockProgress);
        const wantFire = ((this.trigger && this.selected === 'gun') || this.gunKey) && own.armed && this.ammo > 0 && !this.overheated;
        // Missiles partis : réapparaissent sur leur pylône
        for (let i = this._storeTimers.length - 1; i >= 0; i--) {
            const store = this._storeTimers[i];
            if ((store.time -= delta) <= 0) {
                store.mesh.visible = true;
                this._storeTimers.splice(i, 1);
            }
        }
        this._spin = wantFire ? Math.min(1, this._spin + delta / GUN.spinUp) : 0;
        this.firing = wantFire && this._spin >= 1;
        if (this.trigger && own.armed && this.ammo <= 0 && !this._emptyWarned) {
            this._emptyWarned = true;
            this._message('Canon vide');
        }
        if (!this.trigger) this._emptyWarned = false;
        if (this.firing) {
            own.aircraft.updateMatrixWorld();
            this._roundTimer -= delta;
            while (this._roundTimer <= 0 && this.ammo > 0) {
                this._shoot(own.aircraft.matrixWorld, own.velocity, true, -this._roundTimer);
                if (!UNLIMITED) this.ammo--;
                this._roundTimer += 1 / GUN.rate;
            }
            this.muzzleFlash.position.copy(GUN.muzzle).applyMatrix4(own.aircraft.matrixWorld)
                .add(_d.set(0, 0, -1.5).applyQuaternion(own.aircraft.quaternion));
            this.muzzleFlash.scale.setScalar(1.2 + Math.random() * 1.4);
            this.muzzleFlash.visible = Math.random() > 0.2;
        } else {
            this._roundTimer = 0;
            this.muzzleFlash.visible = false;
        }
        // Chauffe du canon : surchauffe après ~4 s de tir continu, il faut lâcher la détente le temps qu'il refroidisse
        if (this.firing) this.heat = Math.min(1, this.heat + delta / HEAT_TIME);
        else this.heat = Math.max(0, this.heat - COOL_RATE * delta);
        if (this.heat >= 1 && !this.overheated) {
            this.overheated = true;
            this.dispatchEvent(new CustomEvent('overheat'));
        }
        if (this.overheated && this.heat <= COOLED) this.overheated = false;

        // Canons des autres joueurs (traceurs vus de chez nous)
        let remoteLoudness = 0;
        const listener = camera ? _p.setFromMatrixPosition(camera.matrixWorld).clone() : null;
        for (const shooter of shooters) {
            let timer = (this._remoteFire.get(shooter.id) ?? 0) - delta;
            while (timer <= 0) {
                this._shoot(shooter.matrix, shooter.velocity, false, -timer);
                timer += 1 / GUN.rate;
            }
            this._remoteFire.set(shooter.id, timer);
            if (listener) {
                const distance = _a.setFromMatrixPosition(shooter.matrix).distanceTo(listener);
                remoteLoudness = Math.max(remoteLoudness, MathUtils.clamp(60 / Math.max(1, distance), 0, 1));
            }
        }
        for (const id of this._remoteFire.keys()) if (!shooters.some((s) => s.id === id)) this._remoteFire.delete(id);
        this.sounds.update(this.firing ? 1 : 0, remoteLoudness, cabin);

        // Obus : vol, sol, coups au but (nos obus seulement)
        for (const target of targets) {
            target.group.updateMatrixWorld();
            target.inverse = (target.inverse ?? new Matrix4()).copy(target.group.matrixWorld).invert();
        }
        let count = 0;
        const cameraPosition = listener;
        for (const bullet of this._bullets) {
            if (!bullet.alive) continue;
            bullet.age += delta;
            if (bullet.age > GUN.life) { bullet.alive = false; continue; }
            bullet.previous.copy(bullet.position);
            bullet.velocity.y -= GRAVITY * delta;
            bullet.position.addScaledVector(bullet.velocity, delta);
            // Coup au but
            if (bullet.own && this._hitTest(bullet, targets)) { bullet.alive = false; continue; }
            // Sol
            const h = ground(bullet.position.x, bullet.position.z);
            if (bullet.position.y <= h) {
                bullet.alive = false;
                if (bullet.own || Math.random() < 0.5) this.impacts.dust(_a.copy(bullet.position).setY(h));
                continue;
            }
            // Traceur : de la position précédente à l'actuelle (au plus 14 m), épaisseur selon la distance
            const length = Math.min(14, bullet.previous.distanceTo(bullet.position));
            if (length < 0.01) continue;
            const distance = cameraPosition ? bullet.position.distanceTo(cameraPosition) : 100;
            const thickness = MathUtils.clamp(distance * 0.0022, 0.08, 4);
            _d.subVectors(bullet.position, bullet.previous).normalize();
            _q.setFromUnitVectors(_z.set(0, 0, 1), _d);
            _a.copy(bullet.position).addScaledVector(_d, -length / 2);
            _m.compose(_a, _q, _scale.set(thickness, thickness, length));
            this.tracers.setMatrixAt(count++, _m);
        }
        this.tracers.count = count;
        this.tracers.instanceMatrix.needsUpdate = true;
        this.impacts.update(delta);

        // Coups au but regroupés et envoyés au joueur touché
        this._hitTimer -= delta;
        if (this._hitTimer <= 0 && this._pendingHits.size) {
            this._hitTimer = HIT_FLUSH;
            for (const { id, kind, zones, at } of this._pendingHits.values()) this.dispatchEvent(new CustomEvent('hits', { detail: { id, kind, zones, at } }));
            this._pendingHits.clear();
        }
        this.hitMarker = Math.max(0, this.hitMarker - delta);

        // Missiles
        for (let i = this.inFlight.length - 1; i >= 0; i--) {
            const missile = this.inFlight[i];
            if (missile.update(delta, ground)) {
                this.dispatchEvent(new CustomEvent('explosion', { detail: {
                    position: missile.position.clone(), ownerId: missile.ownerId, ownerName: missile.ownerName, own: missile.own,
                } }));
            }
            if (missile.marker && (missile.exploded || missile.done)) {
                this.group.remove(missile.marker);
                missile.marker = null;
            }
            if (missile.marker && cameraPosition) {
                // Marque d'impact : pulse, assez grande pour se voir de loin
                const pulse = 1 + 0.15 * Math.sin(missile.age * 12);
                missile.marker.scale.setScalar(Math.max(8, cameraPosition.distanceTo(missile.target) * 0.03) * pulse);
            }
            if (missile.done) {
                missile.dispose();
                this.inFlight.splice(i, 1);
            }
        }

        // Missiles air-air : cible = avion d'un autre joueur, ou le nôtre (missile d'un autre joueur sur nous)
        for (let i = this.aaInFlight.length - 1; i >= 0; i--) {
            const missile = this.aaInFlight[i];
            let target = null;
            if (missile.decoy) {
                missile.decoy.velocity.y -= 9.81 * delta;
                missile.decoy.position.addScaledVector(missile.decoy.velocity, delta);
                target = missile.decoy;
            } else if (own.id && missile.targetId === own.id) target = own.alive ? { position: own.aircraft.position, velocity: own.velocity } : null;
            else {
                const t = targets.find((x) => x.id === missile.targetId);
                if (t) target = { position: t.group.position, velocity: t.velocity ?? _v.set(0, 0, 0) };
                // Chaleur de la cible vue par l'autodirecteur : sa postcombustion, avec un temps de retard (heatTime)
                if (t) {
                    const ab = t.afterburner ?? 0;
                    missile.heat = missile.heat === undefined ? ab : missile.heat + (ab - missile.heat) * (1 - Math.exp(-delta / AAM.heatTime));
                }
            }
            if (missile.update(delta, ground, target)) {
                // Notre missile : coup au but selon la chaleur de la cible (voir hitChance ; décidé par le tireur, comme
                // les coups au but). Ceux des autres : comme ils le voient arriver
                const hit = missile.miss <= AAM.fuse && !missile.decoy && (!missile.own || Math.random() < hitChance(missile.heat ?? 0));
                // Notre missile explose près de sa cible : éclats -> coups au but envoyés au joueur touché
                if (missile.own && hit && missile.targetId !== own.id) {
                    const count = missile.miss < 5 ? 20 : missile.miss < 9 ? 13 : 8;
                    const zones = this._pending(missile.targetId, 'missile');
                    for (let k = 0; k < count; k++) zones.push(AAM_ZONES[Math.floor(Math.random() * AAM_ZONES.length)]);
                    this.hitMarker = 0.6;
                }
                this.dispatchEvent(new CustomEvent('explosion', { detail: {
                    position: missile.position.clone(), ownerId: missile.ownerId, ownerName: missile.ownerName, own: missile.own,
                    kind: 'aa', hit, targetId: missile.targetId,
                } }));
            }
            if (missile.done) {
                missile.dispose();
                this.aaInFlight.splice(i, 1);
            }
        }

        // Croix rouge : au sol, assez grande pour se voir de loin
        const showCross = this.target && own.armed && this.selected === 'missile';
        this.cross.visible = Boolean(showCross);
        if (showCross) {
            this.cross.position.copy(this.target);
            this.cross.position.y += 0.3;
            const distance = cameraPosition ? cameraPosition.distanceTo(this.target) : 500;
            this.cross.scale.setScalar(Math.max(10, distance * 0.035));
        }
    }

    // Coups au but en attente d'envoi sur ce joueur, par arme (canon, missile) ; at : instant du premier (ms), avec lequel
    // le jeu retrouve l'instant de la cible telle qu'on la voyait (vérification chez elle, HitCheck.js)
    _pending(id, kind) {
        const key = `${id}|${kind}`;
        let entry = this._pendingHits.get(key);
        if (!entry) this._pendingHits.set(key, entry = { id, kind, zones: [], at: performance.now() });
        return entry.zones;
    }

    // Segment parcouru par un obus contre les avions des autres joueurs
    _hitTest(bullet, targets) {
        for (const target of targets) {
            const boxes = HIT_BOXES[target.type] ?? HIT_BOXES.c172;
            _a.copy(bullet.previous).applyMatrix4(target.inverse);
            _b.copy(bullet.position).applyMatrix4(target.inverse);
            // Rejet rapide : segment loin du centre de l'avion
            _d.subVectors(_b, _a);
            const t = MathUtils.clamp(-_a.dot(_d) / Math.max(1e-9, _d.lengthSq()), 0, 1);
            if (_v.copy(_a).addScaledVector(_d, t).length() > HIT_RANGE) continue;
            let best = Infinity, zone = null;
            for (const shape of boxes) {
                const f = segmentBox(_a, _b, shape.box);
                if (f !== null && f < best) {
                    best = f;
                    zone = shape;
                }
            }
            if (!zone) continue;
            const local = _v.copy(_a).lerp(_b, best);
            const code = zone.zone(local);
            const zones = this._pending(target.id, 'canon');
            if (zones.length < 30) zones.push(code);
            this.impacts.spark(local.applyMatrix4(target.group.matrixWorld), 3.5);
            this.hitMarker = 0.35;
            return true;
        }
        return false;
    }

    // Plus de missiles ni d'obus dans le ciel (changement de partie)
    clear() {
        for (const missile of this.inFlight) {
            if (missile.marker) this.group.remove(missile.marker);
            missile.dispose();
        }
        for (const missile of this.aaInFlight) missile.dispose();
        this.aaInFlight.length = 0;
        this.inFlight.length = 0;
        for (const bullet of this._bullets) bullet.alive = false;
        this.tracers.count = 0;
        this._pendingHits.clear();
    }

    get nextImpact() {
        const own = this.inFlight.filter((m) => m.own && !m.exploded);
        return own.length ? Math.min(...own.map((m) => m.timeToImpact)) : null;
    }
}

export { Weapons, GUN, MISSILE, UNLIMITED, MISSILE_RELOAD, AAM, FLARE };
