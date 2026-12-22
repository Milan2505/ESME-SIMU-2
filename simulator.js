// Inventaire mémoire : importé en premier, pour voir chaque canvas et chaque son dès sa création (voir MemoryWatch.js)
import { attachGL, contextLost as memoryContextLost, snapshot as memorySnapshot } from './js/MemoryWatch.js';
// Téléchargements : file d'attente, essais, reprise, empreintes, journal (Net.js), avant tout autre module
import './js/NetInstall.js';
import { installNet, setBackground } from './js/Net.js';
import * as THREE from 'three';
import { Utils3dLoader } from './js/Utils3d.js';
import { PlaneControls } from './js/PlaneControls.js';
import { loadCSV } from './js/DataLoader.js';
import { Terrain } from './js/Terrain.js';
import { Clouds } from './js/Clouds.js';
import { CloudLayer } from './js/CloudLayer.js';
import { StallWarning } from './js/StallWarning.js';
import { AlarmGate, StallAlarm, kiasOf } from './js/AlarmGate.js';
import { EngineSound } from './js/EngineSound.js';
import { SoundEffects } from './js/SoundEffects.js';
import { FlapMotion } from './js/FlapMotion.js';
import { Graphics } from './js/Graphics.js';
import { Multiplayer, TEAM_MAX } from './js/Multiplayer.js';
import { Chat } from './js/Chat.js';
import { RemotePlayers } from './js/RemotePlayers.js';
import { AirportNetwork } from './js/Airport.js';
import { PilotLighting } from './js/RunwayLights.js';
import { skyAt, nightDate } from './js/Ephemeris.js';
import { GroundLights, provenceLightPlan } from './js/GroundLights.js';
import { Carrier, CARRIERS } from './js/Carrier.js';
import { City } from './js/City.js';
import { lfmaAirportConfig, loadProvence, COVER_LOOK, EXTENT as PROVENCE_EXTENT, MARGIN as PROVENCE_MARGIN, ELEVATION as LFMA_ELEVATION, worldOf, LANDMARKS } from './js/Provence.js';
import { Roads } from './js/Roads.js';
import { NightSky } from './js/NightSky.js';
import { Storm } from './js/Storm.js';
import { Cockpit } from './js/Cockpit.js';
import { Systems } from './js/Systems.js';
import { Failures, lessonEngineFailure } from './js/Failures.js';
import { FailureReactions, observe as observeReactions } from './js/FailureReactions.js';
import { Gyros } from './js/Gyros.js';
import { InstrumentReadings, autopilotSensorValues, trueSensorValues, lessonReadings } from './js/InstrumentReadings.js';
import { CrashEffect } from './js/CrashEffect.js';
import { ControlSurfaces, Gear } from './js/ControlSurfaces.js';
import { Settings, PRESETS } from './js/Settings.js';
import { pickPreset } from './js/QualityAuto.js';
import { transmittance, cloudBase, cloudThickness } from './js/CloudField.js';
import { rasterizeClouds } from './js/CloudMap.js';
import { AircraftLights, beaconOn } from './js/AircraftLights.js';
import { Radio } from './js/Radio.js';
import { ATC, METARS } from './js/ATC.js';
import { isa, isaTemperature, pressureAltitude } from './js/Atmosphere.js';
import { r44SpeedLimits, r44Autorotating } from './js/R44Limits.js';
import { shearFactor, thermalAt } from './js/Turbulence.js';
import { parseMetar, metarToWeather, pickMetar, METAR_URL } from './js/Metar.js';
import { KAP140 } from './js/KAP140.js';
import { NavAudio } from './js/NavAudio.js';
import { adfBearing } from './js/Avionics.js';
import { FlightRecorder } from './js/FlightRecorder.js';
import { FlightStore } from './js/FlightStore.js';
import { review as reviewFlight } from './js/FlightReview.js';
import { Wind } from './js/Wind.js';
import { RadioVoices } from './js/RadioVoices.js';
import { Initiation } from './js/Initiation.js';
import { WeightBalance, WB_GALLON, computeLoad } from './js/WeightBalance.js';
import { R44WeightBalancePage } from './js/R44WeightBalancePage.js';
import { r44ModelLoad } from './js/R44WeightBalance.js';
import { Scenery } from './js/Scenery.js';
import { Avionics } from './js/Avionics.js';
import { isTablet, isPhone, isStandalone, isIOS, memoryLimited, memoryLimitedPhone } from './js/Device.js';
import { track, progress, summary as loadingSummary, setLoadingJournal } from './js/Loading.js';
import { Journal, describe } from './js/Journal.js';
import { armContextLossTimer } from './js/ContextLoss.js';
import { LoadMark } from './js/LoadMark.js';
import { inventoryMB, formatInventory } from './js/MemoryInventory.js';
import { releasedTextures, enableEagerUpload, keepForRestore, restoreReleased, capTextureSize } from './js/CanvasMemory.js';
import { frameBudget } from './js/FrameBudget.js';
import { offFrameWork } from './js/OffFrameWork.js';
// Tablette : marque sur la page (bande de la barre d'état d'iOS en plein écran, voir css/)
document.documentElement.classList.toggle('tablette', isTablet());
document.documentElement.classList.toggle('telephone', isPhone());   // (téléphone : interface tactile compacte)
// iPhone / iPad : canvas dessinés une fois envoyés à la carte graphique dès que possible, puis rendus (CanvasMemory)
// Ailleurs : chacune sait se redessiner après une perte du contexte WebGL, le vol continue (voir restoreContext)
if (memoryLimited()) enableEagerUpload();
else keepForRestore();
// Tablette : ni zoom de la page, ni sélection de texte. Safari (iPad) ignore « user-scalable=no » du viewport : deux
// touchers rapides sur un bouton zoomaient la page, et un doigt posé un peu longtemps (freins, manche, gaz) sélectionnait
// le texte voisin (loupe, poignées bleues, menu Copier). En plus des règles de css/ (touch-action, user-select) :
// - pincement à deux doigts : les « gesture » de Safari sont annulés (le zoom de la caméra, lui, lit les pointeurs) ;
// - double toucher : le 2e toucher rapide est annulé (sinon zoom) et son clic rejoué à la main, pour que deux touchers
//   rapides sur un bouton (volets, trim…) comptent bien deux fois ;
// - appui long : ni menu contextuel, ni sélection. Les cases de saisie (immatriculation, transpondeur…) restent normales.
if (isTablet()) {
    const textField = (target) => target instanceof Element
        && Boolean(target.closest('input:not([type="range"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]), textarea, select, [contenteditable="true"]'));
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
        document.addEventListener(type, (event) => event.preventDefault(), { passive: false });
    }
    let lastTapEnd = 0, tapStart = null;
    document.addEventListener('touchstart', (event) => {
        tapStart = event.touches.length === 1 ? { target: event.target, x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
    }, { passive: true, capture: true });
    document.addEventListener('touchend', (event) => {
        const now = performance.now();
        const quick = now - lastTapEnd < 400;
        lastTapEnd = now;
        if (!quick || event.touches.length > 0 || textField(event.target)) return;
        event.preventDefault();   // pas de zoom au double toucher
        // Toucher sur place (pas un glissé) : le clic que Safari n'enverra plus est rejoué
        const touch = event.changedTouches[0];
        if (tapStart && touch && tapStart.target === event.target
            && Math.hypot(touch.clientX - tapStart.x, touch.clientY - tapStart.y) < 12) {
            const clickable = event.target instanceof Element ? event.target.closest('button, a, label, summary, [role="button"], input, select') : null;
            clickable?.click();
        }
    }, { passive: false, capture: true });
    document.addEventListener('contextmenu', (event) => { if (!textField(event.target)) event.preventDefault(); });
    document.addEventListener('selectstart', (event) => { if (!textField(event.target)) event.preventDefault(); });
}
import { BankAngleWarning, alarmBank } from './js/BankAngleWarning.js';
import { TerrainWarning } from './js/TerrainWarning.js';
import { loadAircraft, loadCabinParts, buildCabinShell, setRegistration, setDaylight, paintingDone, GROUND_Y, CABIN_ORIGIN, AIRCRAFT_SCALE } from './js/C172Model.js';
import { LIVERIES, DEFAULT_LIVERY, isLivery, paintAircraft } from './js/Liveries.js';
import { CESSNA_172 } from './js/Cessna172.js';
import { F15 } from './js/F15.js';
import { JetSystems, JET_MIL } from './js/JetSystems.js';
import { loadF15, cloneF15, paintF15, animateF15, inletSchedule, moveInlets, INLET_MAX, F15_LIVERIES, F15_DEFAULT_LIVERY, isF15Livery, F15_LIGHT_LAYOUT, F15_WHEEL_BOTTOM } from './js/F15Model.js';
import { F15Cockpit } from './js/F15Cockpit.js';
import { JetSound } from './js/JetSound.js';
import { VERSION } from './js/Version.js';
import { pageVersion, judgeVersionMix, showVersionMix, MIX_RELOAD_DELAY } from './js/VersionMix.js';
import { seededRandom } from './js/Random.js';
import { Weapons } from './js/Weapons.js';
import { Damage, SmokeTrail } from './js/Damage.js';
import { WeaponHud } from './js/WeaponHud.js';
import { markOverlay, unmarkOverlay, isOverlay } from './js/Overlay.js';
import { freezeRoot, freezeStatic, skipWhenHiddenInGuard, installMatrixGuard } from './js/StaticMatrices.js';
import { readHelp, helpVisible, toggleHelp, HELP_KEY } from './js/WeaponHelp.js';
import { captureDiagnostic, diagnosticRunning } from './js/Diagnostic.js';
import { AnomalyMonitor } from './js/AnomalyMonitor.js';
import { F15Warnings } from './js/F15Warnings.js';
import { buildF15Stores } from './js/F15Stores.js';
import { HeliModel } from './js/HeliModel.js';
import { RigidBodyModel } from './js/RigidBodyModel.js';
import { R44Systems } from './js/R44Systems.js';
import { R44Sound } from './js/R44Sound.js';
import { GameState } from './js/GameState.js';
import { R44Cockpit, cloneR44, paintR44, R44_LIVERIES, R44_DEFAULT_LIVERY, isR44Livery, R44_LIGHT_LAYOUT, R44_SKID_HEIGHT } from './js/R44Model.js';
import { installDiagnostic } from './js/sim/Diagnostic.js';
import { installCombat } from './js/sim/Combat.js';
import { installWardog } from './js/sim/Wardog.js';
import { installTouchPanels } from './js/sim/TouchPanels.js';
import { installLogbook } from './js/sim/Logbook.js';
import { installChecklist } from './js/sim/ChecklistUi.js';
import { installAtcWindow } from './js/sim/AtcWindow.js';
import { installMainMenu } from './js/sim/MainMenu.js';
import { installSpawnChoice } from './js/sim/SpawnChoice.js';
import { installCarrierOps } from './js/sim/Carrier.js';
import { installNavRadios } from './js/sim/NavRadios.js';
import { installCabinPointer } from './js/sim/CabinPointer.js';
import { installTestApi } from './js/sim/TestApi.js';
import { installFreezeRecorder } from './js/sim/FreezeRecorder.js';
import { installPlaneCollisions } from './js/sim/PlaneCollisions.js';
import { installTouchUi } from './js/sim/TouchUi.js';
import { installWarmup } from './js/sim/Warmup.js';
import { installPilotKeys } from './js/sim/PilotKeys.js';
import { installFreezeWatch } from './js/sim/FreezeWatch.js';
import { installPeripherals } from './js/sim/Peripherals.js';
import { installFailuresUi } from './js/sim/FailuresUi.js';
import { installHudState } from './js/sim/HudState.js';
import { installLessons } from './js/sim/Lessons.js';
import { installSettingsUi } from './js/sim/SettingsUi.js';
import { installCamera } from './js/sim/Camera.js';
import { installCameraControls } from './js/sim/CameraControls.js';
import { installWorldLoading } from './js/sim/WorldLoading.js';

// S : variables du fichier lues par les modules de simulator.js (tools/extraire-module.mjs) : début
const S = {
    get _euler() { return views._euler; },
    get _headQuaternion() { return views._headQuaternion; },
    get _lookAt() { return views._lookAt; },
    get _offset() { return views._offset; },
    get _xAxis() { return views._xAxis; },
    get _yAxis() { return views._yAxis; },
    get $() { return $; },
    get aircraft() { return aircraft; },
    get AIRCRAFT_PROFILES() { return AIRCRAFT_PROFILES; },
    get aircraftLights() { return aircraftLights; },
    get aircraftLoop() { return aircraftLoop; },
    get aircraftModel() { return aircraftModel; },
    get aircraftType() { return aircraftType; },
    get airport() { return airport; },
    get airportPanel() { return spawnUi.airportPanel; },
    get altimeterIndicated() { return hudState.altimeterIndicated; },
    get anomalies() { return anomalies; },
    get applyDecorDensity() { return applyDecorDensity; },
    get applyLights() { return applyLights; },
    get applyLoad() { return applyLoad; },
    get applyR44Load() { return applyR44Load; },
    get applyRealMetar() { return applyRealMetar; },
    get atc() { return atc; },
    get atcWindow() { return atcWindow; },
    get ATMOSPHERE_EFFECTS() { return ATMOSPHERE_EFFECTS; },
    get atmosphereEffects() { return atmosphereEffects; }, set atmosphereEffects(v) { atmosphereEffects = v; },
    get autopilotSensors() { return autopilotSensors; },
    get avionics() { return avionics; },
    get CABIN_SCALE() { return CABIN_SCALE; },
    get cabinPointer() { return cabinPointer; },
    get cabinView() { return views.cabinView; },
    get CAM_FOV() { return CAM_FOV; },
    get camera() { return camera; },
    get cameraRig() { return cameraRig; },
    get cancelCrashReturn() { return cancelCrashReturn; },
    get carrier() { return carrier; },
    get carrierRules() { return carrierRules; },
    get cessnaSystems() { return cessnaSystems; },
    get CHASE_DISTANCE() { return CHASE_DISTANCE; },
    get CHASE_PITCH() { return CHASE_PITCH; },
    get CHASE_STIFFNESS() { return CHASE_STIFFNESS; },
    get CHASE_TARGET() { return CHASE_TARGET; },
    get chaseForward() { return views.chaseForward; },
    get chaseHeading() { return views.chaseHeading; }, set chaseHeading(v) { views.chaseHeading = v; },
    get chaseView() { return chaseView; }, set chaseView(v) { chaseView = v; },
    get chat() { return chat; },
    get city() { return city; },
    get clock() { return clock; },
    get closeMainMenu() { return mainMenuUi.closeMainMenu; },
    get closeMenus() { return closeMenus; },
    get closeSpawnDialog() { return spawnUi.closeSpawnDialog; },
    get cloudLayer() { return cloudLayer; },
    get clouds() { return clouds; },
    get cockpit() { return cockpit; },
    get COCKPIT_FOV() { return COCKPIT_FOV; },
    get COCKPIT_POSITION() { return COCKPIT_POSITION; },
    get COCKPIT_TILT() { return COCKPIT_TILT; },
    get combat() { return combat; },
    get contextEvents() { return contextEvents; },
    get contextPanelTexts() { return contextPanelTexts; }, set contextPanelTexts(v) { contextPanelTexts = v; },
    get contextRestoreFails() { return contextRestoreFails; }, set contextRestoreFails(v) { contextRestoreFails = v; },
    get controlAt() { return cabinPointer.controlAt; },
    get controls() { return controls; },
    get crashBanner() { return crashBanner; },
    get crashCamera() { return views.crashCamera; },
    get crashEffect() { return crashEffect; },
    get crashTimer() { return crashTimer; },
    get createMap() { return createMap; }, set createMap(v) { createMap = v; },
    get createRules() { return createRules; }, set createRules(v) { createRules = v; },
    get currentLoad() { return currentLoad; },
    get currentR44Load() { return currentR44Load; },
    get currentMemory() { return freezes.currentMemory; },
    get currentSpawn() { return spawnUi.currentSpawn; },
    get damage() { return damage; },
    get decorDensity() { return decorDensity; }, set decorDensity(v) { decorDensity = v; },
    get decorShadowCenter() { return decorShadowCenter; },
    get decorStyle() { return decorStyle; }, set decorStyle(v) { decorStyle = v; },
    get DETAIL_DISTANCE() { return DETAIL_DISTANCE; },
    get detailedObjects() { return detailedObjects; },
    get diagnostic() { return diagnostic; },
    get drag() { return views.drag; }, set drag(v) { views.drag = v; },
    get dragDistance() { return views.dragDistance; },
    get enterGame() { return worldLoading.enterGame; },
    get f15Warnings() { return f15Warnings; },
    get failures() { return failures; },
    get failureReactions() { return failureReactions; },
    get failuresUi() { return failuresUi; },
    get flapsButton() { return flapsButton; },
    get flashScore() { return teams.flashScore; },
    get flightClock() { return flightClock; }, set flightClock(v) { flightClock = v; },
    get flightHud() { return hudState.flightHud; },
    get flightStore() { return flightStore; },
    get freezeLog() { return freezes.freezeLog; },
    get freezes() { return freezes; },
    get fullscreenElement() { return fullscreenElement; },
    get game() { return game; },
    get gamepadProfiles() { return peripherals.gamepadProfiles; },
    get gamepads() { return peripherals.gamepads; },
    get gamePhase() { return freezes.gamePhase; },
    get gloveboxOpen() { return gloveboxOpen; }, set gloveboxOpen(v) { gloveboxOpen = v; },
    get gpuName() { return gpuName; },
    get graphics() { return graphics; },
    get guard() { return freezes.guard; },
    get gyros() { return gyros; },
    get head() { return views.head; },
    get headTarget() { return views.headTarget; }, set headTarget(v) { views.headTarget = v; },
    get heliCockpit() { return heliCockpit; },
    get heliCommand() { return pilotKeys.heliCommand; },
    get heliModel() { return heliModel; },
    get heliSpeedLimits() { return heliSpeedLimits; },
    get heliSystems() { return heliSystems; },
    get holdUncompiled() { return warmup.holdUncompiled; },
    get hudState() { return hudState; },
    get ils() { return nav.ils; },
    get ilsByKhz() { return nav.ilsByKhz; },
    get initiation() { return initiation; },
    get instrumentReadings() { return instrumentReadings; },
    get isEnemy() { return teams.isEnemy; },
    get isTypingTarget() { return mainMenuUi.isTypingTarget; },
    get jetCanopy() { return jetCanopy; }, set jetCanopy(v) { jetCanopy = v; },
    get jetCockpit() { return jetCockpit; },
    get jetCommand() { return jetCommand; },
    get jetModel() { return jetModel; },
    get jetSystems() { return jetSystems; },
    get journal() { return journal; },
    get journalReloading() { return journalReloading; }, set journalReloading(v) { journalReloading = v; },
    get kap() { return kap; },
    get landingLight() { return landingLight; },
    get layoutTouchOverlays() { return touchPanels.layoutTouchOverlays; },
    get leaveHangar() { return spawnUi.leaveHangar; },
    get lessonFailure() { return lessonFailure; },
    get lessonProgress() { return lessons.lessonProgress; },
    get lessonRealistic() { return lessonRealistic; }, set lessonRealistic(v) { lessonRealistic = v; },
    get LEVERS() { return views.LEVERS; },
    get loadingScreen() { return worldLoading.loadingScreen; },
    get logbook() { return logbook; },
    get checklist() { return checklist; },
    get loopErrors() { return freezes.loopErrors; },
    get mainMenu() { return spawnUi.mainMenu; },
    get mainMenuUi() { return mainMenuUi; },
    get MAP() { return MAP; },
    get MAP_LABELS() { return MAP_LABELS; },
    get mapAddress() { return mapAddress; },
    get mapPanel() { return mainMenuUi.mapPanel; },
    get mapPreviewCovers() { return mapPreviewCovers; }, set mapPreviewCovers(v) { mapPreviewCovers = v; },
    get mapView() { return mainMenuUi.mapView; },
    get markerLamps() { return markerLamps; },
    get markHeavyLoad() { return markHeavyLoad; },
    get markSpawnView() { return cameraRig.markSpawnView; },
    get MENU_COVER_FRAMES() { return MENU_COVER_FRAMES; },
    get MENU_COVER_GAP() { return MENU_COVER_GAP; },
    get MENU_COVER_STEADY() { return MENU_COVER_STEADY; },
    get MENU_SEEN_KEY() { return MENU_SEEN_KEY; },
    get menuContent() { return menuContent; },
    get menuCover() { return menuCover; },
    get menus() { return menus; },
    get multiDialog() { return multiDialog; },
    get multiJoueurs() { return multiJoueurs; },
    get multiplayer() { return multiplayer; },
    get multiResume() { return multiResume; },
    get nav() { return nav; },
    get navAudio() { return navAudio; },
    get newWind() { return newWind; },
    get nextWarmCheck() { return nextWarmCheck; }, set nextWarmCheck(v) { nextWarmCheck = v; },
    get nightLightsState() { return worldLoading.nightLightsState; },
    get nightLightsInBackground() { return worldLoading.nightLightsInBackground; },
    get nightLightsPending() { return worldLoading.nightLightsPending; },
    get nightSky() { return nightSky; },
    get cityLights() { return cityLights; },
    get currentSky() { return currentSky; },
    get setSkyDate() { return setSkyDate; },
    get onCatapult() { return carrier.onCatapult; },
    get openAirportChoice() { return spawnUi.openAirportChoice; },
    get openDevices() { return peripherals.openDevices; },
    get openInitiation() { return lessons.openInitiation; },
    get openMainMenu() { return spawnUi.openMainMenu; },
    get openMultiDialog() { return openMultiDialog; },
    get openSettings() { return settingsUi.openSettings; },
    get lowerPresetAuto() { return settingsUi.lowerPreset; },
    get openTeamHangar() { return openTeamHangar; },
    get orbit() { return views.orbit; },
    get paintingDone() { return paintingDone; },
    get ORBIT_SPEED() { return ORBIT_SPEED; },
    get ownSmoke() { return ownSmoke; },
    get pendingSnapshot() { return pendingSnapshot; }, set pendingSnapshot(v) { pendingSnapshot = v; },
    get perfPanel() { return perfPanel; },
    get pilotEyeWorld() { return pilotEyeWorld; },
    get pilotKeys() { return pilotKeys; },
    get pressMic() { return pressMic; },
    get pclFor() { return pclFor; },
    get planeCollisions() { return planeCollisions; },
    get planeModel() { return planeModel; },
    get POINTS_PER_KILL() { return teams.POINTS_PER_KILL; },
    get PROVENCE() { return PROVENCE; },
    get provenceGround() { return provenceGround; },
    get provenceReady() { return provenceReady; },
    get r44Sound() { return r44Sound; },
    get radio() { return radio; },
    get radioSync() { return radioSync; },
    get radioVoices() { return radioVoices; },
    get realisticModel() { return realisticModel; },
    get recenterCamera() { return views.recenterCamera; },
    get recorder() { return recorder; },
    get recoverFromFreeze() { return freezeWatch.recoverFromFreeze; },
    get remotePlayers() { return remotePlayers; },
    get renderer() { return renderer; },
    get replay() { return replay; }, set replay(v) { replay = v; },
    get replayEngines() { return replayEngines; },
    get replayRegime() { return replayRegime; },
    get roads() { return roads; },
    get rudderPads() { return settingsUi.rudderPads; }, set rudderPads(v) { settingsUi.rudderPads = v; },
    get saveWeaponHelp() { return saveWeaponHelp; },
    get scene() { return scene; },
    get sceneObjects() { return sceneObjects; }, set sceneObjects(v) { sceneObjects = v; },
    get scenery() { return scenery; },
    get SEA() { return SEA; },
    get setAircraftType() { return setAircraftType; },
    get prepareAircraft() { return prepareCurrentAircraft; },
    get setCabinViewPreset() { return views.setCabinViewPreset; },
    get setHidden() { return setHidden; },
    get setMenuBar() { return spawnUi.setMenuBar; },
    get setSpawnView() { return cameraRig.setSpawnView; },
    get setText() { return setText; },
    get settings() { return settings; },
    get setWeather() { return setWeather; },
    get shaderWarmup() { return shaderWarmup; }, set shaderWarmup(v) { shaderWarmup = v; },
    get shake() { return views.shake; }, set shake(v) { views.shake = v; },
    get showFullscreenGuideOnce() { return showFullscreenGuideOnce; },
    get showViewLabel() { return views.showViewLabel; },
    get sightTransmittance() { return sightTransmittance; },
    get simClock() { return simClock; },
    get simTimeScale() { return simTimeScale; }, set simTimeScale(v) { simTimeScale = v; },
    get simulatorElement() { return simulatorElement; },
    get soloCarrierRules() { return soloCarrierRules; }, set soloCarrierRules(v) { soloCarrierRules = v; },
    get sounds() { return sounds; },
    get jetSound() { return jetSound; },
    get SPAWN_VIEWS() { return cameraRig.SPAWN_VIEWS; },
    get spawnAt() { return spawnUi.spawnAt; },
    get spawnCam() { return cameraRig.spawnCam; },
    get spawnCount() { return planeCollisions.spawnCount; },
    get spawnDialog() { return spawnUi.spawnDialog; },
    get spawnUi() { return spawnUi; },
    get spawnViewState() { return cameraRig.spawnViewState; },
    get startExplosion() { return mainMenuUi.startExplosion; },
    get startFailures() { return startFailures; },
    get sunLight() { return sunLight; },
    get syncPlaneModel() { return syncPlaneModel; },
    get systems() { return systems; },
    get tabletPanels() { return touchUi.tabletPanels; },
    get taxiLight() { return taxiLight; },
    get teams() { return teams; },
    get terrain() { return terrain; },
    get TEST_MODE() { return TEST_MODE; },
    get textureSpread() { return textureSpread; },
    get thermalsEnabled() { return thermalsEnabled; }, set thermalsEnabled(v) { thermalsEnabled = v; },
    get toggleFullscreen() { return toggleFullscreen; },
    get toggleGear() { return toggleGear; },
    get toggleMap() { return mainMenuUi.toggleMap; },
    get toggleSpeedbrake() { return toggleSpeedbrake; },
    get toggleView() { return views.toggleView; },
    get exterior() { return views.exterior; },
    get setExteriorCamera() { return views.setExteriorCamera; },
    get stepExteriorCamera() { return views.stepExteriorCamera; },
    get touchControls() { return touchUi.touchControls; },
    get touchPanels() { return touchPanels; },
    get updateAutoRudder() { return settingsUi.updateAutoRudder; },
    get updateCamera() { return cameraRig.updateCamera; },
    get updateCreateChoice() { return updateCreateChoice; },
    get updateFog() { return updateFog; },
    get updateView() { return updateView; },
    get updateViewReach() { return updateViewReach; },
    get view() { return view; },
    get VIEW_ORDER() { return views.VIEW_ORDER; },
    get viewButton() { return viewButton; },
    get viewDistance() { return viewDistance; }, set viewDistance(v) { viewDistance = v; },
    get wardog() { return teams.wardog; },
    get warmCheckUntil() { return warmCheckUntil; }, set warmCheckUntil(v) { warmCheckUntil = v; },
    get warmLog() { return warmup.warmLog; },
    get warmup() { return warmup; },
    get watchNewShaders() { return watchNewShaders; },
    get weaponHelp() { return weaponHelp; },
    get weaponHelpSpawn() { return weaponHelpSpawn; }, set weaponHelpSpawn(v) { weaponHelpSpawn = v; },
    get weaponHud() { return weaponHud; },
    get weapons() { return weapons; },
    get weather() { return weather; },
    get weatherName() { return weatherName; },
    get WEATHERS() { return WEATHERS; },
    get WHEEL_HEIGHT() { return WHEEL_HEIGHT; },
    get wind() { return wind; },
};
// S : fin

// Mode test (?test=1) : tests automatiques (tests/e2e, Playwright) et essais reproductibles. Sans réseau ni hasard :
// multijoueur coupé (aucune connexion aux relais), arbres EZ-Tree du CDN non chargés, voix radio de l'ordinateur (pas
// de modèles à télécharger), musique du mode troll coupée, service worker non enregistré, graines fixes (vent, rafales,
// aile qui tombe au décrochage), qualité « Bas » sans toucher aux réglages enregistrés ; état du vol et commandes
// exposés dans window.__sim (voir CLAUDE.md)
const TEST_MODE = new URLSearchParams(location.search).get('test') === '1';
// Toujours la dernière version publiée, malgré le cache de 10 min de GitHub Pages (voir sw.js)
// (?v= : version du jeu, lue par sw.js : copies de asset/ revérifiées une fois après chaque mise à jour)
// (mode test : pas de service worker, sauf ?sw=1 : test du chargement robuste, cache plein)
if ('serviceWorker' in navigator && (!TEST_MODE || new URLSearchParams(location.search).get('sw') === '1')) navigator.serviceWorker.register(`sw.js?v=${VERSION}`).catch((error) => console.warn(error));

const CAM_FOV = 60, COCKPIT_FOV = 62, CAM_NEAR = 0.1, CAM_FAR = 3000;
const COLOR_GROUND = 0x219313, COLOR_LIGHT = 0xfdfefe;
// Lumière renvoyée par le sol : vert-gris sourd (un vert pur teintait en vert le dessous des ailes et le ventre de l'avion)
const COLOR_GROUND_BOUNCE = 0x5d6450;
const WORLD_SIZE = 1000;      // zone de placement aléatoire des objets
const CRASH_RESET_DELAY = 5000; // retour au point de départ après un crash (ms)

// Avions : Cessna 172P (C172Model.js, asset/c172p.glb) ou F-15C Eagle (F15Model.js, asset/f15/), choisi au hangar
// (voir setAircraftType). Ce qui dépend de l'avion : fiche AIRCRAFT_PROFILES ; valeurs de l'avion piloté ci-dessous
const AIRCRAFT_PROFILES = {
    c172: {
        label: 'Cessna 172', atcType: 'Cessna 172',
        wheelHeight: -GROUND_Y,                                          // origine de l'avion au-dessus du sol, roues posées
        cockpitPosition: CABIN_ORIGIN.clone().multiplyScalar(AIRCRAFT_SCALE),   // cabine (repère avion)
        cabinScale: AIRCRAFT_SCALE,                                      // cabine agrandie comme le modèle
        cockpitTilt: THREE.MathUtils.degToRad(-6),                       // regard à peine baissé : horizon dégagé au-dessus du capot
        chaseDistance: 15.4, chasePitch: Math.atan2(3.5, 15), chaseTarget: new THREE.Vector3(0, 1.5, -8),
    },
    f15: {
        label: 'F-15C Eagle', atcType: 'F-15',
        wheelHeight: -F15_WHEEL_BOTTOM,
        cockpitPosition: new THREE.Vector3(),                            // cockpit déjà à sa place dans le repère avion
        cabinScale: 1,
        cockpitTilt: THREE.MathUtils.degToRad(-9),                       // HUD au milieu, instruments en bas
        chaseDistance: 31, chasePitch: Math.atan2(5, 30), chaseTarget: new THREE.Vector3(0, 1.2, -16),
    },
    // Robinson R44 Raven II (R44Model.js, asset/r44/) : hélicoptère, place du pilote à droite
    r44: {
        label: 'Robinson R44', atcType: 'R44',
        wheelHeight: R44_SKID_HEIGHT,
        cockpitPosition: new THREE.Vector3(),
        cabinScale: 1,
        cockpitTilt: THREE.MathUtils.degToRad(-10),                      // tableau bas, sol visible par la bulle
        chaseDistance: 17, chasePitch: Math.atan2(3.5, 16), chaseTarget: new THREE.Vector3(0, 0.6, -3),
    },
};
let aircraftType = 'c172';
// Ce que chaque appareil ajoute à la boucle de simulation (lot 9 : à la place des branches sur aircraftType).
// (défini ici, avant tout appel pendant le chargement du module, applyLoad par exemple ; ses fonctions lisent l'état au
// moment de l'appel)
// beforeTick(dt) / afterTick(dt) : au pas fixe de la physique, avant / après le pas (afterTick aussi une fois par image
// sans physique : choix du départ, crash) ; frame(delta) : une fois par pas de simulation de l'image (simulateStep) ;
// engineRpm() : régime calculé par le modèle de vol, donné aux systèmes (null : les systèmes le calculent) ;
// recordedRpm() : régime enregistré au carnet de vols (sinon celui des systèmes) ; rotor() : régime du rotor (% ; R44) ;
// buffet() : vibrations avant le décrochage, 0 à 1 (cabine qui tremble) ; stallWarning : avertisseur, voyant et écran
// qui clignote au décrochage ; bankAlarm : alarme d'inclinaison ; navRadios : radios du tableau (radiobornes, NDB, KAP 140) ;
// weightBalance : masse et centrage (true : Cessna ; 'r44' : R44, lot 14, E7) ; pistonEngine : moteur à pistons des systèmes (panne des leçons, régime rejoué) ;
// mixtureLever : levier de mixture aux touches U / Y et à la manette ; carbHeat : réchauffe carburateur ; flaps (false :
// pas de volets) ; key(event) : touches propres à l'appareil ; pad({ edges, axes, lever, crashed }) : boutons et axes
// propres à l'appareil (manette, Gamepads.js) ; combat : appareil armé ; carrier : catapulte et brins d'arrêt (carte Mer) ;
// planeAircraft() : caractéristiques données au modèle de vol des avions (absent : R44) ; gearLights : phares sur le train
// avant, éteints train rentré ; airStartFloor : départ en vol jamais sous airStartSpeed ; skids : patins (ni frein de parc
// ni phare de roulage) ; reset() : après chaque remise au départ ; canopy : verrière (fermée sous les yeux au hangar) ;
// registrationTitle : bulle de l'immatriculation ; hangarView : caméra du hangar (rayon, hauteur, visée, champ) ;
// liveries : livrées (liste, validité, livrée par défaut, clé localStorage, peinture du modèle) ; body() : carrosserie
// compilée au préchauffage ; warnings : voyants et alarmes du F-15 (F15Warnings.js) ; sentThrottle() : gaz envoyés aux
// autres joueurs (sinon gaz × puissance) ; network() : état propre à l'appareil envoyé aux autres (champ jet) ; failures :
// clé du catalogue des pannes programmables de l'appareil (Failures.js, catalogFor ; absent : aucune panne proposée) ;
// speedLimits() : Vne du jour { power, engineOff, vne, autorotation } (KIAS, null : vol interdit ; R44, R44Limits.js),
// écrite au carnet de vols et jugée au débriefing
const AIRCRAFT_LOOP = {
    c172: { engineRpm: () => controls.model.rpm, buffet: () => controls.model.buffet ?? 0, stallWarning: true, mixtureLever: true, carbHeat: true,
        bankAlarm: true, navRadios: true, weightBalance: true, pistonEngine: true, planeAircraft: () => CESSNA_172, failures: 'c172',
        body: () => airframe,
        liveries: { list: LIVERIES, valid: isLivery, fallback: DEFAULT_LIVERY, key: 'livree',
            paint: (id) => { if (aircraftModel) paintAircraft(aircraftModel, id); } },
        // Porte-avions (Cessna, sans postcombustion) : gaz à 80 % (95 % en réaliste)
        carrier: { launchSpeed: () => carrier.LAUNCH_SPEED_C172, launchPower: (realistic) => controls.throttle >= (realistic ? 0.95 : 0.8),
            power: (realistic) => (realistic ? 'plein gaz (≥ 95 %)' : 'gaz à fond (≥ 80 %)'),
            arcadeLaunch: 'Arcade : la catapulte lance l\'avion dès 80 % de gaz', powerFirst: 'Catapulte : poussez d\'abord les gaz (≥ 95 %)',
            noseWheel: () => gear?.gear.spins[0] },
        hud: () => ({ carbHeat: systems.switches.carbHeat }) },
    f15: { afterTick: () => jetTick(), frame: (delta) => updateJet(delta), combat: true, planeAircraft: () => jetFlight,
        gearLights: true, airStartFloor: true, canopy: true, failures: 'f15',
        registrationTitle: 'Indicatif radio (le numéro peint est celui de la livrée)',
        // (hangar : 19,5 m de long, cercle de 13 m, plus haut, champ plus large)
        hangarView: { radius: 13, height: 4.5, target: 0.5, fov: 72 }, body: () => jetFrame, warnings: true,
        // (gaz envoyés aux autres : la manette, réacteurs en marche ; état du train, de l'aérofrein, de la verrière)
        sentThrottle: () => (systems.running ? controls.getThrottle() : 0),
        network: () => ({ gear: controls.model.gearPosition, speedbrake: controls.model.speedbrake, flaps: controls.getFlaps(), ab: jetSystems.afterburner, canopy: jetCanopy }),
        liveries: { list: F15_LIVERIES, valid: isF15Livery, fallback: F15_DEFAULT_LIVERY, key: 'livree-f15',
            paint: (id) => { if (jetModel) paintF15(jetModel, id); } },
        // Porte-avions : postcombustion allumée (manette au-delà du plein gaz sec, flammes visibles)
        carrier: { launchSpeed: () => carrier.LAUNCH_SPEED, launchPower: () => controls.throttle > JET_MIL && jetSystems.afterburner > 0.05,
            power: () => 'postcombustion', arcadeLaunch: 'Arcade : la catapulte lance l\'avion dès la postcombustion',
            powerFirst: 'Catapulte : allumez d\'abord la postcombustion', noseWheel: () => jetModel?.userData.parts.noseSpin },
        // F-15 : Y sort / rentre le train, U sort / rentre l'aérofrein (pas de mixture sur un réacteur)
        key: (event) => { if (event.code === 'KeyY') toggleGear(); if (event.code === 'KeyU') toggleSpeedbrake(); },
        pad: ({ edges, crashed }) => {
            if (edges.pressed.has('fire')) { peripherals.padFiring = true; combat.pullTrigger(true); }
            if (crashed) return;
            if (edges.pressed.has('weapon')) combat.switchWeapon();
            if (edges.pressed.has('flares')) combat.dropFlares();
            if (edges.pressed.has('gear')) jetCommand('gear');
            if (edges.pressed.has('speedbrake')) jetCommand('speedbrake');
        },
        recordedRpm: () => jetSystems.engines.reduce((a, e) => a + (e.n2 ?? 0), 0) / Math.max(1, jetSystems.engines.length),
        hud: () => ({ n2: jetSystems.engines.map((e) => e.n2), ab: jetSystems.afterburner }),
        cockpit: () => ({ jet: hudState.jetCockpitState() }) },
    r44: { beforeTick: (dt) => heliTick(dt), frame: (delta) => updateHeli(delta), flaps: false, key: (...a) => pilotKeys.heliKey(...a), skids: true, reset: () => spawnUi.heliReset(), body: () => heliFrame,
        // (pannes programmables : catalogue du R44, Failures.js ; buffet : commandes qui vibrent sous la panne hydraulique)
        failures: 'r44', buffet: () => heliModel.buffet ?? 0,
        // (masse, centrage et inertie du chargement, suivis au carburant : updateLoad ; lot 14, E7)
        weightBalance: 'r44',
        liveries: { list: R44_LIVERIES, valid: isR44Livery, fallback: R44_DEFAULT_LIVERY, key: 'livree-r44',
            paint: (id) => { if (heliCockpit.ready) paintR44(heliCockpit.model, id); } },
        // (poignée des gaz ; bouton du régulateur, comme la touche G : lot 14, E9)
        pad: ({ edges, axes, lever, crashed }) => {
            if (game.choosingSpawn) return;
            lever('grip', axes.grip, (v) => heliSystems.setGrip(v));
            if (!crashed && edges.pressed.has('governor')) pilotKeys.heliCommand('governor');
        },
        recordedRpm: () => heliModel.rotorPercent ?? 0, rotor: () => heliModel.rotorPercent ?? null,
        // (Vne du jour : badin du HUD, carnet de vols ; lot 14, E4)
        speedLimits: () => heliSpeedLimits(),
        // (pas collectif, 0 en bas -> 1 en haut, et son angle de pale en degrés, à la place des volets et du trim ; repères
        // de la bande de vitesse : Vne du jour, Vne moteur coupé quand le moteur n'entraîne plus le rotor)
        hud: () => {
            const v = heliSpeedLimits();
            return { collective: heliModel.throttle, collectivePitch: THREE.MathUtils.radToDeg(heliModel.collective),
                speedMarks: { vne: v.power, vneOff: v.autorotation ? v.engineOff : null, limit: v.vne, forbidden: v.vne === null } };
        },
        cockpit: () => ({ heli: hudState.heliCockpitState() }) },
};
const aircraftLoop = () => AIRCRAFT_LOOP[aircraftType] ?? {};
let WHEEL_HEIGHT = AIRCRAFT_PROFILES.c172.wheelHeight;
let COCKPIT_POSITION = AIRCRAFT_PROFILES.c172.cockpitPosition.clone();
let CABIN_SCALE = AIRCRAFT_PROFILES.c172.cabinScale;
let COCKPIT_TILT = AIRCRAFT_PROFILES.c172.cockpitTilt;
let CHASE_DISTANCE = AIRCRAFT_PROFILES.c172.chaseDistance;   // caméra extérieure : distance à l'avion
let CHASE_PITCH = AIRCRAFT_PROFILES.c172.chasePitch;         // … et hauteur (angle au-dessus de l'avion)
const CHASE_TARGET = AIRCRAFT_PROFILES.c172.chaseTarget.clone();   // point visé, devant l'avion
const CHASE_STIFFNESS = 4;                                  // rapidité avec laquelle la caméra suit
const ORBIT_SPEED = 0.006;                                  // rotation de la caméra à la souris (rad/pixel)

