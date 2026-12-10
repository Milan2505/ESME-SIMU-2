// Diagnostic en temps réel (03/12/2026) : le jeu relève seul toute anomalie, chez chaque joueur, sans touche à presser.
// Chaque détecteur reçoit ce que simulator.js mesure déjà (durée des images, état de la physique au pas fixe, vignette de
// l'image rendue par OutputProbe.js, événements du réseau, du multijoueur, erreurs) et le compare aux seuils
// d'AnomalyThresholds.js (seul fichier des seuils). Une anomalie devient une entrée datée : type, famille, gravité,
// valeurs mesurées, contexte du jeu (fourni par context() : version, appareil, carte, appareil volé, réglages,
// position) ; le même type n'est noté qu'une fois par THRESHOLDS.cooldown (les suivantes sont comptées dans `fois`).
// onAnomaly(entrée) la transmet (journal, indicateur, envoi) ; onSnapshot(entrée) demande un instantané comme F9 pour
// une anomalie grave, au plus un par THRESHOLDS.snapshotEvery.
// Pur : horloge, contexte et rappels fournis (tests/anomalies.test.js) ; aucun accès au navigateur ni à three.js.
import { THRESHOLDS, KINDS } from './AnomalyThresholds.js';

const G = 9.80665;
const MEMORY_SERIES = 16;   // configurations du rendu suivies à la fois par le détecteur de fuite (voir memory)
const round = (x, n = 2) => (Number.isFinite(x) ? Math.round(x * 10 ** n) / 10 ** n : x);

class AnomalyMonitor {
    constructor({ now = () => 0, context = () => ({}), onAnomaly = null, onSnapshot = null, thresholds = THRESHOLDS } = {}) {
        this.now = now;               // ms
        this.context = context;
        this.onAnomaly = onAnomaly;
        this.onSnapshot = onSnapshot;
        this.t = thresholds;
        this.entries = [];            // anomalies de la session (THRESHOLDS.maxEntries dernières)
        this.total = 0;               // anomalies notées (sans les répétitions)
        this.enabled = true;
        this._last = new Map();       // clé -> entrée notée en dernier (période de THRESHOLDS.cooldown)
        this._snapshotAt = -Infinity;
        // performance
        this._settleUntil = 0;
        this._fps = [];               // [t (s), i/s] des images jugées
        this._memorySeries = new Map();   // configuration du rendu -> { samples: [temps dans la configuration (s), js (Mo), gpu (Mo)], clock, used }
        this._memory = [];            // mesures de la configuration en cours (série de la dernière mesure)
        this._memoryKey = null;       // configuration de la dernière mesure, et son instant (s)
        this._memoryAt = 0;
        this._churn = [];             // instants (s) des changements de résolution ou de préréglage
        // rendu
        this._frames = [];            // vignettes des dernières images consécutives (3 au plus)
        this._flicker = [];           // dernières images jugées : scintillement vu (booléens)
        // physique
        this._accelTicks = 0;
        this._underTime = 0;
        this._missed = [];            // [t (s), s perdues]
        this._judgedBefore = false;   // image précédente jugée (voir missed)
        // réseau, multijoueur
        this._retries = [];
        this._rejected = [];
        this._jerks = new Map();      // id -> instants (s) des saccades
        this._errorKinds = new Set();
    }

    _seconds() {
        return this.now() / 1000;
    }

    // Anomalie constatée : type (voir KINDS), valeurs mesurées ; key : regroupement (par défaut, le type)
    report(type, values = {}, key = type, gravity = null) {
        if (!this.enabled) return null;
        const t = this._seconds();
        const last = this._last.get(key);
        if (last && t - last.t < this.t.cooldown) {
            last.fois++;
            last.derniere = round(t, 1);
            return null;
        }
        const [famille, kindGravity] = KINDS[type] ?? ['autre', 'alerte'];
        const gravite = gravity ?? kindGravity;
        let context = {};
        try { context = this.context() ?? {}; } catch { /* contexte indisponible : l'anomalie est notée quand même */ }
        const entry = {
            type, famille, gravite, valeurs: values, fois: 1, t: round(t, 1), derniere: round(t, 1),
            le: new Date(Date.now()).toISOString(), contexte: context,
        };
        this._last.set(key, entry);
        this.entries.push(entry);
        if (this.entries.length > this.t.maxEntries) this.entries.shift();
        this.total++;
        this.onAnomaly?.(entry);
        if (gravite === 'grave' && t - this._snapshotAt >= this.t.snapshotEvery) {
            this._snapshotAt = t;
            this.onSnapshot?.(entry);
        }
        return entry;
    }

