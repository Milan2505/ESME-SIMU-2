// Systèmes du Robinson R44 Raven II, commandés depuis le cockpit (interrupteurs, clé, mixture, poignée des gaz,
// embrayage, régulateur) : même interface que Systems.js (Cessna) pour le simulateur (switches, lights, running,
// cranking, rpm, power, update, événements 'change', 'start', 'stop', 'startfail').
//
// Moteur Lycoming IO-540 (injection) relié au rotor par des courroies et une roue libre :
// - démarrage : batterie (MASTER BATT), embrayage débrayé, poignée des gaz fermée, mixture riche, clé sur START ;
// - embrayage (CLUTCH) : le vérin tend les courroies (~20 s, voyant CLUTCH allumé tant qu'il bouge) ; le rotor
//   s'entraîne peu à peu, le moteur ne doit pas passer sous ~50 % ;
// - régulateur (GOVERNOR, interrupteur sur le collectif) : au-dessus de 80 % de régime moteur, il tourne la poignée des
//   gaz pour tenir 102 % ; le corrélateur ouvre aussi les gaz quand on lève le collectif ;
// - roue libre : le moteur entraîne le rotor, jamais l'inverse (autorotation moteur coupé) ;
// - alarmes : klaxon et voyant LOW RPM sous 97 % de régime rotor (coupés collectif en bas), avertisseur de survitesse,
//   voyants FULL THROTTLE, ALT, CLUTCH, STARTER ON, ROTOR BRAKE, LOW FUEL (retard de 2 s), GOV OFF, OIL.

import { isa } from './Atmosphere.js';
import { R44_FUEL_MAIN, R44_FUEL_AUX, R44_FUEL_LB_PER_GAL } from './R44WeightBalance.js';

const RATIO = 6.6625;                 // tours moteur par tour de rotor (100 % : 2 665 / 400 tr/min)
const ENGINE_100 = 2665;              // tr/min moteur à 100 %
const RPM_TO_RAD = Math.PI / 30;
// Puissance du moteur selon la pression d'admission (lot 14, étape E1 ; docs/lot-14-r44.md, décision D3). Lycoming
// IO-540-AE1A5 atmosphérique : puissance maxi CONTINUE 205 BHP et de décollage (5 min) 245 BHP, toutes deux à
// 2 718 tr/min, 102 % (POH R44 II p. 1-5, relu) ; la plaque de pression d'admission (POH p. 2-9, relue) donne, selon
// l'altitude-pression et la température extérieure, la pression d'admission (MAP) de la puissance maxi continue, et
// « ajouter 2,8 inHg » pour la puissance de décollage. Loi du jeu à 102 % (forme non relue : manuel Lycoming non public) :
// puissance au frein proportionnelle à la pression d'admission utile, corrigée de la température de l'air (√(T0 / T))
// et de la contre-pression d'échappement (une part de la pression ambiante) :
//   P = POWER_PER_INHG × (MAP - MAP_BACK × p_ambiante - MAP_ZERO) × √(T0 / T)
// POWER_PER_INHG : (245 - 205) ch pour 2,8 inHg (p. 1-5 et p. 2-9, relus). MAP_BACK et MAP_ZERO : ajustés sur les 44 cases
// chiffrées de la plaque p. 2-9 (205 ch à la MAP de chaque case : écart maxi 0,12 inHg, 0,05 en moyenne quadratique ;
// tests/perf-r44.test.js), 205 ch tenus à 0 ft et 15 °C (22,75 inHg : moyenne des colonnes 10 et 20 °C).
// MAP pleins gaz = pression ambiante - INTAKE_LOSS (perte d'admission, déduite des cases « pleins gaz » de la plaque : à
// 10 000 ft, 19,9 inHg encore tenus à 0 °C, plus à +10 °C où la loi demande 20,1 inHg ; 20,58 inHg ambiants ; non relu).
// Au-delà de la MAP de décollage (basse altitude, pleins gaz) : droite prolongée, non relue ; le jeu ne bride pas le
// moteur (le pilote réel peut dépasser la plaque, aiguille d'admission au-delà du trait rouge). Le moteur reste un couple :
// la loi donne le couple de combustion à 102 %, la puissance suit le régime (SN-10).
const HP = 745.7;                     // W par ch
const ENGINE_102 = ENGINE_100 * 1.02 * RPM_TO_RAD;   // rad/s : 2 718 tr/min (POH p. 1-5)
const P_MCP = 205 * HP;               // W : puissance maxi continue (POH p. 1-5) ; référence de la charge relative (_load :
                                      // débit de carburant, températures, usure sans huile)
