// Systèmes du Cessna 172 commandés depuis la cabine (interrupteurs, contacts, mixture, carburant, disjoncteurs) :
// électricité (batterie, alternateur, avionique), moteur (magnétos, démarreur, mixture, alimentation en carburant),
// réservoirs, dépression (instruments gyroscopiques), feux. Le modèle de vol en reçoit la puissance du moteur et
// l'alimentation des volets ; la cabine, les instruments et les feux lisent l'état d'ici.
// Givrage du carburateur et réchauffe (tirette CARB HEAT, switches.carbHeat) : voir CarbIcing.js.
import { CarbIce, carbHeatDensity } from './CarbIcing.js';

const GALLON = 3.785;                  // litres (affichage en gallons US, comme dans l'avion)
const TANK_CAPACITY = 20;              // gallons utilisables par aile : réservoirs standard du 172P, 21,5 gal dont 1,5 inutilisable
                                       // (TCDS 3A12 p. 14 : deux réservoirs de 21,5 gal, 40 gal utilisables)
const LOW_FUEL = 5;                    // alarme carburant bas (gal)
const START_TIME = 1.2;                // moteur amorcé : il démarre après 1,2 s de démarreur
const START_TIME_UNPRIMED = 4.5;       // sans amorçage, il faut insister : ~4,5 s de démarreur en tout
// Amorceur manuel (PRIMER, piston tiré puis poussé : un coup injecte de l'essence dans les cylindres). Le 172P n'a pas de
// pompe électrique : alimentation par gravité (ailes hautes) et amorceur (check-lists du 172P, « Prime — AS REQUIRED
// (2 to 6 strokes; none if engine is warm) » ; page du POH non relue). Avant le 03/12/2026, une pompe FUEL PUMP fictive.
const PRIME_STROKES = 2;               // coups pour un démarrage franc
const PRIME_MAX = 6;                   // au-delà, l'essence en trop ne sert à rien (noyé : non modélisé)
const PRIME_EVAPORATE = 60;            // s pour qu'un coup s'évapore, moteur arrêté (non relu)
const PRIME_TRAVEL = 0.5;              // s : un coup de piston (tiré puis poussé), pour l'animation
const WARM_TIME = 600;                 // s : moteur encore chaud après l'arrêt, il repart sans amorçage (non relu)
const LOW_FUEL_FEED = 1.5;             // réservoir presque vide (gal) : alimentation par gravité irrégulière
const STARTER_HOLD = 1.6;              // durée d'un appui sur START (s) : la clé revient seule sur BOTH
const FUEL_STARVE_TIME = 4;            // sans alimentation, le moteur s'arrête après ~4 s (carburant dans les tuyaux)
// Réseau électrique (lot 11, 06/12/2026) : 28 V continu, alternateur et batterie de 24 V (POH 172P p. 7-24, OCR
// ManualsLib, scan non relu). Avant le lot 11 : 14,1 V / ~12 V (réseau de 14 V, faux pour le 172P). Tensions : non relu
// (courbe de charge et de décharge, fin de décharge ~20 V).
const ALTERNATOR_VOLTS = 28.2;         // alternateur en charge, batterie pleine (non relu) ; +0,4 V batterie vide
const BATTERY_VOLTS_FULL = 24;         // batterie seule, pleine (non relu)
const BATTERY_VOLTS_EMPTY = 20;        // batterie seule, vide (non relu)
// Batterie seule (alternateur en panne) : autonomie selon la charge électrique, au lieu de 30 min fixes (BATTERY_LIFE
// avant le lot 11). Ordres de grandeur relus : « A 40-amp load might discharge the battery fully in about 10 or 15
// minutes » (AFH p. 18-13), « sufficient power available for 45 minutes of flight--or for only a matter of minutes »
// (IFH p. 11-6). Capacité utile et courants du 172P absents du POH lu : non relu, réglés pour tomber dans ces ordres de
// grandeur (tout allumé ~11 min, délesté ~41 min ; tests/failures-c172.test.js)
const BATTERY_AH = 4.8;                // capacité utile de la batterie (Ah, non relu)
const AMPS = {                         // courants (A, non relu)
    base: 4,                           // MASTER : contacteur, instruments électriques, voyants, coordonnateur de virage
    beacon: 1, nav: 1.5, strobe: 1.5, land: 3.6, taxi: 3.6,
    avionics: 3, avionics2: 2,         // barres avionique 1 (audio, NAV/COM 1, transpondeur) et 2
    pitotHeat: 6,                      // calibre de son disjoncteur, POH p. 7-32 (OCR ManualsLib, scan non relu), pris pour
                                       // son courant (non relu)
    starter: 100,                      // démarreur entraîné (non relu)
};
const BATTERY_CHARGE = 1 / 600;        // recharge par l'alternateur (part de la capacité par s, non relu ; inchangée)
const AMMETER_RANGE = 60;              // ampèremètre : ±60 A à fond d'échelle (non relu)
// Moteur (lot 11, étape 1b) : pannes de magnéto, totale, partielle, d'huile. Valeurs du POH 172P (OCR ManualsLib, scan
// non relu) : manomètre d'huile, trait rouge mini 25 psi (ralenti), arc vert 60 à 90 psi, trait rouge maxi 115 psi
// (fig. 2-3 p. 2-6) ; température d'huile : arc vert 100 à 245 °F (100 °F : lecture OCR « 1000 », à relire), trait rouge
// 245 °F (même figure). Jauge de dépression : arc vert 4,5 à 5,4 inHg (fig. 2-3 p. 2-6, p. 7-36).
const OIL_PSI_RED_LOW = 25;            // psi : trait rouge mini (POH fig. 2-3 p. 2-6, OCR) ; au-dessous, voyant OIL PRESS
const OIL_PRESSURE_DECAY = 3;          // s : pression d'huile qui tombe à 0 après la panne (non relu)
// Moteur sans huile : il serre après un délai, plus court à forte puissance (POH p. 3-17, OCR : perte totale de pression
// et température qui monte, « engine failure is imminent » ; aucun délai chiffré : non relu)
const OIL_SEIZE_TIME_IDLE = 900;       // s au ralenti (non relu)
const OIL_SEIZE_TIME_FULL = 180;       // s plein gaz (non relu)
const OIL_OVERHEAT_AT_SEIZE = 100;     // °F gagnés par l'huile jusqu'au serrage (non relu ; passe le trait rouge de 245 °F)
const OIL_TEMP_NORMAL_F = 172.8;       // °F en marche (aiguille de la cabine à 0,62 du cadran 75-150-245 °F ; non relu)
// Panne partielle (enginePartial) : paliers de puissance et rugosité choisis par le lot (POH p. 3-16, OCR : description
// seule, aucune valeur ; non relu)
const PARTIAL = { legere: { power: 0.75, rough: 0.3 }, forte: { power: 0.5, rough: 0.6 } };
const MISFIRE = 0.2;                   // creux de puissance des ratés, par unité de rugosité (non relu)
const MAGNETO_RELIGHT_RPM = 300;       // tr/min : hélice qui tourne encore assez pour que l'allumage revenu relance le moteur
                                       // (non relu)
