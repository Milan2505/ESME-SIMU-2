// Pannes programmables (lot 11) : catalogue des pannes de chaque appareil, état de chacune (armée, active, remise en
// état), déclencheurs, événements. Module pur (ni three.js ni DOM), avancé au pas de la physique (1/120 s) par
// simulator.js (systemsTick, avant systems.update) : même instant de déclenchement à toute cadence d'images, rejouable
// au banc Node. Les systèmes lisent `this.failures?.failed(id)` (null au banc et par défaut : aucune panne, aucun calcul
// changé). Plan, décisions et sources : docs/lot-11-pannes.md, docs/lot-11-sources.md.
//
// Déclencheurs (arm) :
// - { kind: 'now' } : panne active tout de suite ;
// - { kind: 'delay', seconds } : après N s de temps de vol (somme des dt > 0 passés à tick, pas le temps de la page) ;
// - { kind: 'altitude', feet, direction: 'above' | 'below' } : hauteur au-dessus du terrain de départ ;
// - { kind: 'speed', knots, direction: 'above' | 'below' } : vitesse indiquée VRAIE (pas celle d'un anémomètre en panne).
//   Altitude et vitesse : un FRANCHISSEMENT, pas un état. La panne part quand la valeur passe du côté demandé du seuil en
//   venant de l'autre côté ; armée déjà du côté demandé, elle attend un aller-retour au travers du seuil ;
// - { kind: 'random', meanMinutes } : délai tiré UNE fois à l'armement, loi exponentielle de moyenne meanMinutes
//   (t = −m·ln(1−u)) : même instant à toute cadence et au rejeu. id 'random' : panne tirée elle aussi à l'armement dans
//   params.pool (vide ou absent : tout le catalogue de l'appareil).
// tick(dt = 0) (choix du départ, crash, rejeu) : rien n'avance, aucun déclenchement.