const POWER_PER_INHG = (245 - 205) * HP / 2.8;   // W par inHg (POH p. 1-5, p. 2-9)
const MAP_BACK = 0.27;                // part de la pression ambiante (ajustée sur la plaque p. 2-9 ; forme non relue)
const MAP_ZERO = 0.32;                // inHg (ajusté sur la plaque p. 2-9)
const INTAKE_LOSS = 0.6;              // inHg (déduite de la plaque p. 2-9, non relue)
const T0 = 288.15;                    // K
const PA_PER_INHG = 3386.389;
const SEA_LEVEL = isa(0);             // air de l'atmosphère type au niveau de la mer (appel sans air : drive(Ω, dt))
// Ralenti : couple de combustion poignée fermée au niveau de la mer gardé à celui d'avant le lot 14 (0,09 × 700 N·m,
// non relu), pour ne changer ni le ralenti ni la mise en route
const IDLE_TORQUE = 63;               // N·m
const ENGINE_INERTIA = 1.6;           // kg·m² (vilebrequin, volant, poulie)

// Frottements et pompage du moteur (N·m) au régime w (rad/s) ; compressions en plus moteur arrêté (il s'arrête vite)
function engineFriction(w, running) {
    return w > 0.01 ? 18 + 0.0018 * w * w + (running ? 0 : 25) : 0;
}
const FRICTION_102 = engineFriction(ENGINE_102, true);
// Moteur dans l'air donné (isa : pression en Pa, température en K) : pression ambiante, MAP pleins gaz et MAP de
// combustion nulle (inHg), couple de combustion pleins gaz (N·m). Combustion = couple au frein de la loi + frottements à
// 102 % : au frein, à 102 %, la loi exactement
function engineAir(air) {
    const ambient = air.pressure / PA_PER_INHG;
    const perInHg = POWER_PER_INHG * Math.sqrt(T0 / air.temperature) / ENGINE_102;   // N·m de combustion par inHg
    const full = ambient - INTAKE_LOSS;
    const zero = MAP_BACK * ambient + MAP_ZERO - FRICTION_102 / perInHg;
    return { ambient, full, zero, fullTorque: Math.max(0, perInHg * (full - zero)) };
}
// Ouverture de ralenti (part de l'admission pleine, poignée fermée), voir IDLE_TORQUE
const IDLE_OPEN = IDLE_TORQUE / engineAir(SEA_LEVEL).fullTorque;
// Régulateur (POH R44 II p. 4-7 et p. 7-6, relus : tient 101-102 %, actif au-dessus de 80 % du régime moteur, ne prévient
// pas les sous-vitesses et survitesses des manœuvres brutales ; « en altitude-densité élevée, sa réponse peut être trop
// lente », sans chiffre : rien d'ajouté) : poignée tournée selon l'écart au régime visé, 102 % du moteur ; correcteur
// proportionnel et intégral sur la position de la poignée. Gains non relus. Lot 14 (E6) : avant, la vitesse de la poignée
// suivait l'écart ET son intégrale (0,06 et 0,2 × 0,02 : la poignée intégrait deux fois l'écart) : cycle entretenu dès que
// le pilote tient sa hauteur serrée (stationnaire hors effet de sol, 930 kg, 3 000 ft : rotor 100,5-102,3 %, période
// ~6 s ; 2 500 lb, 3 000 à 4 500 ft : poignée de butée en butée, rotor 65-115 %, appareil au sol) ; après, rotor
// 101,0-101,3 % aux mêmes bancs (docs/lot-14-r44.md, E6)
const GOV_P = 0.03;                   // part de la course de la poignée par % d'écart (proportionnel)
const GOV_I = 0.06;                   // … par % d'écart et par seconde (intégral : vitesse d'avant le lot 14 pour un écart)
// Vitesse maxi de la poignée tournée par le régulateur (US-152, docs/recherches/US-152-regulateur-altitude.md) : son moteur
// tourne la poignée de fermée à pleine ouverture en « environ 8 secondes » (ATSB, rapport AO-2018-006, R44 VH-HGX,
// « Post-accident tests and inspections », mesuré sur l'ensemble régulateur de l'épave ; plus l'écart au régime visé est
// grand, plus le régulateur tourne vite la poignée, sortie maximale dès ~97 % : même rapport, d'après Robinson). Course
// du jeu 0 -> 1 prise pour la course réelle (non relu). Avant : sans limite, jusqu'à ~1 course par seconde (collectif levé
// à fond). En altitude, un même tour de poignée donne moins de couple (plaque p. 2-9 : 79 % du couple du niveau de la mer
// à 8 000 ft) : le régulateur rattrape plus lentement (POH p. 7-4, 7-6, 10-3, relus : sans chiffre)
const GOV_RATE = 1 / 8;               // part de la course de la poignée par seconde, au plus
const CLUTCH_TIME = 20;               // s : tension des courroies
const CLUTCH_CAPACITY = 5000;         // N·m au rotor, courroies tendues (× tension³ : elles patinent au début)
const BELT_STIFFNESS = 12000;         // N·m par rad/s de glissement
const STARTER_TORQUE = 85;            // N·m (démarreur, à l'arrêt)
const STARTER_HOLD = 4;               // s de démarreur par appui sur START
// Carburant utilisable (gal US) : principal 29,5, auxiliaire 17,0 (POH R44 II p. 2-6, relu ; R44WeightBalance.js). Avant le
// lot 14 (E7) : auxiliaire 17,2 gal, sa contenance totale
const FUEL_MAIN = R44_FUEL_MAIN, FUEL_AUX = R44_FUEL_AUX;
// Débit de carburant (lot 14, E7, décision D16) : proportionnel à la puissance de combustion (couple de combustion × régime
// moteur : puissance au frein plus frottements et pompage), mélange plein riche (le R44 II n'a pas de réglage de mixture en
// vol : commande d'arrêt seulement). Consommation spécifique du IO-540-AE1A5 non relue (manuel Lycoming non public) :
// BSFC_MCP lb par ch au frein et par heure à la puissance maxi continue (205 ch à 102 %, POH p. 1-5), valeur usuelle d'un
// moteur atmosphérique plein riche, ramenée à la puissance de combustion de ce point (205 ch + frottements à 102 %) ; ni
// calée ni retouchée : recoupée sur ~18 gal/h en croisière (POH p. 3-9, relu : LOW FUEL ~3 gal = 10 min de croisière ;
// déduit), tests/perf-r44.test.js (±3 gal/h à 100 KIAS). Avant : 3 + 17 × charge (gal/h), loi non sourcée
const BSFC_MCP = 0.55;
const GPH_PER_WATT = BSFC_MCP * 205 / R44_FUEL_LB_PER_GAL / (P_MCP + FRICTION_102 * ENGINE_102);   // gal/h par W de combustion
const BATTERY_LIFE = 1500;            // s sur la batterie seule
const KEY = ['OFF', 'R', 'L', 'BOTH', 'START'];

