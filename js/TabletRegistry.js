// Interface tablette (à la manière d'Infinite Flight) : REGISTRE UNIQUE de ce qu'elle propose.
// Boutons principaux (colonne sur le côté) -> catégories -> tuiles (grille de 3 colonnes dans un panneau déplaçable).
// L'affichage (TabletPanels.js) est construit entièrement à partir de ce registre : ajouter une catégorie ou une tuile
// = ajouter une entrée ici, sans toucher au code d'affichage.
//
// Seules des fonctions qui existent déjà dans le simulateur sont branchées ici (barre de menus et ses menus, menu
// Commandes, commandes de la cabine, raccourcis clavier) : elles arrivent par l'objet sim (voir simulator.js,
// tabletApi). Pilote automatique KAP 140 (Cessna) : catégorie PILOTE AUTO du bouton RADIO.
//
// Tuile : { id, label, type, ... }
//   type 'button' : action()                      appui = action ; value() facultatif (texte affiché sous le nom)
//   type 'toggle' : action(), value() -> booléen  appui = bascule ; affiche ON / OFF (ou states: [texte off, texte on])
//   type 'value'  : value() -> texte              step(sens) facultatif : boutons − / + ; action() facultatif : appui
//   type 'hold'   : press(), release()            agit tant que le doigt reste posé (parler à la radio, freins)
// Catégorie : { id, label, tiles: [...] }, ou { id, label, element() } : contenu existant du simulateur affiché tel quel
// (menus Météo, Profil, En ligne : leurs réglages ne sont écrits qu'une fois) ; bouton principal : { id, label, categories }

const pct = (v) => `${Math.round(v * 100)} %`;

