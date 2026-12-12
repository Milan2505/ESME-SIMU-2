// Leçon « Autorotation » du Robinson R44 II (lot 14, E8 ; plan : docs/lot-14-r44.md § 3 E8 ; registre : js/lessons/index.js,
// moteur : js/Initiation.js ; démonstration : js/HeliInstructorPilot.js, pilote de l'hélicoptère, séparé de celui de
// l'avion). Seule leçon du registre sur le R44 (setup.aircraft) ; carte Campagne seulement (setup.maps : grisée ailleurs).
// Départ en vol à 2 000 ft au-dessus du sol, 70 KIAS, 6,5 km avant le seuil de la piste 18 d'ESME, dans son axe, air
// calme, chargement par défaut (930 kg à 96,7 in : D46, D36, l'arrondi du banc n'est jugé qu'aux chargements par défaut et
// arrière), aide au stationnaire en marche (imposée pendant la leçon, réglage rendu à la fin).
//
// Déroulé :
// 1. Palier à 70 KIAS (le temps de prendre l'appareil en main).
// 2. Autorotation d'entraînement avec remise de puissance (POH R44 II p. 4-11, relu) : collectif en butée basse, régulateur
//    coupé, poignée réduite doucement (« never chop throttle »), 60-70 KIAS (65 visés), rotor dans l'arc vert au collectif.
// 3. Contrôle des 100 ft (SN-38, relue) : rotor ~100 %, vitesse stabilisée à 60-70 KIAS, descente stabilisée ; remise de
//    puissance : régulateur, poignée ouverte, collectif levé une fois les aiguilles réunies, montée à 60 KIAS (p. 4-1).
// 4. Remontée à 1 000 ft au-dessus de l'aérodrome, palier à 70 KIAS jusqu'au point de la panne (dans l'axe, avant le seuil :
//    au-dessus de 500 ft, procédure de p. 3-2 ; le plané de la démonstration finit sur la piste ou la bande plate qui la
//    prolonge, FIELD de js/lessons/panne-campagne.js, relevé du relief).
// 5. Panne moteur réelle (outil fail('engine') : panne du module js/Failures.js, cause « lecon ») : collectif baissé tout de
//    suite (p. 3-1), 70 KIAS (p. 3-2), rotor 97-108 % au collectif, arrondi vers 40 ft, remise à plat et collectif vers
//    8 ft, posé (p. 3-2).
//
// Critères (chacun avec sa source ; « critère du jeu » : aucun chiffre approuvé, décision du plan) :
// - réaction : collectif baissé (≤ LESSON.lowered de sa course) au plus 2 s après la panne (POH p. 3-1 « lower collective
//   immediately », relu ; délai de 2 s : critère du jeu, D17 ; seuil du collectif baissé : non relu) ;
// - vitesse : écart à la vitesse d'autorotation (65 KIAS à l'entraînement, 70 KIAS à la panne) ±10 kt, hors transitoire
//   (FAA-S-ACS-15, PH.VI.B.S7 p. 32-33 et PH.VIII.B.S2 p. 41, relus ; vitesses : POH p. 4-11 « 60-70 KIAS » et p. 3-2
//   « ~70 KIAS », relus) ;
// - rotor : 97 à 108 % hors transitoire, de la fin du transitoire au contrôle des 100 ft et à l'arrondi (POH p. 3-2, relu ;
//   transitoire : LESSON.transient s après le début de l'autorotation, critère du jeu, non relu) ; le plus haut jugé aussi
//   pendant l'arrondi, jusqu'au toucher (108 % : limite moteur coupé, POH p. 2-2 et trait rouge p. 2-7, relus ; ACS
//   PH.VIII.B.S3 ; p. 4-11 : rotor dans l'arc vert jusqu'en bas). Relecture de fin de lot : la mesure s'arrêtait à 40 ft
//   sans source et cachait le dépassement de la démonstration (loi d'E3 : 112 % dans l'arrondi) ; démonstration rouge
//   sur ce critère, en attente de Milan (questions (6) à (8) d'E3, docs/lot-14-r44.md, note « Relecture de fin de lot ») ;
// - contrôle des 100 ft (SN-38, relue) : rotor dans l'arc vert (« ~100 % » : 97-108 %, p. 3-2), vitesse 60-70 KIAS,
//   descente stabilisée (variation du vario sur les LESSON.stableFor s d'avant le contrôle au plus LESSON.stableTol ft/min :
//   critère du jeu, non relu). SN-38 ajoute « usually less than 1 500 ft/min » : NON retenu en critère (en attente de Milan,
//   docs/lot-14-r44.md, note de reprise d'E8 : à 930 kg, le modèle descend à 1 531-1 736 ft/min de 60 à 70 KIAS, rotor
//   97-100 % ; le critère ferait échouer toute autorotation à ce chargement) ;
// - posé (critères d'E3 : D8 de docs/lot-14-r44.md, tests/perf-r44.test.js) : taux au toucher < 360 ft/min, vitesse sol
//   < 15 kt (critères du jeu), rotor ≥ 90 % au toucher (POH p. 2-2, relu), assiette ±5° (« level », p. 3-2 ; tolérance
//   du jeu) ; casse : leçon non réussie (Initiation, toujours) ;
// - Vne moteur coupé jamais dépassée pendant l'autorotation (POH p. 2-1 et plaque p. 2-9 : Vne -30 KIAS moteur coupé, relus ;
//   ACS PH.VIII.B.R9 ; R44Limits.js, E4).
//
// Démonstration (bouton Montrer ; tests : _autoDo) : js/HeliInstructorPilot.js, lois du banc de performances du R44
// (tests/helpers/r44-perf.js) ; plané à rotor 100 % (SN-38 « ~100 % », dans les 97-108 % de p. 3-2 : avec 102 %, valeur du
// banc d'E3, l'arrondi de la loi d'E3 tombait dans son « tout ou rien » pour 3 hauteurs de panne sur 19 entre 600 et
// 1 500 ft ; à 99, 100 et 101 %, posé sur les 101 hauteurs essayées, docs/lot-14-r44.md, note d'E8) ; arrondi : loi d'E3.