// Pannes programmables (lot 11, étape 2 ; catalogue : Failures.js : engine, governor, clutch, hydraulic, alternator,
// oilPressure). POH R44 II (RTR 462, PDF de l'éditeur) relu, pages citées à chaque panne ; formes, délais et facteurs
// non relus (liste « Non relu » de docs/lot-11-pannes.md). Sans panne (failures null au banc, aucune panne active en
// jeu) : aucun calcul changé (empreinte au bit près, tests/failures-r44.test.js).
// - engine : moteur arrêté (stopReason 'panne'), roue libre : le rotor ralentit, klaxon et voyant LOW RPM sous 97 %
//   (POH p. 3-1, 3-2, 3-10, relu) ; démarreur sans effet tant que la panne dure (rallumage en vol : POH p. 3-3, refusé
//   ici tant que la panne dure, décision du lot) ;
// - governor : le régulateur pousse la poignée vers l'ouverture (survitesse) au taux de son embrayage à friction ; le
//   pilote le surmonte à la poignée, puis le coupe (voyant GOV OFF) et finit en manuel (POH p. 3-7, 7-6, relu) ;
// - clutch : voyant CLUTCH allumé en permanence (le vérin cherche à retendre ; POH p. 3-9 : plus de 10 s, tirer le
//   disjoncteur CLUTCH, se poser) ; courroies détendues : elles patinent sous forte charge (le rotor perd des tours, le
//   moteur en prend : POH p. 3-1) ;
// - hydraulic : plus de pression (hydraulics faux) ; commandes dures et retour vibrant (POH p. 3-7, relu) : autorité du
//   cyclique réduite, controlAuthority, copiée dans HeliModel par simulator.js (systemsTick) ;
// - alternator : alternatorOn faux, voyant ALT, batterie seule (POH p. 3-10, 7-12, relu) ; les compte-tours restent
//   alimentés (ligne protégée, p. 7-12 : ceux du jeu ne dépendent d'aucune alimentation) ;
// - oilPressure : pression qui tombe, voyant OIL (POH p. 3-8, relu), moteur qui serre après un délai (stopReason 'huile').
const GOV_RUNAWAY_RATE = 0.1;        // part de la course de la poignée par s, poussée par le régulateur en panne (non relu ;
                                      // le pilote la tourne à 0,35 par s aux touches : il le surmonte, POH p. 7-6)
