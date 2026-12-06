// Checklists du Cessna 172P (lot 12) : listes de vérification normales (POH 172P section 4, « Checklist procedures ») et
// d'urgence (section 3), cochage automatique quand l'état demandé est atteint, cochage manuel, élément sauté signalé,
// défi chronométré de la mise en route au décollage. Module pur (aucun accès au DOM ni à three.js) : joué au banc Node
// (tests/checklists.test.js) ; affichage et branchements dans js/sim/ChecklistUi.js.
//
// Source : POH Cessna 172P (édition 1985, D1251-13), section 3 « Emergency procedures » et section 4 « Normal
// procedures », listes en forme de liste de vérification. Libellés et ordre repris du POH de mémoire, PAS relus sur le
// scan (aucun scan du POH sur le poste le 06/12/2026) : chaque liste porte `relu: false` et sa page est « non relu ».
// Les vitesses citées sont celles déjà relues ailleurs dans le jeu (65 KIAS de plané : fig. 3-1 p. 3-11, relue par
// tests/perf-c172.test.js ; repères du badin : data/C172pSpeeds.js).
//
// Élément : { id, poh: texte du POH (anglais), fr, en, check?(c, m) }
//   check : condition atteinte -> coché seul (même détection que l'initiation : état des systèmes, Systems.js). Sans
//   check, l'élément se coche à la main (visite prévol, portes, commandes libres…). m : mémoire de l'élément ({}), pour
//   les éléments qui demandent une suite d'états (essai des magnétos : R puis L puis BOTH).
// Liste : { id, kind: 'normale' | 'urgence', fr, en, page, relu, items, trigger?(c) }
//   trigger : liste d'urgence ouverte d'elle-même quand la situation apparaît (front montant ; panne moteur du jeu, du
//   lot 6 aujourd'hui, et des pannes programmables du lot 11 demain : voir openFor).
//
// Situation c (construite par ChecklistUi.situation, mêmes champs que Initiation._context pour ce qui sert ici) :
//   sys (Systems), parkingBrake, throttle (0..1), flaps (cran 0..3), rpm, onGround, airborne (envolé depuis le départ),
//   speedKt (IAS), aglFt, trimTakeoff (trim au repère de décollage), apEngaged, engineFailed (panne provoquée).

const KAP_OFF = (c) => !c.apEngaged;
const BREAKERS_IN = (c) => Object.values(c.sys.breakers ?? {}).every(Boolean);
const MAGS_OFF = (c) => c.sys.magnetos === 0;
const MASTER_OFF = (c) => !c.sys.switches.masterBat && !c.sys.switches.masterAlt;
const CUTOFF = (c) => c.sys.mixture < 0.08;
const RICH = (c) => c.sys.mixture >= 0.95;
const BOTH = (c) => c.sys.fuelSelector === 1;
const SPEED = (lo, hi) => (c) => !c.onGround && c.speedKt >= lo && c.speedKt <= hi;

// Moteur arrêté sans que le pilote l'ait coupé (panne provoquée, carburant, givrage)
export function engineOut(c) {
    return !c.sys.running && (c.engineFailed || (c.sys.magnetos !== 0 && c.sys.mixture >= 0.08));
}

const item = (id, poh, fr, en, check) => ({ id, poh, fr, en, ...(check ? { check } : {}) });