const MAGNETO_ROUGH = 0.2;            // rugosité d'une magnéto en panne, clé sur BOTH (POH p. 3-16, OCR : « sudden engine
                                       // roughness or misfiring » ; amplitude non relue)

// Disjoncteurs (rangée du haut du sous-panneau), dans l'ordre d'affichage : { id, label, ampères }
const BREAKERS = [
    { id: 'cabin', label: 'CABIN\nLT/PWR', amps: 10 },
    { id: 'flap', label: 'FLAP', amps: 10 },
    { id: 'inst', label: 'INST', amps: 15 },
    { id: 'avn1', label: 'AVN\nBUS 1', amps: 15 },
    { id: 'avn2', label: 'AVN\nBUS 2', amps: 15 },
    { id: 'turn', label: 'TURN\nCOORD', amps: 5 },
    { id: 'instLts', label: 'INST\nLTS', amps: 5 },
    { id: 'altFld', label: 'ALT\nFLD', amps: 5 },
    { id: 'warn', label: 'WARN', amps: 5 },
];

// Disjoncteurs de l'avionique (rangée à gauche du tableau, sous les instruments moteur)
const AVIONICS_BREAKERS = [
    { id: 'altFeed', label: 'ALT\nFEED', amps: 5 },
    { id: 'autopilot', label: 'AUTO\nPILOT', amps: 5 },
    { id: 'gps', label: 'GPS', amps: 5 },
    { id: 'navcom1', label: 'NAV\nCOM 1', amps: 10 },
    { id: 'navcom2', label: 'NAV\nCOM 2', amps: 10 },
    { id: 'adf', label: 'ADF', amps: 5 },
    { id: 'xpdr', label: 'XPDR', amps: 5 },
    { id: 'dme', label: 'DME', amps: 5 },
];

// Interrupteurs à bascule (rangée du bas), dans l'ordre d'affichage
const TOGGLES = [
    { id: 'beacon', label: 'BCN', group: 'LIGHTS' },
    { id: 'land', label: 'LAND', group: 'LIGHTS' },
    { id: 'taxi', label: 'TAXI', group: 'LIGHTS' },
    { id: 'nav', label: 'NAV', group: 'LIGHTS' },
    { id: 'strobe', label: 'STROBE', group: 'LIGHTS' },
    { id: 'pitotHeat', label: 'PITOT\nHEAT' },
];

const MAGNETOS = ['OFF', 'R', 'L', 'BOTH', 'START'];
const FUEL_SELECTOR = ['LEFT', 'BOTH', 'RIGHT'];

class Systems extends EventTarget {
    constructor() {
        super();
        this.reset();
    }