const CLUTCH_FAILED_CAPACITY = 0.7;   // part de la capacité des courroies laissée par la panne d'embrayage (non relu ; mesuré :
                                      // ~2 700 N·m au rotor en croisière à 60 kt, ~3 600 en stationnaire ou en montée plein
                                      // collectif, capacité 5 000 -> 3 500 : patinage sous forte charge seulement)
const HYD_AUTHORITY = 0.6;            // autorité du cyclique sans hydraulique (non relu ; le POH dit « commandes dures »)
const OIL_PRESSURE_DECAY = 3;         // s : pression d'huile qui tombe à 0 après la panne (non relu, comme Systems.js)
const OIL_SEIZE_TIME_IDLE = 900;      // s jusqu'au serrage à charge nulle (non relu, comme Systems.js)
const OIL_SEIZE_TIME_FULL = 180;      // s à pleine charge (non relu, comme Systems.js)
const OIL_PSI_LIGHT = 25;             // psi : voyant OIL (manocontact, POH p. 7-25 : seuil non chiffré, non relu ; pris au
                                      // minimum du POH, 25 psi au ralenti, section 2, relu)

// Alarmes du régime rotor et voyants (lot 14, E6 ; docs/lot-14-sources.md § 3 et 7)
const LOW_RPM = 97;                   // % rotor : klaxon et voyant LOW RPM en dessous (POH p. 3-10, 3-11, relu)
// Collectif « tout en bas » : klaxon ET voyant LOW RPM coupés (POH p. 3-11, relu : « Horn and light are disabled when
// collective is full down » ; avant E6, seul le klaxon était coupé). Course du contacteur : non relue (celle d'avant)
const COLLECTIVE_DOWN = 0.03;
// Avertisseur de survitesse (appareils récents, POH p. 3-11, relu : modulation aiguë / grave dans le casque quand le rotor
// « approche les 108 % », seuil exact non donné) : 106 % (décision D14, non relu)
const OVERSPEED_WARN = 106;
// Voyant FULL THROTTLE (POH p. 3-10, relu : « si installé » ; moteur presque plein gaz, le régulateur ne pourra plus tenir
// le régime ; baisser le collectif) : appareil équipé (D1) ; « presque plein gaz » : admission (poignée + corrélateur) d'au
// moins 0,98 (non relu)
const FULL_THROTTLE = 0.98;
// LOW FUEL (POH p. 3-9, relu : ~3 gal utilisables, 10 min de croisière ; p. 7-26, relu : retard de 2 s contre le
// ballottement) : capteur au fond du réservoir principal (p. 7-11)
const LOW_FUEL_GAL = 3;
const LOW_FUEL_DELAY = 2;             // s

class R44Systems extends EventTarget {
    constructor() {
        super();
        this.failures = null;             // pannes programmables (Failures.js), posées par simulator.js ; null : aucune
        this.reset();
    }

    // Prêt à décoller : moteur en marche, embrayé, régulateur, alternateur, feux
    reset() {
        this.switches = { masterBat: true, alternator: true, clutch: true, governor: true, nav: false, beacon: true,
            strobe: true, land: false, taxi: false, avionics: true, fuelPump: true };
        this.key = 3;
        this.mixture = 1;
        // Poignée tournante des gaz (0 fermée -> 1 ouverte) : au départ, près de son équilibre en croisière (lot 14 : 0,4 ;
        // 0,6 avec le moteur d'avant, 700 N·m pleins gaz à toute altitude : départ en vol à 106 % sinon)
        this.grip = 0.4;
        this.clutch = 1;                  // tension des courroies (0 -> 1)
        this.rotorBrake = false;
        // (chargement de la fenêtre « Masse et centrage », posé par simulator.js : fuelLoad ; à défaut 70 %, chargement par
        // défaut de R44WeightBalance.js)
        this.fuel = [...(this.fuelLoad ?? [FUEL_MAIN * 0.7, FUEL_AUX * 0.7])];
        this.battery = 1;
        this.running = true;
        this.engineSpeed = ENGINE_100 * 1.02 * RPM_TO_RAD;
        this.rotorSpeed = 0;              // (copie de celle du modèle de vol, pour les alarmes)
        this.collective = 0;
        this.panelLights = 0;
        this.domeLight = 0;
        this.hobbs = 1234.5;
        this.brake = false;
        this.oilTemp = 85;
        this.cht = 190;
        this._starter = false;
        this._cranked = 0;
        this._time = 0;
        this._load = 0;
        this._combustionPower = 0;        // W : couple de combustion × régime du dernier pas (débit de carburant)
        this._governorError = null;
        this._lowFuelTime = 0;            // s passées sous le seuil LOW FUEL (retard du voyant)
        // Air au moteur (engineAir, posé par drive) et part d'admission du dernier pas (pression d'admission)
        this._air = engineAir(SEA_LEVEL);
        this._admission = 0;
        // Pannes (lot 11) : disjoncteur CLUTCH (enfoncé ; tiré : ni vérin ni voyant, POH p. 7-9), pression d'huile (1 ->
        // 0), dégâts du moteur sans huile (0 -> 1 : serré), raison du dernier arrêt ('panne', 'huile' ou null)
        this.clutchBreaker = true;
        this.oilPressure = 1;
        this.oilDamage = 0;
        this.stopReason = null;
        this._changed();
    }

