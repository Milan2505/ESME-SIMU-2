// Carnet de vols : enregistrement, fin du vol, rejeu 3D (lot 5) (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : logbook.<nom>).
import * as THREE from 'three';
import { MapView } from '../MapView.js';
import { Replay } from '../Replay.js';
import { review as reviewFlight, failureEventText } from '../FlightReview.js';
import { FailureJournal } from '../FlightRecorder.js';
import { Debriefing } from '../Debriefing.js';
import { JET_MIL } from '../JetSystems.js';
import { R44_RATIO } from '../R44Systems.js';

export function installLogbook(S) {
    // --- Carnet de vols : enregistrement, fin du vol, rejeu (lot 5) ------------------------------------------------------
    const REC_KT = 0.514444, REC_FT = 0.3048, REC_DEG = 180 / Math.PI;
    let flightLiftedOff = false, parkedTime = 0, lastAtcEntry = null, lastFlight = null;
    // Pannes au carnet (lot 11, étape 3b ; FlightRecorder.FailureJournal) : événements du module des pannes, gestes relevés
    // (noteReaction, appelé par systemsTick) et arrêts moteur dus à une panne (noteEngineStop), écrits à l'heure du carnet
    // du pas où ils sont arrivés (S.flightClock, pas Failures.time : une seule horloge au carnet)
    const journal = new FailureJournal(S.recorder, { describe: (kind, data) => failureEventText(S.aircraftType, kind, data) });
    S.failures.onEvent((event) => journal.failure(event));

    // Seuil de la piste la plus proche : hauteur au-dessus de l'aérodrome (ft), comme Initiation (c.aal)
    function nearestThresholdGround(p) {
        let best = null, d2 = Infinity;
        for (const rw of S.airport.allRunways ?? []) {
            const d = (rw.threshold.x - p.x) ** 2 + (rw.threshold.z - p.z) ** 2;
            if (d < d2) { d2 = d; best = rw; }
        }
        return best ? S.terrain.heightAt(best.threshold.x, best.threshold.z) : S.terrain.heightAt(p.x, p.z);
    }

    // Échantillon du vol en cours (unités du pilote, voir FlightRecorder.FIELDS). ias, alt, vs, hdg, bank, pitch : valeurs
    // vraies, calculées comme avant le lot 11 (débriefing, FlightReview : VNE, VFE, approche jugées sur le vrai). Lot 11,
    // étape 1c : lectures des instruments en plus (iasLu, altLu, vsLu, aiRollLu, aiPitchLu, dgLu, rpmLu :
    // InstrumentReadings.sampleFields), seulement quand elles s'écartent du vrai (panne, toupies qui ralentissent) ; sinon
    // absentes (lecture = valeur vraie au rejeu). Gardées par l'enregistreur (colonnes facultatives, étape 3b :
    // FlightRecorder.OPTIONAL_FIELDS), et seulement dans un vol où une panne est survenue (journal.seen) : un vol sans
    // panne n'en a aucune (CSV inchangé), même au départ du parking (toupies qui se lancent). Volets dissymétriques
    // (panne flapsSplit) : braquage de chaque volet (flapsLeft, flapsRight), seulement quand ils diffèrent du commun
    function flightSample() {
        const m = S.controls.model, p = S.aircraft.position, q = S.aircraft.quaternion, inputs = S.controls.getInputs();
        const levels = m.aircraft.flapLevels ?? [0], flapMax = levels[levels.length - 1] || 0;
        const ilsOn = S.ilsByKhz.has(S.avionics.nav1.active) && S.ils.state.available;
        const rpm = S.aircraftLoop().recordedRpm?.() ?? S.systems.rpm;
        const onGround = S.controls.isOnGround();
        const limits = S.aircraftLoop().speedLimits?.() ?? null;
        return {
            x: p.x, y: p.y, z: p.z, qx: q.x, qy: q.y, qz: q.z, qw: q.w,
            ias: m.indicatedSpeed / REC_KT, tas: m.airspeed / REC_KT, gs: Math.hypot(m.velocity.x, m.velocity.z) / REC_KT,
            alt: S.altimeterIndicated() / REC_FT, agl: (p.y - S.WHEEL_HEIGHT - S.terrain.heightAt(p.x, p.z)) / REC_FT,
            aal: (p.y - S.WHEEL_HEIGHT - nearestThresholdGround(p)) / REC_FT, vs: S.controls.getVerticalSpeed() / REC_FT * 60,
            hdg: S.controls.getHeading(), bank: -S.controls.getRoll() * REC_DEG, pitch: Math.atan(S.controls.getPitchRate()) * REC_DEG,
            alpha: onGround ? 0 : (m.alpha ?? 0) * REC_DEG, load: m.loadFactor ?? 1,
            pitchIn: inputs.pitch, rollIn: inputs.roll, yawIn: inputs.yaw, brake: inputs.brake,
            throttle: S.controls.getThrottle(), rpm, flaps: S.controls.getFlaps() * flapMax, trim: S.controls.getTrim(),
            gear: m.gearDown === false ? 0 : 1, ground: onGround ? 1 : 0, stall: S.controls.isStalled() ? 1 : 0,
            loc: ilsOn ? S.ils.state.localizer : null, gsDev: ilsOn ? S.ils.state.glideslope : null,
            speedbrake: m.speedbrake ?? 0, rotor: S.aircraftLoop().rotor?.() ?? null,
            phase: S.controls.isCrashed() ? 'crash' : onGround ? (S.controls.getSpeed() > 2 ? 'roulage' : 'sol') : 'vol',
            ...(journal.seen && S.aircraftLoop().pistonEngine ? S.instrumentReadings.sampleFields({ roll: S.controls.getRoll() * 180 / Math.PI,
                pitch: Math.atan(S.controls.getPitchRate()) * 180 / Math.PI, heading: S.controls.getHeading() }) : {}),
            ...(m.flapsSide ? { flapsLeft: m.flapsSide[0] * flapMax, flapsRight: m.flapsSide[1] * flapMax } : {}),
            // R44 : Vne du jour (KIAS ; 0 : vol interdit, hors de la plaque ; lot 14, E4 : FlightRecorder.LIMIT_FIELDS)
            ...(limits ? { vne: limits.vne ?? 0 } : {}),
        };
    }

    // Un pas de physique : temps de vol, échantillon (10 par seconde), messages ATC, arrêt au parking
    function recordSample(delta) {
        if (S.replay || S.game.inMenu || S.game.inHangar || S.game.choosingSpawn || S.loadingScreen.active) return;
        if (!S.recorder.recording) {
            S.recorder.start({ aircraft: S.aircraftType, map: S.MAP, airport: S.airport.current?.aerodrome?.icao ?? S.airport.current?.aerodrome?.name ?? '',
                spawn: S.currentSpawn?.name ?? S.currentSpawn?.id ?? '', cold: Boolean(S.currentSpawn?.cold), flightModel: S.controls.model.realistic ? 'realiste' : 'simplifie',
                lesson: S.initiation?.active ? String(S.initiation.lesson ?? S.initiation.level ?? '') : '', weather: S.weatherName });
            S.flightClock = 0;
            flightLiftedOff = false;
            parkedTime = 0;
            lastAtcEntry = S.atc.log[S.atc.log.length - 1] ?? null;
            journal.start(S.failures.active);   // (pannes encore actives : écrites au début du nouveau vol)
        }
        const dt = Math.min(Math.max(delta, 0), 0.1);
        S.flightClock += dt;
        journal.flush(S.flightClock);   // (pannes, gestes, arrêts moteur de ce pas, avant son échantillon)
        if (S.controls.isCrashed()) return;
        if (S.recorder.due(S.flightClock)) S.recorder.record(S.flightClock, flightSample());   // (10 par seconde : pas à chaque pas de 1/120 s)
        // Messages radio apparus depuis le dernier échantillon
        const log = S.atc.log;
        let i = log.length;
        while (i > 0 && log[i - 1] !== lastAtcEntry) i--;
        if (lastAtcEntry && i === 0 && log[0] !== lastAtcEntry) i = Math.max(0, log.length - 1);
        for (const entry of log.slice(i)) S.recorder.event(S.flightClock, 'atc', `${entry.from === 'pilot' ? 'Pilote' : entry.station ?? entry.from} : ${entry.text}`);
        lastAtcEntry = log[log.length - 1] ?? lastAtcEntry;
        // Arrêté au sol, moteur coupé, après un vol : fin du vol (puis un nouveau vol commence s'il repart). Pas pendant une
        // leçon : c'est la fin de la leçon qui ferme le vol, avec sa note (atterrissage moteur coupé des leçons de panne)
        const stopped = flightLiftedOff && !S.initiation?.active && S.controls.isOnGround() && S.controls.getSpeed() < 0.5 && !S.systems.running;
        parkedTime = stopped ? parkedTime + dt : 0;
        if (parkedTime > 3) endFlight('arrêt au parking');
    }

    // Fin du vol enregistré : rangé dans le carnet (s'il dure au moins 20 s) ; débriefing proposé s'il y a eu un envol
    // meta : champs ajoutés au vol (leçon notée du lot 6 : lesson, grade, mention, passed, criteria)
    function endFlight(reason, { propose = true, summary = '', meta = {} } = {}) {
        if (!S.recorder.recording) return null;
        journal.flush(S.flightClock);
        S.recorder.event(S.flightClock, 'info', `Fin du vol : ${reason}`);
        const liftedOff = flightLiftedOff;
        const flight = S.recorder.stop({ minSeconds: 20, endReason: reason, ...meta, ...(summary ? { summary } : {}) });
        flightLiftedOff = false;
        parkedTime = 0;
        if (!flight) return null;
        const saved = S.flightStore.save(flight).then((id) => {
            lastFlight = { id, flight };
            return id;
        }).catch((error) => { console.warn('Carnet de vols :', error); return null; });
        if (propose && liftedOff) showEndOfFlight(flight, saved);
        return saved;
    }

    // Carte « vol enregistré » (fin du vol) : débriefing, rejeu, plus tard
    const endCard = document.getElementById('fin-vol');
    let endCardFlight = null;
    function showEndOfFlight(flight, saved) {
        if (!endCard) return;
        endCardFlight = { flight, saved };
        const minutes = Math.floor(flight.meta.duration / 60), seconds = Math.round(flight.meta.duration % 60);
        const text = endCard.querySelector('#fin-vol-duree');
        if (text) text.textContent = `${minutes} min ${String(seconds).padStart(2, '0')} s`;
        endCard.hidden = false;
    }
    document.getElementById('fin-vol-fermer')?.addEventListener('click', () => { endCard.hidden = true; });
    document.getElementById('fin-vol-rejeu')?.addEventListener('click', async () => {
        endCard.hidden = true;
        if (endCardFlight) startReplay(endCardFlight.flight, 0, await endCardFlight.saved);
    });
    document.getElementById('fin-vol-debrief')?.addEventListener('click', async () => {
        endCard.hidden = true;
        if (endCardFlight) openDebriefing(await endCardFlight.saved ?? endCardFlight.flight);
    });

    // --- Rejeu 3D ---
    const replayBar = document.getElementById('rejeu');
    async function startReplay(flight, t = 0, id = null) {
        if (!flight?.samples?.length) return false;
        if (flight.meta?.map && flight.meta.map !== S.MAP) {
            S.showViewLabel(`Ce vol a eu lieu sur la carte « ${S.MAP_LABELS[flight.meta.map] ?? flight.meta.map} » : choisissez cette carte pour le rejouer (le débriefing reste disponible)`);
            return false;
        }
        document.querySelector('dialog[open]')?.close();
        // (nouveau rejeu lancé pendant un rejeu : retour et vue de celui d'avant gardés ; avant le 01/12/2026, la sortie ne
        // ramenait plus au menu ni à la vue d'avant)
        const fromMenu = S.replay ? S.replay.from === 'menu' : S.game.inMenu;
        const chaseBefore = S.replay ? S.replay.chaseBefore : S.chaseView;
        const begin = async () => {
            endFlight('rejeu', { propose: false });
            S.combat.mouseFiring = false;   // (détente relâchée : le canon ne tire pas pendant le rejeu)
            if (S.weapons) Object.assign(S.weapons, { trigger: false, gunKey: false });
            if (S.initiation?.active) S.initiation.stop();
            if (['c172', 'f15', 'r44'].includes(flight.meta?.aircraft) && flight.meta.aircraft !== S.aircraftType) await S.setAircraftType(flight.meta.aircraft);
            if (S.game.inMenu) S.closeMainMenu();
            if (S.game.inHangar) S.leaveHangar();
            if (S.game.choosingSpawn) S.closeSpawnDialog();
            endCard && (endCard.hidden = true);
            clearTimeout(S.crashTimer);
            S.crashBanner.classList.remove('actif');
            if (S.kap.engaged) S.kap.disconnect('rejeu');
            S.controls.setAutopilotOutput(null);
            S.controls.setAxisInput(null);
            S.controls.model.restart(false);
            S.controls.enabled = false;
            S.aircraft.visible = true;
            S.replay = { player: new Replay(flight, t), camera: S.chaseView ? 'exterieure' : 'cabine', from: fromMenu ? 'menu' : 'vol', flight, id, chaseBefore };
            // (pannes : instruments et voyants du rejeu, posés à chaque échantillon par applySample ; d'ici là, aucun)
            S.instrumentReadings.replay({});
            S.failures.replayActive(new Map());
            S.simulatorElement.classList.add('rejeu');
            S.setMenuBar(false);
            if (replayBar) replayBar.hidden = false;
            updateReplayBar(true);
            S.updateCamera(0, true);
        };
        if (S.game.inMenu) await S.enterGame(begin);
        else await begin();
        return true;
    }

    function stopReplay() {
        if (!S.replay) return;
        const { from, chaseBefore } = S.replay;
        S.replay = null;
        S.instrumentReadings.replay(null);
        S.failures.replayActive(null);
        S.simulatorElement.classList.remove('rejeu');
        if (replayBar) replayBar.hidden = true;
        S.controls.enabled = true;
        if (S.chaseView !== chaseBefore) S.toggleView();
        if (from === 'menu') S.openMainMenu();
        else S.spawnAt(S.currentSpawn);
    }

    // Pose d'un échantillon : avion, vitesses, commandes, régime (instruments, HUD, gouvernes et son les lisent).
    // Pannes (lot 11, étape 3b) : les instruments prennent les lectures enregistrées (champs « Lu », posés tels quels par
    // InstrumentReadings.replay : ni recalcul ni dérive nouvelle, la panne ne compte qu'une fois) ; voyants et état des
    // systèmes montrés d'après les pannes actives à cet instant (Replay.failuresAt, événements 'panne' du carnet) ;
    // volets dissymétriques enregistrés. Rien d'intégré : même image à un instant donné quel que soit le chemin
    function applySample(s) {
        S.aircraft.position.set(s.x, s.y, s.z);
        S.aircraft.quaternion.set(s.qx, s.qy, s.qz, s.qw);
        S.aircraft.updateMatrixWorld();
        const m = S.controls.model;
        m.airspeed = (s.tas ?? 0) * REC_KT;
        m.indicatedSpeed = m.calibratedSpeed = (s.ias ?? 0) * REC_KT;
        m.throttle = s.throttle ?? 0;
        m.trim = (s.trim ?? 0) / REC_DEG;
        m.alpha = (s.alpha ?? 0) / REC_DEG;
        m.onGround = Boolean(s.ground);
        m.stalled = Boolean(s.stall);
        const levels = m.aircraft.flapLevels ?? [0], flapMax = levels[levels.length - 1] || 1;
        m.flaps = (s.flaps ?? 0) / flapMax;
        if ('flapsSide' in m) m.flapsSide = Number.isFinite(s.flapsLeft) && Number.isFinite(s.flapsRight) ? [ s.flapsLeft / flapMax, s.flapsRight / flapMax ] : null;
        m.flapLevel = levels.reduce((best, deg, i) => (Math.abs(deg - (s.flaps ?? 0)) < Math.abs(levels[best] - (s.flaps ?? 0)) ? i : best), 0);
        // (modèle réaliste : avertisseur et buffet d'après l'incidence, le décrochage et les volets enregistrés, voir
        // RigidBodyModel ; après les volets, dont dépend le seuil de l'avertisseur)
        m.stallCues?.(m.alpha);
        if ('speedbrake' in m && s.speedbrake !== null) m.speedbrake = s.speedbrake;
        // F-15 : train rejoué (avant le 01/12/2026, affiché rentré pendant tout le rejeu, au sol compris)
        if (m.aircraft.gearTime && s.gear !== null && s.gear !== undefined) { m.gearDown = s.gear >= 0.5; m.gearPosition = s.gear >= 0.5 ? 1 : 0; }
        const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(S.aircraft.quaternion).setY(0);
        if (forward.lengthSq() > 1e-6) forward.normalize();
        m.velocity.copy(forward).multiplyScalar((s.gs ?? 0) * REC_KT).setY((s.vs ?? 0) * REC_FT / 60);
        S.controls._controls.set(s.pitchIn ?? 0, s.yawIn ?? 0, s.rollIn ?? 0);
        S.controls._roll = -(s.bank ?? 0) / REC_DEG;
        S.controls._heading = s.hdg ?? 0;
        S.controls._pitch_rate = Math.tan((s.pitch ?? 0) / REC_DEG);
        S.controls._verticalSpeed = (s.vs ?? 0) * REC_FT / 60;
        if (S.aircraftLoop().pistonEngine) {
            S.systems.rpm = s.rpm ?? 0;
            S.systems.running = (s.rpm ?? 0) > 300;
        }
        // F-15 (N2 %) et R44 (% rotor) : régime rejoué pour leur son (voir replaySound)
        S.replayRegime.rpm = s.rpm ?? 0;
        S.replayRegime.rotor = s.rotor ?? s.rpm ?? 0;
        S.replayRegime.throttle = s.throttle ?? 0;
        S.instrumentReadings.replay(s);
        if (S.replay) S.failures.replayActive(S.replay.player.failuresAt(s.t));
    }

    // Son de l'appareil rejoué (F-15, R44) : d'après le régime enregistré ; avant, celui des systèmes au lancement du rejeu
    function replayJetEngines() {
        const ab = S.replayRegime.rpm > 97 ? Math.max(0, (S.replayRegime.throttle - JET_MIL) / (1 - JET_MIL)) : 0;
        for (const e of S.replayEngines) Object.assign(e, { n2: S.replayRegime.rpm, ab });
        return S.replayEngines;
    }
    function replayHeliSound(heli) {
        const playing = heli && S.replay && !S.controls.isCrashed();
        const rotorRpm = playing ? S.replayRegime.rotor / 100 * S.heliModel.aircraft.rotorRpm : 0;
        S.r44Sound.setCabin(!S.chaseView);
        S.r44Sound.update({
            engineRpm: rotorRpm * R44_RATIO, running: rotorRpm > 0.6 * S.heliModel.aircraft.rotorRpm, cranking: false, rotorRpm,
            load: playing ? 0.6 : 0, slap: 0, speed: playing ? S.controls.model.airspeed : 0, horn: false,
        }, playing && !S.game.inMenu ? (S.chaseView ? 1 : 0.7) : 0);
    }

    function replayFrame(delta) {
        const sample = S.replay.player.advance(Math.min(delta, 0.25));
        if (sample) applySample(sample);
        for (const event of S.replay.player.passedEvents()) {
            if (event.kind === 'atc' || event.kind === 'crash' || event.kind === 'touchdown' || event.kind === 'panne' || event.kind === 'reaction' || event.kind === 'arret') S.showViewLabel(event.kind === 'touchdown' ? `Toucher : ${Math.round((event.impact ?? 0) / REC_FT * 60)} ft/min` : event.text);
        }
        updateReplayBar();
    }

    // Barre du rejeu : lecture / pause, vitesses, curseur, temps, caméras
    const replayTime = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    let replaySeeking = false;
    function updateReplayBar(force = false) {
        if (!S.replay || !replayBar) return;
        const p = S.replay.player;
        const cursor = document.getElementById('rejeu-curseur');
        if (cursor) {
            if (force || cursor.max !== String(p.duration)) cursor.max = String(p.duration);
            if (!replaySeeking) cursor.value = String(p.t);
        }
        const time = document.getElementById('rejeu-temps');
        if (time) time.textContent = `${replayTime(p.t)} / ${replayTime(p.duration)}`;
        const play = document.getElementById('rejeu-lecture');
        if (play) {
            const label = p.paused ? '▶' : '⏸';
            if (play.textContent !== label) play.textContent = label;
            play.title = p.paused ? 'Lecture (Espace)' : 'Pause (Espace)';
        }
        for (const button of replayBar.querySelectorAll('[data-x]')) button.classList.toggle('actif', Number(button.dataset.x) === p.speed);
        for (const button of replayBar.querySelectorAll('[data-cam]')) button.classList.toggle('actif', button.dataset.cam === S.replay.camera);
    }
    function setReplayCamera(name) {
        if (!S.replay) return;
        S.replay.camera = name;
        if (name === 'cabine' && S.chaseView) S.toggleView();
        // (Cinéma, lot 16 : vue extérieure, plans enchaînés par CinemaDirector, voir Camera.js ; chaque changement de caméra
        // du rejeu est une coupe : historiques temporels repris de zéro)
        if ((name === 'exterieure' || name === 'cinema') && !S.chaseView) S.toggleView();
        else S.graphics.resetTemporal();
        if (name === 'libre') {
            S.spawnCam.goal.target.copy(S.aircraft.position);
            S.spawnCam.target.copy(S.aircraft.position);
            S.spawnCam.goal.distance = S.spawnCam.distance = 40;
            S.spawnCam.goal.pitch = S.spawnCam.pitch = 0.35;
        }
        S.updateCamera(0, true);
        updateReplayBar();
    }
    if (replayBar) {
        document.getElementById('rejeu-lecture')?.addEventListener('click', (event) => { S.replay?.player.toggle(); event.currentTarget.blur(); updateReplayBar(); });
        for (const button of replayBar.querySelectorAll('[data-x]')) button.addEventListener('click', () => { S.replay?.player.setSpeed(Number(button.dataset.x)); button.blur(); updateReplayBar(); });
        for (const button of replayBar.querySelectorAll('[data-cam]')) button.addEventListener('click', () => { setReplayCamera(button.dataset.cam); button.blur(); });
        const cursor = document.getElementById('rejeu-curseur');
        cursor?.addEventListener('input', () => { replaySeeking = true; S.replay?.player.seek(Number(cursor.value)); });
        cursor?.addEventListener('change', () => { replaySeeking = false; cursor.blur(); });
        document.getElementById('rejeu-quitter')?.addEventListener('click', () => stopReplay());
        document.getElementById('rejeu-debrief')?.addEventListener('click', () => {
            if (!S.replay) return;
            S.replay.player.pause();
            updateReplayBar();
            openDebriefing(S.replay.id ?? S.replay.flight, S.replay.player.t);
        });
    }
    // Clavier pendant le rejeu : Espace lecture / pause, flèches ±10 s
    window.addEventListener('keydown', (event) => {
        if (!S.replay || S.isTypingTarget(event.target) || document.querySelector('dialog[open]')) return;
        if (event.code === 'Space') { S.replay.player.toggle(); event.preventDefault(); }
        else if (event.code === 'ArrowLeft') S.replay.player.seek(S.replay.player.t - 10);
        else if (event.code === 'ArrowRight') S.replay.player.seek(S.replay.player.t + 10);
        else return;
        updateReplayBar();
    });

    // Débriefing (fenêtre Debriefing.js) : carnet, trajectoire, courbes, écarts (FlightReview.js : pistes de la carte en cours,
    // seulement si le vol y a eu lieu), rejeu depuis un instant
    const debriefing = new Debriefing(document.getElementById('debriefing-dialog'), {
        store: S.flightStore,
        createMap: (canvas) => {
            const map = new MapView(canvas, {
                heightAt: (x, z) => S.terrain.heightAt(x, z),
                waterAt: (x, z) => { const lake = S.terrain.lakeAt(x, z); return Boolean(lake) && S.terrain.groundAt(x, z, lake) < lake.level; },
                worldSize: S.mapView.worldSize,   // (Provence : 60 km, comme la carte du jeu, dont il partage le relief)
                reliefBands: S.mapView.reliefBands,
                shapes: S.city ? [{ kind: 'city', label: 'VILLE', x: S.city.center.x, z: S.city.center.z, radius: S.city.radius }, ...S.airport.mapShapes] : S.airport.mapShapes,
                runways: S.airport.allRunways, navaids: S.airport.vors, ndbs: S.airport.ndbs,
            });
            map.shareRelief(S.mapView);
            return map;
        },
        review: (flight) => reviewFlight(flight, { runways: !flight.meta?.map || flight.meta.map === S.MAP ? S.airport.allRunways : [] }),
        // Pistes pour repérer la finale par la géométrie (bande « Finale » des courbes) : seulement si le vol a eu lieu sur cette carte
        runways: (flight) => (!flight.meta?.map || flight.meta.map === S.MAP ? S.airport.allRunways : []),
        canReplay: (flight) => (flight.meta?.map && flight.meta.map !== S.MAP ? `Ce vol a eu lieu sur la carte « ${S.MAP_LABELS[flight.meta.map] ?? flight.meta.map} » : ouvrez cette carte pour le rejouer en 3D (le débriefing reste disponible ici).` : null),
        onReplay: (flight, id, t) => startReplay(flight, t, id),
    });
    function openDebriefing(target, t = 0) {
        S.closeMenus();
        return debriefing.openFlight(target, { t });
    }
    document.getElementById('vols')?.addEventListener('click', (event) => { event.currentTarget.blur(); S.closeMenus(); debriefing.openList(); });
    document.getElementById('mp-vols')?.addEventListener('click', () => debriefing.openList());
    return {
        get flightLiftedOff() { return flightLiftedOff; }, set flightLiftedOff(v) { flightLiftedOff = v; },
        get lastFlight() { return lastFlight; },
        recordSample,
        endFlight,
        startReplay,
        stopReplay,
        replayJetEngines,
        replayHeliSound,
        replayFrame,
        debriefing,
        // Pannes (lot 11, étape 3b) : geste relevé (FailureReactions, systemsTick) ; moteur arrêté par une panne
        // ({ reason, text })
        noteReaction: (record) => journal.reaction(record),
        noteEngineStop: (data) => journal.stop(data),
    };
}
