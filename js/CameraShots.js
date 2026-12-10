// Caméras extérieures (lot 16, 10/12/2026) : où se placent la caméra « tour », le spectateur au seuil, la caméra fixe,
// la caméra qui suit un autre joueur, et les plans du rejeu cinématique. Module pur (positions et choix seulement) :
// js/sim/Camera.js pose la caméra, js/sim/CameraControls.js change de caméra (touche F2, tablette, périphériques).
// Testé par tests/cameras.test.js.
import { Vector3 } from 'three';

// Caméras extérieures, dans l'ordre de la touche F2 (Maj + F2 : sens inverse). Puis un joueur suivi par joueur en ligne
export const EXTERIOR_CAMERAS = ['poursuite', 'tour', 'seuil', 'fixe'];
export const CAMERA_LABELS = {
    poursuite: 'Poursuite',
    tour: 'Tour de contrôle',
    seuil: 'Spectateur au seuil',
    fixe: 'Caméra fixe',
    joueur: 'Joueur suivi',
    cinema: 'Cinéma',
};
// (caméra qui suit un autre joueur : 'joueur:<id du joueur>')
export const playerCamera = (id) => `joueur:${id}`;
export const followedPlayer = (mode) => (typeof mode === 'string' && mode.startsWith('joueur:') ? mode.slice(7) : null);

// Liste des caméras extérieures : les quatre fixes, puis un joueur suivi par joueur en ligne (players : ids)
export function exteriorCameraList(players = []) {
    return [...EXTERIOR_CAMERAS, ...players.map(playerCamera)];
}

// Caméra suivante (step = 1) ou précédente (-1) dans la liste ; caméra inconnue (joueur parti) : poursuite
export function nextCamera(list, current, step = 1) {
    const i = list.indexOf(current);
    if (i < 0) return list[0];
    return list[(i + step + list.length) % list.length];
}

// Nom affiché d'une caméra (joueur suivi : son pseudo)
export function cameraLabel(mode, playerName = null) {
    if (followedPlayer(mode) !== null) return `${CAMERA_LABELS.joueur} : ${playerName ?? '?'}`;
    return CAMERA_LABELS[mode] ?? mode;
}

// Taille d'un appareil pour le cadrage (m) : envergure du C172 (11,0 m), du F-15 (13,05 m), rotor du R44 (10,06 m)
// arrondie ; le cadrage montre FRAME_FACTOR fois cette taille dans la hauteur de l'image (choix du jeu)
export const AIRCRAFT_SIZE = 12;
const FRAME_FACTOR = 4;
export const MIN_FOV = 3;            // degrés : zoom le plus serré (avion à ~1 km du spectateur)
export const ZOOM_LIMITS = [0.25, 4];

// Champ de vision (degrés) d'une caméra posée qui garde l'appareil cadré : appareil à distance (m) ; zoom : molette
// (> 1 : plus large) ; jamais plus large que maxFov (champ normal de la caméra extérieure)
export function trackingFov(distance, maxFov, zoom = 1) {
    const frame = AIRCRAFT_SIZE * FRAME_FACTOR * zoom;
    const fov = 2 * Math.atan(frame / 2 / Math.max(distance, 1)) * 180 / Math.PI;
    return Math.min(maxFov, Math.max(MIN_FOV, fov));
}

// Œil de la tour de contrôle de l'aérodrome field (repère monde) : field.towerView { x, z, y } (y : altitude de l'œil)
// ou { x, z, height } (hauteur de l'œil au-dessus du sol du jeu en ce point : tour hors de la plateforme aplanie, LFMA) ;
// voir Airport.js, Carrier.js, Provence.js ; null si l'aérodrome n'en a pas encore (modèle de la tour pas chargé)
export function towerEye(field, groundAt, out = new Vector3()) {
    const view = field?.towerView;
    if (!view) return null;
    return out.set(view.x, view.y ?? groundAt(view.x, view.z) + view.height, view.z);
}