export const CHECKLISTS = [
    // --- Section 4 : procédures normales -------------------------------------------------------------------------
    {
        id: 'avant-mise-en-route', kind: 'normale', fr: 'Avant la mise en route', en: 'Before starting engine', page: '4-5 (non relu)', relu: false,
        items: [
            item('prevol', 'Preflight Inspection -- COMPLETE', 'Visite prévol : FAITE', 'Preflight inspection: COMPLETE'),
            item('sieges', 'Seats, Belts, Shoulder Harnesses -- ADJUST and LOCK', 'Sièges, ceintures, harnais : RÉGLÉS, VERROUILLÉS', 'Seats, belts, harnesses: ADJUST and LOCK'),
            item('selecteur', 'Fuel Selector Valve -- BOTH', 'Sélecteur de réservoirs : BOTH', 'Fuel selector valve: BOTH', BOTH),
            item('radios-off', 'Avionics Power Switch, Autopilot, Electrical Equipment -- OFF', 'Avionique, pilote automatique, équipements électriques : OFF',
                'Avionics power switch, autopilot, electrical equipment: OFF',
                (c) => !c.sys.switches.avionics && !c.sys.switches.avionics2 && !c.sys.switches.land && !c.sys.switches.taxi && KAP_OFF(c)),
            item('freins', 'Brakes -- TEST and SET', 'Freins : ESSAYÉS et SERRÉS', 'Brakes: TEST and SET', (c) => c.parkingBrake),
            item('disjoncteurs', 'Circuit Breakers -- CHECK IN', 'Disjoncteurs : ENCLENCHÉS', 'Circuit breakers: CHECK IN', BREAKERS_IN),
        ],
    },
    {
        id: 'mise-en-route', kind: 'normale', fr: 'Mise en route', en: 'Starting engine', page: '4-5 (non relu)', relu: false,
        items: [
            item('mixture', 'Mixture -- RICH', 'Mixture : PLEIN RICHE', 'Mixture: RICH', RICH),
            item('rechauffe', 'Carburetor Heat -- COLD', 'Réchauffe carburateur : FROID (repoussée)', 'Carburetor heat: COLD', (c) => !c.sys.switches.carbHeat),
            item('robinet', 'Fuel Shutoff Valve -- ON (push full in)', 'Robinet d’essence : OUVERT (enfoncé)', 'Fuel shutoff valve: ON (push full in)', (c) => !c.sys.fuelShutoff),
            item('amorcage', 'Primer -- AS REQUIRED (2 to 6 strokes; none if engine is warm)', 'Amorceur : SELON BESOIN (2 à 6 coups ; aucun moteur chaud)',
                'Primer: AS REQUIRED (2 to 6 strokes; none if engine is warm)', (c) => c.sys.primeStrokes >= 2 || c.sys.running),
            item('gaz', 'Throttle -- OPEN 1/8 INCH', 'Gaz : OUVERTS de 3 mm', 'Throttle: OPEN 1/8 inch', (c) => (c.throttle >= 0.03 && c.throttle <= 0.35) || c.sys.running),
            item('helice', 'Propeller Area -- CLEAR', 'Abords de l’hélice : DÉGAGÉS', 'Propeller area: CLEAR'),
            item('master', 'Master Switch -- ON', 'Master (BAT et ALT) : ON', 'Master switch: ON', (c) => c.sys.switches.masterBat && c.sys.switches.masterAlt),
            item('demarreur', 'Ignition Switch -- START (release when engine starts)', 'Clé : START (relâchée dès que le moteur tourne)',
                'Ignition switch: START (release when engine starts)', (c) => c.sys.running),
            item('huile', 'Oil Pressure -- CHECK', 'Pression d’huile : VÉRIFIÉE', 'Oil pressure: CHECK', (c, m) => {
                // (la pression monte dans les 30 s après le démarrage : relevée après 5 s moteur tournant)
                m.t = c.sys.running ? (m.t ?? 0) + (c.dt ?? 0) : 0;
                return m.t >= 5;
            }),
        ],
    },
    {
        id: 'avant-decollage', kind: 'normale', fr: 'Avant le décollage', en: 'Before takeoff', page: '4-6 (non relu)', relu: false,
        items: [
            item('frein', 'Parking Brake -- SET', 'Frein de parking : SERRÉ', 'Parking brake: SET', (c) => c.parkingBrake),
            item('portes', 'Cabin Doors and Window(s) -- CLOSED and LOCKED', 'Portes et fenêtres : FERMÉES, VERROUILLÉES', 'Cabin doors and windows: CLOSED and LOCKED'),
            item('commandes', 'Flight Controls -- FREE and CORRECT', 'Commandes de vol : LIBRES et dans le bon sens', 'Flight controls: FREE and CORRECT'),
            item('instruments', 'Flight Instruments -- SET', 'Instruments de vol : RÉGLÉS', 'Flight instruments: SET'),
            item('carburant', 'Fuel Quantity -- CHECK', 'Quantité de carburant : VÉRIFIÉE', 'Fuel quantity: CHECK'),
            item('mixture', 'Mixture -- RICH', 'Mixture : PLEIN RICHE', 'Mixture: RICH', RICH),
            item('selecteur', 'Fuel Selector Valve -- RECHECK BOTH', 'Sélecteur de réservoirs : BOTH (revérifié)', 'Fuel selector valve: RECHECK BOTH', BOTH),
            item('trim', 'Elevator Trim -- SET for takeoff', 'Trim de profondeur : DÉCOLLAGE', 'Elevator trim: SET for takeoff', (c) => c.trimTakeoff),
            item('1700', 'Throttle -- 1700 RPM', 'Gaz : 1700 tr/min', 'Throttle: 1700 RPM', (c) => c.sys.running && c.rpm > 1600),
            item('magnetos', 'Magnetos -- CHECK (RPM drop should not exceed 125 RPM on either magneto or 50 RPM differential between magnetos)',
                'Magnétos : ESSAYÉES (R, L, BOTH : chute de 125 tr/min au plus, 50 tr/min d’écart)',
                'Magnetos: CHECK (drop under 125 RPM, 50 RPM differential)', (c, m) => {
                    if (c.sys.running && c.rpm > 1400) {
                        if (c.sys.magnetos === 1) m.r = true;
                        if (c.sys.magnetos === 2) m.l = true;
                    }
                    return Boolean(m.r && m.l && c.sys.magnetos === 3 && c.sys.running);
                }),
            item('rechauffe', 'Carburetor Heat -- CHECK (for RPM drop)', 'Réchauffe carburateur : ESSAYÉE (chute de régime), puis repoussée',
                'Carburetor heat: CHECK (for RPM drop)', (c, m) => {
                    if (c.sys.running && c.rpm > 1400 && c.sys.switches.carbHeat) m.on = true;
                    return Boolean(m.on && !c.sys.switches.carbHeat);
                }),
            item('depression', 'Suction Gage -- CHECK', 'Dépression : VÉRIFIÉE', 'Suction gage: CHECK'),
            item('moteur', 'Engine Instruments and Ammeter -- CHECK', 'Instruments moteur et ampèremètre : VÉRIFIÉS', 'Engine instruments and ammeter: CHECK'),
            item('ralenti', 'Throttle -- 1000 RPM or LESS', 'Gaz : 1000 tr/min ou moins', 'Throttle: 1000 RPM or less', (c) => c.sys.running && c.rpm <= 1050),
            item('radios', 'Radios -- SET', 'Radios : RÉGLÉES (avionique ON)', 'Radios: SET', (c) => c.sys.switches.avionics),
            item('pilote-auto', 'Autopilot (if installed) -- OFF', 'Pilote automatique : OFF', 'Autopilot: OFF', KAP_OFF),
            item('friction', 'Throttle Friction Lock -- ADJUST', 'Friction de la manette des gaz : RÉGLÉE', 'Throttle friction lock: ADJUST'),
            item('desserrer', 'Brakes -- RELEASE', 'Freins : DESSERRÉS', 'Brakes: RELEASE', (c) => !c.parkingBrake),
        ],
    },
    {
        id: 'decollage', kind: 'normale', fr: 'Décollage normal', en: 'Normal takeoff', page: '4-6 (non relu)', relu: false,
        items: [
            item('volets', 'Wing Flaps -- 0° - 10°', 'Volets : 0 à 10°', 'Wing flaps: 0° - 10°', (c) => c.flaps <= 1),
            item('rechauffe', 'Carburetor Heat -- COLD', 'Réchauffe carburateur : FROID', 'Carburetor heat: COLD', (c) => !c.sys.switches.carbHeat),
            item('plein-gaz', 'Throttle -- FULL OPEN', 'Gaz : PLEIN GAZ', 'Throttle: FULL OPEN', (c) => c.throttle >= 0.95),
            item('rotation', 'Elevator Control -- LIFT NOSE WHEEL (at 55 KIAS)', 'Profondeur : ROULETTE DE NEZ LEVÉE (à 55 KIAS)',
                'Elevator control: LIFT NOSE WHEEL (at 55 KIAS)', (c) => c.airborne),
            item('montee', 'Climb Speed -- 70-80 KIAS', 'Vitesse de montée : 70 à 80 KIAS', 'Climb speed: 70-80 KIAS', SPEED(68, 82)),
        ],
    },
    {
        id: 'montee', kind: 'normale', fr: 'Montée', en: 'Enroute climb', page: '4-7 (non relu)', relu: false,
        items: [
            item('vitesse', 'Airspeed -- 70-85 KIAS', 'Vitesse : 70 à 85 KIAS', 'Airspeed: 70-85 KIAS', SPEED(68, 87)),
            item('gaz', 'Throttle -- FULL OPEN', 'Gaz : PLEIN GAZ', 'Throttle: FULL OPEN', (c) => !c.onGround && c.throttle >= 0.95),
            item('mixture', 'Mixture -- FULL RICH below 3000 feet', 'Mixture : PLEIN RICHE sous 3000 ft', 'Mixture: FULL RICH below 3000 ft', RICH),
        ],
    },
    {
        id: 'croisiere', kind: 'normale', fr: 'Croisière', en: 'Cruise', page: '4-7 (non relu)', relu: false,
        items: [
            item('puissance', 'Power -- 2200-2700 RPM (no more than 75%)', 'Puissance : 2200 à 2700 tr/min (75 % au plus)', 'Power: 2200-2700 RPM (no more than 75%)',
                (c) => !c.onGround && c.rpm >= 2200 && c.rpm <= 2700),
            item('trim', 'Elevator Trim -- ADJUST', 'Trim de profondeur : RÉGLÉ', 'Elevator trim: ADJUST'),
            item('mixture', 'Mixture -- LEAN', 'Mixture : APPAUVRIE', 'Mixture: LEAN', (c) => !c.onGround && c.sys.mixture < 0.95 && c.sys.running),
        ],
    },
    {
        id: 'avant-atterrissage', kind: 'normale', fr: 'Avant l’atterrissage', en: 'Before landing', page: '4-8 (non relu)', relu: false,
        items: [
            item('sieges', 'Seats, Belts, Harnesses -- SECURE', 'Sièges, ceintures, harnais : ATTACHÉS', 'Seats, belts, harnesses: SECURE'),
            item('selecteur', 'Fuel Selector Valve -- BOTH', 'Sélecteur de réservoirs : BOTH', 'Fuel selector valve: BOTH', BOTH),
            item('mixture', 'Mixture -- RICH', 'Mixture : PLEIN RICHE', 'Mixture: RICH', RICH),
            item('rechauffe', 'Carburetor Heat -- ON (apply full heat before closing throttle)', 'Réchauffe carburateur : TIRÉE (avant de réduire les gaz)',
                'Carburetor heat: ON (before closing throttle)', (c) => c.sys.switches.carbHeat),
        ],
    },
    {
        id: 'atterrissage', kind: 'normale', fr: 'Atterrissage normal', en: 'Normal landing', page: '4-8 (non relu)', relu: false,
        items: [
            item('vitesse', 'Airspeed -- 60-70 KIAS (flaps UP)', 'Vitesse : 60 à 70 KIAS (volets rentrés)', 'Airspeed: 60-70 KIAS (flaps UP)'),
            item('volets', 'Wing Flaps -- AS DESIRED (0° - 10° below 110 KIAS, 10° - 30° below 85 KIAS)', 'Volets : À LA DEMANDE (10° sous 110 KIAS, 10 à 30° sous 85 KIAS)',
                'Wing flaps: AS DESIRED (0-10° below 110 KIAS, 10-30° below 85 KIAS)', (c) => !c.onGround && c.flaps >= 1),
            item('finale', 'Airspeed -- 60-70 KIAS (flaps DOWN)', 'Vitesse : 60 à 70 KIAS (volets sortis)', 'Airspeed: 60-70 KIAS (flaps DOWN)',
                (c) => !c.onGround && c.flaps >= 1 && c.speedKt >= 58 && c.speedKt <= 72),
            item('toucher', 'Touchdown -- MAIN WHEELS FIRST', 'Toucher : TRAIN PRINCIPAL D’ABORD', 'Touchdown: MAIN WHEELS FIRST', (c) => c.airborne && c.onGround),
            item('roulette', 'Landing Roll -- LOWER NOSE WHEEL GENTLY', 'Roulement : ROULETTE DE NEZ POSÉE DOUCEMENT', 'Landing roll: LOWER NOSE WHEEL GENTLY'),
            item('freinage', 'Braking -- MINIMUM REQUIRED', 'Freinage : LE MINIMUM NÉCESSAIRE', 'Braking: MINIMUM REQUIRED', (c) => c.airborne && c.onGround && c.speedKt < 15),
        ],
    },
    {
        id: 'apres-atterrissage', kind: 'normale', fr: 'Après l’atterrissage', en: 'After landing', page: '4-9 (non relu)', relu: false,
        items: [
            item('volets', 'Wing Flaps -- UP', 'Volets : RENTRÉS', 'Wing flaps: UP', (c) => c.onGround && c.flaps === 0),
            item('rechauffe', 'Carburetor Heat -- COLD', 'Réchauffe carburateur : FROID', 'Carburetor heat: COLD', (c) => c.onGround && !c.sys.switches.carbHeat),
        ],
    },
    {
        id: 'arret', kind: 'normale', fr: 'Arrêt et sécurisation', en: 'Securing airplane', page: '4-9 (non relu)', relu: false,
        items: [
            item('avionique', 'Avionics Power Switch -- OFF', 'Avionique : OFF', 'Avionics power switch: OFF', (c) => !c.sys.switches.avionics && !c.sys.switches.avionics2),
            item('etouffoir', 'Mixture -- IDLE CUT-OFF (pulled full out)', 'Mixture : ÉTOUFFOIR (tirée à fond)', 'Mixture: IDLE CUT-OFF', CUTOFF),
            item('cle', 'Ignition Switch -- OFF', 'Clé des magnétos : OFF', 'Ignition switch: OFF', MAGS_OFF),
            item('master', 'Master Switch -- OFF', 'Master : OFF', 'Master switch: OFF', MASTER_OFF),
            item('blocage', 'Control Lock -- INSTALL', 'Blocage des commandes : POSÉ', 'Control lock: INSTALL'),
            item('selecteur', 'Fuel Selector Valve -- LEFT or RIGHT', 'Sélecteur de réservoirs : LEFT ou RIGHT', 'Fuel selector valve: LEFT or RIGHT', (c) => c.sys.fuelSelector !== 1),
        ],
    },

    // --- Section 3 : procédures d'urgence ------------------------------------------------------------------------
    {
        id: 'panne-roulage', kind: 'urgence', fr: 'Panne moteur pendant la course au décollage', en: 'Engine failure during takeoff run', page: '3-3 (non relu)', relu: false,
        trigger: (c) => c.onGround && c.speedKt > 15 && engineOut(c),
        items: [
            item('gaz', 'Throttle -- IDLE', 'Gaz : RÉDUITS', 'Throttle: IDLE', (c) => c.throttle <= 0.05),
            item('freins', 'Brakes -- APPLY', 'Freins : SERRÉS', 'Brakes: APPLY', (c) => c.onGround && c.speedKt < 5),
            item('volets', 'Wing Flaps -- RETRACT', 'Volets : RENTRÉS', 'Wing flaps: RETRACT', (c) => c.flaps === 0),
            item('etouffoir', 'Mixture -- IDLE CUT-OFF', 'Mixture : ÉTOUFFOIR', 'Mixture: IDLE CUT-OFF', CUTOFF),
            item('cle', 'Ignition Switch -- OFF', 'Clé des magnétos : OFF', 'Ignition switch: OFF', MAGS_OFF),
            item('master', 'Master Switch -- OFF', 'Master : OFF', 'Master switch: OFF', MASTER_OFF),
        ],
    },
    {
        id: 'panne-apres-decollage', kind: 'urgence', fr: 'Panne moteur juste après le décollage', en: 'Engine failure immediately after takeoff', page: '3-3 (non relu)', relu: false,
        trigger: (c) => !c.onGround && c.aglFt < 1000 && engineOut(c),
        items: [
            item('vitesse', 'Airspeed -- 65 KIAS (flaps UP), 60 KIAS (flaps DOWN)', 'Vitesse : 65 KIAS volets rentrés, 60 KIAS volets sortis',
                'Airspeed: 65 KIAS (flaps UP), 60 KIAS (flaps DOWN)', SPEED(57, 70)),
            item('etouffoir', 'Mixture -- IDLE CUT-OFF', 'Mixture : ÉTOUFFOIR', 'Mixture: IDLE CUT-OFF', CUTOFF),
            item('robinet', 'Fuel Shutoff Valve -- OFF (pull full out)', 'Robinet d’essence : FERMÉ (tiré)', 'Fuel shutoff valve: OFF (pull full out)', (c) => c.sys.fuelShutoff),
            item('cle', 'Ignition Switch -- OFF', 'Clé des magnétos : OFF', 'Ignition switch: OFF', MAGS_OFF),
            item('volets', 'Wing Flaps -- AS REQUIRED', 'Volets : SELON BESOIN', 'Wing flaps: AS REQUIRED'),
            item('master', 'Master Switch -- OFF', 'Master : OFF', 'Master switch: OFF', MASTER_OFF),
        ],
    },
    {
        id: 'panne-vol', kind: 'urgence', fr: 'Panne moteur en vol (remise en route)', en: 'Engine failure during flight (restart procedures)', page: '3-3 (non relu)', relu: false,
        trigger: (c) => !c.onGround && c.aglFt >= 1000 && engineOut(c),
        items: [
            item('vitesse', 'Airspeed -- 65 KIAS', 'Vitesse : 65 KIAS (plané)', 'Airspeed: 65 KIAS', SPEED(60, 70)),
            item('rechauffe', 'Carburetor Heat -- ON', 'Réchauffe carburateur : TIRÉE', 'Carburetor heat: ON', (c) => c.sys.switches.carbHeat),
            item('selecteur', 'Fuel Selector Valve -- BOTH', 'Sélecteur de réservoirs : BOTH', 'Fuel selector valve: BOTH', BOTH),
            item('mixture', 'Mixture -- RICH', 'Mixture : PLEIN RICHE', 'Mixture: RICH', RICH),
            item('cle', 'Ignition Switch -- BOTH (or START if propeller is stopped)', 'Clé : BOTH (START si l’hélice est arrêtée)',
                'Ignition switch: BOTH (or START if propeller is stopped)', (c) => c.sys.magnetos >= 3 || c.sys.running),
            item('amorceur', 'Primer -- IN and LOCKED', 'Amorceur : ENFONCÉ et VERROUILLÉ', 'Primer: IN and LOCKED', (c) => !c.sys.primerOut),
        ],
    },
    {
        id: 'atterrissage-sans-moteur', kind: 'urgence', fr: 'Atterrissage d’urgence sans moteur', en: 'Emergency landing without engine power', page: '3-4 (non relu)', relu: false,
        items: [
            item('vitesse', 'Airspeed -- 65 KIAS (flaps UP), 60 KIAS (flaps DOWN)', 'Vitesse : 65 KIAS volets rentrés, 60 KIAS volets sortis',
                'Airspeed: 65 KIAS (flaps UP), 60 KIAS (flaps DOWN)', SPEED(57, 70)),
            item('etouffoir', 'Mixture -- IDLE CUT-OFF', 'Mixture : ÉTOUFFOIR', 'Mixture: IDLE CUT-OFF', CUTOFF),
            item('robinet', 'Fuel Shutoff Valve -- OFF (pull full out)', 'Robinet d’essence : FERMÉ (tiré)', 'Fuel shutoff valve: OFF', (c) => c.sys.fuelShutoff),
            item('cle', 'Ignition Switch -- OFF', 'Clé des magnétos : OFF', 'Ignition switch: OFF', MAGS_OFF),
            item('volets', 'Wing Flaps -- AS REQUIRED (30° recommended)', 'Volets : SELON BESOIN (30° conseillés)', 'Wing flaps: AS REQUIRED (30° recommended)', (c) => c.flaps >= 3),
            item('master', 'Master Switch -- OFF (when landing is assured)', 'Master : OFF (atterrissage assuré)', 'Master switch: OFF (when landing is assured)', MASTER_OFF),
            item('portes', 'Doors -- UNLATCH PRIOR TO TOUCHDOWN', 'Portes : DÉVERROUILLÉES avant le toucher', 'Doors: UNLATCH PRIOR TO TOUCHDOWN'),
            item('toucher', 'Touchdown -- SLIGHTLY TAIL LOW', 'Toucher : LÉGÈREMENT CABRÉ', 'Touchdown: SLIGHTLY TAIL LOW', (c) => c.airborne && c.onGround),
            item('freins', 'Brakes -- APPLY HEAVILY', 'Freins : SERRÉS FORT', 'Brakes: APPLY HEAVILY', (c) => c.airborne && c.onGround && c.speedKt < 5),
        ],
    },
    {
        id: 'givrage', kind: 'urgence', fr: 'Givrage du carburateur', en: 'Carburetor icing', page: '3-8 (non relu)', relu: false,
        // (perte de régime par la glace : CarbIcing.js ; ouverte quand la glace fait déjà tourner le moteur irrégulièrement)
        trigger: (c) => c.sys.running && (c.sys.carbIce?.ice ?? 0) >= 0.3 && !c.sys.switches.carbHeat,
        items: [
            item('gaz', 'Throttle -- FULL OPEN', 'Gaz : PLEIN GAZ', 'Throttle: FULL OPEN', (c) => c.throttle >= 0.95),
            item('rechauffe', 'Carburetor Heat -- PULL FULL ON until engine runs smoothly', 'Réchauffe carburateur : TIRÉE à fond jusqu’à ce que le moteur tourne rond',
                'Carburetor heat: PULL FULL ON until engine runs smoothly', (c, m) => {
                    if (c.sys.switches.carbHeat) m.on = true;
                    return Boolean(m.on && (c.sys.carbIce?.ice ?? 0) < 0.05);
                }),
            item('mixture', 'Mixture -- ADJUST for maximum RPM', 'Mixture : RÉGLÉE au régime maximal', 'Mixture: ADJUST for maximum RPM'),
        ],
    },
];