function tabletRegistry(sim) {
    const { controls } = sim;
    const cockpit = (id, step = 1) => () => sim.useControl({ id }, step);
    const sw = (id, label) => ({ id: `switch-${id}`, label, type: 'toggle', action: cockpit(`switch:${id}`), value: () => sim.systems.switches[id] });

    // Interface iPad : pas de barre de menus en haut (elle faisait doublon avec ces panneaux). Tout ce qu'elle proposait
    // est ici, une seule fois ; le reste est sur les commandes tactiles (Vue, Centrer, Volets, Trim, Freins) ou dans les
    // panneaux de l'écran de vol (VOR : OBS et « Vers balise » ; bouton « ILS disponible »)
    return [
        {
            id: 'sol', label: 'SOL', categories: [
                {
                    id: 'depart', label: 'DÉPART', tiles: [
                        { id: 'reset', label: 'RÉINITIALISER', type: 'button', action: () => sim.click('reset') },
                        { id: 'changer-depart', label: 'CHANGER DE DÉPART', type: 'button', action: () => sim.click('depart') },
                        { id: 'hangar', label: 'HANGAR (CHANGER D’AVION)', type: 'button', action: () => sim.click('retour-hangar') },
                        { id: 'aerodrome', label: 'CHANGER D’AÉRODROME', type: 'button', action: () => sim.click('retour-aerodrome') },
                        { id: 'multijoueur', label: 'MULTIJOUEUR (ÉQUIPE)', type: 'button', action: () => sim.click('online-multi') },
                        { id: 'frein-parking', label: 'FREIN DE PARKING', type: 'toggle', action: cockpit('brake'), value: () => controls.parkingBrake, states: ['DESSERRÉ', 'SERRÉ'] },
                        { id: 'vols', label: 'MES VOLS / DÉBRIEFING', type: 'button', action: () => sim.click('vols') },
                        { id: 'quitter', label: 'QUITTER LA PARTIE', type: 'button', action: () => sim.click('quitter-partie'), danger: true },
                    ],
                },
                {
                    id: 'avion', label: 'AVION', tiles: [
                        { id: 'masse', label: 'MASSE ET CENTRAGE', type: 'button', action: () => sim.click('masse-bouton') },
                        // Check-list du Cessna (lot 12) : panneau en surimpression, défi chronométré (autres appareils : sans effet)
                        { id: 'checklist', label: 'CHECK-LIST', type: 'toggle', action: () => sim.checklist().toggle(), value: () => sim.checklist().visible },
                        { id: 'checklist-defi', label: 'DÉFI CHECK-LIST', type: 'button', action: () => sim.checklist().startChallenge() },
                        // Pannes programmables de l'appareil piloté (lot 11 : fenêtre du menu Commandes, FailuresWindow.js)
                        { id: 'pannes', label: 'PANNES…', type: 'button', action: () => sim.click('pannes') },
                    ],
                },
                { id: 'profil', label: 'LIVRÉE ET IMMAT.', element: () => sim.menuContent('profil') },
            ],
        },
        {
            id: 'systemes', label: 'SYSTÈMES', categories: [
                {
                    id: 'electrique', label: 'ÉLECTRIQUE', tiles: [
                        sw('masterBat', 'MASTER BAT'),
                        sw('masterAlt', 'MASTER ALT'),
                        sw('avionics', 'AVIONIQUE 1'),
                        sw('avionics2', 'AVIONIQUE 2'),
                    ],
                },
                {
                    id: 'feux', label: 'FEUX', tiles: [
                        sw('beacon', 'BCN'),
                        sw('land', 'LAND'),
                        sw('taxi', 'TAXI'),
                        sw('nav', 'NAV'),
                        sw('strobe', 'STROBE'),
                        { id: 'eclairage-instruments', label: 'ÉCLAIRAGE INSTR.', type: 'value', value: () => pct(sim.systems.panelLights), step: (s) => sim.useControl({ id: 'panelLights' }, s) },
                        { id: 'plafonnier', label: 'PLAFONNIER', type: 'value', value: () => pct(sim.systems.domeLight), step: (s) => sim.useControl({ id: 'domeLight' }, s, true) },
                    ],
                },
                {
                    id: 'moteur', label: 'MOTEUR', tiles: [
                        { id: 'magnetos', label: 'MAGNÉTOS', type: 'value', value: () => sim.MAGNETOS[sim.systems.magnetos], step: (s) => sim.useControl({ id: 'mags' }, s) },
                        { id: 'mixture', label: 'MIXTURE', type: 'value', value: () => pct(sim.systems.mixture), step: (s) => sim.useControl({ id: 'mixture' }, s) },
                        { id: 'amorceur', label: 'AMORCEUR', type: 'button', action: cockpit('primer'), value: () => `${sim.systems.primeStrokes ?? 0} coup(s)` },
                        { id: 'selecteur', label: 'SÉLECTEUR CARB.', type: 'value', value: () => sim.FUEL_SELECTOR[sim.systems.fuelSelector], step: (s) => sim.useControl({ id: 'fuelSelector' }, s) },
                        { id: 'robinet', label: 'ROBINET CARB.', type: 'toggle', action: cockpit('fuelShutoff'), value: () => !sim.systems.fuelShutoff, states: ['FERMÉ', 'OUVERT'] },
                        sw('pitotHeat', 'RÉCHAUF. PITOT'),
                        sw('carbHeat', 'RÉCHAUF. CARBU'),
                    ],
                },
                {
                    // F-15 : mise en route (BATT, JFS, ENG MASTER, lancement), train, aérofrein, verrière, phares
                    id: 'f15', label: 'F-15', tiles: [
                        ...[['battery', 'BATT'], ['masterL', 'ENG MASTER G'], ['masterR', 'ENG MASTER D'], ['genL', 'GÉNÉ. G'], ['genR', 'GÉNÉ. D']].map(([id, label]) => (
                            { id: `jet-${id}`, label, type: 'toggle', action: () => sim.jetCommand(id), value: () => sim.jetSystems.switches[id] })),
                        { id: 'jet-jfs', label: 'JFS', type: 'toggle', action: () => sim.jetCommand('jfs'), value: () => sim.jetSystems.jfsRunning, states: ['ARRÊTÉ', 'EN MARCHE'] },
                        { id: 'jet-crank-l', label: 'LANCER RÉAC. G', type: 'button', action: () => sim.jetCommand('crankL'), value: () => `${Math.round(sim.jetSystems.engines[0].n2)} %` },
                        { id: 'jet-crank-r', label: 'LANCER RÉAC. D', type: 'button', action: () => sim.jetCommand('crankR'), value: () => `${Math.round(sim.jetSystems.engines[1].n2)} %` },
                        { id: 'jet-gear', label: 'TRAIN', type: 'toggle', action: () => sim.jetCommand('gear'), value: () => sim.jetGear(), states: ['RENTRÉ', 'SORTI'] },
                        { id: 'jet-speedbrake', label: 'AÉROFREIN', type: 'toggle', action: () => sim.jetCommand('speedbrake'), value: () => sim.jetSpeedbrake(), states: ['RENTRÉ', 'SORTI'] },
                        { id: 'jet-canopy', label: 'VERRIÈRE', type: 'toggle', action: () => sim.jetCommand('canopy'), value: () => sim.jetSystems.switches.canopy, states: ['FERMÉE', 'OUVERTE'] },
                        { id: 'jet-lights', label: 'PHARES', type: 'button', action: () => sim.jetCommand('lights'), value: () => (sim.jetSystems.switches.land ? 'ATTERR.' : sim.jetSystems.switches.taxi ? 'ROULAGE' : 'ÉTEINTS') },
                    ],
                },
                {
                    // R44 : mise en route (MASTER BATT, mixture, clé, embrayage, poignée des gaz, régulateur), feux ;
                    // régimes moteur et rotor (le collectif est la manette des gaz tactile)
                    id: 'r44', label: 'R44', tiles: [
                        ...[['masterBat', 'MASTER BATT'], ['clutch', 'CLUTCH'], ['governor', 'GOVERNOR'], ['alternator', 'ALT']].map(([id, label]) => (
                            { id: `r44-${id}`, label, type: 'toggle', action: () => sim.heliCommand(id), value: () => sim.heliSystems.switches[id] })),
                        { id: 'r44-key', label: 'CLÉ (+ : START)', type: 'value', value: () => ['OFF', 'R', 'L', 'BOTH', 'START'][sim.heliSystems.key], step: (s) => sim.heliCommand('key', s) },
                        { id: 'r44-mixture', label: 'MIXTURE', type: 'toggle', action: () => sim.heliCommand('mixture'), value: () => sim.heliSystems.mixture > 0.5, states: ['COUPÉE', 'RICHE'] },
                        // Disjoncteur CLUTCH (lot 11 : panne clutch, POH R44 II p. 3-9 ; pas de commande dans la cabine du jeu)
                        { id: 'r44-clutch-breaker', label: 'DISJ. CLUTCH', type: 'toggle', action: () => sim.heliCommand('clutchBreaker'), value: () => sim.heliSystems.clutchBreaker, states: ['TIRÉ', 'ENFONCÉ'] },
                        { id: 'r44-grip', label: 'POIGNÉE DES GAZ', type: 'value', value: () => pct(sim.heliSystems.grip), step: (s) => sim.heliSystems.setGrip(sim.heliSystems.grip + 0.05 * s) },
                        { id: 'r44-rpm', label: 'MOTEUR / ROTOR', type: 'button', action: () => {},
                            value: () => `${Math.round(sim.heliSystems.enginePercent)} / ${Math.round(sim.heliModel.rotorPercent)} %` },
                        ...[['nav', 'NAV'], ['strobe', 'ANTICOLL.'], ['land', 'PHARES']].map(([id, label]) => (
                            { id: `r44-${id}`, label, type: 'toggle', action: () => sim.heliCommand(id), value: () => sim.heliSystems.switches[id] })),
                    ],
                },
                {
                    id: 'nav', label: 'NAV ET VUE', tiles: [
                        { id: 'vor-ils', label: 'VOR / ILS', type: 'toggle', action: () => sim.toggleNavPanels(), value: () => sim.navPanelsShown(), states: ['MASQUÉS', 'AFFICHÉS'] },
                        { id: 'camera', label: 'CAMÉRA CABINE', type: 'value', value: () => String(sim.cabinView()), step: (s) => sim.stepCabinView(s) },
                        // (lot 16 : poursuite, tour, seuil, fixe, joueurs suivis ; comme la touche F2)
                        { id: 'camera-ext', label: 'CAMÉRA EXTÉRIEURE', type: 'value', value: () => sim.exteriorCamera(), step: (s) => sim.stepExteriorCamera(s) },
                    ],
                },
            ],
        },
        {
            id: 'radio', label: 'RADIO', categories: [
                {
                    id: 'tour', label: 'TOUR', tiles: [
                        { id: 'fenetre-radio', label: 'FENÊTRE RADIO', type: 'toggle', action: () => sim.toggleAtc(), value: () => sim.atcOpen(), states: ['FERMÉE', 'OUVERTE'] },
                        { id: 'frequence', label: 'FRÉQUENCE', type: 'value', value: () => sim.atcStation() },
                        { id: 'parler', label: 'PARLER (JOUEURS)', type: 'hold', press: () => sim.setTalking(true), release: () => sim.setTalking(false) },
                    ],
                },
                {
                    // KAP 140 : mêmes boutons que la façade (cockpit 'kap:…'), curseur de cap et présélection d'altitude
                    id: 'pilote-auto', label: 'PILOTE AUTO', tiles: [
                        { id: 'kap-ap', label: 'AP', type: 'toggle', action: cockpit('kap:ap'), value: () => sim.kap.engaged, states: ['OFF', 'ENGAGÉ'] },
                        { id: 'kap-hdg', label: 'HDG', type: 'button', action: cockpit('kap:hdg'), value: () => sim.kap.lateral ?? '—' },
                        { id: 'kap-nav', label: 'NAV', type: 'button', action: cockpit('kap:nav'), value: () => sim.kap.lateralArm ? `${sim.kap.lateralArm} ARM` : '' },
                        { id: 'kap-apr', label: 'APR', type: 'button', action: cockpit('kap:apr') },
                        { id: 'kap-rev', label: 'REV', type: 'button', action: cockpit('kap:rev') },
                        { id: 'kap-alt', label: 'ALT', type: 'button', action: cockpit('kap:alt'), value: () => sim.kap.vertical ?? '—' },
                        { id: 'kap-vs', label: 'VS (UP / DN)', type: 'value', value: () => `${sim.kap.vsTarget} ft/min`, step: (s) => sim.useControl({ id: s > 0 ? 'kap:up' : 'kap:dn' }, 1) },
                        { id: 'kap-sel', label: 'ALTITUDE CHOISIE', type: 'value', value: () => `${sim.kap.selected} ft`, step: (s) => sim.useControl({ id: 'kap:sel:inner' }, s, true) },
                        { id: 'kap-arm', label: 'ARM', type: 'toggle', action: cockpit('kap:arm'), value: () => sim.kap.altArm },
                        { id: 'kap-cap', label: 'CURSEUR DE CAP', type: 'value', value: () => `${Math.round(sim.hdgBug())}°`, step: (s) => sim.useControl({ id: 'hdgBug' }, s * 5, true) },
                        { id: 'kap-disc', label: 'A/P DISC', type: 'button', action: cockpit('kap:disc') },
                    ],
                },
                { id: 'en-ligne', label: 'EN LIGNE', element: () => sim.menuContent('online') },
            ],
        },
        {
            id: 'affichage', label: 'AFFICHAGE', categories: [
                { id: 'meteo', label: 'MÉTÉO', element: () => sim.menuContent('météo') },
                {
                    id: 'ecran', label: 'ÉCRAN', tiles: [
                        { id: 'carte', label: 'CARTE', type: 'toggle', action: () => sim.toggleMap(), value: () => sim.mapOpen(), states: ['FERMÉE', 'OUVERTE'] },
                        { id: 'photo', label: 'MODE PHOTO', type: 'button', action: () => sim.togglePhotoMode() },
                        { id: 'parametres', label: 'PARAMÈTRES', type: 'button', action: () => sim.openSettings() },
                        { id: 'peripheriques', label: 'PÉRIPHÉRIQUES', type: 'button', action: () => sim.openDevices() },
                    ],
                },
            ],
        },
    ];
}

export { tabletRegistry };