// Spectateur au seuil : debout à côté du seuil de la piste de field le plus proche de l'appareil (celui qu'il va
// survoler pour atterrir, ou d'où il part), à gauche de la piste vue dans le sens de l'atterrissage, en retrait de la
// bande ; sur un porte-avions : plateforme de l'officier d'appontage (LSO), bâbord arrière, au bord du pont.
// Écarts (m) : choix du jeu, non relus (bande de piste de 150 m de large : OACI Annexe 14, 3.4.3, code 3 ou 4)
export const THRESHOLD_SPOT = {
    runway: { along: -30, lateral: 80, eye: 1.7 },   // 30 m avant le seuil, 80 m de l'axe (hors de la bande)
    carrier: { along: 20, lateral: 16, eye: 1.8 },   // plateforme LSO : 20 m après le seuil, au bord bâbord de la piste
};
export function thresholdEye(field, target, groundAt, out = new Vector3()) {
    const runways = field?.runways ?? [];
    if (!runways.length) return null;
    let best = runways[0], bestDistance = Infinity;
    for (const runway of runways) {
        const d = Math.hypot(target.x - runway.threshold.x, target.z - runway.threshold.z);
        if (d < bestDistance) [best, bestDistance] = [runway, d];
    }
    const spot = field.carrier || field.config?.carrier ? THRESHOLD_SPOT.carrier : THRESHOLD_SPOT.runway;
    const dir = best.direction;
    const leftX = dir.z, leftZ = -dir.x;   // (gauche dans le sens de l'atterrissage)
    const x = best.threshold.x + dir.x * spot.along + leftX * spot.lateral;
    const z = best.threshold.z + dir.z * spot.along + leftZ * spot.lateral;
    return out.set(x, groundAt(x, z) + spot.eye, z);
}

// Caméra de passage (rejeu cinématique) : posée devant l'appareil, sur sa trajectoire, décalée sur le côté et un peu
// plus bas ; l'appareil passe devant elle. Distance devant : ~5 s de vol (60 à 600 m)
export function flybyEye(position, velocity, groundAt, out = new Vector3(), side = 1) {
    const speed = Math.hypot(velocity.x, velocity.z);
    let fx = 0, fz = -1;
    if (speed > 1) { fx = velocity.x / speed; fz = velocity.z / speed; }
    const ahead = Math.min(600, Math.max(60, speed * 5));
    const x = position.x + fx * ahead + fz * 25 * side, z = position.z + fz * ahead - fx * 25 * side;
    const climb = speed > 1 ? velocity.y / speed * ahead : 0;
    const y = Math.max(groundAt(x, z) + 2, position.y + climb - 4);
    return out.set(x, y, z);
}

// Hauteur et position d'une caméra posée gardées au-dessus du sol (m)
export function aboveGround(point, groundAt, clearance = 1.5) {
    point.y = Math.max(point.y, groundAt(point.x, point.z) + clearance);
    return point;
}

// Rejeu cinématique : une suite de plans, chacun tenu SHOT_SECONDS (le passage : jusqu'à ce que l'appareil soit loin
// derrière la caméra). Tour et seuil seulement près d'un aérodrome (NEAR_FIELD m de son centre). Plans de poursuite :
// angle autour de l'appareil (0 : derrière), distance, hauteur angulaire
export const SHOT_SECONDS = 8;
export const NEAR_FIELD = 4000;
export const CINEMA_SHOTS = [
    { kind: 'poursuite', yaw: 0, pitch: 0.12, distance: 18 },
    { kind: 'passage' },
    { kind: 'poursuite', yaw: 2.4, pitch: 0.05, distance: 22 },   // trois quarts avant
    { kind: 'tour' },
    { kind: 'poursuite', yaw: -1.4, pitch: 0.3, distance: 26 },   // de côté, au-dessus
    { kind: 'seuil' },
];

export class CinemaDirector {
    constructor(shots = CINEMA_SHOTS) {
        this.shots = shots;
        this.index = -1;
        this.elapsed = 0;
        this.shot = null;
        this.cuts = 0;        // changements de plan (chacun remet à zéro les historiques temporels du rendu)
    }

    // Plan à montrer : ctx { nearField (aérodrome proche), passed (le passage est fini : appareil loin derrière) } ;
    // rend true quand le plan change (coupe)
    update(delta, ctx = {}) {
        this.elapsed += delta;
        const due = !this.shot || (this.shot.kind === 'passage' ? ctx.passed || this.elapsed > 3 * SHOT_SECONDS : this.elapsed >= SHOT_SECONDS);
        if (!due) return false;
        for (let tries = 0; tries < this.shots.length; tries++) {
            this.index = (this.index + 1) % this.shots.length;
            const shot = this.shots[this.index];
            if ((shot.kind === 'tour' || shot.kind === 'seuil') && !ctx.nearField) continue;
            if (shot.kind === 'tour' && !ctx.hasTower) continue;
            this.shot = shot;
            break;
        }
        this.elapsed = 0;
        this.cuts++;
        return true;
    }

    reset() {
        this.index = -1;
        this.elapsed = 0;
        this.shot = null;
    }
}