export const checklistById = (id) => CHECKLISTS.find((l) => l.id === id) ?? null;

// Défi chronométré (lot 12) : de la première action de mise en route (liste « Avant la mise en route » ouverte moteur
// arrêté au parking) jusqu'à l'envol ; listes de la suite : avant-mise-en-route -> mise-en-route -> avant-decollage ->
// decollage (jusqu'à la rotation)
export const CHALLENGE_LISTS = ['avant-mise-en-route', 'mise-en-route', 'avant-decollage', 'decollage'];

// Une liste en cours : état de chaque élément
//   'attente' : pas encore fait ; 'auto' : coché seul ; 'manuel' : coché à la main ; skipped : l'élément suivant a été
//   fait avant lui (signalé en couleur, puis coché quand il est fait : skipped reste vrai, « fait en retard »)
export class ChecklistRun {
    constructor(list) {
        this.list = list;
        this.state = list.items.map(() => ({ status: 'attente', skipped: false, memory: {} }));
    }

    get id() { return this.list.id; }

    // Premier élément pas encore fait (-1 : liste terminée)
    get current() {
        return this.state.findIndex((s) => s.status === 'attente');
    }

    get complete() {
        return this.current === -1;
    }

    get skipped() {
        return this.state.filter((s) => s.skipped).length;
    }

