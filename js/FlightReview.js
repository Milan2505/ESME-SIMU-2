// Relevé automatique des écarts d'un vol enregistré (lot 5 : rejeu et débriefing). Pur : ni DOM ni three, travaille
// sur le format de js/FlightRecorder.js ({ meta, samples, events }). review(flight, context) rend la liste des écarts
// triée par instant, chacun avec une phrase courte pour l'élève.
// Pannes programmables (lot 11, étape 3b) : simple relevé (failureReport : heure, cause, premier geste et son délai,
// remise en état), AUCUNE pénalité (aucun délai de réaction sourcé ; seule la leçon « Pannes » note, sur ses propres
// critères). Les jugements de review() lisent toujours les champs vrais (ias, alt, vs, bank) : une panne d'instrument
// (anémomètre bouché qui monte au-delà de la VNE, champ iasLu) ne crée aucun écart fantôme.
//
// Conventions des échantillons (js/FlightRecorder.js) : ias en kt, agl / aal en ft, vs en ft/min, bank en ° (+ à
// droite), loc et gsDev pleine échelle ±1 (null sans ILS ; loc > 0 : avion à gauche de l'axe, gsDev > 0 : avion trop
// bas, comme js/ILS.js), ground et stall à 0 ou 1. Événement touchdown : { x, z, impact (m/s, vers le bas), throttle }.

const FT = 0.3048;

// Seuils : chacun avec sa source ; « non relu » : aucune source primaire trouvée ou relue (dit à chaque fois).
// Sources (lot 6, relues en texte intégral) :
// - ACS : FAA-S-ACS-6C, Private Pilot for Airplane Category Airman Certification Standards, novembre 2023 (pages
//   imprimées) ;
// - ACS IR : FAA-S-ACS-8C, Instrument Rating – Airplane ACS (pages imprimées) ;
// - EASA : AMC1 FCL.235 « Flight test tolerance » (Part-FCL, appliqué par la DGAC), retenu seulement là où il est plus
//   strict que l'ACS (il est en général plus large : ±150 ft, ±10°, +15 / -5 kt) ;
// - FSF : Flight Safety Foundation, ALAR Tool Kit, Briefing Note 7.1, « Recommended Elements of a Stabilized Approach » ;
// - POH 172P : manuel de vol 1985 (D1251-13) ; « non relu sur scan » : valeur lue sur une copie remise en page.
import { C172P_SPEEDS } from './data/C172pSpeeds.js';
import { catalogFor } from './Failures.js';
import { gestureFor, NO_GESTURE } from './FailureReactions.js';
import { paramName, paramValue } from './FailuresWindow.js';

