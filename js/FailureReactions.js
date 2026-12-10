// Réactions du pilote aux pannes programmables (lot 11, étape 3a) : pour chaque panne du catalogue de chaque appareil
// (Failures.js), le premier geste attendu de sa procédure (FailureProcedures.js), relevé sur l'état des systèmes et des
// commandes, et son délai depuis le début de la panne. Module pur (ni DOM ni three.js), testé par
// tests/failure-reactions.test.js. Aucune pénalité : le débriefing (étape 3b) relève le geste et son délai, sans note
// (aucun délai de réaction sourcé) ; seule la leçon « Pannes » note, sur ses propres critères.
//
// GESTURES : une entrée par id du catalogue, pour chaque appareil, sans exception (testé). null = « aucun geste attendu »,
// explicite (rien à actionner, ou geste que le jeu ne peut pas mesurer) : la panne est quand même enregistrée avec son
// heure, le débriefing écrit « aucun geste attendu ».
// Entrée : { gesture (nom court), label: { fr, en }, source, detect(state, memo, params) -> bool }
//   state : état observé à l'instant (observe(), ci-dessous) ; memo : mémoire de la panne ({ start : état au premier
//   relevé après le début, plus ce que le détecteur y garde : passage par OFF, levier le plus sorti…) ; params : ceux de
//   la panne (côté…).
// Un geste déjà en place au premier relevé est rendu avec already = true et son délai (le plus souvent 0).
//
// Seuils du jeu (pas de source : ce qui distingue un geste voulu d'un tremblement de la commande), non relus :
const THROTTLE_STEP = 0.1;      // gaz réduits : au moins 10 % de la course sous la position du début de la panne…
const THROTTLE_IDLE = 0.02;     // … ou au ralenti
const MIXTURE_STEP = 0.05;      // mixture touchée
const COLLECTIVE_STEP = 0.1;    // R44 : collectif baissé d'au moins 10 % de sa course…
const COLLECTIVE_DOWN = 0.05;   // … ou tout en bas
const AILERON_COUNTER = 1 / 3;  // volets dissymétriques : ailerons contrés au-delà du tiers du débattement (plan du lot)
const HALF_NOTCH = 1 / 6 + 1e-9;   // Cessna : demi-cran de volets (crans de 10° sur 30°), levier « sur » une position
const SPLIT_SIDE = 0.01;        // écart des deux volets au-delà duquel le côté le plus sorti est connu
const IAS_GLIDE = 65;           // Cessna, panne moteur : 65 KIAS (POH 172P p. 3-4, OCR) …
const IAS_BAND = 5;             // … à ±5 kt (plan du lot ; tolérance de vitesse non relue)

const s = (fr, en) => ({ fr, en });
const sideIndex = (params) => (params?.side === 'droite' ? 1 : 0);