// Correspondance codeType (data/type objet.csv) -> fichier dans asset/
const ASSETS = {
    TREE:     'asset/tree_default',
    TREE_F:   'asset/tree_default_fall',
    FLOWER_Y: 'asset/flower_yellowB',
    FLOWER_P: 'asset/flower_purpleA',
    TENT:     'asset/tent_detailedOpen',
    ROCK:     'asset/rock_largeA',
    KART:     'asset/KarTech',
    PLANE:    'asset/carpeXL',
    BIMOTEUR: 'asset/bimoteur',   // bimoteur DRAVION (Tinkercad), garé sur le parking de l'aéroport
};
const SOFT_OBJECTS = new Set(['FLOWER_Y', 'FLOWER_P']); // on passe au travers sans crash
// Modèles très détaillés (le kart : plus de 100 000 faces) : dessinés seulement de près
const DETAILED_OBJECTS = new Set(['KART', 'PLANE']);
const DETAIL_DISTANCE = 600;
const detailedObjects = [];
const DEFAULT_SCALE = [10, 20, 10];

// Ambiances du panneau Météo
// night : 0 -> 1 (feux de l'aéroport et de l'avion, éclairage de la cabine) ; stars : ciel étoilé
// rain : 0 -> 1 ; lightning : éclairs et tonnerre ; wind : 0 -> 1 (manche à air)
// visibility : visibilité météo (m, Koschmieder : contraste résiduel de 2 %), celle de la perspective aérienne et du jeu
// (gameVisibility) ; sans elle (brouillard, tempête), celle du brouillard de la scène. fogFar ne règle plus que le
// brouillard linéaire du niveau « Ciel et atmosphère » coupé. atmosphere.mie : aérosols du ciel physique (turbidité
// de SkyAtmosphere.js ; 10 : épaisseur optique 0,05 d'un jour clair réel, contre 0,01 à 1,8 : horizon 6 à 8 fois le
// zénith, au lieu de 2,5 à 3 pour le ciel clair CIE)
const WEATHERS = {
    jour:       { label: 'Jour',       sky: 0x5dade2, fogNear: 400, fogFar: 2400, hemi: 1.2, sun: 2.0, turbulence: 0,
                  night: 0, wind: 0.35, visibility: 18000,
                  // rayleigh bas : ciel bien bleu (avec ce shader, plus de diffusion Rayleigh blanchit le ciel) ; brume bleutée assortie
                  atmosphere: { elevation: 40, azimuth: 150, turbidity: 1.8, mie: 10, rayleigh: 1, fog: 0x86acd8 },
                  clouds: { coverage: 0.45, light: 0xffffff, dark: 0x8f9bb0 } },
    // Journée chaude (35 °C, lot 3) : air moins dense, décollages plus longs ; ciel clair et brume de chaleur
    chaud:      { label: 'Chaud (35 °C)', sky: 0x6fb3dd, fogNear: 400, fogFar: 2000, hemi: 1.3, sun: 2.3, turbulence: 0,
                  night: 0, wind: 0.3, visibility: 12000,
                  atmosphere: { elevation: 55, azimuth: 180, turbidity: 3, mie: 15, rayleigh: 1, fog: 0x9db8d6 },
                  clouds: { coverage: 0.1, light: 0xffffff, dark: 0x9aa6ba } },
    // Ciel couvert : ciel gris uniforme (pas de ciel bleu), soleil voilé, tous les nuages aux dessous gris, un peu de vent
    nuageux:    { label: 'Nuageux',    sky: 0x9ba5ae, fogNear: 220, fogFar: 1500, hemi: 1.15, sun: 0.7, turbulence: 0.35,
                  night: 0, wind: 0.55, visibility: 8000,
                  clouds: { coverage: 1, light: 0xdfe3e7, dark: 0x5f6873, opacity: 1, brightness: 1.4 },
                  // Plafond continu (stratus) vers 1 000 ft, quelques trouées
                  overcast: { base: 320, top: 390, coverage: 0.86, scale: 900 } },
    nuit:      { label: 'Nuit',       sky: 0x0b1a2e, fogNear: 300, fogFar: 1600, hemi: 0.18, sun: 0.35, turbulence: 0,
                  night: 1, stars: 1, wind: 0.2, visibility: 10000, sunColor: 0x9fb4e8, moon: { elevation: 35, azimuth: 220 },
                  clouds: { coverage: 0.15, light: 0x2c3650, dark: 0x0e1422, opacity: 0.6, brightness: 1 } },
    brouillard: { label: 'Brouillard', sky: 0xbfc9ca, fogNear: 10,  fogFar: 220,  hemi: 1.0, sun: 0.6, turbulence: 0.2,
                  night: 0.2, wind: 0.1,
                  clouds: { coverage: 0.8, light: 0xe5e8e8, dark: 0xaab7b8 } },
    tempete:    { label: 'Tempête',    sky: 0x3b4444, fogNear: 40,  fogFar: 450,  hemi: 0.4, sun: 0.2, turbulence: 1,
                  night: 0.5, wind: 1, rain: 1, lightning: true,
                  clouds: { coverage: 1, light: 0x7f8c8d, dark: 0x2c3e50, opacity: 1, brightness: 1.2 },
                  overcast: { base: 240, top: 330, coverage: 0.95, scale: 700 } },
    // Météo réelle : METAR de LFMA (Aix-les-Milles), sinon de LFML (Marseille-Provence), chargé au clic (loadRealWeather)
    reel:       { label: 'Météo réelle (LFMA)' },
};
const WEATHER_BASE = structuredClone(WEATHERS.jour);   // ambiance de départ d'une météo réelle (jour, ciel retouché)

const view = document.getElementById('ecran');
const camera = new THREE.PerspectiveCamera(CAM_FOV, view.clientWidth / view.clientHeight, CAM_NEAR, CAM_FAR);

const scene = new THREE.Scene();
// Scène jamais déplacée : plus de recalcul forcé de toutes les matrices à chaque image (js/StaticMatrices.js) ; mode
// test : un passage sur 120 comparé à une mise à jour complète (écart : console.error, window.__sim.matrixGuard)
freezeRoot(scene);
if (TEST_MODE) installMatrixGuard(scene);
let shaderWarmup = null, sceneObjects = -1, warmCheckUntil = 0, nextWarmCheck = 0;   // voir checkNewShaders
// Shaders surveillés pendant les secondes qui viennent (voir checkNewShaders, js/sim/Warmup.js) ; ici, hissée : appelée
// pendant l'installation des réglages, avant celle de Warmup
function watchNewShaders(seconds = 30) {
    warmCheckUntil = Math.max(warmCheckUntil, performance.now() + seconds * 1000);
}
// Pas d'anticrénelage sur le canvas : il est fait dans les textures du post-traitement (Graphics.js). Le canvas ne
// reçoit qu'une copie de l'image finale ; l'anticréneler calculait 4 échantillons par pixel pour rien (coûteux en plein écran).
// Pas de tampon de profondeur non plus (11/12/2026) : seule la passe finale (FinalPass, un quad plein écran) dessine dans
// le canvas ; la scène, les passes et les rendus hors composeur (ciel, imposteurs, préchauffage, relevés du mode test)
// visent tous une cible de rendu. Ce tampon jamais lu était alloué (3,6 Mo à 0,9 Mpx, 8,4 Mo à 2,1 Mpx), effacé et
// écrit à chaque image ; sans lui, le test de profondeur du quad passe toujours, comme sur le tampon tout juste effacé
const renderer = createRenderer(view);
// WebGL 2 refusé (three.js 0.174 n'accepte que WebGL 2 : accélération matérielle coupée, carte graphique sur liste noire,
// WebGL bloqué par Chrome après des plantages du processus graphique, iOS 14 et moins) : message « navigateur
// incompatible », sans relance automatique (esmeStartFailed, index.html ; raison du navigateur dans le détail), puis
// l'erreur suit son cours. Avant : « le site vient sans doute d'être mis à jour » et 3 rechargements pour rien
function createRenderer(canvas) {
    let reason = '';
    const onCreationError = (event) => { reason = event.statusMessage || ''; };
    canvas.addEventListener('webglcontextcreationerror', onCreationError);
    try {
        return new THREE.WebGLRenderer({ canvas, antialias: false, depth: false });
    } catch (error) {
        window.esmeStartFailed?.(`WebGL 2 indisponible : ${error?.message ?? error}${reason ? ` (${reason})` : ''}`, { incompatible: true });
        throw error;
    } finally {
        canvas.removeEventListener('webglcontextcreationerror', onCreationError);
    }
}
attachGL(renderer.getContext());   // (inventaire mémoire : chaque allocation de la carte graphique comptée)
// La carte graphique peut couper l'affichage 3D (surcharge, pilote, plantage du processus graphique de Chrome ; sur
// iPhone / iPad, mémoire) : la page continue de tourner mais l'écran reste gris, sans erreur. On le signale, avec un
// bouton pour recharger ; chaque perte et chaque retour sont journalisés (avec la mémoire de l'instant d'avant)
view.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    journal.memory(inventoryMB(memorySnapshot()), { write: false });
    // (page cachée : appli en arrière-plan sur téléphone, cas à part dans les rapports)
    journal.event('contexte-perdu', `étape ${freezes.gamePhase()}${document.hidden ? ', page cachée' : ''}`);
    contextEvents.push({ type: 'perdu', simTime: simClock });
    anomalies.contextLost(`étape ${freezes.gamePhase()}`);
    memoryContextLost();
    closeContextInfo();   // (message d'un rechargement précédent encore affiché : remplacé par le bandeau de perte)
    document.getElementById('contexte-perdu').hidden = false;
    // Pas revenue d'elle-même en 4 s de page visible (page cachée : comptées à partir du retour au premier plan, voir
    // ContextLoss.js) : rechargement automatique, retour dans la partie (voir recoverFromFreeze). Mode test : délai
    // dépassé sans effet (timed), sous la charge des tests en parallèle il ne prouve rien
    armContextLossTimer({ doc: document, isLost: () => renderer.getContext().isContextLost(),
        expire: () => freezeWatch.recoverFromFreeze('carte graphique perdue', { timed: true }) });
});
view.addEventListener('webglcontextrestored', () => {
    document.getElementById('contexte-perdu').hidden = true;
    contextEvents.push({ type: 'rendu', simTime: simClock });
    // iPhone / iPad : textures dessinées une seule fois puis rendues (cadrans, sol des aérodromes, livrées : CanvasMemory)
    // revenues vides, rien pour les refaire (les redessiner doublerait un pic de mémoire). Rechargement propre vers le menu
    // (partie multijoueur rejointe au retour, message) plutôt qu'un vol avec un tableau de bord, un sol et une livrée unis
    if (memoryLimited()) {
        const released = releasedTextures();
        journal.event('contexte-rendu', released ? `${released} textures dessinées à refaire : rechargement` : 'reprise');
        if (released) {
            freezeWatch.recoverFromFreeze('contexte WebGL rendu sans les textures dessinées');
            return;
        }
        // Textures calculées une seule fois (ciel, imposteurs d'arbres) : revenues vides, on les redessine (sinon ciel
        // noir). À l'image suivante : three.js a fini de recréer son état
        requestAnimationFrame(() => {
            // (historiques temporels revenus vides, noirs : repris de zéro)
            try { graphics.resetTemporal(); graphics.redrawSky(); scenery.redrawImpostors(); } catch { /* ciel uni à défaut */ }
        });
        return;
    }
    // Ordinateur : three.js a recréé son état ; on garde le vol (restoreContext, plus bas)
    journal.event('contexte-rendu', 'restauration');
    requestAnimationFrame(restoreContext);
});
// Ordinateur, après le retour du contexte WebGL : ciel, imposteurs d'arbres et textures dessinées une seule fois redessinés
// et renvoyés à la carte graphique (CanvasMemory.restoreReleased), puis restauration vérifiée sur les images suivantes :
// contexte toujours là, au moins une image dessinée, aucune erreur WebGL, toutes les textures revenues. Dans le délai
// de 4 s (celui d'un contexte qui ne revient pas) ; sinon, rechargement propre vers le menu, comme sur iPhone
const CONTEXT_RESTORE_DELAY = 4000;
let contextRestoreFails = false;   // (mode test : prochaine restauration donnée pour ratée, window.__sim.failNextContextRestore)
function restoreContext() {
    const started = performance.now();
    const gl = renderer.getContext();
    let result = { redrawn: 0, failed: 0 }, problem = '';
    gl.getError();   // (erreurs d'avant la restauration oubliées : celles des envois qui suivent restent à lire)
    // Première erreur WebGL de chaque étape (journal : où la restauration a raté)
    const glError = (step) => {
        const error = gl.getError();
        if (error !== gl.NO_ERROR && !problem) problem = `erreur WebGL 0x${error.toString(16)} (${step})`;
    };
    try {
        // (historiques du lissage temporel et des nuages revenus vides, noirs : repris de zéro)
        graphics.resetTemporal();
        graphics.redrawSky();
        glError('ciel');
        scenery.redrawImpostors();
        glError('imposteurs');
        result = restoreReleased(renderer);
        glError('textures dessinées');
    } catch (error) {
        problem = `textures non redessinées (${error?.message ?? error})`;
    }
    if (!problem && result.failed) problem = `${result.failed} textures dessinées non revenues (${result.error || 'sans moyen de les redessiner'})`;
    if (!problem && contextRestoreFails) problem = 'échec simulé (mode test)';
    contextRestoreFails = false;
    const frameAtStart = renderer.info.render.frame;
    const fail = (reason) => {
        journal.event('contexte-non-restaure', reason);
        contextEvents.push({ type: 'echec', simTime: simClock, raison: reason });
        freezeWatch.recoverFromFreeze(`contexte WebGL non restauré : ${reason}`);
    };
    if (problem) { fail(problem); return; }
    const check = () => {
        if (gl.isContextLost()) { fail('contexte reperdu'); return; }
        if (renderer.info.render.frame === frameAtStart) {   // (pas encore d'image dessinée depuis)
            if (performance.now() - started > CONTEXT_RESTORE_DELAY) fail('aucune image dessinée');
            else requestAnimationFrame(check);
            return;
        }
        const error = gl.getError();
        if (error !== gl.NO_ERROR) { fail(`erreur WebGL 0x${error.toString(16)} (image)`); return; }
        const detail = `${result.redrawn} textures redessinées en ${Math.round(performance.now() - started)} ms`;
        journal.event('contexte-restaure', detail);
        contextEvents.push({ type: 'restaure', simTime: simClock, textures: result.redrawn });
    };
    requestAnimationFrame(check);
}
// (tests, window.__sim.textureSpread) Écart type de la luminance d'une texture telle que la carte graphique la porte
function textureSpread(texture) {
    const size = 64;
    const target = new THREE.WebGLRenderTarget(size, size);
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: texture }));
    const flat = new THREE.Scene();
    flat.add(quad);
    const previous = renderer.getRenderTarget();
    const pixels = new Uint8Array(size * size * 4);
    try {
        renderer.setRenderTarget(target);
        const eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 2);
        eye.position.z = 1;
        renderer.render(flat, eye);
        renderer.readRenderTargetPixels(target, 0, 0, size, size, pixels);
    } finally {
        renderer.setRenderTarget(previous);
        target.dispose();
        quad.geometry.dispose();
        quad.material.dispose();
    }
    let sum = 0, sum2 = 0;
    for (let i = 0; i < pixels.length; i += 4) {
        const v = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
        sum += v;
        sum2 += v * v;
    }
    const n = size * size, mean = sum / n;
    return Math.sqrt(Math.max(0, sum2 / n - mean * mean));
}
const contextEvents = [];   // pertes et retours du contexte WebGL de cette page (window.__sim.contextEvents)
let contextPanelTexts = null;   // textes d'origine du bandeau, pendant le message d'après rechargement (voir previousFreeze)
// Message d'après rechargement fermé (OK, ou nouvelle perte du contexte) : bandeau d'origine rendu, avec son bouton Recharger
function closeContextInfo() {
    const panel = document.getElementById('contexte-perdu');
    if (!panel.dataset.info) return false;
    delete panel.dataset.info;
    const parts = [panel.querySelector('strong'), panel.querySelector('span'), document.getElementById('contexte-perdu-recharger')];
    contextPanelTexts?.forEach((text, i) => { parts[i].textContent = text; });
    contextPanelTexts = null;
    return true;
}
document.getElementById('contexte-perdu-recharger').addEventListener('click', () => {
    if (closeContextInfo()) {   // (message après un rechargement automatique : simple fermeture)
        document.getElementById('contexte-perdu').hidden = true;
        return;
    }
    journalReloading = true;
    location.reload();
});
// Aérodromes (ESME, MONTVAL) : airport répond comme un aérodrome seul, celui choisi au départ (airport.current)
// Carte chargée : 'campagne' (ESME et AIX, dans les collines), 'ville' (ESME et AIX, une grande ville entre les deux) ou
// 'mer' (deux porte-avions en pleine mer) ou 'provence' (relief et occupation du sol réels autour d'Aix-les-Milles, LFMA :
// voir js/Provence.js ; ses données ne sont téléchargées que sur cette carte). Choisie au
// menu principal (gardée d'une visite à l'autre), ou imposée par la partie multijoueur rejointe : changer de carte
// recharge la page (tout le monde est construit au chargement). ?carte=mer dans l'adresse la choisit aussi
const MAP_LABELS = { campagne: 'Campagne', ville: 'Ville', mer: 'Mer', provence: 'Provence' };
const MAP = (() => {
    const asked = new URLSearchParams(location.search).get('carte');
    const valid = (name) => (Object.hasOwn(MAP_LABELS, name ?? '') ? name : 'campagne');
    try {
        if (valid(asked) === asked) localStorage.setItem('carte', asked);
        return valid(localStorage.getItem('carte'));
    } catch {
        return valid(asked);
    }
})();
// Journal persistant des sessions (localStorage, voir Journal.js) : dernière étape, mémoire, pertes de contexte, gardés
// même si iOS tue l'onglet ; au démarrage suivant, une session jamais fermée est un arrêt brutal. Mode test : journal
// en mémoire seulement (ni lu ni écrit : chaque test part propre)
const journal = new Journal({ storage: TEST_MODE ? null : (() => { try { return localStorage; } catch { return null; } })() });
// (échecs de téléchargement au journal : chaque essai raté et chaque échec final d'un fichier, avec adresse, code HTTP,
// durée, essais et version du jeu ; chaque lot relancé ou en échec ; voir Net.js et Loading.js)
const netJournal = (type, detail) => journal.event(type, JSON.stringify(detail));
// Diagnostic en temps réel (AnomalyMonitor.js ; branché sur le jeu plus bas, « Diagnostic en temps réel ») : créé avant
// tout téléchargement, pour relever un fichier en échec dès le chargement ; contexte lu à chaque anomalie (variables du
// jeu pas encore créées : contexte partiel)
const anomalies = new AnomalyMonitor({ now: () => performance.now(), context: () => diagnostic.anomalyContext(), onAnomaly: (entry) => anomalyFound(entry),
    onSnapshot: (entry) => { pendingSnapshot = entry; } });
let pendingSnapshot = null;
// (fichier terminé : durée, au diagnostic seulement ; essais ratés et échecs : au journal aussi)
installNet({ onEvent: (type, detail) => {
    if (type !== 'reseau-fini') netJournal(type, detail);
    anomalies.net(type, detail);
} });
setLoadingJournal(netJournal);
journal.begin({ version: VERSION, carte: MAP, ua: navigator.userAgent.slice(0, 160), ecran: `${screen.width}x${screen.height}@${devicePixelRatio}`,
    appareil: isPhone() ? 'téléphone' : isTablet() ? 'tablette' : 'ordinateur', ios: isIOS(), memoireAppareil: navigator.deviceMemory ?? null });
journal.stage('chargement');
let journalReloading = false;   // (rechargement voulu par le jeu : fin de session notée « rechargement »)
window.addEventListener('pagehide', () => journal.close(journalReloading ? 'rechargement' : 'propre'));
window.addEventListener('pageshow', (event) => { if (event.persisted) journal.reopen(); });
document.addEventListener('visibilitychange', () => journal.hidden(document.hidden));
// Mélange de versions (US-173, filet : js/VersionMix.js) : page (index.html) et code (js/Version.js) de versions
// différentes, malgré les adresses à empreinte des modules et le service worker : anomalie notée (journal, rapport),
// message au joueur, rechargement propre ; même mélange après le rechargement : « Fermez puis rouvrez le simulateur »
{
    const mix = judgeVersionMix({ page: pageVersion(document), code: VERSION,
        storage: (() => { try { return sessionStorage; } catch { return null; } })() });
    if (mix.mix) {
        anomalies.report('melange-versions', mix.versions, 'melange-versions', 'grave');
        journal.event('melange-versions', `page 0.${mix.versions.page}, code 0.${mix.versions.code}${mix.reload ? ', rechargement' : ', déjà rechargée'}`);
        showVersionMix(document, mix);
        if (mix.reload) {
            journalReloading = true;
            setTimeout(() => location.reload(), MIX_RELOAD_DELAY);
        }
    }
}
const SEA = MAP === 'mer';
const PROVENCE = MAP === 'provence';
const airport = SEA ? new AirportNetwork([CARRIERS.bleu, CARRIERS.rouge], (config) => new Carrier(config))
    : PROVENCE ? new AirportNetwork([lfmaAirportConfig()]) : new AirportNetwork();
// Carte « Ville » : la ville (sol plat et sans montagnes sous elle, voir flatten et clearings ci-dessous)
const city = MAP === 'ville' ? new City({ airport }) : null;
// Vallée dégagée dans l'axe de chaque piste : ~2,5 km de chaque côté, ~1 km de large (plaine ondulée, lacs)
// Terrain de 16 km : une vallée par aérodrome, allongée dans l'axe de sa piste, et des couloirs d'approche dégagés
// Carte « Provence » : relief réel (js/Provence.js), posé quand ses données sont arrivées (voir provenceReady) ; dalles sur
// l'emprise du relief et 6 km autour ; pas de neige (sommet à 1 011 m) ; plateforme de LFMA aplanie à son altitude
const terrain = PROVENCE ? new Terrain(renderer, { grassTint: COLOR_GROUND, real: true, coverLooks: COVER_LOOK, snowHeight: 5000,
    flatHeight: LFMA_ELEVATION, flatten: (x, z) => airport.reliefFactor(x, z),
    bounds: { minX: PROVENCE_EXTENT.minX - PROVENCE_MARGIN, maxX: PROVENCE_EXTENT.maxX + PROVENCE_MARGIN,
        minZ: PROVENCE_EXTENT.minZ - PROVENCE_MARGIN, maxZ: PROVENCE_EXTENT.maxZ + PROVENCE_MARGIN } })
    : new Terrain(renderer, { grassTint: COLOR_GROUND,
    flatten: city ? (x, z) => Math.min(airport.reliefFactor(x, z), city.reliefFactor(x, z)) : (x, z) => airport.reliefFactor(x, z),
    clearings: [...airport.allRunways.filter((rw, i) => i % 2 === 0).map((rw) => {
        const mx = rw.threshold.x + rw.direction.x * rw.length / 2, mz = rw.threshold.z + rw.direction.z * rw.length / 2;
        const along = Math.abs(rw.direction.z) > 0.5;   // piste nord-sud
        return { x: mx, z: mz, rx: along ? 1050 : 2500, rz: along ? 2500 : 1050 };
    }), ...(city ? [city.clearing] : [])],
    limit: (x, z) => airport.terrainLimit(x, z), dips: (x, z) => airport.dipFactor(x, z), lakes: airport.lakes,
    ocean: SEA ? { depth: 40 } : null, platformAt: (x, z) => airport.platformAt(x, z) });
// Carte « Provence » : relief (IGN RGE ALTI, mailles de 12,5 m) et occupation du sol (OpenStreetMap) téléchargés au
// chargement, sur cette carte seulement (~9,4 Mo, voir docs/provence-sources.md) ; provenceReady : résolue au premier
// chargement réussi (« Réessayer » de l'écran de chargement après un échec)
let provenceGround = null;
let provenceResolve = null;
const provenceReady = new Promise((resolve) => { provenceResolve = resolve; });
if (PROVENCE) {
    const provenceLoading = track('terrain', 'Relief et sol réels (IGN, OpenStreetMap)', () => loadProvence({
        onProgress: (fraction) => progress(provenceLoading.item, fraction),
    }).then((ground) => {
        provenceGround = ground;
        terrain.setReal(ground);
        provenceResolve(ground);
        return ground;
    }), { weight: 8 });
    provenceLoading.catch(() => {});
}
// Altitudes des nuages comptées depuis le terrain de référence de la carte (0 m sur les cartes inventées, LFMA sur
// Provence : 107 m). Avant le 30/11/2026, absolues : sur Provence, plafond sous le tour de piste (1 500 ft QNH), cumulus
// dans les collines, pas de pluie sur le relief
const CLOUD_DATUM = PROVENCE ? LFMA_ELEVATION : 0;
const clouds = new Clouds({ baseOffset: CLOUD_DATUM });
const cloudLayer = new CloudLayer();
if (TEST_MODE) cloudLayer.clock = () => simClock;   // (mode test : dérive de la nappe sur le temps simulé)
const nightSky = new NightSky();
// Ciel de nuit daté (lot 15) : la date du jour à 22 h, heure de Paris (Ephemeris.js : nightDate), vu d'Aix-les-Milles
// pour toutes les cartes ; l'heure avance avec le temps simulé. Mode test : nuit du 10/12/2026 (images reproductibles),
// changée par window.__sim.night.setSkyDate
const SKY_SITE = { latitude: 43.5, longitude: 5.37 };
let skyDate = TEST_MODE ? new Date(Date.UTC(2026, 11, 10, 21)) : nightDate();
let skyDateClock = 0, skyUpdatedAt = -Infinity;
function currentSky() {
    return skyAt(new Date(skyDate.getTime() + (simClock - skyDateClock) * 1000), SKY_SITE);
}
function setSkyDate(date) {
    skyDate = new Date(date);
    skyDateClock = simClock;
    skyUpdatedAt = -Infinity;
    if (weather?.stars) setWeather(weatherName);   // (lumière de la Lune comprise)
}
const stallWarning = new StallWarning();
const bankAngleWarning = new BankAngleWarning();
const terrainWarning = new TerrainWarning();
const engineSound = new EngineSound();
const jetSound = new JetSound();   // réacteurs du F-15
const r44Sound = new R44Sound();   // moteur, rotor et alarmes du R44
const sounds = new SoundEffects({ lazy: memoryLimited() });   // (iPhone / iPad : sons de la météo à la demande)
const storm = new Storm({ groundHeight: (x, z) => terrain.heightAt(x, z), sounds });
const cessnaCockpit = new Cockpit();
const jetCockpit = new F15Cockpit();   // (chargé avec le F-15)
const heliCockpit = new R44Cockpit();  // (chargé avec le R44 : il porte aussi l'extérieur)
let cockpit = cessnaCockpit;           // cabine de l'avion piloté
try { if (localStorage.getItem('manches') === '0') cockpit.setYokesVisible(false); } catch { /* stockage indisponible */ }
const crashEffect = new CrashEffect();
let weather = null;
// Réglage « Effets de l'atmosphère » : facteurs de la turbulence, des thermiques et de la vitesse de givrage
// et du vent (demande du 22/11/2026 : vent trop violent) : force tirée pour la partie plafonnée à celle de la météo
// annoncée (strengthCap), rafales et sautes de direction réduites, cisaillement en altitude plafonné (shearCap)
const ATMOSPHERE_EFFECTS = {
    doux: { turbulence: 0.5, thermals: 0.5, icing: 1 / 3, strengthCap: 1, gusts: 0.5, variation: 0.5, shearCap: 1.15 },
    realiste: { turbulence: 1, thermals: 1, icing: 1, strengthCap: Infinity, gusts: 1, variation: 1, shearCap: 1.5 },
    aucun: { turbulence: 0, thermals: 0, icing: 0, strengthCap: 1, gusts: 0, variation: 0.3, shearCap: 1 },
};
let atmosphereEffects = ATMOSPHERE_EFFECTS.doux;
let weatherBeforeNight = null;   // (météo d'avant le tour de piste de nuit, rendue à la fin)
let lastNight = 0;   // (nuit de la météo d'avant : rappel du balisage à la tombée de la nuit)
let weatherName = 'jour';   // nom de la météo choisie (envoyé aux autres joueurs : celle du créateur donne le vent)
const hemiLight = new THREE.HemisphereLight(COLOR_LIGHT, COLOR_GROUND_BOUNCE);
// Couleur du ciel de la météo pour l'éclairage hémisphérique ; au crépuscule, ciel bleu profond et sol sombre (updateFog)
const hemiSkyColor = new THREE.Color(COLOR_LIGHT), DUSK_SKY = new THREE.Color(0x6f8fd6), DUSK_GROUND = new THREE.Color(0x3a3a44);
const sunLight = new THREE.DirectionalLight(COLOR_LIGHT);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5)); // au-delà : très coûteux, gain à peine visible (+ MSAA)
// iPhone / iPad (mémoire comptée, voir Device.js) : MSAA 2x au plus, ombres en 1024 au plus, ciel en cubemap de 256 (3 Mo
// au lieu de 12 : dégradé sans détail fin), même si un préréglage plus haut reste enregistré sur l'appareil. Hystérésis de
// la résolution automatique (resolutionHysteresis, sans effet sur l'image) : iPhone, iPad, et depuis le 11/12/2026 (lot
// 13a) tout téléphone ou tablette, Android compris (même raison : chaque cran refait les cibles de rendu) ; ordinateur : rien
const graphics = new Graphics(renderer, scene, camera, sunLight, memoryLimited() ? { maxSamples: 2, maxShadowSize: 1024, skyCubeSize: 256, temporalAA: false, resolutionHysteresis: true } : { resolutionHysteresis: isPhone() || isTablet() });
graphics.hemiLight = hemiLight;
// Téléphone : au plus ~0,9 million de pixels calculés par image en résolution automatique (2,1 millions ailleurs). Sur un
// écran très dense (3 pixels physiques par pixel CSS), il en calculait autant qu'un ordinateur en Full HD : ~40 Mo de
// tampons d'image en mémoire graphique, pour une image à peine plus fine sur un si petit écran
if (isPhone()) graphics.pixelBudget = 0.9e6;
const multiplayer = new Multiplayer();
multiplayer.offline = TEST_MODE;   // (mode test : aucune connexion aux relais publics)
// Mode test, ?relais=ws://localhost:port : un relais local seulement (tests multijoueur, tests/e2e/relais-local.js)
if (TEST_MODE) {
    const relay = new URLSearchParams(location.search).get('relais');
    if (relay && /^ws:\/\/(localhost|127\.0\.0\.1):\d+\/?$/.test(relay)) {
        multiplayer.offline = false;
        multiplayer.brokers = [relay];
    }
}
multiplayer.map = MAP;
// Porte-avions : règles d'appontage et de catapultage (solo : choix du menu principal ; en partie : celles du créateur)
let soloCarrierRules = 'arcade';
try { soloCarrierRules = localStorage.getItem('pa-regles') === 'realiste' ? 'realiste' : 'arcade'; } catch { /* stockage indisponible */ }
multiplayer.carrierRules = soloCarrierRules;
const carrierRules = () => (multiplayer.code ? multiplayer.carrierRules : soloCarrierRules);
let mapPreviewCovers = false;   // (choix de la carte : vidéo du fond affichée, scène 3D non dessinée, voir showMapPreview)
const remotePlayers = new RemotePlayers(scene, multiplayer, { engineSound, jetSound, heliSound: r44Sound,
    altitudeOffset: { c172: AIRCRAFT_PROFILES.c172.wheelHeight, f15: AIRCRAFT_PROFILES.f15.wheelHeight, r44: AIRCRAFT_PROFILES.r44.wheelHeight },
    registrationFor: (id) => atcWindow.registrationFor(id) });
remotePlayers.onJetNeeded = () => preloadInBackground('f15');   // un autre joueur vole en F-15
remotePlayers.onHeliNeeded = () => preloadInBackground('r44');   // … ou en R44
remotePlayers.prepare = (object, attach) => worldLoading.prepareHidden(object, attach, { painted: true });   // (voir prepareHidden)
// Wardog : étiquettes (et carte) à la couleur de l'équipe
remotePlayers.colorFor = (id, state) => (multiplayer.mode === 'wardog' && state.team ? { bleu: '#3d8fd6', rouge: '#e0473c' }[state.team] : null);   // avions des autres : compilés avant d'apparaître
// Tour de contrôle (contrôleur automatique) : immatriculation française réaliste du Cessna
// Vent variable (force et direction selon la météo) : agit sur l'avion, annoncé par l'ATIS et les contrôleurs
const wind = new Wind();
if (TEST_MODE) wind.setSeed(1);   // (mode test : même vent à chaque fois)
// Mode test : le vent suit le temps de vol (accéléré avec lui, voir simulateStep), compté depuis le dernier tirage
// (newWind) : même vent à chaque essai, quelle que soit l'heure. (Déclaré ici : la météo lit le vent dès le chargement)
let windClock = 0;
if (TEST_MODE) wind.now = () => 1.8e9 + windClock;
// Voix de la radio : voix réalistes (téléchargées à la première ouverture de la fenêtre), sinon voix de l'ordinateur
const radioVoices = new RadioVoices();
const f15Warnings = new F15Warnings({ voices: radioVoices });   // alarmes du F-15 (voyants, voix, HUD)
const atc = new ATC({ airport, wind, voices: radioVoices, sounds, registration: 'F-HESM', aircraftType: 'Cessna 172' });
const radio = new Radio(multiplayer);

const loader = new Utils3dLoader();