export const THRESHOLDS = {
    approach: {
        // Vitesse visée : 65 kt volets ≥ 25°, 70 kt sinon (js/Initiation.js : « retrimez pour 65 nœuds » en finale
        // volets 30°) ; milieux des plages du POH 172P sect. 4 « Speeds for normal operation » : approche 65-75 KIAS
        // volets rentrés, 60-70 KIAS volets 30° (non relu sur scan)
        targetFullFlaps: 65, targetOther: 70, fullFlapsDeg: 25,
        // Tolérance +10 / -5 kt : ACS PA.IV.B.S7 p. 20 (« manufacturer's published approach airspeed … +10/-5 knots
        // with gust factor applied »)
        above: 10, below: 5,
        // Porte de stabilisation : 500 ft au-dessus de l'aérodrome en VMC (FSF BN 7.1) ; vitesse et vario relevés en
        // finale sous cette porte seulement
        gate: 500,
        // Vario en finale : pas plus de 1 000 ft/min (FSF BN 7.1, critère 5)
        maxSink: 1000,
        minDuration: 3,
    },
    // Finale repérée par la géométrie (finalSegments) : en descente (vario sous -100 ft/min), avant le seuil, à moins de
    // 5 NM (9 260 m) et sous 1 000 ft au-dessus du seuil (porte de stabilisation IMC, FSF BN 7.1) ; route sol à ±30°
    // de l'axe, mesurée sur 1 s (dérive de vent de travers comprise : le cap seul ne suffit pas) ; dans un cône de 10°
    // de demi-angle autour de l'axe (cap ±10° avant le segment final : ACS IR IR.VI.B.S9 p. 16) élargi de 100 m (le
    // couloir de la piste, aim.corridor). Les ±30°, -100 ft/min et 100 m sont des choix de détection (non relu : pas de
    // source)
    final: { maxHeight: 1000, maxDistance: 9260, track: 30, cone: 10, corridor: 100, minDescent: -100, trackWindow: 1,
        minMove: 5, minDuration: 3 },
    // Inclinaison au-delà de 30° sous 500 ft : feuille de route (docs/archive/feuille-de-route.md, lot 5 ; récit US-034.7), non relu : ni l'ACS
    // ni l'EASA ne chiffrent l'inclinaison en tour de piste ; au-dessus de 30 ft seulement, comme l'alarme
    // d'inclinaison (js/BankAngleWarning.js MIN_HEIGHT)
    bankLow: { bank: 30, below: 500, above: 30, minDuration: 1 },
    // Vitesse verticale au toucher (ft/min). warn 300 : non relu (l'ACS PA.IV.B.S10 ne chiffre pas le toucher : « proper
    // pitch attitude ») ; severe 510 : vitesse de chute limite du train de l'ancien 14 CFR 23.473(d), 4,4 (W/S)^0,25
    // ft/s, soit 8,5 ft/s pour 2 400 lb / 174 ft² (non relu : le 172 est certifié CAR 3, équivalence non relue) ; le
    // modèle casse le train à 6 m/s (js/Cessna172.js crashSink), ~1 181 ft/min ; rebonds : contacts à moins de 2 s
    // comptés comme un seul toucher
    touchdown: { warn: 300, severe: 510, crashSink: 6, bounceWindow: 2 },
    // Point d'aboutissement : marques à 240 m du seuil (js/Airport.js AIMING_POINT). Fenêtre de l'ACS : « within 400 feet
    // beyond or on the specified point » (PA.IV.B.S10 p. 20) : rien avant le point (short 0), 122 m (400 ft) au-delà ;
    // 61 m (200 ft) en atterrissage court (PA.IV.F.S10 p. 25). Axe : 5 m (non relu : l'ACS dit seulement « aligned with
    // and over the runway centerline ») ; piste reconnue de 300 m avant le seuil au bout, à moins de 100 m de l'axe
    aim: { aimingPoint: 240, short: 0, beyondNormal: 122, beyondShort: 61, lateral: 5, before: 300, corridor: 100 },
    // ILS sous 1 000 ft (porte IMC, FSF BN 7.1), écart tenu 2 s. warn 0,5 pleine échelle : « within one dot of the
    // glideslope and localizer » (FSF BN 7.1), un point valant une demi-échelle sur l'affichage à 2 points par côté
    // (conversion). severe 0,75 : « no more than ¾-scale deflection of either the vertical or lateral guidance » de la
    // FAF à la DA (ACS IR IR.VI.B.S12 p. 16). Les messages comptent en points du CDI du jeu (5 par côté)
    ils: { below: 1000, warn: 0.5, severe: 0.75, minDuration: 2 },
    // VFE du 172P : 110 KIAS jusqu'à 10° de volets, 85 KIAS au-delà (POH 172P fig. 2-1 ; haut de l'arc blanc à 85 kt) ;
    // VNE 158 KIAS (trait rouge du POH 172P fig. 2-2 et du supplément FAA Air Plains 1987 ; 163 : 172R/S). Valeurs
    // partagées avec les badins : js/data/C172pSpeeds.js
    vfe: { upTo10: C172P_SPEEDS.vfe10, beyond10: C172P_SPEEDS.vfe, minDuration: 1 },
    vne: { ias: C172P_SPEEDS.vne, minDuration: 1 },
    // R44 (lot 14, E4) : Vne du jour écrite à chaque échantillon par le simulateur (champ vne, FlightRecorder.LIMIT_FIELDS ;
    // js/R44Limits.js : plaque du POH R44 II p. 2-9 selon l'altitude-pression, la température et la masse, -30 KIAS moteur
    // coupé, p. 2-1 ; 0 : vol interdit, hors de la plaque), même durée minimale que le Cessna (1 s, critère du jeu) ;
    // échantillon sans vne (vol d'avant le lot 14) : pas jugé
    vneR44: { minDuration: 1 },
    // Décrochage : sévère sous 1 500 ft du sol (« completed no lower than 1,500 feet AGL » : ACS PA.VII.B.S2 et
    // PA.VII.C.S2 p. 43-44)
    stall: { severeBelow: 1500 },
    // Facteur de charge, catégorie normale : +3,8 g / -1,52 g volets rentrés (14 CFR 23.337(a)(1) et (b), avant
    // l'amendement 23-64 ; POH 172P p. 2-8), +3,0 g volets sortis (POH 172P p. 2-8, non relu sur scan)
    load: { max: 3.8, min: -1.52, maxFlaps: 3.0, minDuration: 0.3 },
    // Gaz au toucher : plus de 30 % de la manette (non relu : pas de source)
    throttleTouchdown: { max: 0.3 },
    // R44, faible facteur de charge (D41, décision de Milan du 11/12/2026 : contact rotor-mât expliqué au débriefing) :
    // facteur de charge (traction du rotor / poids) sous 0,5, le seuil du rotor « déchargé » du modèle
    // (js/HeliModel.js R44_HELI.unloadedLoad, non relu), tenu 0,3 s (comme le facteur de charge du Cessna), à plus de
    // 10 ft du sol (pas les posés ; critère du jeu, non relu). Le POH R44 II (p. 2-5, relu) interdit les poussées en
    // faible G sans chiffrer le facteur de charge. Pas relevé quand le faible G vient du collectif baissé (relecture de
    // D41) : panne moteur (POH p. 3-1, relu : « baisser le collectif tout de suite ») ou autorotation d'entraînement
    // (p. 4-11, relu : collectif en butée basse) ; au banc, 0 à 0,47 g pendant 0,6 à 1,8 s à l'entrée, sans faute du
    // pilote. Collectif baissé : au moins lowered (part de la course) sous le plus haut des window s d'avant l'épisode ;
    // sauf si le cyclique a été poussé pendant l'épisode d'au moins pushed (part de la course) par rapport au début de cette
    // fenêtre (poussée : SN-11, POH p. 2-5). Valeurs non relues (window couvre l'entrée du banc : baisse en 0,5 à 1,5 s)
    lowGR44: { load: 0.5, minDuration: 0.3, above: 10, window: 2, lowered: 0.15, pushed: 0.3 },
};

// Contact rotor-mât (mast bumping) du R44, expliqué au débriefing (D41) : faible facteur de charge relevé, ou mât rompu.
// Sources relues (docs/lot-14-sources.md) : POH R44 II p. 2-5 (poussées en faible G interdites, sortie au cyclique en
// arrière doux avant tout cyclique latéral) et p. 2-11 (plaque), SN-11 (roulis qui s'accélère, grands gestes -> mast
// bumping, mât rompu ; turbulence : SN-32), FAA HFH p. 11-13 / 11-14 (rotor bipale à balancier, plus de contrôle du
// fuselage en faible G, turbulence et grande vitesse : ralentir)
export const MAST_BUMPING_TEXT = 'Contact rotor-mât (mast bumping) : le rotor bipale du R44 est monté en balancier et ne '
    + 'tient le fuselage que par sa traction. En faible facteur de charge (poussée sur le cyclique, ressource suivie d\'une '
    + 'poussée, forte turbulence), la traction disparaît : le fuselage ne suit plus le disque et part en roulis, et un grand '
    + 'geste de cyclique, surtout latéral, écarte le disque du mât jusqu\'à ce que le moyeu le frappe ; les coups peuvent '
    + 'rompre le mât (SN-11 ; FAA HFH p. 11-13). Les poussées en faible G sont interdites (POH p. 2-5, plaque p. 2-11). '
    + 'Sortie : cyclique en arrière doucement pour recharger le rotor, avant tout cyclique latéral (POH p. 2-5, SN-11). '
    + 'En turbulence forte, ralentir (SN-11 et SN-32 ; HFH p. 11-13).';