const GESTURES = {
    c172: {
        // POH p. 3-9 : 1. AVIONICS OFF ; 3-4. MASTER OFF puis ON. Le jeu a deux interrupteurs avionique (AVIONIQUE 1 et 2) :
        // « AVIONICS OFF » = les deux sur OFF. MASTER : les deux côtés OFF à un instant, puis les deux ON
        alternator: {
            gesture: 'avionicsOff', label: s('AVIONICS sur OFF ou MASTER coupé puis remis', 'Avionics OFF or master switch cycled'),
            source: 'POH 172P p. 3-9 (OCR ManualsLib, scan non relu)',
            detect: (st, m) => {
                if (!st.masterBat && !st.masterAlt) m.masterOff = true;
                return (!st.avionics && !st.avionics2) || (m.masterOff === true && st.masterBat && st.masterAlt);
            },
        },
        battery: null,          // POH muet : rien à actionner
        vacuum: null,           // rien à actionner : panneau partiel (IFH p. 11-7)
        magneto: {
            gesture: 'magnetoKey', label: s('Clé quittée de BOTH (L ou R essayées)', 'Ignition switch moved off BOTH'),
            source: 'POH 172P p. 3-16 (OCR ManualsLib, scan non relu)',
            detect: (st) => st.magnetos !== 3,
        },
        engine: {
            gesture: 'glideSpeed', label: s(`Vitesse de plané ${IAS_GLIDE} KIAS (±${IAS_BAND} kt)`, `Glide speed ${IAS_GLIDE} KIAS (±${IAS_BAND} kt)`),
            source: 'POH 172P p. 3-4 (OCR ManualsLib, scan non relu) ; tolérance ±5 kt : non relu',
            detect: (st) => Math.abs(st.iasKt - IAS_GLIDE) <= IAS_BAND,
        },
        // POH p. 3-16 : réchauffe, clé, mixture : le premier des trois
        enginePartial: {
            gesture: 'roughEngine', label: s('Réchauffe carburateur, mixture ou clé des magnétos touchée', 'Carburetor heat, mixture or ignition switch used'),
            source: 'POH 172P p. 3-16 (OCR ManualsLib, scan non relu)',
            detect: (st, m) => st.carbHeat !== m.start.carbHeat || Math.abs(st.mixture - m.start.mixture) >= MIXTURE_STEP
                || st.magnetos !== m.start.magnetos,
        },
        oilPressure: {
            gesture: 'powerReduced', label: s('Gaz réduits', 'Power reduced'),
            source: 'POH 172P p. 3-16/3-17 (OCR ManualsLib, scan non relu)',
            detect: (st, m) => st.throttle <= Math.max(THROTTLE_IDLE, m.start.throttle - THROTTLE_STEP),
        },
        carbIce: {
            gesture: 'carbHeat', label: s('Réchauffe carburateur ON', 'Carburetor heat ON'),
            source: 'POH 172P p. 3-16 (OCR ManualsLib, scan non relu)',
            detect: (st) => st.carbHeat,
        },
        pitot: {
            gesture: 'pitotHeat', label: s('Réchauffe Pitot ON', 'Pitot heat ON'),
            source: 'PHAK FAA-H-8083-25 p. 8-11 (relu)',
            detect: (st) => st.pitotHeat,
        },
        static: {
            gesture: 'altStatic', label: s('Prise statique de secours ON', 'Alternate static source ON'),
            source: 'POH 172P p. 3-8 (OCR ManualsLib, scan non relu)',
            detect: (st) => st.altStatic,
        },
        // Levier ramené sur la position des volets (à un demi-cran près) après avoir été ailleurs : la panne se découvre
        // quand le levier bouge et que les volets ne suivent pas
        flapsJam: {
            gesture: 'flapLeverMatched', label: s('Levier des volets ramené sur la position des volets', 'Flap lever set back to the flaps\' position'),
            source: 'AFH FAA-H-8083-3C p. 18-10 (relu) ; geste relevé : plan du lot, non relu',
            detect: (st, m) => {
                const apart = Math.abs(st.flapLever - st.flaps) > HALF_NOTCH;
                if (apart) m.apart = true;
                return m.apart === true && !apart;
            },
        },
        // Levier ramené d'au moins un demi-cran sous sa position la plus sortie depuis le début de la panne, ou ailerons
        // contrés au-delà du tiers vers l'aile qui a le plus de volet (roulis + = à gauche, comme les commandes du modèle)
        flapsSplit: {
            gesture: 'splitCountered', label: s('Levier des volets ramené vers 0 ou ailerons contrés', 'Flap lever moved toward up or aileron countered'),
            source: 'AFH FAA-H-8083-3C p. 18-11 (relu)',
            detect: (st, m) => {
                m.maxLever = Math.max(m.maxLever ?? st.flapLever, st.flapLever);
                if (st.flapLever <= m.maxLever - HALF_NOTCH) return true;
                const diff = st.flapsSide ? st.flapsSide[0] - st.flapsSide[1] : 0;
                return Math.abs(diff) > SPLIT_SIDE && Math.sign(st.roll) === Math.sign(diff) && Math.abs(st.roll) >= AILERON_COUNTER;
            },
        },
        com1: {
            gesture: 'micCom2', label: s('Micro passé sur COM 2', 'Microphone selector to COM 2'),
            source: 'IFH FAA-H-8083-15B p. 11-8 (relu)',
            detect: (st) => st.mic === 'com2',
        },
        com2: {
            gesture: 'micCom1', label: s('Micro passé sur COM 1', 'Microphone selector to COM 1'),
            source: 'IFH FAA-H-8083-15B p. 11-8 (relu)',
            detect: (st) => st.mic === 'com1',
        },
        transponder: null,      // 7600 / 7700 hors lot : rien à actionner
        instrument: null,       // identifier, se fier aux autres (IFH p. 11-7) : rien à actionner
    },
    // F-15 : tout non relu (T.O. 1F-15A-1 non public). Une seule manette des gaz dans le jeu pour les deux réacteurs :
    // l'arrêt carburant du côté éteint passe par ENG MASTER de ce côté ; un rallumage lancé (ENG CRANK de ce côté) compte
    // aussi
    f15: {
        jetEngine: {
            gesture: 'deadEngineSecured', label: s('ENG MASTER du côté éteint sur OFF, ou rallumage lancé', 'Dead engine\'s ENG MASTER OFF, or relight started'),
            source: 'non relu (T.O. 1F-15A-1 non public) : conseil du jeu',
            detect: (st, m, p) => !st.engineMaster[sideIndex(p)] || st.cranking[sideIndex(p)],
        },
        generator: null,        // l'autre génératrice tient le réseau : rien à actionner
        hydraulic: null,        // rien à actionner dans le jeu
    },
    r44: {
        engine: {
            gesture: 'collectiveDown', label: s('Collectif baissé', 'Collective lowered'),
            source: 'POH R44 II p. 3-2 (relu)',
            detect: (st, m) => st.collective <= Math.max(COLLECTIVE_DOWN, m.start.collective - COLLECTIVE_STEP),
        },
        governor: {
            gesture: 'governorOff', label: s('Régulateur (GOVERNOR) sur OFF', 'Governor OFF'),
            source: 'POH R44 II p. 3-7 (relu)',
            detect: (st) => !st.governor,
        },
        clutch: {
            gesture: 'clutchBreakerPulled', label: s('Disjoncteur CLUTCH tiré', 'CLUTCH circuit breaker pulled'),
            source: 'POH R44 II p. 3-9 (relu)',
            detect: (st) => !st.clutchBreaker,
        },
        hydraulic: null,        // pas d'interrupteur HYD dans le jeu
        // ALT coupé puis remis (relevé au retour sur ON)
        alternator: {
            gesture: 'altCycled', label: s('ALT coupé puis remis', 'ALT switched off then back on'),
            source: 'POH R44 II p. 3-10 (relu)',
            detect: (st, m) => {
                if (!st.alternator) m.altOff = true;
                return m.altOff === true && st.alternator;
            },
        },
        oilPressure: null,      // se poser immédiatement : jugé par le pilote, pas un geste mesurable
    },
};