// Une entrée par panne ; aircraft : appareils qui la proposent ; params : valeurs proposées (la première par défaut).
// Effets et sources de chaque panne : docs/lot-11-pannes.md (tableau « Effets C172 ») et le code des systèmes
const CATALOG = [
    // --- Cessna 172P ---
    { id: 'alternator', aircraft: ['c172'], group: 'electricite', label: { fr: 'Alternateur', en: 'Alternator' },
        source: 'POH 172P p. 3-9, 3-17/3-18 (OCR ManualsLib, scan non relu) ; IFH p. 11-6, AFH p. 18-13 (relu)' },
    { id: 'battery', aircraft: ['c172'], group: 'electricite', label: { fr: 'Batterie', en: 'Battery' },
        source: 'décision (POH 172P muet)' },
    { id: 'vacuum', aircraft: ['c172'], group: 'vide', label: { fr: 'Pompe à dépression', en: 'Vacuum pump' },
        source: 'POH 172P p. 2-6, 7-36 (OCR) ; IFH p. 11-7, PHAK p. 8-21 (relu)' },
    { id: 'magneto', aircraft: ['c172'], group: 'moteur', label: { fr: 'Magnéto', en: 'Magneto' },
        params: { side: ['gauche', 'droite'] }, source: 'POH 172P p. 4-7, 4-13, 3-16 (OCR)' },
    { id: 'engine', aircraft: ['c172'], group: 'moteur', label: { fr: 'Moteur (panne totale)', en: 'Engine (total failure)' },
        source: 'POH 172P p. 3-4 (OCR)' },
    { id: 'enginePartial', aircraft: ['c172'], group: 'moteur', label: { fr: 'Moteur (perte partielle)', en: 'Engine (partial power loss)' },
        params: { level: ['legere', 'forte'] }, source: 'POH 172P p. 3-16 (OCR, description) ; paliers non relus' },
    { id: 'oilPressure', aircraft: ['c172'], group: 'moteur', label: { fr: 'Pression d\'huile', en: 'Oil pressure' },
        source: 'POH 172P fig. 2-3 p. 2-6, p. 3-16/3-17 (OCR)' },
    { id: 'carbIce', aircraft: ['c172'], group: 'moteur', label: { fr: 'Givrage du carburateur', en: 'Carburetor icing' },
        source: 'CarbIcing.js (POH 172P p. 3-16, 7-15 ; CAA SSL 14 p. 8)' },
    { id: 'pitot', aircraft: ['c172'], group: 'instruments', label: { fr: 'Prise Pitot bouchée', en: 'Pitot tube blocked' },
        params: { cause: ['glace', 'insectes'] }, source: 'PHAK p. 8-10/8-11, IFH p. 5-3 (relu)' },
    { id: 'static', aircraft: ['c172'], group: 'instruments', label: { fr: 'Prise statique bouchée', en: 'Static port blocked' },
        source: 'PHAK p. 8-11, IFH p. 5-3, AFH p. 18-14 (relu) ; POH 172P p. 3-8, fig. 5-1 f. 2 p. 5-9 (OCR)' },
    { id: 'instrument', aircraft: ['c172'], group: 'instruments', label: { fr: 'Instrument bloqué', en: 'Stuck instrument' },
        params: { instrument: ['asi', 'alt', 'vsi', 'ai', 'dg', 'tach'] }, source: 'IFH p. 11-7 (relu, identification) ; effet : décision' },
    { id: 'flapsJam', aircraft: ['c172'], group: 'volets', label: { fr: 'Volets bloqués', en: 'Flaps jammed' },
        source: 'AFH p. 18-10/18-11 (relu)' },
    // (flapsSplit, side : côté du volet figé à sa position ; l'autre suit le levier, voir Systems.flapJammedSide)
    { id: 'flapsSplit', aircraft: ['c172'], group: 'volets', label: { fr: 'Volets dissymétriques', en: 'Split flaps' },
        params: { side: ['gauche', 'droite'] }, source: 'AFH p. 18-11 (relu, sens)' },
    { id: 'com1', aircraft: ['c172'], group: 'radio', label: { fr: 'COM 1', en: 'COM 1' }, source: 'IFH p. 11-8 (relu, procédure)' },
    { id: 'com2', aircraft: ['c172'], group: 'radio', label: { fr: 'COM 2', en: 'COM 2' }, source: 'IFH p. 11-8 (relu, procédure)' },
    { id: 'transponder', aircraft: ['c172'], group: 'radio', label: { fr: 'Transpondeur', en: 'Transponder' }, source: 'décision' },
    // --- F-15C (lot 11, étape 2 ; effets : JetSystems.js). Manuel T.O. 1F-15A-1 non public : tout non relu, sauf ce
    //     qui vient de la NASA ---
    // (jetEngine : side = réacteur éteint ; relight : rallumage au JFS permis pendant la panne, sinon seulement une fois
    // la panne remise en état)
    { id: 'jetEngine', aircraft: ['f15'], group: 'moteur', label: { fr: 'Réacteur (extinction)', en: 'Engine flameout' },
        params: { side: ['gauche', 'droite'], relight: [false, true] }, source: 'non relu (T.O. 1F-15A-1 non public)' },
    { id: 'generator', aircraft: ['f15'], group: 'electricite', label: { fr: 'Génératrice', en: 'Generator' },
        params: { side: ['gauche', 'droite'] }, source: 'non relu (T.O. 1F-15A-1 non public)' },
    { id: 'hydraulic', aircraft: ['f15'], group: 'hydraulique', label: { fr: 'Hydraulique', en: 'Hydraulics' },
        params: { circuit: ['pc1', 'pc2', 'utility', 'all'] },
        source: 'NASA TM-4590 p. 4 du PDF, TM-4320 p. 3-4 (relu) ; circuits PC-1 / PC-2 / UTILITY et autorité des gouvernes : non relu' },
    // --- Robinson R44 II (lot 11, étape 2 ; effets : R44Systems.js, autorité du cyclique : HeliModel.js). POH R44 II
    //     (RTR 462, PDF de l'éditeur) relu ; formes, délais et facteurs non relus (docs/lot-11-sources.md, section 3) ---
    { id: 'engine', aircraft: ['r44'], group: 'moteur', label: { fr: 'Moteur (panne totale)', en: 'Engine failure' },
        source: 'POH R44 II p. 3-1, 3-2, 3-10 (relu)' },
    { id: 'governor', aircraft: ['r44'], group: 'moteur', label: { fr: 'Régulateur (emballé)', en: 'Governor malfunction' },
        source: 'POH R44 II p. 3-7, 7-6 (relu) ; forme de la panne (poignée poussée vers la survitesse) : non relu' },
    { id: 'clutch', aircraft: ['r44'], group: 'transmission', label: { fr: 'Embrayage (courroies)', en: 'Clutch (drive belts)' },
        source: 'POH R44 II p. 3-1, 3-9, 7-9 (relu) ; patinage des courroies : non relu' },
    { id: 'hydraulic', aircraft: ['r44'], group: 'hydraulique', label: { fr: 'Hydraulique', en: 'Hydraulics' },
        source: 'POH R44 II p. 3-7 (relu) ; autorité du cyclique et vibration : non relu' },
    { id: 'alternator', aircraft: ['r44'], group: 'electricite', label: { fr: 'Alternateur', en: 'Alternator' },
        source: 'POH R44 II p. 3-10, 7-12 (relu)' },
    { id: 'oilPressure', aircraft: ['r44'], group: 'moteur', label: { fr: 'Pression d\'huile', en: 'Oil pressure' },
        source: 'POH R44 II p. 3-8 (relu) ; délai de serrage : non relu' },
];