// Pales dans la poutre de queue du R44, expliquées au débriefing (US-153, décision de Milan du 19/12/2026 ; sources :
// docs/recherches/US-153-pales-poutre.md) : SN-24 et SN-10 (POH R44 II section 10), FAA HFH p. 11-16, POH p. 3-10 (LOW
// RPM) et p. 4-11 (décrochage sous 80 % + 1 %/1 000 ft), AAIB Bulletin 5/2005 p. 107-108 (essais Robinson / FAA de 1995),
// relus
export const TAILBOOM_TEXT = 'Pales dans la poutre de queue : le régime du rotor est tombé trop bas, le rotor a décroché. '
    + 'La pale reculante décroche la première, le disque bascule en arrière et les pales, souples à bas régime, coupent la '
    + 'poutre ; les butées du balancier ne l\'empêchent pas. L\'appareil était déjà perdu avant le contact (SN-24, SN-10 ; '
    + 'FAA HFH p. 11-16). Au klaxon LOW RPM (97 %), baissez le collectif tout de suite, gaz en grand et, en vol en avant, '
    + 'cyclique en arrière doucement (POH p. 3-10) ; en essai, collectif baissé en 2 s après la coupure : régime au plus bas '
    + '80 % (AAIB 5/2005, essais Robinson). Le décrochage est catastrophique sous 80 % plus 1 % par 1 000 ft (POH p. 4-11).';
// Chronologie avant le contact (critères du jeu, non relus) : klaxon LOW RPM sous 97 % (R44Systems, POH p. 3-10, relu),
// collectif « encore levé » au-dessus de 0,03 de sa course (butée basse du klaxon, R44Systems), cyclique « tiré » au-delà
// de 0,2 de sa course
const TAILBOOM = { lowRpm: 97, collectiveDown: 0.03, pulled: 0.2 };

// Écarts relevés par appareil : le Cessna a tout ; F-15 seulement inclinaison basse, toucher, décrochage, crash ; R44 de
// même plus la Vne du jour (lot 14, E4), le faible facteur de charge (contact rotor-mât, D41) et les pales dans la poutre
// (US-153)
const CHECKS = {
    c172: new Set(['approach-speed', 'approach-sink', 'bank-low', 'touchdown-vs', 'touchdown-aim', 'ils', 'vfe', 'vne',
        'stall', 'load', 'throttle-touchdown', 'crash']),
    f15: new Set(['bank-low', 'touchdown-vs', 'stall', 'crash']),
    r44: new Set(['bank-low', 'touchdown-vs', 'stall', 'crash', 'vne', 'low-g', 'tailboom']),
};

const round = (v, step = 1) => Math.round(v / step) * step;
const num = (v) => typeof v === 'number' && Number.isFinite(v);

// Suites d'échantillons consécutifs où predicate(sample, index) est vrai, tenues au moins minDuration secondes.
// Durée d'une suite : du premier échantillon vrai au premier échantillon faux qui suit (au dernier échantillon si le
// vol s'arrête dedans). Rend [{ t0, t1, i0, i1 }] (i0, i1 : premier et dernier échantillons vrais).
export function episodes(samples, predicate, minDuration = 0) {
    const out = [];
    let i0 = -1;
    const close = (iEnd, tEnd) => {
        const t0 = samples[i0].t;
        if (tEnd - t0 >= minDuration) out.push({ t0, t1: tEnd, i0, i1: iEnd });
        i0 = -1;
    };
    for (let i = 0; i < samples.length; i++) {
        const ok = !!predicate(samples[i], i);
        if (ok && i0 < 0) i0 = i;
        else if (!ok && i0 >= 0) close(i - 1, samples[i].t);
    }
    if (i0 >= 0) close(samples.length - 1, samples[samples.length - 1].t);
    return out;
}

// Position par rapport au point d'aboutissement : along (m, + = au-delà, long), lateral (m, + = à gauche de l'axe)
export function aimOffset(point, runway) {
    const dx = point.x - runway.aimPoint.x;
    const dz = point.z - runway.aimPoint.z;
    return {
        along: dx * runway.direction.x + dz * runway.direction.z,
        lateral: dx * runway.left.x + dz * runway.left.z,
    };
}

// Piste où se trouve le point : celle dont le seuil est le plus proche, si le point est entre 300 m avant le seuil et
// le bout, à moins de 100 m de l'axe ; sinon null
export function runwayFor(point, runways = []) {
    let best = null;
    let bestDistance = Infinity;
    for (const runway of runways) {
        const d = Math.hypot(point.x - runway.threshold.x, point.z - runway.threshold.z);
        if (d < bestDistance) { best = runway; bestDistance = d; }
    }
    if (!best) return null;
    const dx = point.x - best.threshold.x;
    const dz = point.z - best.threshold.z;
    const along = dx * best.direction.x + dz * best.direction.z;
    const lateral = dx * best.left.x + dz * best.left.z;
    const { before, corridor } = THRESHOLDS.aim;
    if (along < -before || along > (best.length ?? Infinity) || Math.abs(lateral) >= corridor) return null;
    return best;
}

