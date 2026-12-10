// Systèmes du F-15C, comme Systems.js pour le Cessna : électricité (batterie, génératrices), démarrage des réacteurs par
// le JFS (petite turbine de démarrage), deux réacteurs F100 (régime N2, postcombustion), carburant, feux, verrière.
// Même interface que Systems.js là où le simulateur les lit tous les deux (rpm, power, running, lights, switches,
// reset, coldAndDark, update, événements change / start / stop / startfail) ; le modèle de vol reçoit la poussée
// (thrust, N) plutôt qu'une puissance.
//
// Mise en route (procédure simplifiée du vrai avion) :
//   1. BATT sur ON ;
//   2. JFS : tirer la poignée, la turbine monte en régime (~8 s, voyant JFS READY) ;
//   3. ENG MASTER gauche et droit sur ON (pompes carburant) ;
//   4. ENG CRANK droit : le JFS entraîne le réacteur, qui s'allume vers 18 % de N2 et se stabilise au ralenti
//      (~65 %) ; puis le gauche. Le JFS s'arrête seul une fois les deux réacteurs lancés.
// Arrêt : ENG MASTER sur OFF.
// Manette des gaz (0 -> 1) : ralenti -> plein gaz sec (MIL) jusqu'à 85 %, puis les 5 étages de postcombustion (AB).

const IDLE_N2 = 65;                 // % : ralenti
const LIGHT_OFF_N2 = 18;            // % : allumage pendant le lancement
const CRANK_N2 = 24;                // % : régime auquel le JFS entraîne le réacteur
const JFS_SPOOL = 8;                // s : JFS prêt
const JFS_RUN_AFTER = 6;            // s : le JFS s'arrête après le lancement du dernier réacteur
const MIL = 0.85;                   // manette : plein gaz sec, au-delà postcombustion
const DRY_THRUST = 64900;           // N par réacteur, plein gaz sec
const AB_THRUST = 105700;           // N par réacteur, postcombustion à fond
const IDLE_THRUST = 3500;           // N par réacteur au ralenti
const FUEL_CAPACITY = 6100;         // kg (carburant interne)
const FUEL_DEFAULT = 4600;          // kg au départ (~75 %)
const LOW_FUEL = 900;               // kg : alarme BINGO
// Débit carburant d'un réacteur (kg/h) : ralenti, plein gaz sec, postcombustion à fond
const FLOW_IDLE = 500, FLOW_MIL = 4700, FLOW_AB = 19000;
const BATTERY_LIFE = 1200;          // s sur batterie seule

// Pannes programmables (lot 11, étape 2 ; Failures.js : jetEngine, generator, hydraulic). Le manuel du F-15
// (T.O. 1F-15A-1) n'est pas public : tout ce qui suit est non relu, sauf ce qui vient de la NASA (docs/lot-11-sources.md,
// section 2). Sans panne active (ou sans module de pannes : null au banc), aucun calcul ne change
const SIDES = ['gauche', 'droite'];
// Pompes hydrauliques entraînées par les réacteurs (boîtiers d'accessoires) : pression au-delà de 40 % de N2, le seuil
// d'avant le lot 11 (argument hydraulics des entrées d'air de simulator.js) ; non relu. Circuits : PC-1 (réacteur
// gauche) et PC-2 (réacteur droit) pour les commandes de vol, UTILITY (les deux) pour le reste et en secours des
// commandes (architecture d'après R. S. Andrews, McDonnell, reproduit par f15sim.com : source secondaire, non relu)
const HYD_PUMP_N2 = 40;
// Autorité des gouvernes (FlightModel.controlAuthority) sous la panne hydraulique : 1 avec un circuit de commande (PC-1 ou
// PC-2 : « un seul circuit suffit pour voler et se poser », Andrews, non relu), 0,6 avec UTILITY seul (non relu), 0,1 sans
// aucun circuit (plancher, non relu : le F-15 se pilote alors aux moteurs, NASA TM-4320 p. 3-4 et TM-4590, relu, ce que
// le modèle de vol ne sait pas faire : pas de moment de poussée ; « commandes quasi perdues »)
const AUTHORITY_UTILITY = 0.6;
const AUTHORITY_NONE = 0.1;

const TOGGLES = ['battery', 'genL', 'genR', 'masterL', 'masterR', 'nav', 'beacon', 'strobe', 'land', 'taxi', 'canopy'];

class JetEngine {
    constructor() {
        this.n2 = 0;          // régime (%)
        this.running = false;
        this.ab = 0;          // postcombustion (0 -> 1)
        this.cranking = false;
    }
}