// Les commandes pilotent l'avion ; la caméra le suit (cabine ou vue extérieure)
const aircraft = new THREE.Group();
const controls = new PlaneControls( aircraft );
// (avion montré entre deux pas de calcul : mouvement régulier à toute cadence d'images, voir PlaneControls._showInterpolated)
controls.interpolate = true;
// (lissage temporel : la cabine et l'avion vu de l'extérieur bougent avec lui, pas avec le décor)
graphics.taa.anchor = aircraft;
// Systèmes de l'avion (électricité, moteur, carburant, feux) commandés depuis la cabine
const cessnaSystems = new Systems();
const jetSystems = new JetSystems();
const heliSystems = new R44Systems();
let systems = cessnaSystems;           // systèmes de l'avion piloté
// Pannes programmables (lot 11, Failures.js) : un seul état, remis à zéro à chaque départ pour l'appareil piloté
// (startFailures, appelé par applySpawnState de js/sim/SpawnChoice.js, au départ choisi comme après la touche R, qui
// finit le vol : nouveau vol, aucune panne, aucun déclencheur ; les abonnés à ses événements restent branchés), avancé
// au pas de la physique dans systemsTick, avant systems.update. Les systèmes des trois appareils le lisent
// (this.failures?.failed(id)). Mode test : tirages à graine, les mêmes à chaque vol (Random.js)
const FAILURE_SEED = 11;
const failures = new Failures({ aircraft: null });
cessnaSystems.failures = jetSystems.failures = heliSystems.failures = failures;
let failuresGroundY = 0;               // altitude (m) du terrain de départ : déclencheurs « altitude » (hauteur au-dessus)
const failureTruth = { heightFt: 0, iasKt: 0, onGround: true };   // valeurs vraies données aux déclencheurs (systemsTick)
// Réactions du pilote (FailureReactions.js, lot 11, étape 3b) : premier geste attendu de chaque panne, relevé au pas de la
// physique dans systemsTick sur l'état des systèmes et des commandes (seulement quand un geste est attendu), écrit au
// carnet (logbook.noteReaction : événement 'reaction') ; remis à chaque départ avec les pannes. Aucune pénalité
const failureReactions = new FailureReactions({ aircraft: null });
failures.onEvent((event) => failureReactions.handle(event));
// Panne moteur des leçons du lot 6 (dépendances de l'initiation ; gardée à la remise au départ pendant la leçon)
const lessonFailure = lessonEngineFailure(failures);
function startFailures(groundY) {
    failures.random = TEST_MODE ? seededRandom(FAILURE_SEED) : Math.random;
    gyroRandom = TEST_MODE ? seededRandom(GYRO_SEED) : Math.random;
    failures.reset(aircraftLoop().failures ?? null);
    failureReactions.reset(failures.aircraft);
    failuresGroundY = groundY;
    instrumentReadings.reset();
    // (leçon en cours, touche R ou après un crash : sa panne moteur reposée, comme le drapeau d'avant le lot 11)
    lessonFailure.restoreLessonFailure();
}
// Toupies de l'horizon et du conservateur du Cessna (Gyros.js, lot 11) : avancées au pas de la physique dans systemsTick,
// remises au départ (SpawnChoice, applySpawnState : lancées sur la piste, arrêtées au parking) ; lues par la cabine
// (HudState.cockpitState) et le cap du KAP 140 (autopilotSensors). Dérive tirée à graine en mode test
const GYRO_SEED = 12;
const gyros = new Gyros();
let gyroRandom = Math.random;
// Lectures des instruments du Cessna (InstrumentReadings.js, lot 11, étape 1c) : un seul filtre entre les valeurs vraies et
// leurs lecteurs (cabine et HUD : HudState ; capteurs du KAP 140 et altimètre de l'initiation : autopilotSensors ;
// carnet : Logbook.flightSample, champs « Lu »). Pitot et statique bouchés, prise de secours, instrument bloqué ; avance
// les toupies (Gyros.js). Avancé au pas de la physique dans systemsTick (Cessna), remis à chaque départ (startFailures).
// Sans panne, chaque lecture est null : les lecteurs gardent la valeur qu'ils calculaient avant le lot 11, au bit près
const instrumentReadings = new InstrumentReadings({ gyros });
const instrumentTruth = { cas: 0, ias: 0, altitude: 0, qnh: 1013.25, setting: 1013.25, deltaT: 0, flaps: 0, verticalSpeed: 0, roll: 0, pitch: 0, heading: 0, rpm: 0 };
// Lectures du vol en cours pour le KAP 140 et l'initiation ; null au rejeu (ni l'un ni l'autre ne tournent ; la cabine et
// le HUD lisent au rejeu les lectures enregistrées, posées par Logbook.applySample : HudState)
function liveReadings() {
    return replay ? null : instrumentReadings;
}
// Lecture de l'altimètre du tableau (m) : pression statique, calage, pannes, aiguille bloquée (altitude de l'initiation)
function altimeterRead() {
    const value = hudState.altimeterIndicated();
    return liveReadings()?.readAltimeter(value) ?? value;
}
// R44 : son propre modèle de vol (hélicoptère), branché à la place de celui des avions (voir setAircraftType)
const planeModel = controls.model;
const heliModel = new HeliModel(aircraft);
heliModel.engine = heliSystems;
// Cessna, modèle de vol « réaliste » (6 axes par forces et moments, RigidBodyModel.js) : au choix dans les Paramètres
// (réaliste par défaut, simplifié au choix). Pas sur la carte Mer : la catapulte et les brins pilotent des champs internes du modèle
// simplifié (récit US-030 de docs/backlog.md)
const realisticModel = new RigidBodyModel(aircraft);
if (TEST_MODE) {   // (mode test : rafales et aile qui tombe reproductibles, voir Random.js)
    planeModel.random = seededRandom(1);
    realisticModel.random = seededRandom(1);
    heliModel.random = seededRandom(2);
}
// Modèle de vol de l'avion de ce type (c172, f15) selon le réglage « Modèle de vol (Cessna) »
// (leçons du registre, lot 6 : modèle réaliste pendant la leçon, quel que soit le réglage ; voir startLessonSetup)
let lessonRealistic = false;
function planeModelFor(type) {
    return type === 'c172' && !SEA && (settings.values.flightModel === 'realiste' || lessonRealistic) ? realisticModel : planeModel;
}
// Réglage pris en compte au départ (spawnAt) et au changement d'appareil, jamais en vol : l'avion repart de zéro
function syncPlaneModel() {
    if (!aircraftLoop().planeAircraft) return;   // (R44 : son propre modèle, HeliModel.js)
    const model = planeModelFor(aircraftType);
    if (model === controls.model) return;
    const old = controls.model;
    controls.useModel(model);
    // Caractéristiques de l'appareil : le modèle simplifié a pu servir au F-15 entre-temps (réglage réaliste : F-15, puis
    // Cessna sur le modèle réaliste, puis réglage passé à Simplifié : le Cessna volait avec le moteur, les volets et la
    // vitesse de rotation du F-15 ; audit du 30/11/2026)
    model.aircraft = aircraftLoop().planeAircraft();
    model.rotateSpeed = model.aircraft.rotateSpeed;
    model.flapLevel = Math.min(model.flapLevel, model.aircraft.flapLevels.length - 1);
    model.mass = old.mass;
    model.cgOffset = old.cgOffset;
    model.temperatureOffset = old.temperatureOffset;
}
const jetFlight = { ...F15 };          // caractéristiques du F-15 pour le modèle de vol (masse : suit le carburant)
// Radios du tableau (NAV/COM, transpondeur, DME, ADF...), lien avec le contrôle aérien (voir syncRadios)
const avionics = new Avionics();
// Pilote automatique KAP 140 et sons de navigation (radiobornes, indicatifs NDB, alarmes) : voir updateAutopilot, updateNavAudio
const kap = new KAP140();
const navAudio = new NavAudio();
// Carnet de vols (lot 5) : enregistrement à 10 échantillons par seconde de temps de jeu (FlightRecorder.js), 20 derniers
// vols dans IndexedDB (FlightStore.js ; en mode test, carnet en mémoire), rejeu 3D (Replay.js) ; voir « Carnet de vols »
const recorder = new FlightRecorder();
const flightStore = new FlightStore(TEST_MODE ? null : undefined);
let flightClock = 0;          // s de temps de jeu depuis le début du vol enregistré
let replay = null;            // rejeu en cours : { player (Replay), camera, from, flight, id }
const replayRegime = { rpm: 0, rotor: 0, throttle: 0 };   // régime rejoué (F-15 : N2 % ; R44 : % rotor), pour le son
const replayEngines = [{ n2: 0, ab: 0 }, { n2: 0, ab: 0 }];
const radioSync = { freq: null, code: null };
let gloveboxOpen = false;
// Décor instancié, par type d'objet : { meshes, total, obstacles } (voir buildWorld)
const decorGroups = [];
let decorDensity = 1;
// 'realiste' (forêts, villages, rochers et fleurs réalistes : par défaut) ou 'classique' (anciens assets stylisés seuls)
let decorStyle = 'realiste';
// Anciens assets (data/type objet.csv) affichés seulement en style classique : arbres, fleurs, rochers, tentes stylisés
const CLASSIC_ASSETS = new Set(['TREE', 'TREE_F', 'FLOWER_Y', 'FLOWER_P', 'ROCK', 'TENT']);
// Décor réaliste (Scenery.js) : rien dans l'axe d'approche de la piste (x 220, nord-sud), ni sur l'aérodrome
// Forêts et villages réalistes autour de chaque aérodrome (régions : centres), rien dans l'axe des pistes
// (carte « Ville » : ni bois ni villages dans la ville et sur ses abords)
// (carte « Provence » : bois et maisons d'après l'occupation du sol réelle, autour de LFMA, dans Aix, au pied et sur les
// pentes de la Sainte-Victoire ; voir Scenery, option cover)
const PROVENCE_REGIONS = PROVENCE ? [airport.main.center, worldOf(LANDMARKS.aix.lat, LANDMARKS.aix.lon),
    worldOf(43.523, 5.525), worldOf(LANDMARKS.croixDeProvence.lat, LANDMARKS.croixDeProvence.lon)].map((p) => ({ x: p.x, z: p.z })) : null;
const scenery = new Scenery(scene, { renderer, terrain, airport, trees: !TEST_MODE,
    corridor: (x, z) => airport.inCorridor(x, z) || Boolean(city?.contains(x, z, 120)),
    regions: PROVENCE_REGIONS ?? airport.list.map((a) => ({ x: a.center.x, z: a.center.z })),
    ...(PROVENCE ? {
        cover: () => provenceReady.then((ground) => ({
            lookAt: (x, z) => COVER_LOOK[ground.cover.classAt(x, z)] ?? COVER_LOOK[0],
            buildings: (x0, z0, x1, z1) => ground.landCover.buildings(x0, z0, x1, z1),
        })),
        edge: terrain.bounds, regionSize: 3000, houseMax: 700, treeCount: 7000,
    } : {}) });
// (décor réaliste : maisons, rochers, fleurs, arbres, imposteurs, lumières des villages, ajoutés directement au groupe
// pendant sa construction ; ensuite seuls les exemplaires des instances et les uniformes changent, voir freezeStatic)
freezeStatic(scenery.group);
let aircraftModel = null;
let propeller = null;
let propellerParts = new Set();   // pièces de l'hélice (estompées quand elle tourne vite)
let propellerDisc = null;          // disque de flou de l'hélice qui tourne vite
let controlSurfaces = null;
let gear = null;                  // roulette de nez orientable, roues qui roulent
let chaseView = true;
const clock = new THREE.Clock();

// Sur un lac, l'avion s'enfonce à mesure qu'il ralentit : roues 45 cm sous la surface à la vitesse d'amerrissage,
// ventre dans l'eau au pas ; presque arrêté, il coule lentement (un C172 sur roues ne flotte pas), le nez (moteur)
// d'abord. Quand l'eau atteint l'aile, il a coulé. Le fond du lac l'arrête (eau peu profonde près des rives)
const WATER_SINK = 0.45, WATER_SINK_SLOW = 1.3, WATER_SINK_RATE = 0.15;   // m, m, m/s
let waterSink = WATER_SINK;   // enfoncement actuel des roues sous la surface
let sunk = false;             // crash en cours : avion coulé (pas d'explosion)
function waterLake(x, z) {
    const lake = terrain.lakeAt(x, z);
    return lake && terrain.groundAt(x, z, lake) < lake.level - WATER_SINK ? lake : null;
}
// Sous l'eau, sol des roues : le fond, ou waterSink sous la surface si le fond est plus bas. Continu à la rive (avant :
// marche de 45 cm entre la surface de l'eau et le sol enfoncé, la normale du sol basculait et l'avion tremblait)
controls.groundHeight = (x, z) => {
    // Porte-avions : sous le niveau du pont (en vol, plus de 3 m en dessous), c'est la mer et non le pont qui est sous
    // l'avion (sinon, passer sous le débord du pont le faisait « atterrir » dessus) ; la coque arrête l'avion
    if (SEA && !controls.isOnGround() && aircraft.position.y < (airport.platformAt(x, z) ?? -Infinity) - 3) {
        return Math.max(-40, -waterSink);
    }
    const lake = terrain.lakeAt(x, z);
    if (!lake) return terrain.heightAt(x, z);
    const ground = terrain.groundAt(x, z, lake);
    return ground < lake.level ? Math.max(ground, lake.level - waterSink) : ground;
};
function updateWaterSink(delta) {
    const onWater = controls.isOnGround() && !controls.isCrashed() && controls.getSurface() === 'water';
    const lake = onWater ? waterLake(aircraft.position.x, aircraft.position.z) : null;
    if (!lake) {
        waterSink = WATER_SINK;
        return;
    }
    const wingHeight = controls.model.aircraft.wingHeight;
    const speed = controls.getSpeed();
    const target = speed < 2 ? wingHeight + 1
        : THREE.MathUtils.lerp(WATER_SINK_SLOW, WATER_SINK, THREE.MathUtils.smoothstep(speed, 2, 18));
    waterSink += THREE.MathUtils.clamp(target - waterSink, -0.6 * delta, (speed < 2 ? WATER_SINK_RATE : 0.4) * delta);
    // Nez qui plonge (moteur lourd) à mesure que l'avion coule ; l'assiette est recalculée à chaque image au sol
    aircraft.rotateX(-THREE.MathUtils.degToRad(10) * THREE.MathUtils.smoothstep(waterSink, WATER_SINK_SLOW, wingHeight));
    // Eau au-dessus du bas des roues (le fond peut retenir l'avion avant)
    const depth = lake.level - (aircraft.position.y - WHEEL_HEIGHT);
    if (depth > wingHeight - 0.2) {
        sunk = true;
        controls.model.crash("L'avion a coulé");
    }
}
controls.surfaceAt = (x, z) => (waterLake(x, z) ? 'water' : airport.surfaceAt(x, z));

// Porte-avions (carte « Mer ») : catapulte, brins d'arrêt, crosse : ./js/sim/Carrier.js
const carrier = installCarrierOps(S);
// Gerbes d'écume quand l'avion roule (ou glisse) sur un lac : gouttes lancées par les roues, retombant dans l'eau
const waterSpray = (() => {
    const COUNT = 260, SPRAY_WHEELS = [[-1.3, 0.6], [1.3, 0.6], [0, -1.5]];   // roues (x, z, repère avion, m)
    const positions = new Float32Array(COUNT * 3), velocities = new Float32Array(COUNT * 3), life = new Float32Array(COUNT);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const sprite = (() => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 64;
        const ctx = canvas.getContext('2d');
        const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
        g.addColorStop(0, 'rgba(255,255,255,0.9)');
        g.addColorStop(0.4, 'rgba(235,242,245,0.45)');
        g.addColorStop(1, 'rgba(235,242,245,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 64, 64);
        return new THREE.CanvasTexture(canvas);
    })();
    const material = new THREE.PointsMaterial({ map: sprite, size: 1.5, transparent: true, depthWrite: false });
    material.color.setScalar(1.7);   // écume blanche au soleil (le rendu final assombrit les blancs)
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    scene.add(points);
    let next = 0, debt = 0;
    const local = new THREE.Vector3(), push = new THREE.Vector3();
    for (let i = 0; i < COUNT; i++) positions[i * 3 + 1] = -1e4;
    return {
        update(delta, active) {
            const speed = controls.getSpeed();
            if (active && speed > 1.5) {
                debt += delta * Math.min(220, 12 * speed);
                push.set(0, 0, 1).applyQuaternion(aircraft.quaternion);   // vers l'arrière de l'avion
                while (debt >= 1) {
                    debt -= 1;
                    const [wx, wz] = SPRAY_WHEELS[next % SPRAY_WHEELS.length];
                    local.set(wx * AIRCRAFT_SCALE, 0, wz * AIRCRAFT_SCALE).applyQuaternion(aircraft.quaternion).add(aircraft.position);
                    const lake = waterLake(local.x, local.z);
                    const i = next++ % COUNT;
                    positions.set([local.x, (lake ? lake.level : local.y - 1) + 0.1, local.z], i * 3);
                    const side = (Math.random() - 0.5) * 2, up = 1.5 + Math.random() * Math.min(5, speed * 0.25);
                    velocities.set([push.x * speed * 0.35 + side * 1.5, up, push.z * speed * 0.35 + side * 1.5], i * 3);
                    life[i] = 0.7 + Math.random() * 0.6;
                }
            }
            let alive = false;
            for (let i = 0; i < COUNT; i++) {
                if (life[i] <= 0) continue;
                life[i] -= delta;
                velocities[i * 3 + 1] -= 9.81 * delta;
                for (let k = 0; k < 3; k++) positions[i * 3 + k] += velocities[i * 3 + k] * delta;
                if (life[i] <= 0) positions[i * 3 + 1] = -1e4;
                else alive = true;
            }
            points.visible = alive;
            geometry.attributes.position.needsUpdate = alive;
        },
    };
})();
controls.minAltitude = WHEEL_HEIGHT;

scene.fog = new THREE.Fog(0xffffff);
terrain.mesh.receiveShadow = true;
// (relief, Ville, routes, décor : rien n'y bouge, sous-arbres plus parcourus à chaque image, voir freezeStatic)
scene.add( freezeStatic(terrain.mesh) );
scene.add( airport.build(renderer) );
if (city) {
    city.terrain = terrain;
    scene.add(freezeStatic(city.build()));
}
rebuildObstacles();
scene.add( nightSky.mesh );
scene.add( clouds.mesh, cloudLayer.mesh );
scene.add( storm.rainMesh, storm.bolt );
scene.add( crashEffect.group );
scene.add( hemiLight );
scene.add( sunLight );
scene.add( aircraft );

// Départ : avion posé en bout de piste (seuil sud), cap au nord, moteur au ralenti
aircraft.position.set(airport.start.x, 0, airport.start.z);
controls.placeOnGround();
controls.saveState();

cockpit.group.position.copy(COCKPIT_POSITION);
cockpit.group.scale.setScalar(AIRCRAFT_SCALE);   // agrandie comme le modèle de l'avion
aircraft.add(cockpit.group);
jetCockpit.group.visible = false;
aircraft.add(jetCockpit.group);   // (dans le repère avion, à taille réelle)

// Feux de navigation (rouge à gauche, vert à droite, blanc à l'arrière), anticollision et phare d'atterrissage
// Extérieur de l'avion (modèle, feux, phare)
const airframe = new THREE.Group();
aircraft.add(airframe);
const cessnaLights = new AircraftLights(airframe, { castLight: true });
let aircraftLights = cessnaLights;     // feux de l'avion piloté
// Intensités (cd) : sol éclairé au niveau d'un éclairage de jour (soleil : 2), pas au-delà ; cônes serrés : le bas du
// faisceau ne touche le sol que loin devant (un cône de 20° l'éclairait à 5 m de l'avion : sol brûlé, pilote ébloui)
const LANDING_LIGHT = 3000, TAXI_LIGHT = 320;
const cessnaLandingLight = new THREE.SpotLight(0xfff3d6, 0, 400, THREE.MathUtils.degToRad(11), 0.55, 1.6); // phare d'atterrissage
// Phare dans le bord d'attaque de l'aile gauche, comme sur un vrai Cessna 172
// (dans le nez, il éclairait les pales de l'hélice qui passaient devant : flashs blancs)
cessnaLandingLight.position.set(-2.92, 1.14, -2.3).multiplyScalar(AIRCRAFT_SCALE);
// Visé ~2° sous l'horizon (sol éclairé surtout vers 50-120 m) : visible depuis la cabine au-dessus du tableau de bord
cessnaLandingLight.target.position.set(-1.2, -1.8, -80);
airframe.add(cessnaLandingLight, cessnaLandingLight.target);
// Phare de roulage : à côté, faisceau large et court, plongeant vers le sol devant l'avion (vers 10-25 m), un peu
// tourné vers l'extérieur : éclaire la voie de circulation et ses bords dans les virages
const cessnaTaxiLight = new THREE.SpotLight(0xfff3d6, 0, 120, THREE.MathUtils.degToRad(28), 0.75, 1.6);
cessnaTaxiLight.position.set(-2.807, 1.14, -2.3).multiplyScalar(AIRCRAFT_SCALE);
cessnaTaxiLight.target.position.set(-5, -2.8, -30);
airframe.add(cessnaTaxiLight, cessnaTaxiLight.target);
let landingLight = cessnaLandingLight, taxiLight = cessnaTaxiLight;

// F-15 : extérieur, feux et phares (sur la jambe du train avant), dans son propre groupe, caché en Cessna
const jetFrame = new THREE.Group();
jetFrame.visible = false;
aircraft.add(jetFrame);
const jetLights = new AircraftLights(jetFrame, { castLight: true, layout: F15_LIGHT_LAYOUT });
const jetLandingLight = new THREE.SpotLight(0xfff3d6, 0, 500, THREE.MathUtils.degToRad(10), 0.55, 1.6);
jetLandingLight.position.set(0, -0.82, -3.8);
jetLandingLight.target.position.set(0, -2.5, -90);
const jetTaxiLight = new THREE.SpotLight(0xfff3d6, 0, 140, THREE.MathUtils.degToRad(26), 0.75, 1.6);
jetTaxiLight.position.set(0, -1.0, -3.7);
jetTaxiLight.target.position.set(0, -3.5, -30);
jetFrame.add(jetLandingLight, jetLandingLight.target, jetTaxiLight, jetTaxiLight.target);
// R44 : extérieur, feux et phares (deux phares dans le nez, l'un plus plongeant), caché en avion
const heliFrame = new THREE.Group();
heliFrame.visible = false;
aircraft.add(heliFrame);
const heliLights = new AircraftLights(heliFrame, { castLight: true, layout: R44_LIGHT_LAYOUT });
const heliLandingLight = new THREE.SpotLight(0xfff3d6, 0, 400, THREE.MathUtils.degToRad(12), 0.55, 1.6);
heliLandingLight.position.set(-0.065, -0.85, -4.6);
heliLandingLight.target.position.set(-0.5, -6, -70);
const heliTaxiLight = new THREE.SpotLight(0xfff3d6, 0, 140, THREE.MathUtils.degToRad(24), 0.75, 1.6);
heliTaxiLight.position.set(0.065, -0.85, -4.6);
heliTaxiLight.target.position.set(0.5, -12, -30);
heliFrame.add(heliLandingLight, heliLandingLight.target, heliTaxiLight, heliTaxiLight.target);
// Phares présents la nuit seulement (applyLights) : cachés dès leur création. Visibles par défaut (three.js), ceux d'un
// appareil chargé mais pas encore choisi comptaient dans les shaders préparés à son chargement (autre variante qu'en vol)
for (const light of [cessnaLandingLight, cessnaTaxiLight, jetLandingLight, jetTaxiLight, heliLandingLight, heliTaxiLight]) light.visible = false;
heliCockpit.group.visible = false;
aircraft.add(heliCockpit.group);
// Avion non piloté (Cessna en F-15, F-15 en Cessna) et son cockpit : cachés, leurs positions ne sont plus recalculées à
// chaque image. three.js le faisait même pour les objets cachés (~1 000 pièces de trop, ~8 % du temps de calcul) ;
// redevenus visibles, ils sont recalculés avant d'être dessinés
function skipWhenHidden(object) {
    const update = object.updateMatrixWorld;
    object.updateMatrixWorld = function (force) {
        if (this.visible) update.call(this, force);
    };
    skipWhenHiddenInGuard(object);   // (garde-fou des matrices : sauté tant qu'il est caché)
}
for (const object of [airframe, jetFrame, heliFrame, cessnaCockpit.group, jetCockpit.group, heliCockpit.group]) skipWhenHidden(object);
// L'avion entier caché (menu, choix de la carte, de l'aérodrome, du départ, épave) : seule sa propre matrice est tenue à
// jour (lue par la cabine, l'œil du pilote, les armes) ; ses ~900 pièces ne sont plus recalculées deux fois par image
// (ici et au rendu). Redevenu visible : updateMatrix remet matrixWorldNeedsUpdate, toutes les pièces sont recalculées.
// Un feu allumé (ou interrupteurs pas encore connus) : tout est recalculé comme avant, l'occultation des feux
// (AircraftLights, rayon contre le modèle) lit les matrices des pièces même avion caché
{
    const update = aircraft.updateMatrixWorld;
    const lightsOn = () => { const s = aircraftLights.switches; return !s || Object.values(s).some(Boolean); };
    skipWhenHiddenInGuard(aircraft);
    aircraft.updateMatrixWorld = function (force) {
        if (this.visible || lightsOn()) return update.call(this, force);
        if (this.matrixAutoUpdate) this.updateMatrix();
        if (this.matrixWorldNeedsUpdate || force) {
            if (this.parent) this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
            else this.matrixWorld.copy(this.matrix);
            this.matrixWorldNeedsUpdate = false;
        }
    };
}

// Feux réellement allumés : interrupteurs et alimentation ; phares seulement de nuit (le jour, ils ne se
// verraient pas et chaque lumière alourdit le rendu)
function applyLights() {
    const lights = { ...systems.lights };
    // F-15 : phares sur la jambe du train avant, éteints train rentré
    if (aircraftLoop().gearLights && controls.model.gearPosition < 0.99) lights.land = lights.taxi = false;
    const dark = (weather?.night ?? 0) >= 0.5;
    aircraftLights.setSwitches(lights);
    // De nuit, phares toujours présents, éteints par leur intensité : un nombre de lumières qui change fait recompiler
    // les shaders de toute la scène (mesure du 30/11/2026 : 5 à 6 s d'image figée au premier passage à la nuit, puis à
    // chaque interrupteur ou train rentré du F-15). (Phares du R44 compris : ils restaient à l'intensité 0)
    landingLight.visible = taxiLight.visible = dark;
    landingLight.intensity = lights.land ? LANDING_LIGHT : 0;
    taxiLight.intensity = lights.taxi ? TAXI_LIGHT : 0;
}
for (const s of [cessnaSystems, jetSystems, heliSystems]) {
    s.addEventListener('change', () => { if (s === systems) applyLights(); });
    // Démarrage raté : message à l'écran (raison et marche à suivre)
    s.addEventListener('startfail', ({ detail }) => { if (s === systems) mainMenuUi.showRadioMessage(detail); });
}
cessnaSystems.addEventListener('start', () => { if (systems === cessnaSystems) engineSound.playStart(chaseView ? 1 : 0.45); });
cessnaSystems.addEventListener('stop', () => {
    if (systems !== cessnaSystems || controls.isCrashed()) return;
    engineSound.playStop(chaseView ? 1 : 0.45);
    // Arrêt par givrage du carburateur (CarbIcing.js) : POH p. 3-4, réchauffe ON ; la glace fond, puis redémarrer
    if (cessnaSystems.stopReason === 'givrage') views.showViewLabel('Moteur arrêté : carburateur givré. Tirez la réchauffe (²), puis redémarrez');
    // Pannes (lot 11) : clé sur la magnéto en panne (POH p. 3-16 : rester sur la bonne magnéto), moteur serré sans huile
    else if (cessnaSystems.stopReason === 'magneto') views.showViewLabel('Moteur arrêté : plus d’allumage sur cette magnéto. Clé sur BOTH ou sur l’autre magnéto (hélice qui tourne : il repart)');
    else if (cessnaSystems.stopReason === 'huile') views.showViewLabel('Moteur arrêté : serré, faute d’huile');
    noteFailureStop(cessnaSystems.stopReason);
});
// Arrêt moteur dû à une panne programmée (lot 11, étape 3b) : au carnet (événement 'arret'). Seulement les arrêts des
// pannes (magnéto, huile, panne totale ; givrage sous la panne de givrage forcé) : un vol sans panne n'a rien de plus
const FAILURE_STOPS = { panne: 'moteur en panne', magneto: 'plus d’allumage sur la magnéto en panne', huile: 'moteur serré, faute d’huile', givrage: 'carburateur givré' };
function noteFailureStop(reason, side = null) {
    if (!FAILURE_STOPS[reason] || (reason === 'givrage' && !failures.failed('carbIce'))) return;
    const engine = side === null ? 'Moteur arrêté' : `Réacteur ${side ? 'droit' : 'gauche'} éteint`;
    logbook.noteEngineStop({ reason, ...(side === null ? {} : { side }), text: `${engine} : ${FAILURE_STOPS[reason]}` });
}
jetSystems.addEventListener('start', ({ detail }) => { if (systems === jetSystems) views.showViewLabel(`Réacteur ${detail.side ? 'droit' : 'gauche'} allumé`); });
// Panne programmée (lot 11, jetEngine) : réacteur éteint ; rallumage au JFS (poignée JFS, puis ENG CRANK) si la panne le
// permet ou une fois remise en état
jetSystems.addEventListener('stop', ({ detail }) => {
    if (systems === jetSystems && detail.reason === 'panne' && !controls.isCrashed()) {
        views.showViewLabel(`Réacteur ${detail.side ? 'droit' : 'gauche'} éteint (panne)`);
        noteFailureStop('panne', detail.side);
    }
});
// Pannes programmées (lot 11) : moteur arrêté (POH R44 II p. 3-2 : collectif en bas, autorotation), serré faute d'huile
heliSystems.addEventListener('stop', () => {
    if (systems !== heliSystems || controls.isCrashed()) return;
    if (heliSystems.stopReason === 'panne') views.showViewLabel('Moteur arrêté (panne) : collectif en bas, autorotation');
    else if (heliSystems.stopReason === 'huile') views.showViewLabel('Moteur arrêté : serré, faute d’huile. Collectif en bas, autorotation');
    noteFailureStop(heliSystems.stopReason);
});
heliSystems.addEventListener('start', () => {
    if (systems !== heliSystems) return;
    views.showViewLabel('Moteur démarré : embrayez (CLUTCH, touche T), puis montez le régime');
    r44Sound.play('starter', chaseView ? 0.8 : 0.5);
});

// Avion du joueur, et copie aux textures plus légères pour les avions garés et ceux des autres joueurs (suivi par
// l'écran de chargement ; un échec du réseau se réessaie). Préparé par tranches entre les images du menu (voir
// FrameBudget ; avant : ~110 ms d'un coup, l'image du menu figée d'autant)
function setupAircraft() {
    if (aircraftModel) return Promise.resolve();
    return loadAircraft().then(async ({ model, template, parts }) => {
        aircraftModel = model;
        propeller = parts.propeller;
        controlSurfaces = new ControlSurfaces(parts.pivots);
        gear = parts.gear ? new Gear(parts.gear, AIRCRAFT_SCALE) : null;
        setupPropellerBlur(propeller);
        airframe.add(model);
        await frameBudget.afterFrame();
        cockpit.fitInsideHull(model);                    // rien de la cabine ne traverse les flancs
        await frameBudget.nextSlice();
        const shell = await buildCabinShell(model);
        await frameBudget.nextSlice();
        cockpit.addCabinShell(shell);   // garnitures intérieures : l'envers de la carrosserie
        track('avion', 'Cabine (cabin.glb)', () => loadCabinParts(shell)).catch(() => {});   // carénages, aérateurs (Blender)
        cockpit.setWindshieldGlass(model);               // pluie sur la vitre du pare-brise
        setRegistration(model, atc.registration);
        paintAircraft(model, multiplayer.livery);
        cessnaLights.setOccluder(model);
        cessnaLights.setRudder(parts.pivots.rudder);
        worldLoading.singlePassTransparents(aircraft);   // (Cessna et sa cabine, voir singlePassTransparents)
        remotePlayers.setTemplate(template);
        // Avions garés : fusionnés (mergeStatic) aussitôt clonés, avec les matériaux d'origine du modèle ; leur peinture
        // (immatriculation, livrée), faite aux images suivantes, n'arrive jamais à l'écran : 9 textures peintes pour rien.
        // iPhone / iPad : plus peintes (mémoire rendue, même image). Ailleurs, gardée : sans elle, l'ordre de dessin de deux
        // objets à égalité changeait 1 pixel (identifiants des matériaux). Leur vraie livrée : récit US-050 de docs/backlog.md
        await airport.addParkedPlanes(template, WHEEL_HEIGHT, memoryLimited() ? () => { /* voir plus haut */ } : (plane, livery, registration) => {
            setRegistration(plane, registration);
            paintAircraft(plane, livery);
        });
        rebuildObstacles(); // + les avions garés
    });
}
track('avion', 'Cessna 172 (c172p.glb)', setupAircraft).catch(() => {});

// F-15 : modèle et cockpit chargés à la demande (choix au hangar, ou un autre joueur en F-15) : 11 Mo
let jetModel = null, jetLoading = null;
function setupJet() {
    if (jetModel) return Promise.resolve();
    if (!jetLoading) {
        markHeavyLoad('f15', true);   // (F-15 : ~11 Mo de modèles et cockpit, voir LOAD_MARK)
        setTimeout(() => {
            jetLoading?.finally(() => setTimeout(() => markHeavyLoad('f15', false), 3000)).catch(() => {});
        }, 0);
    }
    jetLoading ??= Promise.all([loadF15(), jetCockpit.load()]).then(async ([{ model }]) => {
        // iPhone : textures du cockpit du F-15 en 1024 au plus (2048 : 21 Mo -> 5 Mo), de l'extérieur en 512 (vu en
        // entier sur un petit écran : quelques centaines de pixels), avant leur premier envoi à la carte graphique
        if (memoryLimitedPhone()) await Promise.all([capTextureSize(model, 512), capTextureSize(jetCockpit.group, 1024)]);
        jetModel = model;
        jetFrame.add(model);
        // Armement visible : canon, pylônes, AIM-9 et AGM-65 sous les ailes (aussi sur les F-15 des autres joueurs)
        weapons.setStores(buildF15Stores(model));
        jetLights.setOccluder(model);
        paintF15(model, isF15Livery(multiplayer.livery) ? multiplayer.livery : savedJetLivery());
        remotePlayers.setJetTemplate(cloneF15(model));
        jetSound.unlock().catch(() => {});
        weapons.sounds.preload();   // (son du canon : enregistrement du M61A1, prêt dès la première rafale)
        jetCockpit.setNight(weather?.night ?? 0);
        jetCockpit.setExterior(chaseView);
        // Shaders et textures du F-15 et de son cockpit préparés tout de suite, en arrière-plan (au hangar, ou au menu en
        // multijoueur) : l'écran de chargement n'avait préparé que le Cessna, et la première image en F-15 figeait
        // ~0,7 s, puis ~8 s de petits à-coups (textures du cockpit envoyées à la carte graphique au fil des vues).
        // Extérieur dessiné une fois en plus (prepareHidden, 05/12/2026, cause K de docs/images-premier-vol.md) : le premier
        // dessin des pétales des tuyères (maillage à os) occupe ~90 ms le processus graphique de Chromium (variante
        // Direct3D) ; les F-15 des autres joueurs, copies de ce modèle, le faisaient en vol à leur arrivée (image de 100 à
        // 117 ms, Campagne, RTX 5070 Ti). Fait ici, au menu en multijoueur ou au hangar
        worldLoading.prepareHidden(jetFrame).catch(() => {});
        worldLoading.prepareForDisplay(jetCockpit.group).catch(() => {});
    }).catch((error) => {
        jetLoading = null;
        throw error;
    });
    return jetLoading;
}

// Préchargement d'un appareil que le joueur n'a pas demandé (07/12/2026, journal v650 : R44 préchargé en vol en F-15 au
// réveil du PC, réseau absent, 3 alertes fichier-echec) : ses fichiers sont marqués « arrière-plan » (Net.js
// setBackground) ; leur échec n'est qu'une info au diagnostic. Marque retirée quand l'appareil est demandé
// (setAircraftType) : le rechargement (promesse ratée oubliée par setupJet / setupHeli) donne alors une alerte s'il échoue
const AIRCRAFT_ASSETS = { f15: 'asset/f15/', r44: 'asset/r44/' };
function preloadInBackground(type) {
    if (type === aircraftType) return;   // (appareil piloté : déjà chargé, ou attendu)
    setBackground(AIRCRAFT_ASSETS[type]);
    (type === 'f15' ? setupJet() : setupHeli()).catch(() => {});
}

// R44 : extérieur, cockpit et animations chargés à la demande (choix au hangar, ou un autre joueur en R44) : ~6 Mo
let heliLoading = null;
function setupHeli() {
    if (heliCockpit.ready) return Promise.resolve();
    heliLoading ??= heliCockpit.load().then(() => {
        heliFrame.add(heliCockpit.exterior);
        heliLights.setOccluder(heliCockpit.model);
        paintR44(heliCockpit.model, isR44Livery(multiplayer.livery) ? multiplayer.livery : savedHeliLivery());
        heliCockpit.setRegistration(atc.registration);
        heliCockpit.setExterior(chaseView);
        heliCockpit.setNight(weather?.night ?? 0);
        heliLights.setNight(weather?.night ?? 0);
        remotePlayers.setHeliTemplate(heliCockpit.model, (group) => cloneR44(group));
        r44Sound.unlock().catch(() => {});
        worldLoading.prepareHidden(heliFrame).catch(() => {});   // (dessiné une fois aussi : voir setupJet)
        worldLoading.prepareForDisplay(heliCockpit.group).catch(() => {});
    }).catch((error) => {
        heliLoading = null;
        throw error;
    });
    return heliLoading;
}
function savedHeliLivery() {
    try {
        const id = localStorage.getItem('livree-r44');
        return isR44Livery(id) ? id : R44_DEFAULT_LIVERY;
    } catch {
        return R44_DEFAULT_LIVERY;
    }
}

