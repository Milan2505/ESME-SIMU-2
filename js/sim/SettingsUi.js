// Fenêtre des réglages : application des réglages, limite d'images, aides au pilotage (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : settingsUi.<nom>).
import { PRESETS } from '../Settings.js';
import { FpsGovernor } from '../QualityAuto.js';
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
    // ce plafond, image refaite à pleine résolution puis nouvelle descente d'un cran toutes les 5 s
    // Préréglage baissé par la qualité automatique (lot 13a, 11/12/2026) : la résolution garde son rapport de pixels, déjà au
    // plancher, au lieu de repartir du plafond (keep, voir Graphics.setResolution) ; choix du joueur : plafond, comme avant
    let appliedQuality = null;
    let governorLowering = false;
    // Qualité du moment venue de la qualité automatique (US-134), jusqu'à ce que le joueur en choisisse une : aucun
    // programme ni état de dessin des programmes refait (ombres masquées, cubemap du ciel et cible de la scène gardées,
    // voir Graphics.setShadows, setLightingLevel, setAntialias), aussi quand les réglages sont refaits ensuite sans
    // changer la qualité (touche P, volume de la radio...). Préréglage choisi par le joueur (Settings.auto faux), même celui
    // où la qualité automatique l'avait mis : fin de l'état gardé, réglages appliqués comme avant (MSAA coupé en Bas)
    let keepPrograms = false;
    function applySettings(values) {
        S.watchNewShaders();
        fpsLimit = values.fps;
        S.graphics.targetFps = values.fps || 60;
        const quality = JSON.stringify(Object.keys(PRESETS.haut).map((key) => values[key]));
        if (quality !== appliedQuality) {
            appliedQuality = quality;
            keepPrograms = governorLowering;
            S.graphics.setResolution(values.resolution, { keep: governorLowering });
        }
        if (S.settings.auto === false) keepPrograms = false;
        // (premier réglage de la cible de la scène : la garde, ou non, pour toute la suite, voir Graphics.setAntialias)
        S.graphics.setAntialias(values.antialias, { keepPrograms });
        S.graphics.setTemporalAA(values.taa);
        // (qualité automatique en vol : ombres masquées et cubemap du ciel gardée, aucun programme recompilé ; US-134, voir
        // Graphics.setShadows et setLightingLevel)
        S.graphics.setShadows(values.shadows, { keepPrograms });
        S.graphics.setBloom(values.bloom);
        S.graphics.setAtmosphereLevel(values.sky ?? 'complet');
        S.graphics.setLightingLevel(values.lighting ?? 'complet', { keepPrograms });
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
        // (vérification Turnstile en cours dans le panneau : il reste ouvert, refermé à la fin par Diagnostic.js)
        const verification = S.perfPanel.classList.contains('verification');
        S.perfPanel.hidden = !values.perf && !verification;
        if (!values.perf && !verification) S.perfPanel.classList.remove('demande');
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
    // (plafond d'images de chaque préréglage : Moyen gardé à 37,5 i/s ou plus plutôt que Bas plafonné à 30, voir FpsGovernor)
    const fpsGovernor = new FpsGovernor({ presetFps: Object.fromEntries(Object.entries(PRESETS).map(([name, preset]) => [name, preset.fps])) });
    S.graphics.onSecond = (fps, atFloor) => {
        if (S.TEST_MODE) return;
        const next = fpsGovernor.sample({ fps, target: S.graphics.targetFps, preset: S.settings.preset, auto: S.settings.auto,
            flying: !S.game.inMenu && !S.game.inHangar && !S.game.choosingSpawn && !S.replay, atFloor });
        if (next) lowerPreset(next);
    };
    // Préréglage baissé par la qualité automatique (aussi par le mode test : window.__sim.lowerPresetAuto, sans attendre la
    // décision de FpsGovernor, coupée en mode test)
    function lowerPreset(next) {
        // (applyPreset prévient applySettings sans attendre : événement « change » de Settings)
        governorLowering = true;
        try {
            S.settings.applyPreset(next, { auto: true });
        } finally {
            governorLowering = false;
        }
        S.showViewLabel(`Qualité ajustée à « ${PRESETS[next].label} » : images trop lentes (Paramètres pour la choisir)`);
    }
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
        lowerPreset,
    };
}