// Finale repérée par la géométrie (THRESHOLDS.final) : suites d'échantillons en vol, en descente, avant le seuil d'une
// piste, à moins de 5 NM et sous 1 000 ft au-dessus du seuil, dans le cône de l'axe, la route sol (sur 1 s) à ±30° du
// sens d'atterrissage, donc en rapprochement du seuil ; jusqu'au seuil. Rend [{ t0, t1, i0, i1, runway }], tenues au
// moins minDuration s. Sans pistes (carte Mer, vol d'une autre carte) : pas de finale.
export function finalSegments(samples = [], runways = [], minDuration = THRESHOLDS.final.minDuration) {
    if (!samples?.length || !runways?.length) return [];
    const F = THRESHOLDS.final;
    const cosTrack = Math.cos(F.track * Math.PI / 180);
    const tanCone = Math.tan(F.cone * Math.PI / 180);
    const onFinal = new Array(samples.length).fill(null);
    let j = 0;
    for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        // Échantillon de référence de la route : le plus récent au moins trackWindow s avant (le premier sinon)
        while (j + 1 < i && s.t - samples[j + 1].t >= F.trackWindow) j++;
        if (j >= i || !airborne(s) || !num(s.x) || !num(s.z) || !num(s.aal) || !num(s.vs)) continue;
        if (s.aal > F.maxHeight || s.vs >= F.minDescent) continue;
        const p = samples[j];
        if (!num(p.x) || !num(p.z)) continue;
        const mx = s.x - p.x, mz = s.z - p.z;
        const moved = Math.hypot(mx, mz);
        if (moved < F.minMove) continue;
        for (const runway of runways) {
            const dx = s.x - runway.threshold.x, dz = s.z - runway.threshold.z;
            const along = dx * runway.direction.x + dz * runway.direction.z;   // < 0 : avant le seuil
            if (along > 0 || -along > F.maxDistance) continue;
            const lateral = dx * runway.left.x + dz * runway.left.z;
            if (Math.abs(lateral) > F.corridor - along * tanCone) continue;
            if ((mx * runway.direction.x + mz * runway.direction.z) / moved < cosTrack) continue;
            onFinal[i] = runway;
            break;
        }
    }
    return episodes(samples, (s, i) => onFinal[i] !== null, minDuration).map((ep) => ({ ...ep, runway: onFinal[ep.i1] }));
}

// VFE selon le braquage des volets (°) : 110 KIAS jusqu'à 10°, 85 au-delà ; volets rentrés : pas de VFE (Infinity)
export function vfeFor(flapsDeg) {
    if (!num(flapsDeg) || flapsDeg < 0.5) return Infinity;
    return flapsDeg <= 10 ? THRESHOLDS.vfe.upTo10 : THRESHOLDS.vfe.beyond10;
}

// Hauteur retenue près du sol : la plus petite de agl et aal (aal absent : agl)
const lowHeight = (s) => (num(s.aal) ? Math.min(s.agl, s.aal) : s.agl);
const airborne = (s) => !s.ground;
const approachTarget = (s) => (num(s.flaps) && s.flaps >= THRESHOLDS.approach.fullFlapsDeg
    ? THRESHOLDS.approach.targetFullFlaps : THRESHOLDS.approach.targetOther);

// Échantillon le plus proche de l'instant t (échantillons triés)
function sampleAt(samples, t) {
    let lo = 0;
    let hi = samples.length - 1;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (samples[mid].t < t) lo = mid + 1; else hi = mid;
    }
    if (lo > 0 && Math.abs(samples[lo - 1].t - t) <= Math.abs(samples[lo].t - t)) return samples[lo - 1];
    return samples[lo];
}

// Échantillon d'un épisode qui maximise score(sample)
function extreme(samples, ep, score) {
    let best = samples[ep.i0];
    for (let i = ep.i0 + 1; i <= ep.i1; i++) if (score(samples[i]) > score(best)) best = samples[i];
    return best;
}

function finding(kind, ep, severity, message, value, limit) {
    return { kind, t: ep.t0, t0: ep.t0, t1: ep.t1, severity, message, value, limit };
}

// Échantillons de finale (finalSegments) sous la porte de stabilisation : tableau de booléens par échantillon
function stabilizedFinal(samples, runways) {
    const A = THRESHOLDS.approach;
    const flags = new Array(samples.length).fill(false);
    for (const seg of finalSegments(samples, runways)) {
        for (let i = seg.i0; i <= seg.i1; i++) flags[i] = samples[i].aal <= A.gate;
    }
    return flags;
}

function approachSpeed(samples, inFinal, out) {
    const A = THRESHOLDS.approach;
    const dev = (s) => s.ias - approachTarget(s);
    for (const ep of episodes(samples, (s, i) => inFinal[i] && (dev(s) > A.above || dev(s) < -A.below), A.minDuration)) {
        const s = extreme(samples, ep, (x) => Math.abs(dev(x)));
        const target = approachTarget(s);
        const fast = dev(s) > 0;
        const ias = round(s.ias);
        out.push(finding('approach-speed', ep, 'warn', fast
            ? `Approche trop rapide : ${ias} kt pour ${target} kt visés.`
            : `Approche trop lente : ${ias} kt pour ${target} kt visés.`,
        ias, fast ? target + A.above : target - A.below));
    }
}

function approachSink(samples, inFinal, out) {
    const A = THRESHOLDS.approach;
    for (const ep of episodes(samples, (s, i) => inFinal[i] && num(s.vs) && -s.vs > A.maxSink, A.minDuration)) {
        const s = extreme(samples, ep, (x) => -x.vs);
        const fpm = round(-s.vs, 10);
        out.push(finding('approach-sink', ep, 'warn',
            `Descente trop rapide en finale : ${fpm} ft/min ; pas plus de ${A.maxSink} ft/min.`, fpm, A.maxSink));
    }
}