    // Avion prêt à voler : moteur tournant, tout allumé sauf phares
    reset() {
        this.switches = {
            masterBat: true, masterAlt: true, avionics: true, avionics2: true,
            beacon: true, land: false, taxi: false, nav: true, strobe: true, pitotHeat: false,
            elt: false, altStatic: false, cabinAir1: false, cabinHeat: false,
            carbHeat: false,             // réchauffe carburateur (tirette tirée = true ; POH : repoussée au sol, au décollage)
        };
        this.failures ??= null;         // pannes (Failures.js), posées par simulator.js ; null : aucune panne
        this.carbIce ??= new CarbIce();
        this.carbIce.reset();
        this.outsideTemp ??= 15;        // °C et point de rosée de la météo (setWeather) : givrage du carburateur
        this.dewPoint ??= 5;
        this.stopReason = null;
        this.breakers = Object.fromEntries([...BREAKERS, ...AVIONICS_BREAKERS].map((b) => [b.id, true]));   // true = enclenché
        this.magnetos = 3;              // index dans MAGNETOS (BOTH)
        this.fuelSelector = 1;          // BOTH
        this.fuelShutoff = false;       // robinet coupé (tiré)
        this.mixture = 1;               // 1 = plein riche, 0 = étouffoir
        this.panelLights = 0.8;         // rhéostat d'éclairage des instruments (0 -> 1)
        this.domeLight = 0.7;           // plafonnier de cabine (0 = éteint -> 1), réglé à la lampe
        this.fuel = [...(this.fuelLoad ?? [20, 20])];   // gallons gauche / droite (chargement : voir Masse et centrage)
        this.battery = 1;
        this._batteryKept = null;       // charge de la batterie au début de sa panne, rendue à la remise en état
        this.running = true;
        this.rpm = 800;
        this._crank = 0;                // temps de démarreur restant (s)
        this._cranked = 0;              // temps de démarreur écoulé
        this.oilPressure = 1;           // pression d'huile, part de la normale (panne oilPressure : vers 0)
        this.oilDamage = 0;             // moteur sans huile : 0 -> 1 (serré)
        this.oilOverheatF = 0;          // °F de l'huile au-dessus de la normale (panne oilPressure)
        this._starve = 0;               // temps sans carburant
        this.prime = 0;                 // carburant injecté pour le démarrage (coups d'amorceur)
        this.primeStrokes = 0;          // coups d'amorceur donnés depuis le dernier démarrage (leçon)
        this._primerTravel = 0;         // piston de l'amorceur en course (s restantes, animation)
        this._sinceStop = 0;            // s depuis l'arrêt du moteur (chaud : WARM_TIME)
        this.hobbs ??= 1234.5;          // compteur horaire (heures de vol, tourne moteur en marche)
        this.tachHours ??= 1187.2;      // heures moteur du compte-tours (proportionnelles au régime)
        this._changed();
    }

    // Avion au parking, éteint ("cold and dark") : tout coupé, mixture sur étouffoir, magnétos sur OFF, moteur arrêté
    coldAndDark() {
        for (const id of Object.keys(this.switches)) this.switches[id] = false;
        this.magnetos = 0;
        this.mixture = 0;
        this.panelLights = 0;
        this.domeLight = 0;
        this.running = false;
        this.rpm = 0;
        this._crank = 0;
        this._cranked = 0;
        this.prime = 0;
        this.primeStrokes = 0;
        this._sinceStop = WARM_TIME;   // (avion froid au parking)
        this._changed();
    }

    // Un coup d'amorceur (clic sur le bouton PRIMER) : essence aux cylindres si les réservoirs l'alimentent ; sans effet
    // moteur en marche. Rend le nombre de coups depuis le dernier démarrage
    primeStroke() {
        this._primerTravel = PRIME_TRAVEL;
        if (!this.running) {
            this.primeStrokes++;
            if (this.fuelAvailable) this.prime = Math.min(PRIME_MAX, this.prime + 1);
        }
        this._changed();
        return this.primeStrokes;
    }

    // Piston de l'amorceur tiré (animation de la cabine)
    get primerOut() {
        return this._primerTravel > PRIME_TRAVEL / 2;
    }

    // --- Commandes (clics en cabine) -------------------------------------------------

    toggle(id) {
        if (id in this.switches) this.switches[id] = !this.switches[id];
        else if (id in this.breakers) this.breakers[id] = !this.breakers[id];
        this._changed();
    }

    // Clé des magnétos : step -1 / +1 ; START est momentané (la clé revient sur BOTH)
    turnMagnetos(step) {
        this.magnetos = Math.max(0, Math.min(4, this.magnetos + step));
        if (this.magnetos === 4) this._crank = STARTER_HOLD;   // le temps de démarreur s'additionne d'un appui à l'autre
        this._changed();
    }

    turnFuelSelector(step) {
        this.fuelSelector = Math.max(0, Math.min(2, this.fuelSelector + step));
        this._changed();
    }