// R44 : poignée des gaz (touches Y / U) et frein rotor (touche B, appareil posé) au pas de la physique ; sons et
// alarmes à chaque image
const GRIP_RATE = 0.35;   // part de la course de la poignée par seconde
// Au pas de la physique (controls.beforeTick) : poignée des gaz et frein rotor, sur l'état du calcul
function heliTick(dt) {
    const sys = heliSystems, model = heliModel;
    const grip = pilotKeys.mixtureKeys.KeyU - pilotKeys.mixtureKeys.KeyY;
    if (grip && !game.choosingSpawn) sys.setGrip(sys.grip + grip * GRIP_RATE * dt);
    model.rotorBrake = sys.rotorBrake = model.controls.brake > 0.5 && controls.isOnGround();
}
// Vne du jour du R44 (lot 14, E4 ; R44Limits.js : plaque du POH R44 II p. 2-9, p. 2-1) : altitude-pression (QNH du jour,
// colonne d'air de la météo), température de l'air du modèle de vol, masse de l'instance, moteur qui n'entraîne plus le
// rotor (autorotation : Vne moteur coupé). Rend { power, engineOff, vne, autorotation } (KIAS ; null : vol interdit)
function heliSpeedLimits() {
    const altitude = controls.getAltitude(), deltaT = heliModel.temperatureOffset ?? 0;
    return r44SpeedLimits({
        pressureAltitudeFt: pressureAltitude(altitude, wind.qnh, deltaT) / 0.3048,
        oatC: isa(altitude, deltaT).temperature - 273.15,
        massKg: heliModel.mass,
        engineOff: r44Autorotating({ running: heliSystems.running, enginePercent: heliSystems.enginePercent, rotorPercent: heliModel.rotorPercent }),
    });
}
function updateHeli(delta = 0) {
    const sys = heliSystems, model = heliModel;
    // Bout de la poutre arraché par les pales (US-153) : il se détache au contact et tombe jusqu'au sol (R44Tailboom) ;
    // caché au menu et au choix du départ, remis en place au départ suivant ; pas au rejeu ; feu blanc de queue perdu
    const tailboom = heliCockpit.tailboom;
    if (tailboom) {
        const cut = model.tailboomCut && !replay;
        if (cut !== tailboom.detached) heliLights.setLost((light) => light.base.z > tailboom.cut, cut);
        tailboom.sync(cut, {
            world: aircraft.parent, velocity: model.velocity, delta,
            groundAt: (x, z) => Math.max(terrain.heightAt(x, z), airport.platformAt?.(x, z) ?? -Infinity),
            visible: heliFrame.visible && !game.inMenu && !game.choosingSpawn,
        });
    }
    const quiet = controls.isCrashed() || game.choosingSpawn || game.inMenu;
    const volume = quiet ? 0 : (chaseView ? 1 : 0.7) * spawnUi.spawnFade * spawnUi.spawnFade;
    r44Sound.setCabin(!chaseView);
    const warn = sys.warnings;
    r44Sound.update({
        engineRpm: sys.rpm, running: sys.running, cranking: sys.cranking, rotorRpm: model.rotorRpm,
        load: THREE.MathUtils.clamp(model.rotorThrust / (model.mass * 9.81), 0, 1.3) * 0.8,
        // Claquement des pales : descente dans son propre sillage, arrondi (forte traction), anneaux tourbillonnaires
        slap: THREE.MathUtils.clamp(-model.velocity.y / 6, 0, 1) * 0.6 + model.vortexRing * 0.6 + Math.max(0, model.loadFactor - 1.2),
        speed: model.airspeed, horn: warn.lowRpmHorn && !quiet,
        // (avertisseur de survitesse du rotor, lot 14, E6 : POH p. 3-11)
        overspeed: warn.overspeed && !quiet,
        // (coups du moyeu contre le mât avant sa rupture : D41, décision de Milan du 11/12/2026)
        mast: model.mastContact ?? 0,
        // (poutre coupée par les pales : rotor déséquilibré, US-153)
        boom: model.tailboomCut,
    }, volume);
}

// Verrière du F-15 : ouverte (1) ou fermée (0), elle s'ouvre / se ferme en ~5 s (vérin) ; position transmise aux
// autres joueurs. Ouverte seulement au sol, à moins de 40 kt (au-delà, elle se referme)
let jetCanopy = 0, jetCanopyOpen = false;
let jetGearWas = 1, jetSpeedbrakeWas = false;
const CANOPY_TIME = 5;

// Chaque image, en F-15 : poussée des réacteurs et masse (carburant) aussi au pas de la physique (jetTick), animation de l'avion,
// verrière, bruits du train et de l'aérofrein
// (au pas de la physique, controls.afterTick, juste après les systèmes : poussée du pas suivant ; avant le 03/12/2026,
// recopiées une fois par image, d'où une image de retard de la poussée sur la manette)
function jetTick() {
    const model = controls.model;
    model.jetThrust = controls.isCrashed() ? 0 : jetSystems.thrust;
    model.mass = F15.emptyMass + jetSystems.fuelKg;
}
function updateJet(delta) {
    const model = controls.model;
    jetTick();
    // Verrière : la commande suit l'interrupteur des systèmes (ouverte au parking) ; refermée en roulant vite
    jetCanopyOpen = jetSystems.switches.canopy;
    if (jetCanopyOpen && (!controls.isOnGround() || controls.getSpeed() > 20)) jetSystems.switches.canopy = jetCanopyOpen = false;
    // Hangar, menu, choix du départ, arrivée sur le départ (son qui monte) : verrière, train et aérofrein prennent
    // directement leur position, sans bruit (avant : à l'arrivée au hangar, la verrière s'ouvrait en jouant le vérin)
    // (au hangar, la verrière s'anime quand même, en silence : elle se ferme après le choix du F-15, voir openHangar)
    const quiet = game.choosingSpawn || game.inMenu || spawnUi.spawnFade < 1 || controls.isCrashed();
    const canopyBefore = jetCanopy;
    jetCanopy = quiet && !game.inHangar ? (jetCanopyOpen ? 1 : 0)
        : THREE.MathUtils.clamp(jetCanopy + (jetCanopyOpen ? 1 : -1) * delta / CANOPY_TIME, 0, 1);
    const volume = quiet ? 0 : chaseView ? 0.8 : 0.6;
    if ((canopyBefore === 0 && jetCanopy > 0) || (canopyBefore === 1 && jetCanopy < 1)) jetSound.play('canopy-trans', volume * 0.6);
    if (canopyBefore > 0 && jetCanopy === 0) jetSound.play('canopy-close2', volume);
    // Train : bruit de la manœuvre, puis des trappes ; les phares suivent (sur la jambe avant)
    const gear = model.gearPosition;
    // (bruit de la manœuvre elle-même : boucle de JetSound, voir gearMoving plus bas)
    if ((jetGearWas < 1 && gear === 1) || (jetGearWas > 0 && gear === 0)) {
        jetSound.play('gear-door-close', volume);
        applyLights();
    }
    // Phares éteints dès que la jambe commence à rentrer (avant : seulement une fois rentrée, leurs halos et faisceaux
    // restaient en l'air sous le nez pendant la manœuvre)
    if (jetGearWas === 1 && gear < 1) applyLights();
    jetGearWas = gear;
    if (model.speedbrakeOut !== jetSpeedbrakeWas) {
        jetSpeedbrakeWas = model.speedbrakeOut;
        jetSound.play('air-brakes', volume * 0.7);
    }
    if (quiet) model.speedbrake = model.speedbrakeOut ? 1 : 0;
    if (!jetModel) return;
    const inputs = controls.getInputs();
    // Entrées d'air : commande du calculateur (Mach, incidence, au sol, pression hydraulique : réacteurs tournants, moins
    // un circuit en panne, JetSystems.hydraulicPressure), suivie par les vérins (voir inletSchedule)
    const hydraulics = jetSystems.hydraulicPressure;
    moveInlets(jetInlet, inletSchedule({ mach: model.mach, alphaDeg: THREE.MathUtils.radToDeg(model.alpha),
        onGround: controls.isOnGround(), hydraulics, airspeed: model.airspeed }), delta);
    // Crosse d'appontage (carte Mer : touche 9 en réaliste, avec le train en arcade) : sort ou rentre en ~1,5 s
    jetHook = THREE.MathUtils.clamp(jetHook + (carrier.carrierOps.hook ? 1 : -1) * delta / 1.5, 0, 1);
    animateF15(jetModel, {
        pitch: inputs.pitch, roll: inputs.roll, yaw: inputs.yaw, flaps: controls.getFlaps(), speedbrake: model.speedbrake,
        canopy: jetCanopy, gear, steer: THREE.MathUtils.clamp(inputs.yaw + inputs.roll * 0.5, -1, 1),
        wheelSpeed: controls.getSpeed(), onGround: controls.isOnGround(),
        n2: jetSystems.engines.map((e) => e.n2), ab: jetSystems.engines.map((e) => e.ab), time: clock.elapsedTime,
        inlet: jetInlet.inlet, ramp4: jetInlet.ramp4, hook: jetHook,
    }, delta);
}
// F-15 rejoué : train, gouvernes, aérofrein et tuyères d'après l'échantillon (avant le 01/12/2026, figé dans son état du
// lancement du rejeu : train rentré pendant tout le rejeu, au sol compris)
function animateReplayJet(delta) {
    const model = controls.model, inputs = controls.getInputs(), engines = logbook.replayJetEngines();
    animateF15(jetModel, {
        pitch: inputs.pitch, roll: inputs.roll, yaw: inputs.yaw, flaps: controls.getFlaps(), speedbrake: model.speedbrake ?? 0,
        canopy: 0, gear: model.gearPosition, steer: 0, wheelSpeed: controls.getSpeed(), onGround: controls.isOnGround(),
        n2: engines.map((e) => e.n2), ab: engines.map((e) => e.ab), time: clock.elapsedTime,
        inlet: jetInlet.inlet, ramp4: jetInlet.ramp4, hook: jetHook,
    }, delta);
}
const jetInlet = { inlet: INLET_MAX, ramp4: INLET_MAX };   // position des entrées d'air (degrés), voir inletSchedule
let jetHook = 0;   // crosse d'appontage (0 rentrée -> 1 sortie)

// Train (touche Y, poignée du cockpit) ; aérofrein (touche U, bouton de la manette des gaz)
function toggleGear() {
    const model = controls.model;
    if (!model.setGear(!model.gearDown)) {
        if (model.onGround) views.showViewLabel('Train : impossible de le rentrer au sol');
        return;
    }
    views.showViewLabel(model.gearDown ? 'Train : sortie' : 'Train : rentrée');
}
function toggleSpeedbrake() {
    controls.model.speedbrakeOut = !controls.model.speedbrakeOut;
    views.showViewLabel(controls.model.speedbrakeOut ? 'Aérofrein sorti' : 'Aérofrein rentré');
}

// Commandes du cockpit du F-15 (voir F15Cockpit.js : CONTROLS) et de la tablette
function jetCommand(name, step = 1) {
    const sys = jetSystems;
    if (name === 'jfs') sys.pullJfs();
    else if (name === 'crank') sys.crankEngine(step < 0 ? 0 : 1);
    else if (name === 'crankL') sys.crankEngine(0);
    else if (name === 'crankR') sys.crankEngine(1);
    else if (name === 'gear') toggleGear();
    else if (name === 'speedbrake') toggleSpeedbrake();
    else if (name === 'canopy') {
        if (!sys.switches.canopy && (!controls.isOnGround() || controls.getSpeed() > 20)) {
            views.showViewLabel('Verrière : seulement au sol, presque arrêté');
            return;
        }
        sys.toggle('canopy');
    } else if (name === 'lights') {
        // Phares (interrupteur à 3 positions) : éteints -> roulage -> atterrissage
        const { land, taxi } = sys.switches;
        Object.assign(sys.switches, !land && !taxi ? { taxi: true, land: false } : taxi && !land ? { taxi: false, land: true } : { taxi: false, land: false });
        sys.toggle('_');   // (prévient les feux)
    } else if (name === 'caution') {
        jetCockpit.acknowledgeCaution();
        f15Warnings.acknowledge();
    } else if (name === 'gearSilence') f15Warnings.silenceGear();
    else if (name === 'vsdRange') {
        // Écran radar : moitié gauche = échelle plus courte, droite = plus longue
        jetCockpit.displays.stepRange(step < 0 ? -1 : 1);
        views.showViewLabel(`Radar : ${[10, 20, 40, 80, 160][jetCockpit.displays.range]} NM`);
    }
    else if (name === 'strobe') {
        sys.switches.beacon = !sys.switches.strobe;
        sys.toggle('strobe');
    } else sys.toggle(name);
}

// Livrée du F-15 choisie la dernière fois (mémorisée à part de celle du Cessna)
function savedJetLivery() {
    try {
        const id = localStorage.getItem('livree-f15');
        return isF15Livery(id) ? id : F15_DEFAULT_LIVERY;
    } catch {
        return F15_DEFAULT_LIVERY;
    }
}

// Changement d'avion (hangar) : modèle, cabine, systèmes, modèle de vol, sons, caméras, livrée. F-15 : chargé à la
// première demande. L'avion repart du hangar, éteint (voir openHangar)
// Appareil piloté (extérieur et cockpit) prêt pour le vol : voir prepareAircraft (js/sim/WorldLoading.js)
// Puis le bouclier de l'avion piloté (multijoueur, js/sim/Combat.js) : caché jusqu'au décollage, il était dessiné pour la
// première fois en vol (+0,3 à +15,8 s en partie à plusieurs, 05/12/2026 ; docs/images-premier-vol.md, cause K). Préparé
// comme un objet caché (prepareHidden), parents montrés le temps du premier dessin : parmi les racines de prepareAircraft,
// il restait dessiné pour la première fois en vol avec le Cessna du départ sur Campagne (avion caché à ce moment : supposé)
// night : variantes de nuit faites ici si l'avion est montré (sous l'écran de chargement, il est caché : rien de fait) ;
// faux au hangar : faites ensuite en tâche de fond, voir nightLightsInBackground (js/sim/WorldLoading.js)
async function prepareCurrentAircraft({ night = true } = {}) {
    await worldLoading.prepareAircraft([aircraftType === 'f15' ? jetFrame : aircraftType === 'r44' ? heliFrame : airframe, cockpit.group], 8000, { night });
    await worldLoading.prepareHidden(combat.shieldMesh);
}

async function setAircraftType(type) {
    type = type === 'f15' || type === 'r44' ? type : 'c172';
    // Le dernier appareil demandé l'emporte : un F-15 ou un R44 encore en chargement (dernier appareil de la session
    // précédente, repris au lancement) ne remplace plus le Cessna choisi entre-temps (avant le 01/12/2026, une leçon
    // lancée pendant ce chargement se déroulait en F-15)
    const request = setAircraftType.requests = (setAircraftType.requests ?? 0) + 1;
    if (AIRCRAFT_ASSETS[type]) setBackground(AIRCRAFT_ASSETS[type], false);
    if (type === 'f15') await setupJet();
    if (type === 'r44') await setupHeli();
    if (request !== setAircraftType.requests) return;
    const jet = type === 'f15', heli = type === 'r44', cessna = type === 'c172';
    const changed = type !== aircraftType;
    aircraftType = type;
    try { localStorage.setItem('avion', type); } catch { /* stockage indisponible */ }
    const profile = AIRCRAFT_PROFILES[type];
    airframe.visible = cessna;
    jetFrame.visible = jet;
    heliFrame.visible = heli;
    if (!heli && heliCockpit.tailboom?.detached) {   // (bout de la poutre arraché, US-153 : remis en place)
        heliCockpit.tailboom.restore();
        heliLights.setLost(() => true, false);
    }
    cessnaCockpit.group.visible = cessna;
    jetCockpit.group.visible = jet;
    heliCockpit.group.visible = heli;
    cockpit = jet ? jetCockpit : heli ? heliCockpit : cessnaCockpit;
    systems = jet ? jetSystems : heli ? heliSystems : cessnaSystems;
    aircraftLights = jet ? jetLights : heli ? heliLights : cessnaLights;
    landingLight = jet ? jetLandingLight : heli ? heliLandingLight : cessnaLandingLight;
    taxiLight = jet ? jetTaxiLight : heli ? heliTaxiLight : cessnaTaxiLight;
    // Le phare de l'avion caché s'éteint (une lumière allumée, même cachée, compte)
    for (const light of [cessnaLandingLight, cessnaTaxiLight, jetLandingLight, jetTaxiLight, heliLandingLight, heliTaxiLight]) light.visible = false;
    // Modèle de vol : hélicoptère (HeliModel) ou avion (FlightModel, ou RigidBodyModel : voir planeModelFor), qui reprend
    // l'environnement de l'autre
    controls.useModel(heli ? heliModel : planeModelFor(type));
    // (collectif : levé ou baissé plus doucement que les gaz d'un avion ; 0,3 avant : 3,3 s d'une butée à l'autre, trop
    // lent pour arrondir ou remonter vite)
    controls.throttleRate = heli ? 0.55 : 1;
    if (heli) controls.parkingBrake = false;  // (patins : pas de frein de parc ; B serre le frein rotor)
    WHEEL_HEIGHT = profile.wheelHeight;
    controls.minAltitude = WHEEL_HEIGHT;
    COCKPIT_POSITION.copy(profile.cockpitPosition);
    CABIN_SCALE = profile.cabinScale;
    COCKPIT_TILT = profile.cockpitTilt;
    CHASE_DISTANCE = profile.chaseDistance;
    CHASE_PITCH = profile.chasePitch;
    CHASE_TARGET.copy(profile.chaseTarget);
    // Modèle de vol de l'avion : caractéristiques de l'avion ; il repart de zéro (volets, trim, train)
    if (!heli) {
        const model = controls.model;
        model.aircraft = jet ? jetFlight : CESSNA_172;
        model.rotateSpeed = model.aircraft.rotateSpeed;
        model.flapLevel = Math.min(model.flapLevel, model.aircraft.flapLevels.length - 1);
        model.gearDown = true;
        model.gearPosition = 1;
        model.speedbrakeOut = false;
        model.speedbrake = 0;
        model.cgOffset = 0;
    }
    jetGearWas = 1;
    // Caméras de la cabine
    views.CABIN_VIEWS = jet ? views.F15_VIEWS : heli ? views.R44_VIEWS : views.CESSNA_VIEWS;
    views.VIEW_ORDER = jet ? views.VIEW_ORDER_F15 : heli ? views.VIEW_ORDER_R44 : views.VIEW_ORDER_C172;
    views.PILOT_EYE.copy(cockpit.eye);
    if (changed) views.recenterCamera();
    // Contrôleurs, multijoueur, livrée
    atc.aircraftType = profile.atcType;
    multiplayer.aircraft = type;
    mainMenuUi.refreshLiveryOptions();
    let saved = null;
    try { saved = localStorage.getItem(jet ? 'livree-f15' : heli ? 'livree-r44' : 'livree'); } catch { /* stockage indisponible */ }
    mainMenuUi.setLivery(saved ?? (jet ? F15_DEFAULT_LIVERY : heli ? R44_DEFAULT_LIVERY : DEFAULT_LIVERY), false);
    updateView();
    applyLights();
    spawnUi.updateAircraftChoice();
    document.dispatchEvent(new CustomEvent('aircraft-change', { detail: type }));
}