const KINDS = ['now', 'delay', 'altitude', 'speed', 'random'];
// Cause de la panne écrite dans ses événements, selon le déclencheur
const CAUSES = { now: 'instructeur', delay: 'delai', altitude: 'altitude', speed: 'vitesse', random: 'aleatoire' };
const EPSILON = 1e-9;   // (temps de vol : somme de pas flottants, instant atteint au pas près)

function catalogFor(aircraft) {
    return CATALOG.filter((entry) => entry.aircraft.includes(aircraft));
}

// Valeurs par défaut des paramètres d'une panne (premier choix de chaque paramètre), complétées par ceux donnés
function withDefaults(entry, params = {}) {
    const out = {};
    for (const [name, values] of Object.entries(entry.params ?? {})) out[name] = values.includes(params[name]) ? params[name] : values[0];
    return out;
}

class Failures {
    constructor({ aircraft = 'c172', random = Math.random } = {}) {
        this.random = random;
        this.reset(aircraft);
    }

    // Nouveau vol (départ) ou autre appareil : aucune panne, aucun déclencheur, temps de vol à zéro, événements oubliés.
    // Les abonnés (onEvent) restent branchés
    reset(aircraft = this.aircraft) {
        this.aircraft = aircraft;
        this.catalog = catalogFor(aircraft);
        this._byId = new Map(this.catalog.map((entry) => [entry.id, entry]));
        this._active = new Map();    // id -> { params, since, cause }
        this._armed = new Map();     // id -> { trigger, params, due, prev }
        this.time = 0;               // temps de vol (s) : somme des dt > 0
        this.events = [];            // tous les événements du vol { t, id, action, cause, params }
        this._lastTruth = null;
        this._tickEvents = null;
        this._replayed = null;       // rejeu : pannes montrées (replayActive), null en vol
        this._listeners ??= new Set();
    }

    // Rejeu (lot 11, étape 3b) : pannes actives montrées à l'instant rejoué (Map id -> params, activeAt des événements du
    // carnet), lues par failed() et params() seulement : voyants et état des systèmes montrés (alternateur, dépression,
    // moteur). Rien n'avance ni n'est émis (tick(0) au rejeu) ; les lectures des instruments viennent du carnet
    // (InstrumentReadings.replay), pas d'ici. null : fin du rejeu, l'état du vol reprend
    replayActive(active) {
        this._replayed = active ?? null;
    }

    has(id) {
        return this._byId.has(id);
    }