export const LESSON = {
    level: 10,             // s : palier avant l'autorotation d'entraînement
    practice: 65,          // KIAS : autorotation d'entraînement (POH p. 4-11 : 60-70 KIAS)
    glide: 70,             // KIAS : autorotation à la panne (POH p. 3-2 : ~70 KIAS)
    speedTol: 10,          // kt (ACS PH.VI.B.S7, PH.VIII.B.S2)
    rotorMin: 97, rotorMax: 108,   // % (POH p. 3-2)
    rotorHold: 100,        // % : régime tenu par la démonstration (SN-38 « ~100 % »)
    transient: 5,          // s : transitoire de l'entrée en autorotation (critère du jeu, non relu)
    checkFt: 100,          // ft : contrôle de SN-38
    checkSpeed: [60, 70],  // KIAS (SN-38)
    stableFor: 3, stableTol: 200,   // s, ft/min : descente stabilisée au contrôle (critère du jeu, non relu)
    climb: 60, climbVs: 700,        // KIAS (POH p. 4-1 : montée 60 KIAS), ft/min (montée de la démonstration, non relu)
    failFt: 1000,          // ft au-dessus de l'aérodrome : hauteur de la panne (au-dessus de 500 ft : procédure de p. 3-2)
    failAlong: -750,       // m (le long de l'axe de la 18, < 0 : avant le seuil) : point de la panne
    lowered: 0.2,          // part de la course du collectif : « collectif baissé » (non relu)
    reaction: 2,           // s (D17)
    flareFt: 40,           // ft : début de l'arrondi (POH p. 3-2) ; fin des mesures de vitesse et du rotor le plus bas
    touchFpm: 360, touchKt: 15, touchRotor: 90, touchPitch: 5,   // posé (D8, POH p. 2-2, p. 3-2)
    stopKt: 1,             // kt : appareil arrêté au sol (fin de la leçon)
};

// État du R44 vu par la leçon (Initiation._context : c.heli) ; hauteur des patins (ft) au-dessus du sol
const heli = (c) => c.heli ?? {};

// Démonstration de l'entrée en autorotation : collectif en bas jusqu'à la butée, puis régime tenu au collectif
const entry = (c, speed, extra = {}) => ({ ...(heli(c).collective > 0.001 && !c.plan.lowered ? { collective: 'down' } : { rotor: LESSON.rotorHold }), speed, ...extra });

// Mesures de l'autorotation hors transitoire (de LESSON.transient s après son début) : rotor le plus haut jusqu'au toucher
// (108 % : limite moteur coupé de p. 2-2, trait rouge p. 2-7, pour toute l'autorotation, arrondi compris ; ACS PH.VIII.B.S3 ;
// p. 4-11 : rotor dans l'arc vert jusqu'en bas) ; vitesse et rotor le plus bas jusqu'à l'arrondi (l'arrondi ralentit, et
// l'amorti au collectif fait baisser le régime : jugé au toucher, 90 % de p. 2-2)
function measureGlide(c, tools, target, since) {
    const h = heli(c);
    if (h.autorotating && Number.isFinite(h.vneOff)) tools.measure('vne', c.speedKt - h.vneOff);
    if (since < LESSON.transient || h.onGround) return;
    tools.measure('rotorMax', h.rotor);
    if (h.agl < LESSON.flareFt) return;
    tools.measure('vitesse', Math.abs(c.speedKt - target));
    tools.measure('rotorMin', h.rotor);
}