// Hélice en rotation : les pales s'estompent et un disque flou apparaît (comme vu de la cabine d'un vrai avion,
// au lieu d'une pale qui saute d'une position à l'autre à chaque image)
function setupPropellerBlur(propeller) {
    propeller.traverse((child) => {
        if (!child.isMesh) return;
        child.material = child.material.clone(); // estompées sans toucher le reste de l'avion
        child.material.transparent = true;
        propellerParts.add(child);
    });
    propeller.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(propeller);
    // Rayon réel des pales (la boîte englobante d'une pale en biais le sous-estime)
    let radius = 0;
    propeller.traverse((child) => {
        const position = child.isMesh && child.geometry.attributes.position;
        for (let i = 0; position && i < position.count; i++) radius = Math.max(radius, Math.hypot(position.getX(i), position.getY(i)));
    });
    propellerDisc = new THREE.Mesh(
        new THREE.CircleGeometry(radius, 48),
        new THREE.MeshBasicMaterial({ color: 0x1a1a1a, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
    );
    propellerDisc.position.z = propeller.worldToLocal(box.getCenter(new THREE.Vector3())).z;
    propeller.add(propellerDisc);
    propellerParts.add(propellerDisc);
}

function updatePropeller(delta) {
    if (!propeller) return;
    const spin = controls.isCrashed() ? 0 : systems.rpm / 2700 * 100; // rad/s (vitesse d'affichage, pas réelle)
    propeller.rotation.z += spin * delta;
    const blur = THREE.MathUtils.clamp((spin - 8) / 20, 0, 1);   // au ralenti (~800 tr/min), déjà un disque flou
    propellerDisc.material.opacity = 0.15 * blur; // à peine visible, comme une vraie hélice lancée
    for (const part of propellerParts) {
        if (part === propellerDisc) continue;
        part.material.opacity = 1 - 0.8 * blur;
        // Pales en rotation : pas d'ombre (d'une image à l'autre, leur ombre sautait sur le capot, le pare-brise et le
        // tableau). Le cône, rond, garde la sienne
        if (part.name !== 'Spinner') part.castShadow = blur < 0.05;
    }
}

// Vue cabine / vue extérieure (bouton ou touche V)
const viewButton = document.getElementById('vue');

function updateView() {
    // L'avion reste entier en vue cabine (aile, capot et hélice vus par les vitres ; l'extérieur du fuselage ne se
    // voit pas de l'intérieur) ; l'intérieur reste affiché en vue extérieure : on le voit à travers les vitres
    cockpit.setExterior(chaseView);
    aircraftLights.setCabinView(!chaseView);
    camera.fov = chaseView ? CAM_FOV : COCKPIT_FOV;
    camera.updateProjectionMatrix();
    viewButton.textContent = chaseView ? 'Vue cabine' : 'Vue extérieure';
    // (image entièrement nouvelle : historiques du lissage temporel et des nuages repris de zéro, sans fantômes)
    graphics.resetTemporal();
    updateCabinOverlay();
}

// Objets transparents de l'avion piloté vus de la cabine (verrière et pare-brise du F-15, vitres et pare-brise du Cessna,
// bulle du R44, verres des instruments, disques d'hélice et de rotor) : sans écriture de profondeur, ils manquaient dans
// la profondeur de la scène, et face à un nuage ou dedans la passe des nuages volumiques les recouvrait comme s'ils étaient
// au fond (verre disparu, rétroviseur fantôme ; relevé du 02/12/2026, tools/cabine-transparents.mjs). En vue cabine, ils
// sont dessinés après les nuages, comme le HUD du F-15 (Overlay.js). En vue extérieure, rendus à la scène : dessinés après
// les nuages, les vitres d'un avion entré dans un nuage flotteraient devant lui. Refait au changement de vue et d'appareil,
// et toutes les 2 s en cabine (cabines et modèles chargés en arrière-plan, livrées)
const cabinOverlay = new Set();
let cabinOverlayAt = 0;
function updateCabinOverlay() {
    cabinOverlayAt = performance.now();
    const wanted = new Set();
    if (!chaseView) {
        aircraft.traverse((o) => {
            if (!o.isMesh || (isOverlay(o) && !cabinOverlay.has(o))) return;   // (HUD du F-15 : toujours après les nuages)
            const materials = Array.isArray(o.material) ? o.material : [o.material];
            if (materials.some((mat) => mat?.transparent && !mat.depthWrite)) wanted.add(o);
        });
    }
    for (const o of cabinOverlay) if (!wanted.has(o)) { unmarkOverlay(o); cabinOverlay.delete(o); }
    for (const o of wanted) if (!cabinOverlay.has(o)) { markOverlay(o); cabinOverlay.add(o); }
}

// Balisage allumé par le pilote (lot 15, PCL, js/RunwayLights.js) : la nuit, tour fermée, le balisage de chaque terrain
// (feux de piste et de taxiway, PAPI) est éteint ; 3 coups d'alternat (touche N, bouton PARLER de la tablette) sur la
// fréquence de la Tour du terrain le plus proche : brillance 2/4, 5 coups : 4/4, 7 coups : éteint (AD 2 LFMA.23.2), pour
// 15 min. Émetteur alimenté (Cessna : NAV/COM du micro choisi). Le jour, le balisage reste allumé et discret
const runwayPcl = new Map();   // aérodrome -> PilotLighting
const pclFor = (field) => {
    if (!runwayPcl.has(field)) runwayPcl.set(field, new PilotLighting());
    return runwayPcl.get(field);
};
function pressMic() {
    if (game.inMenu || game.inHangar || game.choosingSpawn || replay) return false;
    const mic = avionics.audio.mic === 'com2' ? 'com2' : 'com1';
    if (systems === cessnaSystems && !avionics.powered(systems)[mic === 'com1' ? 'navcom1' : 'navcom2']) return false;
    const field = airport.nearest(aircraft.position.x, aircraft.position.z);
    const tower = field.config?.carrier ? null : field.aerodrome?.frequencies?.tower;
    if (!tower || Math.round(parseFloat(tower) * 1000) !== avionics[mic].active) return false;
    pclFor(field).click(simClock);
    return true;
}
function updateRunwayLighting() {
    for (const field of airport.list) {
        if (field.config?.carrier) continue;
        const pcl = pclFor(field);
        const level = pcl.update(simClock);
        if (pcl.decided) {
            multiplayer.sendPcl(field.id, pcl.decided.level, pcl.decided.seconds);
            pcl.decided = null;
        }
        if (level !== field.runwayLighting) field.setRunwayLighting(level);
    }
}
// Balisage allumé ou éteint par un autre joueur (ses coups d'alternat) : même état ici, pour la durée restante
multiplayer.addEventListener('pcl', ({ detail }) => {
    const field = airport.list.find((f) => f.id === detail.field && !f.config?.carrier);
    if (field) pclFor(field).set(detail.level, simClock + detail.seconds);
});
// Rappel à la tombée de la nuit : balisage éteint tant que personne ne l'allume
function runwayLightingHint() {
    const field = airport.nearest(aircraft.position.x, aircraft.position.z);
    const tower = field.config?.carrier ? null : field.aerodrome?.frequencies?.tower;
    if (!tower || field.runwayLighting > 0) return;
    views.showViewLabel(`Balisage éteint : 3 coups d'alternat (touche N) sur ${tower} l'allument, 5 en pleine brillance, 7 l'éteignent`);
}

// Vues et regard : vues de cabine préréglées, orbite, souris, doigts, leviers, zoom : ./js/sim/CameraControls.js
const views = installCameraControls(S);

// État du jeu (js/GameState.js) : game.inMenu (menu principal affiché, voir openMainMenu), game.inHangar (avion présenté
// au hangar, voir openHangar), game.choosingSpawn (choix du départ en cours : pas encore d'avion dans le monde ; la caméra
// survole lentement l'aérodrome)
const game = new GameState();
// Lancement : l'écran de chargement (index.html, #chargement, classe « demarrage ») couvre le menu principal jusqu'à ce
// que ses premières images soient là : première image 3D dessinée (elle attend la compilation de ce qui est déjà dans la
// scène, voir holdUncompiled), plus rien en préparation (warmUp), puis MENU_COVER_STEADY ms d'images d'affilée sans trou
// de plus de MENU_COVER_GAP ms. Avant, le menu s'affichait tout de suite sur une page sans fond 3D (il arrivait ~1,3 s
// plus tard), et à la première visite une image de 170 à 350 ms le figeait juste après (Chromium compile ses programmes
// de dessin des canvas ; relevé du 29/11/2026, voir tools/mesure-menu.mjs) : les deux se passent maintenant derrière
// l'écran. Filet : le menu s'affiche au plus tard MENU_COVER_MAX ms après le lancement, prêt ou non (jamais bloqué).
// Mode test (rendu logiciel : toutes les images dépassent 50 ms) : première image et préparation finie seulement.
// Relevé : esmeDebug.menuCover (pour les mesures de tools/mesure-menu.mjs).
// Première visite seulement : le joueur qui revient (caches des shaders chauds) n'avait aucune saccade, et l'écran le
// faisait attendre 4,5 s au lieu de 0,55 s. Marqueur localStorage MENU_SEEN_KEY posé à la fin « prêt » ; présent,
// index.html cache l'écran avant même sa première image (html.menu-vu) et le menu s'affiche tout de suite (fond 3D
// ensuite, comme avant). Mode test : chaque contexte de navigateur part d'un profil neuf (couvert) ; page rechargée
// après une première visite : non couverte.
// Mesure du 29/11/2026 (tools/mesure-menu-serie.mjs, RTX 5070 Ti, 3 lancements par mode, 30 s après le menu) : première
// visite, avant 1 image de 104 à 355 ms par lancement, après aucune image de plus de 50 ms, menu à 4,9-5,0 s avec son
// fond 3D (au lieu de 0,6-0,8 s sans lui) ; joueur qui revient : menu à 0,53-0,54 s comme avant (0,53-0,58 s)
const MENU_SEEN_KEY = 'esme-menu-vu';
const MENU_COVER_MAX = 8000;      // ms après le lancement du simulateur
const MENU_COVER_STEADY = TEST_MODE ? 0 : 400;        // ms d'images régulières avant d'afficher le menu
const MENU_COVER_GAP = TEST_MODE ? Infinity : 50;     // ms : plus long écart toléré entre deux images pendant ce temps
const MENU_COVER_FRAMES = 3;      // images au moins dans ce temps
// (écran du lancement affiché par index.html : première visite ; caché, ou devenu celui de la partie : rien à couvrir)
const menuCoverScreen = document.getElementById('chargement');
const menuCover = { active: !menuCoverScreen.hidden && menuCoverScreen.classList.contains('demarrage'), since: performance.now(),
    firstDraw: null, steadySince: null, frames: 0, last: null, resets: 0, end: null, reason: null };
if (menuCover.active) setTimeout(() => warmup.endMenuCover('délai maximal'), MENU_COVER_MAX);
// Caméra : choix du départ, poursuite, cabine, crash (updateCamera) : ./js/sim/Camera.js
const cameraRig = installCamera(S);

// Le canvas est dimensionné par la grille CSS : on adapte le rendu à sa taille réelle
let resizeWaiting = false;
function resize() {
    const width = view.clientWidth, height = view.clientHeight;
    if (width === 0 || height === 0) return;
    // Compilation de shaders en cours (voir checkNewShaders) : redimensionné à sa fin. Le canvas redimensionné est vide et
    // le dessin attend la compilation : l'écran restait noir jusqu'à plusieurs secondes (au départ, la barre de menus
    // qui apparaît redimensionne le canvas, pendant que ce qui vient d'apparaître se compile). D'ici là, l'image
    // d'avant reste affichée, étirée à la nouvelle taille
    if (shaderWarmup) {
        if (!resizeWaiting) {
            resizeWaiting = true;
            shaderWarmup.then(() => {
                resizeWaiting = false;
                resize();
            });
        }
        return;
    }
    renderer.setSize(width, height, false);
    graphics.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    // Le canvas redimensionné est vide : on redessine tout de suite (sinon éclair noir jusqu'à l'image suivante). Pas
    // avant la première compilation des shaders en arrière-plan
    if (weather && sceneObjects >= 0 && !warmup.holdUncompiled()) graphics.render();
}
new ResizeObserver(resize).observe(view);
resize();

// Construction de la scène à partir du modèle de données (data/)
// Réglage "Arbres et décor" : n'affiche qu'une partie des exemplaires (ceux de objet.csv d'abord)
function applyDecorDensity() {
    const classic = decorStyle === 'classique';
    for (const group of decorGroups) {
        const count = Math.max(1, Math.round(group.total * decorDensity));
        group.hidden = CLASSIC_ASSETS.has(group.codeType) && !classic;
        for (const mesh of group.meshes) {
            mesh.count = count;
            mesh.visible = !group.hidden;
        }
    }
    scenery.setDensity(decorDensity);
    scenery.setVisible(!classic && !SEA);
    if (!classic && !SEA) buildScenery().then(rebuildObstacles, () => { /* échec : voir l'écran de chargement */ });
    rebuildObstacles();
}

// Forêts et villages (Scenery.js, arbres générés : plusieurs secondes) : suivis par l'écran de chargement, avec leur
// avancement. Seulement s'ils sont affichés (réglage « Décor ») : en style classique, rien n'est construit
let sceneryLoading = null;
function buildScenery() {
    if (!sceneryLoading) {
        sceneryLoading = track('decor', 'Forêts et villages (arbres générés)', () => scenery.build(), { weight: 6 });
        scenery.onProgress = (fraction, sub) => progress(sceneryLoading.item, fraction, sub);   // (sous-étape : US-173)
        sceneryLoading.catch(() => {});
    }
    return scenery.build();
}

// Obstacles : bâtiments et avions de l'aéroport, et seulement le décor affiché (pas de crash contre un arbre invisible)
function rebuildObstacles() {
    controls.obstacles = [...airport.obstacles];
    for (const group of decorGroups) {
        if (group.hidden) continue;
        const count = group.meshes[0]?.count ?? group.total;
        controls.obstacles.push(...group.obstacles.slice(0, count));
    }
    if (scenery.group.visible) controls.obstacles.push(...scenery.obstacles);
    if (city) controls.obstacles.push(...city.obstacles);   // (immeubles et tours de la ville)
}

// Données (CSV) puis un modèle OBJ par type d'objet, chacun suivi par l'écran de chargement (nouvel essai possible)
async function buildWorld() {
    const [types, objets] = await Promise.all([
        loadCSV('data/type objet.csv'),
        loadCSV('data/objet.csv'),
    ]);

    for (const type of types) {
        const asset = ASSETS[type.codeType];
        if (!asset) {
            console.warn(`Pas d'asset pour le type ${type.codeType}`);
            continue;
        }

        // Objets positionnés dans objet.csv, puis complétés aléatoirement jusqu'à "nombre"
        const placed = objets.filter((o) => o.codeType === type.codeType);
        const nombre = Math.max(parseInt(type.nombre, 10) || 0, placed.length);
        const ref = placed[0];
        const scale = ref ? [ref.scalex, ref.scaley, ref.scalez].map(Number) : DEFAULT_SCALE;

        // (construction chronométrée, US-149 : chargeur du décor, voir OffFrameWork.js)
        track('decor', `${asset.split('/').pop()}.obj`, () => loader.loadAsync(asset).then(offFrameWork.wrap(`chargeur ${asset.split('/').pop()}.obj`, (obj) => {
            if (decorGroups.some((group) => group.codeType === type.codeType)) return;   // (déjà là)
            // Position, orientation et taille de chaque exemplaire
            const placement = new THREE.Object3D();
            const matrices = [];
            // Autant d'exemplaires tirés au hasard autour de chaque autre aérodrome (même place relative)
            const random = Math.max(0, nombre - placed.length), total = nombre + random * (airport.list.length - 1);
            for (let i = 0; i < total; i++) {
                const o = placed[i];
                const field = i < nombre ? airport.main : airport.list[1 + Math.floor((i - nombre) / random)];
                const origin = field.toWorld(0, 0);
                placement.rotation.set(0, 0, 0);
                if (o) {
                    placement.scale.set(Number(o.scalex), Number(o.scaley), Number(o.scalez));
                    placement.position.set(Number(o.x), Number(o.y), Number(o.z));
                    placement.position.y += terrain.heightAt(placement.position.x, placement.position.z);
                } else {
                    placement.scale.set(...scale);
                    // Rien sur l'aérodrome (piste, parking, bâtiments)
                    let x, z;
                    do {
                        x = origin.x + Math.random() * WORLD_SIZE - WORLD_SIZE / 2;
                        z = origin.z + Math.random() * WORLD_SIZE - WORLD_SIZE / 2;
                    } while (airport.contains(x, z, 30) || terrain.lakeAt(x, z, 10) || city?.contains(x, z, 30));
                    // Légèrement enfoncé pour ne pas flotter sur les pentes
                    placement.position.set(x, terrain.heightAt(x, z) - 0.5, z);
                    placement.rotation.y = Math.random() * Math.PI * 2;
                }
                placement.updateMatrix();
                matrices.push(placement.matrix.clone());
            }

            // Instanciation : tous les exemplaires d'un même objet sont dessinés en un seul appel
            // (au lieu d'un appel par objet et par matériau : des centaines d'appels en moins à chaque image)
            obj.updateMatrixWorld(true);
            const instanceMatrix = new THREE.Matrix4();
            const group = { meshes: [], total: matrices.length, obstacles: [], codeType: type.codeType };
            obj.traverse((child) => {
                if (!child.isMesh) return;
                const instances = new THREE.InstancedMesh(child.geometry, child.material, matrices.length);
                matrices.forEach((matrix, i) => instances.setMatrixAt(i, instanceMatrix.multiplyMatrices(matrix, child.matrixWorld)));
                instances.computeBoundingSphere();
                instances.castShadow = !SOFT_OBJECTS.has(type.codeType); // les fleurs : ombre invisible, inutile
                scene.add(freezeStatic(instances));   // (à l'identité : les exemplaires sont dans les instances)
                if (DETAILED_OBJECTS.has(type.codeType)) detailedObjects.push(instances);
                group.meshes.push(instances);
            });

            if (!SOFT_OBJECTS.has(type.codeType)) {
                const box = new THREE.Box3().setFromObject(obj);
                group.obstacles = matrices.map((matrix) => box.clone().applyMatrix4(matrix));
            }
            decorGroups.push(group);
            applyDecorDensity();
        }))).catch(() => {});
    }
}

// (en mer : ni arbres ni maisons ; Provence : décor d'après l'occupation du sol réelle seulement, le décor des CSV est
// placé autour d'ESME)
if (!SEA && !PROVENCE) track('decor', 'Données du décor (data/*.csv)', buildWorld).catch(() => {});
// Carte « Provence » : routes, voies ferrées et rivières (OpenStreetMap) posées sur le relief réel
let roads = null, cityLights = null;
if (PROVENCE) {
    track('decor', 'Routes et rivières (OpenStreetMap)', () => provenceReady.then(async (ground) => {
        if (roads) return;
        const built = new Roads({ lines: [...ground.landCover.lines()], heightAt: (x, z) => terrain.heightAt(x, z) });
        scene.add(freezeStatic(await built.build()));
        roads = built;
        // Lumières de la ville et des routes la nuit (lot 15) : bâtiments et routes réels ; moins de points sur iPhone
        // (bornes de l'emprise données : sans elles, buildings() projette ±10 000 km avec la projection du relief, et
        // n'en rendait qu'une partie)
        const cover = ground.landCover, all = cover.bounds();
        cityLights = new GroundLights(await provenceLightPlan({
            buildings: cover.buildings(all.minX - 50, all.minZ - 50, all.maxX + 50, all.maxZ + 50), lines: cover.lines(),
            classKeyAt: (x, z) => cover.classKeyAt(x, z), heightAt: (x, z) => terrain.heightAt(x, z),
            rnd: seededRandom(31415), limit: memoryLimited() ? 40000 : 120000,
            breathe: () => (frameBudget.overBudget() ? frameBudget.nextSlice() : null),
        }));
        scene.add(cityLights.points);
        cityLights.setNight(weather?.night ?? 0, weather?.visibility);
    }), { weight: 2 }).catch(() => {});
}

// Mâts d'éclairage du parking de l'aéroport (construits dans Airport.js)
airport.addFloodlights();
rebuildObstacles();

// METAR d'une météo : préréglage d'ATC.js, ou celui de la météo réelle (Metar.js, voir loadRealWeather)
let realMetar = null;
function weatherMetar(name) {
    return name === 'reel' ? realMetar : METARS[name];
}
// Météo réelle (lot 3) : METAR brut -> ambiance et bulletin (Metar.js) ; source : VATSIM (CORS ouvert, sans clé ; LFMA
// n'émet pas de METAR, LFML sert de repli). Une seule requête par clic, 6 s au plus ; en cas d'échec, la météo reste
// celle d'avant. Mode test : jamais de réseau (window.__sim.setMetar donne un METAR)
const realWeatherOf = (parsed) => metarToWeather(parsed, WEATHER_BASE, { overcastScale: WEATHERS.nuageux.overcast.scale,
    overcastLook: WEATHERS.nuageux, stormLook: WEATHERS.tempete });
function applyRealMetar(text) {
    const parsed = parseMetar(text);
    if (!parsed) return false;
    const { weather: w, metar } = realWeatherOf(parsed);
    for (const key of Object.keys(WEATHERS.reel)) delete WEATHERS.reel[key];
    Object.assign(WEATHERS.reel, w);
    realMetar = metar;
    for (const button of document.querySelectorAll('[data-meteo="reel"]')) {
        button.textContent = w.label;
        button.title = metar.raw;
    }
    setWeather('reel');
    return true;
}
// METAR qui donne le vent de la partie : celui de la météo du créateur. Météo réelle : son METAR brut, lu ici (gardé tant
// que le texte ne change pas : Wind.setShared compare les objets). Avant le 03/12/2026, rien pour la météo réelle :
// chaque joueur avait le vent de sa propre météo
let hostMetarText = null, hostMetar = null;
function sharedMetar(host) {
    if (!host?.weather) return null;
    if (host.weather !== 'reel') return METARS[host.weather] ?? null;
    if (host.metar !== hostMetarText) {
        hostMetarText = host.metar ?? null;
        const parsed = hostMetarText ? parseMetar(hostMetarText) : null;
        hostMetar = parsed ? realWeatherOf(parsed).metar : null;
    }
    return hostMetar;
}
let realWeatherLoading = false;
async function loadRealWeather() {
    if (realWeatherLoading) return;
    if (TEST_MODE) { views.showViewLabel('Météo réelle : pas de réseau en mode test'); return; }
    realWeatherLoading = true;
    views.showViewLabel('Météo réelle : lecture du METAR…');
    try {
        const response = await fetch(METAR_URL, { signal: AbortSignal.timeout(6000), cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const text = pickMetar(await response.json());
        if (!text || !applyRealMetar(text)) throw new Error('aucun METAR lisible');
        views.showViewLabel(`Météo réelle : ${text}`);
    } catch (error) {
        views.showViewLabel(`Météo réelle indisponible (${error.message}) : météo inchangée`);
    } finally {
        realWeatherLoading = false;
    }
}
// Panneau Météo
function setWeather(name) {
    if (name === 'reel' && !realMetar) { loadRealWeather(); return; }
    const w = weather = WEATHERS[name];
    weatherName = name;
    scene.background = new THREE.Color(w.sky); // caché par le ciel atmosphérique s'il est actif
    // Nuit : lumière de la Lune venue de sa vraie direction quand elle est assez haute (sinon celle de l'ambiance : lueur
    // du ciel nocturne). Intensité de l'ambiance, quelle que soit la phase (non fait : clair de lune selon la phase)
    let moon = w.moon;
    if (w.stars) {
        const sky = currentSky();
        nightSky.setSky(sky);
        skyUpdatedAt = simClock;
        if (sky.moon.elevation > 10) moon = { elevation: sky.moon.elevation, azimuth: 180 - sky.moon.azimuth };
    }
    graphics.setAtmosphere(w.atmosphere ?? null, moon, w.sun);
    graphics.setSkyColors(w.sky, w.atmosphere?.fog ?? w.sky, w.hemi, w.sun);
    hemiSkyColor.set(w.sky).lerp(new THREE.Color(COLOR_LIGHT), 0.5);
    hemiLight.color.copy(hemiSkyColor);
    hemiLight.intensity = w.hemi * graphics.hemiScale;   // (éclairage léger et complet : le ciel de l'IBL fait le reste)
    sunLight.intensity = w.sun;
    sunLight.color.set(w.sunColor ?? COLOR_LIGHT);
    setDaylight(1 - 0.92 * w.night);   // lumière renvoyée sur l'avion et dans la cabine : presque rien la nuit
    controls.turbulence = w.turbulence * atmosphereEffects.turbulence;
    // Température du METAR de cette météo (ATC.js) : écart à l'atmosphère type au niveau du terrain, pour la densité de
    // l'air des modèles de vol (Atmosphere.js : portance, traînée, puissance du moteur)
    const metar = weatherMetar(name);
    const groundLevel = terrain.heightAt(aircraft.position.x, aircraft.position.z);
    planeModel.temperatureOffset = realisticModel.temperatureOffset = heliModel.temperatureOffset = metar ? metar.temp + 273.15 - isaTemperature(groundLevel) : 0;
    // Température et point de rosée au carburateur du Cessna (givrage, Systems.js)
    cessnaSystems.setWeather(metar?.temp ?? 15, metar?.dew ?? 5);
    clouds.setWeather(w.clouds);
    graphics.cloudOpacity = w.clouds.opacity ?? 1;
    updateCloudMap();
    atc.setWeather(name, w, metar);
    // (nappe et orage au-dessus du terrain de référence ; w.overcast reste en hauteur, celle que dit l'ATIS)
    const overcast = w.overcast ? { ...w.overcast, base: w.overcast.base + CLOUD_DATUM, top: w.overcast.top + CLOUD_DATUM } : null;
    cloudLayer.setWeather(overcast, w.clouds);
    const nightFalls = w.night >= 0.5 && lastNight < 0.5;
    lastNight = w.night;
    nightSky.setVisibility(w.stars ?? 0, w.sky);
    if (nightFalls && !game.inMenu && !game.inHangar && !game.choosingSpawn) runwayLightingHint();
    storm.setWeather({ rain: w.rain ?? 0, lightning: w.lightning ?? false, clouds: overcast });
    cockpit.setNight(w.night);
    airport.setNight(w.night);
    city?.setNight(w.night);
    scenery.setNight(w.night, w.visibility);
    cityLights?.setNight(w.night, w.visibility);
    cessnaLights.setNight(w.night);
    jetLights.setNight(w.night);
    jetCockpit.setNight(w.night);
    heliLights.setNight(w.night);
    heliCockpit.setNight(w.night);
    applyLights();
    remotePlayers.setNight(w.night);
    // Phare seulement de nuit : une lumière, même éteinte, alourdit le calcul de tous les matériaux
    // Avion en route (moteur en marche) : de nuit, le pilote allume le phare (interrupteur LAND, modifiable en cabine).
    // Avion éteint au parking : on ne touche à rien, c'est au pilote de tout allumer
    if (systems.running) systems.switches.land = w.night >= 0.5;
    systems.dispatchEvent(new Event('change'));   // (phares : voir applyLights)

    for (const button of [...meteoButtons.children, ...(document.getElementById('mp-meteo')?.children ?? [])]) {
        button.classList.toggle('actif', button.dataset.meteo === name);
    }
    document.getElementById('météo-actuelle').textContent = w.label;
    // Quantité de nuages réglable seulement en météo Jour
    cloudCover.hidden = name !== 'jour';
    if (name === 'jour') atc.setCloudCover(w.clouds.coverage);
}

// Menus du bandeau (Commandes, Météo) : un clic sur la case déroule son contenu ; clic ailleurs ou Échap : fermé
const menus = [...document.querySelectorAll('.menu')];
// Contenu déroulant de chaque menu, gardé ici : sur iPad, il est affiché dans un panneau (TabletRegistry.js), hors du menu
const menuContent = new Map(menus.map((menu) => [menu, menu.querySelector('.menu-contenu')]));
function closeMenus(except = null) {
    for (const menu of menus) {
        if (menu === except) continue;
        menu.querySelector('.menu-titre').setAttribute('aria-expanded', 'false');
        const content = menuContent.get(menu);
        if (menu.contains(content)) content.hidden = true;   // (affiché dans un panneau de l'iPad : il y reste)
    }
}
for (const menu of menus) {
    const title = menu.querySelector('.menu-titre');
    title.addEventListener('click', () => {
        const open = title.getAttribute('aria-expanded') !== 'true';
        closeMenus(menu);
        title.setAttribute('aria-expanded', String(open));
        menuContent.get(menu).hidden = !open;
        title.blur(); // garde le clavier pour le pilotage
    });
}
document.addEventListener('pointerdown', (event) => {
    if (!menus.some((menu) => menu.contains(event.target))) closeMenus();
});
window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeMenus();
});

const meteoButtons = document.querySelector('#météo .menu-boutons');
for (const [name, w] of Object.entries(WEATHERS)) {
    const button = document.createElement('button');
    button.textContent = w.label;
    button.dataset.meteo = name;
    button.addEventListener('click', () => {
        setWeather(name);
        closeMenus();
        button.blur(); // garde le clavier pour le pilotage (Espace ne re-clique pas)
    });
    meteoButtons.appendChild(button);
}

// Météo Jour : curseur de quantité de nuages (0 = ciel clair ; 50 % = couverture 1, les autres météos nuageuses ;
// 100 % = 4 fois plus de nuages), retenu d'une visite à l'autre. Progressif : réglage fin dans les ciels peu nuageux
const cloudCover = document.getElementById('couverture');
const cloudCoverInput = document.getElementById('couverture-curseur');
const MAX_COVERAGE = 4;
function setDayCoverage(percent) {
    WEATHERS.jour.clouds.coverage = MAX_COVERAGE * (percent / 100) ** 2;
    cloudCoverInput.value = percent;
    document.getElementById('couverture-valeur').textContent = `${percent} %`;
    if (weather === WEATHERS.jour) {
        clouds.setWeather(weather.clouds);
        updateCloudMap();
        atc.setCloudCover(weather.clouds.coverage);
    }
}
let dayPercent = 35;   // ~ couverture 0,5 : quelques beaux cumulus
try {
    const saved = localStorage.getItem('nuages-jour');
    if (saved !== null) dayPercent = Math.min(100, Math.max(0, Number(saved) || 0));
} catch { /* stockage indisponible : valeur par défaut */ }
setDayCoverage(dayPercent);
// (curseur glissé : au plus une nouvelle carte des nuages toutes les 200 ms, et la dernière au relâchement ; avant, à
// chaque cran : carte recalculée (6 à 16 ms), renvoyée (1 Mo) et 12 700 bouffées retriées, plusieurs fois par image)
let coverTimer = 0, coverPending = false;
function applyCoverInput() {
    coverTimer = 0;
    if (!coverPending) return;
    coverPending = false;
    setDayCoverage(Number(cloudCoverInput.value));
    try { localStorage.setItem('nuages-jour', cloudCoverInput.value); } catch { /* sans effet */ }
    coverTimer = setTimeout(applyCoverInput, 200);
}
cloudCoverInput.addEventListener('input', () => {
    document.getElementById('couverture-valeur').textContent = `${cloudCoverInput.value} %`;
    coverPending = true;
    if (!coverTimer) applyCoverInput();
});
cloudCoverInput.addEventListener('change', () => {
    clearTimeout(coverTimer);
    coverPending = true;
    applyCoverInput();   // (position finale du curseur appliquée tout de suite)
    clearTimeout(coverTimer);
    coverTimer = 0;
    cloudCoverInput.blur();   // garde le clavier pour le pilotage
});

setWeather('jour');

// Caméra placée directement derrière l'avion au démarrage
aircraft.updateMatrixWorld();
cameraRig.updateCamera(0, true);

// Plein écran : tout le cockpit (écran de vol + panneaux), bouton ou touche F
const simulatorElement = document.getElementById('simulator');

// Plein écran selon l'appareil :
// - ordinateur : plein écran du navigateur, au premier clic et touche F (pas de bouton) ;
// - tablette Android : plein écran du navigateur, au premier toucher et bouton ⛶ ;
// - iPad, dans le navigateur : pas de plein écran du navigateur. Celui de Safari se quitte d'un simple balayage vers le
//   bas et bloque le clavier (« Il semble que vous saisissiez du texte en plein écran »), deux protections d'iPadOS
//   qu'une page ne peut pas désactiver ; Chrome, Brave… ne l'ont pas du tout. Le vrai plein écran : le simulateur ouvert
//   depuis son icône sur l'écran d'accueil (appli web, voir manifest.webmanifest). Le bouton ⛶ ouvre le guide pour
//   l'installer (#plein-ecran-dialog), affiché aussi tout seul au premier lancement ;
// - iPad, depuis l'écran d'accueil : déjà en plein écran, pas de bouton.
const fullscreenElement = () => document.fullscreenElement ?? document.webkitFullscreenElement ?? null;
function requestFullscreen() {
    const request = simulatorElement.requestFullscreen ?? simulatorElement.webkitRequestFullscreen;
    return Promise.resolve(request?.call(simulatorElement)).catch(() => { /* refusé par le navigateur : on reste en fenêtre */ });
}
const exitFullscreen = () => (document.exitFullscreen ?? document.webkitExitFullscreen)?.call(document);
const fullscreenApi = Boolean(simulatorElement.requestFullscreen || simulatorElement.webkitRequestFullscreen);
const iosBrowser = isIOS() && !isStandalone();   // iPad dans le navigateur : guide d'installation
const fullscreenGuide = document.getElementById('plein-ecran-dialog');
const guideOptOut = document.getElementById('pe-ne-plus');
function openFullscreenGuide() {
    if (fullscreenGuide.open) return;
    try { guideOptOut.checked = localStorage.getItem('guide-plein-ecran') === '0'; } catch { /* stockage indisponible */ }
    fullscreenGuide.showModal();
}
document.getElementById('pe-fermer').addEventListener('click', () => fullscreenGuide.close());
fullscreenGuide.addEventListener('click', (event) => { if (event.target === fullscreenGuide) fullscreenGuide.close(); });   // toucher à côté
guideOptOut.addEventListener('change', () => {
    try { localStorage.setItem('guide-plein-ecran', guideOptOut.checked ? '0' : '1'); } catch { /* stockage indisponible */ }
});
// Premier affichage du menu sur iPad (navigateur) : le guide s'ouvre seul, une fois par visite, sauf « Ne plus afficher »
let guideShown = false;
function showFullscreenGuideOnce() {
    if (!iosBrowser || guideShown) return;
    guideShown = true;
    try { if (localStorage.getItem('guide-plein-ecran') === '0') return; } catch { /* stockage indisponible */ }
    openFullscreenGuide();
}
function toggleFullscreen() {
    if (isIOS()) {
        if (fullscreenElement()) exitFullscreen();
        else if (iosBrowser) openFullscreenGuide();
        return;
    }
    if (!fullscreenApi) return;
    if (fullscreenElement()) exitFullscreen();
    else requestFullscreen();
}
const fullscreenButtons = [...document.querySelectorAll('[data-plein-ecran]')];
// Boutons ⛶ : sur tablette seulement (Android : plein écran ; iPad dans le navigateur : guide). Sur iPad, le libellé
// annonce le guide
const showButtons = isTablet() && (isIOS() ? iosBrowser : fullscreenApi);
for (const button of fullscreenButtons) button.hidden = !showButtons;
document.getElementById('mp-astuce-ipad').hidden = !iosBrowser;
// iPhone : même marche à suivre, mais le bouton Partager de Safari est dans sa barre du bas (en haut en paysage)
if (isPhone()) {
    for (const span of document.querySelectorAll('[data-appareil]')) span.textContent = 'iPhone';
    for (const span of document.querySelectorAll('[data-partager]')) span.textContent = "dans la barre de Safari, en bas ou en haut selon le sens de l'écran";
}
// Un bouton par écran : ⛶ de la barre de menus (en vol) et celui du menu principal (au lancement)
for (const button of fullscreenButtons) {
    button.addEventListener('click', (event) => {
        toggleFullscreen();
        event.currentTarget.blur(); // garde le clavier pour le pilotage
    });
}
window.addEventListener('keydown', (event) => {
    if (event.code === 'KeyF' && !event.repeat && !mainMenuUi.isTypingTarget(event.target)) toggleFullscreen();
});
// En arrivant sur le simulateur : plein écran dès le premier clic ou la première touche (le navigateur refuse le plein
// écran sans geste du joueur). Une seule fois : quitté ensuite, il n'est plus imposé
function enterFullscreenOnce(event) {
    // Fenêtre ouverte (Multijoueur…) : pas maintenant. Le plein écran passait par-dessus elle et la cachait : en
    // arrivant par un lien d'invitation, la fenêtre « Rejoindre » disparaissait au premier clic
    if (document.querySelector('dialog[open]')) return;
    window.removeEventListener('pointerdown', enterFullscreenOnce, true);
    window.removeEventListener('keydown', enterFullscreenOnce, true);
    if (isIOS()) return;   // iPad : pas de plein écran du navigateur (voir plus haut)
    if (fullscreenElement() || event.code === 'KeyF' || event.key === 'Escape') return;   // F : géré par la touche
    if (event.target instanceof Element && event.target.closest('[data-plein-ecran]')) return;   // le bouton s'en charge
    requestFullscreen();
}
window.addEventListener('pointerdown', enterFullscreenOnce, true);
window.addEventListener('keydown', enterFullscreenOnce, true);
// iPad : Safari interdit toute saisie au clavier en plein écran (protection contre les faux claviers) et affiche alors
// « Il semble que vous saisissiez du texte en plein écran ». Une case de texte touchée (transpondeur, immatriculation,
// pseudo…) fait donc d'abord quitter le plein écran : le clavier s'ouvre normalement, le bouton ⛶ le remet ensuite
document.addEventListener('focusin', (event) => {
    const field = event.target;
    const typing = field instanceof HTMLTextAreaElement
        || (field instanceof HTMLInputElement && !['button', 'checkbox', 'radio', 'range', 'submit', 'color', 'file'].includes(field.type));
    if (typing && isIOS() && fullscreenElement()) exitFullscreen();
});
document.addEventListener('fullscreenchange', onFullscreenChange);
document.addEventListener('webkitfullscreenchange', onFullscreenChange);
function onFullscreenChange() {
    const label = fullscreenElement() ? 'Quitter le plein écran' : 'Plein écran';
    for (const button of fullscreenButtons) (button.querySelector('.libelle') ?? button).textContent = label;
    // Fenêtres ouvertes (Multijoueur, Paramètres, Masse et centrage…) : le plein écran se termine après le clic qui les
    // a ouvertes et passe par-dessus elles. Cachées dessous mais toujours « modales », elles bloquaient tous les clics :
    // plus rien n'était cliquable. Rouvertes par-dessus (leur fermeture éclair est invisible pour le reste du jeu :
    // l'événement « close » est arrêté, sinon fermer la fenêtre Multijoueur lançait la partie)
    if (!fullscreenElement()) return;
    for (const dialog of document.querySelectorAll('dialog[open]')) {
        if (!dialog.matches(':modal')) continue;
        dialog.addEventListener('close', (event) => event.stopImmediatePropagation(), { capture: true, once: true });
        dialog.close();
        dialog.showModal();
    }
}

// Volets : le bouton sort un cran (rentre tout après le dernier), touches G / T
const flapsButton = document.getElementById('volets');
function updateFlapsButton() {
    flapsButton.textContent = `Volets : ${controls.getFlapSetting()}°`;
}
flapsButton.addEventListener('click', (event) => {
    const level = controls.getFlapLevel();
    controls.setFlapLevel(level >= 3 ? 0 : level + 1);
    event.currentTarget.blur(); // garde le clavier pour le pilotage
});
controls.addEventListener('flaps', updateFlapsButton);
controls.addEventListener('reset', updateFlapsButton);
updateFlapsButton();

// Bouton de réinitialisation (équivalent à la touche R)
// (touche R et bouton : en vol ou après un crash seulement, voir PlaneControls.canReset)
controls.canReset = () => ['vol', 'crash'].includes(freezes.gamePhase());
document.getElementById('reset').addEventListener('click', (event) => {
    if (controls.canReset()) controls.reset();
    event.currentTarget.blur(); // garde le clavier pour le pilotage
});

// Alarme de décrochage : bandeau à l'écran + avertisseur sonore du 172 (son continu) et bruit du buffet, voir
// StallWarning.js ; alarme d'inclinaison
// (« BANK ANGLE », puis le pilote : « Bank angle, check! »), voir BankAngleWarning.js
const alarme = document.getElementById('alarme');
const bankAlarm = document.getElementById('alarme-inclinaison');
const terrainAlarm = document.getElementById('alarme-terrain');   // « SINK RATE » / « PULL UP », voir TerrainWarning.js
const tailboomAlarm = document.getElementById('alarme-poutre');    // R44 : pales dans la poutre de queue (US-153)
// Bandeaux : allumés seulement en vol, sans scintillement (AlarmGate.js : hystérésis 0,3 s / 1 s ; jamais à l'accueil, au
// hangar, au choix du départ, en rejeu, ni au sol). Décrochage : seuil et vitesse minimale propres à chaque appareil
// (STALL_ALARMS : bandeau du Cessna, tonalité d'incidence du F-15, rien sur le R44)
const stallAlarms = { c172: new StallAlarm('c172'), f15: new StallAlarm('f15'), r44: new StallAlarm('r44') };
const bankGate = new AlarmGate();
const terrainGate = new AlarmGate();
let terrainText = 'SINK RATE';

// Le navigateur n'autorise le son qu'après une action du joueur
// À chaque geste, pas seulement au premier : sur iPad, seul un toucher relâché ou un clic autorise le son, et un son
// dont le chargement a échoué est rechargé (chaque unlock ne fait rien une fois prêt). Un seul contexte audio pour
// tout le simulateur, relancé à chaque geste et au retour sur la page (voir AudioUnlock.js)
// (chronométré, US-149 : le premier geste crée le contexte audio, jusqu'à 157 ms au banc, voir OffFrameWork.js)
const unlockSounds = offFrameWork.wrap('son (geste)', () => {
    radio.unlock();
    stallWarning.unlock().catch((error) => console.error(error));
    bankAngleWarning.unlock().catch((error) => console.error(error));
    terrainWarning.unlock().catch((error) => console.error(error));
    if (jetModel) jetSound.unlock().catch((error) => console.error(error));
    engineSound.unlock().catch((error) => console.error(error));
    sounds.unlock().catch((error) => console.error(error));
});
for (const type of ['keydown', 'pointerdown', 'touchend', 'click']) window.addEventListener(type, unlockSounds, true);

const _wingAxis = new THREE.Vector3();
// Alarmes du Cessna (DÉCROCHAGE, BANK ANGLE, EGPWS) : le F-15 a les siennes (F15Warnings.js, voir updateF15Warnings)
// Radiobornes (OM, MM : ILS.marker, OACI annexe 10) et indicatifs des NDB : sons de la boîte audio (touches MKR, ADF) et
// voyants qui clignotent au rythme de leur code (NavAudio)
const markerLamps = { o: false, m: false, a: false };
function updateNavAudio(delta) {
    const powered = avionics.powered(systems);
    const cessna = aircraftLoop().navRadios && !game.choosingSpawn && !game.inMenu && !game.inHangar;
    const marker = cessna && powered.navcom1 ? nav.ils.marker(aircraft.position) : null;
    const ndb = cessna && powered.adf ? airport.ndbByKhz(avionics.adf.active, aircraft.position.x, aircraft.position.z) : null;
    const heard = ndb && adfBearing(aircraft.position, 0, ndb, 'ADF') !== null ? ndb.ident : null;
    navAudio.update(Math.min(delta, 0.1), { marker, mkrOn: avionics.audio.mkr, ndbIdent: heard, adfOn: avionics.audio.adf, volume: chaseView ? 0.6 : 1 });
    const lit = navAudio.lamp(marker);
    markerLamps.o = lit && marker === 'OM';
    markerLamps.m = lit && marker === 'MM';
    markerLamps.a = lit && marker === 'IM';
}

function updateStallWarning(frameDelta) {
    const delta = Math.min(frameDelta, 0.1);   // (même pas maximal que la physique : onglet en arrière-plan, à-coup)
    // (hors du vol : menu, hangar, choix du départ, physique figée ; l'avertisseur et le buffet gardaient l'état du moment
    // où l'on avait quitté le vol et sonnaient au menu ; audit du 30/11/2026. Rejeu compris : il donne l'état rejoué)
    const inFlight = !game.choosingSpawn && !game.inMenu && !game.inHangar;
    const cessna = Boolean(aircraftLoop().stallWarning) && inFlight;
    // (Boolean : toggle('actif', undefined) inverse la classe au lieu de l'ôter ; avec le F-15, stallWarning absent, le
    // bandeau DÉCROCHAGE basculait à chaque image au hangar, au départ et à l'accueil : rapport iPhone du 03/12/2026)
    const model = controls.model;
    const allowed = inFlight && !replay;
    for (const [type, alarm] of Object.entries(stallAlarms)) {
        if (type !== aircraftType) { alarm.reset(); continue; }
        // Marge d'incidence au seuil de l'avertisseur : modèle réaliste du Cessna (warningAlpha, POH p. 4-17), sinon 4°
        // sous l'incidence de décrochage (FlightModel.nearStall)
        const threshold = model.warningAlpha?.() ?? (model.stallAlpha?.() ?? Infinity) - THREE.MathUtils.degToRad(4);
        alarm.update(delta, { allowed, onGround: controls.isOnGround(), crashed: controls.isCrashed(),
            kias: kiasOf(model.indicatedSpeed ?? controls.getSpeed()), margin: (model.alpha ?? 0) - threshold, stalled: controls.isStalled() });
    }
    alarme.classList.toggle('actif', Boolean(stallAlarms[aircraftType]?.spec?.banner) && stallAlarms[aircraftType].active);
    // (buffet : modèle réaliste seulement, 0 au simplifié)
    stallWarning.update(cessna && controls.isNearStall(), cessna && !controls.isCrashed() ? aircraftLoop().buffet?.() ?? 0 : 0);
    const p = aircraft.position;
    const height = (p.y - WHEEL_HEIGHT - terrain.heightAt(p.x, p.z)) / 0.3048;
    // Roulis seulement (jamais le tangage) : voir alarmBank
    const deg = THREE.MathUtils.radToDeg;
    const wingTilt = Math.asin(THREE.MathUtils.clamp(_wingAxis.set(1, 0, 0).applyQuaternion(aircraft.quaternion).y, -1, 1));
    const bank = alarmBank(deg(controls.getRoll()), deg(Math.atan(controls.getPitchRate())), deg(wingTilt));
    // (pas d'alarme d'inclinaison sur le F-15 : un chasseur vire couramment à plus de 45°)
    bankAngleWarning.update(bank, Boolean(aircraftLoop().bankAlarm) && !controls.isOnGround() && !controls.isCrashed() && !game.choosingSpawn, height);
    bankAlarm.classList.toggle('actif', bankGate.update(delta, bankAngleWarning.active, allowed && !controls.isOnGround() && !controls.isCrashed()));
    // Proximité du sol (EGPWS) : SINK RATE, TERRAIN TERRAIN, PULL UP
    terrainWarning.update(delta, {
        airborne: cessna && !controls.isOnGround() && !controls.isCrashed() && !game.choosingSpawn,
        position: p, velocity: controls.model.velocity, height,
        ground: (x, z) => terrain.heightAt(x, z), offset: WHEEL_HEIGHT,
    });
    // (texte de la dernière alerte gardé pendant l'extinction différée : pas de PULL UP qui redevient SINK RATE)
    if (terrainWarning.level !== null) terrainText = terrainWarning.level === 'sink' ? 'SINK RATE' : 'PULL UP';
    const terrainOn = terrainGate.update(delta, terrainWarning.level !== null, allowed && cessna && !controls.isOnGround() && !controls.isCrashed());
    terrainAlarm.classList.toggle('actif', terrainOn);
    // R44, poutre coupée par les pales (US-153) : du contact au crash, en vol seulement (pas au menu, au hangar ni en rejeu)
    tailboomAlarm.classList.toggle('actif', allowed && aircraftType === 'r44' && heliModel.tailboomCut && !controls.isCrashed());
    terrainAlarm.classList.toggle('pull-up', terrainOn && terrainText === 'PULL UP');
    setText(terrainAlarm, terrainText);
}

// Écritures du DOM faites à chaque image : seulement quand la valeur change. Réécrire la même valeur (hidden, texte)
// suffisait à faire recalculer les styles et la mise en page de la page à chaque image, dans toutes les phases
function setHidden(element, hidden) {
    if (element.hidden !== hidden) element.hidden = hidden;
}
function setText(element, text) {
    if (element.textContent !== text) element.textContent = text;
}

// Sol : crissement des pneus au toucher, secousses, crash
const crashBanner = document.getElementById('crash');
const crashReason = document.getElementById('crash-raison');
let crashTimer = 0;

controls.addEventListener('touchdown', ({ impact }) => {
    if (!replay) recorder.event(flightClock, 'touchdown', 'Toucher', { x: aircraft.position.x, z: aircraft.position.z, impact, throttle: controls.getThrottle() });
    carrier.carrierTouchdown();
    views.shake = Math.max(views.shake, Math.min(0.5, impact * 0.08));
    // Bref "couic" des roues qui se mettent à tourner : extrait court du son de dérapage (7 s en boucle à l'origine),
    // plus long et plus fort si le toucher est dur
    const hard = THREE.MathUtils.clamp(impact / 3, 0, 1);
    if (controls.getSpeed() > 8) sounds.play('screech', { volume: 0.25 + 0.75 * hard, offset: 0.3, duration: 0.25 + 0.35 * hard });
});
let crashCount = 0;   // envoyé aux autres joueurs : chaque nouveau crash fait exploser notre avion chez eux
controls.addEventListener('liftoff', () => {
    if (replay) return;
    recorder.event(flightClock, 'liftoff', 'Envol');
    logbook.flightLiftedOff = true;
});
controls.addEventListener('crash', ({ reason }) => {
    if (!replay) {
        recorder.event(flightClock, 'crash', reason);
        logbook.endFlight('crash');
    }
    crashCount++;
    crashReason.textContent = `${reason} — retour au point de départ…`;
    crashBanner.classList.add('actif');
    // (abattu en vol : l'explosion a lieu en l'air, là où est l'avion)
    const wreck = aircraft.position.clone().setY(Math.max(terrain.heightAt(aircraft.position.x, aircraft.position.z), aircraft.position.y - WHEEL_HEIGHT));
    // Avion coulé : il reste visible, l'aile au ras de l'eau ; sinon il disparaît dans la boule de feu
    const sinking = sunk;
    sunk = false;
    if (!sinking) {
        crashEffect.start(wreck);
        aircraft.visible = false;
    }
    // Caméra de crash : en retrait derrière le point d'impact, au-dessus du sol
    const back = new THREE.Vector3(0, 0, 1).applyQuaternion(aircraft.quaternion).setY(0);
    if (back.lengthSq() < 0.01) back.set(0, 0, 1);
    views.crashCamera.position.copy(wreck).addScaledVector(back.normalize(), 35);
    views.crashCamera.position.y = Math.max(wreck.y, terrain.heightAt(views.crashCamera.position.x, views.crashCamera.position.z)) + 14;
    views.crashCamera.target.copy(wreck).setY(wreck.y + 4);
    camera.fov = CAM_FOV;
    camera.updateProjectionMatrix();
    if (!sinking) {
        sounds.play('crash');
        views.shake = 1.2;
    }
    clearTimeout(crashTimer);
    // (seulement si l'on est encore devant l'épave : parti au hangar, au menu ou au choix du départ entre-temps, l'avion
    // était téléporté au dernier départ, systèmes allumés, sous le hangar ou le menu ; audit du 30/11/2026)
    crashTimer = setTimeout(() => { if (!replay && freezes.gamePhase() === 'crash') controls.reset(); }, CRASH_RESET_DELAY);
});
// R44, pales dans la poutre de queue (US-153, décision de Milan du 19/12/2026) : contact noté au carnet (débriefing :
// FlightReview, constat « pales dans la poutre » et chronologie), choc et rotor anticouple arraché au son, secousse ; le
// bandeau reste allumé jusqu'au crash (updateStallWarning) ; le vol continue jusqu'au sol (HeliModel)
heliModel.addEventListener('tailboom', ({ rotor }) => {
    if (replay) return;
    recorder.event(flightClock, 'poutre', 'Pales dans la poutre de queue', { rotor });
    const muted = game.choosingSpawn || game.inMenu;
    r44Sound.boomStrike(muted ? 0 : (chaseView ? 1 : 0.7) * spawnUi.spawnFade * spawnUi.spawnFade);
    views.shake = Math.max(views.shake, 0.9);
});

// Vol quitté après un accident (hangar, menu, choix du départ) : plus de retour automatique, bandeau et feu retirés
function cancelCrashReturn() {
    clearTimeout(crashTimer);
    crashBanner.classList.remove('actif');
    crashEffect.stop();
}
controls.addEventListener('reset', () => { if (!replay) logbook.endFlight('nouveau départ'); });

// Brouillard de la météo, épaissi quand l'avion traverse un nuage ("jour blanc"), éclairé par les éclairs
const cloudFogColor = new THREE.Color();
const flashColor = new THREE.Color(0xc8d0ff);
const shadowCenter = new THREE.Vector3();
// Centre des ombres du décor (arbres, maisons) : au sol, sous l'avion (voir Graphics.update)
const decorShadowCenter = new THREE.Vector3();
const pilotEyeWorld = new THREE.Vector3();

const ABOVE_CLOUDS_BLEND = 8;    // m de part et d'autre du dessus de la nappe : ciel bleu, plein soleil, air calme (presque
                                 // immédiat en sortant du nuage, encore noyé dans son brouillard en dessous)
const ABOVE_CLOUDS_SKY = new THREE.Color(0x6f9fd2), ABOVE_CLOUDS_FOG = new THREE.Color(0xc4d4e3);
const ABOVE_CLOUDS_SUN = 2.0, ABOVE_CLOUDS_HEMI = 1.2;   // plein jour au-dessus de la nappe, même par temps d'orage
const _sunColor = new THREE.Color(), _white = new THREE.Color(COLOR_LIGHT);

// Distance de vue (réglage) : 3 km = brume d'origine de chaque météo. Plus loin, la brume des météos dégagées (jour,
// nuageux, nuit : fogFar ≥ 1 km) recule d'autant ; brouillard et tempête restent bouchés
let viewDistance = 3000;
// Limite de la caméra et portée du décor selon la hauteur de la caméra au-dessus du sol (01/12/2026 ; avant : limite fixe à
// la distance de vue, 3 km en Bas, 6 km de Moyen à Ultra, et bord du décor fondu à 55 % de cette limite : au-dessus, plus
// de sol du tout, F-15 compris). Portée horizontale : la distance de vue, plus une fois et demie la hauteur (8 km au plus
// comptés) ; limite de la caméra : la distance jusqu'au sol à cette portée. Rend la distance de dessin du décor
const REACH_PER_HEIGHT = 1.5, REACH_HEIGHT_MAX = 8000, CAMERA_FAR_MAX = 20000;
function updateViewReach() {
    const ground = terrain.heightAt(camera.position.x, camera.position.z);
    const height = Math.max(0, camera.position.y - ground);
    const extra = Math.min(height, REACH_HEIGHT_MAX) * REACH_PER_HEIGHT;
    const reach = viewDistance + extra;
    graphics.setReach(reach);
    const far = Math.min(CAMERA_FAR_MAX, Math.hypot(reach, height) + 200);
    if (Math.abs(far - camera.far) > camera.far * 0.01) {
        camera.far = far;
        camera.updateProjectionMatrix();
    }
    return Math.max(scene.fog?.far ?? 3000, 2400, viewDistance) + 600 + extra;
}
const FOG_REACH = 2;   // brume des météos dégagées : visibilité d'origine × 2 (celle de la distance de vue « Lointaine »)
function updateFog() {
    // Brume de la météo : la même quel que soit le réglage « Distance de vue » (jeu identique pour tous les joueurs, voir
    // gameVisibility) ; celle d'avant à la distance « Lointaine ». Le réglage ne règle plus que la limite de la caméra
    const reach = FOG_REACH;
    const fogScale = weather.fogFar >= 1000 ? reach : 1;
    // Turbulence : au-dessus de la couche nuageuse (tempête, ciel couvert), l'air est calme ; fondu sur les 16 m autour
    // du dessus de la nappe (même réglé sans nappe affichée : les nuages restent là pour la physique)
    const aircraftAbove = cloudLayer.heightAboveTop(aircraft.position);
    const aboveLayer = aircraftAbove === null ? 0 : THREE.MathUtils.smoothstep(aircraftAbove, -ABOVE_CLOUDS_BLEND, ABOVE_CLOUDS_BLEND);
    controls.turbulence = weather.turbulence * (1 - aboveLayer) * atmosphereEffects.turbulence;
    // (vue d'ensemble du choix du départ : nappe sans « jour blanc » pour la caméra ; ses données restent celles de la partie)
    const density = Math.max(clouds.densityAt(camera.position), cloudLayer.seeThrough ? 0 : cloudLayer.densityAt(camera.position));
    // Au-dessus de la couche nuageuse : ciel bleu, vue dégagée et plein soleil, dès la sortie du dessus réel de la nappe
    // (bosses et creux compris : avant, l'altitude moyenne du sommet laissait l'avion sous un ciel d'orage, hors du
    // nuage, entre les surfaces)
    // (nappe de la météo, dessinée ou non : même ciel au-dessus pour tous les joueurs, quel que soit le réglage)
    const cameraAbove = cloudLayer.heightAboveTop(camera.position);
    const above = cameraAbove === null ? 0 : THREE.MathUtils.smoothstep(cameraAbove, -ABOVE_CLOUDS_BLEND, ABOVE_CLOUDS_BLEND);
    // Éclairs : sous les nuages, tout le ciel s'éclaire ; au-dessus, seule la nappe s'illumine par l'intérieur
    const flash = storm.flash * (1 - above);
    cloudLayer.setFlash(storm.flash, storm.strikeAt.x, storm.strikeAt.z);
    storm.bolt.visible &&= above < 0.5;
    cloudFogColor.set(weather.clouds.light);
    scene.fog.color.set(weather.atmosphere?.fog ?? weather.sky).lerp(ABOVE_CLOUDS_FOG, above)
        .lerp(cloudFogColor, density).lerp(flashColor, flash * 0.6);
    // (dans un nuage : ciel fondu dans le brouillard, comme le décor ; avant le 01/12/2026, ciel bleu au-dessus de
    // l'horizon en « jour blanc » sans nuages volumiques, réglage Bas)
    scene.background.set(weather.sky).lerp(ABOVE_CLOUDS_SKY, above).lerp(cloudFogColor, density).lerp(flashColor, flash * 0.6);
    graphics.setSkyFog(scene.fog.color, density);
    scene.fog.near = THREE.MathUtils.lerp(THREE.MathUtils.lerp(weather.fogNear * fogScale, 600 * reach, above), 0, density);
    scene.fog.far = THREE.MathUtils.lerp(THREE.MathUtils.lerp(weather.fogFar * fogScale, 2800 * reach, above), 30, density);
    // (ciel physique : lumière du ciel qui baisse avec le soleil, Graphics.skyLightFactor ; au coucher, sinon, le sol
    // restait éclairé comme à midi sous un ciel orange : voile jaune olive)
    hemiLight.intensity = (THREE.MathUtils.lerp(weather.hemi, ABOVE_CLOUDS_HEMI, above) * graphics.skyLightFactor() + flash * 2.5) * graphics.hemiScale;
    // (soleil bas : la lumière du ciel vient du ciel bleu profond au-dessus, le sol renvoie peu ; sans ce bleu, le
    // sol n'était plus éclairé que par le soleil orangé : herbe jaune olive)
    const dusk = 1 - graphics.skyLightFactor();
    hemiLight.color.copy(hemiSkyColor).lerp(DUSK_SKY, dusk);
    hemiLight.groundColor.set(COLOR_GROUND_BOUNCE).lerp(DUSK_GROUND, dusk);
    sunLight.intensity = THREE.MathUtils.lerp(weather.sun, ABOVE_CLOUDS_SUN, above);
    // Atmosphère physique : couleur du soleil par la transmittance de l'air (orangé au coucher)
    if (!graphics.sunLightColor(_sunColor)) _sunColor.set(weather.sunColor ?? COLOR_LIGHT);
    sunLight.color.copy(_sunColor.lerp(_white, above));
    // Perspective aérienne : visibilité météo (18 km par beau temps : sol net sur plusieurs km ; avant, le brouillard de
    // la scène, 4,8 km : la moitié du contraste perdue à 1 km), au moins 5,6 km au-dessus de la nappe, 30 m dans un nuage
    const haze = THREE.MathUtils.lerp(THREE.MathUtils.lerp(meteoVisibility(), Math.max(meteoVisibility(), 2800 * reach), above), 30, density);
    graphics.setHaze(haze, Math.max(density, above, flash));
    // Nuages éclairés (rendu léger) : soleil et ciel de l'instant (voir Graphics.cloudLight)
    const cloudLighting = graphics.cloudLight();
    clouds.setLighting(graphics.sunDirection, cloudLighting.sun, cloudLighting.top, cloudLighting.bottom);
    // Bouffées qui dépassent de la nappe : en plein soleil au-dessus (sinon gris d'orage)
    clouds.setColors(cloudLight.set(weather.clouds.light).lerp(_white, above), cloudDark.set(weather.clouds.dark).lerp(ABOVE_CLOUDS_SHADE, above));
}
const cloudLight = new THREE.Color(), cloudDark = new THREE.Color(), ABOVE_CLOUDS_SHADE = new THREE.Color(0x9aa6b6);

// Carte des nuages (CloudMap.js) : nuages de la partie pour la couverture de la météo, lue par les nuages volumiques et par
// l'ombre des nuages sur le relief ; refaite seulement quand la graine ou la couverture changent
function updateCloudMap() {
    if (!weather) return;
    const coverage = weather.clouds?.coverage ?? 0;
    const key = `${clouds.field.seed}|${coverage}`;
    if (key === updateCloudMap.key) return;   // (clé gardée sur la fonction : appelée par setWeather avant cette ligne)
    updateCloudMap.key = key;
    const map = rasterizeClouds(clouds.field, coverage);
    let bottom = Infinity, top = -Infinity;
    for (const c of clouds.field.clouds) {
        bottom = Math.min(bottom, cloudBase(c));
        top = Math.max(top, cloudBase(c) + cloudThickness(c, coverage));
    }
    graphics.clouds3d.setMap(map, bottom - 20, top + 20);
    terrain.setCloudShadow(graphics.clouds3d.map, map.radius, (bottom + top) / 2);
}

// Visibilité de jeu (chantier « rendu réaliste », 29/11/2026) : la même pour tous les joueurs d'une partie, quel que soit
// leur réglage de qualité. Brume de la météo : sa visibilité à la distance de vue « Lointaine » (6 km, celle des réglages
// Moyen à Ultra) ; nuages de la partie (graine partagée) et nappe de la météo, dessinés ou non
// Visibilité météo pour tout, décor et autres avions (étiquettes, combat Wardog) : 18 km par beau temps (4,8 km avant le
// 30/11/2026), décision du 30/11/2026
// Les deux points au-dessus de la nappe de la météo : la brume est dessous, vue dégagée comme à l'image (updateFog : au
// moins 5,6 km). Avant le 01/12/2026, brume du sol même là : un joueur à 500 m au-dessus d'une nappe d'orage, sous un
// ciel dégagé, était caché (étiquette, combat)
const ABOVE_LAYER_VISIBILITY = 2800 * FOG_REACH;
function gameVisibility(from = null, to = null) {
    const base = meteoVisibility();
    if (!from || !to || !cloudLayer.config) return base;
    const a = cloudLayer.heightAboveTop(from), b = cloudLayer.heightAboveTop(to);
    return a !== null && b !== null && a > 0 && b > 0 ? Math.max(base, ABOVE_LAYER_VISIBILITY) : base;
}
// Visibilité météo (m) : celle de la météo (METAR compris), sinon celle du brouillard (brouillard, tempête ; × 2
// au-dessus de 1 km, la distance de vue « Lointaine »)
function meteoVisibility() {
    return weather.visibility ?? (weather.fogFar >= 1000 ? weather.fogFar * 2 : weather.fogFar);
}
const _layerPoint = new THREE.Vector3();
const layerDensity = (x, y, z) => cloudLayer.densityAt(_layerPoint.set(x, y, z));
// Transmittance de la ligne de visée de from à to (1 : rien entre les deux ; sous CloudField.VISIBLE : caché)
function sightTransmittance(from, to) {
    return transmittance(clouds.field, weather.clouds?.coverage ?? 0, from, to, { visibility: gameVisibility(from, to), extra: cloudLayer.config ? layerDensity : null });
}
remotePlayers.sightFrom = (target) => sightTransmittance(aircraft.position, target);   // (depuis l'avion, pas la caméra : même résultat en vue cabine ou extérieure)

// Multijoueur : fenêtre ouverte depuis la case "Multijoueur" du bandeau
const multiDialog = document.getElementById('multi-dialog');
const multiPseudo = document.getElementById('multi-pseudo');
const multiCode = document.getElementById('multi-code');
const multiStatut = document.getElementById('multi-statut');
const multiJoueurs = document.getElementById('multi-joueurs');
const multiResume = document.getElementById('multi-resume');

function openMultiDialog() {
    multiDialog.showModal();
    multiplayer.watchLobby(true);   // « Parties en cours » : annonces écoutées tant que la fenêtre est ouverte
    renderLobby(null);
    renderTeams();   // (équipes, « Entrer dans la partie » : selon qu'on est au menu ou en vol)
}
multiDialog.addEventListener('close', () => multiplayer.watchLobby(false));

// Parties en cours (salon, voir Multiplayer.watchLobby) : créateur, nombre et pseudos des joueurs. En choisir une
// prépare le champ du code : il faut toujours le taper (demandé au créateur), il n'est jamais affiché
const lobbyBox = document.getElementById('multi-salon');
const lobbyList = document.getElementById('multi-parties');
const lobbyVisible = document.getElementById('multi-visible');
let lobbyChoice = null, lobbyOpenedAt = 0;
function renderLobby(games) {
    if (games === null) lobbyOpenedAt = performance.now();
    games ??= [...multiplayer.lobby.entries()].map(([id, e]) => ({ id, ...e }));
    const inGame = Boolean(multiplayer.code);
    lobbyBox.hidden = inGame;
    lobbyVisible.parentElement.hidden = inGame;
    if (inGame) return;
    if (!games.length) {
        const searching = performance.now() - lobbyOpenedAt < 4000;
        const empty = document.createElement('li');
        empty.className = 'multi-salon-vide';
        empty.textContent = searching ? 'Recherche des parties…' : "Aucune partie en cours pour l'instant : créez-en une !";
        lobbyList.replaceChildren(empty);
        if (searching) setTimeout(() => { if (multiDialog.open && !multiplayer.lobby.size) renderLobby(); }, 4200);
        return;
    }
    games.sort((a, b) => b.players - a.players || a.host.localeCompare(b.host));
    lobbyList.replaceChildren(...games.map((game) => {
        const item = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.classList.toggle('choisie', game.id === lobbyChoice);
        const title = document.createElement('strong');
        title.textContent = `Partie de ${game.host}`;
        const detail = document.createElement('small');
        const mode = game.mode === 'wardog'
            ? `Wardog${game.map === 'mer' ? ' Navy' : game.map === 'ville' ? ' en ville' : ''}${game.troll ? ' troll' : ''} · bleus ${game.teams.bleu}/${TEAM_MAX} · rouges ${game.teams.rouge}/${TEAM_MAX}` : `Vol libre${game.map === 'mer' ? ' en mer' : game.map === 'ville' ? ' en ville' : ''}`;
        detail.textContent = `${mode} · ${game.players} joueur${game.players > 1 ? 's' : ''}${game.names.length ? ` · ${game.names.join(', ')}` : ''}`;
        button.append(title, detail);
        button.addEventListener('click', () => {
            lobbyChoice = game.id;
            multiCode.value = '';
            multiCode.focus();
            multiStatut.classList.remove('erreur');
            multiStatut.textContent = `Partie de ${game.host} : tapez son code (demandez-le à ${game.host}), puis « Rejoindre »`;
            renderLobby();
        });
        item.append(button);
        return item;
    }));
}
multiplayer.addEventListener('lobby', ({ detail }) => { if (multiDialog.open) renderLobby(detail); });
// Partie rejointe ou quittée : la liste est cachée en partie, remontrée après
multiplayer.addEventListener('status', () => { if (multiDialog.open) renderLobby(); });
lobbyVisible.addEventListener('change', () => multiplayer.setListed(lobbyVisible.checked));
document.getElementById('multi').addEventListener('click', openMultiDialog);
document.getElementById('multi').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') openMultiDialog();
});