    // Météo au carburateur : température et point de rosée (°C)
    setWeather(temp, dew) {
        this.outsideTemp = temp;
        this.dewPoint = dew;
    }

    // Densité de l'air admis par rapport à l'air extérieur (réchauffe tirée : air chaud), lue par le modèle de vol
    get intakeDensity() {
        return this.switches.carbHeat ? carbHeatDensity(this.outsideTemp) : 1;
    }

    // Moteur qui tourne mal (0 -> 1) : glace, fonte, alimentation faible ; pour le son (EngineSound)
    get roughness() {
        if (!this.running) return 0;
        const rough = Math.max(this.carbIce.roughness, this._fuelFeedWeak ? 0.5 : 0);
        const failure = this.failures ? this._failureRoughness : 0;
        return failure > 0 ? Math.max(rough, failure) : rough;
    }

    // Rugosité due aux pannes (0 sans panne) : magnéto (clé sur BOTH), panne partielle, moteur qui serre sans huile
    get _failureRoughness() {
        let rough = 0;
        if (this._deadMagneto && this.magnetos === 3) rough = MAGNETO_ROUGH;
        const partial = this._partial;
        if (partial) rough = Math.max(rough, partial.rough);
        if (this.oilDamage > 0.8) rough = Math.max(rough, Math.min(1, (this.oilDamage - 0.8) / 0.2) * 0.6);
        return rough;
    }

    // Magnéto en panne (index de MAGNETOS : 1 R, 2 L), 0 sans panne
    get _deadMagneto() {
        if (!this._failed('magneto')) return 0;
        return this.failures.params('magneto')?.side === 'droite' ? 1 : 2;
    }

    // Panne partielle active : { power, rough } du palier, null sans panne
    get _partial() {
        if (!this._failed('enginePartial')) return null;
        return PARTIAL[this.failures.params('enginePartial')?.level] ?? PARTIAL.legere;
    }

    setMixture(value) {
        this.mixture = Math.max(0, Math.min(1, value));
        this._changed();
    }

    setDomeLight(value) {
        this.domeLight = Math.max(0, Math.min(1, value));
        this._changed();
    }

    setPanelLights(value) {
        this.panelLights = Math.max(0, Math.min(1, value));
        this._changed();
    }

    toggleFuelShutoff() {
        this.fuelShutoff = !this.fuelShutoff;
        this._changed();
    }

    // --- État -----------------------------------------------------------------------------

    get magnetoPosition() {
        return MAGNETOS[this.magnetos];
    }

    get fuelSelectorPosition() {
        return FUEL_SELECTOR[this.fuelSelector];
    }

    // Bus principal alimenté (batterie chargée ou alternateur)
    get busPowered() {
        return this.switches.masterBat && (this.battery > 0 || this.alternatorOn);
    }

    get alternatorOn() {
        return this.switches.masterAlt && this.switches.masterBat && this.breakers.altFld && this.breakers.altFeed
            && this.running && this.rpm > 1000 && !this._failed('alternator');
    }

    // Panne active (Failures.js) ; sans module de pannes : aucune
    _failed(id) {
        return this.failures?.failed(id) ?? false;
    }

    // Courant consommé par le réseau (A) : ce qui est allumé et alimenté
    get loadAmps() {
        if (!this.busPowered) return 0;
        const sw = this.switches;
        let amps = AMPS.base;
        for (const id of ['beacon', 'nav', 'strobe', 'land', 'taxi', 'pitotHeat']) if (sw[id]) amps += AMPS[id];
        if (this.avionicsPowered) amps += AMPS.avionics;
        if (this.avionics2Powered) amps += AMPS.avionics2;
        if (this.cranking) amps += AMPS.starter;
        return amps;
    }

    // Ampèremètre (A, + = charge de la batterie) : alternateur en marche, charge de la batterie, plus forte batterie à
    // moitié vide ; sans alternateur, décharge égale à la charge du réseau (POH p. 7-26, OCR) ; batterie en panne : 0
    get amps() {
        if (!this.busPowered || this._failed('battery')) return 0;
        // (charge : même aiguille qu'avant le lot 11, 0,56 + 0,3 × (1 − batterie) du cadran, en ampères)
        return this.alternatorOn ? AMMETER_RANGE * 2 * (0.06 + 0.3 * (1 - this.battery)) : -this.loadAmps;
    }

    // Aiguille de l'ampèremètre (0 -> 1, 0,5 = zéro), lue par la cabine
    get ammeterNeedle() {
        return 0.5 + Math.max(-0.5, Math.min(0.5, this.amps / (2 * AMMETER_RANGE)));
    }

    // Barres avionique (interrupteur AVIONICS en deux moitiés) : BUS 1 = audio, NAV/COM 1, transpondeur ;
    // BUS 2 = NAV/COM 2, DME, ADF
    get avionicsPowered() {
        return this.busPowered && this.switches.avionics && this.breakers.avn1;
    }