    // Tout éteint : moteur arrêté, débrayé, batterie coupée (départ au parking)
    coldAndDark() {
        Object.assign(this.switches, { masterBat: false, alternator: false, clutch: false, governor: false, nav: false,
            beacon: false, strobe: false, land: false, taxi: false, avionics: false, fuelPump: false });
        this.key = 0;
        this.grip = 0;
        this.clutch = 0;
        this.running = false;
        this.engineSpeed = 0;
        this._starter = false;
        // Moteur froid (avant le 01/12/2026, huile et culasse restaient aux températures de croisière au parking)
        this.oilTemp = 15;
        this.cht = 15;
        this._load = 0;
        this._governorError = null;
        this._changed();
    }

    // Interrupteur (id de switches) ; land : les deux phares ensemble
    toggle(id) {
        if (id === 'masterBat' || id in this.switches) this.switches[id] = !this.switches[id];
        // (disjoncteur CLUTCH, lot 11 : tiré ou renfoncé, commande de la tablette et de la procédure de la panne clutch)
        else if (id === 'clutchBreaker') this.clutchBreaker = !this.clutchBreaker;
        if (id === 'strobe') this.switches.beacon = this.switches.strobe;
        this._changed();
    }

    // Clé : OFF, R, L, BOTH, START (step -1 / +1). START (clé à ressort) : le démarreur entraîne STARTER_HOLD s, puis
    // la clé revient sur BOTH ; tourner encore vers START relance le démarreur
    turnMagnetos(step) {
        this.key = Math.max(0, Math.min(4, this.key + Math.sign(step)));
        this._starter = this.key === 4;
        this._starterTimer = this._starter ? STARTER_HOLD : 0;
        this._changed();
    }

    // Clé directement sur une position (0 -> 4), depuis le cockpit
    setKey(position) {
        this.key = Math.max(0, Math.min(4, Math.round(position)));
        this._starter = this.key === 4;
        this._starterTimer = this._starter ? STARTER_HOLD : 0;
        this._changed();
    }

    releaseStarter() {
        if (this.key === 4) this.key = 3;
        this._starter = false;
        this._changed();
    }

    setMixture(value) {
        this.mixture = Math.max(0, Math.min(1, value));
        this._changed();
    }

    setGrip(value) {
        this.grip = Math.max(0, Math.min(1, value));
    }

    setPanelLights(value) {
        this.panelLights = Math.max(0, Math.min(1, value));
        this._changed();
    }

    setDomeLight(value) {
        this.domeLight = Math.max(0, Math.min(1, value));
    }

    turnFuelSelector() {}
    toggleFuelShutoff() {}

    get busPowered() {
        return this.switches.masterBat && (this.battery > 0.05 || this.alternatorOn);
    }

    get alternatorOn() {
        return this.switches.alternator && this.running && this.engineRpm > ENGINE_100 * 0.6 && !this._failed('alternator');
    }

    // Panne programmable active (Failures.js) ; false sans module de pannes
    _failed(id) {
        return this.failures?.failed(id) ?? false;
    }

    // Pression hydraulique (servos des commandes) : perdue seulement par la panne (POH p. 3-7) ; pas d'interrupteur HYD
    // ni de voyant au tableau du jeu
    get hydraulics() {
        return !this._failed('hydraulic');
    }

    // Autorité du cyclique (HeliModel.controlAuthority, 1 = intacte) : réduite sous la panne hydraulique
    get controlAuthority() {
        return this.hydraulics ? 1 : HYD_AUTHORITY;
    }

    // Pression d'huile (psi) : aiguille d'avant le lot 11 (R44Model.js, non relu : ~75 psi au-delà de 2 000 tr/min),
    // multipliée par la pression restante (1 sans panne : même valeur)
    get oilPsi() {
        return this.running ? (25 + 50 * Math.min(1, this.rpm / 2000)) * this.oilPressure : 0;
    }