    // Arme une panne. Rend false pour une panne que l'appareil ne propose pas ou un déclencheur inconnu
    arm(id, trigger = { kind: 'now' }, params = {}) {
        if (!KINDS.includes(trigger?.kind)) return false;
        if (id === 'random') {
            const pool = (params.pool?.length ? params.pool : this.catalog.map((entry) => entry.id)).filter((p) => this.has(p));
            if (!pool.length) return false;
            id = pool[Math.min(pool.length - 1, Math.floor(this.random() * pool.length))];
            params = {};
        }
        if (!this.has(id)) return false;
        if (trigger.kind === 'now') return this.trigger(id, params, CAUSES.now);
        const entry = { trigger: { ...trigger }, params: withDefaults(this._byId.get(id), params), due: null, prev: null };
        if (trigger.kind === 'delay') entry.due = this.time + Math.max(0, Number(trigger.seconds) || 0);
        else if (trigger.kind === 'random') {
            const mean = Math.max(0, Number(trigger.meanMinutes) || 0) * 60;
            entry.due = this.time - mean * Math.log(1 - this.random());
        } else if (this._lastTruth) entry.prev = this._side(entry, this._lastTruth);
        this._armed.set(id, entry);
        return true;
    }

    // Retire un déclencheur pas encore parti
    disarm(id) {
        return this._armed.delete(id);
    }

    // Panne active tout de suite (remplace un déclencheur de la même panne)
    trigger(id, params = {}, cause = CAUSES.now) {
        if (!this.has(id)) return false;
        this._armed.delete(id);
        if (this._active.has(id)) return true;
        const full = withDefaults(this._byId.get(id), params);
        this._active.set(id, { params: full, since: this.time, cause });
        this._emit({ t: this.time, id, action: 'debut', cause, params: full });
        return true;
    }

    // Remise en état d'une panne active
    repair(id, cause = 'reparation') {
        const active = this._active.get(id);
        if (!active) return false;
        this._active.delete(id);
        this._emit({ t: this.time, id, action: 'fin', cause, params: active.params });
        return true;
    }

    // Tout remis en état, déclencheurs retirés (fin de leçon, bouton « Tout remettre en état »)
    repairAll(cause = 'reparation') {
        this._armed.clear();
        for (const id of [...this._active.keys()]) this.repair(id, cause);
    }

    failed(id) {
        return this._replayed ? this._replayed.has(id) : this._active.has(id);
    }

    params(id) {
        if (this._replayed) return this._replayed.get(id) ?? null;
        return this._active.get(id)?.params ?? null;
    }

    // Durée (s de vol) depuis le début de la panne, 0 si elle n'est pas active
    since(id) {
        const active = this._active.get(id);
        return active ? this.time - active.since : 0;
    }

    get active() {
        return [...this._active].map(([id, a]) => ({ id, params: a.params, since: a.since, cause: a.cause }));
    }

    get armed() {
        // (due : instant de vol prévu, déclencheurs « délai » et « aléatoire » ; null sinon)
        return [...this._armed].map(([id, a]) => ({ id, trigger: a.trigger, params: a.params, due: a.due }));
    }

    // Abonnement aux événements (carnet, messages, leçon) ; rend la fonction de désabonnement
    onEvent(fn) {
        this._listeners.add(fn);
        return () => this._listeners.delete(fn);
    }

    // Un pas : dt (s de vol, 0 hors physique) ; truth : { heightFt, iasKt, onGround } (valeurs vraies). Rend les
    // événements de ce pas
    tick(dt, truth = null) {
        if (!(dt > 0)) return [];
        this.time += dt;
        this._tickEvents = [];
        for (const [id, entry] of [...this._armed]) {
            const kind = entry.trigger.kind;
            if (kind === 'delay' || kind === 'random') {
                if (this.time >= entry.due - EPSILON) this.trigger(id, entry.params, CAUSES[kind]);
            } else if (truth) {
                const side = this._side(entry, truth);
                if (entry.prev && side !== entry.prev && side === entry.trigger.direction) this.trigger(id, entry.params, CAUSES[kind]);
                else entry.prev = side;
            }
        }
        if (truth) this._lastTruth = truth;
        const events = this._tickEvents;
        this._tickEvents = null;
        return events;
    }

