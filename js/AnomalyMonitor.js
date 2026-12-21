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
// Scintillement jugé sur chaque image relue (US-157, 19/12/2026, tests/sonde-scintillement.test.js) : avant US-157, la
// sonde relisait 4 images à la fois et sautait une image chaque fois que sa relecture n'était pas finie à l'image
// suivante. Dans les tests de ce poste (e2e anomalies.spec de 58 check:full, 12 au 19/12/2026), elle relisait 95 à 99 %
// des images : plus courte salve d'alternance alertée de 11 images, comme quand toutes sont relues. Depuis US-157, toutes
// les images sont relues, consécutives : jugées toutes, 11 images aussi, chaque salve alertée avant l'est encore ; une sur
// 2 : 23 images, une sur 3 : 35 (moins sensible qu'avant). Seuils inchangés (AnomalyThresholds.js, flicker). (Au taux de
// mesure-vol, 2 images sur 3 relues, Intel, Bas non plafonné, la sonde d'avant n'alertait qu'à partir de 35 images :
// docs/recherches/US-155-cadence-basse.md)
const FLICKER_EVERY = 1;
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
        this._memory = [];            // [t (s), js (Mo), gpu (Mo)]
        this._churn = [];             // instants (s) des changements de résolution ou de préréglage
        this._change = null;          // dernier changement de réglage, de vue ou d'étape { quoi, detail, t (s) } (gel)
        this._cadence = [];           // cadence (US-155) : secondes jugées des THRESHOLDS.cadence.window dernières s
        this._cadenceStart = 0;       // début de la suite de secondes jugées (s)
        this._cadenceSince = { alerte: 0, grave: 0 };   // instant d'où chaque seuil compte ses plus de window s
        // rendu
        this._frames = [];            // vignettes des dernières images consécutives (3 au plus)
        this._flicker = [];           // dernières images jugées : scintillement vu (booléens)
        // (scintillement jugé sur l'image du milieu de numéro multiple de flickerEvery, voir FLICKER_EVERY ; 1 : chaque
        // image ; référence d'avant US-157 : vraie sonde et vrai moniteur de 3afa912, tests/helpers/us157-avant/)
        this.flickerEvery = FLICKER_EVERY;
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

    // Anomalie constatée : type (voir KINDS), valeurs mesurées ; key : regroupement (par défaut, le type) ; when : image
    // fautive relevée après coup (sonde de l'image, lue par groupes : US-157) { at: { t (ms, horloge de now), contexte },
    // apres (images entre l'image fautive et sa lecture) } : entrée datée et décrite par l'image fautive, pas par la lecture
    report(type, values = {}, key = type, gravity = null, when = null) {
        if (!this.enabled) return null;
        const now = this._seconds();
        const t = Number.isFinite(when?.at?.t) ? when.at.t / 1000 : now;
        const last = this._last.get(key);
        if (last && t - last.t < this.t.cooldown) {
            last.fois++;
            last.derniere = round(t, 1);
            // (durée : la plus longue de la période gardée en plus de la première, US-135 : rapport v767, image de 13 233 ms
            // comptée dans une entrée de 59 ms)
            if (Number.isFinite(values?.ms) && Number.isFinite(last.valeurs?.ms)) last.valeurs.msMax = Math.max(last.valeurs.msMax ?? last.valeurs.ms, values.ms);
            return null;
        }
        const [famille, kindGravity] = KINDS[type] ?? ['autre', 'alerte'];
        const gravite = gravity ?? kindGravity;
        let context = when?.at?.contexte ?? null;
        if (!context) try { context = this.context() ?? {}; } catch { context = {}; /* contexte indisponible : l'anomalie est notée quand même */ }
        const entry = {
            type, famille, gravite, valeurs: values, fois: 1, t: round(t, 1), derniere: round(t, 1),
            le: new Date(Date.now() - (now - t) * 1000).toISOString(), contexte: context,
        };
        if (when?.apres > 0) entry.imagesApres = when.apres;
        this._last.set(key, entry);
        this.entries.push(entry);
        if (this.entries.length > this.t.maxEntries) this.entries.shift();
        this.total++;
        this.onAnomaly?.(entry);
        if (gravite === 'grave' && now - this._snapshotAt >= this.t.snapshotEvery) {
            this._snapshotAt = now;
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

    // Cadence basse qui dure (US-155, seuils THRESHOLDS.cadence validés par Milan le 16/12/2026). Une fois par seconde :
    // fps (i/s de la seconde), phase (étape du jeu) ; judged faux (onglet caché, temps accéléré, rejeu, seconde de plus de
    // 2 s, première seconde après l'écran de chargement) : la mesure repart de zéro, comme après transition() ou un trou de
    // plus de cadence.gap s entre deux mesures. Un changement de résolution ou de préréglage (settle) ne la remet pas à
    // zéro : la résolution automatique en fait un toutes les 5 s quand la cadence est basse, elle la ferait taire.
    // Moyenne des window dernières secondes sous le seuil (alerte, grave ; seuils ramenés à capRatio × cap quand la limite
    // d'images du joueur, cap, est plus basse), plus de window s après le début de la suite ou après la dernière anomalie
    // de ce seuil : anomalie « cadence-basse », la plus grave des deux. Fenêtre tout en vol : alerte ou grave ; une seconde
    // hors vol (étape « info » de cadence.phases) : information. mesures : relevés de la seconde (js : ms de JS par image,
    // appels, triangles : par image, moyennés sur la fenêtre ; resolution, taille, preset, auto, nuages, carte, avion,
    // vue : ceux de la dernière seconde) ; seconds : durée de la seconde mesurée. Rend l'entrée notée, ou null
    cadence(fps, phase, { judged = true, cap = 0, mesures = {}, seconds = 1 } = {}) {
        const c = this.t.cadence, t = this._seconds(), s = this._cadence;
        const valid = judged && Boolean(c.phases[phase]) && Number.isFinite(fps);
        if (!valid || (s.length && t - s[s.length - 1][0] > c.gap)) s.length = 0;
        if (!valid) return null;
        if (!s.length) {
            this._cadenceStart = t - seconds;
            this._cadenceSince.alerte = this._cadenceSince.grave = this._cadenceStart;
        }
        s.push([t, fps, phase, mesures]);
        while (s[0][0] <= t - c.window) s.shift();
        const mean = s.reduce((a, x) => a + x[1], 0) / s.length;
        const limit = cap > 0 ? cap * c.capRatio : Infinity;
        const seuils = { grave: round(Math.min(c.grave, limit), 1), alerte: round(Math.min(c.alerte, limit), 1) };
        const level = ['grave', 'alerte'].find((l) => mean < seuils[l] && t - this._cadenceSince[l] > c.window);
        if (!level) return null;
        this._cadenceSince[level] = t;
        if (level === 'grave') this._cadenceSince.alerte = t;
        const phases = [...new Set(s.map((x) => x[2]))];
        const gravite = phases.every((p) => c.phases[p] === 'jugee') ? level : 'info';
        const average = (k) => {
            const v = s.map((x) => x[3]?.[k]).filter(Number.isFinite);
            return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
        };
        const last = s[s.length - 1][3] ?? {};
        const js = average('js'), appels = average('appels'), triangles = average('triangles');
        const partJs = js === null ? null : round(js * mean / 1000, 2);
        return this.report('cadence-basse', {
            ifs: round(mean, 1), min: round(Math.min(...s.map((x) => x[1])), 1), seuil: seuils[level], limite: cap,
            secondes: Math.round(t - this._cadenceStart), etape: phases.join(' -> '),
            js: js === null ? null : round(js, 1), appels: appels === null ? null : Math.round(appels),
            triangles: triangles === null ? null : Math.round(triangles),
            resolution: last.resolution ?? null, taille: last.taille ?? null, preset: last.preset ?? null, auto: last.auto ?? null, qualite: last.qualite ?? null,
            nuages: last.nuages ?? null, carte: last.carte ?? null, avion: last.avion ?? null, vue: last.vue ?? null,
            partJs, cause: partJs === null ? null : partJs >= c.cpuShare ? 'processeur' : 'carte graphique',
        }, `cadence-basse-${gravite}`, gravite);
    }

    // Gel (US-135, seuils THRESHOLDS.freeze, décision de Milan du 15/12/2026) : image figée de ms (durée de l'image et trou
    // avant elle : enregistreur d'à-coups, écran de chargement et page cachée exclus par l'appelant) ; phase : étape de
    // l'image, before : celle de l'image d'avant. Étape non jugée (chargement, menu, crash, rejeu), ou image qui en sort
    // (réapparition, fin du rejeu) : rien. Gravité : celle de l'étape (la plus douce des deux), grave au-delà de graveMs.
    // Un gel plus long que le plus long de l'entrée en cours est une entrée à lui (journal, instantané, envoi) ; les
    // autres sont comptés dans elle (fois, msMax). details : image, horsImage (ms), parties
    freeze(ms, phase, before = phase, details = {}) {
        const f = this.t.freeze;
        if (!(ms > f.ms) || !f.phases[phase] || !f.phases[before]) return null;
        const gravite = ms > f.graveMs || (f.phases[phase] === 'grave' && f.phases[before] === 'grave') ? 'grave' : 'alerte';
        const t = this._seconds(), start = t - ms / 1000, c = this._change;
        const changement = c && c.t >= start - f.changes ? { quoi: c.quoi, detail: c.detail, secondesAvant: round(Math.max(0, start - c.t), 1) } : null;
        const key = `gel-${gravite}`, last = this._last.get(key);
        if (last && t - last.t < this.t.cooldown && ms > (last.valeurs.msMax ?? last.valeurs.ms)) this._last.delete(key);
        return this.report('gel', { ms: Math.round(ms), seuil: f.ms, ...details, etape: before === phase ? phase : `${before} -> ${phase}`, changement }, key, gravite);
    }

    // Changement de réglage, de vue ou d'étape (quoi : 'reglage' | 'vue' | 'etape') : joint au gel qui le suit (freeze)
    change(quoi, detail = '') {
        this._change = { quoi, detail: String(detail).slice(0, 80), t: this._seconds() };
    }

    longTask(ms, judged = true) {
        if (judged && this._seconds() >= this._settleUntil && ms > this.t.longTask.ms) this.report('tache-longue', { ms: Math.round(ms) });
    }

    // Mémoire (Mo) : js (tas JavaScript utilisé, null si inconnu), gpu (inventaire WebGL) ; toutes les leak.every s
    memory({ js = null, gpu = null } = {}) {
        const t = this._seconds(), l = this.t.leak;
        this._memory.push([t, js, gpu]);
        // (gardée : la dernière mesure d'avant la fenêtre, pour qu'elle soit couverte en entier)
        while (this._memory.length > 2 && this._memory[1][0] <= t - l.window) this._memory.shift();
        if (t - this._memory[0][0] < l.window) return;
        const n = this._memory.length, q = Math.max(1, Math.floor(n / 4));
        for (const [index, kind, limit] of [[1, 'fuite-memoire-js', l.js], [2, 'fuite-memoire-gpu', l.gpu]]) {
            const head = this._memory.slice(0, q).map((s) => s[index]), tail = this._memory.slice(n - q).map((s) => s[index]);
            if (![...head, ...tail].every(Number.isFinite)) continue;
            const ceiling = Math.max(...head), floor = Math.min(...tail);
            if (floor - ceiling > limit) {
                this.report(kind, { debut: round(ceiling, 1), fin: round(floor, 1), hausse: round(floor - ceiling, 1), secondes: round(t - this._memory[0][0], 0) });
                this._memory.length = 0;
                return;
            }
        }
    }

    // Autre appareil, autre départ : mémoire de référence oubliée (un F-15 pèse plus qu'un Cessna : pas une fuite)
    resetMemory() {
        this._memory.length = 0;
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
    // scintillement jugé (vol ou menu, caméra sans saut) ; at, apres : image relevée après coup (voir report)
    output({ luma, nan = 0, aberrant = 0, peak = 0, cells = [], index, turn = 0, judged = true, at = null, apres = 0 }) {
        const o = this.t.output;
        if (nan >= o.nanCells) this.report('sortie-nan', { cases: nan, total: luma.length, ou: cells }, 'sortie-nan', null, at || apres ? { at, apres } : null);
        else if (aberrant > 0) this.report('sortie-aberrante', { cases: aberrant, max: round(peak, 0), ou: cells }, 'sortie-aberrante', null, at || apres ? { at, apres } : null);
        const f = this._frames;
        if (!judged || f.length && f[f.length - 1].index !== index - 1) f.length = 0;
        if (!judged) return;
        f.push({ index, luma, turn });
        if (f.length > 3) f.shift();
        if (f.length < 3) return;
        const fl = this.t.flicker;
        const [a, b, c] = f;
        if (b.turn > fl.turn || c.turn > fl.turn) return;
        if (b.index % this.flickerEvery !== 0) return;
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
            this.report('scintillement', { images: seen, sur: this._flicker.length, ecart: round(score, 3), seuil: fl.score }, 'scintillement', null, at || apres ? { at, apres } : null);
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
        this._cadence.length = 0;   // (cadence, US-155 : le temps caché ou passé dans une boîte confirm() n'est pas jugé)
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

// Message au joueur d'une « cadence-basse » (US-155) en alerte ou grave, au « vous » ; information (hors vol) : null
function cadenceMessage(entry, thresholds = THRESHOLDS) {
    if (entry?.type !== 'cadence-basse' || (entry.gravite !== 'alerte' && entry.gravite !== 'grave')) return null;
    const v = entry.valeurs ?? {};
    const ifs = Number.isInteger(v.ifs) ? String(v.ifs) : Number(v.ifs).toFixed(1).replace('.', ',');
    const conseil = v.preset === 'tresbas' ? 'La qualité graphique est déjà au plus bas : fermez les autres applications ou onglets ouverts.'
        : 'Vous pouvez baisser la qualité graphique dans les Paramètres.';
    const head = `${entry.gravite === 'grave' ? 'Images très saccadées' : 'Images saccadées'} : ${ifs} images par seconde en moyenne depuis plus de ${thresholds.cadence.window} s.`;
    return entry.gravite === 'grave' ? `${head} ${conseil} Le détail est noté dans le panneau P (voyant ⚠).` : `${head} ${conseil}`;
}

// Service d'un CDN injoignable (arbres : Scenery.js ; voix : RadioVoices.js), signalé à simulator.js par un événement de
// la page (sans dépendance de ces modules au diagnostic ; sans navigateur, rien)
// gravite : facultative (voir AnomalyMonitor.cdn)
function signalCdnFailure(service, detail = '', gravite = null) {
    if (typeof globalThis.dispatchEvent !== 'function' || typeof CustomEvent !== 'function') return;
    globalThis.dispatchEvent(new CustomEvent('esme-cdn-echec', { detail: { service, detail: String(detail?.message ?? detail).slice(0, 160), gravite } }));
}

export { AnomalyMonitor, signalCdnFailure, cadenceMessage };