// Pseudo : fenêtre Multijoueur et menu Profil (en vol), les deux champs restent d'accord. Changé en cours de partie, il
// part avec le prochain message d'état (plusieurs fois par seconde) : les autres le voient aussitôt sur l'étiquette de
// notre avion, dans la liste des joueurs et le salon
const profilePseudo = document.getElementById('profil-pseudo');
try { multiPseudo.value = profilePseudo.value = localStorage.getItem('pseudo') ?? ''; } catch { /* stockage indisponible */ }
function pseudo() {
    const name = multiPseudo.value.replace(/\s+/g, ' ').trim().slice(0, 20) || 'Pilote';
    try { localStorage.setItem('pseudo', name); } catch { /* stockage indisponible */ }
    return name;
}
function renamePilot(source) {
    multiPseudo.value = profilePseudo.value = source.value.replace(/\s+/g, ' ').trim().slice(0, 20);
    const name = pseudo();
    if (name === multiplayer.name) return;
    multiplayer.name = name;
    if (multiplayer.code) {
        multiplayer.dispatchEvent(new CustomEvent('players', { detail: [...multiplayer.players.keys()] }));   // listes refaites
        chat.add(null, `Vous vous appelez maintenant ${name}`);
    }
}
for (const field of [multiPseudo, profilePseudo]) {
    field.addEventListener('change', () => renamePilot(field));
    field.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
            renamePilot(field);
            field.blur();   // (rend le clavier au pilotage)
        }
    });
}

// Mode de la partie à créer : Vol libre (classique) ou Wardog (deux équipes, capture des terrains)
let createMode = 'libre';
const modeHelp = document.getElementById('multi-mode-aide');
const MODE_HELP = {
    libre: 'Vol libre à plusieurs : chacun vole où il veut, combat possible en F-15.',
    wardog: `Wardog : équipe bleue (départ ESME) contre équipe rouge (départ AIX), ${TEAM_MAX} pilotes au plus par `
        + 'équipe. Capturez le terrain adverse : restez dans sa zone (2 km, sous 300 m) sans ennemi pendant 30 s.',
    navy: `Wardog Navy : en mer, chaque équipe part de son porte-avions, ${TEAM_MAX} pilotes au plus par équipe. Capturez le `
        + 'porte-avions adverse : restez dans sa zone (2 km, sous 300 m) sans ennemi pendant 30 s.',
    'wardog-troll': 'Wardog troll : comme Wardog, mais chaque fois que vous êtes abattu… What is love ?',
};
// Wardog troll : carte masquée, révélée (ou remasquée) par le ruban « Démasquer » sous les modes de jeu
const trollReveal = document.getElementById('troll-reveal');
trollReveal.addEventListener('click', () => {
    const card = document.querySelector('#multi-modes button[data-mode="wardog-troll"]');
    card.hidden = !card.hidden;
    trollReveal.textContent = card.hidden ? '🎭 Démasquer' : '🎭 Masquer';
    trollReveal.setAttribute('aria-expanded', String(!card.hidden));
    if (card.hidden && createMode === 'wardog-troll') document.querySelector('#multi-modes button[data-mode="wardog"]').click();
});
for (const button of document.querySelectorAll('#multi-modes button')) {
    button.addEventListener('click', () => {
        createMode = button.dataset.mode;
        for (const other of document.querySelectorAll('#multi-modes button')) {
            other.classList.toggle('actif', other === button);
            other.setAttribute('aria-checked', String(other === button));
        }
        updateCreateChoice();
    });
}
// Carte de la partie à créer, et règles des porte-avions (en mer) ; Wardog en mer : « Wardog Navy »
let createMap = MAP, createRules = soloCarrierRules;
function updateCreateChoice() {
    for (const button of document.querySelectorAll('#multi-cartes button')) {
        button.classList.toggle('actif', button.dataset.carte === createMap);
        button.setAttribute('aria-checked', String(button.dataset.carte === createMap));
    }
    for (const button of document.querySelectorAll('#multi-pa button')) {
        button.classList.toggle('actif', button.dataset.regles === createRules);
        button.setAttribute('aria-checked', String(button.dataset.regles === createRules));
    }
    document.getElementById('multi-pa').hidden = createMap !== 'mer' || Boolean(multiplayer.code);
    const navy = createMap === 'mer';
    document.querySelector('#multi-modes button[data-mode="wardog"] strong').textContent = navy ? 'Wardog Navy' : 'Wardog';
    document.querySelector('#multi-modes button[data-mode="wardog"] small').textContent = navy
        ? 'Bleus contre rouges : capturez le porte-avions adverse' : 'Bleus contre rouges : capturez le terrain adverse';
    modeHelp.textContent = createMode === 'wardog' && navy ? MODE_HELP.navy : MODE_HELP[createMode];
    if (createMode === 'wardog-troll' && navy) modeHelp.textContent += ' (en mer, depuis les porte-avions)';
    // Carte « Provence » : un seul aérodrome (LFMA), pas de terrain adverse : Wardog impossible (l'équipe bleue, seule
    // à tenir un terrain, gagnerait chaque manche dès son début, voir refereeTick) ; vol libre seulement
    const single = createMap === 'provence';
    for (const button of document.querySelectorAll('#multi-modes button[data-mode^="wardog"]')) button.disabled = single;
    if (single && createMode !== 'libre') {
        document.querySelector('#multi-modes button[data-mode="libre"]').click();   // (rappelle updateCreateChoice)
        return;
    }
    if (single)modeHelp.textContent += ' Carte Provence : un seul aérodrome, Wardog indisponible.';
}
for (const button of document.querySelectorAll('#multi-cartes button')) {
    button.addEventListener('click', () => { createMap = button.dataset.carte; updateCreateChoice(); });
}
for (const button of document.querySelectorAll('#multi-pa button')) {
    button.addEventListener('click', () => { createRules = button.dataset.regles; updateCreateChoice(); });
}
updateCreateChoice();
document.getElementById('multi-creer').addEventListener('click', () => {
    const single = createMap === 'provence';   // (Wardog impossible sur un seul aérodrome, voir updateCreateChoice)
    const mode = single ? 'libre' : createMode === 'wardog-troll' ? 'wardog' : createMode, troll = !single && createMode === 'wardog-troll';
    // Autre carte que celle chargée : la page se recharge sur la bonne carte, puis crée la partie (voir resumeAfterUpdate)
    if (createMap !== MAP) {
        try {
            sessionStorage.setItem('esme-mise-a-jour', JSON.stringify({ creer: { mode, troll, regles: createRules, listee: lobbyVisible.checked }, le: Date.now() }));
            localStorage.setItem('carte', createMap);
        } catch { /* stockage indisponible */ }
        multiStatut.classList.remove('erreur');
        multiStatut.textContent = `Chargement de la carte ${MAP_LABELS[createMap]}…`;
        location.replace(location.pathname);
        return;
    }
    multiplayer.carrierRules = createRules;
    multiplayer.setListed(lobbyVisible.checked);
    multiplayer.create(pseudo(), mode, troll);
    renderTeams();
});

// Wardog : choix de l'équipe, avec les places restantes ; une équipe complète ne peut pas être choisie
const TEAM_LABELS = { bleu: 'Équipe bleue', rouge: 'Équipe rouge' };
const enterButton = document.getElementById('multi-entrer');
let teamChosenEarly = false;   // équipe choisie avant la confirmation de la partie : on y entre à la confirmation
multiplayer.addEventListener('status', () => { if (!multiplayer.code) teamChosenEarly = false; });
function renderTeams() {
    const wardog = Boolean(multiplayer.code) && multiplayer.mode === 'wardog';
    if (!wardog) setTeamStep(false);
    document.getElementById('multi-modes').hidden = modeHelp.hidden = document.getElementById('multi-modes-titre').hidden
        = trollReveal.hidden = document.getElementById('multi-cartes').hidden = document.getElementById('multi-cartes-titre').hidden
        = Boolean(multiplayer.code);
    document.getElementById('multi-pa').hidden = createMap !== 'mer' || Boolean(multiplayer.code);
    // « Rejoindre la partie » : depuis le menu, une fois la partie créée ou rejointe (Wardog : mène au choix de l'équipe) ;
    // en vol, en Wardog : « Changer d'équipe ». Seulement une fois la partie confirmée : avant, pendant les quelques secondes
    // de connexion, le mode n'était pas encore connu et le bouton menait au choix de l'aérodrome comme en vol libre (puis
    // le choix de l'équipe s'ouvrait par-dessus en apprenant que c'était du Wardog)
    enterButton.hidden = !(multiplayer.joined && (game.inMenu || wardog));
    enterButton.textContent = game.inMenu ? 'Rejoindre la partie →' : 'Changer d’équipe →';
    spawnUi.updateAircraftChoice();
    if (!wardog) return;
    for (const team of ['bleu', 'rouge']) {
        const button = document.getElementById(`equipe-${team}`);
        const room = multiplayer.teamRoom(team);
        const mine = multiplayer.team === team;
        button.textContent = mine ? `${TEAM_LABELS[team]} ✓ (votre équipe)` : `${TEAM_LABELS[team]} · ${room > 0 ? `${room} place${room > 1 ? 's' : ''}` : 'complète'}`;
        button.disabled = !mine && room <= 0;
        button.classList.toggle('actif', mine);
    }
}
for (const team of ['bleu', 'rouge']) {
    document.getElementById(`equipe-${team}`).addEventListener('click', () => {
        // En vol, sa propre équipe : rien ne change, la fenêtre se ferme (avant : retour au hangar, avion perdu en plein vol)
        if (!game.inMenu && multiplayer.team === team && !teamChosenEarly) {
            multiDialog.close();
            return;
        }
        if (!multiplayer.setTeam(team)) {
            multiStatut.textContent = `${TEAM_LABELS[team]} complète (${TEAM_MAX} pilotes au plus)`;
            multiStatut.classList.add('erreur');
            renderTeams();
            return;
        }
        multiStatut.classList.remove('erreur');
        renderTeams();
        // Partie rejointe avec le code : le mode (Wardog) est connu ~1 s avant que la partie soit confirmée. Une équipe
        // choisie pendant ce temps est gardée, et l'on entre dès la confirmation (voir l'événement 'joined'). Avant, le
        // clic ne faisait rien d'autre que cocher l'équipe : on restait bloqué sur le choix de l'équipe
        if (!multiplayer.joined) {
            teamChosenEarly = true;
            multiStatut.textContent = `${TEAM_LABELS[team]} choisie : connexion à la partie…`;
            return;
        }
        multiStatut.textContent = `Vous êtes dans l'${TEAM_LABELS[team].toLowerCase()}`;
        // Équipe choisie (créateur compris) : on entre dans la partie, directement au hangar du terrain de l'équipe (pas
        // de choix de l'aérodrome : chaque équipe a le sien). En cours de partie, de même au hangar de la nouvelle équipe
        // (avant : l'avion restait là où il était, souvent sur la base adverse)
        enterMultiplayerGame();
    });
}
// Entrer dans la partie créée ou rejointe : fenêtre fermée, puis Wardog -> hangar du terrain de l'équipe (F-15) ;
// vol libre -> choix de l'aérodrome. En vol (fenêtre rouverte) : Wardog -> hangar de l'équipe, sinon rien
function enterMultiplayerGame() {
    if (!multiplayer.joined) return;   // (connexion en cours : mode de la partie pas encore connu)
    const team = teams.wardog();
    if (team && !multiplayer.team) return;   // (l'équipe d'abord)
    if (multiDialog.open) multiDialog.close();
    if (game.inMenu) {
        mainMenuUi.closeMainMenu();
        worldLoading.enterGame(team ? openTeamHangar : spawnUi.openAirportChoice);
    } else if (team) openTeamHangar();
}
// Wardog : étape du choix de l'équipe (le reste de la fenêtre est masqué, voir css/ : etape-equipe)
// Derrière, seulement l'aérodrome d'ESME en direct (survol du menu) : textes et cases du menu principal masqués
function setTeamStep(on) {
    multiDialog.classList.toggle('etape-equipe', on);
    document.getElementById('menu-principal').classList.toggle('vue-seule', on);
}
function showTeamStep() {
    setTeamStep(true);
    if (!multiDialog.open) openMultiDialog();
    renderTeams();
}
enterButton.addEventListener('click', () => (teams.wardog() ? showTeamStep() : enterMultiplayerGame()));
document.getElementById('equipe-retour').addEventListener('click', () => setTeamStep(false));
multiDialog.addEventListener('close', () => setTeamStep(false));
// Wardog : hangar du terrain de l'équipe (le sien au départ, d'ailleurs l'un de ceux qu'elle tient), en F-15 : le Cessna
// n'est pas fait pour le combat
async function openTeamHangar() {
    spawnUi.leaveFlightScreens();
    spawnUi.leaveHangar();
    spawnUi.airportPanel.hidden = true;
    const allowed = teams.allowedFields();
    const home = airport.list[teams.HOME_TEAMS.indexOf(multiplayer.team)];
    spawnUi.selectAirport(allowed.includes(home) ? home : allowed[0]);
    if (!combat.combatAircraft()) {
        try {
            await setAircraftType('f15');
        } catch (error) {
            console.error(error);
            mainMenuUi.showRadioMessage('F-15 : chargement impossible (vérifiez la connexion), réessayez');
        }
    }
    spawnUi.openHangar();
}
for (const type of ['players', 'mode', 'team', 'status']) multiplayer.addEventListener(type, () => renderTeams());
// Fenêtre fermée en vol, en Wardog, sans équipe (partie révélée Wardog après coup) : l'équipe qui a le moins de pilotes.
// Au menu, on peut la refermer sans choisir : on n'entre dans la partie qu'une fois l'équipe choisie
multiDialog.addEventListener('close', () => {
    if (!game.inMenu && multiplayer.code && multiplayer.mode === 'wardog' && !multiplayer.team) {
        const counts = multiplayer.teamCounts();
        multiplayer.setTeam(counts.bleu <= counts.rouge ? 'bleu' : 'rouge');
    }
});
// Le mode n'est connu qu'en recevant l'état du créateur : la partie rejointe se révèle Wardog -> choix de l'équipe
multiplayer.addEventListener('mode', ({ detail }) => {
    if (detail.mode === 'wardog' && !multiplayer.team && resumeState?.equipe && resumeState.partie === multiplayer.code) {
        // (retour après une mise à jour ou un changement de carte : même équipe, si elle a encore de la place ; on y
        // entre dès la confirmation de la partie)
        if (multiplayer.setTeam(resumeState.equipe) && !multiplayer.joined) teamChosenEarly = true;
    }
    if (detail.mode === 'wardog' && !multiplayer.team) {
        multiStatut.classList.remove('erreur');
        multiStatut.textContent = 'Partie Wardog : choisissez votre équipe';
        if (!multiplayer.isHost) showTeamStep();   // (partie rejointe : directement au choix de l'équipe)
    }
});
// Partie rejointe sur une autre carte que la nôtre : la page se recharge sur la carte de la partie, puis y revient
// toute seule (voir resumeAfterUpdate)
multiplayer.addEventListener('map', ({ detail }) => {
    try {
        localStorage.setItem('carte', detail.map);
        sessionStorage.setItem('esme-mise-a-jour', JSON.stringify({ partie: detail.code, hote: false, score: multiplayer.score,
            equipe: multiplayer.team ?? undefined, le: Date.now() }));
    } catch {
        multiStatut.textContent = `Cette partie se joue sur la carte ${MAP_LABELS[detail.map]} : choisissez-la au menu principal`;
        return;
    }
    multiStatut.classList.remove('erreur');
    multiStatut.textContent = `Partie sur la carte ${MAP_LABELS[detail.map]} : chargement…`;
    location.replace(location.pathname);
});
// Rejoindre : le code tapé. Celui de la partie où l'on est déjà (créée dans cette fenêtre) : on y reste. Avant,
// « Rejoindre » quittait d'abord la partie (seul dedans, elle disparaissait), puis la cherchait : « Aucune partie avec le
// code… » alors que le code était bon
function joinTyped() {
    const code = multiCode.value.trim().toUpperCase();
    if (!code) return;
    if (code === multiplayer.code) {
        multiStatut.textContent = `Vous êtes déjà dans la partie ${code} : les autres joueurs tapent ce code sur leur appareil (ou ouvrent le lien)`;
        multiStatut.classList.remove('erreur');
        return;
    }
    multiplayer.join(code, pseudo());
}
document.getElementById('multi-rejoindre').addEventListener('click', joinTyped);
multiCode.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') joinTyped();
});
document.getElementById('multi-quitter').addEventListener('click', () => multiplayer.leave());
document.getElementById('multi-fermer').addEventListener('click', () => multiDialog.close());
// Partie rejointe (code tapé ou lien d'invitation) : la fenêtre se ferme toute seule ; depuis le menu principal, on
// passe directement au choix de l'aérodrome (voir l'événement close). Le créateur garde la fenêtre (code à partager)
// Entrée dans une partie (en général au menu) : ce qui figeait le jeu en vol est préparé tout de suite
// - projecteurs des autres avions ajoutés à la scène (toute nouvelle lumière fait recompiler tous les shaders) ;
// - F-15 chargé d'avance, tablettes et téléphones compris (06/12/2026) : sinon, en Cessna, il se chargeait (11 Mo,
//   préparation du modèle) en plein vol, quand un autre joueur prenait un F-15, et le premier dessin des pétales de ses
//   tuyères (maillage à os) faisait deux images de 100 ms sur téléphone (profil iPhone, Campagne ; docs/images-premier-vol.md,
//   cause K). Multijoueur seulement : la mémoire du jeu en solo ne change pas ;
// - R44 de même (05/12/2026, ~6 Mo ; sauf tablettes, mémoire limitée) : chargé en vol à l'arrivée d'un joueur en R44, ses
//   textures partaient pendant le vol (vitre, 35 ms d'envoi d'un coup, image de 50 ms à l'arrivée ; cause K)
multiplayer.addEventListener('status', () => {
    if (!multiplayer.code) return;
    if (remotePlayers.ensureSpots() && sceneObjects >= 0) worldLoading.compileScene().catch(() => {});
    preloadInBackground('f15');
    if (!isTablet()) preloadInBackground('r44');
});
multiplayer.addEventListener('joined', ({ detail }) => {
    const early = teamChosenEarly;
    teamChosenEarly = false;
    if (detail.host) return;
    // Wardog, équipe déjà choisie pendant la connexion : on entre tout de suite (hangar du terrain de l'équipe)
    if (multiplayer.mode === 'wardog' && multiplayer.team && early) {
        multiStatut.textContent = `Partie ${detail.code} rejointe : ${TEAM_LABELS[multiplayer.team].toLowerCase()}`;
        enterMultiplayerGame();
        return;
    }
    if (!multiDialog.open) return;
    // Wardog : la fenêtre reste ouverte pour choisir son équipe (elle se ferme une fois l'équipe choisie). Avant, elle se
    // fermait au bout de 1,2 s et l'équipe était tirée d'office
    if (multiplayer.mode === 'wardog' && !multiplayer.team) {
        multiStatut.classList.remove('erreur');
        multiStatut.textContent = `Partie ${detail.code} rejointe (Wardog) : choisissez votre équipe`;
        showTeamStep();
        return;
    }
    // (vol libre : on entre tout de suite, au choix de l'aérodrome)
    setTimeout(() => { if (multiDialog.open && multiplayer.code === detail.code && game.inMenu) enterMultiplayerGame(); }, 1200);
});

// Retour dans la partie après un rechargement pour mise à jour (voir installUpdate) : rejointe d'office, sans
// clic. Le créateur la recrée avec le même code et le même mode (les autres ne voient qu'une courte absence) ; en
// Wardog, l'équipe d'avant est reprise et l'on arrive directement à son hangar ; le score d'avant est gardé
let resumeState = null;
try {
    resumeState = JSON.parse(sessionStorage.getItem('esme-mise-a-jour') ?? 'null');
    sessionStorage.removeItem('esme-mise-a-jour');
} catch { /* stockage indisponible */ }
if (resumeState && !(Date.now() - resumeState.le < 5 * 60000)) resumeState = null;   // (vieux de plus de 5 min : ignoré)
function resumeAfterUpdate() {
    const saved = resumeState;
    // (écran de chargement affiché par index.html dès le lancement : il couvre le menu jusqu'à ses premières images, voir
    // menuCover ; au changement de carte en vol libre, ouvert pour de bon par enterGame)
    // Carte changée au choix du départ (vol libre en solo) : retour au choix du départ, sur la nouvelle carte
    // (une fois tout le script exécuté : appelé pendant le chargement, enterGame utilisait des variables déclarées plus
    // loin (worldWarm) et plantait, la page restait au menu sur la nouvelle carte)
    if (saved?.volLibre) {
        resumeState = null;
        setTimeout(() => {
            mainMenuUi.closeMainMenu();
            worldLoading.enterGame(spawnUi.openAirportChoice);
        });
        return;
    }
    if (saved?.creer) {
        resumeState = null;
        const c = saved.creer;
        openMultiDialog();
        multiplayer.carrierRules = createRules = c.regles === 'realiste' ? 'realiste' : 'arcade';
        multiplayer.setListed(c.listee !== false);
        multiplayer.create(pseudo(), c.mode, c.troll);
        renderTeams();
        updateCreateChoice();
        return;
    }
    if (!saved?.partie || new URLSearchParams(location.search).get('partie')) return;
    multiplayer.addEventListener('joined', ({ detail }) => {
        if (detail.code !== saved.partie) return;
        resumeState = null;   // (équipe reprise une seule fois : plus tard, on la choisit comme d'habitude)
        multiplayer.score = { kills: saved.score?.kills | 0, deaths: saved.score?.deaths | 0 };
        // (créateur : la fenêtre ne se ferme pas d'elle-même, voir l'événement 'joined' plus haut)
        if (detail.host) {
            if (multiplayer.mode === 'wardog' && saved.equipe) multiplayer.setTeam(saved.equipe);
            enterMultiplayerGame();
        }
    }, { once: true });
    openMultiDialog();
    multiStatut.classList.remove('erreur');
    multiStatut.textContent = `Mise à jour installée : retour dans la partie ${saved.partie}…`;
    if (saved.hote) {
        multiplayer.setListed(saved.listee !== false);
        multiplayer.create(pseudo(), saved.mode, saved.troll, saved.partie);
    } else multiplayer.join(saved.partie, pseudo());
}

const multiPartage = document.getElementById('multi-partage');
const multiCodePartie = document.getElementById('multi-code-partie');
const multiCodeValeur = document.getElementById('multi-code-valeur');
document.getElementById('multi-copier-code').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    try {
        await navigator.clipboard.writeText(multiplayer.code ?? '');
        button.textContent = 'Code copié ✓';
        setTimeout(() => { button.textContent = 'Copier le code'; }, 2000);
    } catch {
        getSelection().selectAllChildren(multiCodeValeur);   // copie manuelle (Ctrl+C)
    }
});
const multiLien = document.getElementById('multi-lien');

// Vent de la partie : tiré au hasard à chaque vol en solo ; en multijoueur, tiré du code de la partie (le même pour
// tous ses joueurs, voir Wind.setSeed)
function newWind(seed) {
    if (TEST_MODE) windClock = 0;
    wind.setSeed(seed);
    // Turbulence et thermiques de la même graine : les mêmes pour tous les joueurs d'une partie
    airSeed = seed;
    for (const model of [planeModel, realisticModel, heliModel]) model.gusts.setSeed(seed);
    // Nuages de la même graine (CloudField.js) : mêmes positions, formes et opacités pour tous les joueurs
    clouds.setSeed(seed);
    updateCloudMap();
    atc.resetRunwayInUse();
}
const codeSeed = (code) => [...code].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
let windCode = null;
multiplayer.addEventListener('status', ({ detail }) => {
    if (multiplayer.code !== windCode) {
        windCode = multiplayer.code;
        if (windCode) newWind(codeSeed(windCode));
    }
    if (multiplayer.code && initiation?.active) initiation.stop();
    multiStatut.textContent = detail.text;
    multiStatut.classList.toggle('erreur', detail.error);
    mainMenuUi.updateMultiResume();
    multiPartage.hidden = !multiplayer.code;
    multiLien.value = multiplayer.link;
    // Code de la partie : en grand (la case CODE sert seulement à rejoindre la partie d'un autre)
    multiCodePartie.hidden = !multiplayer.code;
    multiCodeValeur.textContent = multiplayer.code ?? '';
    closeGameButton.hidden = !(multiplayer.code && multiplayer.isHost);
});
// Créateur de la partie : « Fermer la partie » la termine pour tous (les autres joueurs repassent en solo)
const closeGameButton = document.getElementById('multi-fermer-partie');
closeGameButton.addEventListener('click', () => {
    const others = multiplayer.players.size;
    if (others && !freezes.confirmDialog(`Fermer la partie ${multiplayer.code} ? ${others} autre${others > 1 ? 's' : ''} joueur${others > 1 ? 's' : ''} ${others > 1 ? 'seront renvoyés' : 'sera renvoyé'} en solo.`)) return;
    multiplayer.close();
    mainMenuUi.updateModes();
});
// Partie fermée par son créateur : on continue en solo, avec un message à l'écran
multiplayer.addEventListener('closed', ({ detail }) => {
    mainMenuUi.updateModes();
    mainMenuUi.showRadioMessage(`La partie ${detail.code} a été fermée par son créateur : vous volez maintenant en solo`);
});

document.getElementById('multi-copier').addEventListener('click', async (event) => {
    const button = event.currentTarget;   // (lu avant l'attente : currentTarget vaut null après)
    try {
        await navigator.clipboard.writeText(multiplayer.link);
        button.textContent = 'Lien copié ✓';
        setTimeout(() => { button.textContent = 'Copier le lien'; }, 2000);
    } catch {
        multiLien.select(); // copie manuelle (Ctrl+C) si le presse-papiers est refusé
    }
});

window.addEventListener('pagehide', () => multiplayer.leave());

// Tchat de la partie : messages affichés sur l'écran de vol chez tous les joueurs (voir Chat.js). Entrée pour écrire,
// sauf dans un écran sans pilotage (menu, hangar, choix du départ) ou une fenêtre ouverte
const chat = new Chat({
    multiplayer,
    root: document.getElementById('tchat'),
    canType: (event) => !mainMenuUi.isTypingTarget(event.target) && !document.querySelector('dialog[open]')
        && !event.target.closest?.('button, a, select, [role=button]')   // Entrée sur un bouton : le bouton seul
        && !game.inMenu && !game.inHangar && spawnUi.spawnDialog.hidden && spawnUi.airportPanel.hidden,
    onClose: () => view.focus(),   // le clavier repart au pilotage
});

// Choix du point de départ, de l'aérodrome et de l'avion (hangar), barre de menus : ./js/sim/SpawnChoice.js
const spawnUi = installSpawnChoice(S);

