// window.__sim : état du jeu et commandes pour les tests automatiques et la console (mode test) (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : testApi.<nom>).
import { details as memoryDetails } from '../MemoryWatch.js';
import { worldOf } from '../Provence.js';
import { densityAt as cloudFieldDensity } from '../CloudField.js';
import { LESSONS } from '../lessons/index.js';
import { summary as loadingSummary } from '../Loading.js';
import { overBudget, IPHONE_BUDGET } from '../MemoryInventory.js';
import { releasedTextures, paintedTextures } from '../CanvasMemory.js';
import { VERSION } from '../Version.js';
import { timeScale as gameTimeScale } from '../TimeScale.js';
import { matrixGuardState } from '../StaticMatrices.js';

export function installTestApi(S) {
    // Tests automatiques (tests/e2e) et essais : état du jeu et du vol, commandes, lus et pilotés depuis Playwright ou la
    // console (voir TEST_MODE et CLAUDE.md)
    window.__sim = {
        test: S.TEST_MODE, version: VERSION, map: S.MAP,
        // Rechargement automatique demandé (mode test seulement : compté, jamais fait ; message au-delà de ReloadGuard.MAX_RELOADS)
        recoverFromFreeze: S.TEST_MODE ? (reason) => S.recoverFromFreeze(reason) : undefined,
        // Préréglage de qualité en cours (mode test : « Bas », ou celui de ?qualite=) ; visibilité de jeu entre deux points
        // (sightTransmittance) ; nuages de la partie (CloudField.js : graine, nuages) ; densité des nuages au point
        get preset() { return S.settings.preset; },
        // Baisse du préréglage par la qualité automatique (FpsGovernor, coupée en mode test) faite tout de suite, par le même
        // chemin que le jeu (js/sim/SettingsUi.js, lowerPreset) : tests/e2e/qualite-vol-ipad.spec.js
        lowerPresetAuto: (name) => { if (S.TEST_MODE) S.lowerPresetAuto(name); },
        visibility: (from, to) => S.sightTransmittance(from, to),
        cloudField: () => ({ seed: S.clouds.field.seed, coverage: S.weather.clouds?.coverage ?? 0,
            clouds: S.clouds.field.clouds.map(({ x, y, z, rx, ry, rz, rank, opacity }) => ({ x, y, z, rx, ry, rz, rank, opacity })) }),
        // Horloge commune de la nappe (s) fixée : comme deux joueurs à la même heure (tests/e2e/visibilite.spec.js)
        setCloudClock: (seconds) => { S.cloudLayer.clock = () => seconds; },
        cloudDensity: (p) => Math.max(cloudFieldDensity(S.clouds.field, S.weather.clouds?.coverage ?? 0, p.x, p.y, p.z), S.cloudLayer.densityAt(p)),
        get aircraftType() { return S.aircraftType; },
        // Où en est le jeu : 'chargement', 'menu', 'carte', 'aerodrome', 'hangar', 'depart', 'vol' ou 'crash'
        get phase() { return S.gamePhase(); },
        // Mémoire de l'instant, octets par poste (MemoryInventory.js) ; budget iPhone ; pertes et retours du contexte WebGL ;
        // journal des sessions (Journal.js)
        memory: () => S.currentMemory(),
        // Voix réalistes (US-183, V2) : partie en cours (préparées), fil de calcul vivant, mode, état de la préparation
        voices: () => ({ inGame: S.radioVoices.inGame, worker: Boolean(S.radioVoices._voiceWorker), mode: S.radioVoices.mode,
            state: S.radioVoices.status.state }),
        memoryDetail: (n) => memoryDetails(n),
        // Tout ce qui se charge derrière le menu est prêt (fichiers, sons, instruments)
        get loadingDone() { return loadingSummary().pending.length === 0; },
        // Éléments encore attendus (diagnostic du chargement robuste)
        loadingPending: () => loadingSummary().pending.map((i) => ({ name: i.name, step: i.step, state: i.state, attempts: i.attempts, idle: Math.round(performance.now() - i.since) })),
        memoryBudget: IPHONE_BUDGET,
        overBudget: () => overBudget(S.currentMemory()),
        contextEvents: S.contextEvents,
        // Diagnostic en temps réel (AnomalyMonitor.js) : anomalies, instantanés, coût, anomalies provoquées
        get anomalies() { return S.diagnostic.anomalyTestApi; },
        failNextContextRestore() { S.contextRestoreFails = true; },
        releasedTextures: () => releasedTextures(),
        // Textures dessinées une fois (CanvasMemory) nommées name : écart type de leur luminance (0..255), relue dans la carte
        // graphique (rendue en 64 x 64 puis readPixels). Une texture revenue unie après une perte du contexte donne ~0
        textureSpread: (name) => paintedTextures().filter((t) => t.name === name).map((t) => S.textureSpread(t)),
        journal: S.journal,
        graphicsCaps: () => ({ maxSamples: S.graphics.maxSamples, halfFloat: S.graphics.halfFloat, maxShadowSize: S.graphics.maxShadowSize,
            skyCube: S.graphics.skyCamera.renderTarget.width, pixelRatio: S.renderer.getPixelRatio(),
            sceneTargetFallback: S.graphics.sceneTargetFallback ?? null,
            // (US-184 : ombre fine de l'avion et côté de sa carte, MSAA de la cible de la scène, côté de la carte d'ombre du soleil,
            // profondeur de la cubemap du ciel, part de l'image calculée par les nuages volumiques)
            detailShadow: Boolean(S.graphics.detailLight), detailShadowSize: S.graphics.detailLight?.shadow.mapSize.x ?? null,
            sceneSamples: S.graphics.composer.renderTarget1.samples,
            sunShadowSize: S.graphics.sunLight.shadow.mapSize.x, skyCubeDepth: S.graphics.skyCamera.renderTarget.depthBuffer,
            cloudScale: S.graphics.clouds3d.scale }),
        // Garde-fou des matrices (js/StaticMatrices.js, lot 6 de l'optimisation) : passages comparés à une mise à jour
        // complète (checks), objets du dernier (objects), écarts relevés (errors : { path, what })
        get matrixGuard() { return matrixGuardState(); },
        // État du modèle de vol (unités SI : m, m/s, rad ; cap en degrés), lisible d'un coup
        get state() {
            const model = S.controls.model, p = S.aircraft.position;
            return {
                aircraft: S.aircraftType, flightModel: model.realistic ? 'realiste' : 'simplifie', onGround: model.onGround, crashed: model.crashed, stalled: model.stalled,
                speed: model.airspeed, indicatedSpeed: model.indicatedSpeed, calibratedSpeed: model.calibratedSpeed ?? model.indicatedSpeed,
                mach: model.mach ?? 0, mass: model.mass, temperatureOffset: model.temperatureOffset ?? 0, modelRpm: model.rpm ?? 0,
                altitude: p.y, verticalSpeed: S.controls.getVerticalSpeed(),
                heading: S.controls.getHeading(), roll: S.controls.getRoll(), alpha: model.alpha, throttle: model.throttle,
                flaps: model.flaps, trim: model.trim, position: { x: p.x, y: p.y, z: p.z },
                engineRunning: Boolean(S.systems.running), rpm: S.systems.rpm ?? 0,
                rotorPercent: model.heli ? model.rotorPercent : null, loopErrors: S.loopErrors.length,
                // (R44 : Vne du jour, KIAS, { power, engineOff, vne, autorotation } ; décrochage de pale reculante 0 -> 1 ; lot 14, E4)
                speedLimits: S.aircraftLoop().speedLimits?.() ?? null, retreatingStall: model.heli ? model.retreatingStall : null,
                hudSpeedMarks: S.flightHud.speedMarks ?? null,
                qnh: S.wind.qnh, baro: S.avionics.baro, altimeter: S.altimeterIndicated(), temperature: S.atc.metar.temp, dewPoint: S.atc.metar.dew,
                carbHeat: Boolean(S.systems.switches?.carbHeat), carbIce: S.systems.carbIce?.ice ?? 0, stopReason: S.systems.stopReason ?? null,
                autopilot: { engaged: S.kap.engaged, ready: S.kap.ready, lateral: S.kap.lateral, lateralArm: S.kap.lateralArm, vertical: S.kap.vertical, altArm: S.kap.altArm, selected: S.kap.selected, altTarget: S.kap.altTarget, vsTarget: S.kap.vsTarget },
                adf: S.avionics.adf ? { ...S.avionics.adf } : null,
            };
        },
        controls: S.controls, wind: S.wind, airport: S.airport, settings: S.settings, atc: S.atc, avionics: S.avionics,
        get model() { return S.controls.model; },
        get systems() { return S.systems; },
        get initiation() { return S.initiation; },
        // Leçons du lot 6 : registre (js/lessons/index.js), progression (en mémoire en mode test), panne moteur de la leçon
        lessons: LESSONS,
        get progress() { return S.lessonProgress(); },
        // (panne moteur totale du module des pannes, lot 11 : celle des leçons et celle de l'instructeur)
        get engineFailed() { return S.failures.failed('engine'); },
        // Check-list du Cessna (lot 12) : carnet des listes (book), panneau, défi
        get checklist() { return S.checklist; },
        // Pannes programmables du vol en cours (lot 11, Failures.js) : catalogue de l'appareil piloté, armer (déclencheur
        // { kind: 'now' | 'delay' | 'altitude' | 'speed' | 'random', … }), déclencher, remettre en état, pannes actives et
        // armées, événements ({ t, id, action: 'debut' | 'fin', cause, params }), temps de vol du module ; fenêtre Pannes
        failures: {
            get catalog() { return S.failures.catalog.map(({ id, group, label, params }) => ({ id, group, label, params: params ?? {} })); },
            arm: (id, trigger, params) => S.failures.arm(id, trigger, params),
            trigger: (id, params) => S.failures.trigger(id, params),
            repair: (id) => S.failures.repair(id),
            repairAll: () => S.failures.repairAll(),
            failed: (id) => S.failures.failed(id),
            get active() { return S.failures.active; },
            get armed() { return S.failures.armed; },
            get events() { return S.failures.events.map((e) => ({ ...e })); },
            get time() { return S.failures.time; },
            openWindow: () => S.failuresUi.openFailures(),
            get windowOpen() { return S.failuresUi.failuresWindow.isOpen; },
            get procedureShown() { return S.failuresUi.procedure.shown; },
            // (étape 3b) gestes relevés du vol ({ t, id, gesture, delay, already }) ; lectures des instruments (null :
            // valeur vraie ; m/s, m, m/s, tr/min ; au rejeu, celles enregistrées) ; failed(id) au rejeu : pannes de
            // l'instant rejoué
            get reactions() { return S.failureReactions.records.map((r) => ({ ...r })); },
            get readings() { return { ...S.instrumentReadings.readings }; },
        },
        get errors() { return S.loopErrors; },
        // Sol (hauteur du terrain et de l'eau en (x, z) monde) ; Provence : données réelles chargées, monde <-> WGS 84
        // (js/Provence.js)
        heightAt: (x, z) => S.terrain.heightAt(x, z),
        // KAP 140 : bouton de la façade pressé (comme dans la cabine : 'ap', 'hdg', 'alt'…)
        kapPress: (button) => S.kap.press(button, S.autopilotSensors()),
        get provence() { return S.provenceGround ? { loaded: true, tiles: S.provenceGround.relief.loaded, worldOf } : null; },
        // Commandes : gaz (0 -> 1 ; R44 : collectif), manche et palonnier (-1 -> 1, voir PlaneControls.setTouchInput), volets
        setThrottle(value) { S.controls.throttle = Math.min(1, Math.max(0, value)); },
        // Temps accéléré (mode test seulement, 1 à 32) : le jeu avance de scale fois le temps réel (voir simulateStep)
        get timeScale() { return S.simTimeScale; },
        // Temps simulé (s) depuis le chargement : ce que le jeu a réellement fait avancer (0,1 s au plus par image, plus les
        // pas du temps accéléré). Les attentes des tests e2e se comptent dessus, pas en temps réel (tests/e2e/sim-time.js)
        get simTime() { return S.simClock; },
        setTimeScale(scale) {
            if (!S.TEST_MODE) return;
            S.simTimeScale = gameTimeScale.value = Math.max(1, Math.min(32, Number(scale) || 1));
        },
        setInput(input) { S.controls.setTouchInput(input); },
        // Mode test : avion placé en vol (comme un départ en vol : altitude, vitesse, cap ; tests/e2e/anomalies-vol.spec.js)
        placeInFlight(air) { if (S.TEST_MODE) S.spawnUi.placeInFlight(air); },
        // R44, pales dans la poutre de queue (US-153, tests/e2e/poutre-r44.spec.js) : contact provoqué (mode test seulement ;
        // même chemin que le modèle de vol au contact, HeliModel._cutTailboom : poutre coupée, événement 'tailboom') ; bout de
        // la poutre arraché (R44Tailboom) : détaché, posé, visible, position de son centre (m, repère du monde)
        cutTailboom() { if (S.TEST_MODE && S.aircraftType === 'r44' && !S.heliModel.tailboomCut) S.heliModel._cutTailboom(); },
        get tailboom() {
            const t = S.heliCockpit.tailboom;
            return t ? { detached: t.detached, landed: t.landed, visible: t.pivot.visible, position: t.pivot.position.toArray() } : null;
        },
        // Périphériques branchés (Gamepad API) : liste, dernière lecture combinée, profils
        gamepads: S.gamepads, gamepadProfiles: S.gamepadProfiles, openDevices: () => S.openDevices(),
        setFlapLevel(level) { S.controls.setFlapLevel(level); },
        // Bruitages (SoundEffects.js) : appels relevés par les tests (volets : tests/e2e/volets-sons.spec.js)
        get sounds() { return S.sounds; }, get jetSound() { return S.jetSound; },
        kap: S.kap, navAudio: S.navAudio,
        // Carnet de vols et rejeu (lot 5)
        recorder: S.recorder, flightStore: S.flightStore, get flightTime() { return S.flightClock; }, endFlight: (reason, options) => S.logbook.endFlight(reason, options),
        get lastFlight() { return S.logbook.lastFlight; },
        startReplay: (flight, t) => S.logbook.startReplay(flight, t), stopReplay: () => S.logbook.stopReplay(),
        get debriefing() { return S.logbook.debriefing; }, openFlights: () => S.logbook.debriefing.openList(),
        get replay() { return S.replay ? { t: S.replay.player.t, duration: S.replay.player.duration, speed: S.replay.player.speed, paused: S.replay.player.paused, camera: S.replay.camera } : null; },
        // Vol de nuit (lot 15, tests/e2e/nuit.spec.js) : coup d'alternat (rend true s'il compte pour le PCL), balisage du
        // terrain le plus proche (niveau du PCL, brillance appliquée, couleur des feux, taille)
        night: {
            pressMic: () => S.pressMic(),
            lighting: () => {
                const field = S.airport.nearest(S.aircraft.position.x, S.aircraft.position.z);
                const m = field.lightsMaterial;
                return { id: field.id, level: field.runwayLighting ?? null, lit: field.litFactor, color: m ? m.color.r : null, tower: field.aerodrome?.frequencies?.tower ?? null };
            },
            // Ciel daté : date (ISO), Lune (hauteur, azimut, fraction éclairée), hauteur du Soleil, étoiles affichées
            sky: () => {
                const sky = S.nightSky.state;
                return sky && {
                    moon: { elevation: sky.moon.elevation, azimuth: sky.moon.azimuth, illuminated: sky.moon.illuminated },
                    sun: { elevation: sky.sun.elevation }, lst: sky.lst,
                    stars: S.nightSky.stars.geometry.attributes.position.count, visible: S.nightSky.mesh.visible,
                    drawn: Boolean(S.renderer.properties.get(S.nightSky.starMaterial).currentProgram),
                    light: S.graphics.sunDirection.toArray(),
                };
            },
            setSkyDate: (iso) => S.setSkyDate(iso),
            // Lumières du paysage : nombre de points (ville réelle de la carte Provence, villages inventés) et affichage
            landscape: () => ({
                city: S.cityLights?.count ?? null, cityShown: S.cityLights?.points.visible ?? null,
                villages: S.scenery.groundLights?.count ?? null, villagesShown: S.scenery.groundLights?.points.visible ?? null,
            }),
        },
        // Caméras extérieures (lot 16, tests/e2e/cameras.spec.js) : caméra choisie, position et champ de la caméra,
        // appareil regardé, dernière remise à zéro des historiques temporels (performance.now()), plan du rejeu cinéma
        cameras: {
            info: () => {
                const target = S.cameraRig.viewTarget();
                const c = S.camera.position;
                return {
                    mode: S.exterior.mode, chaseView: S.chaseView, position: [c.x, c.y, c.z], fov: S.camera.fov,
                    forward: S.camera.getWorldDirection(c.clone()).toArray(),
                    target: target ? [target.position.x, target.position.y, target.position.z] : null,
                    ground: S.cameraRig.groundAt(c.x, c.z), temporalResetAt: S.graphics.temporalResetAt ?? 0,
                    shot: S.cameraRig.director.shot?.kind ?? null, cuts: S.cameraRig.director.cuts,
                    tower: S.airport.nearest(S.aircraft.position.x, S.aircraft.position.z).towerView ?? null,
                };
            },
            set: (mode) => S.setExteriorCamera(mode),
            step: (step = 1) => S.stepExteriorCamera(step),
            setReplayCamera: (name) => document.querySelector(`#rejeu [data-cam="${name}"]`)?.click(),
        },
        // Thermiques (coupées en mode test) ; météo par son nom (préréglage, ou 'reel' après loadRealWeather)
        setThermals(on) { S.thermalsEnabled = Boolean(on); },
        setWeather(name) { if (S.WEATHERS[name]) S.setWeather(name); },
        get weatherName() { return S.weatherName; },
        setMetar(text) { return S.applyRealMetar(text); },
    };
}
