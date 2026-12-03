// Commandes de la cabine sous le pointeur : clic, molette, R44 (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : cabinPointer.<nom>).
import * as THREE from 'three';

export function installCabinPointer(S) {
    // Commande de la cabine sous le pointeur : { id, side, vertical } (voir Cockpit.controlAt)
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    function controlAt(event) {
        if (S.chaseView || S.game.choosingSpawn) return null;
        const rect = S.view.getBoundingClientRect();
        pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
        raycaster.setFromCamera(pointer, S.camera);
        // (pièces cachées ignorées : three.js les touche quand même ; dans le R44, le manche caché du copilote, devant la
        // console, prenait des clics destinés aux interrupteurs)
        const hit = raycaster.intersectObjects(S.cockpit.clickables, false).find((h) => shownInScene(h.object));
        return hit ? S.cockpit.controlAt(hit) : null;
    }
    function shownInScene(object) {
        for (let o = object; o; o = o.parent) if (!o.visible) return false;
        return true;
    }

    // R44 : clic ou molette sur une commande du cockpit (zones cliquables du modèle FlightGear, voir FGAnimator) ; les
    // propriétés FlightGear changées sont reportées sur les systèmes. button : 0 clic (côté droit), 2 clic côté gauche,
    // 3 / 4 molette. Clé : clic à droite vers START (démarreur), à gauche vers OFF
    function useR44Control(pick, button) {
        const { changed, nasal, game, file } = S.heliCockpit.activate(pick, button);
        // Radios (KX 165, KT 76A) : ce sont celles du jeu (contrôle aérien, VOR), réglées comme sur le Cessna
        for (const b of game) S.avionics.use(b.id, b.step, false);
        if (game.length) {
            S.r44Sound.play('click', 0.6);
            return true;
        }
        if (!changed.length && !nasal.length) return false;
        const a = S.heliCockpit.animator, sys = S.heliSystems;
        for (const name of changed) {
            const v = a.get(name);
            if (name === 'controls/electric/battery-switch') sys.switches.masterBat = Boolean(v);
            else if (name === 'controls/electric/engine/generator') sys.switches.alternator = Boolean(v);
            else if (name === 'controls/engines/engine/clutch') sys.switches.clutch = Boolean(v);
            else if (name === 'controls/engines/engine/governor') sys.switches.governor = Boolean(v);
            else if (name === 'controls/electric/key') sys.setKey(v);
            else if (name === 'controls/engines/engine/mixture') sys.setMixture(v);
            else if (name === 'sim/model/r44/controls/lighting/nav-lights') sys.switches.nav = Boolean(v);
            else if (name === 'sim/model/r44/controls/lighting/beacon') sys.switches.strobe = sys.switches.beacon = Boolean(v);
            else if (name === 'sim/multiplay/generic/bool[16]') sys.switches.land = Boolean(v);
            else if (name === 'controls/lighting/instruments-norm') sys.setPanelLights(v);
            else if (name === 'instrumentation/altimeter/setting-inhg') S.avionics.baro = Math.round(THREE.MathUtils.clamp(v * 33.8639, 950, 1050));
        }
        // Poignées des portes (scripts Nasal de l'intérieur) : portes avant ouvertes ou fermées
        if (nasal.length && file === 'Interior/interior.xml') {
            S.heliCockpit.toggleDoors();
            S.r44Sound.play(S.heliCockpit.doorsOpen ? 'door-open' : 'door-close', 1);
        }
        sys.dispatchEvent(new Event('change'));
        if (changed.some((n) => n === 'controls/electric/key')) S.showViewLabel(`Clé : ${['OFF', 'R', 'L', 'BOTH', 'START'][sys.key]}`);
        if (changed.some((n) => n === 'controls/engines/engine/governor')) S.showViewLabel(`Régulateur (GOVERNOR) : ${sys.switches.governor ? 'marche' : 'arrêt'}`);
        S.r44Sound.play('click', 0.8);
        return true;
    }

    // Action d'une commande : clic (step = côté cliqué : -1 / +1) ou molette (step = -1 / +1). fine : Maj (pas plus grand)
    function useControl(control, step, wheel = false, fine = false) {
        const { id } = control;
        if (id.startsWith('jet:')) {
            if (wheel) return false;
            S.jetCommand(id.slice(4), step);
            S.sounds.click();
            return true;
        }
        if (id === 'r44') return useR44Control(control.pick, wheel ? (step > 0 ? 3 : 4) : step > 0 ? 0 : 2);
        const trimStep = THREE.MathUtils.degToRad(fine ? 5 : 1);
        if (id === 'obs') S.nav.vor.turnCourse(step * (fine ? 10 : 1));
        else if (id === 'yokes') {
            if (wheel) return false;
            S.cockpit.setYokesVisible(!S.cockpit.yokesVisible);
            try { localStorage.setItem('manches', S.cockpit.yokesVisible ? '1' : '0'); } catch { /* stockage indisponible */ }
        }
        else if (id === 'glovebox') {
            if (wheel) return false;
            S.gloveboxOpen = !S.gloveboxOpen;
        } else if (id.startsWith('kap:')) {
            // KAP 140 : boutons de la façade, double bouton de présélection (molette), A/P DISC du manche
            const button = id.slice(4);
            if (button.startsWith('sel:')) S.kap.turn(button.slice(4), step);
            else if (wheel) return false;
            else S.kap.press(button, S.autopilotSensors());
        } else if (/^(com[12]|nav[12]|power|xpdr|dme|audio|davtron|baro|hdgBug|dg|ai|obs2|adf|kr87)(:|$)/.test(id)) {
            if (wheel && /^kr87:(adf|frq)/.test(id)) return false;
            if (wheel && /swap|ident|power|audio|davtron|dme/.test(id)) return false;
            S.avionics.use(id, step, fine);
        }
        else if (id.startsWith('visor:')) {
            if (wheel) return false;
            S.cockpit.toggleVisor(+id.split(':')[1]);
        }
        else if (id === 'mags') S.systems.turnMagnetos(step);
        else if (id === 'primer') {
            if (wheel) return false;
            const strokes = S.systems.primeStroke();
            S.showViewLabel(S.systems.running ? 'Amorceur : moteur en marche, sans effet' : `Amorceur : ${strokes} coup${strokes > 1 ? 's' : ''}`);
        }
        else if (id.startsWith('switch:') || id.startsWith('breaker:')) {
            if (wheel) return false;
            S.systems.toggle(id.split(':')[1]);
        } else if (id === 'panelLights') S.systems.setPanelLights(S.systems.panelLights + step * 0.1);
        // Plafonnier : clic d'un côté ou de l'autre de la lampe, par quart ; molette : par dixième
        else if (id === 'domeLight') S.systems.setDomeLight(S.systems.domeLight + step * (wheel || fine ? 0.1 : 0.25));
        else if (id.startsWith('flaps:')) {
            // Molette ou levier 3D (moitié haute : rentrer, basse : sortir) : un cran ; échelle : cran cliqué
            if (wheel || id === 'flaps:lever') S.controls.setFlapLevel(THREE.MathUtils.clamp(S.controls.getFlapLevel() + (wheel ? -step : step), 0, 3));
            else S.controls.setFlapLevel(Number(id.split(':')[1]));
        } else if (id === 'throttle') S.controls.throttle = THREE.MathUtils.clamp(S.controls.throttle + step * (fine ? 0.02 : 0.1), 0, 1);
        else if (id === 'mixture') S.systems.setMixture(S.systems.mixture + step * (fine ? 0.02 : 0.1));
        else if (id === 'trimWheel') {
            const [min, max] = S.controls.getTrimLimits().map(THREE.MathUtils.degToRad);
            S.controls.trim = THREE.MathUtils.clamp(S.controls.trim + step * trimStep, min, max);
        } else if (id === 'fuelShutoff') {
            if (wheel) return false;
            S.systems.toggleFuelShutoff();
        } else if (id === 'fuelSelector') S.systems.turnFuelSelector(step);
        else if (id === 'brake') {
            if (wheel) return false;
            S.controls.parkingBrake = !S.controls.parkingBrake;
            S.systems.brake = S.controls.parkingBrake;
        } else return false;
        S.cockpit.panel.turnKnob(id, step);   // bouton rotatif : il pivote d'un cran
        if (id !== 'trimWheel') S.sounds.click(); // la molette de trim fait ses crans d'elle-même (voir la boucle)
        return true;
    }

    // Boutons rotatifs (fréquences, transpondeur, calage, cap, OBS, ADF, gyro, éclairages) : réglés à la molette seulement,
    // comme un vrai bouton qu'on tourne (Maj : plus vite) ; le clic ne les change plus
    const WHEEL_ONLY = /^((com|nav)[12]:(outer|inner)|xpdr:(mode|d\d)|baro|hdgBug|dg|ai|obs2?|adf|kr87:(outer|inner)|kap:sel:(outer|inner)|panelLights|domeLight)$/;
    // En cabine : clic (sans glisser) sur une commande : interrupteurs, boutons, sélecteurs ;
    // manettes (gaz, mixture) et molette de trim : moitié haute = pousser / piquer, moitié basse = tirer / cabrer
    S.view.addEventListener('click', (event) => {
        if (S.dragDistance > 6) return;
        const control = controlAt(event);
        if (!control) return;
        if (WHEEL_ONLY.test(control.id)) return;   // bouton rotatif : à la molette
        const vertical = ['throttle', 'mixture'].includes(control.id) ? -control.vertical
            : ['trimWheel', 'flaps:lever'].includes(control.id) ? control.vertical : control.side;
        useControl(control, vertical || 1, false, event.shiftKey);
    });
    // Main au-dessus d'une commande : curseur "main"
    S.view.addEventListener('pointermove', (event) => {
        if (S.drag || S.chaseView) {
            if (!S.drag) S.view.style.cursor = '';
            return;
        }
        // (manettes : flèches haut / bas, elles se glissent)
        const control = controlAt(event);
        S.view.style.cursor = !control ? '' : S.LEVERS.has(control.id) ? 'ns-resize' : 'pointer';
    });

    return {
        controlAt,
        useControl,
    };
}
