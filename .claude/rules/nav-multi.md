---
paths:
  - "js/ILS.js"
  - "js/VOR.js"
  - "js/Avionics.js"
  - "js/NavAudio.js"
  - "js/KAP140.js"
  - "js/ATC.js"
  - "js/RadioVoices.js"
  - "js/VoiceWorker.js"
  - "js/Radio.js"
  - "js/MapView.js"
  - "js/FlightHud.js"
  - "js/Multiplayer.js"
  - "js/RemotePlayers.js"
  - "js/SnapshotBuffer.js"
  - "js/HitCheck.js"
  - "js/LinkQuality.js"
  - "js/Chat.js"
  - "js/Gamepad*.js"
  - "js/DevicesWindow.js"
  - "js/FlightRecorder.js"
  - "js/FlightStore.js"
  - "js/Replay.js"
  - "js/FlightReview.js"
  - "js/Charts.js"
  - "js/Debriefing.js"
  - "js/lessons/**"
  - "js/LessonGrade.js"
  - "js/InstructorPilot.js"
  - "js/HeliInstructorPilot.js"
  - "js/Initiation.js"
---

# Carte : navigation, radio, ATC, voix, multijoueur, périphériques, carnet de vols, leçons

(Déplacé tel quel de CLAUDE.md le 05/12/2026 ; chargé automatiquement quand un fichier de cette partie est lu ou modifié.)
- Navigation et radio : `ILS.js` (et radiobornes OM / MM, `markerAt`), `VOR.js`, `Avionics.js` (radios du tableau, calage
  altimétrique, ADF KR 87, `adfBearing`), `NavAudio.js` (sons des radiobornes, morse des NDB, alarmes du pilote
  automatique), `KAP140.js` (pilote automatique pur : modes, boucles, trim ; servos par `PlaneControls.setAutopilotOutput`),
  `ATC.js`
  (contrôleur à règles, bilingue), `RadioVoices.js` + `VoiceWorker.js` (voix Piper dans un worker, modèles téléchargés ; indisponibles : 3 essais dans le worker, puis modèle plus redemandé de la session, voix de l'ordinateur, une anomalie `cdn-indisponible` dont la gravité vient de `voiceFailureGravity` : « info » réseau ou CDN en panne, « alerte » 4xx, calcul ou sans repli ; résultat arrivé après l'abandon jamais joué, worker libéré à l'abandon ; voix préparées à la sortie du menu principal (`enterGame`, `closeMainMenu`), worker arrêté au retour au menu (`leaveGame`, `openMainMenu`), poste « voix » de l'inventaire au coût réel (`MemoryInventory.voiceModelBytes`) : US-183 ; bancs de tools/ en voix de l'ordinateur),
  `Radio.js` (voix entre joueurs), `MapView.js` (carte vue de dessus), `FlightHud.js` (infos de vol en vue extérieure).
- Multijoueur : `Multiplayer.js` (relais MQTT publics, `offline` en mode test ; instant d'envoi `sent` de chaque message), `RemotePlayers.js` (avions distants montrés dans le passé par `SnapshotBuffer.js` : retard adaptatif de 0,2 à 0,4 s selon la gigue mesurée de chaque joueur, horloge commune, Hermite, prédiction limitée à taux de virage constant), `HitCheck.js` (pur : coups au but vérifiés par la victime, trajectoire `TrackHistory`, refusés comptés dans `multiplayer.suspects`), `LinkQuality.js` (pur : qualité de la liaison par joueur, pastille de la liste « En ligne », `multiplayer.linkQuality(id)`), `Chat.js`.
- Périphériques (Gamepad API : manches, yokes, palonniers, manettes) : `GamepadMapping.js` (pur : fonctions,
  préréglages Saitek / Thrustmaster / Xbox reconnus par l'identifiant, traitement des axes, profils localStorage
  `esme-peripheriques`, export / import JSON), `Gamepads.js` (lecture par image dans `drawFrame`, branchement à chaud),
  `DevicesWindow.js` (fenêtre Commandes > Périphériques). `window.__sim.gamepads` en mode test. Fonctions du R44 :
  collectif, poignée des gaz (`grip`), frein rotor (`brake`), régulateur (`governor`, lot 14 : comme la touche G, `pad` de
  `AIRCRAFT_LOOP.r44`).
- Carnet de vols (lot 5) : `FlightRecorder.js` (pur : 10 échantillons/s, événements, interpolation, CSV),
  `FlightStore.js` (20 derniers vols dans IndexedDB ; mémoire en mode test), `Replay.js` (pur : lecture, ×1 à ×8),
  `FlightReview.js` (pur : écarts relevés, seuils sourcés), `Charts.js` (courbes canvas), `Debriefing.js` (fenêtre Mes
  vols / débriefing) ; enregistrement, fin du vol et rejeu 3D dans simulator.js (« Carnet de vols », fin du fichier).
  `FlightReview.js` : seuils sourcés (ACS, FSF, 14 CFR ; « non relu » sinon), finale repérée par la géométrie
  (`finalSegments`). R44 (lot 14) : Vne du jour écrite à chaque échantillon (champ facultatif `vne`, `LIMIT_FIELDS` de
  `FlightRecorder.js`, 0 = hors plaque), dépassement de 1 s jugé (`THRESHOLDS.vneR44`) ; faible facteur de charge et mât
  rompu expliqués (`MAST_BUMPING_TEXT`, POH p. 2-5, SN-11).
  Pannes au carnet (lot 11) : `FlightRecorder.FailureJournal` (événements 'panne', 'reaction', 'arret' ; branché par
  `js/sim/Logbook.js`), colonnes « Lu » facultatives (IAS, altimètre, vario, horizon lus) superposées aux vraies par
  `Debriefing.js`, relevé sans pénalité `FlightReview.failureReport`, rejeu fidèle des pannes (`Replay.failureEvents`).
- Check-list du Cessna (lot 12, 06/12/2026) : `Checklists.js` (pur : listes du POH 172P sections 3 et 4, cochage sur
  l'état des systèmes, élément sauté, urgences ouvertes d'elles-mêmes, `openFor` pour les pannes du lot 11, défi
  chronométré), `js/sim/ChecklistUi.js` (panneau F2, tablette, périphériques, voix `checklistVoice`, défi rangé dans
  le vol : `meta.checklistChallenge`) ; `window.__sim.checklist`.
- Leçons (lot 6) : registre `js/lessons/index.js` (format d'une leçon décrit en tête : `setup`, `criteria` sourcés,
  `reviewKinds`, `build(lang, tools)` ; étapes au format de `buildSteps` plus `measure` et `demo`) ; leçons
  `decrochages.js`, `virages45.js`, `panne-decollage.js`, `panne-campagne.js`, `vor.js`, `ils.js`, `vent-travers.js`,
  `vrille.js`, `pannes.js` (pures, jouées aussi au banc Node). `LessonGrade.js` (pur : note, mention, progression localStorage
  `esme-progression`), `InstructorPilot.js` (pur : le moniteur vole l'étape, bouton Montrer). Départ de la leçon :
  `startLessonSetup` / `endLessonSetup` dans simulator.js (modèle réaliste imposé, vent, masse, NAV 1, panne moteur) ;
  note rangée dans le vol (`meta.lesson`, `grade`, `criteria`). `window.__sim.lessons`, `progress`, `engineFailed`.
  Leçon « Pannes » (lot 11, `pannes.js`, carte Campagne, grisée sur Provence) : dépression (panneau partiel, virage au
  chronomètre), alternateur (délestage), Pitot givré (PITOT HT) ; critères ACS FAA-S-ACS-6C Area VIII, POH, AFH.
  Outils de leçon `fail(id, params)` / `repair(id)` / `failed(id)` (`Initiation._tools`, par `setFailure` de
  `Failures.lessonEngineFailure` : pannes de leçon reposées après R) ; contexte `c.failures`, `c.readings`
  (`InstrumentReadings.lessonReadings` : ce que lit l'élève), `c.trueIas` ; gestes de démonstration
  `demo(c).gestures` = [{ at, name, value }] appliqués une fois par étape par `Initiation._gestures` via `setSwitch`
  (`js/sim/Lessons.js`, comme un clic en cabine). Banc Node avec les vrais Systems, Failures, Gyros, InstrumentReadings :
  `tests/helpers/systems-bench.js`.
  Leçon « Autorotation » du R44 (lot 14, E8, `autorotation.js`) : `setup.aircraft` 'r44' (Lessons.js charge le R44 avant
  le départ, chargement par défaut `R44_DEFAULT_LOAD`, aide au stationnaire imposée, rendus à la fin), `setup.maps`
  (leçon grisée hors des cartes listées), `aboveGround` ; démonstration par `HeliInstructorPilot.js` (pur, séparé de
  `InstructorPilot.js` : régulateurs du banc `r44-perf`, arrondi = `FLARE_POH`), choisi par `Initiation.heliLesson` ;
  contexte `c.heli` (rotor, moteur, collectif, poignée, régulateur, autorotation, Vne moteur coupé, posé ; outil
  `clearTouchdown()` : posé jugé sur le toucher d'après la panne ; rotor le plus haut jugé jusqu'au toucher). Banc Node :
  `tests/helpers/heli-lesson-bench.js`. Critères : POH R44 II p. 3-1, 3-2, 4-11, SN-38, FAA-S-ACS-15 ; posé jugé comme
  le banc `r44-perf` (D8 de `docs/lot-14-r44.md` : < 360 ft/min, < 15 kt) ; aide-mémoire de la tablette (SYSTÈMES > R44
  AUTOROTATION, `TabletRegistry.js`) tiré des mêmes constantes (`LESSON`, `HELI_FLARE`).
