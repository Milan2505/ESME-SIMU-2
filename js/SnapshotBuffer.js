// Tampon des états d'un avion distant (lot 10, 03/12/2026) : l'avion est montré un peu dans le passé (DELAY), entre deux
// états reçus, au lieu d'être prédit en avant du dernier état puis recalé (avant : vitesse × ancienneté, recalage
// exponentiel ; à chaque message en retard ou perdu, l'avion glissait, puis repartait).
// Horloge commune : chaque message porte l'instant d'envoi dans l'horloge de l'expéditeur (Multiplayer._publish, `sent`,
// performance.now() de sa page). L'écart d'horloge est estimé par le plus petit (réception - envoi) observé : décalage
// des horloges plus trajet le plus court ; il remonte lentement (dérive des horloges, route plus longue).
// Entre deux états : courbe de Hermite (positions et vitesses des deux états), orientation par interpolation sphérique.
// Après le dernier état (message perdu, joueur figé) : prédiction par sa vitesse, MAX_EXTRAPOLATION au plus, puis
// l'avion s'arrête. Pur : aucune dépendance au navigateur ; three.js pour les vecteurs.
import { Quaternion, Vector3 } from 'three';

const DELAY = 0.2;              // s : retard d'affichage (messages toutes les 0,15 s, MIN_INTERVAL de Multiplayer.js, plus la gigue)
const MAX_EXTRAPOLATION = 0.5;  // s : prédiction au plus après le dernier état
const JUMP = 60;                // m : écart de plus entre deux états qui n'est plus un vol (saut)
const SIZE = 16;                // états gardés (~2,4 s)
const OFFSET_WINDOW = 4;        // s : écart d'horloge = le plus petit (réception - envoi) des messages de cette fenêtre
const DEADBAND = 0.015;         // s : écart de l'horloge montrée toléré sans la corriger (gigue du plus court trajet)
// Horloge montrée : elle rejoint l'écart estimé en douceur, au plus 2 % plus vite ou plus lentement que le temps réel
// (un message plus rapide que les autres corrigeait l'écart d'un coup : l'avion sautait de quelques mètres)
const SLEW = 0.02;

const _a = new Vector3(), _b = new Vector3();

class SnapshotBuffer {
    constructor({ delay = DELAY, maxExtrapolation = MAX_EXTRAPOLATION } = {}) {
        this.delay = delay;
        this.maxExtrapolation = maxExtrapolation;
        this.samples = [];      // { t (s, horloge de l'expéditeur), p, v, q }
        this.offset = null;     // s : réception - envoi, le plus petit de la fenêtre (horloge locale - horloge de l'expéditeur)
        this._delays = [];      // [réception (s), réception - envoi (s)] des messages de la fenêtre
        this.extrapolated = 0;  // s : prédiction en cours au dernier sample() (0 : entre deux états)
        this._shown = null;     // s : écart d'horloge montré (rejoint offset, SLEW, au-delà de DEADBAND)
        this._catching = false;
        this._lastNow = null;
    }

    // État reçu : sent (ms, horloge de l'expéditeur), receivedAt (ms, horloge locale), p, v (tableaux de 3), q (de 4).
    // Un état plus vieux que le dernier (relais qui double ou désordonne) est ignoré. Rend vrai s'il est gardé
    push(sent, receivedAt, p, v, q) {
        if (!Number.isFinite(sent) || !Number.isFinite(receivedAt)) return false;
        const t = sent / 1000;
        const d = (receivedAt - sent) / 1000;
        // (écart trop différent : l'expéditeur a rechargé sa page, son horloge est repartie de zéro)
        if (this.offset === null || Math.abs(d - this.offset) > 5) {
            this.offset = d;
            this._shown = null;
            this.samples.length = 0;
            this._delays.length = 0;
        }
        const at = receivedAt / 1000;
        this._delays.push([at, d]);
        while (this._delays[0][0] < at - OFFSET_WINDOW) this._delays.shift();
        this.offset = Math.min(...this._delays.map((x) => x[1]));
        const last = this.samples[this.samples.length - 1];
        if (last && t <= last.t) return false;
        const sample = { t, p: new Vector3().fromArray(p), v: new Vector3().fromArray(v), q: new Quaternion().fromArray(q) };
        // Saut (remise au départ, touche R, nouveau départ) : plus loin que sa vitesse ne le permet -> pas de courbe d'un
        // point à l'autre, l'avion apparaît au nouvel endroit
        if (last && sample.p.distanceTo(last.p) > JUMP + 2 * Math.max(last.v.length(), sample.v.length()) * (t - last.t)) this.samples.length = 0;
        this.samples.push(sample);
        if (this.samples.length > SIZE) this.samples.shift();
        return true;
    }