    get avionics2Powered() {
        return this.busPowered && this.switches.avionics2 && this.breakers.avn2;
    }

    // Tension du réseau (V) : ~28 V alternateur en charge, 24 V sur batterie seule pleine, ~20 V vide (voir ALTERNATOR_VOLTS)
    get volts() {
        if (!this.busPowered) return 0;
        return this.alternatorOn ? ALTERNATOR_VOLTS + Math.min(0.4, (1 - this.battery) * 4)
            : BATTERY_VOLTS_EMPTY + (BATTERY_VOLTS_FULL - BATTERY_VOLTS_EMPTY) * this.battery;
    }

    // Moteur des volets alimenté ; panne flapsJam (volets bloqués, AFH p. 18-10/18-11, relu) : volets figés où ils sont.
    // (Le courant du moteur des volets n'est pas compté dans loadAmps : aucun chiffre relu, seul le calibre du disjoncteur
    // FLAP, 10 A, POH p. 7-10, OCR ; et le compter changerait l'autonomie sans panne)
    get flapsPowered() {
        return this.busPowered && this.breakers.flap && !this._failed('flapsJam');
    }

    // Panne flapsSplit (volets dissymétriques, AFH p. 18-11, relu) : volet figé à sa position, 0 gauche, 1 droite
    // (params.side : côté du volet figé), null sans panne ; l'autre volet suit le levier. Posé sur le modèle de vol
    // (flapJammedSide) par simulator.js, systemsTick
    get flapJammedSide() {
        if (!this._failed('flapsSplit')) return null;
        return this.failures.params('flapsSplit')?.side === 'droite' ? 1 : 0;
    }

    // Instruments moteur et jauges carburant (électriques)
    get gaugesPowered() {
        return this.busPowered && this.breakers.inst;
    }

    get turnCoordinatorPowered() {
        return this.busPowered && this.breakers.turn;
    }

    get annunciatorsPowered() {
        return this.busPowered && this.breakers.warn;
    }

    // Dépression (pompe entraînée par le moteur) : horizon artificiel et conservateur de cap (Gyros.js) ; panne de la pompe
    get vacuum() {
        return this.running && this.rpm > 600 && !this._failed('vacuum');
    }

    // Dépression lue à la jauge SUCTION (inHg) : 5 à 5,2 inHg moteur en marche (arc vert 4,5 à 5,4 inHg, POH fig. 2-3
    // p. 2-6, OCR ManualsLib, scan non relu), 0 sans dépression (pompe en panne : aiguille en butée basse). Même aiguille
    // que la cabine depuis avant le lot 11 : 0,5 + régime / 60 000 (au plus 0,55) du cadran 3-5-7 inHg
    get suctionInHg() {
        return this.vacuum ? 5 + Math.min(0.2, this.rpm / 15000) : 0;
    }

    // Pression d'huile (psi) : celle de l'aiguille de la cabine (oilPressureNeedle, formule d'avant le lot 11), ~54 psi au
    // ralenti, ~87 psi à 2 400 tr/min (arc vert 60 à 90 psi, POH fig. 2-3 p. 2-6, OCR) ; panne : vers 0
    get oilPsi() {
        return this.running ? needleToOilPsi(oilPressureNeedle(this.rpm)) * this.oilPressure : 0;
    }

    // Température d'huile (°F) vers laquelle tend l'aiguille : normale en marche, plus haute sans huile ; moteur arrêté :
    // bas du cadran (75 °F)
    get oilTempF() {
        return this.running ? OIL_TEMP_NORMAL_F + this.oilOverheatF : 75;
    }

    // Éclairage des instruments (0 -> 1) : rhéostat, alimentation, disjoncteur
    get domeLighting() {
        return this.busPowered ? this.domeLight : 0;
    }

    get panelLighting() {
        return this.busPowered && this.breakers.instLts ? this.panelLights : 0;
    }

    // Feux extérieurs réellement allumés
    get lights() {
        const on = this.busPowered;
        return {
            beacon: on && this.switches.beacon, nav: on && this.switches.nav, strobe: on && this.switches.strobe,
            // Deux phares dans le bord d'attaque de l'aile gauche : atterrissage (LAND) et roulage (TAXI)
            land: on && this.switches.land, taxi: on && this.switches.taxi,
        };
    }

    // Carburant qui arrive au moteur
    get fuelAvailable() {
        if (this.fuelShutoff) return false;
        const [left, right] = this.fuel;
        return [left > 0, left > 0 || right > 0, right > 0][this.fuelSelector];
    }

    // Une seule magnéto (L ou R) : combustion moins complète, ~100 tr/min de moins (essai magnétos avant le décollage)
    // (magnéto en panne, clé sur BOTH : le moteur tourne sur l'autre seule, POH p. 3-16, OCR)
    get singleMagneto() {
        return this.magnetos === 1 || this.magnetos === 2 || (this.magnetos === 3 && this._deadMagneto !== 0);
    }