    // Côté du seuil où se trouve la valeur (égalité : côté précédent)
    _side(entry, truth) {
        const t = entry.trigger;
        const value = t.kind === 'altitude' ? truth.heightFt : truth.iasKt;
        const threshold = t.kind === 'altitude' ? t.feet : t.knots;
        if (!Number.isFinite(value)) return entry.prev;
        return value > threshold ? 'above' : value < threshold ? 'below' : entry.prev;
    }

    _emit(event) {
        this.events.push(event);
        this._tickEvents?.push(event);
        for (const fn of this._listeners) fn(event);
    }
}

// Rejeu : pannes actives à l'instant t (s de vol) d'après les événements enregistrés -> Map id -> params
// (événements du module, ou ceux du carnet : seuls ceux qui ont une action 'debut' / 'fin' comptent ; kind 'panne' au
// carnet, les gestes 'reaction' et les autres sont ignorés)
function activeAt(events, t) {
    const active = new Map();
    for (const event of [...events].sort((a, b) => a.t - b.t)) {
        if (event.t > t) break;
        if (event.kind !== undefined && event.kind !== 'panne') continue;
        if (event.action === 'debut') active.set(event.id, event.params ?? {});
        else if (event.action === 'fin') active.delete(event.id);
    }
    return active;
}

// Panne moteur des leçons du lot 6 (outils failEngine / restoreEngine d'Initiation.js, c.engineFailed) : la panne totale
// « engine » du module (lot 11, étape 1b ; avant : drapeau lessonEngineFailed de js/sim/Lessons.js appliqué dans
// simulator.js, updateAutopilot). Même effet, appliqué par Systems.update : moteur arrêté, démarreur sans effet tant que
// la panne dure. Dépendances setEngineFailure(on) et engineFailed() d'Initiation, données par simulator.js.
// Panne voulue par la leçon, gardée jusqu'à la fin de la leçon comme le drapeau d'avant : une remise au départ pendant la
// leçon (touche R, après un crash : simulator.js, startFailures -> Failures.reset, nouveau vol sans panne) la repose
// (restoreLessonFailure, appelé par startFailures) ; sans elle, l'étape « Panne moteur ! » des leçons panne-decollage et
// panne-campagne, qui attend c.engineFailed, ne finissait plus (relevé le 10/12/2026 dans la vraie page,
// tests/e2e/pannes.spec.js). forgetLessonFailure : début et fin de leçon (js/sim/Lessons.js)
// Lot 11, étape 4 : toute panne voulue par une leçon (leçon « Pannes », js/lessons/pannes.js : outils fail / repair
// d'Initiation.js -> setFailure(id, on, params)) est gardée et reposée de même ; une panne qui finit autrement que par la
// leçon (Pitot dégagé par la réchauffe, remise en état) n'est plus voulue : elle n'est pas reposée
function lessonEngineFailure(failures) {
    const wanted = new Map();   // id -> params des pannes voulues par la leçon en cours
    failures.onEvent((event) => { if (event.action === 'fin') wanted.delete(event.id); });
    const setFailure = (id, on, params = {}) => {
        if (on) {
            wanted.set(id, params);
            failures.trigger(id, params, 'lecon');
        } else {
            wanted.delete(id);
            failures.repair(id, 'lecon');
        }
    };
    return {
        setEngineFailure: (on) => setFailure('engine', Boolean(on)),
        setFailure,
        engineFailed: () => failures.failed('engine'),
        restoreLessonFailure: () => {
            for (const [id, params] of [...wanted]) if (!failures.failed(id)) failures.trigger(id, params, 'lecon');
        },
        forgetLessonFailure: () => { wanted.clear(); },
    };
}

export { CATALOG, catalogFor, Failures, activeAt, lessonEngineFailure };