class JetSystems extends EventTarget {
    constructor() {
        super();
        this.engines = [new JetEngine(), new JetEngine()];   // gauche, droit
        this.fuelLoad = FUEL_DEFAULT;
        this.failures = null;       // pannes programmables (Failures.js), posé par simulator.js ; null : aucune panne
        this.reset();
    }

    // Prêt à voler : réacteurs au ralenti, tout allumé sauf les phares, verrière fermée
    reset() {
        this.switches = {
            battery: true, genL: true, genR: true, masterL: true, masterR: true,
            nav: true, beacon: true, strobe: true, land: false, taxi: false, canopy: false,   // canopy : true = ouverte
        };
        for (const e of this.engines) Object.assign(e, { n2: IDLE_N2, running: true, ab: 0, cranking: false });
        this.jfs = 0;               // régime du JFS (0 -> 1, prêt à 1)
        this.jfsRunning = false;
        this._jfsStop = 0;
        this.crank = -1;            // réacteur entraîné par le JFS (0 gauche, 1 droit, -1 aucun)
        this.fuelKg = this.fuelLoad;
        this.battery = 1;
        this.brake = false;
        this.panelLights = 0.8;
        this.domeLight = 0;
        this.mixture = 1;           // (sans objet : compatibilité avec Systems.js)
        this._throttle = 0;
        this._flamedOut = [false, false];   // panne jetEngine : extinction déjà faite (une fois par panne)
        this._relightRefused = [false, false];
        this._changed();
    }

    // Au parking, éteint : tout coupé, réacteurs arrêtés, verrière ouverte
    coldAndDark() {
        for (const id of Object.keys(this.switches)) this.switches[id] = false;
        this.switches.canopy = true;
        for (const e of this.engines) Object.assign(e, { n2: 0, running: false, ab: 0, cranking: false });
        this.jfs = 0;
        this.jfsRunning = false;
        this.crank = -1;
        this.panelLights = 0;
        this._flamedOut = [false, false];
        this._relightRefused = [false, false];
        this._changed();
    }

    // --- Commandes (clics en cabine, tablette) -----------------------------------------------

    toggle(id) {
        if (id in this.switches) this.switches[id] = !this.switches[id];
        this._changed();
    }

    // Poignée du JFS : tirée, la turbine démarre (batterie nécessaire) ; tirée de nouveau, elle s'arrête
    pullJfs() {
        if (this.jfsRunning) this.jfsRunning = false;
        else if (this.busPowered) {
            this.jfsRunning = true;
            this._jfsStop = 0;
        } else this.dispatchEvent(new CustomEvent('startfail', { detail: 'JFS sans effet : batterie coupée (BATT)' }));
        this._changed();
    }

    // ENG CRANK : le JFS (prêt) entraîne le réacteur choisi (0 gauche, 1 droit)
    crankEngine(side) {
        const e = this.engines[side];
        if (e.running) return;
        if (!this.jfsReady) {
            this.dispatchEvent(new CustomEvent('startfail', { detail: this.jfsRunning ? 'Attendez JFS READY (le JFS monte en régime)' : 'Lancement impossible : démarrez d\'abord le JFS (poignée JFS)' }));
            return;
        }
        this.crank = this.crank === side ? -1 : side;
        this._changed();
    }

    setPanelLights(value) {
        this.panelLights = Math.max(0, Math.min(1, value));
        this._changed();
    }

    setDomeLight(value) {
        this.domeLight = Math.max(0, Math.min(1, value));
        this._changed();
    }

    setMixture() { /* (pas de mixture sur un réacteur) */ }
    // (commandes propres au Cessna : sans objet sur le F-15, appelées par ses tuiles de tablette)
    turnMagnetos() {}
    turnFuelSelector() {}
    toggleFuelShutoff() {}

    // --- État -------------------------------------------------------------------------------------

    get jfsReady() {
        return this.jfsRunning && this.jfs >= 1;
    }

    get running() {
        return this.engines.some((e) => e.running);
    }

    get generatorOn() {
        return this._generatorOk(0) || this._generatorOk(1);
    }

    // Génératrice d'un côté (0 gauche, 1 droite) : interrupteur, réacteur au-delà de 55 %, pas en panne (generator)
    _generatorOk(side) {
        return (side === 0 ? this.switches.genL : this.switches.genR) && this.engines[side].running && this.engines[side].n2 > 55
            && !this._failedSide('generator', side);
    }

    // --- Pannes (lot 11) -----------------------------------------------------------------------------------

    _failed(id) {
        return this.failures?.failed(id) ?? false;
    }

    // Panne active du côté donné (params.side : 'gauche' ou 'droite')
    _failedSide(id, side) {
        return this._failed(id) && SIDES.indexOf(this.failures.params(id)?.side ?? SIDES[0]) === side;
    }