    // Richesse du mélange : 1 plein riche, baisse quand on appauvrit trop
    get _mixturePower() {
        return this.mixture >= 0.7 ? 1 : 0.55 + 0.45 * Math.max(0, (this.mixture - 0.1) / 0.6);
    }

    // Réservoir(s) choisi(s) presque vide(s) : alimentation par gravité irrégulière, le moteur tousse
    get _fuelFeedWeak() {
        const tanks = [[this.fuel[0]], [this.fuel[0], this.fuel[1]], [this.fuel[1]]][this.fuelSelector];
        return Math.max(...tanks) < LOW_FUEL_FEED;
    }

    // Santé du moteur (0 -> 1), lue par le modèle de vol : arrêté, magnétos (une seule : ~7 % de moins, soit ~60 tr/min de
    // chute à l'essai moteur ; le manuel admet 125 au plus), alimentation (toux quand le réservoir est presque
    // vide). La mixture n'y est plus : son effet sur la puissance (selon la densité de l'air) est dans Propulsion.js, qui
    // reçoit le levier (FlightModel.mixture)
    get power() {
        if (!this.running) return 0;
        const feed = this._fuelFeedWeak ? 0.75 + 0.2 * Math.sin(this._time * 9) * Math.sin(this._time * 2.3) : 1;
        const power = (this.singleMagneto ? 0.93 : 1) * feed * this.carbIce.power;
        return this.failures ? power * this._failurePower : power;
    }

    // Facteur de puissance des pannes (1 sans panne) : palier de la panne partielle et ses ratés (creux brefs,
    // déterministes, comme ceux du givrage) ; moteur qui serre sans huile (frottements, dernier cinquième du délai)
    get _failurePower() {
        let factor = 1;
        const partial = this._partial;
        if (partial) {
            const t = this._time ?? 0;
            factor *= partial.power * (1 - MISFIRE * partial.rough * Math.max(0, Math.sin(t * 6.1) * Math.sin(t * 1.7 + 0.5)));
        }
        if (this.oilDamage > 0.8) factor *= 1 - 0.3 * Math.min(1, (this.oilDamage - 0.8) / 0.2);
        return factor;
    }

    // Carburant restant (0 -> 1), pour la jauge du HUD (comme JetSystems.fuelFraction)
    get fuelFraction() {
        return (this.fuel[0] + this.fuel[1]) / (2 * TANK_CAPACITY);
    }

    // Débit carburant (gal/h)
    get fuelFlow() {
        return this.running ? (2.2 + 8.5 * this._throttle) * (0.45 + 0.55 * Math.min(1, this.mixture / 0.8)) : 0;
    }

    // Alarmes (panneau d'annonciateurs)
    get warnings() {
        return {
            lowFuelL: this.fuel[0] < LOW_FUEL, lowFuelR: this.fuel[1] < LOW_FUEL,
            oilPress: !this.running || this.rpm < 500 || this.oilPsi < OIL_PSI_RED_LOW,
            vacL: !this.vacuum, vacR: !this.vacuum,
            // (LOW VOLTAGE : « when system voltage drops below normal », POH p. 7-27, OCR ManualsLib, scan non relu, sans
            // seuil chiffré : allumé dès que l'alternateur ne débite pas ; seuil non relu)
            volts: !this.alternatorOn,
        };
    }