function bankLow(samples, out) {
    const B = THRESHOLDS.bankLow;
    const pred = (s) => airborne(s) && Math.abs(s.bank) > B.bank && lowHeight(s) < B.below && lowHeight(s) > B.above;
    for (const ep of episodes(samples, pred, B.minDuration)) {
        const s = extreme(samples, ep, (x) => Math.abs(x.bank));
        const bank = round(Math.abs(s.bank));
        out.push(finding('bank-low', ep, 'warn',
            `Inclinaison de ${bank}° à ${round(lowHeight(s), 10)} ft du sol : pas plus de ${B.bank}° sous ${B.below} ft.`,
            bank, B.bank));
    }
}

// Touchers regroupés par série de rebonds (contacts à moins de 2 s) : [{ first, strongest, count }]
function touchdownSeries(events) {
    const list = events.filter((e) => e.kind === 'touchdown').sort((a, b) => a.t - b.t);
    const series = [];
    for (const e of list) {
        const last = series[series.length - 1];
        if (last && e.t - last.lastT < THRESHOLDS.touchdown.bounceWindow) {
            last.count++;
            last.lastT = e.t;
            if ((e.impact ?? 0) > (last.strongest.impact ?? 0)) last.strongest = e;
        } else series.push({ first: e, strongest: e, count: 1, lastT: e.t });
    }
    return series;
}

// Impact d'un toucher (m/s vers le bas) : celui de l'événement, sinon la vitesse verticale enregistrée juste avant
function impactOf(event, samples) {
    if (num(event.impact)) return event.impact;
    let worst = 0;
    for (const s of samples) {
        if (s.t > event.t) break;
        if (s.t >= event.t - 1 && num(s.vs)) worst = Math.max(worst, -s.vs * FT / 60);
    }
    return worst;
}

function touchdowns(samples, events, context, checks, out) {
    const T = THRESHOLDS.touchdown;
    const M = THRESHOLDS.aim;
    const runways = context.runways ?? [];
    for (const serie of touchdownSeries(events)) {
        const first = serie.first;
        const ep = { t0: first.t, t1: serie.lastT };
        const bounce = serie.count > 1 ? ' (avec rebond)' : '';
        if (checks.has('touchdown-vs')) {
            const impact = impactOf(serie.strongest, samples);
            const fpm = round(impact / FT * 60, 10);
            if (fpm > T.warn) {
                const broken = impact >= T.crashSink ? ' : le train ne tient pas' : '';
                out.push(finding('touchdown-vs', ep, fpm > T.severe ? 'severe' : 'warn',
                    `${fpm > T.severe ? 'Toucher dur' : 'Toucher ferme'}${bounce} : ${fpm} ft/min${broken} ; visez moins de ${T.warn} ft/min.`,
                    fpm, fpm > T.severe ? T.severe : T.warn));
            }
        }
        if (checks.has('touchdown-aim') && runways.length) {
            const s = samples.length ? sampleAt(samples, first.t) : null;
            const point = num(first.x) && num(first.z) ? { x: first.x, z: first.z } : s && { x: s.x, z: s.z };
            if (!point) continue;
            const runway = runwayFor(point, runways);
            if (!runway) {
                out.push(finding('touchdown-aim', ep, 'info', 'Toucher hors piste.', null, null));
            } else {
                const { along, lateral } = aimOffset(point, runway);
                const name = runway.name ? ` ${runway.name}` : '';
                const d = round(Math.abs(along));
                if (along < -M.aimingPoint) {
                    out.push(finding('touchdown-aim', ep, 'severe',
                        `Toucher avant le seuil de la piste${name}, ${round(-along - M.aimingPoint)} m trop tôt.`,
                        round(along), -M.aimingPoint));
                } else if (along > M.beyondNormal) {
                    out.push(finding('touchdown-aim', ep, 'warn',
                        `Toucher long : ${d} m après le point d'aboutissement (${M.beyondNormal} m au plus).`,
                        round(along), M.beyondNormal));
                } else if (along < -M.short) {
                    out.push(finding('touchdown-aim', ep, 'warn',
                        `Toucher court : ${d} m avant le point d'aboutissement (sur le point ou au-delà).`,
                        round(along), M.short ? -M.short : 0));
                }
                if (Math.abs(lateral) > M.lateral) {
                    out.push(finding('touchdown-lateral', ep, 'warn',
                        `Toucher à ${round(Math.abs(lateral))} m ${lateral > 0 ? 'à gauche' : 'à droite'} de l'axe.`,
                        round(lateral, 0.1), M.lateral));
                }
            }
        }
        if (checks.has('throttle-touchdown') && num(first.throttle) && first.throttle > THRESHOLDS.throttleTouchdown.max) {
            out.push(finding('throttle-touchdown', ep, 'info',
                `Gaz encore à ${round(first.throttle * 100)} % au toucher : réduisez avant l'arrondi.`,
                first.throttle, THRESHOLDS.throttleTouchdown.max));
        }
    }
}