    // Circuits hydrauliques sous pression { pc1, pc2, utility } : pompes des réacteurs, moins le circuit en panne
    get hydraulics() {
        const pump = this.engines.map((e) => e.running && e.n2 > HYD_PUMP_N2);
        const lost = this._failed('hydraulic') ? this.failures.params('hydraulic')?.circuit ?? 'pc1' : null;
        return {
            pc1: pump[0] && lost !== 'pc1' && lost !== 'all',
            pc2: pump[1] && lost !== 'pc2' && lost !== 'all',
            utility: (pump[0] || pump[1]) && lost !== 'utility' && lost !== 'all',
        };
    }

    // Pression hydraulique quelque part (entrées d'air : sans elle, position haute de secours, NASA TM-4590 p. 4 du PDF,
    // relu) ; sans panne : un réacteur au-delà de 40 % (calcul d'avant le lot 11)
    get hydraulicPressure() {
        const h = this.hydraulics;
        return h.pc1 || h.pc2 || h.utility;
    }

    // Autorité des gouvernes (FlightModel.controlAuthority, 1 = intacte) : réduite seulement sous la panne hydraulique.
    // (Sans panne, deux réacteurs éteints laissent l'autorité à 1 : comportement d'avant le lot 11, gardé)
    get controlAuthority() {
        if (!this._failed('hydraulic')) return 1;
        const h = this.hydraulics;
        return h.pc1 || h.pc2 ? 1 : h.utility ? AUTHORITY_UTILITY : AUTHORITY_NONE;
    }

    get busPowered() {
        return this.generatorOn || (this.switches.battery && this.battery > 0);
    }

    get volts() {
        return this.generatorOn ? 28 : this.busPowered ? 24 + this.battery * 1.5 : 0;
    }

    get flapsPowered() {
        return this.busPowered;
    }

    get gaugesPowered() {
        return this.busPowered;
    }

    get panelLighting() {
        return this.busPowered ? this.panelLights : 0;
    }

    get domeLighting() {
        return this.busPowered ? this.domeLight : 0;
    }

    get vacuum() {
        return this.busPowered;   // (instruments gyroscopiques électriques)
    }

    get turnCoordinatorPowered() {
        return this.busPowered;
    }

    get fuelPumpRunning() {
        return false;
    }

    get cranking() {
        return this.crank >= 0;
    }

    get lights() {
        const on = this.busPowered;
        return {
            beacon: on && this.switches.beacon, nav: on && this.switches.nav, strobe: on && this.switches.strobe,
            land: on && this.switches.land, taxi: on && this.switches.taxi,
        };
    }

    // Régime moyen (%), et « rpm » : N2 × 27 (100 % <-> 2 700, le régime maxi du Cessna) pour ce qui lit un régime
    // sans connaître l'avion (bruit des autres joueurs, message multijoueur)
    get n2() {
        return (this.engines[0].n2 + this.engines[1].n2) / 2;
    }

    get rpm() {
        return this.n2 * 27;
    }

    // Postcombustion moyenne (0 -> 1)
    get afterburner() {
        return (this.engines[0].ab + this.engines[1].ab) / 2;
    }

    // Part de la poussée maxi (0 -> 1), comme la puissance du Cessna
    get power() {
        return this.thrust / (2 * AB_THRUST);
    }

    // Poussée totale (N, niveau de la mer)
    get thrust() {
        return this.engines.reduce((sum, e) => sum + this._engineThrust(e), 0);
    }

    _engineThrust(e) {
        if (!e.running) return 0;
        const dry = Math.max(0, (e.n2 - IDLE_N2) / (100 - IDLE_N2));
        return IDLE_THRUST + (DRY_THRUST - IDLE_THRUST) * dry ** 1.6 + (AB_THRUST - DRY_THRUST) * e.ab;
    }

    // Débit carburant total (kg/h)
    get fuelFlow() {
        return this.engines.reduce((sum, e) => {
            if (!e.running) return sum;
            const dry = Math.max(0, (e.n2 - IDLE_N2) / (100 - IDLE_N2));
            return sum + FLOW_IDLE + (FLOW_MIL - FLOW_IDLE) * dry ** 1.5 + (FLOW_AB - FLOW_MIL) * e.ab;
        }, 0);
    }

    // Carburant restant (0 -> 1), pour la jauge du HUD
    get fuelFraction() {
        return this.fuelKg / FUEL_CAPACITY;
    }

    get fuelMass() {
        return this.fuelKg;
    }

    get warnings() {
        return {
            bingo: this.fuelKg < LOW_FUEL,
            genL: !this._generatorOk(0),
            genR: !this._generatorOk(1),
            oilL: !this.engines[0].running, oilR: !this.engines[1].running,
            jfs: this.jfsRunning, canopy: this.switches.canopy,
            hydraulic: this._failed('hydraulic'),   // (panne hydraulique : voyant HYD, F15Warnings)
        };
    }

