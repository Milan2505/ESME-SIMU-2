// Diagnostic en temps réel (03/12/2026) (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : diagnostic.<nom>).
import * as THREE from 'three';
import { isTablet, isPhone, isIOS, isStandalone } from '../Device.js';
import { VERSION, VERSION_DATE } from '../Version.js';
import { instantSnapshot, downloadJson, posteInfo, prepareSnapshotWorker, snapshotWorkerState, setSnapshotRead } from '../Diagnostic.js';
import { SnapshotStore } from '../SnapshotStore.js';
import { THRESHOLDS } from '../AnomalyThresholds.js';
import { browserName } from '../AnomalyReport.js';
import { cadenceMessage } from '../AnomalyMonitor.js';
import { ReportSender } from '../ReportSender.js';
import { ReportQueue, RelaySender, relayBody, relayMessage, relayButtonText, relayQueueSentMessage, relayPendingText, siteKeyFor, relayAllowed,
    displayedError, preloadAllowed, flushAllowed, verificationJournal } from '../ReportRelay.js';
import { createTurnstile } from '../Turnstile.js';
import { pendingReport as loadingPending } from '../Loading.js';

export function installDiagnostic(S) {
    // --- Diagnostic en temps réel (03/12/2026) ------------------------------------------------------------------------
    // Le jeu relève seul toute anomalie (AnomalyMonitor.js, seuils dans AnomalyThresholds.js) : performance, rendu (sonde de
    // l'image, OutputProbe.js), physique au pas fixe, chargement, multijoueur, erreurs. Chaque anomalie : entrée datée au
    // journal persistant (Journal.anomaly), voyant discret (réglage « Signaler les anomalies »), liste dans le panneau P ;
    // grave : instantané comme F9 (image comprise), au plus un par minute, gardé pour le rapport. « Envoyer le rapport »
    // (panneau P) télécharge le tout ; envoi automatique et anonyme sur réglage (ReportSender.js, proposé une fois).
    // Coût mesuré (window.__sim.anomalies.cost()) : tests/e2e/anomalies.spec.js
    const anomalyCost = { ms: 0, frames: 0, physics: 0 };
    // (instantanés des anomalies graves : les 3 derniers commencés, rangés dans l'ordre où ils ont commencé ; ceux en cours
    // attendus par « Envoyer le rapport », SnapshotStore.js)
    const snapshotStore = new SnapshotStore({ keep: 3 });
    const anomalySnapshots = snapshotStore.list;
    const anomalyFrames = [];             // 240 dernières images : [ms, kt, ft] (joints aux instantanés)
    const anomalyBefore = { p: [0, 0, 0], v: [0, 0, 0], valid: false };
    const anomalyTick = { dt: 0, aircraft: 'c172', before: anomalyBefore, p: [0, 0, 0], v: [0, 0, 0], load: 1, ground: 0, crashed: false, onGround: false };
    let anomalyMemoryAt = 0, anomalyRejected = 0, anomalyRatesAt = 0, anomalyWebglAt = 0, anomalyPreset = S.settings.preset;
    let anomalyIndicatorCount = -1;
    const anomalyGpu = S.gpuName || '?';
    // (relais du multijoueur ; mode test : aucun, sauf le relais local ?relais=). Navigateur piloté hors du mode test
    // (bancs de tools/ : mesure-commun.mjs coupe tout le réseau sauf le serveur local, mais pas les WebSocket des relais) :
    // aucun envoi. Les rapports v587 et v589 « cdn-indisponible » des voix (« Failed to fetch » à 1,5 s, 04/12/2026)
    // venaient de ces bancs : identifiants de session tirés du Math.random à graine de gamePage, Chromium 159.0.8154.6 de
    // Playwright ; aucun joueur n'était touché
    const automated = Boolean(globalThis.navigator?.webdriver) && !S.TEST_MODE;
    const reportSender = new ReportSender({ brokers: S.multiplayer.offline || automated ? [] : S.multiplayer.brokers, version: VERSION });
    // (carte graphique lue une fois ici, au chargement, pas pendant le premier instantané en vol : US-155)
    try { posteInfo(S.renderer, S.graphics); } catch { /* contexte indisponible : lu plus tard */ }
    // (fil de calcul des instantanés créé ici aussi, réseau présent : relecture du 19/12/2026, créé à chaque anomalie, il ne
    // se chargeait pas hors ligne et l'instantané était perdu ; repli sur le fil principal s'il échoue)
    try { prepareSnapshotWorker(); } catch { /* fil refusé : instantanés encodés sur le fil principal */ }

    // Classe d'appareil (« ordinateur », « tablette iOS »…) : clé de regroupement des rapports
    const deviceClass = () => `${isPhone() ? 'téléphone' : isTablet() ? 'tablette' : 'ordinateur'}${isIOS() ? ' iOS' : ''}`;

    // Contexte d'une anomalie : technique seulement (ni pseudo ni partie). Pris à chaque image sondée (stamp de la sonde,
    // US-157) : classe d'appareil (matchMedia) et navigateur lus une fois
    let anomalyDevice = null, anomalyBrowser = null;
    function anomalyContext() {
        const p = S.aircraft.position;
        anomalyDevice ??= deviceClass();
        anomalyBrowser ??= browserName(navigator.userAgent);
        return {
            version: VERSION, appareil: anomalyDevice,
            gpu: anomalyGpu, navigateur: anomalyBrowser, carte: S.MAP, avion: S.aircraftType, phase: S.gamePhase(),
            vue: S.chaseView ? 'exterieure' : 'cabine', meteo: S.weatherName, multijoueur: Boolean(S.multiplayer.code),
            reglages: { qualite: S.settings.qualityText(), preset: S.settings.preset, auto: S.settings.auto, resolution: S.settings.values.resolution, antialias: S.settings.values.antialias,
                taa: S.settings.values.taa, shadows: S.settings.values.shadows, clouds: S.settings.values.clouds, cloudRender: S.settings.values.cloudRender,
                lighting: S.settings.values.lighting, sky: S.settings.values.sky, fps: S.settings.values.fps, flightModel: S.settings.values.flightModel,
                rapportPixels: Math.round(S.renderer.getPixelRatio() * 100) / 100 },
            position: [Math.round(p.x), Math.round(p.y), Math.round(p.z)],
            kt: Math.round(S.controls.getSpeed() * 1.94384), ft: Math.round(p.y / 0.3048),
        };
    }


    // Instantané d'une anomalie grave, juste après le dessin de l'image (voir drawFrame) : copie de l'image et relecture
    // des nuages lancées dans l'image, encodage hors d'elle (US-155 : Diagnostic.js instantSnapshot) ; gardé, et noté au
    // journal, une fois fini
    function takeAnomalySnapshot() {
        const entry = S.pendingSnapshot;
        S.pendingSnapshot = null;
        const failed = (error) => S.journal.event('instantane-impossible', `${entry.type} : ${error?.message ?? error}`);
        try {
            snapshotStore.add(instantSnapshot({ renderer: S.renderer, graphics: S.graphics, settings: S.settings }, entry, anomalyFrames.slice())).then(() => {
                S.journal.event('instantane', entry.type);
            }, failed);
        } catch (error) {
            failed(error);
        }
    }

    // Physique : état avant le pas (crochet beforeTick) …
    function anomalyBeforeTick() {
        const p = S.aircraft.position, v = S.controls.model.velocity;
        anomalyBefore.p[0] = p.x; anomalyBefore.p[1] = p.y; anomalyBefore.p[2] = p.z;
        anomalyBefore.v[0] = v.x; anomalyBefore.v[1] = v.y; anomalyBefore.v[2] = v.z;
        anomalyBefore.valid = true;
    }
    // … et après (afterTick) : NaN, vitesse, accélération, charge, téléportation, sous le sol
    function anomalyAfterTick(dt) {
        const start = performance.now();
        const p = S.aircraft.position, v = S.controls.model.velocity, s = anomalyTick;
        s.dt = dt;
        s.aircraft = S.aircraftType;
        s.before = anomalyBefore.valid ? anomalyBefore : null;
        s.p[0] = p.x; s.p[1] = p.y; s.p[2] = p.z;
        s.v[0] = v.x; s.v[1] = v.y; s.v[2] = v.z;
        s.load = S.controls.model.loadFactor ?? 1;
        s.crashed = S.controls.isCrashed();
        s.onGround = S.controls.isOnGround();
        s.ground = Number.isFinite(p.x + p.z) ? S.controls.groundHeight(p.x, p.z) : NaN;
        S.anomalies.physics(s);
        anomalyBefore.valid = false;
        anomalyCost.physics += performance.now() - start;
    }

    // Images : durée (vol, page visible, temps réel), pas de physique manqués, NaN de la physique hors pas (sans physique)
    function anomalyFrame(delta) {
        const start = performance.now();
        const judged = !document.hidden && S.simTimeScale === 1 && !S.replay && S.gamePhase() === 'vol';
        S.anomalies.frame(delta * 1000, judged);
        // (à chaque image, jugée ou non : la première image jugée après une image qui ne l'était pas n'est pas comptée, voir
        // AnomalyMonitor.missed ; image de 5 s ou plus : jamais comptée)
        S.anomalies.missed(delta > 0.1 && delta < 5 ? delta - 0.1 : 0, judged);
        anomalyFrames.push([Math.round(delta * 1000), Math.round(S.controls.getSpeed() * 1.94384), Math.round(S.aircraft.position.y / 0.3048)]);
        if (anomalyFrames.length > 240) anomalyFrames.shift();
        anomalyCost.ms += performance.now() - start;
        anomalyCost.frames++;
    }

    // Gel (US-135, AnomalyMonitor.freeze) : chaque image, appelée par l'enregistreur d'à-coups (FreezeRecorder.js) : image
    // (ms passées dans l'image), gap (trou avant elle, ms ; 0 après une page cachée), parts() (parties les plus longues,
    // calculées seulement s'il y a gel) ; loading : image de l'écran de chargement (rien de jugé, ni l'image qui le suit).
    // Étape et vue suivies à chaque image : leur dernier changement est joint au gel. Page visible, temps réel seulement
    let freezePhase = null, freezeView = null;
    function anomalyFreezeFrame(image, gap, parts, loading = false) {
        if (loading) cadenceAfterLoading = true;
        const phase = loading ? 'chargement' : S.gamePhase(), view = S.chaseView;
        if (freezePhase !== null && phase !== freezePhase) S.anomalies.change('etape', `${freezePhase} -> ${phase}`);
        if (freezeView !== null && view !== freezeView) S.anomalies.change('vue', view ? 'exterieure' : 'cabine');
        const before = freezePhase ?? phase;
        freezePhase = phase;
        freezeView = view;
        const ms = image + gap;
        if (loading || ms <= S.anomalies.t.freeze.ms || document.hidden || S.simTimeScale !== 1) return;
        S.anomalies.freeze(ms, phase, before, { image: Math.round(image), horsImage: Math.round(gap), parties: parts().slice(0, 3) });
    }

    // Cadence basse qui dure (US-155, AnomalyMonitor.cadence) : jugée chaque seconde, en vol (alerte, grave) et hors vol
    // (information) ; pas la première seconde après l'écran de chargement (règle validée par Milan pour US-135), ni une
    // seconde de 2 s ou plus (onglet caché, boîte bloquante), ni le temps accéléré, ni le rejeu. Limite d'images du joueur
    // (réglage ; au menu, MENU_FPS au plus) : seuils ramenés sous elle. Alerte et grave : message au joueur (au « vous »)
    let cadenceAfterLoading = false;
    const cadenceMessages = [];           // messages montrés (mode test)
    function anomalyCadence(fps, elapsed, phase, perSecond) {
        const afterLoading = cadenceAfterLoading;
        cadenceAfterLoading = false;
        const judged = !document.hidden && S.simTimeScale === 1 && !S.replay && elapsed < 2 && !afterLoading;
        let menuFps = 30;
        try { menuFps = S.warmup.MENU_FPS ?? 30; } catch { /* pas encore prêt */ }
        const limit = S.settings.values.fps > 0 ? S.settings.values.fps : 0;
        const cap = S.game.inMenu ? (limit > 0 ? Math.min(limit, menuFps) : menuFps) : limit;
        const canvas = S.renderer.domElement, v = S.settings.values;
        const entry = S.anomalies.cadence(fps, phase, { judged, cap, seconds: elapsed, mesures: {
            js: perSecond.js, appels: perSecond.appels, triangles: perSecond.triangles,
            resolution: Math.round(S.renderer.getPixelRatio() * 100) / 100, taille: `${canvas.width}x${canvas.height}`,
            preset: S.settings.preset, auto: S.settings.auto, qualite: S.settings.qualityText(), nuages: `${v.clouds} ${v.cloudRender}`,
            carte: S.MAP, avion: S.aircraftType, vue: S.chaseView ? 'exterieure' : 'cabine' } });
        const text = cadenceMessage(entry);
        if (!text) return;
        S.weaponHud.message(text, entry.gravite === 'grave');
        cadenceMessages.push(text);
        if (cadenceMessages.length > 10) cadenceMessages.shift();
    }

    // Une fois par seconde (updatePerf) : i/s, cadence basse, messages refusés, débit des joueurs, erreurs WebGL ;
    // perSecond : moyennes par image de la seconde (js : ms de JS, appels de dessin, triangles), comme le panneau P
    function anomalySecond(fps, elapsed, perSecond = {}) {
        const start = performance.now();
        const phase = S.gamePhase();
        const judged = !document.hidden && S.simTimeScale === 1 && !S.replay && phase === 'vol';
        S.anomalies.fps(fps, judged && elapsed < 2);
        anomalyCadence(fps, elapsed, phase, perSecond);
        S.anomalies.rejected(S.multiplayer.rejected - anomalyRejected, 'relais');
        anomalyRejected = S.multiplayer.rejected;
        const now = performance.now();
        const rateWindow = THRESHOLDS.multi.rate.window * 1000;
        if (now - anomalyRatesAt >= rateWindow) {
            if (anomalyRatesAt) for (const [id, count] of S.multiplayer.stateCounts) S.anomalies.remoteRate(id, count, (now - anomalyRatesAt) / 1000);
            S.multiplayer.stateCounts.clear();
            anomalyRatesAt = now;
        }
        if (now - anomalyWebglAt >= S.anomalies.t.webgl.every * 1000) {
            anomalyWebglAt = now;
            const gl = S.renderer.getContext();
            const error = gl.isContextLost() ? 0 : gl.getError();
            if (error && error !== gl.CONTEXT_LOST_WEBGL) S.anomalies.webglError(error);
        }
        anomalyCost.ms += performance.now() - start;
    }

    // Mémoire (toutes les THRESHOLDS.leak.every s, en vol) : tas JavaScript (Chrome) et inventaire WebGL
    function anomalyMemory(phase, mb) {
        const now = performance.now();
        if (phase !== 'vol' || S.replay || now - anomalyMemoryAt < S.anomalies.t.leak.every * 1000 - 50) return;
        anomalyMemoryAt = now;
        const js = performance.memory?.usedJSHeapSize ? performance.memory.usedJSHeapSize / 1048576 : null;
        S.anomalies.memory({ js, gpu: (mb.textures ?? 0) + (mb.geometries ?? 0) + (mb.renderTargets ?? 0) });
    }

    function anomalyLongTask(ms) {
        let phase = 'chargement';
        try { phase = S.gamePhase(); } catch { /* page pas encore prête */ }
        S.anomalies.longTask(ms, phase === 'vol' && S.simTimeScale === 1);
    }

    // Sonde de l'image : chaque vignette relue ; scintillement jugé en vol, caméra sans saut depuis 0,5 s
    S.graphics.probe.judged = () => S.gamePhase() === 'vol' && !S.replay && performance.now() - (S.graphics.temporalResetAt ?? -1e9) > 500;
    S.graphics.probe.groundHeight = (x, z) => S.controls.groundHeight(x, z);
    // (instant et contexte de chaque image sondée : une anomalie de la sonde, relevée jusqu'à 34 images plus tard, garde
    // ceux de l'image fautive, US-157)
    S.graphics.probe.stamp = () => {
        try { return { t: S.anomalies.now(), contexte: anomalyContext() }; } catch { return null; }
    };
    // (?sonde=0 : sonde coupée pour toute la partie, mesure de son coût sur un vrai appareil, iPhone compris : US-157)
    if (new URLSearchParams(location.search).get('sonde') !== '0') S.graphics.probe.onFrame = (frame) => {
        const start = performance.now();
        S.anomalies.output(frame);
        anomalyCost.ms += performance.now() - start;
    };
    // Historique des nuages remis à zéro en vol : attendu après un saut de caméra, un changement de météo, de résolution ou de
    // taille de l'image (rendu redimensionné dans les 3 s : Graphics.resizedAt ; au début du vol, la mise en page change la
    // taille du canvas sans événement de la fenêtre), pas autrement : nuages redimensionnés sans que le rendu le soit
    S.graphics.clouds3d.onHistoryReset = (reason) => {
        if (S.gamePhase() !== 'vol' || S.replay) return;
        const resized = performance.now() - (S.graphics.resizedAt ?? -1e9) < 3000;
        S.anomalies.cloudReset(reason !== 'taille' || resized || S.anomalies._seconds() < S.anomalies._settleUntil, reason);
    };
    // Changements de résolution et de préréglage en rafale
    S.graphics.onPixelRatio = () => {
        S.anomalies.churn('resolution');
        S.anomalies.settle();
    };
    // (et dernier changement de réglage, joint à un gel qui le suit : préréglage, sinon les réglages changés)
    let anomalySettingsSeen = { ...S.settings.values };
    // (qualité au journal, en clair, à chaque changement : « auto (bas) », « choisie (personnalisé) » ; US-175)
    let journalQuality = S.settings.qualityText();
    S.settings.addEventListener('change', () => {
        if (S.settings.qualityText() !== journalQuality) {
            journalQuality = S.settings.qualityText();
            S.journal.event('qualité', journalQuality);
        }
        const text = (v) => JSON.stringify(v);
        const changed = Object.keys(S.settings.values).filter((k) => text(S.settings.values[k]) !== text(anomalySettingsSeen[k]));
        if (S.settings.preset !== anomalyPreset) S.anomalies.change('reglage', `preset ${anomalyPreset} -> ${S.settings.preset}${S.settings.auto ? ' (auto)' : ''}`);
        else if (changed.length) S.anomalies.change('reglage', changed.slice(0, 3).map((k) => `${k} ${text(anomalySettingsSeen[k])} -> ${text(S.settings.values[k])}`).join(', '));
        anomalySettingsSeen = { ...S.settings.values };
        if (S.settings.preset !== anomalyPreset) {
            anomalyPreset = S.settings.preset;
            S.anomalies.churn('preset');
        }
        S.anomalies.settle();
        updateAnomalyIndicator();
    });
    addEventListener('resize', () => S.anomalies.settle());
    document.addEventListener('visibilitychange', () => {
        S.anomalies.settle();
        S.anomalies.transition();   // (pas manqués : temps passé caché non compté)
    });
    document.addEventListener('aircraft-change', () => S.anomalies.resetMemory());
    // Avions distants : saccades
    S.remotePlayers.onStep = (id, step, speed, dt) => S.anomalies.remoteStep(id, step, speed, dt);
    // CDN injoignable (arbres, voix)
    addEventListener('esme-cdn-echec', ({ detail }) => S.anomalies.cdn(detail.service, detail.detail, detail.gravite));
    // Erreurs WebGL de three.js (programme qui ne compile pas, état invalide) : console.error. (Pas console.warn : three.js y
    // écrit le journal de compilation d'un programme réussi, avertissements du compilateur de Direct3D compris)
    {
        const original = console.error.bind(console);
        console.error = (...args) => {
            if (typeof args[0] === 'string' && /^THREE.WebGL/.test(args[0])) S.anomalies.report('erreur-webgl', { message: args[0].slice(0, 160) }, `three-${args[0].slice(0, 60)}`);
            original(...args);
        };
    }

    // Voyant (bas gauche) : nombre d'anomalies (alertes et graves) ; clic : panneau P
    const anomalyIndicator = document.getElementById('anomalies-voyant');
    const anomalyList = document.getElementById('perf-anomalies');
    anomalyIndicator.addEventListener('click', () => {
        S.perfPanel.classList.add('demande');   // (demandé : visible aussi au menu principal, voir css/05)
        S.settings.set('perf', true);
    });
    function updateAnomalyIndicator() {
        const shown = S.anomalies.entries.filter((e) => e.gravite !== 'info');
        const count = shown.reduce((a, e) => a + e.fois, 0);
        const visible = S.settings.values.anomalyIndicator && count > 0;
        anomalyIndicator.hidden = !visible;
        if (visible && count !== anomalyIndicatorCount) {
            anomalyIndicator.textContent = `⚠ ${count}`;
            anomalyIndicator.classList.toggle('grave', shown.some((e) => e.gravite === 'grave'));
            anomalyIndicator.title = `${count} anomalie(s) relevée(s) : détail dans le panneau de fluidité (touche P)`;
        }
        anomalyIndicatorCount = count;
        if (!S.perfPanel.hidden || anomalyList.dataset.shown) renderAnomalyList();
    }
    function renderAnomalyList() {
        const list = S.anomalies.entries.slice(-8).reverse();
        anomalyList.hidden = !list.length;
        anomalyList.dataset.shown = list.length ? '1' : '';
        anomalyList.textContent = list.length ? `\nAnomalies (${S.anomalies.total}) :\n${list.map((e) => `  ${e.le.slice(11, 19)} ${e.gravite === 'grave' ? '!! ' : e.gravite === 'alerte' ? '!  ' : '   '}${e.type}${e.fois > 1 ? ` ×${e.fois}` : ''} ${JSON.stringify(e.valeurs).slice(0, 90)}`).join('\n')}` : '';
    }
    S.settings.addEventListener('change', () => { if (!S.perfPanel.hidden) renderAnomalyList(); });

    // « Envoyer le rapport » (panneau P) : fichier JSON téléchargé (anomalies, journal, instantanés avec leurs images, poste)
    function anomalyReportData() {
        return {
            version: VERSION, versionDate: VERSION_DATE, date: new Date().toISOString(), carte: S.MAP,
            poste: (() => { try { return posteInfo(S.renderer, S.graphics); } catch { return null; } })(),
            reglages: { qualite: S.settings.qualityText(), preset: S.settings.preset, auto: S.settings.auto, valeurs: { ...S.settings.values } },
            anomalies: S.anomalies.entries, resume: S.anomalies.summary(), envoyes: reportSender.log,
            journal: S.journal.report(), erreurs: S.loopErrors.slice(), aCoups: S.freezeLog.slice(), reseau: window.esmeNet?.summary?.() ?? null,
            // (US-173 : éléments du chargement en attente, sous-étape et avancement compris)
            chargement: (() => { try { return loadingPending(); } catch { return null; } })(),
            instantanes: anomalySnapshots,
        };
    }
    // … et envoyé au relais des rapports (épique « Rapports vers les issues GitHub », js/ReportRelay.js) : sans les images,
    // jeton Turnstile neuf, issue du dépôt privé des rapports. Seulement sur le site publié ; navigateur piloté hors du
    // mode test (bancs de tools/) : aucun envoi ; mode test : seulement avec ?envoiRapport=1
    // (tests/e2e/rapport-relais.spec.js, relais et Turnstile simulés) : relayAllowed. Rien n'est fait par image.
    // US-172 (décision de Milan du 21/12/2026 ; enquête docs/recherches/US-172-rapport-turnstile.md : sur l'iPhone, aucun
    // rapport du panneau P ne partait directement, le fichier était téléchargé juste avant de demander Turnstile, bogue
    // WebKit 220621) :
    //  - envoyer d'abord (jeton Turnstile puis POST au relais), enregistrer le fichier ensuite ; sur iOS, fichier sur le
    //    bouton séparé « Enregistrer le fichier » (#perf-fichier), jamais pendant un envoi ;
    //  - script de Turnstile demandé à l'ouverture du panneau P, hors chargement et hors vol, jamais quand l'envoi n'est
    //    pas permis (preloadAllowed) ; nouveaux essais et délai : js/Turnstile.js ;
    //  - vérification ratée : journal (cause, durée, essai, étape, réseau, écran d'accueil, téléchargement) et champ
    //    « envoi » du rapport gardé ; jeton obtenu : durée au journal et dans le rapport envoyé ;
    //  - hors ligne, vérification ratée, relais indisponible, trop de rapports : gardé (file bornée, localStorage, un seul
    //    rapport par session de jeu : le plus récent), renvoyé au prochain passage au menu principal (lancement compris,
    //    une fois le menu atteint), au retour du réseau au menu, une minute après un « trop de rapports » si le joueur est
    //    au menu ; jamais en vol (flushAllowed) ; un rapport retiré de la file pleine est signalé au joueur.
    // Deux boutons : « Envoyer le rapport » du panneau P (envoi, puis fichier) et celui de la boîte d'erreur de l'écran de
    // chargement (#chargement-envoyer : envoi seul, origine « erreur » ; fichier seulement si l'envoi est coupé).
    const relayEnabled = relayAllowed({ hostname: location.hostname, testMode: S.TEST_MODE, automated,
        envoiRapport: new URLSearchParams(location.search).get('envoiRapport') });
    const relayQueue = new ReportQueue((() => { try { return localStorage; } catch { return null; } })());
    const turnstile = createTurnstile({ siteKey: siteKeyFor(location.hostname, S.TEST_MODE) });
    // Session de jeu (un chargement de la page) : un seul rapport par session dans la file ; gardée sur l'appareil, jamais
    // envoyée
    const relaySession = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    // Fichier du rapport : dernier téléchargement demandé, noté avec chaque vérification ratée (iOS : requêtes annulées
    // tant que la demande « Télécharger ? » est ouverte, bogue WebKit 220621)
    const DOWNLOAD_PENDING_MS = 30_000;   // téléchargement compté « en cours » pendant ce temps (non relu : durée de la demande d'iOS inconnue)
    let lastDownloadAt = -Infinity;
    const reportFileName = () => `esme-rapport-${VERSION}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
    function saveReportFile(data) {
        lastDownloadAt = performance.now();
        return downloadJson(reportFileName(), data);
    }
    const phaseNow = () => { try { return S.gamePhase(); } catch { return 'chargement'; } };
    function relayContext() {
        const since = performance.now() - lastDownloadAt;
        const connection = navigator.connection;
        const reseau = connection?.effectiveType ?? connection?.type;
        return { phase: phaseNow(), enLigne: navigator.onLine !== false, ...(reseau ? { reseau: String(reseau).slice(0, 20) } : {}),
            ecranAccueil: isStandalone(), telechargement: since < DOWNLOAD_PENDING_MS, ...(Number.isFinite(since) ? { telechargementMs: Math.round(since) } : {}) };
    }
    const relaySender = new RelaySender({ fetch: (...args) => fetch(...args), token: (options) => turnstile.token(options), queue: relayQueue,
        session: relaySession, context: relayContext, now: () => performance.now(),
        onVerification: (result) => S.journal.event('rapport-verification', verificationJournal(result)),
        onToken: ({ jetonMs, essai, tardif }) => S.journal.event('rapport-jeton', `jeton${tardif ? ' tardif' : ''} en ${jetonMs} ms, essai ${essai}, étape ${phaseNow()}`),
        onPostFailure: ({ erreur, ms, tardif }) => {
            const c = relayContext();
            S.journal.event('rapport-post', `POST${tardif ? ' tardif' : ''} sans réponse : ${erreur} après ${ms} ms, étape ${c.phase}, en ligne ${c.enLigne ? 'oui' : 'non'}`
                + `, téléchargement ${c.telechargement ? 'en cours' : 'non'}`);
        },
        online: () => navigator.onLine !== false, onSent: (result) => {
            S.weaponHud.message(relayQueueSentMessage(result));
            showPending();
            // (jeton tardif du dernier appui : le bouton du panneau P ne dit plus « pas encore parti »)
            const button = document.getElementById('perf-rapport');
            if (result.tardif && button && !button.disabled) {
                button.textContent = relayButtonText(result);
                button.title = relayQueueSentMessage(result);
            }
        } });
    // Panneau P, à côté du bouton : nombre de rapports gardés qui attendent de partir (mis à jour à chaque envoi)
    const pendingLabel = document.getElementById('perf-attente');
    function showPending() {
        if (!pendingLabel) return;
        const text = relayEnabled ? relayPendingText(relayQueue.size) : '';
        pendingLabel.textContent = text ? ` ${text}` : '';
        pendingLabel.title = text ? 'Ces rapports partiront tout seuls au prochain passage au menu principal ou au prochain lancement du jeu : rien à faire' : '';
    }
    showPending();
    // Script de Turnstile demandé à l'ouverture du panneau P (touche P, voyant des anomalies), si permis (preloadAllowed) :
    // promesse gardée par js/Turnstile.js, attendue par l'envoi ; échec noté au journal (l'envoi le redemandera)
    let perfShown = Boolean(S.settings.values.perf);
    S.settings.addEventListener('change', () => {
        const shown = Boolean(S.settings.values.perf);
        if (shown && !perfShown && preloadAllowed({ relayEnabled, phase: phaseNow() })) {
            turnstile.load().catch((error) => S.journal.event('rapport-prechargement',
                `${error?.cause ?? '?'} : ${String(error?.detail ?? error?.message ?? '').slice(0, 80)}, essai ${error?.essaisScript ?? '?'}`));
        }
        perfShown = shown;
    });
    let relaySending = false, relayRetry = 0, relayFlushAfter = false;
    function flushRelay() {
        if (!relayEnabled || relaySending || !relayQueue.size) return Promise.resolve(0);
        return relaySender.flush().catch(() => 0).finally(showPending);
    }
    // Renvoi de la file au menu principal seulement (flushAllowed : jamais en vol)
    const flushAtMenu = () => (flushAllowed({ relayEnabled, phase: phaseNow() }) ? flushRelay() : Promise.resolve(0));
    function retryRelayLater(result) {
        if (result.etat !== 'trop' || result.motif !== 'trop-de-rapports' || relayRetry) return;
        relayRetry = setTimeout(() => { relayRetry = 0; flushAtMenu(); }, 65_000);
    }
    addEventListener('online', () => flushAtMenu());
    // Passage au menu principal (lancement compris, une fois le menu atteint) : étape lue chaque seconde, file renvoyée à
    // l'arrivée au menu (file vide : rien, ni Turnstile ni relais)
    if (relayEnabled) {
        let lastPhase = null;
        setInterval(() => {
            const phase = phaseNow();
            if (phase === 'menu' && lastPhase !== 'menu') flushAtMenu();
            lastPhase = phase;
        }, 1000);
    }
    // Envoi d'un rapport (message d'erreur affiché joint, s'il y en a un) ; show(résultat | null, texte) : affichage du
    // bouton qui l'a demandé. Deuxième demande pendant un envoi : rapport gardé dans la file, envoyé juste après au menu.
    // conteneur : où rendre la case de Turnstile ; panneau P : gardé ouvert pendant la vérification (classe
    // « verification », voir SettingsUi.js), refermé ensuite si le joueur l'a fermé entre-temps. fichier : voir relayMessage
    async function sendToRelay(data, { origine, show, conteneur = null, fichier = false }) {
        if (!relayEnabled) return null;
        const echec = (error) => {
            S.journal.event('rapport-echec', String(error?.message ?? error).slice(0, 120));
            return relayMessage({ etat: 'echec' }, { fichier });
        };
        let body;
        try {
            body = relayBody(data, { origine, appareil: deviceClass(), message: displayedError(document) });
        } catch (error) {
            show({ etat: 'echec' }, echec(error));
            return null;
        }
        if (relaySending) {
            const result = relaySender.keep(body);
            relayFlushAfter ||= result.garde;
            showPending();
            show(result, relayMessage(result, { fichier }));
            return result;
        }
        relaySending = true;
        try {
            show(null, 'Envoi du rapport…');
            const tientPanneau = conteneur && S.perfPanel.contains(conteneur);
            if (tientPanneau) S.perfPanel.classList.add('verification');
            let result;
            try {
                result = await relaySender.send(body, { conteneur });
            } finally {
                if (tientPanneau) {
                    S.perfPanel.classList.remove('verification');
                    if (!S.settings.values.perf) { S.perfPanel.hidden = true; S.perfPanel.classList.remove('demande'); }
                }
            }
            showPending();
            show(result, relayMessage(result, { fichier }));
            retryRelayLater(result);
            return result;
        } catch (error) {
            show({ etat: 'echec' }, echec(error));
            return null;
        } finally {
            relaySending = false;
            if (relayFlushAfter) {
                relayFlushAfter = false;
                flushAtMenu();
            }
        }
    }
    // Instantané d'une anomalie grave en cours d'encodage (0,5 s sous Chromium, 1,8 s sous WebKit) ou demandé pour l'image
    // suivante : le rapport (fichier et envoi au relais) l'attend, SNAPSHOT_WAIT_MS au plus (US-155, relecture du
    // 19/12/2026 : il partait sans lui) ; rien en cours : rapport fait tout de suite, dans le clic. wait() : affichage de
    // l'attente, done() : fin. (L'envoi automatique anonyme, ReportSender.js, ne joint aucun instantané : il n'attend pas)
    const SNAPSHOT_WAIT_MS = 3000;
    function afterSnapshots(go, { wait = () => {}, done = () => {} } = {}) {
        const requested = () => Boolean(S.pendingSnapshot);
        if (!snapshotStore.busy(requested)) return go();
        wait();
        snapshotStore.settle(SNAPSHOT_WAIT_MS, requested).then(() => { done(); go(); });
    }
    document.getElementById('perf-rapport').addEventListener('click', (event) => {
        const button = event.currentTarget;
        if (button.disabled) return;
        afterSnapshots(() => reportFromPanel(button), { wait: () => { button.disabled = true; button.textContent = 'Instantané en cours…'; },
            done: () => { button.disabled = false; } });
    });
    // iOS, envoi permis : fichier sur le bouton séparé « Enregistrer le fichier » (US-172, décision de Milan du
    // 21/12/2026), jamais pendant un envoi ; ailleurs, fichier enregistré après la réponse du relais
    const fileButton = document.getElementById('perf-fichier');
    const fileByButton = relayEnabled && isIOS();
    if (fileButton) fileButton.hidden = !fileByButton;
    function reportFromPanel(button) {
        const data = anomalyReportData();
        if (!relayEnabled) {
            const name = saveReportFile(data);
            button.textContent = 'Rapport enregistré ✓';
            S.weaponHud.message(`Rapport enregistré : ${name} (dossier Téléchargements)`);
            return;
        }
        button.disabled = true;
        if (fileButton) fileButton.disabled = true;
        sendToRelay(data, { origine: 'panneau-p', fichier: fileByButton ? 'bouton' : true, conteneur: document.getElementById('perf-turnstile'), show: (result, text) => {
            if (!result) { button.textContent = text; return; }
            button.textContent = relayButtonText(result);
            button.title = text;
            S.weaponHud.message(text, result.etat !== 'envoye');
        } }).finally(() => {
            button.disabled = false;
            if (fileButton) fileButton.disabled = false;
            // (après la réponse du relais seulement : jamais de demande de téléchargement pendant l'envoi)
            if (!fileByButton) saveReportFile(data);
        });
    }
    fileButton?.addEventListener('click', () => {
        if (fileButton.disabled) return;
        afterSnapshots(() => {
            const name = saveReportFile(anomalyReportData());
            fileButton.textContent = 'Fichier enregistré ✓';
            S.weaponHud.message(`Rapport enregistré : ${name} (dossier Téléchargements)`);
        }, { wait: () => { fileButton.disabled = true; fileButton.textContent = 'Instantané en cours…'; },
            done: () => { fileButton.disabled = false; } });
    });
    // Boîte d'erreur de l'écran de chargement (modale : le panneau P n'y est pas accessible, ni au doigt) : « Envoyer le
    // rapport » envoie le rapport avec le message affiché ; état écrit sous les boutons (#chargement-envoi-etat)
    const errorSend = document.getElementById('chargement-envoyer');
    const errorStatus = document.getElementById('chargement-envoi-etat');
    errorSend?.addEventListener('click', () => {
        if (errorSend.disabled) return;
        afterSnapshots(reportFromError, { wait: () => { errorSend.disabled = true; errorStatus.textContent = 'Instantané en cours…'; },
            done: () => { errorSend.disabled = false; } });
    });
    function reportFromError() {
        const data = anomalyReportData();
        if (!relayEnabled) {
            errorStatus.textContent = `Rapport enregistré : ${saveReportFile(data)} (dossier Téléchargements)`;
            return;
        }
        errorSend.disabled = true;
        sendToRelay(data, { origine: 'erreur', conteneur: document.getElementById('chargement-turnstile'), show: (result, text) => {
            errorStatus.textContent = text;
            if (!result) return;
            errorSend.disabled = false;
            if (result.etat === 'envoye') errorSend.textContent = `Rapport envoyé ✓${result.issue ? ` (n° ${result.issue})` : ''}`;
        } });
    }

    // Envoi automatique proposé une fois (première alerte), jamais en mode test sauf ?proposer=1
    const reportProposal = document.getElementById('rapports-proposition');
    function proposeReports() {
        if (!reportProposal || !reportProposal.hidden || S.settings?.values?.anomalyReports) return;
        if (S.TEST_MODE && new URLSearchParams(location.search).get('proposer') !== '1') return;
        try { if (localStorage.getItem('esme-rapports-propose')) return; } catch { return; }
        reportProposal.hidden = false;
    }
    function answerProposal(accept) {
        try { localStorage.setItem('esme-rapports-propose', accept ? 'oui' : 'non'); } catch { /* stockage indisponible */ }
        reportProposal.hidden = true;
        if (accept) {
            S.settings.set('anomalyReports', true);
            for (const entry of S.anomalies.entries) if (entry.gravite !== 'info') reportSender.send(entry).catch(() => {});
        }
    }
    document.getElementById('rapports-oui').addEventListener('click', () => answerProposal(true));
    document.getElementById('rapports-non').addEventListener('click', () => answerProposal(false));

    // Mode test : anomalies provoquées (tests/e2e/anomalies.spec.js), coût mesuré, seuils ajustables
    const anomalyTestApi = {
        get entries() { return S.anomalies.entries; },
        get thresholds() { return S.anomalies.t; },
        memorySamples: () => S.anomalies._memory.slice(),
        summary: () => S.anomalies.summary(),
        cadenceMessages: () => cadenceMessages.slice(),
        // (instantanés finis ; ms : travail sur le fil principal, tranche : la plus longue, duree : de la copie à la fin de
        // l'encodage, debut et fin : performance.now, encodage : fil de calcul ou fil principal ; US-155)
        snapshots: () => anomalySnapshots.map((s) => ({ type: s.anomalie.type, image: s.capture.image?.length ?? 0, imageErreur: s.capture.imageError ?? null,
            nuages: Boolean(s.capture.clouds), nuagesErreur: s.capture.cloudsError ?? null, repli: s.repli ?? null, images: s.images.length, ms: s.ms, tranche: s.tranche, duree: s.duree, debut: s.debut, fin: s.fin, encodage: s.encodage, parties: s.parties,
            // (image fautive relevée après coup par la sonde de l'image : note et nombre d'images, US-157)
            note: s.note ?? null, imagesApres: s.anomalie.imagesApres ?? 0 })),
        // (fil de calcul des instantanés : { etat : attente, pret, echec ; raison } ; null sans OffscreenCanvas)
        snapshotWorker: () => snapshotWorkerState(),
        // (relecture des cibles des nuages : { bytes : octets lus d'affilée au plus, idle : morceau lu carte graphique au
        // repos } ; mesure du compromis, instantane-ipad.spec.js)
        snapshotRead(options) { if (S.TEST_MODE) setSnapshotRead(options); },
        sent: () => reportSender.log.slice(),
        // Envoi au relais (?envoiRapport=1) : résultats, rapports en attente, renvoi de la file
        relay: () => ({ actif: relayEnabled, envois: relaySender.log.slice(), attente: relayQueue.items().map((x) => JSON.parse(x.body)) }),
        flushRelay: () => flushRelay(),
        report: () => { const r = anomalyReportData(); return { ...r, instantanes: r.instantanes.length }; },
        // Balayage complet de la prochaine image (chaque point : NaN, infini, aberrant, luminance la plus forte)
        scanImage: () => S.graphics.probe.scan(),
        // Groupe en cours de la sonde terminé et relu (vignette lue par groupes de 32 : US-157) : à attendre avant de lire
        // les anomalies de la sonde ou probe().derniere en fin de parcours
        probeFlush: () => S.graphics.probe.flush().then(() => true),
        probe: () => {
            const last = S.graphics.probe.last;
            return { lectures: S.graphics.probe.reads, imagesRelues: S.graphics.probe.framesRead, attenteMs: S.graphics.probe.readMs, erreurs: S.graphics.probe.errors, imagesSautees: S.graphics.probe.skippedFrames, images: S.graphics.probe.index, scintillement: S.anomalies.lastFlickerScore ?? null,
                derniere: last ? { nan: last.nan, aberrant: last.aberrant, max: last.peak, moyenne: last.luma.reduce((a, b) => a + b, 0) / last.luma.length, centre: last.luma[9 * 32 + 16] } : null };
        },
        // ms par image : détecteurs (images, secondes, vignettes), physique (au pas fixe) et sonde (côté processeur)
        cost: () => {
            const n = Math.max(1, anomalyCost.frames);
            return { images: anomalyCost.frames, detecteurs: anomalyCost.ms / n, physique: anomalyCost.physics / n, sonde: S.graphics.probe.cpu / n,
                total: (anomalyCost.ms + anomalyCost.physics + S.graphics.probe.cpu) / n };
        },
        resetCost: () => { anomalyCost.ms = anomalyCost.physics = anomalyCost.frames = 0; S.graphics.probe.cpu = 0; },
        // Seuils changés pour cette page (mode test : fenêtre de la fuite raccourcie…)
        configure(patch) {
            if (!S.TEST_MODE) return;
            S.anomalies.t = structuredClone(S.anomalies.t);
            for (const [key, value] of Object.entries(patch)) S.anomalies.t[key] = typeof value === 'object' && !Array.isArray(value) ? { ...S.anomalies.t[key], ...value } : value;
        },
        // Période de regroupement d'une clé oubliée (mode test) : la prochaine anomalie de cette clé est une entrée à elle
        // (avec son instantané, si grave), même si le banc lent en a déjà noté une (US-155, instantane-ipad.spec.js)
        forget(key) {
            if (S.TEST_MODE) S.anomalies._last.delete(key);
        },
        provoke(kind, seconds = 2) {
            if (!S.TEST_MODE) return false;
            const quad = (fragment, update) => {
                const material = new THREE.ShaderMaterial({ uniforms: { uZero: { value: 0 }, uOn: { value: 0 } }, depthTest: false, depthWrite: false,
                    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: fragment });
                const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), material);
                mesh.frustumCulled = false;
                mesh.renderOrder = 1e6;
                if (update) mesh.onBeforeRender = () => update(material.uniforms);
                S.scene.add(mesh);
                setTimeout(() => { S.scene.remove(mesh); mesh.geometry.dispose(); material.dispose(); }, seconds * 1000);
            };
            switch (kind) {
            case 'physique-nan': S.controls.model.velocity.x = NaN; break;
            // (NaN par son motif binaire : 0 / 0 est simplifié en 1 par le compilateur HLSL de Direct3D)
            case 'sortie-nan': quad('uniform float uZero; void main() { gl_FragColor = vec4(vec3(uintBitsToFloat(0x7fc00000u + uint(uZero))), 1.0); }'); break;
            case 'scintillement': quad('uniform float uOn; void main() { gl_FragColor = vec4(vec3(0.2 + 3.0 * uOn), 1.0); }', (u) => { u.uOn.value = 1 - u.uOn.value; }); break;
            case 'fuite': {
                const kept = [];
                const timer = setInterval(() => {
                    const texture = new THREE.DataTexture(new Uint8Array(1024 * 1024 * 4), 1024, 1024);
                    texture.needsUpdate = true;
                    S.renderer.initTexture(texture);
                    kept.push(texture);
                }, 250);
                setTimeout(() => { clearInterval(timer); for (const t of kept) t.dispose(); }, seconds * 1000);
                break;
            }
            case 'contexte': {
                const lose = S.renderer.getContext().getExtension('WEBGL_lose_context');
                lose?.loseContext();
                setTimeout(() => lose?.restoreContext(), 1000);
                break;
            }
            case 'fichier': fetch('asset/__diagnostic-absent.png').catch(() => {}); break;
            case 'erreur': setTimeout(() => { throw new Error('erreur provoquée (test du diagnostic)'); }); break;
            // (gel, US-135 : fil principal tenu seconds s par une boucle bloquante, entre deux images)
            case 'gel': setTimeout(() => { const end = performance.now() + seconds * 1000; while (performance.now() < end) { /* gel */ } }); break;
            // (cadence basse, US-155 : chaque image tenue 70 ms de plus pendant seconds s, ~12 i/s au plus)
            case 'cadence': {
                const end = performance.now() + seconds * 1000;
                const hold = () => {
                    const until = performance.now() + 70;
                    while (performance.now() < until) { /* image lente */ }
                    if (performance.now() < end) requestAnimationFrame(hold);
                };
                requestAnimationFrame(hold);
                break;
            }
            default: return false;
            }
            return true;
        },
    };
    return {
        reportSender,
        anomalyContext,
        takeAnomalySnapshot,
        anomalyBeforeTick,
        anomalyAfterTick,
        anomalyFrame,
        anomalyFreezeFrame,
        anomalySecond,
        anomalyMemory,
        anomalyLongTask,
        updateAnomalyIndicator,
        proposeReports,
        anomalyTestApi,
    };
}
