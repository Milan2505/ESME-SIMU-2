// Alarmes affichées (bandeaux DÉCROCHAGE, BANK ANGLE, SINK RATE / PULL UP, alarmes de vol du F-15) : quand elles ont le
// droit de s'allumer, et sans scintillement (rapport iPhone du 03/12/2026 : bandeau DÉCROCHAGE au sol à 7 kt, au hangar et
// à l'accueil avec le F-15, qui clignotait à chaque image).
// Règle commune :
//  - jamais hors du vol (accueil, hangar, choix du départ), en rejeu, au sol (roues en appui) : allowed = false, et
//    l'alarme s'éteint aussitôt (pas de reste d'un vol précédent) ;
//  - hystérésis dans le temps : allumée après ON_DELAY s continues au-delà du seuil, éteinte après OFF_DELAY s continues
//    en dessous ; jamais de bascule image par image. Temps de la simulation (delta), pas l'horloge : même alarme à toute
//    cadence d'images.
// Pur (pas de DOM, pas de three.js) : tests/alarm-gate.test.js.

export const ON_DELAY = 0.3;    // s au-delà du seuil avant d'allumer
export const OFF_DELAY = 1;     // s en dessous avant d'éteindre

const KT = 0.514444;            // m/s par nœud

export class AlarmGate {
    constructor({ on = ON_DELAY, off = OFF_DELAY } = {}) {
        this.on = on;
        this.off = off;
        this.active = false;
        this._pending = 0;   // s passées dans l'état contraire à active
    }

    reset() {
        this.active = false;
        this._pending = 0;
    }

    // condition : seuil franchi à cet instant ; allowed : faux hors du vol, au sol, en rejeu (éteinte aussitôt)
    update(delta, condition, allowed = true) {
        if (!allowed) {
            this.reset();
            return false;
        }
        if (Boolean(condition) === this.active) {
            this._pending = 0;
            return this.active;
        }
        this._pending += Math.max(0, delta);
        // (1e-9 : 0,3 s faites de pas de 1/120 s, somme flottante juste en dessous)
        if (this._pending >= (this.active ? this.off : this.on) - 1e-9) {
            this.active = !this.active;
            this._pending = 0;
        }
        return this.active;
    }
}

// Alarme de décrochage par appareil.
//  - minKias : vitesse indiquée sous laquelle aucune alarme : l'incidence calculée y est du bruit (vent sur un avion
//    arrêté : 7 kt donnaient une incidence quelconque), et l'appareil ne vole pas ;
//  - airborneDelay : s en l'air (sans appui des roues) avant que l'alarme puisse compter : pas d'alarme aux rebonds du
//    toucher ni à la rotation (l'appui des roues remet le compte à zéro) ;
//  - banner : bandeau DÉCROCHAGE à l'écran ; tone : seulement la tonalité de l'appareil (F-15 : JetSound).
// C172P : le seuil est celui de l'avertisseur du POH (section 4, p. 4-17 : il retentit 5 à 10 kt avant le décrochage),
// déjà calculé par le modèle (RigidBodyModel.warningAlpha ; modèle simplifié : 4° sous l'incidence de décrochage,
// FlightModel.nearStall) ; marge d'incidence rendue par stallMargin. minKias : 25 kt, sous la vitesse de décrochage la
// plus basse du POH (fig. 5-3 p. 5-12 : 33 KIAS volets 30°, 2 400 lb) moins la marge de l'anémomètre « KIAS
// approximatifs » à ces vitesses (non relu : marge choisie pour le jeu).
// F-15C : pas de bandeau à la Cessna ; tonalité d'incidence (bip haché, JetSound) au-delà de 22° (4° sous l'incidence
// maxi du modèle, F15.js alphaStall 26°). Non relu : le manuel de vol (T.O. 1F-15A-1) donne la tonalité en unités
// d'incidence de la sonde, pas en degrés ; valeur du jeu gardée. minKias 70 (non relu : sous la vitesse d'approche la
// plus lente du chasseur, l'incidence au roulage n'a pas de sens).
// R44 : sans objet (hélicoptère, pas d'alarme de décrochage).
export const STALL_ALARMS = {
    c172: { banner: true, tone: false, minKias: 25, airborneDelay: 1 },
    f15: { banner: false, tone: true, minKias: 70, airborneDelay: 1 },
    r44: null,
};

// Incidence filtrée à basse vitesse : constante de temps du filtre (s) selon la vitesse indiquée. Au-dessus de
// 2 × minKias : FILTER_FAST (rien de visible) ; à minKias : FILTER_SLOW (l'incidence d'un avion lent saute avec chaque
// rafale : bruit, pas un décrochage)
const FILTER_FAST = 0.05;
const FILTER_SLOW = 0.6;

export class StallAlarm {
    constructor(type) {
        this.spec = STALL_ALARMS[type] ?? null;
        this.gate = new AlarmGate();
        this.margin = null;    // marge d'incidence filtrée (rad, > 0 : au-delà du seuil de l'avertisseur)
        this.airborne = 0;     // s en l'air depuis le dernier appui des roues
    }

    get active() {
        return this.gate.active;
    }

    reset() {
        this.gate.reset();
        this.margin = null;
        this.airborne = 0;
    }

    // s : { allowed (en vol, hors rejeu et menus), onGround, crashed, kias, margin (rad : incidence - seuil de
    // l'avertisseur), stalled (aile décrochée : l'avertisseur sonne jusqu'au recollement, 14 CFR 23.207(c)) }
    update(delta, s) {
        const spec = this.spec;
        this.airborne = s.onGround ? 0 : this.airborne + Math.max(0, delta);
        const flying = Boolean(spec) && s.allowed && !s.onGround && !s.crashed && s.kias >= spec.minKias
            && this.airborne >= spec.airborneDelay;
        if (!flying) {
            this.margin = null;
            return this.gate.update(delta, false, false);
        }
        const k = Math.min(1, Math.max(0, (s.kias - spec.minKias) / spec.minKias));
        const tau = FILTER_SLOW + (FILTER_FAST - FILTER_SLOW) * k;
        this.margin = this.margin === null ? s.margin : this.margin + (s.margin - this.margin) * (1 - Math.exp(-Math.max(0, delta) / tau));
        return this.gate.update(delta, this.margin > 0 || Boolean(s.stalled), true);
    }
}

export const kiasOf = (ms) => ms / KT;