function ils(samples, out) {
    const I = THRESHOLDS.ils;
    // En descente seulement : une remise de gaz (aux minimums ou plus tôt) quitte le plan vers le haut et n'est pas un
    // écart d'alignement
    const low = (s) => airborne(s) && num(s.aal) && s.aal < I.below && !(num(s.vs) && s.vs >= 0);
    const axes = [
        { kind: 'ils-loc', key: 'loc',
            text: (v) => `Hors de l'axe du localizer : ${v > 0 ? 'à gauche' : 'à droite'}, ${round(Math.abs(v) * 5, 0.5)} points.` },
        { kind: 'ils-gs', key: 'gsDev',
            text: (v) => `Hors du plan de descente : ${v > 0 ? 'trop bas' : 'trop haut'}, ${round(Math.abs(v) * 5, 0.5)} points.` },
    ];
    for (const { kind, key, text } of axes) {
        const pred = (s) => low(s) && num(s[key]) && Math.abs(s[key]) > I.warn;
        for (const ep of episodes(samples, pred, I.minDuration)) {
            const v = extreme(samples, ep, (x) => Math.abs(x[key]))[key];
            const severe = Math.abs(v) > I.severe;
            out.push(finding(kind, ep, severe ? 'severe' : 'warn',
                text(v) + (severe ? ' Remise de gaz.' : ''), v, severe ? I.severe : I.warn));
        }
    }
}

function speeds(samples, out, checks = new Set([ 'vfe', 'vne' ]), aircraft = 'c172') {
    for (const ep of checks.has('vfe') ? episodes(samples, (s) => airborne(s) && s.ias > vfeFor(s.flaps), THRESHOLDS.vfe.minDuration) : []) {
        const s = extreme(samples, ep, (x) => x.ias - vfeFor(x.flaps));
        const vfe = vfeFor(s.flaps);
        out.push(finding('vfe', ep, 'warn',
            `Volets sortis à ${round(s.ias)} kt : VFE ${vfe} kt avec ${round(s.flaps)}° de volets.`, round(s.ias), vfe));
    }
    if (aircraft === 'r44') {
        if (checks.has('vne')) vneOfTheDay(samples, out);
        return;
    }
    const V = THRESHOLDS.vne;
    for (const ep of checks.has('vne') ? episodes(samples, (s) => s.ias > V.ias, V.minDuration) : []) {
        const s = extreme(samples, ep, (x) => x.ias);
        out.push(finding('vne', ep, 'severe', `${round(s.ias)} kt : VNE (${V.ias} kt) dépassée.`, round(s.ias), V.ias));
    }
}

// R44 : Vne du jour de chaque échantillon (champ vne ; 0 : vol interdit, jugé seulement en vol) ; message avec la Vne de
// l'échantillon où l'écart est le plus grand
function vneOfTheDay(samples, out) {
    const over = (s) => num(s.vne) && s.ias > s.vne && (s.vne > 0 || airborne(s));
    for (const ep of episodes(samples, over, THRESHOLDS.vneR44.minDuration)) {
        const s = extreme(samples, ep, (x) => (num(x.vne) ? x.ias - x.vne : -Infinity));
        const vne = round(s.vne);
        out.push(finding('vne', ep, 'severe', vne > 0
            ? `${round(s.ias)} kt : VNE du jour (${vne} kt, plaque du POH p. 2-9) dépassée.`
            : `Vol hors de la plaque VNE (POH p. 2-9) : vol interdit à cette altitude et cette température.`, round(s.ias), vne));
    }
}

function stalls(samples, out) {
    for (const ep of episodes(samples, (s) => airborne(s) && !!s.stall, 0)) {
        const s = samples[ep.i0];
        const height = round(s.agl, 10);
        out.push(finding('stall', ep, s.agl < THRESHOLDS.stall.severeBelow ? 'severe' : 'warn',
            `Décrochage à ${height} ft du sol.`, height, null));
    }
}

function loads(samples, out) {
    const L = THRESHOLDS.load;
    // Limite positive : +3,0 g volets sortis, +3,8 g volets rentrés
    const maxFor = (s) => (num(s.flaps) && s.flaps >= 0.5 ? L.maxFlaps : L.max);
    for (const ep of episodes(samples, (s) => num(s.load) && (s.load > maxFor(s) || s.load < L.min), L.minDuration)) {
        const s = extreme(samples, ep, (x) => Math.max(x.load - maxFor(x), L.min - x.load));
        const positive = s.load > 0;
        const limit = positive ? maxFor(s) : L.min;
        const flaps = positive && limit === L.maxFlaps ? ' volets sortis' : '';
        out.push(finding('load', ep, 'severe',
            `Facteur de charge de ${round(s.load, 0.1).toFixed(1).replace('.', ',')} g : limite ${String(limit).replace('.', ',')} g${flaps}.`,
            s.load, limit));
    }
}

// (R44, mât rompu : explication du contact rotor-mât, D41)
const mastBroken = (e) => e.kind === 'crash' && /mast bumping/i.test(e.text ?? '');

// (R44, pales dans la poutre : crash qui les nomme, contact relevé au carnet ; US-153)
const boomCrash = (e) => e.kind === 'crash' && /poutre de queue/i.test(e.text ?? '');

function crashes(events, out, aircraft) {
    // (pales dans la poutre : explication au contact, ici seulement sans contact relevé au carnet)
    const boomExplained = events.some((e) => e.kind === 'poutre');
    for (const e of events) {
        if (e.kind !== 'crash') continue;
        const why = aircraft !== 'r44' ? '' : mastBroken(e) ? ` ${MAST_BUMPING_TEXT}` : boomCrash(e) && !boomExplained ? ` ${TAILBOOM_TEXT}` : '';
        out.push(finding('crash', { t0: e.t, t1: e.t }, 'severe', (e.text ? `Accident : ${e.text}` : 'Accident.') + why, null, null));
    }
}

