// Tampon des états d'un avion distant (lot 10, 03/12/2026) : l'avion est montré un peu dans le passé (DELAY), entre deux
// états reçus, au lieu d'être prédit en avant du dernier état puis recalé (avant : vitesse × ancienneté, recalage
// exponentiel ; à chaque message en retard ou perdu, l'avion glissait, puis repartait).
// Horloge commune : chaque message porte l'instant d'envoi dans l'horloge de l'expéditeur (Multiplayer._publish, `sent`,
// performance.now() de sa page). L'écart d'horloge est estimé par le plus petit (réception - envoi) observé : décalage
// des horloges plus trajet le plus court ; il remonte lentement (dérive des horloges, route plus longue).
// Entre deux états : courbe de Hermite (positions et vitesses des deux états), orientation par interpolation sphérique.
// Après le dernier état (message perdu, joueur figé) : prédiction par sa vitesse, MAX_EXTRAPOLATION au plus, puis
// l'avion s'arrête.
// Retard adaptatif (03/12/2026, choix de Milan) : le retard d'affichage vise l'intervalle entre deux messages plus la gigue
// de la liaison (95 % des messages de la fenêtre au plus à cet écart du plus court trajet) : l'état suivant est presque
// toujours arrivé quand l'avion en a besoin. Jamais sous DELAY (bonne liaison : comme avant), jamais au-dessus de
// MAX_DELAY ; horloge et retard rejoignent leur cible ensemble, en douceur (SLEW au total : l'avion montré ne va jamais
// plus de 2 % plus vite ou plus lentement que le temps réel). Avant : 0,2 s fixe ; avec 120 ms de gigue, l'état
// suivant manquait ~14 % du temps (prédiction), plus les messages perdus. Pur : aucune dépendance au navigateur ; three.js pour les vecteurs.
import { Quaternion, Vector3 } from 'three';

const DELAY = 0.2;              // s : retard d'affichage le plus court (messages toutes les 0,15 s, MIN_INTERVAL de Multiplayer.js, plus la gigue)
const MAX_DELAY = 0.4;          // s : retard d'affichage le plus long (liaison très irrégulière : prédiction plutôt que retard)
const JITTER_QUANTILE = 0.95;   // part des messages couverte par le retard
const DELAY_MARGIN = 0.01;      // s : marge au-dessus de intervalle + gigue
const MAX_EXTRAPOLATION = 0.5;  // s : prédiction au plus après le dernier état
const MAX_TURN_RATE = 1.5;     // rad/s : taux de virage gardé pour la prédiction au plus (F-15 à 9 g et 150 m/s : 0,6 rad/s)
const MAX_TURN_GAP = 1;         // s : deux derniers états plus espacés : prédiction en ligne droite
const JUMP = 60;                // m : écart de plus entre deux états qui n'est plus un vol (saut)
const SIZE = 16;                // états gardés (~2,4 s)
const OFFSET_WINDOW = 4;        // s : écart d'horloge = le plus petit (réception - envoi) des messages de cette fenêtre
const DEADBAND = 0.015;         // s : écart de l'horloge montrée toléré sans la corriger (gigue du plus court trajet)
// Horloge montrée : elle rejoint l'écart estimé en douceur, au plus 2 % plus vite ou plus lentement que le temps réel
// (un message plus rapide que les autres corrigeait l'écart d'un coup : l'avion sautait de quelques mètres)
const SLEW = 0.02;

const _a = new Vector3(), _b = new Vector3(), _axis = new Vector3(), _turn = new Quaternion();