    // Un pas : éléments à détection automatique cochés quand leur état est atteint (gardés cochés ensuite, comme sur une
    // vraie liste : une ligne lue et faite ne se défait pas). Rend les indices cochés à ce pas
    tick(c) {
        const done = [];
        const first = !this._ticked;
        this._ticked = true;
        this.list.items.forEach((it, i) => {
            const s = this.state[i];
            if (s.status !== 'attente' || !it.check) return;
            if (it.check(c, s.memory)) {
                s.status = 'auto';
                s.initial = first;   // (déjà en place à l'ouverture de la liste : ne fait sauter aucun élément)
                done.push(i);
            }
        });
        if (done.length) this._markSkipped();
        return done;
    }

    // Cochage manuel (ou décochage d'un élément coché à la main)
    toggle(i) {
        const s = this.state[i];
        if (!s) return;
        if (s.status === 'attente') s.status = 'manuel';
        else if (s.status === 'manuel') s.status = 'attente';
        this._markSkipped();
    }

    // Élément détectable encore à faire avant un élément fait par le pilote : sauté. (Un élément qui se coche à la main
    // n'est jamais « sauté » : le pilote le lit et le coche quand il veut ; un élément déjà en place à l'ouverture de la
    // liste, sélecteur déjà sur BOTH par exemple, n'est pas une action du pilote)
    _markSkipped() {
        let lastDone = -1;
        this.state.forEach((s, i) => { if (s.status !== 'attente' && !s.initial) lastDone = i; });
        this.state.forEach((s, i) => { if (i < lastDone && s.status === 'attente' && this.list.items[i].check) s.skipped = true; });
    }
}