export default {
    id: 'autorotation',
    title: { fr: 'Autorotation (R44)', en: 'Autorotation (R44)' },
    summary: { fr: 'Robinson R44 : autorotation d’entraînement avec remise de puissance, puis panne moteur jusqu’au posé.',
        en: 'Robinson R44: practice autorotation with power recovery, then an engine failure down to the landing.' },
    objectives: [
        { fr: 'Baisser le collectif dans les 2 s qui suivent la panne', en: 'Lower the collective within 2 s of the failure' },
        { fr: 'Tenir la vitesse d’autorotation ±10 kt et le rotor entre 97 et 108 %', en: 'Hold autorotation speed ±10 kt and rotor RPM 97-108 %' },
        { fr: 'Contrôle des 100 ft : rotor, vitesse, descente stabilisée', en: '100 ft check: rotor RPM, airspeed, stabilised descent' },
        { fr: 'Arrondi et posé sans casse, Vne moteur coupé jamais dépassée', en: 'Flare and land safely, never exceed power-off Vne' },
    ],
    setup: {
        aircraft: 'r44', maps: ['campagne'],
        place: 'air', runway: '18', along: -6500, lateral: 0, altitudeFt: 2000, aboveGround: true, heading: 'runway',
        speedKt: 70, collective: 0.45, wind: 'calm', load: 'default',
    },
    reviewKinds: [],
    criteria: [
        { key: 'reaction', label: { fr: 'Collectif baissé après la panne (délai)', en: 'Collective lowered after the failure (delay)' }, limit: LESSON.reaction,
          compare: 'max', unit: 's', source: 'POH R44 II p. 3-1, « lower collective immediately » (relu) ; délai de 2 s : critère du jeu (D17)' },
        { key: 'vitesse', label: { fr: 'Vitesse d’autorotation (écart, hors transitoire)', en: 'Autorotation airspeed (deviation, after entry)' }, limit: LESSON.speedTol,
          compare: 'max', unit: 'kt', source: 'FAA-S-ACS-15, PH.VI.B.S7 p. 32-33 et PH.VIII.B.S2 p. 41 (relus) ; 65 et 70 KIAS : POH R44 II p. 4-11 et 3-2 (relus)' },
        { key: 'rotorMin', label: { fr: 'Rotor, le plus bas (hors transitoire)', en: 'Rotor RPM, lowest (after entry)' }, limit: LESSON.rotorMin,
          compare: 'min', unit: '%', source: 'POH R44 II p. 3-2, 97-108 % (relu) ; transitoire de 5 s : critère du jeu (non relu)' },
        { key: 'rotorMax', label: { fr: 'Rotor, le plus haut (hors transitoire, jusqu’au toucher)', en: 'Rotor RPM, highest (after entry, down to touchdown)' }, limit: LESSON.rotorMax,
          compare: 'max', unit: '%', source: 'POH R44 II p. 3-2, 97-108 %, et p. 2-2, 108 % moteur coupé, arrondi compris (relus) ; FAA-S-ACS-15 PH.VIII.B.S3 ; transitoire de 5 s : critère du jeu (non relu)' },
        { key: 'controleRotor', label: { fr: 'Contrôle des 100 ft : rotor dans l’arc vert', en: '100 ft check: rotor RPM in the green arc' }, limit: true,
          compare: 'bool', source: 'SN-38 « ~100 % » (relue) ; arc 97-108 % : POH R44 II p. 3-2 (relu)' },
        { key: 'controleVitesse', label: { fr: 'Contrôle des 100 ft : vitesse (écart à 65 kt)', en: '100 ft check: airspeed (deviation from 65 kt)' }, limit: 5,
          compare: 'abs', unit: 'kt', source: 'SN-38, 60-70 KIAS (relue)' },
        { key: 'controleDescente', label: { fr: 'Contrôle des 100 ft : descente stabilisée (variation sur 3 s)', en: '100 ft check: stabilised descent (change over 3 s)' },
          limit: LESSON.stableTol, compare: 'max', unit: 'ft/min', source: 'SN-38, « rate of descent stabilized » (relue) ; 200 ft/min sur 3 s : critère du jeu (non relu)' },
        { key: 'toucherTaux', label: { fr: 'Posé : taux de descente au toucher', en: 'Landing: sink rate at touchdown' }, limit: LESSON.touchFpm,
          compare: 'max', unit: 'ft/min', source: 'critère du jeu (D8 : moitié du seuil de casse des patins, non relu)' },
        { key: 'toucherVitesse', label: { fr: 'Posé : vitesse sol au toucher', en: 'Landing: ground speed at touchdown' }, limit: LESSON.touchKt,
          compare: 'max', unit: 'kt', source: 'critère du jeu (D8)' },
        { key: 'toucherRotor', label: { fr: 'Posé : rotor au toucher', en: 'Landing: rotor RPM at touchdown' }, limit: LESSON.touchRotor,
          compare: 'min', unit: '%', source: 'POH R44 II p. 2-2, régime mini moteur coupé (relu)' },
        { key: 'toucherAssiette', label: { fr: 'Posé : assiette au toucher', en: 'Landing: pitch attitude at touchdown' }, limit: LESSON.touchPitch,
          compare: 'abs', unit: '°', source: 'POH R44 II p. 3-2, « level » (relu) ; ±5° : tolérance du jeu' },
        { key: 'vne', label: { fr: 'Vne moteur coupé (dépassement)', en: 'Power-off Vne (exceedance)' }, limit: 0,
          compare: 'max', unit: 'kt', source: 'POH R44 II p. 2-1 et plaque p. 2-9, Vne -30 KIAS moteur coupé (relus) ; FAA-S-ACS-15 PH.VIII.B.R9 (relu)' },
    ],
    build(lang, tools) {
        const { T } = tools;
        const plan = tools.plan;
        return [
            {
                title: T('Palier à 70 kt', 'Level at 70 kt'), flight: true, camera: 'none',
                say: T('Robinson R44 à 2 000 pieds, 70 nœuds, aide au stationnaire en marche. Tenez le palier : collectif pour l’altitude, cyclique pour la vitesse.',
                    'Robinson R44 at 2,000 feet, 70 knots, hover assist on. Hold level flight: collective for altitude, cyclic for airspeed.'),
                enter: () => tools.mark('palier'),
                demo: () => ({ vs: 0, speed: LESSON.glide }),
                done: () => tools.since('palier') >= LESSON.level,
            },
            {
                title: T('Autorotation d’entraînement', 'Practice autorotation'), flight: true, camera: 'none',
                say: T('Autorotation d’entraînement : collectif en bas, régulateur coupé, poignée réduite doucement jusqu’à séparer les aiguilles. Cyclique pour 65 nœuds, collectif pour garder le rotor entre 97 et 108 pour cent.',
                    'Practice autorotation: collective full down, governor off, roll the throttle off gently to split the needles. Cyclic for 65 knots, collective to keep rotor RPM between 97 and 108 percent.'),
                why: T('POH du R44, page 4-11 ; ne jamais couper les gaz d’un coup.', 'R44 POH, page 4-11; never chop the throttle.'),
                enter: () => { plan.lowered = false; plan.vsHistory = []; plan.practiceAt = null; },
                measure: (c, m) => {
                    const h = heli(c);
                    if (h.autorotating && plan.practiceAt === null) plan.practiceAt = c.time;
                    if (plan.practiceAt !== null) measureGlide(c, m, LESSON.practice, c.time - plan.practiceAt);
                    // Contrôle des 100 ft (SN-38) : relevé à la première image sous 100 ft
                    plan.vsHistory.push([c.time, h.vsFpm]);
                    while (plan.vsHistory.length && plan.vsHistory[0][0] < c.time - LESSON.stableFor) plan.vsHistory.shift();
                    if (!plan.check && h.agl <= LESSON.checkFt) {
                        const drift = Math.max(...plan.vsHistory.map(([, vs]) => Math.abs(vs - h.vsFpm)));
                        plan.check = { rotor: h.rotor, ias: c.speedKt, vsFpm: h.vsFpm, drift };
                        m.measure('controleRotor', h.rotor >= LESSON.rotorMin && h.rotor <= LESSON.rotorMax);
                        m.measure('controleVitesse', c.speedKt - (LESSON.checkSpeed[0] + LESSON.checkSpeed[1]) / 2);
                        m.measure('controleDescente', drift);
                    }
                },
                demo: (c) => {
                    if (heli(c).collective <= 0.001) plan.lowered = true;
                    return { ...entry(c, LESSON.practice), grip: 0, gripRate: 0.4,
                        gestures: [{ at: 0, name: 'governor', value: false }] };
                },
                done: (c) => heli(c).agl <= LESSON.checkFt,
            },
            {
                title: T('Contrôle des 100 ft, remise de puissance', '100 ft check, power recovery'), flight: true, camera: 'none', urgent: true,
                say: (c) => {
                    const k = plan.check ?? {};
                    return T(`100 pieds : rotor ${Math.round(k.rotor ?? heli(c).rotor)} pour cent, ${Math.round(k.ias ?? c.speedKt)} nœuds, ${Math.round(-(k.vsFpm ?? 0))} pieds par minute. Remise de puissance : régulateur, poignée ouverte, et collectif une fois les aiguilles réunies. Montée à 60 nœuds.`,
                        `100 feet: rotor ${Math.round(k.rotor ?? heli(c).rotor)} percent, ${Math.round(k.ias ?? c.speedKt)} knots, ${Math.round(-(k.vsFpm ?? 0))} feet per minute. Power recovery: governor on, throttle open, then collective once the needles are joined. Climb at 60 knots.`);
                },
                why: T('Note de sécurité SN-38 : si une seule condition manque, remise de puissance tout de suite.', 'Safety Notice SN-38: if any condition is not met, recover with power immediately.'),
                enter: () => { plan.joined = false; },
                demo: (c) => {
                    const h = heli(c);
                    if (!plan.joined && h.running && h.engine >= h.rotor - 1) plan.joined = true;
                    const gestures = [{ at: 0, name: 'governor', value: true }];
                    return plan.joined ? { vs: LESSON.climbVs, speed: LESSON.climb, gestures }
                        : { rotor: LESSON.rotorHold, speed: LESSON.practice, grip: 1, gripRate: 1, gestures };
                },
                done: (c) => !heli(c).autorotating && heli(c).vsFpm > 200,
            },
            {
                title: T('Remontée à 1 000 ft', 'Climb to 1,000 ft'), flight: true, camera: 'none',
                say: T('Montée à 1 000 pieds au-dessus de l’aérodrome, puis palier à 70 nœuds dans l’axe de la piste.',
                    'Climb to 1,000 feet above the airfield, then level at 70 knots on the runway centreline.'),
                demo: (c) => (c.aal < LESSON.failFt ? { vs: LESSON.climbVs, speed: LESSON.climb } : { vs: 0, speed: LESSON.glide }),
                done: (c) => c.aal >= LESSON.failFt - 30 && (c.along ?? Infinity) >= LESSON.failAlong,
            },
            {
                title: T('Panne moteur', 'Engine failure'), flight: true, camera: 'none', urgent: true,
                say: T('Panne moteur ! Collectif en bas, tout de suite. 70 nœuds, rotor dans le vert. Arrondi vers 40 pieds, à plat vers 8 pieds, collectif juste avant le toucher.',
                    'Engine failure! Collective down, now. 70 knots, rotor in the green. Flare at about 40 feet, level at about 8 feet, collective just before touchdown.'),
                why: T('POH du R44, pages 3-1 et 3-2.', 'R44 POH, pages 3-1 and 3-2.'),
                enter: (c) => {
                    tools.fail('engine');
                    tools.mark('panne');
                    plan.lowered = false;
                    plan.reacted = false;
                    // Posé jugé sur le toucher de l'autorotation : un toucher plus tôt (moteur en marche, puis redécollage)
                    // ne compte pas (oublié ici ; c de la première image de l'étape le porte encore : heure comparée)
                    tools.clearTouchdown();
                    plan.touched = false;
                    plan.failedAt = c.time;
                },
                measure: (c, m) => {
                    const h = heli(c), since = tools.since('panne');
                    if (!plan.reacted && h.collective <= LESSON.lowered) {
                        plan.reacted = true;
                        m.measure('reaction', since);
                    }
                    measureGlide(c, m, LESSON.glide, since);
                    // Posé : relevé du toucher (HeliModel, événement 'touchdown' : Initiation._heliState)
                    const t = h.touchdown;
                    if (t && !plan.touched && t.time >= plan.failedAt) {
                        plan.touched = true;
                        m.measure('toucherTaux', t.fpm);
                        m.measure('toucherVitesse', t.gsKt);
                        m.measure('toucherRotor', t.rotor);
                        m.measure('toucherAssiette', t.pitch);
                    }
                },
                demo: (c) => {
                    if (heli(c).collective <= 0.001) plan.lowered = true;
                    return entry(c, LESSON.glide, { flare: true });
                },
                done: (c) => heli(c).touchdown?.time >= plan.failedAt && heli(c).onGround && heli(c).gsKt < LESSON.stopKt,
            },
        ];
    },
};

