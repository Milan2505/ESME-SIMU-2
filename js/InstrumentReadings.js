// Lectures des instruments du Cessna 172P (lot 11, étape 1c) : UN SEUL filtre entre les valeurs vraies et tous leurs
// lecteurs (cabine et HUD extérieur : js/sim/HudState.js ; capteurs du KAP 140 et dépendances de l'initiation :
// simulator.js, autopilotSensors ; carnet : js/sim/Logbook.js, flightSample). Module pur (ni three.js ni DOM), avancé au
// pas de la physique (simulator.js, systemsTick, après systems.update). Testé par tests/instrument-readings.test.js.
// Plan : docs/lot-11-pannes.md (étape 1c).
//
// - Pitot-statique (PitotStatic.js) : pannes `pitot` (cause « glace » : dégagée par la réchauffe PITOT HT après
//   PITOT_DEICE_TIME s ; « insectes » : rien ne la dégage) et `static`, prise de secours (switches.altStatic) ;
// - toupies de l'horizon et du conservateur (Gyros.js, étape 1b) : avancées ici, une seule fois par pas, et lues à travers
//   `gyros` (même interface que Gyros : healthy, indicate), sans second filtrage ;
// - instrument bloqué (panne `instrument`, params.instrument : asi, alt, vsi, ai, dg, tach) : aiguille figée à sa
//   dernière valeur (choix du lot ; IFH FAA-H-8083-15B p. 11-7, relu, pour l'identification seulement), lecture vraie
//   libre ; remise en état : l'aiguille repart.
// CONTOURNEMENT : chaque lecture vaut null tant que rien ne l'écarte de la valeur vraie ; les lecteurs prennent alors la
// valeur qu'ils calculaient avant le lot 11 (readIas(v) rend v tel quel) : sans panne, mêmes valeurs au bit près.
// Rejeu (étape 3b) : replay(sample) pose les lectures enregistrées au carnet (champs « Lu ») telles quelles, sans
// recalcul ni dérive nouvelle ; replay(null) rend la main au vol.
// Unités : comme les lecteurs d'avant le lot 11 (m/s, m, m/s, tr/min ; attitude et cap en degrés, roulis dans le sens de
// PlaneControls.getRoll, comme Gyros.js).

import { PitotStatic } from './PitotStatic.js';
import { altimeterReading } from './Atmosphere.js';

const KT = 0.514444;   // m/s par nœud
const FT = 0.3048;     // m par pied
// Réchauffe du Pitot tenue sans interruption jusqu'à dégager la glace (s) ; coupée, la glace reprend (non relu : aucune
// durée dans PHAK p. 8-11, IFH p. 5-3, POH p. 7-32 lus)
const PITOT_DEICE_TIME = 30;
const INSTRUMENTS = ['asi', 'alt', 'vsi', 'ai', 'dg', 'tach'];

class InstrumentReadings {
    // gyros : toupies (Gyros.js) de l'horizon et du conservateur, null sans toupies (lectures d'attitude = vraies)
    constructor({ gyros = null } = {}) {
        this.gyroscopes = gyros;
        this.pitotStatic = new PitotStatic();
        const self = this;
        // Horizon et conservateur vus par les lecteurs (Cockpit.js, cap du KAP 140, carnet) : toupies, instrument bloqué
        this.gyros = {
            get healthy() { return self._attitudeHealthy(); },
            indicate: (roll, pitch, heading) => self._indicate(roll, pitch, heading),
        };
        this.reset();
    }

    // Nouveau vol : rien de piégé, aucune aiguille figée, pas de rejeu (les toupies sont remises à part : SpawnChoice)
    reset() {
        this.pitotStatic.reset();
        this._held = null;      // { name, value } : instrument bloqué et sa valeur figée
        this._deice = 0;        // s de réchauffe du Pitot tenue
        this._replay = null;    // { ai: { roll, pitch } | null, dg: cap | null } pendant le rejeu
        this._readings = { ias: null, altimeter: null, verticalSpeed: null, rpm: null };
    }

    // Lectures (null : valeur vraie) : ias (m/s), altimeter (m), verticalSpeed (m/s), rpm (compte-tours, tr/min)
    get readings() {
        return this._readings;
    }

    // Lecture de chaque instrument pour la valeur vraie donnée (celle que le lecteur calculait avant le lot 11)
    readIas(value) { return this._readings.ias ?? value; }
    readAltimeter(value) { return this._readings.altimeter ?? value; }
    readVerticalSpeed(value) { return this._readings.verticalSpeed ?? value; }
    readRpm(value) { return this._readings.rpm ?? value; }

    // Instrument bloqué en ce moment (asi, alt, vsi, ai, dg, tach) ou null
    get stuck() {
        return this._held?.name ?? null;
    }