// Carnet des listes du vol : liste ouverte, listes d'urgence ouvertes d'elles-mêmes, défi
export class ChecklistBook {
    constructor() {
        this.runs = new Map();
        this.open = null;         // id de la liste affichée
        this.challenge = null;    // { start, end, running, skipped }
        this._triggered = new Set();
        this.time = 0;
    }

    run(id) {
        if (!this.runs.has(id)) {
            const list = checklistById(id);
            if (!list) return null;
            this.runs.set(id, new ChecklistRun(list));
        }
        return this.runs.get(id);
    }

    show(id) {
        this.open = id && checklistById(id) ? id : null;
        if (this.open) this.run(this.open);
        return this.open;
    }

    // Nouveau vol (départ, réinitialisation) : tout recommence
    reset() {
        this.runs.clear();
        this.open = null;
        this.challenge = null;
        this._triggered.clear();
        this.time = 0;
    }

    // Liste d'urgence demandée de l'extérieur (pannes programmables du lot 11 : la liste de la panne s'ouvre d'elle-même)
    openFor(id) {
        const list = checklistById(id);
        if (!list) return null;
        this.runs.set(id, new ChecklistRun(list));
        this.open = id;
        return id;
    }

    // Défi : départ moteur arrêté au sol ; rend false si la situation ne le permet pas
    startChallenge(c) {
        if (c.sys.running || !c.onGround || c.airborne) return false;
        for (const id of CHALLENGE_LISTS) this.runs.set(id, new ChecklistRun(checklistById(id)));
        this.open = CHALLENGE_LISTS[0];
        this.challenge = { start: this.time, end: null, running: true, skipped: 0, incomplete: 0 };
        return true;
    }

