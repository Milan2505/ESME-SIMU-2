// Lecture d'un vol enregistré (lot 5) : temps de rejeu, pause, vitesses ×1, ×2, ×4, ×8, saut à un instant ; rend
// l'échantillon interpolé (FlightRecorder.sampleAt). Module pur (testé par tests/replay.test.js) ; simulator.js pose
// l'échantillon sur l'avion, la physique étant figée.
// Pannes (lot 11, étape 3b ; tests/replay-failures.test.js) : failuresAt(t) rend les pannes actives à l'instant rejoué
// d'après les événements 'panne' du carnet (Failures.activeAt), pour les voyants et l'état des systèmes montrés
// seulement ; les lectures des instruments sont celles enregistrées (champs « Lu » de l'échantillon, posés par
// InstrumentReadings.replay). Rien n'est intégré au rejeu : même image à un instant donné quel que soit le chemin
// (saut en avant ou en arrière, ×1 à ×8).
import { sampleAt } from './FlightRecorder.js';
import { activeAt } from './Failures.js';

export const SPEEDS = [ 1, 2, 4, 8 ];

export class Replay {
    constructor(flight, t = 0) {
        this.flight = flight;
        this.speed = 1;
        this.paused = false;
        this.t = 0;
        // (événements des pannes, triés une fois : failuresAt est appelé à chaque image)
        this.failureEvents = (flight.events ?? []).filter((e) => e.kind === 'panne').sort((a, b) => a.t - b.t);
        this.seek(t);
    }

    // Pannes actives à l'instant t (s du vol ; par défaut l'instant rejoué) : Map id -> params
    failuresAt(t = this.t) {
        return activeAt(this.failureEvents, t);
    }

    get duration() { return this.flight.samples[this.flight.samples.length - 1]?.t ?? 0; }
    get ended() { return this.t >= this.duration; }

    seek(t) {
        this.t = Math.min(this.duration, Math.max(0, Number(t) || 0));
        this._last = this.t;
    }
    setSpeed(speed) { if (SPEEDS.includes(speed)) this.speed = speed; }
    play() { if (this.ended) this.seek(0); this.paused = false; }
    pause() { this.paused = true; }
    toggle() { if (this.paused || this.ended) this.play(); else this.pause(); }

    // Avance de dt (s de temps réel) ; rend l'échantillon du moment. À la fin : pause sur le dernier échantillon
    advance(dt) {
        this._last = this.t;
        if (!this.paused) this.t = Math.min(this.duration, this.t + Math.max(0, dt) * this.speed);
        if (this.ended) this.paused = true;
        return sampleAt(this.flight, this.t);
    }

    // Événements franchis depuis l'appel précédent (messages ATC, toucher…), dans l'ordre
    passedEvents() {
        const from = Math.min(this._last, this.t), to = Math.max(this._last, this.t);
        return this.flight.events.filter((e) => e.t > from && e.t <= to);
    }
}
