// Informations de vol en vue extérieure (HUD) et état des instruments des cabines (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : hudState.<nom>).
import * as THREE from 'three';
import { altimeterReading } from '../Atmosphere.js';
import { FlightHud } from '../FlightHud.js';
import { isPhone } from '../Device.js';

export function installHudState(S) {
    // Informations de vol en vue extérieure (vitesse, moteur, carburant, incidence, volets, trim, altitude, vario, cap),
    // comme dans les simulateurs grand public ; cachées en cabine, au menu, au choix du départ et après un crash
    const flightHud = new FlightHud(document.getElementById('hud'));
    // Téléphone en portrait : jauges dimensionnées sur la largeur de l'écran (chaque rangée tient dans sa moitié : voir _row)
    if (isPhone()) flightHud.designWidth = 760;
    flightHud.avoid = document.getElementById('moniteur');
    // Altimètre (m) : pression statique au QNH du jour et à la température de la météo, lue avec le calage de la fenêtre de
    // Kollsman (Atmosphere.altimeterReading : calage faux de 1 hPa = ~27 ft d'erreur)
    function altimeterIndicated() {
        return altimeterReading(S.controls.getAltitude() - S.WHEEL_HEIGHT, S.wind.qnh, S.avionics.baro, S.controls.model.temperatureOffset ?? 0);
    }

    // Lectures des instruments (InstrumentReadings.js, lot 11) : pannes du Pitot et de la statique, prise de secours,
    // instrument bloqué. Le HUD extérieur montre les instruments en panne, comme la cabine (pas de contournement de la
    // panne en vue extérieure). Sans panne (lecture null) : la valeur vraie donnée, telle quelle (au bit près). Au rejeu
    // (étape 3b) : lectures enregistrées au carnet (champs « Lu »), posées par Logbook.applySample
    // (InstrumentReadings.replay) ; champ absent (vol sans panne, vols d'avant le lot 11) : valeur rejouée telle quelle
    const instruments = () => S.instrumentReadings;
    const read = (name, value) => instruments()?.[name](value) ?? value;

    function updateHud(delta) {
        const visible = S.chaseView && !S.game.choosingSpawn && !S.controls.isCrashed() && S.settings.values.hud !== false;
        S.simulatorElement.classList.toggle('sans-hud', !visible);   // panneaux ILS : remis en bas sans les infos de vol
        const levels = S.controls.model.aircraft.flapLevels, flapMax = levels[levels.length - 1];
        const [trimMin, trimMax] = S.controls.getTrimLimits();
        flightHud.update(delta, visible, visible ? {
            aircraft: S.aircraftType,   // (repères de la bande de vitesse)
            speed: read('readIas', S.controls.getIndicatedSpeed()),
            tas: S.controls.getSpeed(),
            altitude: S.controls.getAltitude() - S.WHEEL_HEIGHT,
            altimeter: read('readAltimeter', altimeterIndicated()),
            verticalSpeed: read('readVerticalSpeed', S.controls.getVerticalSpeed()),
            heading: S.controls.getHeading(),
            rpm: read('readRpm', S.systems.rpm),
            // (réchauffe du Cessna, réacteurs du F-15, collectif du R44 : AIRCRAFT_LOOP, hud)
            carbHeat: false, n2: undefined, ab: 0, collective: undefined, collectivePitch: 0,
            ...S.aircraftLoop().hud?.(),
            throttle: S.controls.getThrottle(),   // (F-15 : case « GAZ % » du cadran des réacteurs)
            fuel: S.systems.fuelFraction,
            alpha: S.controls.isOnGround() ? 0 : THREE.MathUtils.radToDeg(S.controls.model.alpha),
            stallAlpha: THREE.MathUtils.radToDeg(S.controls.model.stallAlpha()),
            flaps: S.controls.getFlaps() * flapMax,
            flapTarget: S.controls.getFlapSetting(),
            flapMax,
            trim: S.controls.getTrim(), trimMin, trimMax, takeoffTrim: S.controls.getTakeoffTrim(),
            baro: S.avionics.baro,
            windDirection: S.wind.direction, windSpeed: S.wind.speed,
        } : null);
    }

    // Instruments de la cabine : valeurs lues sur les commandes
    const _hudEye = new THREE.Vector3();
    function cockpitState() {
        return {
            speed: read('readIas', S.controls.getIndicatedSpeed()),
            trueSpeed: S.controls.getIndicatedSpeed(),   // (IAS vraie : pluie sur le pare-brise, Cockpit.js)
            altitude: S.controls.getAltitude() - S.WHEEL_HEIGHT,
            altimeter: read('readAltimeter', altimeterIndicated()),
            verticalSpeed: read('readVerticalSpeed', S.controls.getVerticalSpeed()),
            tachRpm: instruments()?.readings.rpm ?? null,   // (compte-tours bloqué ; null : régime des systèmes, Cockpit.js)
            heading: S.controls.getHeading(),
            roll: S.controls.getRoll(),
            pitchDeg: Math.atan(S.controls.getPitchRate()) * 180 / Math.PI,
            throttle: S.controls.getThrottle(),
            inputs: S.controls.getInputs(),
            sideAcceleration: S.controls.model.sideAcceleration,
            flapSetting: S.controls.getFlapSetting(),
            flaps: S.controls.getFlaps(),
            trim: S.controls.getTrim(),
            takeoffTrim: S.controls.getTakeoffTrim(),
            trimLimits: S.controls.getTrimLimits(),
            trimSpeed: S.controls.getTrimSpeed(),
            onGround: S.controls.isOnGround(),
            crashed: S.controls.isCrashed(),
            // Toupies de l'horizon et du conservateur du Cessna (Gyros.js, lot 11), horizon ou conservateur bloqué
            // (InstrumentReadings.gyros, même interface) ; rejeu : lectures enregistrées (aiRollLu, aiPitchLu, dgLu ;
            // sans elles, « saines » : gyros figés sans dépression, comme avant le lot 11)
            gyros: instruments()?.gyros ?? null,
            stallWarning: S.controls.isNearStall(),
            buffet: S.controls.isCrashed() ? 0 : S.aircraftLoop().buffet?.() ?? 0,   // manche qui tremble (Cockpit.js, Cessna)
            systems: S.systems,
            avionics: S.avionics,
            ...S.nav.navInstruments(),
            // KAP 140, ADF KR 87, voyants des radiobornes (boîte audio)
            kap: S.kap.display(),
            adfRadio: { powered: S.avionics.powered(S.systems).adf, ...S.avionics.adf },
            markers: S.markerLamps,
            oat: S.atc.metar.temp - 2 * Math.max(0, S.controls.getAltitude() - S.WHEEL_HEIGHT) / 0.3048 / 1000,
            transmitting: S.nav.radioTransmit.pilot,
            receiving: S.nav.radioTransmit.other,
            gloveboxOpen: S.gloveboxOpen,
            parkingBrake: S.controls.parkingBrake,
            flapLevel: S.controls.getFlapLevel(),
            // R44 : rotor et commandes (cockpit animé, voir R44Model.js) ; F-15 : HUD, écrans, voyants (AIRCRAFT_LOOP, cockpit)
            heli: null, jet: null,
            ...S.aircraftLoop().cockpit?.(),
        };
    }

    // Instruments de la cabine propres au R44 (cockpitState)
    function heliCockpitState() {
        return {
            // (rejeu : régime du rotor enregistré ; avant le 03/12/2026, le rotor tournait à sa vitesse d'avant le rejeu)
            rotorRpm: S.replay ? S.replayRegime.rotor / 100 * S.heliModel.aircraft.rotorRpm : S.heliModel.rotorRpm, collective: S.controls.model.throttle,
            cyclicPitch: S.heliModel.cyclic.pitch, cyclicRoll: S.heliModel.cyclic.roll, pedal: S.heliModel.pedal,
            bladePitchDeg: THREE.MathUtils.radToDeg(S.heliModel.collective),
            coningDeg: THREE.MathUtils.clamp(S.heliModel.rotorThrust / 9000 * 2.2, 0, 5),
            slipDeg: THREE.MathUtils.radToDeg(S.heliModel.beta),
            // (poutre coupée par les pales, US-153 ; pas au rejeu : la poutre y reste en place)
            tailboomCut: !S.replay && S.heliModel.tailboomCut,
        };
    }

    // Instruments de la cabine propres au F-15 (cockpitState)
    function jetCockpitState() {
        return {
            g: S.controls.model.loadFactor,
            mach: S.controls.model.mach,
            alpha: S.controls.isOnGround() ? 0 : THREE.MathUtils.radToDeg(S.controls.model.alpha),
            beta: THREE.MathUtils.radToDeg(S.controls.model.beta),
            gear: S.controls.model.gearPosition,
            canopy: S.jetCanopy,
            // Écrans : autres avions de la partie (radar, alerte radar), radars des aérodromes
            radar: {
                position: S.aircraft.position,
                // (avion sous bouclier : absent du radar, comme du viseur)
                targets: S.remotePlayers.list().filter((p) => !p.crashed && !p.offline && !p.shielded),
                sites: S.airport.list.map((field) => ({ x: field.center.x, z: field.center.z })),
            },
            fuelFlowKgH: S.jetSystems.engines.map((e) => (e.running ? S.jetSystems.fuelFlow / Math.max(1, S.jetSystems.engines.filter((x) => x.running).length) : 0)),
            alarms: S.f15Warnings.alarms,   // voyants d'alarme (F15Warnings.js)
            // MPCD : armement réel (avant le 01/12/2026, toujours « NO STORES » et « SAFE ») ; missiles sur les pylônes
            armed: S.combat.weaponsArmed(),
            stores: { aa: (S.weapons.stores?.aa ?? []).map((m) => Boolean(m?.visible)), ag: (S.weapons.stores?.ag ?? []).map((m) => Boolean(m?.visible)) },
            // HUD : symboles des armes (cabine, WeaponHud.hudSymbols), œil et attitude de l'avion pour les placer sur le verre
            weaponSymbols: S.weaponHud.hudSymbols, eye: S.camera.getWorldPosition(_hudEye), attitude: S.aircraft.quaternion,
        };
    }
    return {
        flightHud,
        altimeterIndicated,
        updateHud,
        cockpitState,
        heliCockpitState,
        jetCockpitState,
    };
}