    get challengeSeconds() {
        const ch = this.challenge;
        if (!ch) return null;
        return (ch.end ?? this.time) - ch.start;
    }

    // Un pas (dt en s) : listes cochées, listes d'urgence ouvertes (front montant), défi. Rend les événements du pas :
    // { checked: [{ list, index }], opened: id | null, challengeDone: { seconds, skipped, incomplete } | null }
    tick(c, dt) {
        this.time += dt;
        const ctx = { ...c, dt };
        const events = { checked: [], opened: null, challengeDone: null };
        // Urgences : ouverte à l'apparition de la situation, une fois tant qu'elle dure
        for (const list of CHECKLISTS) {
            if (!list.trigger) continue;
            const on = list.trigger(ctx);
            if (on && !this._triggered.has(list.id)) {
                this._triggered.add(list.id);
                this.openFor(list.id);
                events.opened = list.id;
            } else if (!on) this._triggered.delete(list.id);
        }
        // Liste affichée : cochage automatique. (Seulement elle : une liste se juge à partir du moment où le pilote l'ouvre ;
        // ce qui est en place à ce moment, avionique allumée après la mise en route par exemple, ne fait rien sauter)
        if (this.open) {
            const run = this.run(this.open);
            for (const index of run?.tick(ctx) ?? []) events.checked.push({ list: this.open, index });
        }
        // Défi : liste suivante affichée quand celle-ci est faite ; fin à l'envol
        const ch = this.challenge;
        if (ch?.running) {
            const k = CHALLENGE_LISTS.indexOf(this.open);
            if (k >= 0 && k < CHALLENGE_LISTS.length - 1 && this.run(this.open).complete) {
                this.open = CHALLENGE_LISTS[k + 1];
                for (const index of this.run(this.open).tick(ctx)) events.checked.push({ list: this.open, index });
            }
            if (c.airborne && !c.onGround) {
                ch.running = false;
                ch.end = this.time;
                const runs = CHALLENGE_LISTS.map((id) => this.run(id));
                ch.skipped = runs.reduce((n, r) => n + r.skipped, 0);
                // (éléments restés à faire à l'envol, hors fin de la liste du décollage qui se fait en l'air)
                ch.incomplete = runs.slice(0, -1).reduce((n, r) => n + r.state.filter((s) => s.status === 'attente').length, 0);
                events.challengeDone = { seconds: ch.end - ch.start, skipped: ch.skipped, incomplete: ch.incomplete };
            }
        }
        return events;
    }
}

// Temps du défi lisible : « 4 min 07 s »
export function formatChallenge(seconds) {
    const s = Math.max(0, Math.round(seconds));
    const m = Math.floor(s / 60);
    return m ? `${m} min ${String(s % 60).padStart(2, '0')} s` : `${s} s`;
}
