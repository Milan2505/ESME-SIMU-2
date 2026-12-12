// Commandes tactiles et panneaux de la tablette (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : touchUi.<nom>).
import * as THREE from 'three';
import { MAGNETOS, FUEL_SELECTOR } from '../Systems.js';
import { tabletRegistry } from '../TabletRegistry.js';
import { TabletPanels } from '../TabletPanels.js';
import { TouchControls } from '../TouchControls.js';
import { isTablet } from '../Device.js';
import { cameraLabel, followedPlayer } from '../CameraShots.js';

export function installTouchUi(S) {
    // Commandes tactiles (tablettes) : manche, gaz et boutons sur l'écran de vol (voir TouchControls.js)
    const touchControls = new TouchControls(document.getElementById('tactile'), S.controls, {
        view: () => S.toggleView(),
        recenter: () => S.recenterCamera(),
        menu: () => S.spawnUi.setMenuBar(!S.simulatorElement.classList.contains('barre')),
        flaps: (step) => S.controls.setFlapLevel(S.controls.getFlapLevel() + step),
        train: () => S.toggleGear(),
        aerofrein: () => S.toggleSpeedbrake(),
        feu: (on) => S.combat.pullTrigger(on),
        arme: () => S.combat.switchWeapon(),
        leurres: () => S.combat.dropFlares(),
    });
    // Boutons propres au F-15 (train, aérofrein) : montrés seulement en F-15 ; allumés train sorti / aérofrein sorti
    document.addEventListener('aircraft-change', ({ detail }) => {
        for (const button of document.querySelectorAll('#tactile [data-jet]')) button.hidden = detail !== 'f15';
        // Menu Commandes : aide du clavier de l'avion ou du R44 (collectif, cyclique, mise en route) ; pas de volets sur le R44
        const heli = detail === 'r44';
        for (const row of document.querySelectorAll('#commandes [data-aide]')) row.hidden = (row.dataset.aide === 'r44') !== heli;
        S.flapsButton.hidden = heli;
    });
    S.nav.updateNavPanelsButton();

    // Interface tablette (boutons SOL / SYSTÈMES, panneaux de tuiles déplaçables) : sur tablette seulement, en vol, en plus de
    // la barre de menus. Le contenu est décrit dans TabletRegistry.js ; tabletApi lui donne accès aux fonctions existantes
    const tabletApi = {
        get systems() { return S.systems; },
        jetSystems: S.jetSystems, jet: () => S.aircraftType === 'f15', jetCommand: S.jetCommand, jetGear: () => S.controls.model.gearDown, jetSpeedbrake: () => S.controls.model.speedbrakeOut,
        heliSystems: S.heliSystems, heliModel: S.heliModel, heliCommand: S.heliCommand, heli: () => S.aircraftType === 'r44',
        // (R44, lot 14, E9 : Vne du jour de R44Limits.js ; chargement de la fenêtre avec le carburant restant)
        heliSpeedLimits: () => S.heliSpeedLimits(),
        r44Load: () => ({ ...S.currentR44Load, fuelMain: S.heliSystems.fuel[0], fuelAux: S.heliSystems.fuel[1] }),
        controls: S.controls, vor: S.nav.vor, atc: S.atc, MAGNETOS, FUEL_SELECTOR,
        click: (id) => document.getElementById(id)?.click(),
        // Contenu d'un menu de la barre (Météo, Profil, En ligne), affiché dans un panneau sur iPad
        menuContent: (id) => S.menuContent.get(document.getElementById(id)),
        atcStation: () => S.atcWindow.atcButton.textContent.toUpperCase(),
        useControl: (control, step, wheel = false) => S.cabinPointer.useControl(control, step, wheel),
        // Menu de la barre (Profil…) : barre affichée, menu déroulé
        openBarMenu: (id) => {
            S.spawnUi.setMenuBar(true);
            const title = document.querySelector(`#${id} .menu-titre`);
            if (title?.getAttribute('aria-expanded') !== 'true') title?.click();
        },
        trimDegrees: () => THREE.MathUtils.radToDeg(S.controls.trim),
        setBrakes: (on) => { touchControls.holdBrake = on; },
        toggleNavPanels: S.nav.toggleNavPanels, navPanelsShown: () => S.nav.vorShown,
        toggleIls: S.nav.toggleIls, ilsLabel: () => (S.nav.ils.active ? 'RÉGLÉ' : 'NON RÉGLÉ'),
        toggleMap: () => S.mainMenuUi.toggleMap(), mapOpen: () => !S.mainMenuUi.mapPanel.hidden,
        toggleAtc: () => S.atcWindow.toggleAtc(), atcOpen: () => !S.atcWindow.atcPanel.hidden,
        setAtcVoice: S.atcWindow.setAtcVoice, setAtcLanguage: S.atcWindow.setAtcLanguage,
        setTalking: (on) => {
            if (on) S.pressMic();   // (coup d'alternat : balisage allumé par le pilote, lot 15)
            S.radio.setTalking(on);
        },
        toggleView: S.toggleView, recenterCamera: S.recenterCamera, chaseView: () => S.chaseView,
        cabinView: () => (S.chaseView ? '—' : S.cabinView),
        // Caméra extérieure (lot 16) : son nom (joueur suivi : son pseudo) ; en cabine, un tiret
        exteriorCamera: () => {
            if (!S.chaseView) return '—';
            const id = followedPlayer(S.exterior.mode);
            return (id === null ? cameraLabel(S.exterior.mode) : S.multiplayer.players.get(id)?.name ?? '?').toUpperCase();
        },
        stepExteriorCamera: (step) => S.stepExteriorCamera(step),
        stepCabinView: (step) => {
            const i = S.VIEW_ORDER.indexOf(S.cabinView);
            S.setCabinViewPreset(S.chaseView ? 1 : S.VIEW_ORDER[(i + step + S.VIEW_ORDER.length) % S.VIEW_ORDER.length]);
        },
        togglePhotoMode: () => {
            tabletPanels?.closeAll();
            S.mainMenuUi.setPhotoMode(!S.simulatorElement.classList.contains('photo'));
        },
        photoMode: () => S.simulatorElement.classList.contains('photo'),
        toggleFullscreen: S.toggleFullscreen, fullscreen: () => Boolean(S.fullscreenElement()),
        setting: (key) => S.settings.values[key],
        toggleSetting: (key) => S.settings.set(key, key === 'hud' ? S.settings.values.hud === false : !S.settings.values[key]),
        weatherLabel: () => S.WEATHERS[S.weatherName]?.label ?? S.weatherName,
        stepWeather: (step) => {
            const names = Object.keys(S.WEATHERS);
            S.setWeather(names[(names.indexOf(S.weatherName) + step + names.length) % names.length]);
        },
        openSettings: () => S.openSettings(),
        openDevices: () => S.openDevices(),
        kap: S.kap, hdgBug: () => S.avionics.hdgBug,
        checklist: () => S.checklist,
    };
    const tabletPanels = isTablet() ? new TabletPanels(document.getElementById('tablette-ui'), tabletRegistry(tabletApi), {
        // Panneaux posés à droite de la rose des caps (HUD) et du panneau du moniteur (Initiation), en haut à gauche
        leftReserve: () => tabletLeftReserve(),
        // Ne pas poser un panneau, par défaut, sur les jauges, la rose des caps, le moniteur ou les commandes tactiles
        obstacles: () => {
            const rects = [];
            const hud = document.getElementById('hud');
            if (!hud.hidden && S.flightHud.boxes) {
                const r = hud.getBoundingClientRect();
                for (const b of S.flightHud.boxes) rects.push({ x: r.left + b.x, y: r.top + b.y, w: b.w, h: b.h });
            }
            for (const node of [document.getElementById('moniteur'), ...document.getElementById('tactile').children]) {
                if (!node || node.hidden || !node.offsetWidth) continue;
                const r = node.getBoundingClientRect();
                rects.push({ x: r.left, y: r.top, w: r.width, h: r.height });
            }
            return rects;
        },
        // Un seul panneau flottant à la fois sur iPad : fenêtre radio et carte refermées
        onOpen: () => {
            if (!S.atcWindow.atcPanel.hidden) S.atcWindow.toggleAtc(false);
            if (!S.mainMenuUi.mapPanel.hidden) S.mainMenuUi.toggleMap(false);
        },
    }) : null;
    // Largeur occupée en haut à gauche (px) : rose des caps, panneau du moniteur. (Appelé à chaque image : la mise en page
    // n'est lue que si le moniteur est affiché ; avant, le rectangle du simulateur était lu à chaque image, moniteur caché
    // compris, et forçait un recalcul de la mise en page après toute écriture du DOM dans l'image)
    function tabletLeftReserve() {
        const cap = S.flightHud.boxes?.find((b) => b.name === 'CAP');
        const monitor = document.getElementById('moniteur');
        const monitorRight = monitor && !monitor.hidden && monitor.offsetWidth
            ? monitor.getBoundingClientRect().right - S.simulatorElement.getBoundingClientRect().left : 0;
        return Math.max(cap && !document.getElementById('hud').hidden ? cap.x + cap.w : 0, monitorRight) + 8;
    }
    if (touchControls.enabled) S.spawnUi.escapeHint.textContent = '☰ Menus : afficher les menus';
    return {
        touchControls,
        tabletPanels,
        tabletLeftReserve,
    };
}