    get volts() {
        return this.busPowered ? (this.alternatorOn ? 28 : 24 * Math.min(1, 0.85 + this.battery * 0.15)) : 0;
    }

    get amps() {
        if (!this.switches.masterBat) return 0;
        return this.alternatorOn ? Math.max(0, 3 + (1 - this.battery) * 40) : -(6 + (this._starter ? 60 : 0));
    }

    get panelLighting() {
        return this.busPowered ? this.panelLights : 0;
    }

    get domeLighting() {
        return this.busPowered ? this.domeLight : 0;
    }

    // Avionique (NAV/COM KX 165, transpondeur KT 76A, boîte audio) : sur la batterie, pas de disjoncteurs à manœuvrer
    get avionicsPowered() { return this.busPowered; }
    get avionics2Powered() { return this.busPowered; }
    get breakers() { return { navcom1: true, navcom2: false, xpdr: true, dme: false, adf: false }; }
    get vacuum() { return true; }               // (instruments gyroscopiques électriques sur le R44)
    get turnCoordinatorPowered() { return this.busPowered; }
    get flapsPowered() { return true; }
    get fuelPumpRunning() { return this.switches.fuelPump && this.busPowered; }

    get lights() {
        const on = this.busPowered;
        return { nav: on && this.switches.nav, beacon: on && this.switches.beacon, strobe: on && this.switches.strobe,
            land: on && this.switches.land, taxi: on && this.switches.land };
    }

    get fuelAvailable() {
        return this.fuel[0] + this.fuel[1] > 0.05;
    }

    // Régime moteur (tr/min), comme Systems.rpm
    get rpm() {
        return this.engineSpeed / RPM_TO_RAD;
    }

    get engineRpm() {
        return this.rpm;
    }

    get enginePercent() {
        return this.rpm / ENGINE_100 * 100;
    }

    get rotorPercent() {
        return this.rotorSpeed / (400 * RPM_TO_RAD) * 100;
    }

    // Admission (0 -> 1) : poignée des gaz + corrélateur du collectif
    get throttle() {
        return Math.max(0, Math.min(1, this.grip + 0.45 * this.collective));
    }

    // Pression d'admission (inHg, aiguille du tableau) : celle de la loi du moteur (voir POWER_PER_INHG), de la MAP de
    // combustion nulle à la MAP pleins gaz selon l'admission ; moteur arrêté : pression ambiante (avant le lot 14 :
    // 10 + 19 × admission, ni altitude ni plaque p. 2-9)
    get manifoldPressure() {
        const air = this._air;
        if (!this.running) return air.ambient;
        return air.zero + this._admission * (air.full - air.zero);
    }

    get power() {
        return this.running ? 1 : 0;
    }

    get fuelFraction() {
        return (this.fuel[0] + this.fuel[1]) / (FUEL_MAIN + FUEL_AUX);
    }

    // Débit (gal/h) : voir BSFC_MCP
    get fuelFlow() {
        return this.running ? GPH_PER_WATT * this._combustionPower : 0;
    }

    get cranking() {
        return this._starter && this.switches.masterBat && this.battery > 0.05;
    }

    get clutchMoving() {
        return this.switches.clutch ? this.clutch < 1 : this.clutch > 0;
    }

    // Voyants et alarmes sonores (lot 14, E6 : LOW RPM coupé collectif en bas, survitesse, FULL THROTTLE, LOW FUEL retardé)
    get warnings() {
        const powered = this.busPowered;
        const rotor = this.rotorPercent;
        // (rotor arrêté moteur arrêté : rien, comme avant)
        const lowRpm = powered && rotor < LOW_RPM && (this.running || rotor > 5) && this.collective > COLLECTIVE_DOWN;
        return {
            lowRpm,
            lowRpmHorn: lowRpm,                 // (klaxon et voyant ensemble, POH p. 3-11)
            overspeed: powered && rotor >= OVERSPEED_WARN,
            fullThrottle: powered && this.running && this.throttle >= FULL_THROTTLE,
            // (panne d'embrayage : allumé en permanence, le vérin cherche à retendre ; disjoncteur tiré : éteint)
            clutch: powered && this.clutchBreaker && (this.clutchMoving || this._failed('clutch')),
            starter: powered && this.cranking,
            alt: powered && !this.alternatorOn,
            brake: powered && this.rotorBrake,
            lowFuel: powered && this._lowFuelTime >= LOW_FUEL_DELAY,
            govOff: powered && !this.switches.governor,
            // (sans panne, oilPsi ≥ 50 dès 1 000 tr/min : le seuil de pression ne change rien)
            oil: powered && (!this.running || this.rpm < 1000 || this.oilPsi < OIL_PSI_LIGHT),
        };
    }