// R44 : pales dans la poutre de queue (événement 'poutre' { rotor } du carnet, au contact ; US-153) : chronologie relevée
// dans les échantillons d'avant le contact (klaxon LOW RPM, collectif encore levé, régime au contact, cyclique tiré) et
// explication
const fmt = (v, step = 1) => round(v, step).toFixed(step < 1 ? 1 : 0).replace('.', ',');
function tailboom(samples, events, out) {
    const T = TAILBOOM;
    for (const e of events) {
        if (e.kind !== 'poutre') continue;
        const before = samples.filter((s) => s.t <= e.t + 1e-9);
        const last = before[before.length - 1];
        const rotor = num(e.rotor) ? e.rotor : last?.rotor;
        const parts = [`Pales dans la poutre de queue${num(last?.agl) ? ` à ${fmt(last.agl, 10)} ft du sol` : ''}`
            + `${num(rotor) ? `, régime du rotor ${fmt(rotor)} %` : ''}`];
        // (klaxon LOW RPM : début de la dernière suite d'échantillons sous 97 % qui mène au contact)
        let i = before.length - 1;
        while (i >= 0 && num(before[i].rotor) && before[i].rotor < T.lowRpm) i--;
        const horn = i < before.length - 1 ? before[i + 1] : null;
        if (horn) {
            parts.push(`klaxon LOW RPM ${fmt(e.t - horn.t, 0.1)} s avant le contact`);
            const coll = last?.throttle;
            if (num(coll)) parts.push(coll > T.collectiveDown ? `collectif encore levé (${fmt(coll * 100)} % de sa course)`
                : 'collectif baissé trop tard');
            const pulled = Math.max(...before.slice(i + 1).map((s) => s.pitchIn).filter(num));
            if (Number.isFinite(pulled) && pulled > T.pulled) parts.push(`cyclique tiré en arrière (${fmt(pulled * 100)} % de sa course)`);
        }
        out.push(finding('tailboom', { t0: e.t, t1: e.t }, 'severe', `${parts.join(' ; ')}. ${TAILBOOM_TEXT}`, rotor ?? null, null));
    }
}

// R44 : faible facteur de charge en vol (rotor déchargé : risque de contact rotor-mât, D41) ; explication complète ici,
// sauf si le mât a rompu (elle est alors au crash)
function lowGR44(samples, events, out) {
    const L = THRESHOLDS.lowGR44;
    const explain = !events.some(mastBroken);
    // (pales dans la poutre, US-153 : après le contact, l'appareil est perdu, son faible G n'est plus un écart du pilote)
    const cut = Math.min(...events.filter((e) => e.kind === 'poutre').map((e) => e.t));
    const low = (s) => airborne(s) && s.t < cut && num(s.load) && s.load < L.load && (!num(s.agl) || s.agl > L.above);
    // (faible G venu du collectif baissé, sans poussée sur le cyclique : entrée en autorotation, pas une faute ; voir
    // THRESHOLDS.lowGR44)
    const fromCollective = (ep) => {
        const t0 = samples[ep.i0].t;
        const before = samples.filter((s) => s.t >= t0 - L.window && s.t <= t0);
        const during = samples.slice(ep.i0, ep.i1 + 1);
        const coll = before.concat(during).map((s) => s.throttle).filter(num);
        const high = Math.max(...before.map((s) => s.throttle).filter(num));
        if (!coll.length || !Number.isFinite(high) || high - Math.min(...coll) < L.lowered) return false;
        const p0 = before.find((s) => num(s.pitchIn))?.pitchIn;
        const pMin = Math.min(...during.map((s) => s.pitchIn).filter(num));
        return !(num(p0) && Number.isFinite(pMin) && p0 - pMin >= L.pushed);
    };
    for (const ep of episodes(samples, low, L.minDuration)) {
        if (fromCollective(ep)) continue;
        const s = extreme(samples, ep, (x) => -x.load);
        const g = round(s.load, 0.1).toFixed(1).replace('.', ',');
        const seconds = round(ep.t1 - ep.t0, 0.1).toFixed(1).replace('.', ',');
        out.push(finding('low-g', ep, 'warn', `Faible facteur de charge (${g} g pendant ${seconds} s) : rotor déchargé, `
            + `risque de contact rotor-mât.${explain ? ` ${MAST_BUMPING_TEXT}` : ''}`, s.load, L.load));
    }
}

// Écarts d'un vol : [{ kind, t, t0, t1, severity, message, value, limit }] trié par t.
// context.runways : pistes { name, threshold, direction (unitaire, sens d'atterrissage), left, aimPoint, length } :
// point d'aboutissement et finale (finalSegments) ; sans pistes, ni l'un ni l'autre
export function review(flight, context = {}) {
    const samples = flight?.samples ?? [];
    const events = flight?.events ?? [];
    const checks = CHECKS[flight?.meta?.aircraft] ?? CHECKS.c172;
    const out = [];
    if (checks.has('approach-speed') || checks.has('approach-sink')) {
        const inFinal = stabilizedFinal(samples, context.runways ?? []);
        if (checks.has('approach-speed')) approachSpeed(samples, inFinal, out);
        if (checks.has('approach-sink')) approachSink(samples, inFinal, out);
    }
    if (checks.has('bank-low')) bankLow(samples, out);
    touchdowns(samples, events, context, checks, out);
    if (checks.has('ils')) ils(samples, out);
    if (checks.has('vfe') || checks.has('vne')) speeds(samples, out, checks, flight?.meta?.aircraft);
    if (checks.has('stall')) stalls(samples, out);
    if (checks.has('load')) loads(samples, out);
    if (checks.has('low-g')) lowGR44(samples, events, out);
    if (checks.has('tailboom')) tailboom(samples, events, out);
    if (checks.has('crash')) crashes(events, out, flight?.meta?.aircraft);
    return out.sort((a, b) => a.t - b.t);
}

// --- Pannes programmables (lot 11, étape 3b) : relevé sans pénalité ---------------------------------------------------
// Événements du carnet (FlightRecorder.FailureJournal) : 'panne' { id, action 'debut' | 'fin', cause, params, ongoing },
// 'reaction' { id, gesture, delay, already }, 'arret' { reason }.