    // throttle : 0 -> 1 ; airspeed (m/s) : fait tourner l'hélice moteur coupé ; modelRpm : régime calculé par le modèle de
    // vol (FlightModel.rpm, équilibre moteur / hélice), suivi quand le moteur tourne ; null : formule d'ici
    update(delta, throttle, airspeed, modelRpm = null) {
        this._throttle = throttle;
        this._time = (this._time ?? 0) + delta;
        if (this.failures) this._engineFailures(delta, throttle);
        // Amorçage (primeStroke) : l'essence injectée s'évapore lentement, moteur arrêté
        this._primerTravel = Math.max(0, this._primerTravel - delta);
        if (!this.running) {
            this.prime = Math.max(0, this.prime - delta / PRIME_EVAPORATE);
            this._sinceStop += delta;
        } else this._sinceStop = 0;
        // Démarreur : la clé tenue sur START lance le moteur (batterie, carburant, magnétos, mixture)
        const starting = this._crank > 0;
        if (starting) {
            this._crank -= delta;
            this._cranked += delta;
            const canStart = this.switches.masterBat && this.battery > 0.05 && this.fuelAvailable && this.mixture > 0.25;
            // (moteur encore chaud : il repart sans amorçage)
            const needed = this.prime >= PRIME_STROKES || this._sinceStop < WARM_TIME ? START_TIME : START_TIME_UNPRIMED;
            if (!this.running && canStart && this._cranked > needed && this.carbIce.ice < 0.9 && this._ignition) {
                this.running = true;
                this.stopReason = null;
                this._starve = 0;
                this._cranked = 0;
                this.prime = 0;
                this.primeStrokes = 0;
                this.dispatchEvent(new Event('start'));
            }
            if (this._crank <= 0) {
                this.magnetos = 3;   // la clé revient sur BOTH
                if (!this.running) this.dispatchEvent(new CustomEvent('startfail', { detail: this._startFailure() }));
                this._changed();
            }
        }
        else this._cranked = Math.max(0, this._cranked - delta * 0.2);   // le démarreur "oublie" en quelques secondes
        const forced = this._failed('carbIce');   // (panne « givrage forcé » : zone la plus sévère, quelle que soit la météo)
        if (!this.running) this.carbIce.update(delta, { temp: this.outsideTemp, dew: this.dewPoint, throttle, heat: this.switches.carbHeat, running: false, forced });
        // Arrêts : magnétos coupées, étouffoir, panne sèche, givrage
        if (this.running) {
            // Givrage : la glace se forme selon la météo et la puissance, fond réchauffe tirée ; venturi bouché : arrêt
            this.carbIce.update(delta, { temp: this.outsideTemp, dew: this.dewPoint, throttle, heat: this.switches.carbHeat, running: true, scale: this.icingScale ?? 1, forced });
            if (this.magnetos === 0 || this.mixture < 0.08) this._stop();
            else if (!this._ignition) this._stop('magneto');   // (clé sur la magnéto en panne : plus d'allumage)
            else if (this.oilDamage >= 1) this._stop('huile');
            else if (this.carbIce.choked) this._stop('givrage');
            else if (!this.fuelAvailable) {
                this._starve += delta;
                if (this._starve > FUEL_STARVE_TIME) this._stop();
            } else this._starve = 0;
        }
        // Consommation, sur le(s) réservoir(s) choisi(s)
        const burn = this.fuelFlow * delta / 3600;
        if (burn > 0 && this.fuelAvailable) {
            const sides = this.fuelSelector === 1 ? [0, 1].filter((i) => this.fuel[i] > 0) : [this.fuelSelector === 0 ? 0 : 1];
            for (const i of sides) this.fuel[i] = Math.max(0, this.fuel[i] - burn / sides.length);
        }
        // Batterie : se décharge sans alternateur selon le courant du réseau, se recharge avec ; en panne : vide, plus de
        // recharge, plus de démarrage (le réseau tient tant que l'alternateur débite : décision, POH muet) ; remise en
        // état : la charge d'avant la panne
        if (this._failed('battery')) {
            this._batteryKept ??= this.battery;
            this.battery = 0;
        } else if (this._batteryKept !== null) {
            this.battery = this._batteryKept;
            this._batteryKept = null;
        }
        if (this._batteryKept === null && this.switches.masterBat) {
            const rate = this.alternatorOn ? BATTERY_CHARGE : -this.loadAmps / (BATTERY_AH * 3600);
            this.battery = Math.max(0, Math.min(1, this.battery + rate * delta));
        }
        // Compteurs horaires : Hobbs moteur en marche ; compte-tours au prorata du régime (heure pleine à 2 400 tr/min)
        if (this.running) {
            this.hobbs += delta / 3600;
            this.tachHours += delta / 3600 * this.rpm / 2400;
        }
        // Régime : moteur en marche, celui du modèle de vol (ou, sans lui, une formule selon gaz et mixture) ; sinon
        // hélice entraînée par le démarreur ou le vent relatif
        const fromModel = this.running && modelRpm !== null;
        const target = fromModel ? modelRpm
            : this.running ? 750 + 1950 * throttle * this._mixturePower + airspeed * 4 - (this.singleMagneto ? 100 : 0)
            : this.oilDamage >= 1 ? 0   // (moteur serré : l'hélice ne tourne plus, ni au démarreur ni dans le vent)
            : starting && this.switches.masterBat && this.battery > 0.05 ? 280 : airspeed * 18;
        if (!this.running && !starting && this.rpm > target) {
            // Moteur coupé : l'hélice ralentit sur sa lancée (frottements, compressions) et s'arrête en ~3,8 s depuis le
            // ralenti, en même temps que le son d'arrêt (engine-cut.wav) ; en vol, elle reste entraînée par le vent
            this.rpm = Math.max(target, this.rpm - (75 + 0.45 * this.rpm) * delta);
        } else {
            // (régime du modèle : suivi serré, l'aiguille du compte-tours garde juste un peu d'inertie)
            this.rpm += (target - this.rpm) * (1 - Math.exp(-(fromModel ? 8 : this.running ? 3 : 1.5) * delta));
        }
    }

    // Allumage : clé sur une magnéto qui marche (BOTH avec une seule en panne, START compris) ; sans panne : toujours
    get _ignition() {
        const dead = this._deadMagneto;
        return dead === 0 || this.magnetos !== dead;
    }