    // --- Performance ---------------------------------------------------------------------------------------------

    // Changement qui fait légitimement ramer quelques images (étape, départ, résolution, réglages) : images non jugées
    // pendant THRESHOLDS.frame.settle s
    settle() {
        this._settleUntil = this._seconds() + this.t.frame.settle;
        this._fps.length = 0;
    }

    // Durée d'une image (ms) ; judged : vol, page visible, temps non accéléré
    frame(ms, judged) {
        if (!judged || this._seconds() < this._settleUntil) return;
        if (ms > this.t.frame.ms) this.report('image-longue', { ms: round(ms, 1), seuil: this.t.frame.ms });
    }

    // I/s de la dernière seconde (une fois par seconde) ; judged : comme frame
    fps(value, judged) {
        const t = this._seconds();
        if (!judged || t < this._settleUntil || !Number.isFinite(value)) return;
        const f = this.t.fps;
        this._fps.push([t, value]);
        while (this._fps.length && this._fps[0][0] < t - f.window - f.reference) this._fps.shift();
        const recent = this._fps.filter(([at]) => at > t - f.window).map(([, v]) => v);
        const before = this._fps.filter(([at]) => at <= t - f.window).map(([, v]) => v).sort((a, b) => a - b);
        if (recent.length < f.window * 0.8 || before.length < f.reference / 2) return;
        const mean = recent.reduce((a, b) => a + b, 0) / recent.length;
        const median = before[before.length >> 1];
        if (mean < f.ratio * median && mean < f.floor) {
            this.report('chute-ifs', { ifs: round(mean, 1), avant: round(median, 1) });
            this._fps.length = 0;
        }
    }

    longTask(ms, judged = true) {
        if (judged && this._seconds() >= this._settleUntil && ms > this.t.longTask.ms) this.report('tache-longue', { ms: Math.round(ms) });
    }

    // Mémoire (Mo) : js (tas JavaScript utilisé, null si inconnu), gpu (inventaire WebGL) ; toutes les leak.every s.
    // key : configuration du rendu au moment de la mesure (réglages de qualité, taille de l'image rendue : simulator.js).
    // Une fuite se juge à configuration égale : chaque configuration a sa série de mesures, sur son propre temps (celui
    // passé dans cette configuration ; le temps passé dans une autre n'y compte pas). Avant le 10/12/2026, une seule
    // série : l'écart légitime entre deux préréglages (cibles de rendu, cartes d'ombres : +94 à +112 Mo de Moyen à Haut,
    // +285 Mo de Moyen à Ultra, F-15 sur Provence en 1920 × 1080) était pris pour une fuite dès que le préréglage montait
    // dans la fenêtre (rapport v650 : « fuite-memoire-gpu » de 100,5 Mo, préréglage passé par Moyen, Bas, Ultra et
    // Haut). Une fuite à chaque changement de préréglage reste relevée : au retour dans une configuration quittée
    // depuis moins de leak.window s, ses mesures d'avant le départ servent de référence
    memory({ js = null, gpu = null, key = '' } = {}) {
        const t = this._seconds(), l = this.t.leak;
        let series = this._memorySeries.get(key);
        if (!series) {
            // (configurations gardées : les MEMORY_SERIES dernières utilisées ; fenêtre redimensionnée à la main…)
            if (this._memorySeries.size >= MEMORY_SERIES) {
                const oldest = [...this._memorySeries].reduce((a, b) => (b[1].used < a[1].used ? b : a));
                this._memorySeries.delete(oldest[0]);
            }
            series = { samples: [], clock: 0, used: t };
            this._memorySeries.set(key, series);
        }
        if (this._memoryKey === key) series.clock += t - this._memoryAt;
        // (configuration retrouvée : ses mesures d'avant ne servent de référence que si elle a été quittée depuis moins
        // d'une fenêtre ; au-delà, la série repart de zéro : une hausse lente et légitime, décor chargé au fil du vol ou
        // tas JavaScript, ne se compare pas à des mesures d'une demi-heure)
        else if (t - series.used > l.window) { series.samples.length = 0; series.clock = 0; }
        this._memoryKey = key;
        this._memoryAt = t;
        series.used = t;
        const m = this._memory = series.samples, c = series.clock;
        m.push([c, js, gpu]);
        // (gardée : la dernière mesure d'avant la fenêtre, pour qu'elle soit couverte en entier)
        while (m.length > 2 && m[1][0] <= c - l.window) m.shift();
        if (c - m[0][0] < l.window) return;
        const n = m.length, q = Math.max(1, Math.floor(n / 4));
        for (const [index, kind, limit] of [[1, 'fuite-memoire-js', l.js], [2, 'fuite-memoire-gpu', l.gpu]]) {
            const head = m.slice(0, q).map((s) => s[index]), tail = m.slice(n - q).map((s) => s[index]);
            if (![...head, ...tail].every(Number.isFinite)) continue;
            const ceiling = Math.max(...head), floor = Math.min(...tail);
            if (floor - ceiling > limit) {
                this.report(kind, { debut: round(ceiling, 1), fin: round(floor, 1), hausse: round(floor - ceiling, 1), secondes: round(c - m[0][0], 0) });
                m.length = 0;
                return;
            }
        }
    }

