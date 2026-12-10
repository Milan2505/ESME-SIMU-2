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
// - alarmes : klaxon et voyant LOW RPM sous 97 % de régime rotor (klaxon coupé collectif en bas), voyants ALT,
//   CLUTCH, STARTER ON, ROTOR BRAKE, LOW FUEL, GOV OFF, OIL.

const RATIO = 6.6625;                 // tours moteur par tour de rotor (100 % : 2 665 / 400 tr/min)
const ENGINE_100 = 2665;              // tr/min moteur à 100 %
const RPM_TO_RAD = Math.PI / 30;
const P_MAX = 153000;                 // W : 205 ch (puissance de décollage limitée du Raven II)
const Q_MAX = 700;                    // N·m de couple à pleine admission (le frottement en prend ~150 à 100 %)
const ENGINE_INERTIA = 1.6;           // kg·m² (vilebrequin, volant, poulie)
const CLUTCH_TIME = 20;               // s : tension des courroies
const CLUTCH_CAPACITY = 5000;         // N·m au rotor, courroies tendues (× tension³ : elles patinent au début)
const BELT_STIFFNESS = 12000;         // N·m par rad/s de glissement
const STARTER_TORQUE = 85;            // N·m (démarreur, à l'arrêt)
const STARTER_HOLD = 4;               // s de démarreur par appui sur START
const FUEL_MAIN = 29.5, FUEL_AUX = 17.2;   // gal US utilisables
const GPH_FULL = 17;                  // gal/h à pleine puissance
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
const GOV_RUNAWAY_RATE = 0.1;         // part de la course de la poignée par s, poussée par le régulateur en panne (non relu ;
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
        this.grip = 0.6;                  // poignée tournante des gaz (0 fermée -> 1 ouverte)
        this.clutch = 1;                  // tension des courroies (0 -> 1)
        this.rotorBrake = false;
        this.fuel = [FUEL_MAIN * 0.7, FUEL_AUX * 0.7];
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
        this._governorIntegral = 0;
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
        this._governorIntegral = 0;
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

    // Pression d'admission (inHg) : ~13 au ralenti, ~25 en vol stationnaire, 29 à pleine admission
    get manifoldPressure() {
        if (!this.running && this.engineSpeed < 5) return 29.6;
        return 10 + 19 * this.throttle * Math.min(1, this.rpm / 1200);
    }

    get power() {
        return this.running ? 1 : 0;
    }

    get fuelFraction() {
        return (this.fuel[0] + this.fuel[1]) / (FUEL_MAIN + FUEL_AUX);
    }

    get fuelFlow() {
        return this.running ? 3 + GPH_FULL * this._load : 0;
    }

    get cranking() {
        return this._starter && this.switches.masterBat && this.battery > 0.05;
    }

    get clutchMoving() {
        return this.switches.clutch ? this.clutch < 1 : this.clutch > 0;
    }

    // Voyants et klaxon
    get warnings() {
        const powered = this.busPowered;
        const rotor = this.rotorPercent;
        const lowRpm = powered && rotor < 97 && (this.running || rotor > 5);
        return {
            lowRpm,
            lowRpmHorn: lowRpm && this.collective > 0.03,   // (coupé collectif tout en bas)
            // (panne d'embrayage : allumé en permanence, le vérin cherche à retendre ; disjoncteur tiré : éteint)
            clutch: powered && this.clutchBreaker && (this.clutchMoving || this._failed('clutch')),
            starter: powered && this.cranking,
            alt: powered && !this.alternatorOn,
            brake: powered && this.rotorBrake,
            lowFuel: powered && this.fuel[0] < 3,
            govOff: powered && !this.switches.governor,
            // (sans panne, oilPsi ≥ 50 dès 1 000 tr/min : le seuil de pression ne change rien)
            oil: powered && (!this.running || this.rpm < 1000 || this.oilPsi < OIL_PSI_LIGHT),
        };
    }

    // Couple transmis au rotor (N·m) pour sa vitesse Ω (rad/s), sur dt secondes : intègre le régime moteur
    drive(rotorSpeed, dt) {
        this.rotorSpeed = rotorSpeed;
        const w = this.engineSpeed;
        // Couple de combustion : admission × couple maxi, moteur en marche et alimenté
        let combustion = 0;
        if (this.running) {
            // Admission : à papillon partiellement ouvert, la pression d'admission monte quand le régime baisse (le
            // moteur « tient » mieux sous la charge : il ne cale pas au premier effort)
            const throttle = 0.09 + 0.91 * this.throttle;
            const admission = Math.min(1, throttle * Math.min(2.5, Math.max(1, (0.6 * ENGINE_100 * RPM_TO_RAD / Math.max(1, w)) ** 0.8)));
            const mixture = this.mixture > 0.6 ? 1 : this.mixture / 0.6;
            combustion = Q_MAX * admission * mixture * (this.key === 1 || this.key === 2 ? 0.96 : 1);
        }
        // (moteur serré faute d'huile : le démarreur ne le fait plus tourner)
        const starter = this.cranking && this.oilDamage < 1 ? STARTER_TORQUE * Math.max(0, 1 - w / 60) : 0;
        // Frottements et pompage (compressions à l'arrêt : le moteur s'arrête vite)
        const friction = w > 0.01 ? 18 + 0.0018 * w * w + (this.running ? 0 : 25) : 0;
        // Courroies : glissent tant qu'elles ne sont pas tendues ; roue libre (le rotor n'entraîne jamais le moteur).
        // Panne d'embrayage : courroies détendues, capacité réduite (patinage sous forte charge)
        const slip = w / RATIO - rotorSpeed;
        let capacity = CLUTCH_CAPACITY * this.clutch ** 4;
        if (this._failed('clutch')) capacity *= CLUTCH_FAILED_CAPACITY;
        const belt = slip > 0 ? Math.min(capacity, BELT_STIFFNESS * this.clutch * slip) : 0;
        const net = combustion + starter - friction - belt / RATIO;
        this.engineSpeed = Math.max(0, w + net / ENGINE_INERTIA * dt);
        this._load = this.running ? Math.min(1, Math.max(0, belt * rotorSpeed / P_MAX)) : 0;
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
            this._governorIntegral = 0;
            this.grip = Math.min(1, this.grip + GOV_RUNAWAY_RATE * delta);
        } else if (this.switches.governor && this.busPowered && this.running && this.enginePercent > 80) {
            const error = 102 - this.enginePercent;
            this._governorIntegral = Math.max(-0.6, Math.min(0.6, this._governorIntegral + error * 0.02 * delta));
            this.grip = Math.max(0, Math.min(1, this.grip + (error * 0.06 + this._governorIntegral * 0.2) * delta));
        } else this._governorIntegral = 0;
        // Carburant : réservoir principal, puis auxiliaire (ils communiquent)
        const burn = this.fuelFlow * delta / 3600;
        if (burn > 0) {
            if (this.fuel[1] > 0) this.fuel[1] = Math.max(0, this.fuel[1] - burn);
            else this.fuel[0] = Math.max(0, this.fuel[0] - burn);
        }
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