// Origine d'une panne (Failures.js, CAUSES ; 'lecon' : leçon du lot 6) et de sa fin
const FAILURE_CAUSES = {
    instructeur: { fr: 'déclenchée par l\'instructeur', en: 'set by the instructor' },
    delai: { fr: 'après le délai programmé', en: 'after the set delay' },
    altitude: { fr: 'au passage de l\'altitude programmée', en: 'at the set altitude' },
    vitesse: { fr: 'au passage de la vitesse programmée', en: 'at the set speed' },
    aleatoire: { fr: 'au hasard', en: 'at random' },
    lecon: { fr: 'leçon', en: 'lesson' },
};
const REPAIR_CAUSES = {
    reparation: { fr: 'remise en état', en: 'repaired' },
    rechauffe: { fr: 'dégagée par la réchauffe Pitot', en: 'cleared by pitot heat' },
    lecon: { fr: 'fin de la leçon', en: 'end of the lesson' },
};
const pick = (table, key, lang) => table[key]?.[lang] ?? (key ? String(key) : '');

// Nom d'une panne de l'appareil (catalogue de Failures.js) ; l'identifiant si l'appareil ne la connaît pas
export function failureLabel(aircraft, id, lang = 'fr') {
    return catalogFor(aircraft ?? 'c172').find((entry) => entry.id === id)?.label?.[lang] ?? String(id);
}

// Paramètres d'une panne en clair : « Cause : glace », « Volet figé : droit » (sans les précisions entre parenthèses de
// la fenêtre Pannes)
export function failureParamsText(id, params = {}, lang = 'fr') {
    return Object.entries(params ?? {})
        .map(([name, value]) => `${paramName(id, name, lang)} : ${paramValue(id, name, value, lang).replace(/\s*\(.*\)$/, '')}`)
        .join(', ');
}

const seconds = (v, lang) => `${String(Math.round((v ?? 0) * 10) / 10).replace('.', lang === 'fr' ? ',' : '.')} s`;

// Texte d'un événement de panne au carnet (FailureJournal, describe) : lisible dans le CSV et au rejeu
export function failureEventText(aircraft, kind, data = {}, lang = 'fr') {
    const fr = lang === 'fr';
    const label = failureLabel(aircraft, data.id, lang);
    if (kind === 'panne') {
        const params = failureParamsText(data.id, data.params, lang);
        const what = params ? `${label} (${params})` : label;
        if (data.action === 'fin') return `${fr ? 'Fin de panne' : 'Failure cleared'} : ${what}, ${pick(REPAIR_CAUSES, data.cause, lang)}`;
        const cause = data.ongoing ? (fr ? 'déjà active au début de l\'enregistrement' : 'already active when recording began') : pick(FAILURE_CAUSES, data.cause, lang);
        return `${fr ? 'Panne' : 'Failure'} : ${what}, ${cause}`;
    }
    if (kind === 'reaction') {
        const gesture = gestureFor(aircraft ?? 'c172', data.id)?.label?.[lang] ?? String(data.gesture ?? '');
        const when = data.already ? (fr ? 'déjà fait au début de la panne' : 'already done when it began')
            : fr ? `${seconds(data.delay, lang)} après la panne` : `${seconds(data.delay, lang)} after the failure`;
        return `${fr ? 'Geste' : 'Action'} : ${gesture}, ${when} (${label})`;
    }
    if (kind === 'arret') return fr ? `Moteur arrêté (${data.reason ?? 'panne'})` : `Engine stopped (${data.reason ?? 'failure'})`;
    return String(kind);
}

// Relevé des pannes d'un vol, dans l'ordre où elles ont commencé :
// [{ id, label, t, cause, causeText, params, paramsText, ongoing,
//    gesture: { expected (false : « aucun geste attendu »), label, done, t, delay, already },
//    end: { t, cause, causeText } | null }]
// Aucune note, aucune pénalité : c'est ce que le débriefing montre en tête.
export function failureReport(flight, lang = 'fr') {
    const aircraft = flight?.meta?.aircraft ?? 'c172';
    const events = [ ...(flight?.events ?? []) ].filter((e) => e.kind === 'panne' || e.kind === 'reaction').sort((a, b) => a.t - b.t);
    const out = [];
    const open = (id) => { for (let i = out.length - 1; i >= 0; i--) if (out[i].id === id && !out[i].end) return out[i]; return null; };
    for (const e of events) {
        if (e.kind === 'panne' && e.action === 'debut') {
            const expected = gestureFor(aircraft, e.id);
            out.push({
                id: e.id, label: failureLabel(aircraft, e.id, lang), t: e.t, cause: e.cause ?? null,
                causeText: e.ongoing ? (lang === 'fr' ? 'déjà active au début de l\'enregistrement' : 'already active when recording began') : pick(FAILURE_CAUSES, e.cause, lang),
                params: e.params ?? {}, paramsText: failureParamsText(e.id, e.params, lang), ongoing: Boolean(e.ongoing),
                gesture: expected
                    ? { expected: true, label: expected.label[lang], done: false, t: null, delay: null, already: false }
                    : { expected: false, label: NO_GESTURE[lang], done: false, t: null, delay: null, already: false },
                end: null,
            });
        } else if (e.kind === 'panne' && e.action === 'fin') {
            const entry = open(e.id);
            if (entry) entry.end = { t: e.t, cause: e.cause ?? null, causeText: pick(REPAIR_CAUSES, e.cause, lang) };
        } else if (e.kind === 'reaction') {
            const entry = open(e.id) ?? [ ...out ].reverse().find((x) => x.id === e.id && x.gesture.expected && !x.gesture.done);
            if (entry && entry.gesture.expected && !entry.gesture.done) {
                Object.assign(entry.gesture, { done: true, t: e.t, delay: Number.isFinite(e.delay) ? e.delay : e.t - entry.t, already: Boolean(e.already) });
            }
        }
    }
    return out;
}
