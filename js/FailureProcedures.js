// Procédures d'urgence des pannes programmables (lot 11, étape 3a) : texte court en français et en anglais, affiché par
// le bouton « Procédure » de la fenêtre Pannes (FailuresWindow.js, petite fenêtre lisible en vol). Module pur (ni DOM ni
// three.js), testé par tests/failure-procedures.test.js : chaque panne du catalogue de chaque appareil (Failures.js) a
// une entrée ici, avec sa source, sa page et son degré de lecture (docs/lot-11-sources.md, section 0) :
// - 'relu' : texte du document officiel lu page par page (AFH, IFH, PHAK de la FAA ; POH R44 II de Robinson) ;
// - 'OCR' : POH 172P (1981) lu par l'OCR de la copie ManualsLib, scan non relu ;
// - 'non relu' : aucune source primaire relue (choix du jeu, ou F-15 : manuel T.O. 1F-15A-1 non public).
// Le degré d'une procédure est celui de sa source la plus faible. Une étape qui ne vient pas de la source citée est
// marquée « (jeu) » dans son texte.
//
// Entrée : { title: { fr, en }, steps: [{ fr, en }], source, reading, publicProcedure } ; publicProcedure faux : le F-15
// n'a pas de procédure publique (T.O. 1F-15A-1 non public), le texte est un conseil du jeu, non relu, dit comme tel.
// controls (facultatif) : commandes du jeu proposées sous la procédure (R44 : disjoncteur CLUTCH, sans commande en cabine).

const s = (fr, en) => ({ fr, en });

const POH172 = 'POH Cessna 172P 1981';
const R44 = 'POH Robinson R44 II (RTR 462)';