    // throttle : 0 -> 1 (manette) ; airspeed (m/s) : un réacteur arrêté tourne un peu dans le vent (moulinet)
    update(delta, throttle, airspeed) {
        this._throttle = throttle;
        // JFS : monte en régime, s'arrête sans courant ou une fois les deux réacteurs lancés
        if (this.jfsRunning && !this.busPowered) this.jfsRunning = false;
        this.jfs = this.jfsRunning ? Math.min(1, this.jfs + delta / JFS_SPOOL) : Math.max(0, this.jfs - delta / 3);
        if (this.jfsRunning && this.engines.every((e) => e.running) && this.crank < 0) {
            this._jfsStop += delta;
            if (this._jfsStop > JFS_RUN_AFTER) {
                this.jfsRunning = false;
                this._changed();
            }
        } else this._jfsStop = 0;
        if (this.crank >= 0 && !this.jfsReady) this.crank = -1;

        const dryTarget = Math.min(1, throttle / MIL);
        const abTarget = Math.max(0, (throttle - MIL) / (1 - MIL));
        this.engines.forEach((e, side) => {
            const master = side === 0 ? this.switches.masterL : this.switches.masterR;
            const fuel = master && this.fuelKg > 0;
            e.cranking = this.crank === side;
            // Panne jetEngine (lot 11, non relu) : extinction une fois au début de la panne (événement stop, reason
            // 'panne') ; rallumage au JFS refusé tant que la panne dure, sauf params.relight
            const failed = this._failedSide('jetEngine', side);
            if (failed && !this._flamedOut[side]) {
                this._flamedOut[side] = true;
                if (e.running) {
                    e.running = false;
                    e.ab = 0;
                    this.dispatchEvent(new CustomEvent('stop', { detail: { side, reason: 'panne' } }));
                    this._changed();
                }
            } else if (!failed) this._flamedOut[side] = false;
            const noLight = failed && !this.failures.params('jetEngine')?.relight;
            if (noLight && e.cranking && e.n2 >= LIGHT_OFF_N2 && !this._relightRefused[side]) {
                this._relightRefused[side] = true;
                this.dispatchEvent(new CustomEvent('startfail', { detail: `Réacteur ${side ? 'droit' : 'gauche'} : pas d'allumage (panne)` }));
            } else if (!e.cranking) this._relightRefused[side] = false;
            // Allumage : entraîné par le JFS au-delà de 18 %, carburant ouvert
            if (!e.running && e.cranking && fuel && e.n2 >= LIGHT_OFF_N2 && !noLight) {
                e.running = true;
                this.crank = -1;
                this.dispatchEvent(new CustomEvent('start', { detail: { side } }));
                this._changed();
            }
            // Arrêt : ENG MASTER coupé ou panne sèche
            if (e.running && !fuel) {
                e.running = false;
                e.ab = 0;
                this.dispatchEvent(new CustomEvent('stop', { detail: { side } }));
                this._changed();
            }
            let target;
            if (e.running) target = IDLE_N2 + (100 - IDLE_N2) * dryTarget;
            else if (e.cranking) target = CRANK_N2;
            else target = Math.min(12, airspeed * 0.08);   // moulinet
            // Montée en régime : ~4 s du ralenti au plein gaz, plus lente au lancement ; descente un peu plus rapide
            const rate = e.running ? (target > e.n2 ? 9 : 14) : (e.cranking ? 3 : 6);
            e.n2 += Math.max(-rate * delta, Math.min(rate * delta, (target - e.n2) * Math.min(1, delta * 2.5)));
            // Postcombustion : seulement à plein régime sec, allumée en ~0,5 s
            const ab = e.running && e.n2 > 97 ? abTarget : 0;
            e.ab += (ab - e.ab) * Math.min(1, delta * (ab > e.ab ? 2.5 : 4));
        });

        // Carburant
        this.fuelKg = Math.max(0, this.fuelKg - this.fuelFlow * delta / 3600);
        // Batterie : se recharge avec une génératrice, se décharge sinon
        if (this.switches.battery) {
            const load = 0.3 + (this.jfsRunning && this.jfs < 1 ? 3 : 0);
            this.battery = Math.max(0, Math.min(1, this.battery + (this.generatorOn ? 1 / 300 : -load / BATTERY_LIFE) * delta));
        }
    }

    _changed() {
        this.dispatchEvent(new Event('change'));
    }
}

export { JetSystems, TOGGLES as JET_TOGGLES, FUEL_CAPACITY as JET_FUEL_CAPACITY, MIL as JET_MIL };