    // Autre appareil, autre départ : mémoire de référence oubliée (un F-15 pèse plus qu'un Cessna : pas une fuite), pour
    // toutes les configurations
    resetMemory() {
        this._memorySeries.clear();
        this._memory = [];
        this._memoryKey = null;
    }

    // Changement de résolution ou de préréglage (kind : 'resolution' | 'preset')
    churn(kind) {
        const t = this._seconds(), c = this.t.churn;
        this._churn.push(t);
        while (this._churn[0] < t - c.window) this._churn.shift();
        if (this._churn.length > c.count) {
            this.report('resolution-rafale', { changements: this._churn.length, secondes: c.window, dernier: kind });
            this._churn.length = 0;
        }
    }

    // --- Rendu ---------------------------------------------------------------------------------------------------

    contextLost(detail = '') {
        this.report('contexte-perdu', { detail: String(detail).slice(0, 120) });
    }

    webglError(code) {
        if (code) this.report('erreur-webgl', { code }, `erreur-webgl-${code}`);
    }

    // Vignette d'une image (OutputProbe) : luma (luminance moyenne par case), nan et aberrant (cases touchées) ; index :
    // numéro de l'image (consécutives ou non) ; turn : rotation de la caméra depuis l'image précédente (°) ; judged :
    // scintillement jugé (vol ou menu, caméra sans saut)
    output({ luma, nan = 0, aberrant = 0, peak = 0, cells = [], index, turn = 0, judged = true }) {
        const o = this.t.output;
        if (nan >= o.nanCells) this.report('sortie-nan', { cases: nan, total: luma.length, ou: cells });
        else if (aberrant > 0) this.report('sortie-aberrante', { cases: aberrant, max: round(peak, 0), ou: cells });
        const f = this._frames;
        if (!judged || f.length && f[f.length - 1].index !== index - 1) f.length = 0;
        if (!judged) return;
        f.push({ index, luma, turn });
        if (f.length > 3) f.shift();
        if (f.length < 3) return;
        const fl = this.t.flicker;
        const [a, b, c] = f;
        if (b.turn > fl.turn || c.turn > fl.turn) return;
        let mean = 0, diff = 0, n = 0;
        for (let i = 0; i < b.luma.length; i++) {
            const x = b.luma[i], y = a.luma[i], z = c.luma[i];
            if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
            mean += x;
            diff += Math.abs(2 * x - y - z) / 2;
            n++;
        }
        if (!n) return;
        mean /= n;
        diff /= n;
        if (mean < fl.minLuma) return;
        const score = diff / mean;
        this._flicker.push(score > fl.score);
        if (this._flicker.length > fl.frames) this._flicker.shift();
        this.lastFlickerScore = score;
        const seen = this._flicker.filter(Boolean).length;
        if (this._flicker.length >= fl.frames && seen > fl.share * fl.frames) {
            this.report('scintillement', { images: seen, sur: this._flicker.length, ecart: round(score, 3), seuil: fl.score });
            this._flicker.length = 0;
        }
    }

    // Historique des nuages volumiques remis à zéro (Graphics) ; expected : changement de vue, de réglage, saut de caméra
    cloudReset(expected, reason = null) {
        if (!expected) this.report('nuages-remis-a-zero', { raison: reason });
    }