    // Instant montré (s, horloge de l'expéditeur) à l'instant local now (ms)
    renderTime(now) {
        return (now / 1000) - (this._shown ?? this.offset) - this.delay;
    }

    // Horloge montrée avancée jusqu'à now (ms)
    _advance(now) {
        if (this._shown === null || this._lastNow === null || Math.abs(this.offset - this._shown) > 1) this._shown = this.offset;
        else {
            const step = SLEW * Math.max(0, (now - this._lastNow) / 1000);
            const gap = this.offset - this._shown;
            if (Math.abs(gap) > DEADBAND || this._catching) {
                this._catching = Math.abs(gap) > step;
                this._shown += Math.min(step, Math.max(-step, gap));
            }
        }
        this._lastNow = now;
    }

    // Position et orientation à montrer à l'instant local now (ms), écrites dans position et quaternion ; velocity
    // (facultatif) : vitesse à cet instant. Rend faux sans aucun état
    sample(now, position, quaternion, velocity = null) {
        const s = this.samples;
        if (!s.length) return false;
        this._advance(now);
        const t = this.renderTime(now);
        // Avant le premier état gardé : le premier
        if (t <= s[0].t) {
            position.copy(s[0].p);
            quaternion.copy(s[0].q);
            velocity?.copy(s[0].v);
            this.extrapolated = 0;
            return true;
        }
        const last = s[s.length - 1];
        if (t >= last.t) {
            const ahead = Math.min(t - last.t, this.maxExtrapolation);
            position.copy(last.p).addScaledVector(last.v, ahead);
            quaternion.copy(last.q);
            velocity?.copy(t - last.t > this.maxExtrapolation ? _a.set(0, 0, 0) : last.v);
            this.extrapolated = t - last.t;
            return true;
        }
        let i = s.length - 2;
        while (i > 0 && s[i].t > t) i--;
        const a = s[i], b = s[i + 1];
        const h = b.t - a.t, u = (t - a.t) / h;
        // Hermite cubique : positions aux deux bouts, tangentes = vitesses × durée de l'intervalle
        const u2 = u * u, u3 = u2 * u;
        const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
        position.copy(a.p).multiplyScalar(h00)
            .addScaledVector(a.v, h10 * h).addScaledVector(b.p, h01).addScaledVector(b.v, h11 * h);
        quaternion.slerpQuaternions(a.q, b.q, u);
        if (velocity) {
            // (dérivée de la courbe)
            const d00 = (6 * u2 - 6 * u) / h, d10 = 3 * u2 - 4 * u + 1, d01 = (-6 * u2 + 6 * u) / h, d11 = 3 * u2 - 2 * u;
            velocity.copy(_a.copy(a.p).multiplyScalar(d00)).addScaledVector(a.v, d10)
                .add(_b.copy(b.p).multiplyScalar(d01)).addScaledVector(b.v, d11);
        }
        this.extrapolated = 0;
        return true;
    }

    clear() {
        this.samples.length = 0;
        this.offset = null;
        this._shown = null;
        this._delays.length = 0;
    }
}

export { SnapshotBuffer, DELAY, MAX_EXTRAPOLATION };
