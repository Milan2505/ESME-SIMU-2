// Fenêtre des réglages : application des réglages, limite d'images, aides au pilotage (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : settingsUi.<nom>).
import { PRESETS } from '../Settings.js';
import { FpsGovernor } from '../QualityAuto.js';
import { HIGH_FPS } from '../Graphics.js';
import { autoRudderEnabled } from '../GamepadMapping.js';

export function installSettingsUi(S) {
    const settingsDialog = document.getElementById('reglages-dialog');
    let fpsLimit = 0;   // 0 = pas de limite (fréquence de l'écran)

    // Palonnier automatique : réglage, coupé d'office dès qu'un axe de direction est affecté à un périphérique branché
    // (GamepadMapping.autoRudderEnabled) ; revu à chaque image (branchement à chaud, « Assigner » dans la fenêtre)
    let autoRudderSetting = true;
    let rudderPads = null;   // périphériques (Gamepads), une fois créés plus bas
    function updateAutoRudder() {
        const enabled = rudderPads ? autoRudderEnabled(autoRudderSetting, rudderPads.pads, (pad) => rudderPads.profiles.bindingsFor(pad)) : autoRudderSetting;
        for (const model of [S.planeModel, S.realisticModel]) model.assists.autoRudder = enabled;
    }
    // Intérieurs des cabines : le ciel de l'IBL n'y entre presque pas (pas d'occultation dans l'IBL : sans cela, sièges et
    // tableau de bord seraient éclairés comme dehors). Revu à chaque réglage et à chaque départ (modèles chargés à la demande)
    function dimInteriors() {
        for (const root of [S.cockpit.group, S.jetCockpit.group, S.heliCockpit.group]) {
            root?.traverse((o) => {
                for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) if ('envMapIntensity' in m) m.envMapIntensity = INTERIOR_IBL;
            });
        }
    }
    const INTERIOR_IBL = 0.2;
    // Réglages de qualité appliqués en dernier (ceux des préréglages) : la résolution automatique ne repart de son plafond
    // que si l'un d'eux a changé. Avant le 10/12/2026, tout réglage la remettait au plafond, même sans effet sur le rendu
    // (touche P du panneau de fluidité, infos de vol, étiquettes, volume de la radio…) : sur un appareil qui ne tient pas
    // ce plafond, image refaite à pleine résolution puis nouvelle descente d'un cran toutes les 5 s.
    // Préréglage baissé par la qualité automatique (FpsGovernor ; gameLowering : i/s de la seconde qui l'a décidé) : la
    // résolution ne repart du plafond que si ces i/s, mesurés au plancher avec le préréglage d'avant, tiennent déjà la cible du
    // nouveau (au-dessus de HIGH_FPS × ses i/s visés, critère de remontée de Graphics : Moyen -> Bas, 30 i/s visés, iPad à
    // 35 i/s du rapport v725, comme avant). Sinon (même cible : Ultra -> Haut, Haut -> Moyen) : gardée au plancher, mesure
    // reprise de zéro, remontée cran par cran tant que le nouveau préréglage le permet. Avant le 11/12/2026, toujours du
    // plafond : sur un appareil que le jeu venait de juger trop lent, image refaite à pleine résolution puis nouvelle
    // descente (Haut -> Moyen, appareil qui tient Moyen à 1,2 : 12 s de plus sous 42 i/s et une seconde « resolution-rafale »,
    // tests/resolution-prereglage-auto.test.js)
    let appliedQuality = null, gameLowering = null;
    function applySettings(values) {
        S.watchNewShaders();
        fpsLimit = values.fps;
        S.graphics.targetFps = values.fps || 60;
        const quality = JSON.stringify(Object.keys(PRESETS.haut).map((key) => values[key]));
        if (quality !== appliedQuality) {
            const first = appliedQuality === null;
            appliedQuality = quality;
            if (gameLowering && !first && !(gameLowering.fps > HIGH_FPS * S.graphics.targetFps)) S.graphics.holdResolution();
            else S.graphics.setResolution(values.resolution);
        }
        S.graphics.setAntialias(values.antialias);
        S.graphics.setTemporalAA(values.taa);
        S.graphics.setShadows(values.shadows);
        S.graphics.setBloom(values.bloom);
        S.graphics.setAtmosphereLevel(values.sky ?? 'complet');
        S.graphics.setLightingLevel(values.lighting ?? 'complet');
        S.clouds.setStyle(values.cloudRender ?? 'complet', S.graphics.setCloudLevel(values.cloudRender ?? 'complet', values.clouds));
        // (pas d'ombres de nuages sous un ciel sans nuages : réglage « Nuages » désactivé)
        S.terrain.cloudShadowEnabled = (values.cloudRender ?? 'complet') !== 'coupe' && values.clouds > 0;
        dimInteriors();
        if (S.weather) S.updateFog();
        S.clouds.setDetail(values.clouds);
        S.cloudLayer.setEnabled(values.cloudLayer);
        S.terrain.setDetail(values.terrain);
        // Distance de vue : limite de la caméra ; la brume de beau temps s'éloigne d'autant (voir updateFog)
        S.viewDistance = values.visibility ?? 3000;
        S.updateViewReach();
        S.decorDensity = values.decor;
        S.decorStyle = values.decorStyle ?? 'realiste';
        S.applyDecorDensity();
        S.perfPanel.hidden = !values.perf;
        S.remotePlayers.showLabels = values.labels;
        S.radio.setVolume(values.radioVolume);
        for (const model of [S.planeModel, S.realisticModel]) {
            Object.assign(model.assists, {
                rotation: values.rotationAuto,
                stallProtection: values.stallProtection,
                smoothLiftoff: values.smoothLiftoff,
                crosswindCorrection: values.crosswind ?? false,
            });
        }
        autoRudderSetting = values.autoRudder ?? true;   // (appliqué avec les périphériques : updateAutoRudder)
        updateAutoRudder();
        // Modèle de vol du Cessna : tout de suite au menu, au hangar et au choix du départ ; sinon au prochain départ
        if (S.game.inMenu || S.game.inHangar || S.game.choosingSpawn) S.syncPlaneModel();
        S.controls.inputRamp.setScale(values.controlRamp ?? 1);
        S.atmosphereEffects = S.ATMOSPHERE_EFFECTS[values.atmosphere] ?? S.ATMOSPHERE_EFFECTS.doux;
        S.cessnaSystems.icingScale = S.atmosphereEffects.icing;
        S.wind.setEffects({ strengthCap: S.atmosphereEffects.strengthCap, gusts: S.atmosphereEffects.gusts, variation: S.atmosphereEffects.variation });
        if (S.weather) S.controls.turbulence = S.weather.turbulence * S.atmosphereEffects.turbulence;
        S.heliModel.assists.heliStability = values.heliStability ?? true;   // (R44 : son propre modèle de vol)
    }

    // Préréglage choisi par le jeu : un cran plus bas après 15 s de vol sous 75 % des i/s visées, résolution déjà au plancher
    const fpsGovernor = new FpsGovernor();
    S.graphics.onSecond = (fps, atFloor) => {
        if (S.TEST_MODE) return;
        const next = fpsGovernor.sample({ fps, target: S.graphics.targetFps, preset: S.settings.preset, auto: S.settings.auto,
            flying: !S.game.inMenu && !S.game.inHangar && !S.game.choosingSpawn && !S.replay, atFloor });
        if (!next) return;
        gameLowering = { fps };   // (résolution gardée au plancher ou non : voir applySettings)
        try {
            S.settings.applyPreset(next, { auto: true });
        } finally {
            gameLowering = null;
        }
        S.showViewLabel(`Qualité ajustée à « ${PRESETS[next].label} » : images trop lentes (Paramètres pour la choisir)`);
    };
    S.settings.buildForm(document.getElementById('reglages-liste'));
    S.settings.addEventListener('change', ({ detail }) => applySettings(detail));
    applySettings(S.settings.values);

    function openSettings() {
        settingsDialog.showModal();
    }
    document.getElementById('paramètre').addEventListener('click', openSettings);
    document.getElementById('paramètre').addEventListener('keydown', (event) => {
        if (event.key === 'Enter') openSettings();
    });
    document.getElementById('reglages-fermer').addEventListener('click', () => settingsDialog.close());
    return {
        get fpsLimit() { return fpsLimit; },
        get rudderPads() { return rudderPads; }, set rudderPads(v) { rudderPads = v; },
        updateAutoRudder,
        openSettings,
    };
}