    // --- Physique et vol (un pas) ----------------------------------------------------------------------------------
    // s : { dt, aircraft, before: {p, v}, p, v (tableaux de 3), load, ground (hauteur du sol sous l'avion, m), crashed,
    // onGround }
    physics(s) {
        if (s.crashed) {
            this._accelTicks = 0;
            this._underTime = 0;
            return;
        }
        const ph = this.t.physics;
        const values = [...s.p, ...s.v, s.load];
        if (!values.every(Number.isFinite)) {
            this.report('physique-nan', { p: s.p.map((x) => round(x, 1)), v: s.v.map((x) => round(x, 1)), load: s.load, avion: s.aircraft });
            return;
        }
        const speed = Math.hypot(...s.v);
        const maxSpeed = ph.speed[s.aircraft] ?? ph.speed.autre;
        if (speed > maxSpeed) this.report('vitesse-impossible', { ms: round(speed, 1), max: maxSpeed, avion: s.aircraft });
        const maxLoad = ph.load[s.aircraft] ?? ph.load.autre;
        if (Math.abs(s.load) > maxLoad) this.report('charge-impossible', { g: round(s.load, 1), max: maxLoad, avion: s.aircraft });
        if (s.before && s.dt > 0) {
            const dv = Math.hypot(s.v[0] - s.before.v[0], s.v[1] - s.before.v[1], s.v[2] - s.before.v[2]);
            const g = dv / s.dt / G;
            this._accelTicks = g > ph.accel && !s.onGround ? this._accelTicks + 1 : 0;
            if (this._accelTicks >= ph.accelTicks) this.report('acceleration-impossible', { g: round(g, 1), max: ph.accel, avion: s.aircraft });
            const moved = Math.hypot(s.p[0] - s.before.p[0], s.p[1] - s.before.p[1], s.p[2] - s.before.p[2]);
            const allowed = Math.max(speed, Math.hypot(...s.before.v)) * s.dt + ph.teleport;
            if (moved > allowed) this.report('teleportation', { m: round(moved, 1), permis: round(allowed, 1), avion: s.aircraft });
        }
        if (Number.isFinite(s.ground) && s.p[1] < s.ground - ph.underGround) {
            this._underTime += s.dt;
            if (this._underTime >= ph.underTime) {
                this.report('sous-le-sol', { m: round(s.ground - s.p[1], 1), sol: round(s.ground, 1), avion: s.aircraft });
                this._underTime = 0;
            }
        } else this._underTime = 0;
    }

    // Temps perdu par la physique dans une image (image de plus de 0,1 s : PlaneControls n'en simule que 0,1 s), appelée à
    // chaque image ; judged : image jugée (vol, page visible, temps réel, pas de rejeu). La première image jugée après une
    // image qui ne l'était pas (réapparition après un crash, départ, fin du rejeu, retour au temps réel) ou après
    // transition() n'est pas comptée : son temps est celui écoulé depuis l'image d'avant, hors du vol jugé (image de
    // l'écran du crash, remise au départ, page cachée sans aucune image). Sa propre durée l'est, à l'image suivante.
    // Rapport v590 (05/12/2026) : 3,9 s « perdues » à la première image après une réapparition, page cachée pendant
    // l'écran du crash (tests/anomalies.test.js, tests/e2e/anomalies.spec.js)
    missed(seconds, judged = true) {
        const transition = !this._judgedBefore;
        this._judgedBefore = judged;
        if (!judged || transition || !(seconds > 0)) return;
        const t = this._seconds(), m = this.t.physics.missed;
        this._missed.push([t, seconds]);
        while (this._missed[0][0] < t - m.window) this._missed.shift();
        const lost = this._missed.reduce((a, [, s]) => a + s, 0);
        if (lost > m.seconds) {
            this.report('pas-manques', { perdues: round(lost, 2), secondes: m.window });
            this._missed.length = 0;
        }
    }

    // Page cachée ou de nouveau visible (visibilitychange) : plus aucune image tant qu'elle est cachée, la première image
    // visible porte tout ce temps ; elle n'est pas comptée (voir missed)
    transition() {
        this._judgedBefore = false;
    }