const NO_GESTURE = s('aucun geste attendu', 'no action expected');

// Geste attendu d'une panne de l'appareil : l'entrée, null (« aucun geste attendu ») ou undefined (panne inconnue)
function gestureFor(aircraft, id) {
    const table = GESTURES[aircraft];
    return table && id in table ? table[id] : undefined;
}

// État observé à l'instant pour les détecteurs, d'après les objets du jeu (lus, jamais écrits) :
// systems (Systems, JetSystems ou R44Systems), model (modèle de vol : gaz, volets, ailerons), avionics (micro de la boîte
// audio), iasKt (vitesse indiquée VRAIE : ce qu'a fait l'avion, pas un anémomètre en panne)
function observe(aircraft, { systems, model = null, avionics = null, iasKt = 0 } = {}) {
    const sw = systems?.switches ?? {};
    if (aircraft === 'f15') {
        return {
            engineMaster: [Boolean(sw.masterL), Boolean(sw.masterR)],
            cranking: [0, 1].map((i) => Boolean(systems?.engines?.[i]?.cranking)),
            throttle: model?.throttle ?? 0, iasKt,
        };
    }
    if (aircraft === 'r44') {
        return {
            governor: Boolean(sw.governor), alternator: Boolean(sw.alternator), clutchBreaker: systems?.clutchBreaker !== false,
            collective: systems?.collective ?? 0, iasKt,
        };
    }
    const levels = model?.aircraft?.flapLevels;
    return {
        avionics: Boolean(sw.avionics), avionics2: Boolean(sw.avionics2), masterBat: Boolean(sw.masterBat), masterAlt: Boolean(sw.masterAlt),
        carbHeat: Boolean(sw.carbHeat), pitotHeat: Boolean(sw.pitotHeat), altStatic: Boolean(sw.altStatic),
        magnetos: systems?.magnetos ?? 3, mixture: systems?.mixture ?? 1, throttle: model?.throttle ?? 0,
        flapLever: levels ? levels[model.flapLevel] / levels[levels.length - 1] : 0, flaps: model?.flaps ?? 0,
        flapsSide: model?.flapsSide ? [model.flapsSide[0], model.flapsSide[1]] : null,
        roll: model?.controls?.roll ?? 0, iasKt, mic: avionics?.audio?.mic ?? 'com1',
    };
}