    // Un pas (s ; 0 : rien n'avance). truth : valeurs vraies du pas { cas, ias (m/s), altitude (m, celle de l'altimètre),
    // qnh, setting (hPa), deltaT (K), flaps (0 -> 1), verticalSpeed (m/s), roll, pitch, heading (°), rpm } ; failures :
    // Failures.js (null : aucune panne) ; systems : Systems.js (dépression, réchauffe Pitot, prise de secours) ; random :
    // tirage des toupies (à graine en mode test). Rend les lectures (readings)
    update(dt, truth, { failures = null, systems = null, random = Math.random } = {}) {
        const failed = (id) => failures?.failed(id) ?? false;
        if (dt > 0 && this.gyroscopes) {
            this.gyroscopes.update(dt, { vacuum: systems ? systems.vacuum : true, roll: truth.roll, pitch: truth.pitch, heading: truth.heading, random });
        }
        // Pitot givré : la réchauffe (interrupteur PITOT HT, réseau alimenté) le dégage après PITOT_DEICE_TIME s tenues
        if (failed('pitot') && failures.params('pitot')?.cause === 'glace') {
            if (dt > 0) {
                const heated = Boolean(systems?.switches?.pitotHeat && systems.busPowered);
                this._deice = heated ? this._deice + dt : 0;
                if (this._deice >= PITOT_DEICE_TIME - 1e-9) {
                    this._deice = 0;
                    failures.repair('pitot', 'rechauffe');
                }
            }
        } else this._deice = 0;
        const ps = this.pitotStatic.update(dt, truth, { pitot: failed('pitot'), static: failed('static'), altStatic: Boolean(systems?.switches?.altStatic) });
        // Instrument bloqué : valeur figée à l'instant où la panne commence (ou change d'instrument)
        const name = failed('instrument') ? failures.params('instrument')?.instrument ?? null : null;
        if (!INSTRUMENTS.includes(name)) this._held = null;
        else if (this._held?.name !== name) this._held = { name, value: this._capture(name, truth, ps) };
        const r = this._readings, held = this._held;
        r.ias = held?.name === 'asi' ? held.value : ps.ias;
        r.altimeter = held?.name === 'alt' ? held.value : ps.altimeter;
        r.verticalSpeed = held?.name === 'vsi' ? held.value : ps.verticalSpeed;
        r.rpm = held?.name === 'tach' ? held.value : null;
        return r;
    }

    // Lecture de l'instrument au moment où il se bloque
    _capture(name, truth, ps) {
        switch (name) {
            case 'asi': return ps.ias ?? truth.ias;
            case 'alt': return ps.altimeter ?? altimeterReading(truth.altitude, truth.qnh, truth.setting, truth.deltaT ?? 0);
            case 'vsi': return ps.verticalSpeed ?? truth.verticalSpeed;
            case 'ai': { const g = this._toupies(truth.roll, truth.pitch, truth.heading); return { roll: g.roll, pitch: g.pitch }; }
            case 'dg': return this._toupies(truth.roll, truth.pitch, truth.heading).heading;
            case 'tach': return truth.rpm;
            default: return null;
        }
    }

    // Lectures des toupies seules (sans instrument bloqué)
    _toupies(roll, pitch, heading) {
        return this.gyroscopes ? this.gyroscopes.indicate(roll, pitch, heading) : { roll, pitch, heading };
    }

    _attitudeHealthy() {
        if (this._replay) return !this._replay.ai && this._replay.dg === null;
        const name = this._held?.name;
        if (name === 'ai' || name === 'dg') return false;
        return this.gyroscopes ? this.gyroscopes.healthy : true;
    }

    _indicate(roll, pitch, heading) {
        if (this._replay) {
            const rp = this._replay;
            return { roll: rp.ai?.roll ?? roll, pitch: rp.ai?.pitch ?? pitch, heading: rp.dg ?? heading };
        }
        const g = this._toupies(roll, pitch, heading), held = this._held;
        if (held?.name === 'ai') return { roll: held.value.roll, pitch: held.value.pitch, heading: g.heading };
        if (held?.name === 'dg') return { roll: g.roll, pitch: g.pitch, heading: held.value };
        return g;
    }

    // Champs « lus » du carnet (Logbook.flightSample), écrits seulement quand la lecture s'écarte de la valeur vraie
    // (sinon absents : lecture = valeur vraie au rejeu, CSV inchangé sans panne). roll, pitch, heading : attitude et cap
    // vrais (°, conventions de Gyros.js). Unités du carnet : kt, ft, ft/min, ° (aiRollLu : inclinaison, + = à droite,
    // comme bank ; dgLu : cap des toupies, sans le recalage du pilote Avionics.dgOffset), tr/min
    sampleFields({ roll, pitch, heading }) {
        const out = {}, r = this._readings;
        if (r.ias !== null) out.iasLu = r.ias / KT;
        if (r.altimeter !== null) out.altLu = r.altimeter / FT;
        if (r.verticalSpeed !== null) out.vsLu = r.verticalSpeed / FT * 60;
        if (!this.gyros.healthy) {
            const g = this.gyros.indicate(roll, pitch, heading);
            if (g.roll !== roll || g.pitch !== pitch) {
                out.aiRollLu = -g.roll;
                out.aiPitchLu = g.pitch;
            }
            if (g.heading !== heading) out.dgLu = g.heading;
        }
        if (r.rpm !== null) out.rpmLu = r.rpm;
        return out;
    }

