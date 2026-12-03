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
const BATTERY_LIFE = 1800;             // batterie seule : ~30 min (s)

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
        this.running = true;
        this.rpm = 800;
        this._crank = 0;                // temps de démarreur restant (s)
        this._cranked = 0;              // temps de démarreur écoulé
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
        return Math.max(this.carbIce.roughness, this._fuelFeedWeak ? 0.5 : 0);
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
            && this.running && this.rpm > 1000;
    }

    // Barres avionique (interrupteur AVIONICS en deux moitiés) : BUS 1 = audio, NAV/COM 1, transpondeur ;
    // BUS 2 = NAV/COM 2, DME, ADF
    get avionicsPowered() {
        return this.busPowered && this.switches.avionics && this.breakers.avn1;
    }

    get avionics2Powered() {
        return this.busPowered && this.switches.avionics2 && this.breakers.avn2;
    }

    // Tension du réseau (V) : ~14 V alternateur en charge, ~12 V sur batterie seule
    get volts() {
        if (!this.busPowered) return 0;
        return this.alternatorOn ? 14.1 + Math.min(0.2, (1 - this.battery) * 2) : 11.6 + this.battery * 0.9;
    }

    get flapsPowered() {
        return this.busPowered && this.breakers.flap;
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

    // Dépression (pompe entraînée par le moteur) : horizon artificiel et conservateur de cap
    get vacuum() {
        return this.running && this.rpm > 600;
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
    get singleMagneto() {
        return this.magnetos === 1 || this.magnetos === 2;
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
        return (this.singleMagneto ? 0.93 : 1) * feed * this.carbIce.power;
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
            oilPress: !this.running || this.rpm < 500,
            vacL: !this.vacuum, vacR: !this.vacuum,
            volts: !this.alternatorOn,
        };
    }

    // throttle : 0 -> 1 ; airspeed (m/s) : fait tourner l'hélice moteur coupé ; modelRpm : régime calculé par le modèle de
    // vol (FlightModel.rpm, équilibre moteur / hélice), suivi quand le moteur tourne ; null : formule d'ici
    update(delta, throttle, airspeed, modelRpm = null) {
        this._throttle = throttle;
        this._time = (this._time ?? 0) + delta;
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
            if (!this.running && canStart && this._cranked > needed && this.carbIce.ice < 0.9) {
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
        if (!this.running) this.carbIce.update(delta, { temp: this.outsideTemp, dew: this.dewPoint, throttle, heat: this.switches.carbHeat, running: false });
        // Arrêts : magnétos coupées, étouffoir, panne sèche, givrage
        if (this.running) {
            // Givrage : la glace se forme selon la météo et la puissance, fond réchauffe tirée ; venturi bouché : arrêt
            this.carbIce.update(delta, { temp: this.outsideTemp, dew: this.dewPoint, throttle, heat: this.switches.carbHeat, running: true, scale: this.icingScale ?? 1 });
            if (this.magnetos === 0 || this.mixture < 0.08) this._stop();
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
        // Batterie : se décharge sans alternateur, se recharge avec
        if (this.switches.masterBat) {
            const load = 0.4 + (this.switches.avionics ? 0.15 : 0) + (this.switches.avionics2 ? 0.15 : 0)
                + (this.switches.land || this.switches.taxi ? 0.2 : 0)
                + (this.switches.pitotHeat ? 0.3 : 0)
                + (starting ? 4 : 0);
            this.battery = Math.max(0, Math.min(1, this.battery + (this.alternatorOn ? 1 / 600 : -load / BATTERY_LIFE) * delta));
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

    // Pourquoi le moteur n'a pas démarré (message pour le pilote)
    _startFailure() {
        if (!this.switches.masterBat) return 'Démarreur sans effet : master BAT coupé';
        if (this.battery <= 0.05) return 'Batterie à plat';
        if (this.fuelShutoff) return 'Pas de carburant : robinet coupé (pupitre, bouton rouge à pousser)';
        if (!this.fuelAvailable) return 'Pas de carburant : réservoir choisi vide (sélecteur au plancher)';
        if (this.mixture <= 0.25) return 'Mixture tirée : poussez la manette rouge';
        if (this.carbIce.ice >= 0.9) return 'Carburateur givré : tirez la réchauffe (CARB HEAT) et attendez que la glace fonde';
        return 'Le moteur tousse sans partir : insistez au démarreur (ou amorcez : 2 à 6 coups d’amorceur, bouton PRIMER)';
    }

    // reason : 'givrage' (carburateur bouché par la glace), sinon null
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

export { Systems, BREAKERS, AVIONICS_BREAKERS, TOGGLES, MAGNETOS, FUEL_SELECTOR, TANK_CAPACITY, GALLON };