class SnapshotBuffer {
    constructor({ delay = DELAY, maxDelay = MAX_DELAY, maxExtrapolation = MAX_EXTRAPOLATION } = {}) {
        this.minDelay = delay;
        this.maxDelay = Math.max(delay, maxDelay);
        this.delay = delay;     // s : retard d'affichage en cours (rejoint targetDelay)
        this.targetDelay = delay;
        this.maxExtrapolation = maxExtrapolation;
        this.samples = [];      // { t (s, horloge de l'expéditeur), p, v, q }
        this.offset = null;     // s : réception - envoi, le plus petit de la fenêtre (horloge locale - horloge de l'expéditeur)
        this._delays = [];      // [réception (s), réception - envoi (s)] des messages de la fenêtre
        this.extrapolated = 0;  // s : prédiction en cours au dernier sample() (0 : entre deux états)
        this._shown = null;     // s : écart d'horloge plus retard montrés (rejoint offset + targetDelay, SLEW, au-delà de DEADBAND)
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
        this._updateTarget();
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

    // Retard visé : intervalle entre deux messages (médiane des derniers états gardés) + gigue (JITTER_QUANTILE des écarts
    // au plus court trajet de la fenêtre) + marge, borné à [minDelay, maxDelay]
    _updateTarget() {
        const s = this.samples, d = this._delays;
        if (s.length < 4 || d.length < 8) return;
        const gaps = [];
        for (let i = 1; i < s.length; i++) gaps.push(s[i].t - s[i - 1].t);
        gaps.sort((a, b) => a - b);
        const interval = gaps[Math.floor(gaps.length / 2)];
        const spread = d.map((x) => x[1] - this.offset).sort((a, b) => a - b);
        const jitter = spread[Math.min(spread.length - 1, Math.floor(spread.length * JITTER_QUANTILE))];
        this.targetDelay = Math.min(this.maxDelay, Math.max(this.minDelay, interval + jitter + DELAY_MARGIN));
    }

    // Instant montré (s, horloge de l'expéditeur) à l'instant local now (ms)
    renderTime(now) {
        return (now / 1000) - (this._shown ?? this.offset + this.targetDelay);
    }

    // Horloge montrée avancée jusqu'à now (ms)
    _advance(now) {
        const goal = this.offset + this.targetDelay;
        if (this._shown === null || this._lastNow === null || Math.abs(goal - this._shown) > 1) this._shown = goal;
        else {
            const step = SLEW * Math.max(0, (now - this._lastNow) / 1000);
            const gap = goal - this._shown;
            if (Math.abs(gap) > DEADBAND || this._catching) {
                this._catching = Math.abs(gap) > step;
                this._shown += Math.min(step, Math.max(-step, gap));
            }
        }
        this.delay = this._shown - this.offset;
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
            this._extrapolate(s, ahead, position, quaternion, velocity);
            if (velocity && t - last.t > this.maxExtrapolation) velocity.set(0, 0, 0);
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

    // Prédiction au-delà du dernier état : à taux de virage constant, mesuré sur la rotation de la vitesse entre les deux
    // derniers états (en virage, la ligne droite quitte la trajectoire de (v t)² / 2R : 2,7 m après 0,3 s à 300 m/s sur
    // 1 500 m de rayon, deux messages perdus de suite ; sur l'arc, l'écart vient seulement du changement de virage)
    _extrapolate(s, ahead, position, quaternion, velocity) {
        const last = s[s.length - 1], before = s.length > 1 ? s[s.length - 2] : null;
        const dt = before ? last.t - before.t : 0, speed2 = last.v.lengthSq();
        let rate = 0;
        if (before && dt > 0.02 && dt < MAX_TURN_GAP && speed2 > 1 && before.v.lengthSq() > 1) {
            _axis.crossVectors(before.v, last.v);
            const angle = Math.atan2(_axis.length(), before.v.dot(last.v));
            rate = Math.min(angle / dt, MAX_TURN_RATE);
            if (rate > 1e-4) _axis.normalize();
            else rate = 0;
        }
        if (!rate) {
            position.copy(last.p).addScaledVector(last.v, ahead);
            quaternion.copy(last.q);
            velocity?.copy(last.v);
            return;
        }
        // déplacement sur l'arc : (sin θ / ω) v + ((1 - cos θ) / ω) (n × v)
        const angle = rate * ahead;
        _b.crossVectors(_axis, last.v);
        position.copy(last.p).addScaledVector(last.v, Math.sin(angle) / rate).addScaledVector(_b, (1 - Math.cos(angle)) / rate);
        _turn.setFromAxisAngle(_axis, angle);
        quaternion.copy(last.q).premultiply(_turn);
        velocity?.copy(last.v).applyQuaternion(_turn);
    }

    clear() {
        this.delay = this.targetDelay = this.minDelay;
        this.samples.length = 0;
        this.offset = null;
        this._shown = null;
        this._delays.length = 0;
    }
}

export { SnapshotBuffer, DELAY, MAX_DELAY, MAX_EXTRAPOLATION };
