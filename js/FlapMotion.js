// Mouvement des volets vu par les sons (moteur des volets en boucle, clac de fin de course) : pur, testé par
// tests/flap-motion.test.js et tests/e2e/volets-sons.spec.js.
// Les volets n'avancent qu'aux pas fixes de la physique (1/120 s, PlaneControls) ; les sons sont décidés à chaque image.
// Au-dessus de 120 images/s, certaines images n'ont aucun pas (à 144 i/s, une sur six ; à 240 i/s, une sur deux) : jugés
// « arrêtés » dès qu'une image ne les voyait pas bouger, ils jouaient un clac de fin de course et coupaient le moteur
// plusieurs dizaines de fois par seconde pendant toute leur course (bug des sons des volets du F-15, 06/12/2026).
// Le mouvement n'est donc jugé que sur les images qui ont fait au moins un pas (en mouvement, chaque pas déplace les
// volets : 0,25 % de la course au moins) ; une image sans pas garde l'état d'avant. Jeu figé (aucun pas pendant
// FROZEN_SECONDS de temps réel ET FROZEN_FRAMES images de suite) : volets jugés arrêtés. Les deux à la fois : une image sans
// pas dure moins d'un pas (8,3 ms) dans le jeu et n'arrive jamais deux fois de suite sous 240 i/s ; une seule image très
// longue ne fige rien (elle fait des pas).
export const FROZEN_SECONDS = 0.25;
export const FROZEN_FRAMES = 10;

export class FlapMotion {
    constructor() {
        this.last = null;
        this.idle = 0;           // s (temps réel) écoulées sans pas de physique
        this.idleFrames = 0;     // images de suite sans pas de physique
        this.moving = false;
    }

    // flaps : position des volets (0 -> 1) ; ticks : pas de physique faits depuis l'image précédente ; dt : temps réel écoulé
    // depuis l'image précédente (s) ; active : faux quand les volets ne doivent pas être entendus (choix du départ).
    // Rend { moving, stopped } : stopped vrai à l'image où les volets, qui bougeaient, sont jugés arrêtés (clac).
    update(flaps, ticks, dt, active = true) {
        let moving = this.moving;
        if (ticks > 0) {
            this.idle = 0;
            this.idleFrames = 0;
            moving = this.last !== null && Math.abs(flaps - this.last) > 1e-5;
        } else {
            this.idle += Math.max(0, dt);
            this.idleFrames++;
            if (this.idle >= FROZEN_SECONDS && this.idleFrames >= FROZEN_FRAMES) moving = false;
        }
        this.last = flaps;
        if (!active) moving = false;
        const stopped = this.moving && !moving;
        this.moving = moving;
        return { moving, stopped };
    }
}