class FailureReactions {
    constructor({ aircraft = 'c172' } = {}) {
        this.reset(aircraft);
    }

    // Nouveau vol ou autre appareil : rien en attente, relevés oubliés
    reset(aircraft = this.aircraft) {
        this.aircraft = aircraft;
        this._pending = new Map();   // id -> { t, params, gesture, memo }
        this.records = [];           // gestes relevés du vol { t, id, gesture, delay, already }
    }

    // Début d'une panne à l'instant t (s de vol) : son geste attendu est suivi. Rend false si aucun geste n'est attendu
    // (null) ou si la panne est inconnue de l'appareil
    start(id, t, params = {}) {
        const gesture = gestureFor(this.aircraft, id);
        if (!gesture) return false;
        this._pending.set(id, { t, params, gesture, memo: { start: null } });
        return true;
    }

    // Panne remise en état avant le geste : plus rien à relever
    stop(id) {
        return this._pending.delete(id);
    }

    // Événement du module des pannes (Failures.onEvent) : début -> suivi, fin -> arrêt
    handle(event) {
        if (event.action === 'debut') this.start(event.id, event.t, event.params);
        else if (event.action === 'fin') this.stop(event.id);
    }

    get pending() {
        return [...this._pending.keys()];
    }

    // Un geste est-il attendu ? (simulator.js, systemsTick : l'état n'est observé qu'alors, pas à chaque pas de tous les vols)
    get waiting() {
        return this._pending.size > 0;
    }

    // Relevé à l'instant t (s de vol) sur l'état observé : rend les gestes relevés à cet instant
    // [{ t, id, gesture, delay (s depuis le début de la panne), already (geste déjà en place au premier relevé) }]
    update(t, state) {
        const out = [];
        for (const [id, p] of [...this._pending]) {
            const first = p.memo.start === null;
            if (first) p.memo.start = { ...state };
            if (!p.gesture.detect(state, p.memo, p.params)) continue;
            const record = { t, id, gesture: p.gesture.gesture, delay: Math.max(0, t - p.t), already: first };
            this._pending.delete(id);
            this.records.push(record);
            out.push(record);
        }
        return out;
    }
}

export { GESTURES, NO_GESTURE, gestureFor, observe, FailureReactions };