    // Couple transmis au rotor (N·m) pour sa vitesse Ω (rad/s), sur dt secondes : intègre le régime moteur ; air : état
    // de l'atmosphère au moteur (Atmosphere.isa : pression, température ; HeliModel le passe), atmosphère type au niveau
    // de la mer s'il manque
    drive(rotorSpeed, dt, air = SEA_LEVEL) {
        this.rotorSpeed = rotorSpeed;
        const w = this.engineSpeed;
        const engine = this._air = engineAir(air);
        // Couple de combustion : admission × couple pleins gaz de cet air, moteur en marche et alimenté
        let combustion = 0;
        if (this.running) {
            // Admission : à papillon partiellement ouvert, la pression d'admission monte quand le régime baisse (le
            // moteur « tient » mieux sous la charge : il ne cale pas au premier effort)
            const throttle = IDLE_OPEN + (1 - IDLE_OPEN) * this.throttle;
            const admission = Math.min(1, throttle * Math.min(2.5, Math.max(1, (0.6 * ENGINE_100 * RPM_TO_RAD / Math.max(1, w)) ** 0.8)));
            this._admission = admission;
            const mixture = this.mixture > 0.6 ? 1 : this.mixture / 0.6;
            combustion = engine.fullTorque * admission * mixture * (this.key === 1 || this.key === 2 ? 0.96 : 1);
        }
        this._combustionPower = combustion * w;
        // (moteur serré faute d'huile : le démarreur ne le fait plus tourner)
        const starter = this.cranking && this.oilDamage < 1 ? STARTER_TORQUE * Math.max(0, 1 - w / 60) : 0;
        // Frottements et pompage (compressions à l'arrêt : le moteur s'arrête vite)
        const friction = engineFriction(w, this.running);
        // Courroies : glissent tant qu'elles ne sont pas tendues ; roue libre (le rotor n'entraîne jamais le moteur).
        // Panne d'embrayage : courroies détendues, capacité réduite (patinage sous forte charge)
        const slip = w / RATIO - rotorSpeed;
        let capacity = CLUTCH_CAPACITY * this.clutch ** 4;
        if (this._failed('clutch')) capacity *= CLUTCH_FAILED_CAPACITY;
        const belt = slip > 0 ? Math.min(capacity, BELT_STIFFNESS * this.clutch * slip) : 0;
        const net = combustion + starter - friction - belt / RATIO;
        this.engineSpeed = Math.max(0, w + net / ENGINE_INERTIA * dt);
        this._load = this.running ? Math.min(1, Math.max(0, belt * rotorSpeed / P_MCP)) : 0;
        return belt;
    }

