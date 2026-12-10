// Gyroscopes à dépression du Cessna 172P (lot 11, étape 1b) : toupies de l'horizon artificiel et du conservateur de cap,
// entraînées par l'air de la pompe à dépression (POH 172P p. 7-34, OCR ManualsLib, scan non relu). Module pur (ni
// three.js ni DOM), avancé au pas de la physique (simulator.js, systemsTick) ; lu par la cabine (Cockpit.js) et par le
// cap du KAP 140 (autopilotSensors). Testé par tests/gyros.test.js.
//
// Comportement (IFH FAA-H-8083-15B p. 11-7, fig. 11-8, relu : « As the gyroscopes slow down, they may wander » ; PHAK
// FAA-H-8083-25 p. 8-21, relu : « As they slow, they become more susceptible to deflection from the plane of rotation ») :
// - dépression bonne, toupies à plein régime : attitude et cap vrais, rendus TELS QUELS (aucun calcul : mêmes valeurs au
//   bit près qu'avant le lot 11) ;
// - dépression perdue (panne de la pompe, moteur arrêté) : les toupies ralentissent ; d'abord justes, elles dérivent de
//   plus en plus (précession, sens tiré à la perte de dépression, à graine), puis perdent leur rigidité et suivent
//   l'avion : arrêtées, l'horizon et le cap restent figés sur la case. Avant le lot 11, les gyros étaient figés d'un coup
//   (Cockpit.js) : changement annoncé (docs/lot-11-pannes.md) ;
// - dépression rétablie : les toupies reprennent leur régime, l'horizon se redresse seul (érection) ; le conservateur
//   garde son écart, à recaler au compas par le pilote (bouton HDG du conservateur, Avionics.dgOffset), comme dans
//   l'avion (IFH p. 5-19/5-20, relu : recaler sur le compas).
// Aucune durée ni vitesse de dérive n'est chiffrée par les sources relues (IFH, PHAK, POH) : constantes ci-dessous non
// relues, choisies pour « justes quelques dizaines de secondes, puis dérive croissante » (plan du lot 11).
// Unités : degrés (roulis, assiette, cap), dans le sens des valeurs vraies données (celui de la cabine, Cockpit.js).

const SPIN_DOWN_TAU = 120;   // s : constante de temps du ralentissement sans dépression (non relu)
const SPIN_UP_TIME = 60;     // s : de l'arrêt au plein régime, dépression rétablie (non relu ; IFH p. 5-19, relu : horizon
                             // érigé 2 à 3 min, jusqu'à 5, après la mise en route : érection comprise, voir ERECT_RATE)
const RIGID_SPIN = 0.5;      // régime (part du plein) sous lequel la toupie perd sa rigidité et suit l'avion (non relu)
// Vitesse de dérive (°/s) à mi-chemin du ralentissement, avant le facteur de sens tiré (0,5 à 1) (non relu)
const DRIFT_RATE = { roll: 0.5, pitch: 0.2, heading: 1 };
const ERECT_RATE = 0.5;      // °/s : redressement de l'horizon à plein régime, dépression rétablie (non relu)
const LIMITS = { roll: 90, pitch: 30 };   // écart le plus grand de l'horizon (butées des cardans, non relu)
const AXES = ['roll', 'pitch', 'heading'];

// Écart de cap par le plus court chemin (°, dans [-180 ; 180[)
const headingDelta = (to, from) => ((((to - from) % 360) + 540) % 360) - 180;

class Gyros {
    // spin : régime des toupies au départ (1 : lancées, avion prêt à voler ; 0 : arrêtées, avion éteint au parking)
    constructor({ spin = 1 } = {}) {
        this.reset(spin);
    }

    reset(spin = 1) {
        this.spin = spin;
        this.errors = { roll: 0, pitch: 0, heading: 0 };   // lecture − valeur vraie (°)
        this._vacuum = spin === 1;
        this._last = null;          // valeurs vraies du pas précédent
        this._drift = null;         // sens et force de la dérive de chaque axe, tirés à la perte de dépression
    }