// Menu principal : version et mises à jour, choix de la carte, modes, photo, solo et multijoueur : ./js/sim/MainMenu.js
const mainMenuUi = installMainMenu(S);
// Contrôle aérien : fenêtre de la tour, fréquences, messages au choix : ./js/sim/AtcWindow.js
const atcWindow = installAtcWindow(S);
// --- Mode Initiation : un moniteur guide l'élève (voir Initiation.js) -----------------------------------------------
const $ = (id) => document.getElementById(id);
var initiation = new Initiation({
    systems, controls, avionics, atc, cockpit, airport, scene, aircraft, voices: radioVoices,
    groundHeight: (x, z) => terrain.heightAt(x, z),
    ui: {
        panel: $('moniteur'), phase: $('moniteur-phase'), count: $('moniteur-compte'), progress: $('moniteur-progression'),
        title: $('moniteur-titre'), text: $('moniteur-texte'), why: $('moniteur-pourquoi'), hint: $('moniteur-souffle'),
        advice: $('moniteur-conseil'), praise: $('moniteur-bravo'), next: $('moniteur-continuer'), grade: $('moniteur-note'),
        buttons: { next: $('moniteur-continuer'), repeat: $('moniteur-repeter'), show: $('moniteur-montrer'), skipSpeech: $('moniteur-couper'), quit: $('moniteur-quitter') },
    },
    // Leçon en anglais : contrôleurs en anglais aussi (phraséologie OACI) ; langue d'avant rétablie à la fin
    setRadioLanguage: (lang) => atcWindow.setAtcLanguage(lang),
    // Départ : avion éteint au parking N4, en solo, vue cabine
    startCold: () => {
        multiplayer.leave();
        newWind(TEST_MODE ? 1 : Math.floor(Math.random() * 2 ** 32));   // chaque leçon : nouveau vent, donc piste en service tirée à nouveau
        atc.clearLog();
        spawnUi.selectAirport(airport.main);   // les leçons ont lieu à ESME
        spawnUi.airportPanel.hidden = true;
        const spawn = airport.spawns.find((sp) => sp.id === 'stand4') ?? airport.spawns.find((sp) => sp.cold);
        mainMenuUi.closeMainMenu();
        spawnUi.leaveHangar();
        if (game.choosingSpawn) spawnUi.closeSpawnDialog();
        spawnUi.spawnAt(spawn);
        views.setCabinViewPreset(1);
        spawnUi.setMenuBar(true);
    },
    // Leçon pilote automatique : en vol à 3 000 ft au-dessus d'ESME, cap de la piste en service, croisière ~100 kt, moteur
    // en marche, avionique et KAP 140 sous tension (le test au démarrage se fait en vol)
    // (modèle réaliste imposé comme aux leçons du registre : le KAP 140 n'est alimenté qu'avec lui ; avant le 01/12/2026,
    // avec le réglage « simplifié », la leçon restait bloquée à « Le KAP 140 sous tension »)
    startAirborne: () => {
        lessonRealistic = true;
        multiplayer.leave();
        newWind(TEST_MODE ? 1 : Math.floor(Math.random() * 2 ** 32));
        atc.clearLog();
        spawnUi.selectAirport(airport.main);
        spawnUi.airportPanel.hidden = true;
        const spawn = airport.spawns.find((sp) => !sp.cold && sp.runway) ?? airport.spawns.find((sp) => !sp.cold) ?? airport.spawns[0];
        mainMenuUi.closeMainMenu();
        spawnUi.leaveHangar();
        if (game.choosingSpawn) spawnUi.closeSpawnDialog();
        spawnUi.spawnAt(spawn);
        const model = controls.model, forward = new THREE.Vector3(0, 0, -1).applyQuaternion(aircraft.quaternion);
        aircraft.position.addScaledVector(forward, -4000);
        aircraft.position.y = terrain.heightAt(aircraft.position.x, aircraft.position.z) + 3000 * 0.3048;
        model.restart(false);
        model.velocity.copy(forward).multiplyScalar(52);
        model.airspeed = 52;
        model.throttle = 0.7;
        model.setFlapLevel(0);
        model.flaps = 0;
        model.trim = THREE.MathUtils.degToRad(14);
        controls.saveState();
        avionics.baro = Math.round(wind.qnh);
        views.setCabinViewPreset(1);
        spawnUi.setMenuBar(true);
    },
    // Tour de piste de nuit (lot 15) : météo « Nuit » pendant la leçon (celle d'avant rendue à la fin) ; balisage
    // d'ESME (PCL) ; geste du moniteur : fréquence de la tour sur COM 1 (COM 2 est sur la barre avionique 2, coupée pendant
    // la leçon), cinq coups d'alternat, fréquence du Sol rendue
    setNight: (on) => {
        if (on) {
            weatherBeforeNight ??= weatherName;
            setWeather('nuit');
        } else if (weatherBeforeNight) {
            setWeather(weatherBeforeNight);
            weatherBeforeNight = null;
        }
    },
    runwayLighting: () => airport.main.runwayLighting ?? null,
    activateRunwayLights: () => {
        const tower = airport.main.aerodrome?.frequencies?.tower;
        // (une seule série : le geste est redemandé à chaque image tant que l'étape n'est pas finie)
        const pcl = pclFor(airport.main);
        if (!tower || pcl.pending || pcl.level >= 1) return;
        const mic = avionics.audio.mic, before = avionics.com1.active;
        avionics.audio.mic = 'com1';
        avionics.com1.active = Math.round(parseFloat(tower) * 1000);
        for (let i = 0; i < 5; i++) pressMic();
        avionics.com1.active = before;
        avionics.audio.mic = mic;
    },
    // Leçons du registre (lot 6, js/lessons/index.js) : départ, fin, panne moteur, radionavigation, écarts, élève aux commandes
    endAirborne: () => { lessonRealistic = false; },   // (modèle du réglage au prochain départ)
    startLesson: (setup) => lessons.startLessonSetup(setup),
    endLesson: () => lessons.endLessonSetup(),
    // (panne moteur des leçons : panne totale « engine » du module des pannes, lot 11 ; setEngineFailure, engineFailed)
    setEngineFailure: lessonFailure.setEngineFailure,
    engineFailed: lessonFailure.engineFailed,
    // (leçon « Pannes », lot 11, étape 4 : pannes voulues par la leçon, module lu par c.failures, lectures des instruments
    // pour c.readings, gestes de la démonstration)
    failures,
    setFailure: lessonFailure.setFailure,
    readInstruments: () => lessonReadings(liveReadings(), { ias: controls.model.indicatedSpeed, altimeter: hudState.altimeterIndicated(),
        verticalSpeed: controls.getVerticalSpeed(), roll: controls.getRoll() * 180 / Math.PI, pitch: Math.atan(controls.getPitchRate()) * 180 / Math.PI,
        heading: controls.getHeading(), dgOffset: avionics.dgOffset }, systems),
    setSwitch: (name, value) => lessons.setSwitch(name, value),
    // (leçon du R44, lot 14, E8 : systèmes de l'appareil piloté, R44Systems ; Vne du jour, moteur coupé compris)
    aircraftSystems: () => systems,
    heliSpeedLimits: () => heliSpeedLimits(),
    navState: () => ({ vor: nav.vor.state, obs: nav.vor.course, nav1: nav.navReceiver(avionics.nav1.active, avionics.powered(systems).navcom1, nav.vor, true), ils: nav.ils.state }),
    reviewFlight: () => (recorder.recording ? reviewFlight(recorder.flight, { runways: airport.allRunways }) : []),
    pilotInput: () => {
        const r = controls._rotationVector, pad = controls._pad;
        return r.lengthSq() > 0 || controls.accel !== 0 || Boolean(pad && Math.max(Math.abs(pad.pitch ?? 0), Math.abs(pad.roll ?? 0), Math.abs(pad.yaw ?? 0)) > 0.1);
    },
    persistProgress: !TEST_MODE,   // (mode test : progression gardée en mémoire seulement)
    getKap: () => kap,
    kapPress: (button) => kap.press(button, autopilotSensors()),
    altimeterFt: () => altimeterRead() / 0.3048,   // (lecture de l'altimètre, pannes comprises : InstrumentReadings)
    dgHeading: () => autopilotSensors().heading,
    focusCabin: views.focusCabin,
    pilotView: () => views.setCabinViewPreset(1),
    openAtc: (open) => { if (atcWindow.atcPanel.hidden === open) atcWindow.toggleAtc(open); },
    // Pendant la leçon : vent sans dérive lente, la piste en service reste celle de l'ATIS (Tour, anneaux, moniteur)
    onChange: () => {
        wind.setHold(initiation.active);
        mainMenuUi.updateModes();
        if (!initiation.active) {
            // Leçon du registre notée : note, mention et critères rangés dans le vol (carnet, débriefing)
            const g = initiation.def ? initiation.grade : null;
            const meta = g ? { lesson: g.lesson, grade: g.score, mention: g.mention, passed: g.passed,
                criteria: g.details.map((d) => ({ key: d.key, label: d.label, value: d.value, limit: d.limit, compare: d.compare, ok: d.ok, source: d.source })) } : {};
            logbook.endFlight('fin de la leçon', { summary: g || initiation.index >= (initiation.steps?.length ?? Infinity) ? initiation.summary?.() ?? '' : '', meta });
        }
    },
});

// Leçons du registre (lot 6) : départ, masse, vent, panne, liste et fenêtre de l'initiation : ./js/sim/Lessons.js
const lessons = installLessons(S);
const keepFocus = (handler) => () => { handler(); view.focus(); };
$('moniteur-continuer').addEventListener('click', keepFocus(() => initiation.continue()));
$('moniteur-repeter').addEventListener('click', keepFocus(() => initiation.repeat()));
$('moniteur-montrer').addEventListener('click', keepFocus(() => initiation.show()));
$('moniteur-couper').addEventListener('click', keepFocus(() => initiation.skipSpeech()));
$('moniteur-quitter').addEventListener('click', keepFocus(() => {
    const message = initiation.lang === 'en' ? 'Quit the lesson? The aeroplane stays where it is, in solo mode.' : 'Quitter l\'initiation ? L\'avion reste où il est, en solo.';
    if (freezes.confirmDialog(message)) initiation.stop();   // (boîte : voir FreezeRecorder.confirmDialog)
}));
mainMenuUi.updateModes();

// Lien d'invitation : index.html?partie=CODE rejoint directement la partie
// Adresse rechargée au changement de carte. Mode test : tous ses paramètres gardés (test, qualite, relais, proposer…) ;
// avant le 03/12/2026, seul ?test=1 l'était : une carte autre que Campagne revenait au préréglage Bas quel que soit ?qualite=
function mapAddress(map) {
    if (!TEST_MODE) return `${location.pathname}?carte=${map}`;
    const params = new URLSearchParams(location.search);
    params.set('carte', map);
    return `${location.pathname}?${params}`;
}
const invitation = new URLSearchParams(location.search).get('partie');
// Arrivée par le lien envoyé par un autre joueur : une seule chose à faire, cliquer « Rejoindre la partie » ; la
// fenêtre se ferme toute seule une fois dans la partie et l'on passe au choix de l'aérodrome
const invitationBox = document.getElementById('multi-invitation');
const invitationButton = document.getElementById('multi-invitation-rejoindre');
function endInvitation() {
    multiDialog.classList.remove('invitation');
    invitationBox.hidden = true;
}
if (invitation) {
    const code = invitation.toUpperCase();
    multiCode.value = code;
    document.getElementById('multi-invitation-code').textContent = code;
    invitationBox.hidden = false;
    multiDialog.classList.add('invitation');
    multiStatut.textContent = '';
    openMultiDialog();
    invitationButton.addEventListener('click', () => {
        invitationButton.disabled = true;
        invitationButton.textContent = 'Connexion…';
        multiplayer.join(code, pseudo());
    });
    multiplayer.addEventListener('status', ({ detail }) => {
        if (!detail.error || invitationBox.hidden) return;
        invitationButton.disabled = false;
        invitationButton.textContent = 'Réessayer';
    });
    multiplayer.addEventListener('joined', () => { invitationButton.textContent = 'Partie rejointe ✓'; }, { once: true });
    multiDialog.addEventListener('close', endInvitation, { once: true });
}
resumeAfterUpdate();
mainMenuUi.updateOnlineList();

// Masse et centrage (menu principal) : à la fermeture de la fenêtre, le chargement est appliqué à l'avion. Le carburant
// choisi remplit les réservoirs (et sert à chaque remise au départ) ; masse et centrage suivent ensuite le carburant
// restant, à chaque image : l'avion s'allège et son centrage avance en vol
const CG_REFERENCE = 1.0;   // m : centrage pour lequel le modèle de vol est réglé (cgOffset = 0)
const weightBalance = new WeightBalance(document.getElementById('masse-dialog'), (load) => applyLoad(load), { runwayLength: airport.runwayLength,
    aerodrome: airport.main.aerodrome?.name ?? 'ESME',
    // Météo du jeu : terrain sous l'avion, QNH de la partie, température du METAR
    weather: () => ({ elevation: terrain.heightAt(aircraft.position.x, aircraft.position.z) / 0.3048, qnh: wind.qnh, temperature: atc.metar?.temp ?? 15 }) });
let currentLoad = { ...weightBalance.load };
// (réservoirs remplis seulement si le carburant choisi a changé, ou avion posé moteur arrêté : avant le 01/12/2026,
// fermer la fenêtre en vol refaisait le plein)
function applyLoad(load, { refuel = false } = {}) {
    const fuelChanged = load.fuelLeft !== currentLoad.fuelLeft || load.fuelRight !== currentLoad.fuelRight;
    currentLoad = { ...load };
    cessnaSystems.fuelLoad = [load.fuelLeft / WB_GALLON, load.fuelRight / WB_GALLON];
    if (refuel || fuelChanged || (controls.isOnGround() && !cessnaSystems.running)) cessnaSystems.fuel = [...cessnaSystems.fuelLoad];
    cessnaSystems.dispatchEvent(new Event('change'));
    updateLoad();
}
function updateLoad() {
    const kind = aircraftLoop().weightBalance;
    if (!kind) return;   // (masse du F-15 : voir jetTick)
    if (kind === 'r44') { updateR44Load(); return; }
    const loaded = computeLoad({ ...currentLoad, fuelLeft: cessnaSystems.fuel[0] * WB_GALLON, fuelRight: cessnaSystems.fuel[1] * WB_GALLON });
    controls.model.mass = loaded.mass;   // (propriété de l'instance : l'objet CESSNA_172 partagé n'est pas touché)
    controls.model.cgOffset = loaded.cg - CG_REFERENCE;
}
applyLoad(weightBalance.load, { refuel: true });
// R44 (lot 14, E7) : page R44 de la même fenêtre (R44WeightBalancePage.js). Le chargement (kg, gal) arrive au modèle en
// écarts au chargement par défaut (R44WeightBalance.modelLoad : masse, centrage, inertie ; chargement par défaut = vol
// d'avant le lot 14, 930 kg), réservoirs suivis à chaque pas comme le Cessna. Mêmes règles de remplissage que applyLoad
const r44Balance = new R44WeightBalancePage(document.getElementById('masse-dialog'), (load) => applyR44Load(load));
let currentR44Load = { ...r44Balance.load };
const r44Loaded = { ...currentR44Load }, r44Shift = r44ModelLoad(r44Loaded);   // (objets réutilisés à chaque pas)
function applyR44Load(load, { refuel = false } = {}) {
    const fuelChanged = load.fuelMain !== currentR44Load.fuelMain || load.fuelAux !== currentR44Load.fuelAux;
    currentR44Load = { ...load };
    Object.assign(r44Loaded, load);
    r44Loaded.fuelMain = NaN;   // (calcul refait au prochain updateR44Load)
    heliSystems.fuelLoad = [load.fuelMain, load.fuelAux];
    const parked = aircraftType !== 'r44' || (controls.isOnGround() && !heliSystems.running);
    if (refuel || fuelChanged || parked) heliSystems.fuel = [...heliSystems.fuelLoad];
    updateLoad();
}
// (calcul refait seulement quand le carburant a changé : une fois par pas moteur en marche, pas aux appels de chaque image)
function updateR44Load() {
    if (r44Loaded.fuelMain === heliSystems.fuel[0] && r44Loaded.fuelAux === heliSystems.fuel[1]) return;
    r44Loaded.fuelMain = heliSystems.fuel[0];
    r44Loaded.fuelAux = heliSystems.fuel[1];
    heliModel.setLoad(r44ModelLoad(r44Loaded, r44Shift));
}
applyR44Load(r44Balance.load, { refuel: true });
// Fenêtre ouverte sur la page de l'appareil choisi (F-15 : Cessna, sans page à lui)
function openWeightBalance() {
    r44Balance.show(aircraftType === 'r44' ? 'r44' : 'c172');
    weightBalance.open();
    r44Balance.render();
}
document.getElementById('mp-masse').addEventListener('click', () => openWeightBalance());
// Aussi dans la barre de menus (Échap), pendant le vol
document.getElementById('masse-bouton').addEventListener('click', (event) => {
    event.currentTarget.blur();
    closeMenus();
    openWeightBalance();
});

// Informations de vol en vue extérieure (HUD) et état des instruments des cabines : ./js/sim/HudState.js
const hudState = installHudState(S);

// Radios de navigation : VOR, ILS, DME, voyants d'émission, panneaux VOR et ILS : ./js/sim/NavRadios.js
const nav = installNavRadios(S);

// Commandes de la cabine sous le pointeur : clic, molette, R44 : ./js/sim/CabinPointer.js
const cabinPointer = installCabinPointer(S);
// Bruits de l'environnement : pluie (étouffée en cabine), roulement des pneus selon le revêtement
const flapMotion = new FlapMotion();
let flapSoundsTime = performance.now(), flapTicks = 0;
function updateSounds() {
    // Pluie là où est l'avion : rien au-dessus des nuages ; gouttes sur le pare-brise et bruit en conséquence
    const rain = storm.rainAt(camera.position.y);
    cockpit.setRain(rain);
    sounds.setLoop('rain', rain * (chaseView ? 0.8 : 0.25));
    sounds.setLoop('rainCockpit', rain * (chaseView ? 0 : 0.9));
    // (menu, hangar, choix du départ : vol figé, mais l'avion peut être resté « au sol en roulant » si on a quitté
    // en pleine course : sans ce test, le roulement des pneus continuait au menu)
    const rolling = controls.isOnGround() && !controls.isCrashed() && !game.choosingSpawn
        ? Math.min(1, controls.getSpeed() / 20) * 0.6 : 0;
    const surface = controls.getSurface(), grass = surface === 'grass', water = surface === 'water';
    const rate = 0.7 + controls.getSpeed() / 40;
    sounds.setLoop('rollAsphalt', grass || water ? 0 : rolling, rate);
    // Sur l'eau : le bruissement de l'herbe, plus grave et plus fort, fait le clapotis des roues qui fendent l'eau
    sounds.setLoop('rollGrass', grass ? rolling : water ? Math.min(1, rolling * 1.6) : 0, water ? rate * 0.55 : rate);
    // Moteur des volets : seulement pendant qu'ils bougent, clac de fin de course à l'arrêt ; plus fort en cabine
    // (il est dans l'aile, au-dessus). Mouvement jugé sur les images qui ont fait un pas de physique (FlapMotion.js :
    // au-dessus de 120 i/s, des images sans pas faisaient claquer et couper le moteur pendant toute la course)
    const soundsNow = performance.now();
    const { moving, stopped } = flapMotion.update(controls.getFlaps(), flapTicks, (soundsNow - flapSoundsTime) / 1000, !game.choosingSpawn);
    flapSoundsTime = soundsNow;
    flapTicks = 0;
    if (stopped) sounds.play('flapsStop', { volume: chaseView ? 0.06 : 0.15 });
    // (fichier enregistré bas, -25 dBFS ; volontairement discret)
    sounds.setLoop('flapMotor', moving ? (chaseView ? 0.08 : 0.2) : 0, 1);
    // Pompe à carburant électrique (pompe auxiliaire du c182s) : bourdonnement tant qu'elle tourne, bruit de
    // ralentissement à l'arrêt (sous le plancher, à peine audible dehors ; fichiers enregistrés bas, -34 dBFS)
    const pumpOn = systems.fuelPumpRunning && !game.choosingSpawn;
    if (spawnUi.fuelPumpOn && !pumpOn && !game.choosingSpawn) sounds.play('fuelPumpStop', { volume: chaseView ? 0.04 : 0.25 });
    spawnUi.fuelPumpOn = pumpOn;
    sounds.setLoop('fuelPump', pumpOn ? (chaseView ? 0.04 : 0.25) : 0, 1);
    // Gyroscope électrique de l'indicateur de virage (gyro.wav du c172p) : sous tension, la toupie monte en régime
    // en ~3 s ; coupée, elle ralentit en roue libre (~45 s). Hauteur du son = régime ; volume en racine du régime
    // pour que le sifflement reste audible pendant toute la décélération
    const now = performance.now();
    const dt = Math.min(0.1, (now - spawnUi.lastGyroTime) / 1000);
    spawnUi.lastGyroTime = now;
    if (game.choosingSpawn) spawnUi.gyroSpin = 0;
    else spawnUi.gyroSpin = systems.turnCoordinatorPowered
        ? Math.min(1, spawnUi.gyroSpin + dt / 3)
        : Math.max(0, spawnUi.gyroSpin - dt / 45);
    const gyroLevel = game.choosingSpawn ? 0 : Math.sqrt(spawnUi.gyroSpin) * (chaseView ? 0.02 : 0.13);
    sounds.setLoop('gyro', gyroLevel, Math.max(0.05, spawnUi.gyroSpin));
    // Ambiance extérieure : léger souffle d'air et oiseaux, avion au sol seulement, très étouffée en cabine. Couverte
    // par le moteur : presque plus rien dès le ralenti (~800 tr/min). Pas d'oiseaux la nuit ni sous la pluie ; le
    // souffle suit le vent de la météo
    const onGround = controls.isOnGround() && !controls.isCrashed() && !game.choosingSpawn;
    const engineMask = THREE.MathUtils.clamp(1 - systems.rpm / 700, 0.06, 1);
    const ambience = onGround ? engineMask : 0;
    const day = 1 - (weather?.night ?? 0);
    sounds.setLoop('birds', ambience * day * (1 - rain) * (chaseView ? 0.05 : 0.01));
    sounds.setLoop('breeze', ambience * (0.4 + 0.6 * (weather?.wind ?? 0.3)) * (chaseView ? 0.15 : 0.03));
    // Feu anticollision : petit tic à chaque allumage (double éclat, en phase avec AircraftLights), rien à l'extinction.
    // Entendu de l'extérieur seulement
    const beaconLit = systems.lights.beacon && !game.choosingSpawn && beaconOn(clock.elapsedTime);
    if (beaconLit && !spawnUi.beaconWasOn && chaseView) sounds.click(0.1, 1300 + Math.random() * 200);
    spawnUi.beaconWasOn = beaconLit;
}

const aircraftVelocity = new THREE.Vector3();
const lastAircraftPosition = aircraft.position.clone();

// Compteur de performances (touche P) : images par seconde, temps de calcul, appels de dessin, triangles
const perfPanel = document.getElementById('perf');
const perfText = document.getElementById('perf-texte');
// Session précédente du journal (Journal.js), affichée sous les chiffres : dernière étape, mémoire, pertes de contexte,
// et sa fin (arrêt brutal : onglet tué par iOS) ; bouton pour copier tout le journal et le transmettre
{
    const previous = journal.previous;
    const box = document.getElementById('perf-journal');
    if (previous) {
        box.textContent = `\n${describe(previous)}`;
        box.classList.toggle('alerte', previous.fin?.raison === 'arret-brutal');
        box.hidden = false;
    }
    // (fermé à la souris : ouvert à la souris par le voyant des anomalies, il ne se fermait que par la touche P ; Milan,
    // 07/12/2026 : « le journal ouvert, on ne peut plus le refermer ». Aussi par Échap : voir SpawnChoice.js)
    document.getElementById('perf-fermer').addEventListener('click', () => settings.set('perf', false));
    document.getElementById('perf-copier').addEventListener('click', (event) => {
        window.esmeJournal();
        event.currentTarget.textContent = 'Journal copié ✓';
    });
}
const perf = { frames: 0, time: 0, cpu: 0, calls: 0, triangles: 0, last: performance.now() };
renderer.info.autoReset = false; // le post-traitement dessine en plusieurs passes : on compte l'image entière
window.addEventListener('keydown', (event) => {
    if (event.code !== 'KeyP' || event.repeat || mainMenuUi.isTypingTarget(event.target)) return;
    if (!settings.values.perf) perfPanel.classList.add('demande');   // (demandé : visible aussi au menu principal, voir css/05)
    settings.set('perf', !settings.values.perf);
});

// Paramètres graphiques : menu ouvert depuis la case "Paramètre" du bandeau ou le bouton ⚙ Qualité
// Tablette : qualité « Moyen » par défaut (« Haut » faisait chuter les images par seconde en vol sur iPad)
// Qualité par défaut (tant que le joueur n'a rien choisi) : téléphone « Bas » (sa mémoire est bien plus petite : en « Moyen »,
// anticrénelage, ombres, halo et décor faisaient dépasser la limite de Safari, qui fermait la page au chargement de la
// partie), tablette « Moyen » ; ordinateur selon sa carte graphique depuis le 29/11/2026 (QualityAuto.pickPreset : intégrée
// « Moyen », dédiée « Haut », haut de gamme « Ultra », rendu logiciel « Très bas »), puis un cran plus bas en vol si les i/s
// restent trop bas (FpsGovernor, plus bas), tant que le joueur n'a pas choisi lui-même
const gpuName = (() => {
    try {
        const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
        return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
    } catch { return ''; }
})();
// (iPhone : jamais au-delà de Haut, mémoire ; voir Settings.js, maxPreset)
// (téléphone et tablette : Auto remis une fois par la version qui apporte le choix « Auto (recommandé) », US-175 ; mode test :
// réglages du joueur jamais écrits, dès la construction)
const settings = new Settings({ defaultPreset: pickPreset({ renderer: gpuName, phone: isPhone(), tablet: isTablet(), memoryGB: navigator.deviceMemory }),
    maxPreset: memoryLimitedPhone() ? 'haut' : null, mobile: isPhone() || isTablet(), persist: !TEST_MODE });
if (TEST_MODE) {   // (mode test : qualité « Bas », rapide sans carte graphique ; les réglages du joueur ne sont pas touchés)
    // ?qualite=nom : autre préréglage (test de visibilité : mêmes résultats en Bas et en Ultra, tests/e2e/visibilite.spec.js)
    const quality = new URLSearchParams(location.search).get('qualite');
    settings.applyPreset(PRESETS[quality] ? quality : 'bas');
}

// Page morte pendant un chargement lourd (partie, F-15) : sur téléphone et tablette, Safari ferme la page sans prévenir
// quand elle dépasse sa mémoire. Le chargement est marqué dans le stockage du navigateur pendant qu'il dure ; marque
// encore là à l'ouverture suivante = la page est morte en chargeant : qualité ramenée à « Bas » et joueur prévenu.
// Une raison par chargement (partie, départ, F-15), marque effacée quand la page est quittée normalement (rechargement
// voulu par le jeu compris) : voir LoadMark.js
const pageStorage = () => localStorage;
// (marque créée au premier appel : setupJet peut venir avant cette ligne)
function markHeavyLoad(reason, on) {
    (markHeavyLoad.mark ??= new LoadMark(pageStorage)).set(reason, on);
}
addEventListener('pagehide', () => { markHeavyLoad.mark?.left(); });
addEventListener('pageshow', (event) => { if (event.persisted) markHeavyLoad.mark?.resumed(); });
const crashedWhileLoading = LoadMark.takeCrash(pageStorage) !== null;
// Page fermée pendant un chargement ou un départ : un cran plus bas (Bas, puis Très bas : décor d'origine, sans nuages).
// Avant, seulement « Bas » : sur téléphone, c'était déjà le réglage par défaut, rien ne changeait et la page refermait
const lowerPreset = settings.preset === 'tresbas' ? null : settings.preset === 'bas' ? 'tresbas' : 'bas';
if (crashedWhileLoading && lowerPreset) {
    // (choix du jeu pour protéger l'appareil, gardé d'une visite à l'autre : avec auto, le préréglage enregistré était
    // remplacé au chargement suivant par celui de l'appareil, et la page se refaisait tuer une visite sur deux) ; baisse marquée
    // dans la sauvegarde : pas un choix du joueur, jamais remise en Auto par le passage unique (US-175, décision du 22/12/2026)
    settings.applyPreset(lowerPreset, { auto: false, afterCrash: true });
    menuNotice('Qualité réduite automatiquement', 'La page s\'est fermée pendant le dernier chargement (mémoire de l\'appareil dépassée) : la qualité graphique '
        + `est passée à « ${lowerPreset === 'tresbas' ? 'Très bas' : 'Bas'} ». Vous pourrez la remonter dans Paramètres.`);
} else if (settings.switchedToAutoNotice) {
    // (téléphone ou tablette : passage unique en Auto, US-175 ; montré une fois, le passage est déjà enregistré)
    menuNotice('Qualité graphique : Auto', settings.switchedToAutoNotice).id = 'mp-qualite-auto';
}
// Qualité au journal, en clair (« auto (bas) », « choisie (personnalisé) ») ; ses changements : js/sim/Diagnostic.js
journal.event('qualité', settings.qualityText());
// Message au joueur dans le menu principal (carte au-dessus de l'astuce iPad)
function menuNotice(heading, body) {
    const notice = document.createElement('section');
    notice.className = 'mp-carte';
    const title = document.createElement('h2');
    title.textContent = heading;
    const text = document.createElement('p');
    text.textContent = body;
    notice.append(title, text);
    document.getElementById('mp-astuce-ipad').before(notice);
    return notice;
}
// Fenêtre des réglages : application des réglages, limite d'images, aides au pilotage : ./js/sim/SettingsUi.js
const settingsUi = installSettingsUi(S);

// Périphériques : manches, yokes, palonniers, manettes (Gamepad API, lot 2) : ./js/sim/Peripherals.js
const peripherals = installPeripherals(S);

// Pannes programmables : fenêtre Commandes > Pannes, procédure lisible en vol, fonctions des périphériques (lot 11) : ./js/sim/FailuresUi.js
const failuresUi = installFailuresUi(S);

function updatePerf(cpuTime) {
    perf.frames++;
    perf.cpu += cpuTime;
    perf.calls += renderer.info.render.calls;
    perf.triangles += renderer.info.render.triangles;
    renderer.info.reset();
    const now = performance.now();
    if (now - perf.last < 1000) return;
    const n = perf.frames, elapsed = (now - perf.last) / 1000;
    // (mémoire : seulement panneau affiché, l'inventaire parcourt toutes les allocations)
    const memory = perfPanel.hidden ? '' : `
mémoire ${formatInventory(freezes.currentMemory())}`;
    perfText.textContent = `${(n / elapsed).toFixed(0)} i/s  ·  JS ${(perf.cpu / n).toFixed(1)} ms/image
`
        + `${Math.round(perf.calls / n)} appels de dessin  ·  ${(perf.triangles / n / 1000).toFixed(0)} k triangles
`
        + `résolution ×${renderer.getPixelRatio().toFixed(2)}  ·  ${view.width}×${view.height}`
        + (freezes.freezeLog.length ? `
à-coups : ${freezes.freezeLog.length}  ·  dernier : ${Math.max(freezes.freezeLog.at(-1).image, freezes.freezeLog.at(-1).horsImage)} ms`
            + ` (${freezes.freezeLog.at(-1).parts[0] ?? (freezes.freezeLog.at(-1).horsImage >= freezes.FREEZE_MS ? 'hors image' : '?')})` : '')
        + memory;
    perfPanel.dataset.fps = (n / elapsed).toFixed(1);
    // (cadence basse, US-155 : moyennes par image de la seconde jointes, comme au panneau P)
    diagnostic.anomalySecond(n / elapsed, elapsed, { js: perf.cpu / n, appels: perf.calls / n, triangles: perf.triangles / n });
    Object.assign(perf, { frames: 0, cpu: 0, calls: 0, triangles: 0, last: now });
}

// Enregistreur d'à-coups, erreurs de la boucle, esmeDebug, esmeFreezes, esmeJournal : ./js/sim/FreezeRecorder.js
const freezes = installFreezeRecorder(S);

// window.__sim : état du jeu et commandes pour les tests automatiques et la console (mode test) : ./js/sim/TestApi.js
installTestApi(S);

// Filet de sécurité contre le jeu figé pour de bon : ./js/sim/FreezeWatch.js
const freezeWatch = installFreezeWatch(S);

let nextFrameTime = 0;
// Touches du pilote : trim et volets (suivi), mixture, réchauffe carburateur, R44, éclairage du tableau : ./js/sim/PilotKeys.js
const pilotKeys = installPilotKeys(S);

// Préparation hors de l'image : shaders, ombres, textures, couverture du menu, préchauffage : ./js/sim/Warmup.js
const warmup = installWarmup(S);

// Commandes tactiles et panneaux de la tablette : ./js/sim/TouchUi.js
const touchUi = installTouchUi(S);

// Collisions avec les autres avions : garés et autres joueurs : ./js/sim/PlaneCollisions.js
const planeCollisions = installPlaneCollisions(S);

// --- Combat (F-15) : canon M61, missiles air-sol AGM-65, dégâts (voir Weapons.js, Damage.js, WeaponHud.js) ---------
// Touches : ↑ (tenir) canon ; ↓ mode air-sol (croix rouge au sol, qui suit la souris ; clic : la poser) ;
// → missile sur la croix ; ← reprendre la croix posée. Armes seulement en F-15, en vol. Dégâts subis sur les deux avions.
const weapons = new Weapons(scene, { terrain });
const damage = new Damage();
const ownSmoke = new SmokeTrail(scene);
const weaponHud = new WeaponHud(document.getElementById('armement'), view);
// Ligne d'aide des armes : F1 la masque ou la remet ; masquée d'elle-même après 5 vols où elle a été montrée (WeaponHelp.js)
let weaponHelp = readHelp((() => { try { return localStorage.getItem(HELP_KEY); } catch { return null; } })());
let weaponHelpSpawn = -1;   // (vol déjà compté : numéro de départ)
weaponHud.helpVisible = helpVisible(weaponHelp);
function saveWeaponHelp(state) {
    weaponHelp = state;
    weaponHud.helpVisible = helpVisible(state);
    try { localStorage.setItem(HELP_KEY, JSON.stringify(state)); } catch { /* stockage indisponible */ }
}
addEventListener('keydown', (event) => {
    if (event.code !== 'F1' || mainMenuUi.isTypingTarget(event.target)) return;
    event.preventDefault();   // (sinon l'aide du navigateur)
    if (event.repeat) return;
    saveWeaponHelp(toggleHelp(weaponHelp));
    weaponHud.message(weaponHud.helpVisible ? 'Aide des armes affichée (F1 : masquer)' : 'Aide des armes masquée (F1 : afficher)');
});
// Relevé de diagnostic (F9, Diagnostic.js) : 8 s de données du rendu, du vol, des réglages et du poste, captures
// comprises, enregistrées dans un fichier du dossier Téléchargements (rien n'est envoyé sur le réseau)
addEventListener('keydown', (event) => {
    if (event.code !== 'F9' || event.repeat || mainMenuUi.isTypingTarget(event.target) || diagnosticRunning()) return;
    event.preventDefault();
    captureDiagnostic({
        renderer, graphics, settings, journal,
        state: () => ({
            phase: freezes.gamePhase(), avion: aircraftType, vue: chaseView ? 'exterieure' : 'cabine',
            kt: Math.round(controls.getSpeed() * 1.94384), ft: Math.round(aircraft.position.y / 0.3048), cap: Math.round(controls.getHeading()),
        }),
        extra: () => ({
            carte: MAP, meteo: weatherName, reseau: window.esmeNet?.summary?.() ?? null,
            chargementEnAttente: loadingSummary().pending.map((i) => ({ name: i.name, step: i.step, state: i.state, sub: i.sub ?? null, fraction: i.fraction })),
        }),
    }, (text) => weaponHud.message(text)).catch((error) => weaponHud.message(`Relevé impossible : ${error.message}`, true));
});

// Anomalie notée : journal, voyant, panneau P, envoi automatique (réglage), proposition d'envoi (une fois)
// (anomalie relevée pendant le chargement, avant cette partie du fichier : journal seulement, le reste à la fin de la partie)
function anomalyFound(entry) {
    journal.anomaly(entry);
    try {
        diagnostic.updateAnomalyIndicator();
        if (settings.values.anomalyReports) diagnostic.reportSender.send(entry).catch(() => {});
        if (entry.gravite !== 'info') diagnostic.proposeReports();
    } catch {
        (anomalyBacklog ??= []).push(entry);
    }
}
var anomalyBacklog;   // (var : utilisable avant sa ligne, pendant le chargement ; traitées à la fin de cette partie)

// Diagnostic en temps réel (03/12/2026) : ./js/sim/Diagnostic.js
const diagnostic = installDiagnostic(S);
// (anomalies relevées pendant le chargement, avant le diagnostic : traitées maintenant)
for (const entry of anomalyBacklog?.splice(0) ?? []) anomalyFound(entry);

// Combat (F-15) : bouclier, armes, missiles, leurres, dégâts, victoires, mode troll : ./js/sim/Combat.js
const combat = installCombat(S);

// Mode Wardog (deux équipes, capture des terrains) et tableau des scores : ./js/sim/Wardog.js
const teams = installWardog(S);

// Panneaux de l'écran de vol sur tablette et téléphone : ./js/sim/TouchPanels.js
const touchPanels = installTouchPanels(S);
// --- Chargement et entrée en partie -----------------------------------------------------------------------------
// Tout ce qui sert au vol se charge dès l'ouverture de la page, pendant le menu principal (voir Loading.js). À l'entrée
// en partie (Vol libre, Multijoueur, Initiation), l'écran de chargement attend ce qui manque, compile les shaders et
// dessine quelques images derrière lui (préchauffage), puis la partie s'ouvre d'elle-même (son : clics du menu).
// Relevé avant ce changement : 0,8 s figée à l'arrivée au hangar (shaders compilés à leur première image), des à-coups
// de 130 à 270 ms en vol (vue cabine, décollage), sons (18 Mo) téléchargés seulement au premier clic

// Sons : téléchargés et décodés tout de suite (contexte audio encore suspendu : il démarre au premier geste). Une tâche
// plus tard : la création du contexte audio bloque la page (jusqu'à 1,6 s au premier lancement du navigateur, service
// audio à froid) ; faite ici, elle retardait le départ de toutes les requêtes du chargement (modèles, décor, sons)
// (chronométré, US-149 : contexte audio créé, 140 à 157 ms au profil de l'iPad sous Chromium, voir OffFrameWork.js)
setTimeout(offFrameWork.wrap('son', () => {
    for (const sound of [stallWarning, bankAngleWarning, terrainWarning, engineSound, sounds]) sound.unlock().catch(() => { /* refait au prochain geste */ });
}), 0);
// Ciel étoilé : chargé d'avance (avant : au premier passage à la nuit, en vol). iPhone / iPad : à la première nuit
// seulement (panorama de 4096 x 1024 : 21 Mo en mémoire graphique et 16 Mo d'image décodée, pour rien de jour)
if (!memoryLimited()) nightSky.preload();

