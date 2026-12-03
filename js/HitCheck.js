// Coups au but vérifiés par le joueur touché (lot 10, point 1, 03/12/2026). Le tireur décide des coups au but sur ce
// qu'il voit (Weapons.js) ; sur des relais publics, n'importe qui pouvait envoyer des coups inventés. Le message de coup
// porte maintenant : l'instant où le tireur voyait sa cible, dans l'horloge de la cible (tampon des avions distants,
// SnapshotBuffer.renderTime), sa propre position, sa vitesse et son orientation. La victime vérifie la géométrie avec sa
// propre trajectoire enregistrée (TrackHistory) et avec ce que le tireur publie de lui-même ; un coup invraisemblable est
// ignoré et compté comme suspect. Cela ne rend pas la triche impossible (pas de serveur sur GitHub Pages : le tricheur
// peut publier une fausse trajectoire), mais il doit alors voler, aux yeux de tous, près de sa cible et pointé sur elle.
// Pur : aucune dépendance au navigateur.

const HISTORY = 6;              // s de trajectoire gardés par la victime
const PAST = 4;                 // s : un coup vu plus loin dans le passé de la victime est refusé (retard d'affichage
                                // 0,2 s, latences, regroupement des coups 0,1 s, gigue : moins d'une seconde en pratique)
const FUTURE = 0.5;             // s : … ou dans son futur (horloges : marge)
// Canon (Weapons.js, GUN) : obus à 1 030 m/s plus la vitesse du tireur, autodétruits à 2,5 s
const GUN_VELOCITY = 1030, GUN_LIFE = 2.5, GUN_RATE = 100;
const GUN_CONE = 30;            // ° : cible dans ce cône autour du nez du tireur (dispersion, avance, ligne de tir)
const GUN_RANGE_MARGIN = 200;   // m
const SHOOTER_GAP = 200;        // m : écart toléré entre la position annoncée par le coup et l'état publié du tireur …
const SHOOTER_GAP_RATE = 0.25;  // … plus 25 % du chemin parcouru entre les deux instants
const FIRING_RECENT = 4;        // s : le tireur doit avoir annoncé qu'il tirait (état f) il y a moins que cela (obus en vol
                                // jusqu'à 2,5 s après la détente lâchée, plus regroupement et latences)
const AAM_RECENT = 60;          // s : missile air-air tiré sur nous il y a moins que cela (portée ~16 km à ~400 m/s)
const AAM_ZONES = 20;           // éclats d'un missile au plus (Weapons.js : 8, 13 ou 20)

// Trajectoire de la victime : instant (ms, horloge de sa page : celle des messages qu'elle envoie) et position
class TrackHistory {
    constructor(seconds = HISTORY) {
        this.seconds = seconds;
        this.points = [];   // [t (ms), x, y, z]
    }

    record(time, p) {
        const last = this.points[this.points.length - 1];
        if (last && time <= last[0]) return;
        this.points.push([time, p.x, p.y, p.z]);
        while (this.points.length > 2 && this.points[0][0] < time - this.seconds * 1000) this.points.shift();
    }

    // Position à l'instant time (ms), interpolée ; null hors de la trajectoire gardée (plus 0,5 s au bout)
    at(time) {
        const s = this.points;
        if (!s.length || time < s[0][0] || time > s[s.length - 1][0] + FUTURE * 1000) return null;
        let i = s.length - 1;
        while (i > 0 && s[i - 1][0] > time) i--;
        if (i === 0 || time >= s[s.length - 1][0]) {
            const p = time >= s[s.length - 1][0] ? s[s.length - 1] : s[0];
            return [p[1], p[2], p[3]];
        }
        const a = s[i - 1], b = s[i], u = (time - a[0]) / (b[0] - a[0]);
        return [a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, a[3] + (b[3] - a[3]) * u];
    }
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
// Nez de l'avion (axe -z du repère three.js) tourné par le quaternion q = [x, y, z, w]
function forward([x, y, z, w]) {
    return [-(2 * (x * z + w * y)), -(2 * (y * z - w * x)), -(1 - 2 * (x * x + y * y))];
}

// Coup de canon reçu. hit : { t (ms, notre horloge : instant où le tireur nous voyait), p, v, q (tireur), sent (ms,
// horloge du tireur : envoi du message) } ; shooter : son dernier état publié { p, v, sent, aircraft } ; track : notre
// trajectoire ; now (ms, notre horloge) ; firingAt (ms, notre horloge : dernier état reçu où il tirait, ou null).
// Rend null si le coup est vraisemblable, sinon la raison du refus
function checkGunHit({ hit, shooter, track, now, firingAt }) {
    if (!shooter || shooter.aircraft !== 'f15') return 'tireur sans canon';
    if (!hit || !Number.isFinite(hit.t) || !Array.isArray(hit.p) || !Array.isArray(hit.v) || !Array.isArray(hit.q)) return 'coup sans géométrie';
    if (hit.t < now - PAST * 1000 || hit.t > now + FUTURE * 1000) return 'instant invraisemblable';
    if (firingAt === null || firingAt === undefined || now - firingAt > FIRING_RECENT * 1000) return 'tireur qui ne tirait pas';
    // Le tireur était là où il le dit : son état publié, avancé jusqu'à l'envoi du coup
    if (Number.isFinite(hit.sent) && Number.isFinite(shooter.sent)) {
        const dt = (hit.sent - shooter.sent) / 1000;
        if (Math.abs(dt) > 3) return 'tireur sans état récent';
        const expected = shooter.p.map((x, i) => x + shooter.v[i] * dt);
        const gap = len(sub(hit.p, expected));
        if (gap > SHOOTER_GAP + SHOOTER_GAP_RATE * len(shooter.v) * Math.abs(dt)) return 'tireur ailleurs que là où il vole';
    }
    const victim = track.at(hit.t);
    if (!victim) return 'instant hors de notre trajectoire';
    const line = sub(victim, hit.p), range = len(line);
    if (range > (GUN_VELOCITY + len(hit.v)) * GUN_LIFE + GUN_RANGE_MARGIN) return 'trop loin pour le canon';
    const nose = forward(hit.q), n = len(nose);
    if (range > 30 && n > 0.5) {
        const cos = (line[0] * nose[0] + line[1] * nose[1] + line[2] * nose[2]) / (range * n);
        if (cos < Math.cos(GUN_CONE * Math.PI / 180)) return 'cible hors de l\'axe du canon';
    }
    return null;
}

// Éclats d'un missile air-air : un missile tiré sur nous par ce joueur il y a moins d'AAM_RECENT s, éclats bornés
function checkMissileHit({ zones, aamAt, now }) {
    if (aamAt === null || aamAt === undefined || now - aamAt > AAM_RECENT * 1000) return 'aucun missile tiré sur nous';
    if (zones > AAM_ZONES) return 'trop d\'éclats';
    return null;
}

// Cadence : au plus GUN_RATE obus au but par seconde et par tireur (canon M61 : 100 coups par seconde)
class HitRate {
    constructor(rate = GUN_RATE) {
        this.rate = rate;
        this._hits = new Map();   // id -> [[t (ms), nombre]]
    }

    allow(id, count, now) {
        const list = (this._hits.get(id) ?? []).filter(([t]) => t > now - 1000);
        const total = list.reduce((a, [, n]) => a + n, 0);
        if (total + count > this.rate) {
            this._hits.set(id, list);
            return false;
        }
        list.push([now, count]);
        this._hits.set(id, list);
        return true;
    }

    forget(id) {
        this._hits.delete(id);
    }
}

export { TrackHistory, checkGunHit, checkMissileHit, HitRate, forward, GUN_RATE };