    // Toupies à plein régime, dépression bonne, aucun écart : les lectures sont les valeurs vraies, sans calcul
    get healthy() {
        return this._vacuum && this.spin === 1 && this.errors.roll === 0 && this.errors.pitch === 0 && this.errors.heading === 0;
    }

    // Rigidité (0 -> 1) : 1 la toupie tient sa position dans l'espace, 0 elle suit la case (l'avion)
    get rigidity() {
        return Math.min(1, this.spin / RIGID_SPIN);
    }

    // Lectures de l'horizon (roll, pitch) et du conservateur (heading) pour l'attitude et le cap vrais donnés
    indicate(roll, pitch, heading) {
        if (this.healthy) return { roll, pitch, heading };
        const e = this.errors;
        return { roll: roll + e.roll, pitch: pitch + e.pitch, heading: (((heading + e.heading) % 360) + 360) % 360 };
    }

    // Un pas (s) : vacuum : dépression suffisante (Systems.vacuum) ; roll, pitch, heading : valeurs vraies (°) ; random :
    // tirage (0 -> 1), à graine en mode test et au banc. Rend { roll, pitch, heading, spin } lus par les instruments
    update(dt, { vacuum, roll, pitch, heading, random = Math.random }) {
        if (!(dt > 0)) return { ...this.indicate(roll, pitch, heading), spin: this.spin };
        if (vacuum && this.healthy) {
            // (cas de tous les vols sans panne : rien à calculer)
            this._last = { roll, pitch, heading };
            return { roll, pitch, heading, spin: this.spin };
        }
        if (!vacuum && (this._vacuum || !this._drift)) {
            // Perte de dépression : sens et force de la dérive de chaque axe, tirés une fois
            this._drift = {};
            for (const axis of AXES) this._drift[axis] = (random() < 0.5 ? -1 : 1) * (0.5 + 0.5 * random());
        }
        this._vacuum = Boolean(vacuum);
        const e = this.errors, last = this._last ?? { roll, pitch, heading };
        // Régime : monte linéairement avec la dépression, baisse sans elle
        this.spin = vacuum ? Math.min(1, this.spin + dt / SPIN_UP_TIME) : this.spin * Math.exp(-dt / SPIN_DOWN_TAU);
        // Rigidité perdue : la toupie suit en partie le mouvement de l'avion (écart qui compense ce mouvement)
        const follow = 1 - this.rigidity;
        if (follow > 0) {
            e.roll -= follow * (roll - last.roll);
            e.pitch -= follow * (pitch - last.pitch);
            e.heading -= follow * headingDelta(heading, last.heading);
        }
        if (!vacuum) {
            // Dérive : nulle à plein régime, la plus forte à mi-ralentissement, nulle toupie arrêtée (plus rien ne tourne)
            const wander = (1 - this.spin) * this.rigidity;
            for (const axis of AXES) e[axis] += DRIFT_RATE[axis] * this._drift[axis] * wander * dt;
        } else {
            // Horizon qui se redresse seul (érection), plus vite à plein régime ; le conservateur garde son écart
            const step = ERECT_RATE * this.spin * dt;
            for (const axis of ['roll', 'pitch']) e[axis] = Math.abs(e[axis]) <= step ? 0 : e[axis] - Math.sign(e[axis]) * step;
        }
        e.roll = Math.max(-LIMITS.roll, Math.min(LIMITS.roll, e.roll));
        e.pitch = Math.max(-LIMITS.pitch, Math.min(LIMITS.pitch, e.pitch));
        e.heading = headingDelta(e.heading, 0);
        if (e.heading === 0) e.heading = 0;   // (-0 -> 0 : écart nul exact, lectures rendues telles quelles)
        this._last = { roll, pitch, heading };
        return { ...this.indicate(roll, pitch, heading), spin: this.spin };
    }
}

export { Gyros, SPIN_DOWN_TAU, SPIN_UP_TIME, RIGID_SPIN, DRIFT_RATE, ERECT_RATE };
