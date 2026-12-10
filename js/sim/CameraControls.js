// Vues et regard : vues de cabine préréglées, orbite, souris, doigts, leviers, zoom (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : views.<nom>).
import * as THREE from 'three';
import { exteriorCameraList, nextCamera, cameraLabel, followedPlayer, ZOOM_LIMITS } from '../CameraShots.js';

export function installCameraControls(S) {
    function toggleView() {
        if (S.game.inHangar || S.game.inMenu) return;   // au hangar et au menu : toujours en vue extérieure
        S.chaseView = !S.chaseView;
        S.updateView();
        S.cameraRig.updateCamera(0, true);
    }

    // Caméras extérieures (lot 16, js/CameraShots.js) : poursuite, tour de contrôle, spectateur au seuil, caméra fixe,
    // puis chaque autre joueur en ligne (suivi). Touche F2 (Maj + F2 : précédente), tuile de la tablette, fonction des
    // périphériques. spot : position d'une caméra posée (seuil et fixe : prise en entrant dans la caméra) ; zoom : molette
    const exterior = { mode: 'poursuite', spot: new THREE.Vector3(), spotSet: false, field: null, zoom: 1 };
    const remoteIds = () => (S.remotePlayers ? [...S.remotePlayers.planes.keys()].filter((id) => S.multiplayer.players.has(id)) : []);
    function setExteriorCamera(mode, { label = true } = {}) {
        if (followedPlayer(mode) !== null && !S.remotePlayers?.planes.has(followedPlayer(mode))) mode = 'poursuite';
        const changed = mode !== exterior.mode;
        exterior.mode = mode;
        exterior.spotSet = false;
        exterior.field = null;
        exterior.zoom = 1;
        if (!S.chaseView) toggleView();   // (depuis la cabine : vue extérieure, dans cette caméra)
        else if (changed) {
            S.camera.fov = S.CAM_FOV;
            S.camera.updateProjectionMatrix();
            S.graphics.resetTemporal();   // (saut de caméra : pas de traînée de l'image d'avant)
        }
        S.cameraRig.updateCamera(0, true);
        const id = followedPlayer(mode);
        if (label) showViewLabel(cameraLabel(mode, id === null ? null : S.multiplayer.players.get(id)?.name));
    }
    function stepExteriorCamera(step = 1) {
        if (S.game.inHangar || S.game.inMenu || S.game.choosingSpawn) return;
        // (depuis la cabine : la caméra extérieure choisie, sans avancer)
        if (!S.chaseView) return setExteriorCamera(exterior.mode);
        setExteriorCamera(nextCamera(exteriorCameraList(remoteIds()), exterior.mode, step));
    }

    S.viewButton.addEventListener('click', (event) => {
        toggleView();
        event.currentTarget.blur(); // garde le clavier pour le pilotage
    });
    window.addEventListener('keydown', (event) => {
        if (S.mainMenuUi.isTypingTarget(event.target) || event.repeat) return;
        if (event.code === 'KeyV') toggleView();
        if (event.code === 'KeyC') recenterCamera();
        if (event.code === 'F2' && !document.querySelector('dialog[open]')) {
            event.preventDefault();
            stepExteriorCamera(event.shiftKey ? -1 : 1);
        }
    });
    S.updateView();

    // Caméra à la souris : glisser pour tourner autour de l'avion (ou regarder autour de soi en cabine),
    // molette pour zoomer, double-clic ou touche C pour revenir derrière l'avion
    const orbit = { yaw: 0, pitch: S.CHASE_PITCH, distance: S.CHASE_DISTANCE };
    const head = { yaw: 0, pitch: 0 };
    let drag = null;

    // Caméras de la cabine : touches 1 à 9 et 0, ou Tab / Maj + Tab pour passer à la suivante / précédente.
    // eye : position de l'œil (repère cabine, comme Cockpit.js ; par défaut : place du pilote) ; target : point visé
    // (sinon yaw / pitch : direction du regard) ; fov : champ de vision ; close : caméra rapprochée sur une partie du
    // tableau, comme un pilote qui se penche (manches cachés le temps de la vue)
    const PILOT_EYE = S.cockpit.eye.clone();
    const CESSNA_VIEWS = {
        1: { label: 'Pilote', yaw: 0, pitch: 0, fov: S.COCKPIT_FOV },
        2: { label: 'Instruments de vol', eye: [-0.17, -0.02, -0.25], target: [-0.153, -0.23, -0.75], fov: 50, close: true },
        3: { label: 'Magnétos, master et disjoncteurs', eye: [-0.36, -0.12, -0.3], target: [-0.36, -0.43, -0.75], fov: 45, close: true },
        4: { label: 'Interrupteurs et avionique', eye: [-0.25, -0.12, -0.3], target: [-0.25, -0.46, -0.75], fov: 45, close: true },
        5: { label: 'Volets, aération, boîte à gants', eye: [0.2, -0.1, -0.3], target: [0.27, -0.45, -0.75], fov: 50, close: true },
        6: { label: 'Radios, pilote automatique, ADF', eye: [0.0, -0.05, -0.3], target: [0.09, -0.27, -0.75], fov: 45, close: true },
        7: { label: 'Réchauffe carbu, gaz, mixture, éclairage', eye: [-0.05, -0.12, -0.3], target: [0.02, -0.46, -0.75], fov: 45, close: true },
        8: { label: 'Pupitre (trim, robinet)', eye: [-0.1, -0.2, -0.25], target: [0, -0.657, -0.744], fov: 50, close: true },
        9: { label: 'Sélecteur de réservoir', eye: [-0.05, -0.3, -0.3], target: [0, -0.76, -0.64], fov: 50, close: true },
        0: { label: 'Côté gauche', yaw: 1.0, pitch: 0.25, fov: 75 },
    };
    // F-15 (repère avion, œil du pilote en 0, 1,40, -5,0) : HUD, tableau, consoles gauche (gaz, train) et droite
    // (JFS, réacteurs, génératrices), et regard sur le côté
    const F15_VIEWS = {
        1: { label: 'Pilote', yaw: 0, pitch: 0, fov: S.COCKPIT_FOV },
        2: { label: 'HUD', eye: [0, 1.42, -5.2], target: [0, 1.39, -6.5], fov: 40, close: true },
        3: { label: 'Instruments de vol (ADI, HSI, badin, altimètre)', eye: [0, 1.15, -5.35], target: [0, 0.94, -5.71], fov: 50, close: true },
        4: { label: 'Moteurs et carburant', eye: [0.22, 1.12, -5.42], target: [0.27, 0.95, -5.71], fov: 42, close: true },
        5: { label: 'Console gauche (gaz, train, phares)', eye: [-0.25, 1.15, -5.2], target: [-0.38, 0.72, -5.55], fov: 55, close: true },
        6: { label: 'Console droite (JFS, réacteurs, génératrices)', eye: [0.25, 1.12, -5.25], target: [0.35, 0.68, -5.66], fov: 50, close: true },
        7: { label: 'Écrans (radar, contre-mesures)', eye: [0, 1.2, -5.3], target: [0, 1.0, -5.71], fov: 60, close: true },
        0: { label: 'Côté gauche', yaw: 1.2, pitch: 0.15, fov: 75 },
    };
    // R44 (repère appareil, œil du pilote à droite en 0,25, -0,12, -3,4) : tableau au milieu, entre les deux sièges
    const R44_VIEWS = {
        1: { label: 'Pilote', yaw: 0, pitch: 0, fov: S.COCKPIT_FOV },
        2: { label: 'Instruments (badin, horizon, altimètre, tachymètre)', eye: [0.12, -0.33, -3.75], target: [0, -0.54, -4.22], fov: 45, close: true },
        3: { label: 'Interrupteurs, clé, moteur, carburant', eye: [0.1, -0.45, -3.72], target: [0, -0.69, -4.07], fov: 42, close: true },
        4: { label: 'Radios (audio, NAV/COM, transpondeur)', eye: [0.1, -0.55, -3.62], target: [-0.03, -0.83, -3.96], fov: 45, close: true },
        5: { label: 'Collectif et cyclique', eye: [0.3, -0.25, -3.3], target: [0.0, -0.85, -3.45], fov: 60 },
        6: { label: 'Compas et fil de laine', eye: [0.15, -0.12, -3.6], target: [0, -0.2, -4.3], fov: 50, close: true },
        0: { label: 'Côté gauche', yaw: 1.1, pitch: 0.05, fov: 75 },
    };
    let CABIN_VIEWS = CESSNA_VIEWS;
    const VIEW_ORDER_C172 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0], VIEW_ORDER_F15 = [1, 2, 3, 4, 5, 6, 7, 0], VIEW_ORDER_R44 = [1, 2, 3, 4, 5, 6, 0];
    let VIEW_ORDER = VIEW_ORDER_C172;
    let cabinView = 1;
    let headTarget = null;               // regard en cours de rejointe (glissement doux)
    const eyeTarget = PILOT_EYE.clone(); // l'œil glisse vers sa place

    function setCabinViewPreset(number) {
        const preset = CABIN_VIEWS[number];
        if (!preset) return;
        if (S.chaseView) toggleView();
        cabinView = number;
        S.cockpit.setYokesHiddenByView(Boolean(preset.close));
        // (F-15 : positions données dans le repère avion, ramenées au repère de la cabine : même chose, échelle 1)
        if (preset.eye) eyeTarget.fromArray(preset.eye);
        else eyeTarget.copy(PILOT_EYE);
        let { yaw, pitch } = preset;
        if (preset.target) {
            const [tx, ty, tz] = preset.target;
            const dx = tx - eyeTarget.x, dy = ty - eyeTarget.y, dz = tz - eyeTarget.z;
            yaw = Math.atan2(-dx, -dz);
            pitch = Math.atan2(dy, Math.hypot(dx, dz)) - S.COCKPIT_TILT;
        }
        headTarget = { yaw, pitch, fov: preset.fov };
        showViewLabel(preset.label);
    }

    // Nom de la caméra, affiché brièvement en haut de l'écran
    const viewLabel = document.getElementById('nom-vue');
    let viewLabelTimer = 0;
    function showViewLabel(text) {
        viewLabel.textContent = text;
        viewLabel.classList.add('visible');
        clearTimeout(viewLabelTimer);
        viewLabelTimer = setTimeout(() => viewLabel.classList.remove('visible'), 1500);
    }

    // Mode Initiation : la caméra se tourne vers une commande (centre et rayon dans le repère de la cabine) ; l'œil s'en
    // approche un peu, comme un pilote qui se penche, manches cachés le temps de la vue
    function focusCabin(target, radius) {
        if (S.chaseView) toggleView();
        const direction = target.clone().sub(PILOT_EYE);
        const distance = direction.length();
        const keep = THREE.MathUtils.clamp(radius * 9, 0.3, 0.55);
        eyeTarget.copy(PILOT_EYE).addScaledVector(direction, Math.max(0, distance - keep) / distance);
        S.cockpit.setYokesHiddenByView(true);
        const dx = target.x - eyeTarget.x, dy = target.y - eyeTarget.y, dz = target.z - eyeTarget.z;
        headTarget = { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) - S.COCKPIT_TILT, fov: 48 };
    }

    function updateHeadTarget(delta) {
        if (S.chaseView) return;
        const k = 1 - Math.exp(-8 * delta);
        S.cockpit.eye.lerp(eyeTarget, k);
        if (!headTarget) return;
        head.yaw += (headTarget.yaw - head.yaw) * k;
        head.pitch += (headTarget.pitch - head.pitch) * k;
        S.camera.fov += (headTarget.fov - S.camera.fov) * k;
        S.camera.updateProjectionMatrix();
        if (Math.abs(headTarget.yaw - head.yaw) + Math.abs(headTarget.pitch - head.pitch) + Math.abs(headTarget.fov - S.camera.fov) / 100 < 0.002) headTarget = null;
    }

    window.addEventListener('keydown', (event) => {
        if (S.mainMenuUi.isTypingTarget(event.target)) return;
        if (event.code === 'Tab') {
            // Hors du pilotage (menu, hangar, fenêtre ouverte, bouton ou champ choisi au clavier) : navigation normale du
            // navigateur (avant le 01/12/2026, toujours interceptée : menus inaccessibles au clavier)
            const element = event.target instanceof Element ? event.target : null;
            if (S.game.inMenu || S.game.inHangar || S.game.choosingSpawn || document.querySelector('dialog[open]')
                || (element && element !== S.view && element !== document.body && element.closest('button, select, input, a, [tabindex]'))) return;
            // Caméra suivante (Maj : précédente) ; depuis la vue extérieure : place du pilote
            event.preventDefault();
            if (event.repeat) return;
            const i = VIEW_ORDER.indexOf(cabinView);
            const step = event.shiftKey ? -1 : 1;
            setCabinViewPreset(S.chaseView ? 1 : VIEW_ORDER[(i + step + VIEW_ORDER.length) % VIEW_ORDER.length]);
            return;
        }
        if (event.repeat) return;
        const match = /^(?:Digit|Numpad)(\d)$/.exec(event.code);
        // (porte-avions : 9 et 0 manœuvrent la crosse et la catapulte, voir carrierKeys ; avant, ils changeaient aussi de
        // caméra et passaient en vue cabine)
        if (match && !(S.carrier.carrierKeys() && (match[1] === '9' || match[1] === '0'))) setCabinViewPreset(Number(match[1]));
    });

    function recenterCamera() {
        // (caméra extérieure posée ou joueur suivi : retour à la poursuite, derrière son appareil)
        if (exterior.mode !== 'poursuite') {
            exterior.mode = 'poursuite';
            S.graphics.resetTemporal();
        }
        headTarget = null;
        cabinView = 1;
        S.cockpit.setYokesHiddenByView(false);
        eyeTarget.copy(PILOT_EYE);
        S.cockpit.eye.copy(PILOT_EYE);
        Object.assign(orbit, { yaw: 0, pitch: S.CHASE_PITCH, distance: S.CHASE_DISTANCE });
        Object.assign(head, { yaw: 0, pitch: 0 });
        S.camera.fov = S.chaseView ? S.CAM_FOV : S.COCKPIT_FOV;
        S.camera.updateProjectionMatrix();
        S.cameraRig.updateCamera(0, true);
    }

    // Manettes des gaz et de la mixture : clic gauche maintenu, glisser vers le haut pour pousser, vers le bas pour tirer
    // (la tête ne tourne pas pendant ce temps)
    const LEVERS = new Set(['throttle', 'mixture']);
    const LEVER_TRAVEL = 220;   // px de glissement pour toute la course
    let leverDrag = null;
    let dragDistance = 0;
    // Écran tactile : deux doigts écartés ou rapprochés = zoom (comme la molette)
    const fingers = new Map();
    let pinch = null;
    const fingerSpread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    S.view.addEventListener('pointerdown', (event) => {
        fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (fingers.size === 2) {
            pinch = fingerSpread();
            leverDrag = null;
            dragDistance = Infinity;   // pas de clic sur une commande à la fin du geste
            return;
        }
        drag = { x: event.clientX, y: event.clientY };
        dragDistance = 0;
        const lever = event.button === 0 ? S.cabinPointer.controlAt(event) : null;
        leverDrag = lever && LEVERS.has(lever.id) ? { id: lever.id, y: event.clientY, notch: null } : null;
        S.view.setPointerCapture(event.pointerId);
        S.view.focus();
    });
    S.view.addEventListener('pointermove', (event) => {
        if (fingers.has(event.pointerId)) fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (pinch !== null && fingers.size >= 2) {
            const spread = fingerSpread();
            if (spread > 0) applyZoom(pinch / spread - 1);
            pinch = spread;
            return;
        }
        if (!drag) return;
        const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
        drag = { x: event.clientX, y: event.clientY };
        dragDistance += Math.abs(dx) + Math.abs(dy);
        if (leverDrag) {
            moveLever(leverDrag, -(event.clientY - leverDrag.y) / LEVER_TRAVEL);
            leverDrag.y = event.clientY;
            return;
        }
        if (dx || dy) headTarget = null;   // la souris reprend la main sur une vue préréglée
        if ((S.game.choosingSpawn && !S.game.inHangar && !S.game.inMenu) || S.replay?.camera === 'libre') {
            const goal = S.cameraRig.spawnCam.goal;
            if (event.buttons & 2) {
                // Bouton droit : déplace le point visé, dans le plan du sol (vitesse selon la distance)
                const s = goal.distance * 0.0016, cos = Math.cos(goal.yaw), sin = Math.sin(goal.yaw);
                goal.target.x -= (dx * cos + dy * sin) * s;
                goal.target.z -= (-dx * sin + dy * cos) * s;
            } else {
                goal.yaw -= dx * 0.005;
                goal.pitch = THREE.MathUtils.clamp(goal.pitch + dy * 0.004, 0.12, 1.5);
            }
            S.cameraRig.markSpawnView(null);
            return;
        }
        if (S.chaseView && exterior.mode === 'fixe' && exterior.spotSet) {
            // Caméra fixe : glisser la déplace autour de l'appareil (même distance), pour la poser où l'on veut
            const p = S.aircraft.position;
            _dragOffset.copy(exterior.spot).sub(p).applyAxisAngle(_yAxis, -dx * S.ORBIT_SPEED);
            const horizontal = Math.hypot(_dragOffset.x, _dragOffset.z), length = _dragOffset.length();
            const elevation = THREE.MathUtils.clamp(Math.atan2(_dragOffset.y, horizontal) + dy * S.ORBIT_SPEED, -0.3, 1.45);
            const scale = length * Math.cos(elevation) / Math.max(horizontal, 1e-6);
            exterior.spot.set(p.x + _dragOffset.x * scale, p.y + length * Math.sin(elevation), p.z + _dragOffset.z * scale);
        } else if (S.chaseView && exterior.mode !== 'poursuite' && followedPlayer(exterior.mode) === null) {
            // (tour, seuil : caméras posées à leur place)
        } else if (S.chaseView) {
            orbit.yaw -= dx * S.ORBIT_SPEED;
            orbit.pitch = THREE.MathUtils.clamp(orbit.pitch + dy * S.ORBIT_SPEED, -0.35, 1.45);
        } else {
            head.yaw = THREE.MathUtils.clamp(head.yaw - dx * S.ORBIT_SPEED * 0.7, -2.6, 2.6);
            head.pitch = THREE.MathUtils.clamp(head.pitch - dy * S.ORBIT_SPEED * 0.7, -1.0, 1.1);
        }
    });
    for (const type of ['pointerup', 'pointercancel']) S.view.addEventListener(type, (event) => {
        fingers.delete(event.pointerId);
        if (fingers.size < 2) pinch = null;
        // Un doigt levé après le pincement : l'autre reprend la caméra là où il est (sans saut)
        const rest = fingers.size === 1 ? [...fingers.values()][0] : null;
        drag = rest ? { ...rest } : null;
        leverDrag = null;
    });
    // Manette glissée de amount (part de la course, + = pousser) ; un petit clic tous les dixièmes de course
    function moveLever(lever, amount) {
        if (!amount) return;
        let value;
        if (lever.id === 'throttle') value = S.controls.throttle = THREE.MathUtils.clamp(S.controls.throttle + amount, 0, 1);
        else {
            S.systems.setMixture(S.systems.mixture + amount);
            value = S.systems.mixture;
        }
        const notch = Math.round(value * 10);
        if (lever.notch !== null && notch !== lever.notch) S.sounds.click();
        lever.notch = notch;
    }
    S.view.addEventListener('dblclick', (event) => {
        if (!S.cabinPointer.controlAt(event)) recenterCamera(); // double-clic sur une commande : pas de recentrage
    });
    S.view.addEventListener('wheel', (event) => {
        event.preventDefault();
        // En cabine, molette sur une commande (bouton, manette, molette de trim) : la tourne (au lieu du zoom)
        const control = S.cabinPointer.controlAt(event);
        if (control) {
            const up = event.deltaY < 0 ? 1 : -1;
            if (S.cabinPointer.useControl(control, control.id === 'trimWheel' ? -up : up, true, event.shiftKey)) return;
        }
        applyZoom(Math.sign(event.deltaY) * 0.1);
    }, { passive: false });
    // Zoom : zoom > 0 éloigne (molette vers soi, doigts rapprochés), en part de la distance ou du champ de vision
    function applyZoom(zoom) {
        if ((S.game.choosingSpawn && !S.game.inHangar && !S.game.inMenu) || S.replay?.camera === 'libre') {
            S.cameraRig.spawnCam.goal.distance = THREE.MathUtils.clamp(S.cameraRig.spawnCam.goal.distance * (1 + zoom * 1.5), S.replay ? 8 : 40, 1100);
            S.cameraRig.markSpawnView(null);
            return;
        }
        if (S.chaseView && exterior.mode !== 'poursuite' && followedPlayer(exterior.mode) === null) {
            // Caméras posées (tour, seuil, fixe) : zoom du cadrage
            exterior.zoom = THREE.MathUtils.clamp(exterior.zoom * (1 + zoom), ...ZOOM_LIMITS);
        } else if (S.chaseView) {
            orbit.distance = THREE.MathUtils.clamp(orbit.distance * (1 + zoom), 7, 90);
        } else {
            S.camera.fov = THREE.MathUtils.clamp(S.camera.fov * (1 + zoom), 30, 85);
            S.camera.updateProjectionMatrix();
        }
    }

    // Après une réinitialisation (bouton ou touche R), la caméra se replace d'un coup
    S.controls.addEventListener('reset', () => {
        // Retour au point de départ : même état qu'au départ choisi (prêt à voler, ou éteint au parking)
        S.spawnUi.applySpawnState();
        S.aircraft.updateMatrixWorld();
        S.cameraRig.updateCamera(0, true);
        S.crashEffect.stop();
        S.aircraft.visible = true;
        S.updateView();
        S.crashBanner.classList.remove('actif');
        clearTimeout(S.crashTimer);
    });

    const _lookAt = new THREE.Vector3();
    const _offset = new THREE.Vector3();
    const chaseForward = new THREE.Vector3(0, 0, -1);   // caméra extérieure : axe de l'avion lissé (repère monde)
    let chaseHeading = 0;                                 // … et son cap (rad)
    const _headQuaternion = new THREE.Quaternion();
    const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
    const _xAxis = new THREE.Vector3(1, 0, 0);
    const _yAxis = new THREE.Vector3(0, 1, 0);
    const _dragOffset = new THREE.Vector3();
    let shake = 0;
    const BUFFET_SHAKE = 0.02;   // secousses au buffet maxi (voir drawFrame)

    const crashCamera = { position: new THREE.Vector3(), target: new THREE.Vector3() };
    return {
        toggleView,
        exterior,
        setExteriorCamera,
        stepExteriorCamera,
        orbit,
        head,
        get drag() { return drag; }, set drag(v) { drag = v; },
        PILOT_EYE,
        CESSNA_VIEWS,
        F15_VIEWS,
        R44_VIEWS,
        get CABIN_VIEWS() { return CABIN_VIEWS; }, set CABIN_VIEWS(v) { CABIN_VIEWS = v; },
        VIEW_ORDER_C172,
        VIEW_ORDER_F15,
        VIEW_ORDER_R44,
        get VIEW_ORDER() { return VIEW_ORDER; }, set VIEW_ORDER(v) { VIEW_ORDER = v; },
        get cabinView() { return cabinView; },
        get headTarget() { return headTarget; }, set headTarget(v) { headTarget = v; },
        setCabinViewPreset,
        showViewLabel,
        focusCabin,
        updateHeadTarget,
        recenterCamera,
        LEVERS,
        get dragDistance() { return dragDistance; },
        _lookAt,
        _offset,
        chaseForward,
        get chaseHeading() { return chaseHeading; }, set chaseHeading(v) { chaseHeading = v; },
        _headQuaternion,
        _euler,
        _xAxis,
        _yAxis,
        get shake() { return shake; }, set shake(v) { shake = v; },
        BUFFET_SHAKE,
        crashCamera,
    };
}