    // Rejeu (étape 3b) : lectures enregistrées (champs « Lu » d'un échantillon du carnet, interpolé) posées telles
    // quelles, sans recalcul ni dérive nouvelle (ni PitotStatic ni toupies : rien d'intégré, même lecture à un instant
    // donné quel que soit le chemin du rejeu) ; champ absent : valeur vraie. replay(null) : fin du rejeu, lectures
    // remises à « valeur vraie » (le pas suivant du vol recalcule tout)
    replay(sample) {
        if (!sample) {
            this._replay = null;
            this._readings = { ias: null, altimeter: null, verticalSpeed: null, rpm: null };
            return;
        }
        const has = (key) => Number.isFinite(sample[key]);
        const r = this._readings;
        r.ias = has('iasLu') ? sample.iasLu * KT : null;
        r.altimeter = has('altLu') ? sample.altLu * FT : null;
        r.verticalSpeed = has('vsLu') ? sample.vsLu / 60 * FT : null;
        r.rpm = has('rpmLu') ? sample.rpmLu : null;
        this._replay = {
            ai: has('aiRollLu') && has('aiPitchLu') ? { roll: -sample.aiRollLu, pitch: sample.aiPitchLu } : null,
            dg: has('dgLu') ? sample.dgLu : null,
        };
    }
}

// Capteurs du KAP 140 (simulator.js, autopilotSensors), choisis un par un comme dans l'avion (plan du lot 11, étape 1c) :
// altitude et vario par sa propre prise sur la statique (pannes `static`, prise de secours ; un altimètre ou un vario
// bloqué au tableau ne le touche pas : son capteur est à lui), cap du conservateur (dgHeading : toupies, conservateur
// bloqué et recalage, donné par l'appelant), inclinaison et assiette VRAIES (coordonnateur de virage électrique et
// accéléromètre du KAP 140 : la panne `vacuum` ne le coupe pas), ias et tas VRAIES (le KAP 140 ne lit pas
// l'anémomètre). instruments : InstrumentReadings (null : rejeu, valeurs vraies) ; truth : { dgHeading (°), altimeter
// (m, lecture sans panne), verticalSpeed (m/s), bank, pitch (rad), ias, tas (m/s) }. Unités du KAP 140 : ft, ft/min.
// Sans panne : mêmes valeurs qu'avant le lot 11
function autopilotSensorValues(instruments, truth) {
    const statik = instruments?.pitotStatic.readings;
    const altimeter = statik?.altimeter ?? truth.altimeter;
    const verticalSpeed = statik?.verticalSpeed ?? truth.verticalSpeed;
    return {
        heading: truth.dgHeading, altitude: altimeter / FT, vs: verticalSpeed / FT * 60,
        bank: truth.bank, pitch: truth.pitch, ias: truth.ias, tas: truth.tas,
    };
}

// Capteurs du moniteur des leçons (InstructorPilot, bouton Montrer) : ceux du KAP 140 avec le cap, l'altimètre et le
// vario VRAIS (une démonstration vole juste même pendant une panne d'instrument), plus dérapage et gaz. truth :
// { heading (°, cap vrai), altimeter (m, lecture sans panne), verticalSpeed (m/s), side, throttle }
function trueSensorValues(sensors, truth) {
    return { ...sensors, heading: truth.heading, altitude: truth.altimeter / FT, vs: truth.verticalSpeed / FT * 60, side: truth.side, throttle: truth.throttle };
}

// Lectures des instruments pour les leçons (lot 11, étape 4 : Initiation._context, c.readings ; leçon « Pannes ») : ce
// que voit l'élève au tableau, pannes comprises. instruments : InstrumentReadings (null : valeurs vraies) ; truth :
// valeurs vraies { ias (m/s), altimeter (m, lecture sans panne), verticalSpeed (m/s), roll, pitch, heading (°, roll dans
// le sens de PlaneControls.getRoll), dgOffset (°, recalage du conservateur, Avionics.dgOffset) } ; systems : Systems.js
// (null : jauges absentes). Rend { iasKt, altimeterFt, vsFpm, bank (°, + = à droite), pitch (°), dg (°), suctionInHg,
// volts, amps, lowVoltage }
function lessonReadings(instruments, truth, systems = null) {
    const g = instruments ? instruments.gyros.indicate(truth.roll, truth.pitch, truth.heading) : truth;
    return {
        iasKt: (instruments ? instruments.readIas(truth.ias) : truth.ias) / KT,
        altimeterFt: (instruments ? instruments.readAltimeter(truth.altimeter) : truth.altimeter) / FT,
        vsFpm: (instruments ? instruments.readVerticalSpeed(truth.verticalSpeed) : truth.verticalSpeed) / FT * 60,
        bank: -g.roll, pitch: g.pitch, dg: ((g.heading + (truth.dgOffset ?? 0)) % 360 + 360) % 360,
        suctionInHg: systems?.suctionInHg ?? null, volts: systems?.volts ?? null, amps: systems?.amps ?? null,
        lowVoltage: Boolean(systems?.warnings?.volts),
    };
}

export { InstrumentReadings, autopilotSensorValues, trueSensorValues, lessonReadings, PITOT_DEICE_TIME, INSTRUMENTS };
