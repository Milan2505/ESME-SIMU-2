// Enregistreur d'à-coups, erreurs de la boucle, esmeDebug, esmeFreezes, esmeJournal (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : freezes.<nom>).
import { setExtra as setMemoryExtra, snapshot as memorySnapshot, details as memoryDetails } from '../MemoryWatch.js';
import { memoryLimited } from '../Device.js';
import { summary as loadingSummary } from '../Loading.js';
import { inventoryMB, overBudget } from '../MemoryInventory.js';
import { uploadWaiting, waitingTextures } from '../CanvasMemory.js';
import { offFrameWork } from '../OffFrameWork.js';
import { frameBudget, SLICE_MS } from '../FrameBudget.js';

export function installFreezeRecorder(S) {
    // --- Enregistreur d'à-coups -----------------------------------------------------------------------------------------
    // Chaque image de plus de FREEZE_MS, ou chaque trou de plus de FREEZE_MS entre deux images, est noté avec le temps
    // passé dans chaque partie de la boucle (vol, réseau, autres joueurs, combat, relief, rendu…). Un trou sans image lente
    // vient d'ailleurs : message réseau, chargement, ramasse-miettes (tâches longues relevées à part, et messages réseau
    // lents par Multiplayer.js). Consultable dans la console : esmeFreezes() ; résumé dans le panneau de performances
    const FREEZE_MS = 100;
    const freezeLog = [];           // 40 derniers à-coups
    const longTasks = [];           // 40 dernières tâches longues du navigateur (> 100 ms), dans ou hors des images
    let frameSections = {}, sectionStart = 0, lastFrameEnd = 0;
    function freezeFrameStart(now) {
        frameSections = {};
        sectionStart = now;
        freezeFrameStart.gap = lastFrameEnd ? now - lastFrameEnd : 0;   // temps hors image depuis la précédente
    }
    function lap(name) {
        const now = performance.now();
        frameSections[name] = (frameSections[name] ?? 0) + now - sectionStart;
        sectionStart = now;
    }
    function freezeFrameEnd() {
        const now = performance.now();
        const frame = Object.values(frameSections).reduce((a, b) => a + b, 0);
        const gap = freezeFrameStart.gap;
        lastFrameEnd = now;
        // (gel de plus de 1 s, US-135 : chaque image au diagnostic, qui juge)
        S.diagnostic.anomalyFreezeFrame(frame, gap, freezeParts);
        if (frame < FREEZE_MS && gap < FREEZE_MS) return;
        recordFreeze(now, frame, gap, [...workParts(now - frame - gap, now - frame, gap), ...freezeParts()]);
    }
    // Trou « hors image » de FREEZE_MS ou plus (US-149) : travaux du jeu chronométrés pendant le trou (OffFrameWork.js,
    // WORK_MS ou plus : minuterie du journal, son, préchauffage, chargeurs), nommés en tête des parts de l'à-coup
    function workParts(from, to, gap) {
        if (gap < FREEZE_MS) return [];
        return offFrameWork.within(from, to).map((w) => `${w.nom} ${Math.round(w.ms)} ms`);
    }
    const freezeParts = () => Object.entries(frameSections).filter(([, ms]) => ms >= 5).sort((a, b) => b[1] - a[1])
        .map(([name, ms]) => `${name} ${Math.round(ms)} ms`);
    // Écran de chargement (préchauffage du monde à l'entrée dans la partie, voir warmUpWorld) : drawFrame ne dessine rien
    // et rendait la main avant freezeFrameStart ; toute la durée de l'écran était alors notée comme un seul trou « hors
    // image » à la première image de la partie (rapport v725, iPad, carte Mer : 1 332 ms ; relevé F9 v653 : 3,0 s à
    // l'entrée dans la carte ; mesure tests/e2e/entree-carte.spec.js : 2 583 ms notés pour un plus long vrai trou de 983 ms),
    // alors que les images de l'écran continuaient. Ici, chaque image de l'écran compte : seul un vrai trou entre deux
    // (fil principal ou carte graphique tenus par le préchauffage) est noté, avec la part « écran de chargement »
    function freezeLoadingFrame() {
        const now = performance.now();
        const gap = lastFrameEnd ? now - lastFrameEnd : 0;
        lastFrameEnd = now;
        S.diagnostic.anomalyFreezeFrame(0, gap, null, true);   // (écran de chargement : pas de gel, US-135)
        if (gap >= FREEZE_MS) recordFreeze(now, 0, gap, [...workParts(now - gap, now, gap), 'écran de chargement']);
    }
    // (fin, US-149 : instant de la fin de l'image, ms de performance.now ; le trou va de fin - image - horsImage à
    // fin - image)
    function recordFreeze(now, frame, gap, parts) {
        freezeLog.push({
            at: Math.round(now / 1000), fin: Math.round(now), image: Math.round(frame), horsImage: Math.round(gap), parts,
            joueurs: S.multiplayer.players.size, missiles: S.weapons.inFlight.length + S.weapons.aaInFlight.length,
            avion: S.aircraftType, vue: S.chaseView ? 'extérieure' : 'cabine',
        });
        if (freezeLog.length > 40) freezeLog.shift();
    }
    // Onglet caché : le navigateur suspend les images ; au retour, ce trou n'est pas un à-coup
    document.addEventListener('visibilitychange', () => { lastFrameEnd = 0; });
    // Boîte bloquante du navigateur (confirm) : le fil principal attend la réponse du joueur, aucune image pendant ce temps.
    // Au retour, comme après une page cachée : ce trou n'est ni un à-coup, ni un gel, ni des pas manqués, et les images
    // suivantes ne sont pas jugées quelques secondes (THRESHOLDS.frame.settle). Relecture d'US-135 (15/12/2026) : le temps
    // de la réponse devenait un gel grave en vol (« Quitter l'initiation ? », « Quitter la partie » annulé, « Fermer la
    // partie »), avec instantané et envoi automatique. Seule porte du jeu vers confirm() (pas d'alert ni de prompt) :
    // tests/gel-boite-dialogue.test.js
    // (horloge du trou remise à la réponse, pas à zéro : le travail fait après la réponse dans le même gestionnaire,
    // fermeture de la partie par exemple, reste mesuré ; seconde relecture du 15/12/2026)
    function ignoreNextFrame() {
        if (lastFrameEnd) lastFrameEnd = performance.now();
        S.anomalies.settle();
        S.anomalies.transition();
    }
    function confirmDialog(message) {
        try {
            return window.confirm(message);
        } finally {
            ignoreNextFrame();
        }
    }
    try {
        new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
                if (document.hidden) continue;
                S.diagnostic.anomalyLongTask(entry.duration);
                if (entry.duration < FREEZE_MS) continue;
                longTasks.push({ at: Math.round(entry.startTime / 1000), ms: Math.round(entry.duration) });
                if (longTasks.length > 40) longTasks.shift();
            }
        }).observe({ type: 'longtask', buffered: false });
    } catch { /* navigateur sans tâches longues (Safari) */ }
    // Erreurs JavaScript pendant le jeu (40 dernières, regroupées par message) : partie du jeu, message, début de la pile,
    // nombre de fois, dernière fois. Consultables dans esmeFreezes().erreurs (gardées après un rechargement automatique)
    const loopErrors = [];
    function recordError(part, error) {
        const message = String(error?.message ?? error).slice(0, 200);
        const stack = String(error?.stack ?? '').split(String.fromCharCode(10)).slice(1, 5).map((l) => l.trim().replace(/https?:\/\/[^/]+\//, '')).join(' < ');
        const known = loopErrors.find((e) => e.partie === part && e.message === message);
        if (known) {
            known.fois++;
            known.derniere = Math.round(performance.now() / 1000);
            return;
        }
        S.anomalies.error(part === 'promesse' ? 'promesse-rejetee' : 'erreur-js', message, part);
        loopErrors.push({ partie: part, message, pile: stack, fois: 1, premiere: Math.round(performance.now() / 1000), derniere: Math.round(performance.now() / 1000) });
        if (loopErrors.length > 40) loopErrors.shift();
        console.error(`Erreur (${part}) :`, error);
    }
    function guard(part, work) {
        try {
            work();
        } catch (error) {
            recordError(part, error);
        }
    }
    window.addEventListener('error', (event) => recordError('page', event.error ?? event.message));
    window.addEventListener('unhandledrejection', (event) => recordError('promesse', event.reason));

    // Rapport de la session précédente, si elle s'est terminée par un rechargement automatique (voir recoverFromFreeze)
    let previousFreeze = null;
    try {
        previousFreeze = JSON.parse(sessionStorage.getItem('esme-freeze-precedent') ?? 'null');
        sessionStorage.removeItem('esme-freeze-precedent');
    } catch { /* stockage indisponible */ }
    // Rechargé après une perte du contexte WebGL : le joueur sait pourquoi il est revenu au menu
    if (/contexte|carte graphique/.test(previousFreeze?.raison ?? '')) {
        const panel = document.getElementById('contexte-perdu');
        const parts = [panel.querySelector('strong'), panel.querySelector('span'), document.getElementById('contexte-perdu-recharger')];
        S.contextPanelTexts = parts.map((part) => part.textContent);   // (bandeau d'origine, rendu à la fermeture : closeContextInfo)
        parts[0].textContent = 'Affichage 3D relancé';
        parts[1].textContent = "La carte graphique avait interrompu l'affichage : le simulateur a été rechargé proprement.";
        parts[2].textContent = 'OK';
        panel.dataset.info = '1';
        panel.hidden = false;
    }
    // Retour dans la même partie après un rechargement automatique : le score d'avant est repris (victoires, fois abattu)
    if (previousFreeze?.partie && previousFreeze.score) {
        S.multiplayer.addEventListener('joined', ({ detail }) => {
            if (detail.code !== previousFreeze.partie || previousFreeze.scoreRestored) return;
            previousFreeze.scoreRestored = true;
            S.multiplayer.score = { kills: previousFreeze.score.kills | 0, deaths: previousFreeze.score.deaths | 0 };
        });
    }
    // Accès de diagnostic depuis la console (F12) : scène, moteur de rendu, caméra
    // (armes, dégâts et cibles : créés plus bas dans le fichier, lus seulement à l'usage)
    // (chaseView, toggleView : vue extérieure ou cabine, pour tools/mesure-vol.mjs ; settings, anomalies : réglages et
    // diagnostic en temps réel, lus par tools/mesure-vol.mjs --joueur, US-155)
    window.esmeDebug = { get settings() { return S.settings; }, get anomalies() { return S.anomalies; }, jetCockpit: S.jetCockpit, jetSystems: S.jetSystems, get weaponHud() { return S.weaponHud; }, nightLights: () => S.nightLightsState(), newWind: (seed) => S.newWind(seed), scene: S.scene, renderer: S.renderer, camera: S.camera, controls: S.controls, multiplayer: S.multiplayer, remotePlayers: S.remotePlayers, airport: S.airport, terrain: S.terrain, graphics: S.graphics, city: S.city, clouds: S.clouds, cloudLayer: S.cloudLayer, setWeather: (name) => S.setWeather(name), menuWarm: () => S.warmLog.slice(), menuCover: () => ({ ...S.menuCover }),
        chaseView: () => S.chaseView, toggleView: () => S.toggleView(),
        get weapons() { return S.weapons; }, get damage() { return S.damage; }, cibles: () => S.touchPanels.lastCombatTargets.map((t) => t.name) };
    // Journal des sessions (voir Journal.js) : session précédente (sa fin : propre, rechargement, arrêt brutal), session
    // en cours, mémoire de l'instant par poste (Mo, voir MemoryInventory.js) et postes au-dessus du budget iPhone
    // (travaux, US-149 : travail du jeu hors des images, WORK_MS ou plus, voir OffFrameWork.js)
    window.esmeFreezes = () => ({ erreurs: loopErrors.slice(), aCoups: freezeLog.slice(), travaux: offFrameWork.list(), tachesLongues: longTasks.slice(), messagesLents: S.multiplayer.slowMessages.slice(),
        ...(previousFreeze ? { avantRechargement: previousFreeze } : {}),
        journal: { precedente: S.journal.previous, enCours: S.journal.current, memoire: inventoryMB(currentMemory()), plusGros: memoryDetails(),
            horsBudgetIphone: overBudget(currentMemory()).map((o) => `${o.poste} ${Math.round(o.octets / 1048576)} Mo > ${Math.round(o.max / 1048576)}`) } });
    // Journal en texte, copié dans le presse-papiers (pour le transmettre) : esmeJournal() dans la console, ou le bouton
    // « Copier le journal » du panneau P
    window.esmeJournal = () => {
        S.journal.memory(inventoryMB(currentMemory()));
        const text = S.journal.report();
        navigator.clipboard?.writeText(text).catch(() => { /* presse-papiers refusé : texte rendu quand même */ });
        return text;
    };

    // Où en est le jeu : 'chargement', 'menu', 'carte', 'aerodrome', 'hangar', 'depart', 'vol', 'rejeu' ou 'crash'
    function gamePhase() {
        if (S.loadingScreen.active || S.menuCover.active) return 'chargement';
        if (S.game.inMenu && !S.spawnUi.mainMenu.hidden) return 'menu';
        if (!S.mainMenuUi.mapChoicePanel.hidden) return 'carte';
        if (!S.spawnUi.airportPanel.hidden) return 'aerodrome';
        if (S.game.inHangar) return 'hangar';
        if (S.game.choosingSpawn) return 'depart';
        if (S.replay) return 'rejeu';
        return S.controls.isCrashed() ? 'crash' : 'vol';
    }
    // Mémoire de l'instant (octets par poste) ; les voix neuronales comptent la taille de leurs modèles chargés
    function currentMemory() {
        setMemoryExtra('voix', S.radioVoices.loadedBytes());
        return memorySnapshot();
    }
    // Étape notée au journal dès qu'elle change (vérifiée chaque seconde), avec sa précision : sous-étape du chargement
    // (fichiers qui se chargent encore derrière le menu), appareil du hangar au vol. Mémoire notée au changement d'étape et
    // toutes les 5 s (page visible) : le dernier relevé avant un arrêt brutal a au plus 5 s
    let journalMemoryAt = 0;
    // iPhone / iPad : canvas dessinés une fois envoyés à la carte graphique dès que possible, puis rendus (voir
    // CanvasMemory). Avant US-149, tous d'un coup dans la minuterie du journal : sous WebKit, au profil de l'iPad, 254 à
    // 284 ms d'un bloc vers 3,2 s, 8 lancements sur 8 (tableau du Cessna, sol des aérodromes : texSubImage2D 230 à 243 ms ;
    // un canvas passe sur iPad par des copies et un aller-retour entre processus, bug WebKit 234920). Maintenant, à chaque
    // passage de la minuterie : au début de l'intervalle qui suit une image, pas plus que le budget d'une tranche de
    // FrameBudget (SLICE_MS ; un canvas au moins), le reste au passage suivant ; et seulement page calme depuis CALM_MS
    // (images d'affilée à moins de 50 ms l'une de l'autre : FrameBudget.calmFor), sinon au passage suivant, au plus
    // MAX_SKIPPED fois de suite (la mémoire des canvas est rendue quand même). Sans cette attente, WebKit au profil de
    // l'iPad : un envoi de 7 à 9 ms tombait 1,1 à 1,2 s après le menu dans un trou de 357 à 455 ms rempli par le chargement
    // (tests/e2e/chargement-ipad.spec.js ; valeurs choisies au banc)
    const CALM_MS = 1000, MAX_SKIPPED = 10;
    let uploading = false, skipped = 0;
    function uploadPass() {
        if (uploading || !waitingTextures()) return;
        if (frameBudget.calmFor() < CALM_MS && skipped < MAX_SKIPPED) {
            skipped++;
            return;
        }
        skipped = 0;
        uploading = true;
        frameBudget.afterFrame()
            .then(() => offFrameWork.run('minuterie du journal : envoi des canvas', () => uploadWaiting(S.renderer, { budgetMs: SLICE_MS })))
            .catch((error) => recordError('canvas', error))
            .finally(() => { uploading = false; });
    }
    setInterval(() => offFrameWork.run('minuterie du journal', () => {
        if (document.hidden) return;
        if (memoryLimited()) uploadPass();
        let phase = 'chargement';
        try { phase = gamePhase(); } catch { /* page pas encore prête */ }
        let detail = '';
        try {
            const loading = loadingSummary();
            if (loading.current && (phase === 'chargement' || phase === 'menu')) detail = `chargement : ${loading.current}`;
        } catch { /* écran de chargement pas encore prêt */ }
        if (['hangar', 'depart', 'vol', 'crash', 'rejeu'].includes(phase)) detail = S.aircraftType;
        const changed = S.journal.stage(phase, detail);
        const now = performance.now();
        if (changed) S.anomalies.settle();
        if (changed || now - journalMemoryAt >= 5000) {
            journalMemoryAt = now;
            const mb = inventoryMB(currentMemory());
            S.journal.memory(mb);
            S.diagnostic.anomalyMemory(phase, mb);
        }
    }), 1000);
    return {
        FREEZE_MS,
        freezeLog,
        longTasks,
        freezeFrameStart,
        lap,
        freezeFrameEnd,
        freezeLoadingFrame,
        ignoreNextFrame,
        confirmDialog,
        loopErrors,
        recordError,
        guard,
        gamePhase,
        currentMemory,
    };
}