const PROCEDURES = {
    c172: {
        alternator: {
            title: s('Voyant LOW VOLTAGE en vol (ampèremètre en décharge)', 'Low-voltage light illuminates during flight (ammeter indicates discharge)'),
            steps: [
                s('AVIONICS (interrupteur avionique) : OFF', 'Avionics power switch: OFF'),
                s('Disjoncteur de l\'alternateur : vérifier enclenché', 'Alternator circuit breaker: CHECK IN'),
                s('MASTER (les deux côtés) : OFF, puis ON', 'Master switch (both sides): OFF, then ON'),
                s('Voyant LOW VOLTAGE : vérifier éteint ; AVIONICS : ON', 'Low-voltage light: CHECK OFF; avionics power switch: ON'),
                s('Voyant rallumé : MASTER ALT OFF, tout le non-essentiel coupé (phares, réchauffe Pitot, radio non utile), vol à terminer dès que possible',
                    'Light illuminates again: alternator OFF, nonessential radio and electrical equipment OFF, terminate flight as soon as practical'),
                s('Batterie gardée pour les volets ; prévoir un atterrissage sans volets', 'Save the battery for the flaps; plan a no-flap landing'),
            ],
            source: `${POH172} p. 3-9, 3-18 (OCR ManualsLib, scan non relu) ; AFH FAA-H-8083-3C p. 18-14 (relu)`,
            reading: 'OCR',
        },
        battery: {
            title: s('Batterie hors service', 'Battery failure'),
            steps: [
                s('Le POH 172P n\'a pas de procédure : le réseau tient tant que l\'alternateur débite (jeu)', 'No checklist in the 172P POH: the bus stays powered while the alternator charges (game)'),
                s('Ne pas couper MASTER ALT ni arrêter le moteur : plus de démarrage possible (jeu)', 'Do not switch the alternator off nor stop the engine: no restart possible (game)'),
                s('Se poser dès que possible (jeu)', 'Land as soon as practical (game)'),
            ],
            source: `aucune check-list (${POH172} muet) ; conseil du jeu (décision du lot 11)`,
            reading: 'non relu',
        },
        vacuum: {
            title: s('Panne de dépression (horizon et conservateur)', 'Vacuum failure (attitude and heading indicators)'),
            steps: [
                s('Jauge SUCTION hors de l\'arc vert (4,5-5,4 inHg) : horizon et conservateur non fiables', 'Suction gauge out of the green arc (4.5-5.4 inHg): attitude and heading indicators unreliable'),
                s('Identifier : comparer horizon, coordonnateur de virage (électrique) et variomètre', 'Identify: compare attitude indicator, turn coordinator (electric) and vertical speed indicator'),
                s('Masquer les instruments en panne ; voler au coordonnateur, à l\'altimètre, au badin et au compas (panneau partiel)',
                    'Cover the failed instruments; fly on turn coordinator, altimeter, airspeed indicator and compass (partial panel)'),
                s('Prévenir le contrôle ; se poser dès que possible', 'Advise ATC; land as soon as practical'),
            ],
            source: 'IFH FAA-H-8083-15B p. 11-7 (relu) ; arc vert : POH 172P fig. 2-3 p. 2-6 (OCR ManualsLib, scan non relu) ; pas de check-list dans le POH 172P',
            reading: 'OCR',
        },
        magneto: {
            title: s('Magnéto défaillante (ratés soudains)', 'Magneto malfunction (sudden roughness)'),
            steps: [
                s('Clé : de BOTH sur L, puis sur R, pour trouver la magnéto fautive', 'Ignition switch: from BOTH to L, then to R, to identify the faulty magneto'),
                s('Essayer d\'autres régimes, enrichir : voir si BOTH reste possible', 'Try different power settings and enrich the mixture: check whether BOTH can be kept'),
                s('Sinon : clé sur la bonne magnéto, rejoindre l\'aérodrome le plus proche', 'If not: switch to the good magneto and proceed to the nearest airport'),
            ],
            source: `${POH172} p. 3-16 (OCR ManualsLib, scan non relu)`,
            reading: 'OCR',
        },
        engine: {
            title: s('Panne moteur en vol', 'Engine failure during flight'),
            steps: [
                s('Vitesse : 65 KIAS', 'Airspeed: 65 KIAS'),
                s('Réchauffe carburateur : ON ; robinet : BOTH ; mixture : RICH', 'Carburetor heat: ON; fuel selector: BOTH; mixture: RICH'),
                s('Clé : BOTH (START si l\'hélice est arrêtée) ; amorceur : rentré et verrouillé', 'Ignition switch: BOTH (or START if propeller stopped); primer: IN and LOCKED'),
                s('Pas de redémarrage : atterrissage sans moteur, 65 KIAS volets rentrés, 60 KIAS volets sortis', 'No restart: emergency landing without engine power, 65 KIAS flaps up, 60 KIAS flaps down'),
                s('Mixture IDLE CUT-OFF, robinet OFF, clé OFF, volets à la demande, MASTER OFF, portes déverrouillées avant le toucher',
                    'Mixture idle cut-off, fuel selector OFF, ignition OFF, flaps as required, master OFF, doors unlatched prior to touchdown'),
            ],
            source: `${POH172} p. 3-4 (OCR ManualsLib, scan non relu)`,
            reading: 'OCR',
        },
        enginePartial: {
            title: s('Moteur qui tourne mal ou perte de puissance', 'Rough engine operation or loss of power'),
            steps: [
                s('Réchauffe carburateur : plein ON (perte lente de régime : givrage)', 'Carburetor heat: full ON (gradual loss of RPM: carburetor ice)'),
                s('Clé : de BOTH sur L ou R un instant (bougies ou magnéto)', 'Ignition switch: BOTH to L or R momentarily (spark plugs or magneto)'),
                s('Mixture : appauvrir au réglage de croisière ; si ça persiste, essayer plus riche', 'Mixture: lean to the cruise setting; if roughness persists, try richer'),
                s('Rejoindre l\'aérodrome le plus proche, prêt à une panne totale', 'Proceed to the nearest airport, ready for a total failure'),
            ],
            source: `${POH172} p. 3-16 (OCR ManualsLib, scan non relu)`,
            reading: 'OCR',
        },
        oilPressure: {
            title: s('Pression d\'huile basse', 'Low oil pressure'),
            steps: [
                s('Température d\'huile : vérifier. Normale : manomètre ou clapet probable, se poser au plus proche pour voir',
                    'Oil temperature: check. Normal: gauge or relief valve likely, land at the nearest airport to inspect'),
                s('Pression à zéro et température qui monte : panne moteur imminente', 'Total loss of pressure with rising oil temperature: engine failure imminent'),
                s('Puissance : réduire tout de suite ; choisir un champ pour un atterrissage forcé', 'Power: reduce immediately; select a field for a forced landing'),
                s('N\'utiliser que la puissance juste nécessaire pour atteindre le point de toucher', 'Use only the minimum power required to reach the desired touchdown spot'),
            ],
            source: `${POH172} p. 3-16/3-17, arcs fig. 2-3 p. 2-6 (OCR ManualsLib, scan non relu)`,
            reading: 'OCR',
        },
        carbIce: {
            title: s('Givrage du carburateur', 'Carburetor icing'),
            steps: [
                s('Signes : perte lente de régime, puis moteur qui tourne mal', 'Signs: gradual loss of RPM, then engine roughness'),
                s('Gaz : plein ; réchauffe carburateur : plein ON jusqu\'à ce que le moteur tourne rond', 'Throttle: full; carburetor heat: full ON until the engine runs smoothly'),
                s('Chute de régime à la réchauffe (75 à 150 tr/min), ratés pendant la fonte : 15 s au moins', 'RPM drop when heat is applied (75 to 150 RPM), roughness while the ice melts: 15 s at least'),
                s('Sans réchauffe, le moteur finit par s\'arrêter (jeu : vers 15 min)', 'Without heat, the engine eventually stops (game: about 15 min)'),
            ],
            source: `${POH172} p. 3-16, 7-15 (OCR ManualsLib, scan non relu) ; CAA Safety Sense Leaflet 14 p. 8 ; durée jusqu'à l'arrêt : CarbIcing.js, non relu`,
            reading: 'OCR',
        },
        pitot: {
            title: s('Prise Pitot bouchée', 'Blocked pitot tube'),
            steps: [
                s('Signe : le badin suit l\'altitude (monte en montée, baisse en descente, fixe en palier)', 'Sign: the airspeed indicator follows altitude (rises in a climb, falls in a descent, steady in level flight)'),
                s('Réchauffe Pitot (PITOT HT) : ON', 'Pitot heat: ON'),
                s('Ne plus se fier au badin ; voler à l\'assiette et à la puissance connues (jeu)', 'Disregard the airspeed indicator; fly known pitch attitude and power (game)'),
                s('Insectes : la réchauffe n\'y peut rien', 'Insects: pitot heat will not clear it'),
            ],
            source: 'PHAK FAA-H-8083-25 p. 8-10/8-11, IFH FAA-H-8083-15B p. 5-3 (relu) ; pas de check-list dans le POH 172P',
            reading: 'relu',
        },
        static: {
            title: s('Prise statique bouchée', 'Static source blockage'),
            steps: [
                s('Signes : altimètre figé, variomètre à zéro, badin faux (trop bas au-dessus du blocage, trop haut au-dessous)',
                    'Signs: altimeter frozen, vertical speed indicator at zero, airspeed wrong (low above the blockage altitude, high below)'),
                s('Prise statique de secours : tirer ON (sous la manette des gaz)', 'Alternate static source valve: PULL ON (below the throttle)'),
                s('Badin : corriger d\'après la table de la section 5 (prise de secours) ; altimètre un peu haut', 'Airspeed: consult the calibration table in section 5 (alternate static); altimeter reads slightly high'),
            ],
            source: `${POH172} p. 3-8, 7-32, fig. 5-1 f. 2 p. 5-9 (OCR ManualsLib, scan non relu) ; PHAK p. 8-11, IFH p. 5-3 (relu)`,
            reading: 'OCR',
        },
        instrument: {
            title: s('Instrument en panne', 'Instrument failure'),
            steps: [
                s('Repérer l\'incohérence : comparer horizon, coordonnateur, variomètre, altimètre et badin', 'Spot the disagreement: compare attitude indicator, turn coordinator, VSI, altimeter and airspeed indicator'),
                s('Masquer l\'instrument fautif ; voler sur les autres', 'Cover the failed instrument; fly on the others'),
                s('Essayer de le rétablir (alimentation, source de secours) ; prévenir le contrôle', 'Try to restore it (power source, alternate source); advise ATC'),
            ],
            source: 'IFH FAA-H-8083-15B p. 11-7 (relu)',
            reading: 'relu',
        },
        flapsJam: {
            title: s('Volets bloqués', 'Flaps jammed'),
            steps: [
                s('Levier des volets : sur la position des volets, ne plus le manœuvrer (jeu)', 'Flap lever: set to the flaps\' actual position, leave it there (game)'),
                s('Approche sans volets : assiette plus cabrée, tour de piste plus large et plus long', 'No-flap approach: higher pitch attitude, wider and longer traffic pattern'),
                s('Distance d\'atterrissage jusqu\'à +50 % ; flottement à l\'arrondi, ne pas forcer l\'avion au sol', 'Landing distance up to 50 % longer; expect float in the flare, do not force the airplane onto the runway'),
            ],
            source: 'AFH FAA-H-8083-3C p. 18-10/18-11 (relu)',
            reading: 'relu',
        },
        flapsSplit: {
            title: s('Volets dissymétriques', 'Asymmetric (split) flaps'),
            steps: [
                s('Roulis vers l\'aile qui a le moins de volet : contrer aux ailerons (presque à fond aux faibles vitesses)', 'Roll toward the wing with less flap: counter with aileron (nearly full at low speed)'),
                s('Lacet vers le volet sorti : contrer au palonnier (commandes croisées)', 'Yaw toward the extended flap: counter with rudder (crossed controls)'),
                s('Levier des volets : ramener vers 0', 'Flap lever: back toward up'),
                s('Approche plus rapide, pas de vent de travers du côté du volet sorti, toucher sans arrondi excessif',
                    'Faster approach, no crosswind from the side of the extended flap, touch down without excessive flare'),
            ],
            source: 'AFH FAA-H-8083-3C p. 18-11 (relu)',
            reading: 'relu',
        },
        com1: {
            title: s('Panne de la COM 1', 'COM 1 failure'),
            steps: [
                s('Micro (boîte audio, MIC) : passer sur COM 2', 'Microphone selector (audio panel, MIC): COM 2'),
                s('Plus aucune radio : en VFR, continuer en VFR et se poser dès que possible ; transpondeur 7600 (non traité par le contrôleur du jeu)',
                    'No radio at all: in VFR, remain VFR and land as soon as practical; squawk 7600 (not handled by the game\'s controller)'),
            ],
            source: 'IFH FAA-H-8083-15B p. 11-8 (relu) ; COM seule en panne : décision du jeu',
            reading: 'relu',
        },
        com2: {
            title: s('Panne de la COM 2', 'COM 2 failure'),
            steps: [
                s('Micro (boîte audio, MIC) : passer sur COM 1', 'Microphone selector (audio panel, MIC): COM 1'),
                s('Plus aucune radio : en VFR, continuer en VFR et se poser dès que possible ; transpondeur 7600 (non traité par le contrôleur du jeu)',
                    'No radio at all: in VFR, remain VFR and land as soon as practical; squawk 7600 (not handled by the game\'s controller)'),
            ],
            source: 'IFH FAA-H-8083-15B p. 11-8 (relu) ; COM seule en panne : décision du jeu',
            reading: 'relu',
        },
        transponder: {
            title: s('Panne du transpondeur', 'Transponder failure'),
            steps: [
                s('Lampe REPLY éteinte : le contrôleur ne vous voit plus au radar et le signale (jeu)', 'REPLY light off: the controller loses your radar return and says so (game)'),
                s('Prévenir le contrôle à la radio ; continuer le vol (jeu)', 'Advise ATC by radio; continue the flight (game)'),
            ],
            source: `aucune check-list (${POH172}, IFH) ; conseil du jeu (décision du lot 11)`,
            reading: 'non relu',
        },
    },
    // F-15C : le manuel de vol (T.O. 1F-15A-1) n'est pas public. Conseils du jeu, non relus, dits comme tels dans la fenêtre
    f15: {
        jetEngine: {
            title: s('Extinction d\'un réacteur', 'Engine flameout'),
            steps: [
                s('Garder la vitesse ; poussée de l\'autre réacteur', 'Maintain airspeed; use the other engine\'s thrust'),
                s('ENG MASTER du côté éteint : OFF (arrêt carburant ; une seule manette des gaz dans le jeu)', 'ENG MASTER of the dead engine: OFF (fuel off; the game has a single throttle)'),
                s('Rallumage : JFS, puis ENG CRANK du côté éteint (si la panne le permet)', 'Relight: JFS, then ENG CRANK on the dead side (if the failure allows it)'),
                s('Se poser dès que possible', 'Land as soon as practical'),
            ],
            source: 'T.O. 1F-15A-1 non public : conseil du jeu, non relu',
            reading: 'non relu',
            publicProcedure: false,
        },
        generator: {
            title: s('Panne de génératrice', 'Generator failure'),
            steps: [
                s('Voyant L ou R GEN : l\'autre génératrice tient le réseau', 'L or R GEN light: the other generator carries the bus'),
                s('Surveiller les voyants ; se poser dès que possible', 'Monitor the warning lights; land as soon as practical'),
            ],
            source: 'T.O. 1F-15A-1 non public : conseil du jeu, non relu',
            reading: 'non relu',
            publicProcedure: false,
        },
        hydraulic: {
            title: s('Panne hydraulique', 'Hydraulic failure'),
            steps: [
                s('Sans pression, les entrées d\'air passent en position haute de secours', 'With pressure lost, the inlets go to the full-up emergency position'),
                s('Commandes dégradées : gestes doux, vitesse modérée (jeu)', 'Degraded controls: smooth inputs, moderate airspeed (game)'),
                s('Plus aucun circuit : commandes quasi perdues (le pilotage aux moteurs de la NASA n\'est pas modélisé)', 'No circuit left: controls nearly lost (NASA\'s throttles-only control is not modelled)'),
                s('Se poser dès que possible (jeu)', 'Land as soon as practical (game)'),
            ],
            source: 'T.O. 1F-15A-1 non public : conseil du jeu, non relu ; entrées d\'air : NASA TM-4590 p. 4 du PDF (relu)',
            reading: 'non relu',
            publicProcedure: false,
        },
    },
    r44: {
        engine: {
            title: s('Panne moteur (au-dessus de 500 ft sol)', 'Power failure above 500 feet AGL'),
            steps: [
                s('Collectif : baisser tout de suite (tenir le régime rotor)', 'Collective: lower immediately to maintain rotor RPM'),
                s('Plané stable vers 70 KIAS ; régime rotor tenu entre 97 et 108 % au collectif', 'Establish a steady glide at about 70 KIAS; keep rotor RPM between 97 and 108 % with collective'),
                s('Choisir le terrain, face au vent si possible ; rallumage seulement si le temps le permet (pas sous 2 000 ft sol)',
                    'Select a landing spot, into the wind if possible; restart only if time permits (not below 2000 ft AGL)'),
                s('Vers 40 ft : arrondi au cyclique ; vers 8 ft : cyclique en avant pour remettre à plat, collectif levé juste avant le toucher',
                    'At about 40 ft: flare with cyclic; at about 8 ft: forward cyclic to level, raise collective just before touchdown'),
            ],
            source: `${R44} p. 3-1 à 3-3 (relu)`,
            reading: 'relu',
        },
        governor: {
            title: s('Régulateur défaillant', 'Governor malfunction'),
            steps: [
                s('Poignée des gaz : la tenir fermement pour surmonter le régulateur', 'Throttle grip: grip firmly to override the governor'),
                s('Régulateur (GOVERNOR) : OFF', 'Governor: OFF'),
                s('Finir le vol aux gaz à la main (régime moteur et rotor surveillés)', 'Complete the flight using manual throttle control'),
            ],
            source: `${R44} p. 3-7 (relu)`,
            reading: 'relu',
        },
        clutch: {
            title: s('Voyant CLUTCH', 'Clutch light'),
            steps: [
                s('Allumé un instant : retension normale des courroies', 'Briefly on: normal belt retensioning'),
                s('Clignote ou reste allumé plus de 10 s : tirer le disjoncteur CLUTCH', 'Flickers or stays on more than 10 s: pull the CLUTCH circuit breaker'),
                s('Se poser dès que possible', 'Land as soon as practical'),
                s('Autres signes de panne de transmission (bruit, vibration, rotor qui ralentit pendant que le moteur accélère) : réduire la puissance, se poser immédiatement, prêt à l\'autorotation',
                    'Other signs of drive system failure (noise, vibration, rotor RPM decaying while engine RPM rises): reduce power and land immediately, ready for autorotation'),
            ],
            source: `${R44} p. 3-1, 3-9 (relu)`,
            reading: 'relu',
            controls: ['clutchBreaker'],
        },
        hydraulic: {
            title: s('Panne hydraulique', 'Hydraulic system failure'),
            steps: [
                s('Signes : commandes dures, retour vibrant possible', 'Indications: stiff controls, possible vibration feedback'),
                s('Interrupteur HYD : vérifier ON ; s\'il l\'est, OFF (pas d\'interrupteur HYD dans le jeu)', 'HYD switch: verify ON; if ON, switch OFF (no HYD switch in the game)'),
                s('Se poser dès que possible', 'Land as soon as practical'),
            ],
            source: `${R44} p. 3-7 (relu)`,
            reading: 'relu',
        },
        alternator: {
            title: s('Voyant ALT', 'ALT light'),
            steps: [
                s('Tension basse, alternateur peut-être en panne : couper l\'équipement non essentiel', 'Low voltage, possible alternator failure: turn off nonessential electrical equipment'),
                s('ALT : OFF, puis ON après 1 s', 'ALT: OFF, then back ON after 1 second'),
                s('Voyant toujours allumé : se poser dès que possible (risque de perdre les compte-tours)', 'Light stays on: land as soon as practical (tachometers may be lost)'),
            ],
            source: `${R44} p. 3-10, 7-12 (relu)`,
            reading: 'relu',
        },
        oilPressure: {
            title: s('Voyant OIL', 'OIL light'),
            steps: [
                s('Compte-tours moteur : vérifier une perte de puissance', 'Engine tachometer: check for power loss'),
                s('Manomètre d\'huile : vérifier', 'Oil pressure gauge: check'),
                s('Perte de pression confirmée : se poser immédiatement (sinon dégâts graves, panne possible)', 'Pressure loss confirmed: land immediately (continued operation causes serious damage, engine failure may occur)'),
            ],
            source: `${R44} p. 3-8 (relu)`,
            reading: 'relu',
        },
    },
};

const READINGS = ['relu', 'OCR', 'non relu'];

// Procédure d'une panne de l'appareil, null si elle n'existe pas (id inconnu). publicProcedure : faux pour le F-15
function procedureFor(aircraft, id) {
    const entry = PROCEDURES[aircraft]?.[id];
    if (!entry) return null;
    return { publicProcedure: true, controls: [], ...entry };
}

// Texte de l'entête de la source pour l'affichage (« Source : … · degré de lecture »)
const READING_LABELS = {
    relu: s('relu dans la source', 'read in the source'),
    OCR: s('lu par OCR, scan non relu', 'read by OCR, scan not checked'),
    'non relu': s('non relu', 'not checked against a primary source'),
};

export { PROCEDURES, READINGS, READING_LABELS, procedureFor };