    // delta (s) ; collective : pas collectif (0 -> 1) ; airspeed (m/s)
    update(delta, collective = 0) {
        this._time += delta;
        this.collective = collective;
        const was = this.running;
        // Clé relâchée : revient de START sur BOTH (moteur parti, ou au bout de STARTER_HOLD s)
        if (this._starter) {
            this._starterTimer -= delta;
            if (this._starterTimer <= 0 || (this.running && this.rpm > 900)) {
                const failed = !this.running;
                this.releaseStarter();
                // Démarrage raté : pourquoi (message pour le pilote)
                if (failed) this.dispatchEvent(new CustomEvent('startfail', {
                    detail: this._startFailure() ?? 'Le moteur n\'est pas parti : recommencez (clé sur START)' }));
            }
        }
        // Démarreur : clé sur START, batterie ; le moteur part dès qu'il tourne assez, mixture riche, gaz fermés
        if (this.cranking && !this.running) {
            this._cranked += delta;
            if (this.rpm > 180 && this._cranked > 1.3 && !this._startFailure()) {
                this.running = true;
                this.stopReason = null;
                this.dispatchEvent(new Event('start'));
            }
        } else if (!this.cranking) this._cranked = 0;
        // Pannes : pression d'huile qui tombe, moteur qui s'use jusqu'au serrage (plus vite à forte charge)
        if (this._failed('oilPressure')) {
            this.oilPressure = Math.max(0, this.oilPressure - delta / OIL_PRESSURE_DECAY);
            if (this.running && this.oilPressure === 0) {
                const rate = 1 / OIL_SEIZE_TIME_IDLE + (1 / OIL_SEIZE_TIME_FULL - 1 / OIL_SEIZE_TIME_IDLE) * this._load;
                this.oilDamage = Math.min(1, this.oilDamage + rate * delta);
            }
        } else if (this.oilPressure !== 1 || this.oilDamage !== 0) {
            this.oilPressure = 1;
            this.oilDamage = 0;
        }
        // Arrêt : clé sur OFF, mixture coupée, panne sèche, moteur calé (trop chargé) ; pannes : moteur, serrage
        if (this.running) {
            if (this.key === 0 || this.mixture < 0.1 || !this.fuelAvailable) this._stop();
            else if (this.rpm < 350 && !this.cranking) this._stop();
            else if (this._failed('engine')) this._stop('panne');
            else if (this.oilDamage >= 1) this._stop('huile');
        }
        // Embrayage : le vérin tend (ou détend) les courroies, batterie et disjoncteur CLUTCH nécessaires
        if (this.busPowered && this.clutchBreaker) {
            const target = this.switches.clutch ? 1 : 0;
            const before = this.clutch;
            this.clutch += Math.max(-delta / 6, Math.min(delta / CLUTCH_TIME, target - this.clutch));
            if ((before < 1 && this.clutch >= 1) || (before > 0 && this.clutch <= 0)) this._changed();
        }
        // Régulateur : au-dessus de 80 % moteur, poignée tournée pour tenir 102 % (rotor) ; coupé, la poignée reste là
        // Panne : il pousse la poignée vers l'ouverture (survitesse), le pilote le surmonte à la poignée, puis le coupe
        if (this.switches.governor && this.busPowered && this.running && this.enginePercent > 80 && this._failed('governor')) {
            this._governorError = null;
            this.grip = Math.min(1, this.grip + GOV_RUNAWAY_RATE * delta);
        } else if (this.switches.governor && this.busPowered && this.running && this.enginePercent > 80) {
            const error = 102 - this.enginePercent;
            const de = this._governorError === null ? 0 : error - this._governorError;
            this._governorError = error;
            const move = Math.max(-GOV_RATE * delta, Math.min(GOV_RATE * delta, GOV_P * de + GOV_I * error * delta));
            this.grip = Math.max(0, Math.min(1, this.grip + move));
        } else this._governorError = null;
        // Carburant : réservoir principal, puis auxiliaire (ils communiquent)
        const burn = this.fuelFlow * delta / 3600;
        if (burn > 0) {
            if (this.fuel[1] > 0) this.fuel[1] = Math.max(0, this.fuel[1] - burn);
            else this.fuel[0] = Math.max(0, this.fuel[0] - burn);
        }
        // Capteur LOW FUEL : voyant après LOW_FUEL_DELAY s sous le seuil (POH p. 7-26)
        this._lowFuelTime = this.fuel[0] < LOW_FUEL_GAL ? this._lowFuelTime + delta : 0;
        // Batterie et températures
        if (this.switches.masterBat) {
            const load = 0.5 + (this.switches.land ? 0.3 : 0) + (this.cranking ? 5 : 0);
            this.battery = Math.max(0, Math.min(1, this.battery + (this.alternatorOn ? 1 / 500 : -load / BATTERY_LIFE) * delta));
        }
        const hot = this.running ? 80 + 25 * this._load : 15;
        this.oilTemp += (hot - this.oilTemp) * (1 - Math.exp(-delta / 240));
        this.cht += ((this.running ? 170 + 60 * this._load : 15) - this.cht) * (1 - Math.exp(-delta / 90));
        if (this.running) this.hobbs += delta / 3600;
        if (this.running !== was) this._changed();
    }

    _startFailure() {
        // Pannes (lot 11) : rallumage refusé tant que la panne dure, quoi que fasse le pilote
        if (this.oilDamage >= 1) return 'Moteur serré faute d\'huile : il ne repartira pas';
        if (this._failed('engine')) return 'Le moteur ne part pas : panne moteur';
        if (!this.switches.masterBat) return 'Démarreur sans effet : MASTER BATT coupé';
        if (this.battery <= 0.05) return 'Batterie à plat';
        if (this.mixture < 0.6) return 'Mixture tirée : poussez la commande rouge (riche)';
        if (this.grip > 0.25) return 'Gaz trop ouverts : fermez la poignée tournante (touche Y)';
        if (this.key < 3 && this.key !== 4) return 'Clé : passez sur START';
        if (!this.fuelAvailable) return 'Réservoirs vides';
        if (this.clutch > 0.2) return 'Embrayé : débrayez (CLUTCH) avant de démarrer';
        return null;
    }

    // reason : 'panne', 'huile' (pannes programmables) ou null
    _stop(reason = null) {
        this.running = false;
        this.stopReason = reason;
        this.dispatchEvent(new Event('stop'));
    }

    _changed() {
        this.dispatchEvent(new Event('change'));
    }
}

export { R44Systems, KEY as R44_KEY, RATIO as R44_RATIO, ENGINE_100 as R44_ENGINE_100 };
