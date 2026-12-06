# Lot 11 : carte du code des pannes

Relevé du 06/12/2026 sur `chantier/lot-11-pannes` (partie de origin/main c3c1d96). Lignes données pour ce commit : elles
bougeront au fil du lot, les noms de fonctions restent les repères. Consigne : `docs/consignes/02-programme-des-lots.md`,
« Lot 11 ». Décisions et valeurs « non relu » : `docs/lot-11-pannes.md`.

## 1. Fil d'un pas de physique (là où toute panne agit)

- `PlaneControls.update` fait des pas de 1/120 s ; `beforeTick` / `afterTick` (`js/PlaneControls.js` l. 88-89, 206-208).
- `simulator.js` l. 3690-3696, `systemsTick(dt)` : `systems.update(dt, gaz, TAS, aircraftLoop().engineRpm())` puis
  copie dans le modèle de vol de `enginePower = systems.power`, `mixture`, `intakeDensity` et
  `flapsPowered = systems.flapsPowered`. **C'est le point d'entrée naturel des pannes** : un module pur `js/Failures.js`
  avance au même pas (déclencheurs, effets) juste avant `systems.update`, et ce qu'il impose passe par les systèmes et par
  ces quatre copies.
- l. 3697-3713 : `controls.beforeTick` (vent, masse d'air, ILS, `aircraftLoop().beforeTick`, `updateAutopilot`) et
  `controls.afterTick` (`systemsTick`, `aircraftLoop().afterTick`, `updateLoad`, `logbook.recordSample`, `lessonTick`,
  diagnostic). Sans physique (choix du départ, crash, rejeu) : `flightFrame` l. 3728-3753 (rejeu : `systemsTick(0)`).
- l. 3647-3662, `updateAutopilot` : **panne moteur des leçons d'aujourd'hui** (`lessons.lessonEngineFailed` ->
  `systems._stop('panne')`, `systems._crank = 0` à chaque pas). À remplacer par la panne « moteur totale » du module
  (même effet, même événement `stop` avec `stopReason = 'panne'`).
- Table `AIRCRAFT_LOOP` l. 497-544 : `pistonEngine` (Cessna), `afterTick: jetTick` (F-15, l. 1438-1442 : poussée
  `jetSystems.thrust`, masse), `beforeTick: heliTick` (R44, l. 1406-1411). Un champ `failures` par appareil (liste des
  pannes proposées) s'y ajoute plutôt qu'un test `aircraftType ===`.
- Systèmes de l'appareil piloté : `systems` (= `cessnaSystems`, `jetSystems` ou `heliSystems`), événements l. 1273-1290
  (`change` -> feux, `startfail` -> message, `stop` -> son et message du givrage l. 1279-1284 : y ajouter le message
  de la panne).
- Graines : `js/Random.js` (`seededRandom`, mulberry32) ; en mode test, graine fixe comme le vent et les rafales.

## 2. Cessna 172P : systèmes (`js/Systems.js`)

| Élément | Où | Remarque pour la panne |
|---|---|---|
| Batterie | `battery` (0 -> 1) l. 92, décharge l. 381-388 (`BATTERY_LIFE = 1800` s, l. 25, **non sourcé**) | charge : 0,4 + avionique + phares + réchauffe Pitot + démarreur (unités arbitraires). Panne batterie : `battery = 0` et plus de recharge. Délestage : les interrupteurs existent déjà (`switches`, disjoncteurs `breakers`) et entrent dans `load` |
| Alternateur | getter `alternatorOn` l. 213-216 (MASTER ALT, BAT, disjoncteurs `altFld`, `altFeed`, moteur > 1 000 tr/min) | panne : `&& !failed('alternator')`. Tout le reste suit : `volts` l. 229-232, voyant `warnings.volts` l. 324, ampèremètre (`Cockpit.js` l. 1003), recharge l. 387 |
| Bus | `busPowered` l. 209-211 ; barres avionique l. 220-226 ; `flapsPowered` l. 234 ; `gaugesPowered` l. 239 ; `turnCoordinatorPowered` l. 243 ; `annunciatorsPowered` l. 247 | batterie vide -> tout s'éteint par ces getters, rien à ajouter dans la cabine |
| Dépression | getter `vacuum` l. 252-254 (moteur > 600 tr/min) | panne pompe : `&& !failed('vacuum')`. Lecteurs : `Cockpit.js` l. 1001 (gyros figés d'un coup), l. 1021 (aiguille SUCTION), `Avionics.update` l. 167-171 (dérive du conservateur), `autopilotSensors` (`simulator.js` l. 3631), voyants `vacL` / `vacR` l. 323 |
| Magnétos | `magnetos` (0 OFF, 1 R, 2 L, 3 BOTH, 4 START) l. 85 ; `singleMagneto` l. 283-285 ; `power` l. 302-306 (× 0,93 sur une seule) ; arrêt si clé sur OFF l. 368 | panne magnéto G (ou D) : sur BOTH, comme une seule magnéto (chute ~60 tr/min, rugosité) ; clé sur la magnéto en panne : plus d'allumage, moteur arrêté. Se brancher dans `power` et dans le test d'arrêt l. 368 |
| Moteur | `running`, `rpm` (régime du modèle de vol suivi l. 396-407), `_stop(reason)` l. 422-426, `stopReason` | panne totale : `_stop('panne')` et démarreur sans effet (comme la leçon). Partielle : facteur sur `power` (`health` de `Propulsion.js` l. 65-70, 114-119 : couple × health -> régime d'équilibre plus bas) et `roughness` l. 173-176 (ratés au son, `EngineSound.js` l. 217, appelé `simulator.js` l. 3905) |
| Pression d'huile | pas d'état : voyant `oilPress` l. 322 (`!running || rpm < 500`) ; aiguille `oilP` calculée dans `Cockpit.js` l. 1020 d'après le régime | panne : nouvel état `oilPressure` (0 -> 1) dans Systems, lu par la cabine et le voyant ; moteur qui finit par serrer (délai **non relu**) |
| Carburant | `fuel[2]`, `fuelAvailable` l. 276-280, `_fuelFeedWeak` l. 293-296 (toux), panne sèche l. 370-373 | hors liste du lot ; sert de modèle pour les ratés |
| Givrage forcé | `carbIce` (`CarbIcing.js` l. 76-119, classe `CarbIce`) mis à jour l. 363 et 367 avec `scale: this.icingScale` (réglage « Effets de l'atmosphère », `js/sim/SettingsUi.js` l. 72) | panne « givrage forcé » : faire croître `carbIce.ice` à un taux fixe même hors abaque (paramètre `forced` de `CarbIce.update`), la réchauffe la fait fondre normalement (`MELT_TIME` l. 35, CAA SSL 14 p. 8). Effets déjà branchés : `power`, `roughness`, `choked` -> `_stop('givrage')` |
| Volets | `flapsPowered` l. 234 -> `controls.model.flapsPowered` (`simulator.js` l. 3695) | volets bloqués = `flapsPowered` forcé à faux (le modèle garde sa position, `FlightModel.js` l. 274, `RigidBodyModel.js` l. 284) |

Tests à imiter : `tests/primer.test.js` (Systems seul, au pas), `tests/carb-icing.test.js`, `tests/meteo.test.js`
(givrage, réchauffe), `tests/instruments.test.js`.

## 3. Instruments du 172 et leur source

Chaîne : `js/sim/HudState.js` `cockpitState()` l. 52-93 (valeurs lues sur les commandes) -> `Cockpit.update`
(`js/Cockpit.js` l. 941-1028 : lissage, gyros, instruments moteur) -> `Panel172.update` (`js/Panel172.js` l. 935-1003 :
aiguilles) et `_displayState` l. 1005-1089 (afficheurs, panneau d'alarmes dessiné par `InstrumentArt.drawDisplays`,
`js/InstrumentArt.js` l. 1147-1160).

| Instrument | Source de la valeur | Alimentation |
|---|---|---|
| Anémomètre | `controls.getIndicatedSpeed()` = `model.indicatedSpeed` (`PlaneControls.js` l. 423-425), calculé par `FlightModel._setIndicatedSpeeds` l. 250-253 : `tasToCas` (`Atmosphere.js` l. 93-99, pression d'impact) puis `iasFromCas` (erreur de position, table du POH) | aucune (Pitot) |
| Altimètre | `hudState.altimeterIndicated()` (`HudState.js` l. 18-20) = `altimeterReading(altitude, QNH, calage, ΔT)` (`Atmosphere.js` l. 67-69 : `staticPressure` l. 55-58 puis `pressureToAltitude` l. 62-64) | aucune (statique) |
| Variomètre | `controls.getVerticalSpeed()` (géométrique), retard de 0,5 s dans `Cockpit.js` l. 952 | aucune (statique) |
| Horizon | `this._gyro` (`Cockpit.js` l. 1001) : attitude vraie tant que `sys.vacuum`, sinon **figé d'un coup** | dépression |
| Conservateur de cap | même `_gyro.heading` + `avionics.dgOffset` (`Panel172.js` l. 956-958) ; dérive `DG_DRIFT` 0,004 °/s (`Avionics.js` l. 14, 167-171) | dépression |
| Indicateur de virage | `turnRate` (`Cockpit.js` l. 1012) et drapeau `tcFlag` (`Panel172.js` l. 955) | électrique (`turnCoordinatorPowered`) |
| Compas | cap vrai amorti (`Panel172.js` l. 988-990) | aucune |
| Instruments moteur | `Cockpit.js` l. 1014-1023 (`fuelL/R`, `egt`, `ff`, `oilT`, `oilP`, `vac`, `amp`) | `gaugesPowered` sauf `vac` |
| Panneau d'alarmes | `Systems.warnings` l. 319-326, masqué sans `annunciatorsPowered` (`Panel172.js` l. 1041, 1078-1081) | disjoncteur WARN |
| Voltmètre (Davtron) | `sys.volts` (`Panel172.js` l. 1060) | bus |
| HUD extérieur | `HudState.updateHud` l. 22-50 : même IAS, même altimètre, même vario | - |
| Capteurs du KAP 140 | `autopilotSensors` (`simulator.js` l. 3629-3645) : cap du conservateur, altimètre, vario | bus avionique 1 |
| Leçon | `Initiation._context` (`js/Initiation.js` l. 664-724) : `altimeterFt`, `dgHeading` (deps, `simulator.js` l. 3181-3182), IAS du modèle | - |
| Carnet | `Logbook.flightSample` (`js/sim/Logbook.js` l. 28-48) : `ias` = `model.indicatedSpeed`, `alt` = altimètre | - |

Où brancher les pannes d'instruments : **un seul filtre**, entre les valeurs vraies et tous leurs lecteurs. Proposition :
module pur `js/PitotStatic.js` (ou section de `Failures.js`) qui rend `{ ias, altimeter, vs }` lus par les instruments
d'après l'état vrai et les pannes, appelé dans `HudState` (`cockpitState`, `updateHud`, `altimeterIndicated`) et dans
`autopilotSensors`, `Initiation._context` et `flightSample` (colonnes `ias` et `alt` : ce que lit le pilote ; ajouter la
vitesse vraie déjà là en `tas`). `model.indicatedSpeed` reste la vitesse vraie de l'anémomètre pour la physique
(rotation automatique `RigidBodyModel.js` l. 302, débriefing des tests de performances) : ne pas le modifier.

- **Pitot bouché** (prise et drain : IFH FAA-H-8083-15B, chapitre « Flight Instruments », à relire) : pression totale
  gelée à l'instant de la panne ; IAS = CAS de (P_totale gelée - P_statique actuelle) : en montée elle augmente, en
  descente elle baisse, comme un altimètre. Il manque à `Atmosphere.js` une fonction pure « pression d'impact -> CAS » :
  extraire la seconde moitié de `tasToCas` (l. 97-98) en `casFromImpact(impactPa)`. Attention : `isa()` donne la pression
  ISA (QNH 1013,25) alors que l'altimètre utilise `staticPressure(alt, QNH)` ; pour la panne, prendre la même pression
  statique des deux côtés (`staticPressure` au QNH du jour).
- **Statique bouchée** : pression statique gelée -> altimètre figé (`pressureToAltitude(p_gelée, calage)`), vario à 0
  (tendance vers 0, son retard actuel), anémomètre faux (pression d'impact = P_totale actuelle - P_statique gelée : lit
  trop haut en descente, trop bas en montée). Prise statique de secours : interrupteur `switches.altStatic` existe déjà
  (`Systems.js` l. 76) sans effet ; la panne lui en donne un (statique de cabine : écarts du POH section 5 « Airspeed
  calibration, alternate static source », à relire, sinon « non relu »).
- **Dépression** : remplacer le gel instantané de `Cockpit.js` l. 1001 par une toupie qui ralentit (horizon qui penche
  et dérive lentement, conservateur qui tourne : taux **non relu**, IFH « Vacuum system failure ») ; aiguille SUCTION à 0
  (l. 1021) ; voyants VAC déjà justes. Les capteurs du KAP 140 lisent le même cap (`dgHeadingRaw`, `simulator.js` l. 3631).
- **Instrument bloqué** : figer la valeur affichée d'un instrument choisi (anémomètre, altimètre, vario, horizon,
  conservateur, compte-tours) dans le même filtre ; Panel172 n'a rien à savoir.

## 4. Volets (asymétrie)

- Position : `model.flaps` (0 -> 1), cran demandé `flapLevel` ; déplacement `FlightModel.step` l. 272-274 et
  `RigidBodyModel` l. 284, seulement si `flapsPowered`. **Bloqués** : `flapsPowered = false` (rien d'autre).
- **Asymétrie** : ajouter `model.flapSplit` (écart de position des volets gauche / droit, 0 -> 1 ; 0 sans panne).
  - Simplifié (`FlightModel._updateFlight`) : portance par demi-aile l. 469-483 ; `_liftCoefficient` l. 362 ajoute
    `A.flapLift * this.flaps` pour l'avion entier. Passer le volet de chaque côté (`flaps ± split/2`) au calcul de
    `panelLift` : le moment de roulis sort tout seul (`rollMoment` l. 481).
  - Réaliste (`RigidBodyModel._physics` l. 348) : `clL`, `clR` l. 438 viennent de `_liftCoefficient(alpha, sep)` ; ajouter
    l'incrément de volet propre à chaque demi-aile, et dans le moment de roulis la différence (`Cl` l. 470-471, à côté du
    terme « aile endommagée » `damage.wingLift`). Traînée de volet dissymétrique -> lacet (`Cn` l. 490) : coefficient
    **non relu** (pas dans `data/C172pAero.js`). Moment de tangage `Cmdf` l. 482 inchangé (moyenne).
  - Les deux modèles gardent `perf-c172` et `flight-regression` verts : `flapSplit = 0` ne change aucun calcul.

## 5. Radio et transpondeur

- `Avionics.powered(systems)` (`js/Avionics.js` l. 90-101) : `navcom1`, `navcom2`, `xpdr`, `dme`, `adf`, `autopilot`.
  **Branchement unique des pannes radio** : `&& !failed('com1')`, `&& !failed('xpdr')`. Lecteurs : écrans des radios
  (`Panel172._displayState` l. 1007-1016 via `NavRadios.js` l. 52), lampe REPLY du transpondeur (`Panel172.js`
  l. 998-1000), contrôle (`js/sim/AtcWindow.js` l. 337-348, `syncRadios` -> `atc.setRadio(powered, tuned, freq)`),
  radiobornes et VOR (`NavRadios`).
- ATC : `js/ATC.js` l. 118 (`this.radio`), l. 176 (« Radio éteinte… »), l. 278-287 (`setRadio`, `canTalk`). Radio en
  panne = radio éteinte pour l'ATC : rien d'autre à faire côté ATC. Une COM en panne et l'autre bonne : basculer le
  micro sur COM 2 (boîte audio) rétablit le contact, déjà vrai par `micCom`.
- Transpondeur : l'ATC ne connaît que le code (`transponder`, `squawk`, rappel l. 732-741), pas le mode ni la réponse.
  Panne transpondeur : la lampe REPLY s'éteint (déjà, par `powered.xpdr`) ; si l'on veut que le contrôleur s'en aperçoive
  (« transpondeur non reçu »), ajouter à ATC.js un `setTransponderReply(bool)` lu dans le rappel du code (décision
  ouverte, voir `docs/lot-11-pannes.md`). Codes 7600 / 7700 : rien ne les traite aujourd'hui.

## 6. F-15C (`js/JetSystems.js`, `js/F15Warnings.js`)

- Réacteurs : `JetEngine` l. 33-40 (`n2`, `running`, `ab`) ; arrêt faute de carburant l. 280-284 (événement `stop`
  avec `detail.side`) ; poussée `thrust` / `_engineThrust` l. 213-222 -> `model.jetThrust` (`simulator.js` l. 1440).
  **Panne réacteur G ou D** : `e.running = false` avec le même événement ; rallumage possible (JFS, `crankEngine`
  l. 102) ou non selon la panne (extinction contre feu).
- Feu réacteur : aujourd'hui seulement par les dégâts du combat (`damage.fire[i]`, `F15Warnings.js` l. 334-338) ;
  la panne « feu » peut écrire dans `Damage` (mêmes voyants, voix, fumée) ou un drapeau lu à côté.
- Génératrices : `generatorOn` l. 139-142, voyants `genL/genR` l. 244-245 -> `F15Warnings` l. 343-345.
- Hydraulique : pas d'état dans JetSystems ; voyant `hydraulic` calculé `F15Warnings.js` l. 347 (N2 < 40 ou dégâts) ;
  pression donnée aux entrées d'air `simulator.js` l. 1479-1481 (`F15Model.js`, **à ne pas modifier** : seul
  l'argument `hydraulics` change). **Panne hydraulique** : état `hydraulic` (PC1, PC2, utilitaire) dans JetSystems, lu
  par le voyant, par `hydraulics` l. 1479 et par l'efficacité des gouvernes `model.damage.control` (`FlightModel.js`
  l. 507-509, déjà utilisé par les dégâts) ; valeurs **non relues** (T.O. 1F-15A-1 non public en entier).
- Interface : tuiles F-15 de la tablette (`TabletRegistry.js`, catégorie `f15`), voix et MASTER CAUTION déjà gérés par
  F15Warnings (une nouvelle panne n'a qu'à allumer son voyant). Test à imiter : `tests/f15-warnings.test.js`.

## 7. R44 (`js/R44Systems.js`, `js/HeliModel.js`)

- Moteur : `running`, `_stop()` l. 343-346 ; arrêt l. 297-300 ; couple au rotor `drive(Ω, dt)` l. 245-270, appelé par
  `HeliModel` l. 307 (`this.engine`). **Panne moteur** : `_stop()` -> roue libre, autorotation déjà modélisée.
- Régulateur : l. 309-313 (`switches.governor`, au-dessus de 80 % moteur) ; voyant `govOff` l. 240. **Panne
  régulateur** : la boucle ne corrige plus (ou corrige dans le mauvais sens, sur-régime : POH R44 II section 3 « Governor
  failure », à relire) ; le pilote tient le régime à la poignée (`setGrip`, touches Y / U `heliTick` l. 1406-1411, axe
  `grip` de la manette).
- Embrayage : `clutch` l. 44, tension l. 302-306, voyant `clutch` l. 235, capacité `CLUTCH_CAPACITY * clutch ** 4`
  l. 264. **Panne d'embrayage** (voyant CLUTCH allumé plus de 7 s en vol : procédure du POH section 3, à relire) :
  voyant forcé, puis courroies qui patinent (capacité réduite).
- Alternateur : `alternatorOn` l. 139-141. Klaxon et voyant LOW RPM : `warnings` l. 228-241 (déjà justes après une panne).
- Instruments : `R44Model.js` l. 514-516 (anémomètre, altimètre, vario lus dans `state` : le filtre Pitot-statique de
  `cockpitState` les couvre aussi). Test à imiter : `tests/r44-systems.test.js`, `tests/heli-model.test.js`.

## 8. Fenêtre « Pannes », menus, tablette, périphériques

- Menu Commandes : `index.html` l. 183-196 (boutons ; « Périphériques… » l. 194). Ajouter « Pannes… » (`id="pannes"`)
  à côté. Fenêtre modèle : `#peripheriques-dialog` l. 757-773 et `js/DevicesWindow.js` (classe autonome qui construit son
  contenu), branchée par `js/sim/Peripherals.js` l. 17-23 (`S.closeMenus()` puis `open()`). Nouvelle section
  `js/sim/FailuresWindow.js` (`installFailures(S)`), installée dans `simulator.js` à côté de `installPeripherals` ; lancer
  `tools/verifier-installations.mjs` après. Style : `css/04-fenetres.css` (règles `periph-*`).
- Contenu : liste des pannes de l'appareil piloté (`AIRCRAFT_LOOP[...].failures`), déclencheur (maintenant, après un
  délai, à une altitude, à une vitesse, aléatoire avec une fréquence), état (armée, active), « Remettre en état », et la
  procédure d'urgence du POH (texte court, source citée).
- Mode test : `window.__sim` (`js/sim/TestApi.js` l. 55-110) : ajouter `failures` (liste, `trigger(id, options)`,
  `repair(id)`, `active`) ; `engineFailed` (l. 79) devient « panne moteur active ».
- Tablette : registre `js/TabletRegistry.js` (format en tête, l. 1-15) ; `tabletApi` dans `js/sim/TouchUi.js` l. 36-81.
  Tuile « PANNES… » (`sim.click('pannes')`) dans SOL > AVION (l. 46-50), ou catégorie `pannes` avec une tuile par panne
  active (remise en état). `js/sim/TouchPanels.js` : place des panneaux superposés (si la fenêtre a un voyant à l'écran).
- Périphériques : `js/GamepadMapping.js` `FUNCTIONS` l. 14-42 (id, libellé, type `button`, appareils) ; boutons lus dans
  `Peripherals.updateGamepads` l. 68-74 (`edges.pressed.has(...)`). Ajouter `failuresWindow` (ouvrir la fenêtre) et
  `repairAll` (tout remettre en état) pour les trois appareils. Test : `tests/gamepads.test.js`, e2e
  `tests/e2e/peripheriques.spec.js`.
- iPhone : la fenêtre passe par le même `<dialog>` ; budget mémoire inchangé (pas de texture). Parcours :
  `tests/e2e/parcours-commun.js` ouvre chaque fenêtre par ses vrais boutons : y ajouter « Pannes ».

## 9. Multijoueur (« seulement son propre avion »)

- Envoi : `sendNetworkStateNow` (`simulator.js` l. 3775-3786) -> `Multiplayer.update` (`js/Multiplayer.js` l. 360-397) :
  position, gaz × `systems.power` (`t`), régime `r`, feux `l`, état F-15 (`jet`), combat. Une panne n'agit que sur
  `systems` et `controls.model` locaux : les autres voient ses conséquences (hélice qui ralentit, feux éteints batterie
  vide) sans rien de nouveau sur le réseau. Rien n'est envoyé pour déclencher une panne chez un autre : la fenêtre n'a
  pas de liste de joueurs. `RemotePlayers.js` l. 350 (entrées d'air des F-15 distants d'après leur N2) inchangé.
- Partie en cours : la fenêtre reste permise (son propre avion) ; les leçons, elles, quittent la partie
  (`Lessons.startLessonSetup` l. 26).

## 10. Carnet, débriefing, rejeu

- Événements : `FlightRecorder.event(t, kind, text, extra)` (`js/FlightRecorder.js` l. 62-65), CSV l. 117-185 (les
  champs en plus passent en JSON : rien à changer). Ajouter `kind: 'panne'` (`{ id, action: 'debut' | 'fin', cause }`)
  émis par le module des pannes avec `S.flightClock`, et `kind: 'reaction'` (geste du pilote attendu par la procédure :
  réchauffe tirée, master ALT recyclé, délestage, gaz de plané…), relevé sur l'événement `change` des systèmes
  (l. 433-435 de `Systems.js`) et sur les commandes.
- Échantillons : `FIELDS` l. 9-23. Garder `ias` / `alt` = ce que lit le pilote (instruments en panne compris) et ajouter
  au besoin une colonne `failures` (texte, comme `phase`, `TEXT` / `DISCRETE` l. 24-25) pour le rejeu.
- Rejeu : `js/Replay.js` (pur, `passedEvents` l. 36-40) ; `Logbook.applySample` l. 175-212 pose l'échantillon,
  `replayFrame` l. 230-236 montre les événements (y ajouter `panne`). **Rejeu fidèle** : pendant le rejeu, les instruments
  sont recalculés depuis la position (altimètre) et `model.indicatedSpeed` = `ias` enregistrée ; pour les gyros, la
  dépression et l'électricité, rejouer l'ensemble des pannes actives à l'instant t (fonction pure « pannes actives à t »
  d'après les événements, testée dans `tests/replay.test.js`) et l'appliquer aux systèmes comme `applySample` le fait
  déjà pour le régime (l. 204-207).
- Débriefing : `js/Debriefing.js` marqueurs des courbes l. 408-416 et de la carte l. 446-455 (ajouter « Panne ») ;
  `_renderHeader` l. 358-383 (liste des pannes, délai de réaction). `js/FlightReview.js` `review` l. 412-429 et
  `CHECKS` par appareil : écart « réaction tardive » seulement si un délai sourcé existe, sinon simple relevé (pas de
  pénalité « non relue »). Tests : `tests/flight-recorder.test.js`, `tests/flight-review.test.js`,
  `tests/replay.test.js`, e2e `tests/e2e/carnet.spec.js`.

## 11. Leçons

- Registre `js/lessons/index.js` (format l. 5-54, liste l. 68-78) ; outils des étapes construits dans
  `Initiation.js` l. ~1090-1100 (`failEngine` / `restoreEngine` -> `deps.setEngineFailure`, `simulator.js` l. 3170) :
  ajouter `fail(id, options)` / `repair(id)` / `failed(id)` reliés au module des pannes. `c.engineFailed`
  (`Initiation._context` l. 694) : à étendre en `c.failures`.
- Départ : `js/sim/Lessons.js` `startLessonSetup` l. 25-96 (`setup.engine === false` l. 30) ; fin
  `endLessonSetup` l. 98-108 : y remettre toutes les pannes en état (comme `lessonEngineFailed = false`).
- Note : `js/LessonGrade.js` (critères `limit` / `compare`, mention, progression) ; démonstration : `js/InstructorPilot.js`.
- Nouvelle leçon `js/lessons/pannes.js` (dépression, alternateur, Pitot) : critères sourcés (cap tenu au compas et à
  l'indicateur de virage après la dépression : ACS PA.X / IFH, page à relever ; délestage et retour vers le terrain après
  l'alternateur ; assiette et puissance connues au lieu de l'anémomètre après le Pitot). Imiter
  `js/lessons/panne-campagne.js` (enter -> `tools.failEngine()`, l. 164) et ses tests :
  `tests/lessons-panne.test.js` (banc réaliste, `helpers/flight.js`) et `tests/e2e/lecon-panne-campagne.spec.js`.
  Une leçon jouée au banc Node n'a pas de Systems : le banc doit recevoir un `Systems` réel pour la dépression et
  l'alternateur (comme `tests/primer.test.js`).

## 12. Manuel

`manuel.html` : sections « Commandes de la cabine » (l. 231), « Mes vols : rejeu et débriefing » (l. 248), « F-15C »
(l. 179), « R44 » (l. 195), « Leçons notées » (l. 61). Ajouter une section « Pannes » (fenêtre, déclencheurs, procédures
abrégées, effet sur les instruments) et la leçon.

## 13. Chaque panne : branchement et test

| Panne | Où brancher l'effet | Test qui l'exercera |
|---|---|---|
| Alternateur | `Systems.alternatorOn` l. 213 | Node `tests/failures.test.js` : volts 14 -> ~12 V, voyant VOLTS, batterie qui baisse au rythme de la charge, délestage qui allonge l'autonomie ; e2e : voyant et ampèremètre en vol |
| Batterie | `Systems.battery` / recharge l. 387 | Node : bus coupé moteur arrêté, alternateur qui ne s'excite pas sans batterie (POH : à relire) |
| Pompe à vide | `Systems.vacuum` l. 252 ; gyros `Cockpit.js` l. 1001 | Node : aiguille SUCTION 0, voyants VAC, horizon qui s'écarte lentement de l'attitude vraie (taux non relu), conservateur qui dérive ; KAP 140 : cap faux |
| Magnéto G / D | `Systems.power` l. 302, arrêt l. 368 | Node : chute de régime sur BOTH < 125 tr/min (POH : chute maxi à l'essai), moteur arrêté clé sur la magnéto en panne ; `tests/propulsion.test.js` pour le régime d'équilibre |
| Moteur totale | `Systems._stop('panne')` + démarreur sans effet (remplace `simulator.js` l. 3658-3661) | `tests/lessons-panne.test.js` inchangé (même effet) + e2e `lecon-panne-*.spec.js` verts |
| Moteur partielle | facteur sur `Systems.power` et `roughness` | Node : régime d'équilibre plus bas (`Propulsion`), ratés (rugosité > 0) |
| Pression d'huile | état `oilPressure` dans Systems, `Cockpit.js` l. 1020, voyant l. 322 | Node : aiguille et voyant, arrêt après le délai (non relu) |
| Pitot bouché | filtre Pitot-statique (HudState, capteurs) + `casFromImpact` dans Atmosphere | Node `tests/atmosphere.test.js` : `casFromImpact(tasToCas…)` réciproque ; montée de 1 000 ft à vitesse constante -> IAS qui augmente du calcul de la pression |
| Statique bouchée | même filtre | Node : altimètre figé, vario 0, IAS fausse dans le bon sens ; statique de secours : écarts de la table du POH |
| Volets bloqués | `flapsPowered` forcé (`simulator.js` l. 3695) | Node `tests/flight-model*.test.js` : volets qui ne bougent plus |
| Volets asymétriques | `flapSplit` dans `FlightModel` l. 469-483 et `RigidBodyModel` l. 438, 470 | Node (deux modèles) : roulis du côté du volet le plus rentré, compensable aux ailerons ; `perf-c172` et `flight-regression` verts (split 0) |
| Radio COM 1 / 2 | `Avionics.powered` l. 90 | Node : `powered().navcom1` faux ; e2e : ATC « radio éteinte », COM 2 rétablit |
| Transpondeur | `Avionics.powered().xpdr` | Node + e2e : lampe REPLY éteinte, (option) rappel du contrôleur |
| Givrage carburateur forcé | `CarbIce.update` (paramètre `forced`) | `tests/carb-icing.test.js` : glace qui croît hors abaque, fond réchauffe tirée en `MELT_TIME` |
| Instrument bloqué | filtre des instruments (HudState / Cockpit) | Node : valeur affichée figée, valeur vraie libre |
| F-15 réacteur | `JetEngine.running` (`JetSystems.js` l. 268-300) | Node : poussée divisée, voyants L ENG OUT et GEN, voix |
| F-15 hydraulique | état dans JetSystems, `F15Warnings` l. 347, `hydraulics` `simulator.js` l. 1479, `damage.control` | `tests/f15-warnings.test.js` : voyant HYD, MASTER CAUTION ; Node : gouvernes moins efficaces |
| R44 moteur | `R44Systems._stop` | `tests/heli-model.test.js` : rotor qui ralentit, klaxon LOW RPM, autorotation possible |
| R44 régulateur | boucle l. 309-313 | `tests/r44-systems.test.js` : régime qui dérive sans régulateur, tenu à la poignée |
| R44 embrayage | `clutch` l. 302-306, `drive` l. 264 | `tests/r44-systems.test.js` : voyant CLUTCH, patinage |
| Toutes | module pur `js/Failures.js` (déclencheurs) | Node `tests/failures.test.js` : délai, altitude, vitesse, aléatoire à graine (même tirage à chaque essai), remise en état ; e2e `tests/e2e/pannes.spec.js` (fenêtre par les vrais boutons, effet en vol, carnet, rejeu, multijoueur sans effet chez l'autre via `relais-local.js`) |

## 14. Garde-fous

- `tests/perf-c172.test.js`, `tests/flight-regression.test.js` (et `-realiste`) passent sans Systems (banc
  `helpers/flight.js`) : aucune panne active par défaut, aucun calcul changé sans panne.
- Ne pas toucher `js/F15Model.js` ni les fichiers des nuages (consigne du chantier).
- Diagnostic continu (`AnomalyThresholds.js`) : une panne n'est pas une anomalie (pas de NaN : vérifier le gel des
  pressions à basse vitesse, CAS d'une pression d'impact négative -> 0).
- Modifications de `Cessna172.js`, `FlightModel.js`, `RigidBodyModel.js`, `PlaneControls.js` : `npm run test:initiation`
  avant le commit final (règle du CLAUDE.md).