// Dalles du terrain vues depuis chaque endroit où la caméra peut sauter (aérodromes, hangars, départs, menu) :
// construites d'avance et gardées (voir Terrain.prebuild)
function terrainViewpoints() {
    const points = [];
    for (const field of airport.list) {
        for (const spawn of field.spawns) points.push(new THREE.Vector3(spawn.x, 0, spawn.z));
        for (const hangar of field.hangars) points.push(new THREE.Vector3(hangar.spot.x, 0, hangar.spot.z));
        for (const view of Object.values(cameraRig.SPAWN_VIEWS)) {
            const s = cameraRig.spawnViewState(view, field);
            points.push(s.target.clone(), new THREE.Vector3(s.target.x + Math.sin(s.yaw) * Math.cos(s.pitch) * s.distance, 0,
                s.target.z + Math.cos(s.yaw) * Math.cos(s.pitch) * s.distance));
        }
    }
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 4) points.push(new THREE.Vector3(215 + Math.cos(a) * 520, 0, 20 + Math.sin(a) * 520));
    return points;
}
const terrainLoading = track('terrain', 'Relief autour des aérodromes', () => new Promise((resolve) => setTimeout(resolve, 200))
    .then(() => (PROVENCE ? provenceReady : null))   // (carte « Provence » : relief réel d'abord)
    .then(() => terrain.prebuild(terrainViewpoints(), Math.max(viewDistance, scene.fog?.far ?? 0, 2400) + 600,
        (fraction) => progress(terrainLoading.item, fraction))), { weight: 3 });
terrainLoading.catch(() => {});

// Chargement et entrée en partie : préchauffage du monde (shaders, feux de nuit, textures, vues), écran de chargement : ./js/sim/WorldLoading.js
const worldLoading = installWorldLoading(S);

let initiationErrorShown = false;
let lastTouchInset = '', lastLeftReserve = -1;
// Avion choisi la dernière fois (hangar) : repris au lancement (le F-15 se charge pendant le menu principal). Suivi par
// l'écran de chargement : avant, la partie pouvait s'ouvrir avant lui (préchauffage fait avec le Cessna, qui
// apparaissait au hangar avant d'être remplacé)
try {
    const savedType = localStorage.getItem('avion');
    if (savedType === 'f15' || savedType === 'r44') {
        track('avion', savedType === 'f15' ? 'F-15C Eagle' : 'Robinson R44', () => setAircraftType(savedType))
            .catch(() => setAircraftType('c172'));
    }
} catch { /* stockage indisponible */ }

// Boucle d'images protégée : une erreur dans une image ne l'arrête plus. three.js ne redemande l'image suivante qu'après
// la fin de celle-ci : une seule erreur figeait le jeu pour de bon (image immobile, réseau toujours actif), puis le
// filet de sécurité rechargeait la page (« déconnecté », score perdu). L'image fautive est sautée, l'erreur notée
// (voir recordError) et le jeu continue
renderer.setAnimationLoop((time) => {
    try {
        drawFrame(time);
    } catch (error) {
        freezes.recordError('image', error);
        try { graphics.render(); } catch { /* rien de plus à faire pour cette image */ }
    }
});
// Pilote automatique KAP 140 (KAP140.js, lot 4) : Cessna, modèle de vol réaliste, alimenté par la barre avionique 1 et
// le disjoncteur AUTO PILOT. Capteurs : cap du conservateur (figé sans dépression, avec son écart), altimètre (calage),
// vitesse verticale, inclinaison, récepteur NAV 1 ; sortie : servos de tangage, de roulis et de trim (PlaneControls)
// Capteurs choisis un par un comme dans l'avion (lot 11, étape 1c ; InstrumentReadings.js) : altitude et vario sur la
// statique du KAP 140 (pannes `static`, prise de secours ; un altimètre bloqué au tableau ne le touche pas), cap du
// conservateur (toupies, conservateur bloqué) ;
// inclinaison et assiette vraies (coordonnateur électrique et accéléromètre du KAP 140 : la panne `vacuum` ne le coupe
// pas) ; ias et tas vraies (le KAP 140 ne lit pas l'anémomètre). Sans panne : mêmes valeurs qu'avant, au bit près
let dgHeadingRaw = 0;
function autopilotSensors() {
    // (conservateur du Cessna : cap des toupies, Gyros.js, qui ralentissent et dérivent sans dépression ; toupies saines : cap
    // vrai, comme avant le lot 11, où il était figé d'un coup sans dépression)
    const dg = instrumentReadings.gyros;
    if (aircraftLoop().pistonEngine && !dg.healthy) dgHeadingRaw = dg.indicate(0, 0, controls.getHeading()).heading;
    else if (systems.vacuum) dgHeadingRaw = controls.getHeading();
    const powered = avionics.powered(systems);
    const navData = nav.navReceiver(avionics.nav1.active, powered.navcom1, nav.vor, true);
    navData.isIls = nav.ilsByKhz.has(avionics.nav1.active);
    navData.groundSpeed = Math.hypot(controls.model.velocity.x, controls.model.velocity.z);
    const A = controls.model.aircraft;
    // (capteurs lus : autopilotSensorValues ; valeurs vraies du pas, unités d'avant le lot 11)
    const truth = { dgHeading: ((dgHeadingRaw + avionics.dgOffset) % 360 + 360) % 360, altimeter: hudState.altimeterIndicated(),
        verticalSpeed: controls.getVerticalSpeed(), bank: controls.model.bankAngle ?? 0, pitch: controls.model.pitchAttitude ?? 0,
        ias: controls.model.indicatedSpeed, tas: controls.model.airspeed };
    return {
        powered: Boolean(aircraftLoop().navRadios) && controls.model.realistic && powered.autopilot && !game.choosingSpawn,
        ...autopilotSensorValues(liveReadings(), truth), bug: avionics.hdgBug, onGround: controls.isOnGround(), nav: navData,
        baro: avionics.baro, manualTrim: controls.manualTrim,
        trimFree: controls.model.trim > A.trimTabMin + 0.01 && controls.model.trim < A.trimTabMax - 0.01,
    };
}
// Capteurs du moniteur des leçons (InstructorPilot) : ceux du KAP 140 avec l'altimètre, le vario et le cap vrais (sans
// panne : valeurs d'avant le lot 11, au bit près), plus le dérapage et les gaz
function trueSensors(sensors) {
    return trueSensorValues(sensors, { heading: controls.getHeading(), altimeter: hudState.altimeterIndicated(), verticalSpeed: controls.getVerticalSpeed(),
        side: controls.model.sideAcceleration ?? 0, throttle: controls.getThrottle() });
}
function updateAutopilot(delta) {
    const dt = Math.min(delta, 0.1);
    const sensors = autopilotSensors();
    const output = kap.update(dt, sensors);
    // Leçons du lot 6 : le moniteur a les commandes (bouton Montrer, InstructorPilot.js) : sa sortie remplace celle du
    // KAP 140 sur le même canal ; capteurs tous vrais (trueSensors : une démonstration vole juste même pendant une panne
    // d'instrument ; cap vrai, pas celui du conservateur : les consignes des leçons sont en cap vrai)
    let demo = null;
    if (initiation?.demonstrating && dt > 0 && !game.choosingSpawn && !replay) {
        demo = initiation.instructorOutput(dt, trueSensors(sensors));
    }
    controls.setAutopilotOutput(demo ?? output);
    // (panne moteur des leçons : panne « engine » du module des pannes depuis le lot 11, appliquée par Systems.update)
}
kap.addEventListener('disconnect', () => navAudio.disconnect());
kap.addEventListener('pft', () => navAudio.disconnect());   // fin du test au démarrage : alarme (p. 8)
kap.addEventListener('alert', () => navAudio.altitudeAlert());

// Masse d'air autour de l'appareil (lot 3) : vent de la météo avec son cisaillement (vent annoncé à 10 m, plus fort
// au-dessus : Turbulence.shearFactor) et thermiques de jour, par beau temps, au-dessus de la terre (Turbulence.thermalAt).
// Mode test : pas de thermiques, sauf window.__sim.setThermals(true) (les essais réglés volent en air calme)
let airSeed = 1, thermalsEnabled = !TEST_MODE;
function updateAirMass() {
    const p = aircraft.position;
    const height = Math.max(0, p.y - terrain.heightAt(p.x, p.z));
    controls.model.wind.copy(wind.vector).multiplyScalar(shearFactor(height, { cap: atmosphereEffects.shearCap }));
    const sunny = weather.night === 0 && weather.sun >= 1.5 && !weather.overcast && !weather.rain;
    controls.model.thermal = thermalsEnabled && sunny && !game.choosingSpawn && controls.getSurface() !== 'water'
        ? thermalAt(p.x, p.z, height, wind.now(), { seed: airSeed, strength: (weather.sun >= 2.2 ? 1.2 : 1) * atmosphereEffects.thermals }) : 0;
}
// Mode test : temps accéléré (window.__sim.setTimeScale). Le temps de jeu avance de simTimeScale fois le temps réel : avant
// chaque image, des pas supplémentaires de 0,1 s au plus (le plus grand pas du jeu, voir PlaneControls) font avancer le
// vent, le modèle de vol, les systèmes, la radio et la leçon ; l'image n'est dessinée qu'une fois. Les attentes en temps
// réel de la radio sont divisées par le même facteur (TimeScale.js). En jeu, simTimeScale vaut 1 : rien ne change
let simTimeScale = 1;
let simClock = 0;   // temps simulé (mode test : window.__sim.simTime)
// Pas fixe de la simulation (PlaneControls, 1/120 s ; tests/frame-rate.test.js) : ce qui agit sur le vol avance au même
// pas que la physique, quelle que soit la cadence d'images. Avant chaque pas : horloge du vent (mode test), vent, masse
// d'air, pilote automatique ou moniteur ; après : systèmes (moteur, carburant, volets) transmis au modèle, masse,
// échantillon de l'enregistreur (instants exacts, 10 par seconde)
// Pannes (Failures.js) : avancées avant les systèmes, au même pas ; sans physique (choix du départ, crash, rejeu) : pas
// nul, rien n'avance. Déclencheurs jugés sur les valeurs vraies : hauteur au-dessus du terrain de départ, IAS du modèle
function systemsTick(dt) {
    const flying = !controls.isCrashed() && !game.choosingSpawn && !replay;
    if (flying) {
        failureTruth.heightFt = (aircraft.position.y - WHEEL_HEIGHT - failuresGroundY) / 0.3048;
        failureTruth.iasKt = kiasOf(controls.model.indicatedSpeed ?? controls.getSpeed());
        failureTruth.onGround = controls.isOnGround();
    }
    failures.tick(flying ? dt : 0, flying ? failureTruth : null);
    if (flying) systems.update(dt, controls.getThrottle(), controls.getSpeed(), aircraftLoop().engineRpm?.() ?? null);
    // Gestes attendus du pilote (FailureReactions.js), relevés sur l'état de ce pas, au temps des pannes (délai depuis le
    // début de la panne) ; écrits au carnet à l'heure du carnet (Logbook, FailureJournal)
    if (flying && failureReactions.waiting) {
        const state = observeReactions(failures.aircraft, { systems, model: controls.model, avionics, iasKt: failureTruth.iasKt });
        for (const record of failureReactions.update(failures.time, state)) logbook.noteReaction(record);
    }
    // Lectures des instruments du Cessna (InstrumentReadings.js) : toupies (Gyros.js : dépression du pas, attitude et cap
    // vrais en degrés, ceux de la cabine, cockpitState), Pitot-statique, instrument bloqué ; valeurs vraies du pas
    if (flying && aircraftLoop().pistonEngine) {
        const m = controls.model, t = instrumentTruth;
        t.cas = m.calibratedSpeed ?? 0;
        t.ias = m.indicatedSpeed ?? 0;
        t.altitude = controls.getAltitude() - WHEEL_HEIGHT;
        t.qnh = wind.qnh;
        t.setting = avionics.baro;
        t.deltaT = m.temperatureOffset ?? 0;
        t.flaps = m.flaps ?? 0;
        t.verticalSpeed = controls.getVerticalSpeed();
        t.roll = controls.getRoll() * 180 / Math.PI;
        t.pitch = Math.atan(controls.getPitchRate()) * 180 / Math.PI;
        t.heading = controls.getHeading();
        t.rpm = systems.rpm;
        instrumentReadings.update(dt, t, { failures, systems, random: gyroRandom });
    }
    controls.model.enginePower = systems.power;
    controls.model.mixture = systems.mixture ?? 1;
    controls.model.intakeDensity = systems.intakeDensity ?? 1;   // (réchauffe carburateur : air chaud admis)
    controls.model.flapsPowered = systems.flapsPowered;
    controls.model.flapJammedSide = systems.flapJammedSide ?? null;   // (volets dissymétriques : Cessna seul)
    controls.model.controlAuthority = systems.controlAuthority ?? 1;   // (panne hydraulique : F-15, R44 ; 1 sans panne)
}
controls.beforeTick = (dt) => {
    diagnostic.anomalyBeforeTick();
    if (TEST_MODE) windClock += dt;
    wind.update();
    updateAirMass();
    nav.ilsTick();
    aircraftLoop().beforeTick?.(dt);
    updateAutopilot(dt);
};
controls.afterTick = (dt) => {
    systemsTick(dt);
    aircraftLoop().afterTick?.(dt);
    updateLoad();
    logbook.recordSample(dt);
    lessonTick(dt);
    checklist.tick(dt);
    diagnostic.anomalyAfterTick(dt);
};
// Leçon (Initiation.tick) au pas de la physique, un pas sur LESSON_TICKS (30 fois par seconde de vol : conditions,
// mesures et radio du moniteur voient l'avion aux mêmes instants à toute cadence d'images) ; sans physique (choix du
// départ, crash, rejeu), une fois par image. Une erreur de la leçon ne fige jamais le simulateur
const LESSON_TICKS = 4;
let lessonTicks = 0, lessonTime = 0;
function lessonTick(dt, now = false) {
    lessonTime += dt;
    if (!now && ++lessonTicks < LESSON_TICKS) return;
    const step = lessonTime;
    lessonTicks = 0;
    lessonTime = 0;
    try { initiation.tick(step); }
    catch (error) { if (!initiationErrorShown) { initiationErrorShown = true; console.error('Initiation :', error); } }
}
// Vol d'une image : la physique par pas fixes (crochets ci-dessus) ; sans physique (choix du départ, crash, rejeu),
// vent, pilote automatique et horloge du vol avancent quand même, une fois pour l'image
function flightFrame(delta) {
    if (!replay && !game.choosingSpawn && controls.enabled !== false && !controls.isCrashed()) {
        flapTicks += controls.update(delta) ?? 0;   // (pas faits, lus par les sons des volets : updateSounds)
        return;
    }
    const dt = Math.min(delta, 0.1);
    if (replay) {   // (rejeu : physique figée, l'échantillon enregistré est posé, voir replayFrame)
        systemsTick(0);
        lessonTick(dt, true);
        return;
    }
    if (TEST_MODE && !game.choosingSpawn) windClock += dt;
    wind.update();
    updateAirMass();
    nav.ilsTick();
    updateAutopilot(dt);
    logbook.recordSample(dt);
    systemsTick(dt);
    aircraftLoop().afterTick?.(dt);
    lessonTick(dt, true);
}
// Contrôles faits une fois par image hors des pas de physique : collisions avec les autres avions, eau, porte-avions
// (coque, catapulte, brins). Sur l'état du calcul, pas sur l'avion montré entre deux pas (PlaneControls.physicsScope ;
// jusqu'à 2 m de retard en F-15 à 250 m/s)
function physicsChecks(delta) {
    controls.physicsScope(() => {
        planeCollisions.checkPlaneCollisions();
        if (!game.choosingSpawn) updateWaterSink( delta );
        if (SEA && !game.choosingSpawn) carrier.updateCarrier( delta );
    });
}
function simulateStep(delta) {
    simClock += delta;
    flightFrame(delta);
    physicsChecks(delta);
    atcWindow.updateAtc( delta );
    aircraftLoop().frame?.(delta);
    updateLoad();
}

// État de l'avion envoyé aux autres joueurs (chaque image, et au choix de la carte sous la vidéo, voir drawFrame)
// (état du calcul envoyé, pas l'avion montré entre deux pas : voir physicsChecks)
function sendNetworkState() {
    controls.physicsScope(sendNetworkStateNow);
}
function sendNetworkStateNow() {
    const own = aircraftLoop();
    freezes.guard('réseau', () => multiplayer.update( aircraft, own.sentThrottle?.() ?? controls.getThrottle() * systems.power, {
        crashed: controls.isCrashed() || game.choosingSpawn || Boolean(replay), crashes: crashCount, spawns: planeCollisions.spawnCount, lights: systems.lights, rpm: systems.rpm, weather: weatherName,
        metar: weatherName === 'reel' ? realMetar?.raw ?? null : null,
        jet: own.network?.() ?? null,   // (F-15 : train, aérofrein, volets, postcombustion, verrière)
        // (dégâts envoyés comme épaisseur de fumée × 70 : voir RemotePlayers)
        combat: { firing: weapons.firing, damage: controls.isCrashed() ? 0 : damage.smoke * 70, burning: damage.onFire && !controls.isCrashed(),
            lock: weapons.lockId, locked: weapons.locked, shield: combat.shieldLeft() },
    } ));
}

function drawFrame(time) {
    freezeWatch.lastLoopAt = performance.now();   // (filet de sécurité : la boucle tourne, voir watchFreeze)
    if (menuCover.active) warmup.watchMenuCover(time);
    // Écran de chargement : rien n'est dessiné derrière lui (sauf les images du préchauffage, voir warmUpWorld) ; toute
    // la puissance va au chargement. Chaque image de l'écran compte quand même pour l'enregistreur d'à-coups (sinon toute
    // la durée de l'écran était notée comme un seul trou hors image, voir freezeLoadingFrame)
    if (worldLoading.loadingScreen.active) {
        freezes.freezeLoadingFrame();
        return;
    }
    // Limite d'images par seconde (réglage) : on saute les rafraîchissements d'écran en trop
    // Menu principal : décor du fond (survol lent de l'aérodrome) à MENU_FPS images/s au plus. Avant, il était redessiné
    // à pleine vitesse pendant que tout le reste se chargeait derrière lui (relief, arbres, avions, sons) : la moitié du
    // temps de l'ordinateur y passait, le chargement et le menu en étaient ralentis
    const limit = game.inMenu ? (settingsUi.fpsLimit > 0 ? Math.min(settingsUi.fpsLimit, warmup.MENU_FPS) : warmup.MENU_FPS) : settingsUi.fpsLimit;
    if (limit > 0) {
        const interval = 1000 / limit;
        warmup.frameRan = false;
        if (time < nextFrameTime - 1.5) return;
        nextFrameTime = Math.max(nextFrameTime + interval, time); // rattrape le retard sans s'emballer
    }
    warmup.frameRan = true;
    const frameStart = performance.now();
    freezes.freezeFrameStart(frameStart);
    const delta = clock.getDelta();
    simClock += Math.min(delta, 0.1);   // (la part de l'image ; le temps accéléré : simulateStep)
    try { peripherals.updateGamepads(delta); } catch (error) { freezes.recordError('périphériques', error); }
    // Choix de la carte : la vidéo du fond couvre l'écran, rien n'est dessiné. Seul le réseau continue (on reste joignable) ;
    // physique, sons, relief, décor, HUD : rien à montrer, ils reprennent à l'image où la vidéo s'efface
    // (showMapPreview(null) remet mapPreviewCovers à faux tout de suite : cette image-là refait tout avant son dessin)
    if (mapPreviewCovers && !mainMenuUi.mapChoicePanel.hidden && !replay) {
        sendNetworkState();
        freezes.lap('réseau (envoi)');
        freezes.freezeFrameEnd();
        updatePerf(performance.now() - frameStart);
        return;
    }
    // Mode test, temps accéléré : pas supplémentaires avant l'image (la part de l'image elle-même : 0,1 s au plus)
    if (simTimeScale > 1 && !replay) {
        let extra = Math.min(delta, 0.25) * simTimeScale - Math.min(delta, 0.1);
        while (extra > 1e-4) {
            const step = Math.min(extra, 0.1);
            simulateStep(step);
            extra -= step;
        }
    }

    if (replay) {
        // Rejeu : physique figée, l'échantillon enregistré est posé sur l'avion (voir replayFrame)
        try { logbook.replayFrame(delta); } catch (error) { freezes.recordError('rejeu', error); }
    } else {
        flightFrame(delta);   // (vent, pilote automatique, physique, systèmes, enregistreur : par pas fixes)
        physicsChecks(delta);
    }
    aircraft.updateMatrixWorld();
    if (delta > 0) aircraftVelocity.subVectors(aircraft.position, lastAircraftPosition).divideScalar(delta);
    lastAircraftPosition.copy(aircraft.position);
    freezes.lap('vol');

    // Secousses : s'amortissent, entretenues au roulage (plus fort dans l'herbe). Elles croissent avec la vitesse
    // jusqu'à ~40 km/h, puis diminuent : à l'approche du décollage, l'aile porte l'avion et déleste les roues
    views.shake *= Math.exp(-4 * delta);
    // Buffet avant le décrochage (modèle réaliste du 172, RigidBodyModel : model.buffet de 0 à 1) : la cabine tremble, au
    // plus ~3 mm à l'œil (BUFFET_SHAKE × 0,3 × 0,5), rien en vol normal
    const buffet = aircraftLoop().buffet?.() ?? 0;
    if (buffet && !controls.isCrashed()) views.shake = Math.max(views.shake, views.BUFFET_SHAKE * buffet);
    if (controls.isOnGround() && !controls.isCrashed()) {
        const speed = controls.getSpeed();
        const wheelLoad = Math.max(0.15, 1 - (speed / (controls.rotateSpeed * 1.5)) ** 2);
        const roughness = { grass: 0.0015, water: 0.0022 }[controls.getSurface()] ?? 0.0003;
        views.shake = Math.max(views.shake, Math.min(speed, 12) * wheelLoad * roughness);
    }
    views.updateHeadTarget( delta );
    // (mode test : la radio avance au même pas que la physique, 0,1 s au plus, même sous forte charge)
    // (0,1 s au plus, comme la physique, dans tous les modes : avant le 01/12/2026, hors mode test, téléphone verrouillé
    // 30 s pendant une leçon, l'étape « stable 5 s » passait sans voler et la note était faussée)
    const lessonDelta = Math.min(delta, 0.1);
    // (leçon elle-même : au pas de la physique, lessonTick ; ici, ce qui se voit : cibles, balises, cadres)
    // Une erreur de la leçon ne doit jamais figer le simulateur (radio, caméra et rendu viennent après)
    try { initiation.update( delta ); }
    catch (error) { if (!initiationErrorShown) { initiationErrorShown = true; console.error('Initiation :', error); } }
    checklist.frame();
    spawnUi.updateSpawnMarkers();
    if (!replay) atcWindow.updateAtc( lessonDelta );
    cameraRig.updateCamera( delta );
    freezes.lap('caméra, ATC, initiation');
    // Molette de trim (touches W / X, ou à la souris) : un cran entendu tous les 0,6°
    pilotKeys.trimTravel += Math.abs(controls.getTrim() - pilotKeys.lastTrim);
    pilotKeys.lastTrim = controls.getTrim();
    if (pilotKeys.trimTravel >= 0.6) {
        pilotKeys.trimTravel = 0;
        sounds.click(0.22);
    }

    updatePropeller( delta );
    // Systèmes : moteur, carburant, électricité ; le modèle de vol en reçoit la puissance et l'alimentation des volets
    const mixtureInput = aircraftLoop().mixtureLever ? pilotKeys.mixtureKeys.KeyU - pilotKeys.mixtureKeys.KeyY : 0;
    if (mixtureInput && !game.choosingSpawn) systems.setMixture(systems.mixture + mixtureInput * pilotKeys.MIXTURE_RATE * Math.min(delta, 0.1));
    if (pilotKeys.panelLightsKey && !game.choosingSpawn) {
        const before = systems.panelLights;
        systems.setPanelLights(before + pilotKeys.panelLightsKey * pilotKeys.PANEL_LIGHTS_RATE * Math.min(delta, 0.1));
        // Un cran du rhéostat entendu tous les 10 %
        pilotKeys.panelLightsTravel += Math.abs(systems.panelLights - before);
        if (pilotKeys.panelLightsTravel >= 0.1) {
            pilotKeys.panelLightsTravel = 0;
            sounds.click(chaseView ? 0.15 : 0.3);
        }
    }
    // (C172 : le régime vient du modèle de vol, équilibre moteur / hélice ; le levier de mixture lui est transmis.
    // Systèmes : à chaque pas fixe de la physique, voir controls.afterTick ; leviers pris en compte au pas suivant)
    const jet = aircraftType === 'f15', heli = aircraftType === 'r44', cessna = aircraftType === 'c172';
    if (jet && !replay) updateJet(delta);
    else if (jet && jetModel) animateReplayJet(delta);
    // (durée de l'image, 0,1 s au plus comme la physique : chute du bout de la poutre arrachée, US-153 ; sans elle, le
    // morceau restait figé en l'air à ×1 : tests/e2e/poutre-r44.spec.js)
    if (heli && !replay) updateHeli(Math.min(delta, 0.1));
    // R44 hors de son vol (autre appareil, rejeu) : son coupé ou celui du vol rejoué (avant le 01/12/2026, ses boucles
    // gardaient leur dernier volume : moteur et rotor du R44 entendus pendant tout un rejeu, et après)
    else logbook.replayHeliSound(heli);
    // Au départ (choix du spawn, touche R), le moteur qui tourne déjà monte en ~1 s au lieu d'arriver d'un coup :
    // ses graves, relevés, faisaient un "boum" comme un coup de tonnerre
    spawnUi.spawnFade = game.choosingSpawn ? 0 : Math.min(1, spawnUi.spawnFade + delta / 1.2);
    // En cabine : plus faible et étouffé (passe-bas)
    engineSound.setCabin(!chaseView);
    const engineVolume = controls.isCrashed() || game.choosingSpawn ? 0 : (chaseView ? 1 : 0.45) * spawnUi.spawnFade * spawnUi.spawnFade;
    engineSound.update(cessna ? systems.rpm : 0, cessna ? engineVolume : 0, { running: cessna && systems.running, cranking: cessna && systems.cranking, roughness: cessna ? systems.roughness : 0 });
    jetSound.setCabin(!chaseView);
    jetSound.update({
        engines: jet && replay ? logbook.replayJetEngines() : jetSystems.engines, jfs: jet && jetSystems.jfsRunning, jfsLevel: jetSystems.jfs, speed: controls.getSpeed(),
        aoaWarning: jet && stallAlarms.f15.active,   // (tonalité d'incidence : même règle que les bandeaux, AlarmGate.js)
        gearMoving: jet && controls.model.gearPosition > 0 && controls.model.gearPosition < 1,
    }, jet ? (controls.isCrashed() || game.choosingSpawn ? 0 : (chaseView ? 0.6 : 0.4) * spawnUi.spawnFade * spawnUi.spawnFade) : 0);   // (avant 1 / 0,7 : couvrait les alarmes)
    updateSounds();
    waterSpray.update(delta, controls.getSurface() === 'water' && controls.isOnGround() && !controls.isCrashed());
    updateLoad();
    freezes.guard('HUD', () => hudState.updateHud(delta));
    freezes.lap('systèmes, sons, HUD');
    // Envoyé aussi au menu, au hangar et au choix du départ (avion masqué chez les autres, comme une épave) : avant,
    // rien ne partait tant que le joueur n'avait pas choisi son départ, et personne ne pouvait rejoindre sa partie
    // (« Aucune partie avec le code… » alors que le code était bon)
    sendNetworkState();
    // Multijoueur : le vent suit la météo du créateur de la partie (tous les joueurs ont le même vent ; météo réelle : celui
    // de son METAR, lot 3)
    const host = multiplayer.code && !multiplayer.isHost ? [...multiplayer.players.values()].find((p) => p.owner) : null;
    wind.setShared(sharedMetar(host));
    camera.updateMatrixWorld();
    engineSound.setListener( camera );
    jetSound.setListener( camera );
    r44Sound.setListener( camera );
    freezes.lap('réseau (envoi)');
    remotePlayers.engineVolume = chaseView ? 1 : 0.6; // moteurs des autres étouffés en cabine
    freezes.guard('autres joueurs', () => remotePlayers.update( delta, aircraft.position, camera, clock.elapsedTime ));
    freezes.guard('explosions', () => mainMenuUi.updateRemoteCrashes( delta ));
    freezes.lap('autres joueurs');
    freezes.guard('combat', () => touchPanels.updateCombat( delta ));
    if (!chaseView && performance.now() - cabinOverlayAt > 2000) updateCabinOverlay();
    freezes.lap('combat');
    freezes.guard('carte', () => mainMenuUi.updateMap( delta ));
    // Liste "En ligne" ouverte : distances et altitudes mises à jour chaque seconde
    if ((mainMenuUi.onlineTimer -= delta) <= 0) {
        mainMenuUi.onlineTimer = 1;
        if (!menuContent.get(mainMenuUi.onlineMenu).hidden) mainMenuUi.updateOnlineList();
    }
    clouds.setSeeThrough( game.choosingSpawn && !game.inHangar ); // choix de l'aérodrome / du départ, vu d'en haut
    // (nuages volumiques aussi : la caméra du choix du départ, ~625 m, est à hauteur des nuages ; ils cachaient le terrain)
    graphics.clouds3d.hidden = game.choosingSpawn && !game.inHangar;
    cloudLayer.setSeeThrough(game.choosingSpawn && !game.inHangar);
    clouds.update( camera );
    cloudLayer.update( delta, camera, weather.wind );
    for (const object of detailedObjects) {
        object.visible = object.boundingSphere.distanceToPoint(camera.position) < DETAIL_DISTANCE;
    }
    nightSky.update( camera );
    // (étoiles et Lune : 0,25° par minute ; recalculées toutes les 30 s de temps simulé)
    if (nightSky.mesh.visible && Math.abs(simClock - skyUpdatedAt) > 30) {
        nightSky.setSky(currentSky());
        skyUpdatedAt = simClock;
    }
    storm.update( delta, camera, aircraftVelocity, chaseView ? 0 : 3 );
    freezes.lap('carte, nuages, ciel');
    // PAPI : couleur vue de l'œil du pilote, même en vue extérieure
    pilotEyeWorld.copy(cockpit.eye).multiplyScalar(CABIN_SCALE).add(COCKPIT_POSITION).applyMatrix4(aircraft.matrixWorld);
    // Dessin limité à ce qui est visible : dalles du terrain et aérodromes au-delà du brouillard cachés
    const drawRange = updateViewReach();
    // (menu : aucune dalle construite dans l'image, elles le sont en arrière-plan ; voir Terrain.update)
    terrain.update( camera.position, drawRange, false, game.inMenu ? 0 : undefined );
    // Ombre du relief lointain (éclairage complet, ombres actives, soleil levé ; voir Terrain.updateReliefShadow)
    terrain.updateReliefShadow(camera.position, graphics.sunDirection, graphics.lightingLevel === 'complet' && graphics.sunDirection.y > 0.02);
    roads?.update(camera.position, drawRange);
    updateRunwayLighting();
    airport.update( delta, Math.min(1, wind.speed / 20), camera, wind.direction, pilotEyeWorld, drawRange + 1500 );
    airport.updateHangars( delta, aircraft.position );
    // (lot 16 : autour de l'appareil regardé, celui d'un autre joueur quand on le suit)
    const viewed = cameraRig.viewTarget()?.position ?? aircraft.position;
    decorShadowCenter.set(viewed.x, terrain.heightAt(viewed.x, viewed.z), viewed.z);
    scenery.update( camera.position, clock.elapsedTime, decorShadowCenter );
    terrain.animate( clock.elapsedTime );
    freezes.lap('relief, aérodromes, décor');
    crashEffect.update( delta );
    aircraftLights.update( camera, clock.elapsedTime );
    nav.updateIls(delta);
    nav.updateVor( delta );
    if (cessna) controlSurfaces?.update( delta, controls.getInputs(), controls.getFlaps(), controls.getTrim() );
    if (gear && cessna) {
        const inputs = controls.getInputs();
        gear.update( delta, inputs.yaw + inputs.roll * 0.5, controls.getSpeed(), controls.isOnGround() );   // même braquage que FlightModel
    }
    // Instruments et manches animés en cabine, et en vue extérieure quand on est assez près pour les voir
    // (R44 : toujours, ses rotors tournent par cette animation)
    if (heli || !chaseView || camera.position.distanceTo(aircraft.position) < 30) cockpit.update( delta, hudState.cockpitState() );
    updateFog();
    updateStallWarning(delta);
    updateNavAudio(delta);
    freezes.lap('cabine, instruments');

    // Ombres : zone centrée sur l'avion (elle s'étend dans l'axe du soleil : l'ombre de l'avion au sol y reste, même en
    // vol) ; en cabine, zone resserrée (ombres fines dans l'habitacle)
    shadowCenter.copy(viewed);
    graphics.update( shadowCenter, !chaseView, decorShadowCenter );
    graphics.setAlarm( aircraftLoop().stallWarning && controls.isStalled() ? 0.5 + 0.3 * Math.sin(clock.elapsedTime * 10) : 0 );
    touchPanels.updateF15Warnings( delta );
    touchUi.touchControls.update(!game.inMenu && !game.inHangar && !game.choosingSpawn && !replay && !simulatorElement.classList.contains('photo'));
    touchUi.tabletPanels?.update(delta, !game.inMenu && !game.inHangar && !game.choosingSpawn && !replay && !simulatorElement.classList.contains('photo'));
    hudState.flightHud.bottomInset = touchUi.touchControls.inset;   // jauges du HUD au-dessus des commandes tactiles
    // Bouton et panneau ILS (bas gauche) : au-dessus des jauges, qui montent elles-mêmes au-dessus du manche tactile
    if (touchUi.tabletPanels) {
        const reserve = Math.round(touchUi.tabletLeftReserve());
        if (reserve !== lastLeftReserve) {
            lastLeftReserve = reserve;
            simulatorElement.style.setProperty('--reserve-gauche', `${reserve}px`);
        }
    }
    const insetKey = `${touchUi.touchControls.inset.left}/${touchUi.touchControls.inset.right}/${touchUi.touchControls.insetWidth.left}/${touchUi.touchControls.insetWidth.right}`;
    if (insetKey !== lastTouchInset) {
        lastTouchInset = insetKey;
        simulatorElement.style.setProperty('--tactile-gauche', `${touchUi.touchControls.inset.left}px`);
        simulatorElement.style.setProperty('--tactile-droite', `${touchUi.touchControls.inset.right}px`);
        simulatorElement.style.setProperty('--tactile-largeur-gauche', `${touchUi.touchControls.insetWidth.left}px`);
        simulatorElement.style.setProperty('--tactile-largeur-droite', `${touchUi.touchControls.insetWidth.right}px`);
    }
    freezes.lap('ombres, alarmes, tactile');
    warmup.checkNewShaders(performance.now());
    if (freezes.gamePhase() === 'vol' && !replay) worldLoading.precompileNightLights(performance.now());
    // Compilation en arrière-plan : le dessin l'attend au plus MAX_RENDER_PAUSE ms (avant : jusqu'à 8 s, et sans fin si
    // three.js ne signalait jamais la fin, par exemple après une erreur dans un shader)
    // (en vol seulement ; au menu, au hangar et au choix du départ, l'image attend la fin de la compilation comme avant :
    // dessiner plus tôt forçait toute la compilation d'un coup, la page figeait jusqu'à 3,5 s pendant le chargement)
    const renderPause = game.inMenu || game.inHangar || game.choosingSpawn ? 8000 : warmup.MAX_RENDER_PAUSE;
    // (choix de la carte : la vidéo du fond couvre l'écran, rien à dessiner derrière)
    const drawing = (!shaderWarmup || performance.now() - warmup.shaderWarmupStart > renderPause) && !(mapPreviewCovers && !mainMenuUi.mapChoicePanel.hidden);
    // Changement de résolution juste avant de dessiner, et seulement si l'on dessine : redimensionner le canvas l'efface.
    // Fait après le dessin, l'image affichée était vide (éclair noir) jusqu'à l'image suivante ; fait dans une image
    // non dessinée (dessin suspendu par une compilation de shaders, fréquente juste après un départ), l'écran restait
    // noir plusieurs secondes, le temps de la compilation (F-15 sur porte-avions surtout : le plus lourd)
    // (i/s jugés contre le plafond d'images du moment : au menu principal, 30 i/s au plus)
    graphics.adaptResolution(drawing, limit);
    if (drawing && !warmup.holdUncompiled()) {
        graphics.render();
        if (menuCover.active && game.inMenu) menuCover.firstDraw ??= performance.now();
        // (contexte perdu, ou rendu mais pas encore restauré : image vide, et la capture gênerait les textures à redessiner ;
        // instantané une fois la restauration vérifiée)
        if (pendingSnapshot && !renderer.getContext().isContextLost() && !/^(perdu|rendu)$/.test(contextEvents.at(-1)?.type)) diagnostic.takeAnomalySnapshot();
    }
    freezes.lap('rendu');
    diagnostic.anomalyFrame(delta);
    freezes.freezeFrameEnd();
    updatePerf(performance.now() - frameStart);
}

// Démarrage réussi (voir index.html : écran d'erreur et nouvel essai si le simulateur ne démarre pas)
window.esmeStarted = true;
try { sessionStorage.removeItem('esme-relance'); } catch { /* stockage indisponible */ }

// Carnet de vols : enregistrement, fin du vol, rejeu 3D (lot 5) : ./js/sim/Logbook.js
const logbook = installLogbook(S);
// Check-list interactive du Cessna (lot 12) : F2, tuile de la tablette, défi rangé dans le carnet : ./js/sim/ChecklistUi.js
const checklist = installChecklist(S);
