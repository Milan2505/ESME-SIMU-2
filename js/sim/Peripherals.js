// Périphériques : manches, yokes, palonniers, manettes (Gamepad API, lot 2) (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : peripherals.<nom>).
import * as THREE from 'three';
import { GamepadProfiles, brakeCommands, deviceName, presetFor } from '../GamepadMapping.js';
import { Gamepads } from '../Gamepads.js';
import { DevicesWindow } from '../DevicesWindow.js';

export function installPeripherals(S) {
    // --- Périphériques : manches, yokes, palonniers, manettes des gaz, manettes de jeu (Gamepad API, lot 2) ---------------
    // Lus une fois par image (updateGamepads, en tête de drawFrame : les pas du temps accéléré les voient aussi). Profils
    // par périphérique dans localStorage (pas en mode test), préréglages reconnus par l'identifiant (GamepadMapping.js)
    const gamepadProfiles = new GamepadProfiles();
    if (S.TEST_MODE) gamepadProfiles.persist = false;
    const gamepads = new Gamepads(gamepadProfiles);
    S.rudderPads = gamepads;
    const devicesWindow = new DevicesWindow(document.getElementById('peripheriques-dialog'), gamepads, gamepadProfiles, () => S.aircraftType);
    function openDevices() {
        S.closeMenus();
        devicesWindow.open();
    }
    document.getElementById('peripheriques').addEventListener('click', (event) => { event.currentTarget.blur(); openDevices(); });
    document.getElementById('mp-peripheriques').addEventListener('click', () => openDevices());
    // Périphérique branché en vol : son nom et son préréglage, un instant à l'écran
    gamepads.addEventListener('change', ({ detail }) => {
        for (const pad of detail.added) {
            if (S.game.inMenu) continue;
            const preset = presetFor(pad);
            S.showViewLabel(`${deviceName(pad.id)} : ${preset ? preset.label : 'à régler dans Commandes > Périphériques'}`);
        }
    });
    // Gaz, collectif, poussée et mixture d'un levier : position absolue, appliquée seulement quand le levier bouge (sinon le
    // clavier, la souris, le tactile, le départ et la leçon ne pourraient plus les changer)
    const PAD_THROTTLE = { c172: 'throttle', r44: 'collective', f15: 'thrust' };
    const padLevers = {};
    const LOOK_RATE = 1.6;   // rad/s : regard libre au chapeau chinois
    let padFiring = false;
    function updateGamepads(delta) {
        gamepads.aircraft = S.aircraftType;
        const state = gamepads.poll();
        S.updateAutoRudder();
        const edges = gamepads.takeEdges();
        // Fenêtre des pannes (lot 11) : ouverte en vol, refermée par le même bouton (seule fenêtre que le périphérique ferme)
        const flying = gamepads.pads.length > 0 && !S.game.inMenu && !S.game.inHangar && !S.game.choosingSpawn;
        if (flying && edges.pressed.has('failuresWindow') && (S.failuresUi.failuresWindow.isOpen || !document.querySelector('dialog[open]'))) S.failuresUi.toggleFailures();
        // Pas de pilotage au menu, au hangar, au choix du départ, ni fenêtre ouverte (« Assigner » : l'axe bougé ne pilote pas)
        const active = gamepads.pads.length > 0 && !S.game.inMenu && !S.game.inHangar && !S.game.choosingSpawn && !document.querySelector('dialog[open]');
        if (!active) {
            S.controls.setAxisInput(null);
            if (padFiring) { padFiring = false; S.combat.pullTrigger(false); }
            return;
        }
        const { axes, buttons } = state;
        const brakes = brakeCommands(axes, buttons);
        S.controls.setAxisInput({
            pitch: axes.pitch ?? 0, roll: -(axes.roll ?? 0), yaw: -(axes.yaw ?? 0),
            brakeLeft: brakes.left, brakeRight: brakes.right,
            trim: (buttons.trimUp ?? 0) - (buttons.trimDown ?? 0),
            accel: (buttons.throttleUp ?? 0) - (buttons.throttleDown ?? 0),
        });
        const lever = (name, value, apply) => {
            if (value === undefined) return;
            const was = padLevers[name];
            padLevers[name] = value;
            if (was !== undefined && Math.abs(value - was) > 0.004) apply(value);
        };
        lever(S.aircraftType, axes[PAD_THROTTLE[S.aircraftType]], (v) => { S.controls.throttle = v; });
        if (S.aircraftLoop().mixtureLever) lever('mixture', axes.mixture, (v) => S.systems.setMixture(v));
        const crashed = S.controls.isCrashed();
        if (!crashed && S.aircraftLoop().flaps !== false) {
            if (edges.pressed.has('flapsDown')) S.controls.setFlapLevel(S.controls.getFlapLevel() + 1);
            if (edges.pressed.has('flapsUp')) S.controls.setFlapLevel(S.controls.getFlapLevel() - 1);
        }
        if (edges.pressed.has('carbHeat')) S.pilotKeys.toggleCarbHeat();
        if (edges.pressed.has('apDisc')) S.kap.press('disc', S.autopilotSensors());
        if (edges.pressed.has('checklist')) S.checklist.toggle();
        if (edges.pressed.has('view')) S.toggleView();
        if (edges.pressed.has('camera')) S.stepExteriorCamera(1);   // (lot 16 : comme la touche F2)
        if (edges.pressed.has('repairAll')) S.failuresUi.repairAll();
        // Alternat (lot 15 : comme la touche N) : parler à la radio ; chaque appui compte pour le balisage allumé par le pilote
        if (edges.pressed.has('ptt')) { S.pressMic(); S.radio.setTalking(true); }
        if (edges.released.has('ptt')) S.radio.setTalking(false);
        S.aircraftLoop().pad?.({ edges, axes, lever, crashed });   // (poignée du R44 ; tir, armes, train, aérofrein du F-15)
        if (padFiring && edges.released.has('fire')) { padFiring = false; S.combat.pullTrigger(false); }
        // Regard libre : comme la souris (la tête en cabine, l'orbite en vue extérieure)
        const { x, y } = state.look;
        if (x || y) {
            S.headTarget = null;
            const n = Math.hypot(x, y), rate = LOOK_RATE * Math.min(delta, 0.1) / n;
            if (S.chaseView) {
                S.orbit.yaw -= x * rate;
                S.orbit.pitch = THREE.MathUtils.clamp(S.orbit.pitch - y * rate, -0.35, 1.45);
            } else {
                S.head.yaw = THREE.MathUtils.clamp(S.head.yaw - x * rate, -2.6, 2.6);
                S.head.pitch = THREE.MathUtils.clamp(S.head.pitch + y * rate, -1.0, 1.1);
            }
        }
    }
    // Autre appareil : ses leviers seront repris au prochain geste
    document.addEventListener('aircraft-change', () => { for (const key of Object.keys(padLevers)) delete padLevers[key]; });
    return {
        gamepadProfiles,
        gamepads,
        openDevices,
        get padFiring() { return padFiring; }, set padFiring(v) { padFiring = v; },
        updateGamepads,
    };
}