    // --- Chargement et réseau --------------------------------------------------------------------------------------
    // Événements de Net.js : 'reseau-echec', 'reseau-essai', 'reseau-fini' ({ url, ms, status… })
    net(type, d = {}) {
        const n = this.t.net;
        // (préchargement en arrière-plan raté : info ; alerte seulement si le fichier est attendu, voir Net.js setBackground)
        if (type === 'reseau-echec') {
            const kind = d.background ? 'fichier-echec-fond' : 'fichier-echec';
            this.report(kind, { url: d.url, status: d.status, ms: d.ms, essais: d.attempts }, `${kind}-${d.url}`);
        } else if (type === 'reseau-fini' && d.ms > n.slowMs) this.report('fichier-lent', { url: d.url, ms: d.ms }, `fichier-lent-${d.url}`);
        else if (type === 'reseau-essai') {
            const t = this._seconds();
            this._retries.push(t);
            while (this._retries[0] < t - n.retries.window) this._retries.shift();
            if (this._retries.length > n.retries.count) {
                this.report('essais-rafale', { essais: this._retries.length, secondes: n.retries.window, dernier: d.url });
                this._retries.length = 0;
            }
        }
    }

    // Service d'un CDN (arbres, voix) injoignable ; gravity : gravité décidée par le service (voix : 'info' quand le réseau
    // est seul en cause et que la voix de l'ordinateur prend le relais, voir RadioVoices.voiceFailureGravity), sinon
    // celle de KINDS
    cdn(name, detail = '', gravity = null) {
        this.report('cdn-indisponible', { service: name, detail: String(detail).slice(0, 120) }, `cdn-${name}`,
            gravity === 'info' || gravity === 'alerte' || gravity === 'grave' ? gravity : null);
    }

    // --- Multijoueur -------------------------------------------------------------------------------------------------

    // count messages ou coups refusés depuis l'appel précédent
    rejected(count, reason = '') {
        if (!(count > 0)) return;
        const t = this._seconds(), r = this.t.multi.rejected;
        for (let i = 0; i < count; i++) this._rejected.push(t);
        while (this._rejected[0] < t - r.window) this._rejected.shift();
        if (this._rejected.length > r.count) {
            this.report('messages-rejetes', { messages: this._rejected.length, secondes: r.window, raison: String(reason).slice(0, 80) });
            this._rejected.length = 0;
        }
    }

    // Avion distant montré : step (m parcourus depuis l'image précédente), speed (m/s), dt (s)
    remoteStep(id, step, speed, dt) {
        const j = this.t.multi.jerk;
        if (!(dt > 0) || !Number.isFinite(step) || step <= j.factor * speed * dt + j.margin) return;
        const t = this._seconds();
        const list = this._jerks.get(id) ?? [];
        list.push(t);
        while (list[0] < t - j.window) list.shift();
        this._jerks.set(id, list);
        if (list.length > j.count) {
            this.report('saccade-distant', { saccades: list.length, secondes: j.window, dernierPas: round(step, 1) });
            list.length = 0;
        }
    }

    // États reçus d'un joueur pendant seconds s
    remoteRate(id, messages, seconds) {
        const r = this.t.multi.rate;
        if (seconds >= r.window * 0.8 && messages / seconds > r.max) this.report('debit-anormal', { parSeconde: round(messages / seconds, 1), max: r.max });
    }

    forgetRemote(id) {
        this._jerks.delete(id);
    }

    // --- Erreurs JavaScript -----------------------------------------------------------------------------------------
    // kind : 'erreur-js' | 'promesse-rejetee' ; message ; part : partie du jeu
    error(kind, message, part = '') {
        const text = String(message ?? '').slice(0, 200);
        this._errorKinds.add(text);
        this.report(kind, { message: text, partie: part, differentes: this._errorKinds.size }, `${kind}-${text}`,
            this._errorKinds.size > this.t.errors.grave ? 'grave' : null);
    }

    // Résumé par type (panneau P, rapport)
    summary() {
        const byType = {};
        for (const e of this.entries) byType[e.type] = (byType[e.type] ?? 0) + e.fois;
        return { total: this.total, graves: this.entries.filter((e) => e.gravite === 'grave').length, parType: byType };
    }
}

// Service d'un CDN injoignable (arbres : Scenery.js ; voix : RadioVoices.js), signalé à simulator.js par un événement de
// la page (sans dépendance de ces modules au diagnostic ; sans navigateur, rien)
// gravite : facultative (voir AnomalyMonitor.cdn)
function signalCdnFailure(service, detail = '', gravite = null) {
    if (typeof globalThis.dispatchEvent !== 'function' || typeof CustomEvent !== 'function') return;
    globalThis.dispatchEvent(new CustomEvent('esme-cdn-echec', { detail: { service, detail: String(detail?.message ?? detail).slice(0, 160), gravite } }));
}

export { AnomalyMonitor, signalCdnFailure };