    // Pannes du moteur, au début de chaque pas (lot 11, étape 1b ; rien sans panne active) :
    // - totale (engine) : arrêt, démarreur sans effet tant que la panne dure (POH p. 3-4, OCR) ; même effet que la panne
    //   des leçons du lot 6 (avant le lot 11 : simulator.js, updateAutopilot, à chaque pas), la clé revenant sur BOTH ;
    // - huile (oilPressure) : pression qui tombe, température qui monte, moteur qui serre après un délai d'autant plus
    //   court que la puissance est forte ; serré, plus rien ne le fait tourner. Remise en état : moteur et huile neufs
    _engineFailures(delta, throttle) {
        if (this._failed('engine')) {
            if (this.running) this._stop('panne');
            this._crank = 0;
            if (this.magnetos === 4) this.magnetos = 3;
        }
        // Arrêté faute d'allumage (clé sur la magnéto en panne), clé remise sur une magnéto qui marche, hélice qui tourne
        // encore (en vol : moulinet) : le moteur repart sans démarreur (conséquence du circuit : décision du lot 11)
        if (!this.running && this.stopReason === 'magneto' && this._ignition && this.magnetos !== 0 && this.rpm > MAGNETO_RELIGHT_RPM
            && this.fuelAvailable && this.mixture > 0.25 && !this._failed('engine')) {
            this.running = true;
            this.stopReason = null;
            this._starve = 0;
            this.dispatchEvent(new Event('start'));
        }
        if (this._failed('oilPressure')) {
            this.oilPressure = Math.max(0, this.oilPressure - delta / OIL_PRESSURE_DECAY);
            if (this.running && this.oilPressure === 0) {
                const power = Math.max(0, Math.min(1, throttle));
                const rate = 1 / OIL_SEIZE_TIME_IDLE + (1 / OIL_SEIZE_TIME_FULL - 1 / OIL_SEIZE_TIME_IDLE) * power;
                this.oilDamage = Math.min(1, this.oilDamage + rate * delta);
                this.oilOverheatF = OIL_OVERHEAT_AT_SEIZE * this.oilDamage;
            }
            if (this.oilDamage >= 1) {
                this._crank = 0;
                if (this.magnetos === 4) this.magnetos = 3;
            }
        } else if (this.oilPressure !== 1 || this.oilDamage !== 0) {
            this.oilPressure = 1;
            this.oilDamage = 0;
            this.oilOverheatF = 0;
        }
    }

    // Pourquoi le moteur n'a pas démarré (message pour le pilote)
    _startFailure() {
        if (!this.switches.masterBat) return 'Démarreur sans effet : master BAT coupé';
        if (this.battery <= 0.05) return 'Batterie à plat';
        if (this.fuelShutoff) return 'Pas de carburant : robinet coupé (pupitre, bouton rouge à pousser)';
        if (!this.fuelAvailable) return 'Pas de carburant : réservoir choisi vide (sélecteur au plancher)';
        if (this.mixture <= 0.25) return 'Mixture tirée : poussez la manette rouge';
        if (this.carbIce.ice >= 0.9) return 'Carburateur givré : tirez la réchauffe (CARB HEAT) et attendez que la glace fonde';
        if (!this._ignition) return 'Pas d’allumage : magnéto en panne (clé sur BOTH ou sur l’autre magnéto)';
        return 'Le moteur tousse sans partir : insistez au démarreur (ou amorcez : 2 à 6 coups d’amorceur, bouton PRIMER)';
    }

    // reason : 'givrage' (carburateur bouché par la glace) ; pannes (lot 11) : 'panne' (moteur), 'magneto' (clé sur la
    // magnéto en panne), 'huile' (moteur serré sans huile) ; sinon null
    _stop(reason = null) {
        this.stopReason = reason;
        this.running = false;
        this.dispatchEvent(new Event('stop'));
    }

    // Clé tenue sur START (démarreur entraîné)
    get cranking() {
        return this._crank > 0 && this.switches.masterBat && this.battery > 0.05;
    }

    _changed() {
        this.dispatchEvent(new Event('change'));
    }
}

// Aiguille de pression d'huile de la cabine (0 -> 1 du cadran 0-60-115 psi) selon le régime : formule d'avant le lot 11
// (non relu)
function oilPressureNeedle(rpm) {
    return 0.3 + 0.45 * Math.min(1, rpm / 2400);
}

// Aiguille (0 -> 1) -> psi : cadran du manomètre d'huile (InstrumentArt.js, drawOil : 0, 60, 115 psi aux repères 0, 0,5, 1)
function needleToOilPsi(needle) {
    return needle <= 0.5 ? 120 * needle : 60 + 110 * (needle - 0.5);
}

export { oilPressureNeedle, needleToOilPsi, OIL_PSI_RED_LOW, OIL_TEMP_NORMAL_F, OIL_SEIZE_TIME_IDLE, OIL_SEIZE_TIME_FULL };
export { Systems, BREAKERS, AVIONICS_BREAKERS, TOGGLES, MAGNETOS, FUEL_SELECTOR, TANK_CAPACITY, GALLON };
