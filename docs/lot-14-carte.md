# Lot 14 : carte du code du R44

Relevé du 11/12/2026 sur `chantier/lot-14-r44` (depuis origin/main 618627f). Pour chaque partie : où elle vit, ce qu'elle
fait aujourd'hui, ses constantes et ce qui existe déjà de chaque point de la consigne du lot 14
(`docs/consignes/02-programme-des-lots.md`, non versionné). Sources : `docs/lot-14-sources.md` ; mesures et plan :
`docs/lot-14-r44.md`. Numéros de ligne au commit 618627f.

## 1. Vue d'ensemble

| Fichier | Rôle pour le R44 | Lignes |
|---|---|---|
| `js/HeliModel.js` | modèle de vol (hérite de `FlightModel`, même interface) : rotor par élément de pale + quantité de mouvement, régime du rotor, anticouple, fuselage, patins, dangers | 567 |
| `js/R44Systems.js` | moteur IO-540, embrayage, roue libre, régulateur, carburant, batterie, voyants et klaxon ; pannes du lot 11 | 441 |
| `js/R44Model.js` | modèle 3D, cabine et animations FlightGear (GPL-2.0), voyants de la cabine, livrées | 587 |
| `js/R44Sound.js` | moteur, rotor, claquement des pales, klaxon LOW RPM | 175 |
| `simulator.js` | profil `r44` (l. 491), boucle `AIRCRAFT_LOOP.r44` (l. 561), `heliTick` / `updateHeli` (l. 1539-1559), systèmes et modèle (l. 997, 1051) | — |
| `js/sim/*` | touches (`PilotKeys.js`), tactile (`TouchUi.js`), départ (`SpawnChoice.js`), carnet (`Logbook.js`), réglages (`SettingsUi.js`), état de la cabine (`HudState.js`), pannes (`FailuresUi.js`) | — |
| `js/Failures.js`, `js/FailureProcedures.js` | pannes du R44 (lot 11) et procédures sourcées POH R44 II | — |
| `js/GamepadMapping.js`, `js/TabletRegistry.js` | fonctions des périphériques, page R44 de la tablette | — |
| `js/FlightHud.js`, `js/FlightReview.js`, `js/AlarmGate.js`, `js/AnomalyThresholds.js` | badin du HUD, débriefing, bandeaux, diagnostic | — |
| `tests/heli-model.test.js`, `tests/r44-systems.test.js`, `tests/failures-r44.test.js`, `tests/helpers/aircraft-fingerprint.js` | tests Node du R44 | 138, 14, 320 |
| `tests/e2e/vol.spec.js`, `alarmes.spec.js`, `pannes.spec.js`, `parcours*.spec.js`, `images-vol.spec.js` | R44 dans le vrai jeu | — |

Aucune leçon ni étape d'initiation pour le R44 ; aucun module de masse et centrage du R44 ; aucun test de performances
du R44 (`tests/perf-r44.test.js` n'existe pas).

## 2. `js/HeliModel.js` (modèle de vol)

Variante annoncée : « Robinson R44 Raven II » (`R44_HELI.label`, l. 38), comme `R44Systems.js` (IO-540 à injection) et
le lot 11 (POH R44 II). Pas de vol au pas : `step(delta)` découpe en pas de 1/240 s (`STEP`, l. 22).

### 2.1 Caractéristiques `R44_HELI` (l. 37-86)

| Constante | Valeur | Commentaire du code | Remarque |
|---|---|---|---|
| `mass` | 930 kg | à vide 685 + pilote, passager, ~2/3 du carburant | **fixe** : les forces prennent `A.mass` (l. 323, 365, 377), pas `this.mass` ; seul l'anneau (`vh`, l. 292) et le son (`simulator.js` l. 1553) lisent `this.mass` |
| `cg` | (0 ; -0,3 ; -2,25) m | repère du modèle FlightGear | 0,032 m devant le moyeu (z -2,218) : station ~98,7 in ; fixe |
| `inertia` | (1 650 ; 1 500 ; 600) kg·m² | tangage, lacet, roulis | non sourcé |
| `hub`, `mastTilt` | (0 ; 1,605 ; -2,218), 3° | | |
| `radius`, `solidity` | 5,03 m ; 2 × 0,254 / (π × 5,03) | rotor bipale 10,06 m | cohérent avec POH p. 1-4 (33 ft, corde 10,0 in) |
| `liftSlope`, `profileDrag` | 5,7 ; 0,009 | | non sourcés |
| `rotorRpm` | 400 tr/min | 100 % | POH p. 1-6 (400 tr/min rotor, 2 665 moteur) |
| `rotorInertia` | 620 kg·m² | pales et moyeu | non sourcé : règle l'arrondi de l'autorotation |
| `collectiveMin` / `collectiveMax` | -0,5° / 14° | pas à 75 % du rayon | non sourcés ; `collectiveMin` fait le rotor à ~134 % en autorotation (lot 11) |
| `cyclicPitch`, `cyclicRoll`, `flapTime` | 10°, 8°, 0,09 s | | non sourcés |
| `tailRotor`, `tailThrust`, `tailPitchZero`, `tailPitchPedal`, `tailRadius` | (-0,247 ; 0,395 ; 3,609) m, 1 350 N, 0,36, 0,62, 0,73 m | | rayon cohérent avec POH p. 1-4 (58 in) ; poussée ∝ régime² (l. 310, cohérent SN-34) |
| `dragArea`, `finStability`, `stabilizerStability`, amortissements | | | non sourcés |
| `skids`, `tailSkid`, `skidStiffness`, `skidDamping`, `skidFriction` | patins à ±1,05 m, -1,64 m | asphalte 0,45, herbe 0,6, eau 0,05 | |
| `crashSink` | 3,6 m/s (~700 ft/min) | patins cassés au-delà | non sourcé |
| `crashBank` | 32° | renversement (dynamic rollover) au sol | non sourcé (angle statique de la géométrie : atan(1,05 / 1,34) ≈ 38°) |
| `vne` | 130 kt | | lu nulle part par le modèle |

Constantes hors objet : `HELI_PITCH_RANGE` 30°, `HELI_ROLL_RANGE` 45°, `HELI_YAW_RATE` 75°/s (aide au stationnaire),
`HYD_SHAKE`, `HYD_SHAKE_HZ`, `HYD_BUFFET` (panne hydraulique, lot 11, non relus).

### 2.2 Calcul (`_physics`, l. 218-381)

- Collectif : `collective = lerp(collectiveMin, collectiveMax, throttle)` (l. 240) ; `throttle` = collectif 0 -> 1.
- Disque : suit le cyclique avec `flapTime`, recule avec la vitesse (`blowback`) ; aucun angle de battement limité
  (pas de butée de balancier : le « mast bumping » n'est pas calculé à partir du disque).
- Vitesse induite (Glauert, 6 itérations), effet de sol `ige = clamp((R / 4h)², 0, 0,28) × (1 - μ / 0,12)` (l. 278 ; à
  2 ft de patins : 0,105).
- **Décrochage du rotor** : `bladeStall = smoothstep(Ω/Ω100, 0,62, 0,82)` (l. 290) : même seuil à toute altitude et toute
  masse (POH p. 4-11 : 80 % + 1 % par 1 000 ft).
- **Anneau tourbillonnaire** : `vrs` selon la descente rapportée à `vh` (0,3 -> 0,7 puis 1,4 -> 2) et la vitesse (6 -> 12
  m/s), filtré (2 s⁻¹) dans `vortexRing` ; traction × (1 - 0,3 × anneau × (0,7 + 0,3 sin 7,3 t)) (l. 297) ; secousses de
  tangage et de roulis (l. 355-358). Pas d'effet du collectif sur l'anneau (SN-22 : lever le collectif l'aggrave).
- Puissance : induite (× 1,15) + profil (`1 + 4,65 μ²`), décrochage × `(1 + 3 (1 - bladeStall))` (l. 302-306).
- Anticouple : poussée ∝ pas × régime² × densité, effet du vent de travers (l. 309-315).
- Régime du rotor : `drive` (couple du moteur au rotor, `R44Systems.drive`) - couple du rotor - couple de l'anticouple
  - frottements (25 + 0,6 Ω, + 900 frein rotor) (l. 318-320).
- **Couple sur le fuselage** : `_moment.y -= this.rotorTorque` (l. 342) : couple AÉRODYNAMIQUE du rotor, pas le couple
  transmis par la boîte : à la panne moteur, le nez ne part à gauche qu'avec le ralentissement du rotor (écart du lot 11).
- Facteur de charge `loadFactor = thrust / (A.mass g)` (l. 377).

### 2.3 Aide au stationnaire (`_stabilize`, l. 385-448)

Réglage `heliStability` (Paramètres, défaut : oui ; `SettingsUi.js` l. 84). Le cyclique commande une assiette (±30° en
tangage, ±45° en roulis), les palonniers une vitesse de lacet ; route et cap tenus ; anticipation du couple du collectif
(`torqueFeed`). Pilote du banc des tests aussi. L'aide ne connaît ni le faible facteur de charge ni le roulis dynamique.

### 2.4 Patins et dangers (`_contactForces` l. 460-525, `_checkHazards` l. 528-559)

- Toucher > `crashSink` -> crash « Atterrissage trop dur » ; `touchdown` / `liftoff` (0,2 s sans appui).
- Crash : sur le dos ; `groundLoad > 0,05` et inclinaison > `crashBank` (32°) -> « Renversement sur un patin (dynamic
  rollover) » ; pales dans le sol (quatre bouts de pale, conicité 0,15 m) ; sabot de queue > 0,25 m dans le sol.
- **Faible facteur de charge** : `lowG` compte les secondes sous 0,25 g (rotor tournant, en vol) ; crash « Mast
  bumping » si `lowG > 0,6 s` et vitesse de roulis > 0,6 rad/s (l. 554-557). Mesuré : une poussée franche à 100 KIAS ne
  descend qu'à 0,26-0,32 g, la règle ne se déclenche jamais (docs/lot-14-r44.md).
- Rien sur la survitesse (le commentaire l. 527 la cite, aucun code) ; pas de décrochage de pale reculante ; `vne` jamais lu.

## 3. `js/R44Systems.js` (moteur, transmission, régulateur, carburant, voyants)

| Constante | Valeur | Source dans le code | Remarque |
|---|---|---|---|
| `RATIO` | 6,6625 | 2 665 / 400 | POH p. 1-4 (0,778 et 11:57 -> 6,66) et p. 1-6 |
| `ENGINE_100` | 2 665 tr/min | | POH p. 1-6 |
| `P_MAX` | 153 000 W | « 205 ch, puissance de décollage limitée » | **faux libellé** : 205 ch = puissance maxi CONTINUE ; décollage 245 ch 5 min (POH p. 1-5) ; ne sert qu'à `_load` |
| `Q_MAX` | 700 N·m | couple à pleine admission | non sourcé ; net ~205 ch à 102 % après frottements ; **aucune baisse avec l'altitude** (densité jamais lue) |
| `ENGINE_INERTIA` | 1,6 kg·m² | | non sourcé |
| `CLUTCH_TIME`, `CLUTCH_CAPACITY`, `BELT_STIFFNESS` | 20 s, 5 000 N·m, 12 000 N·m/(rad/s) | | non relus (lot 11) ; le glissement fait le rotor ~0,5 % sous le moteur |
| `FUEL_MAIN`, `FUEL_AUX` | 29,5 / 17,2 gal | « utilisables » | POH p. 2-6 : utilisables 29,5 / **17,0** (17,2 = capacité totale) |
| `GPH_FULL` | 17 gal/h | `fuelFlow = 3 + 17 × _load` | non sourcé |
| `BATTERY_LIFE` | 1 500 s | | non sourcé |
| pannes (`GOV_RUNAWAY_RATE`, `CLUTCH_FAILED_CAPACITY`, `HYD_AUTHORITY`, huile) | | lot 11 | non relus (docs/lot-11-pannes.md) |

- `drive(Ω, dt)` (l. 308-335) : couple de combustion `Q_MAX × admission × mixture` (admission = papillon, relevée quand
  le régime baisse), démarreur, frottements, courroies (`capacity × clutch⁴`, glissement), roue libre ; rend le couple
  au rotor ; `_load = belt × Ω / P_MAX`.
- `throttle` = poignée + 0,45 × collectif (corrélateur, l. 257) ; `manifoldPressure` = 10 + 19 × admission (inHg, l. 262 ;
  ni altitude ni plaque de la p. 2-9).
- Régulateur (l. 387-396) : au-dessus de 80 % moteur, tient **102 %** moteur (POH p. 4-7 : 101-102 % ; p. 7-6 : actif
  au-dessus de 80 %, friction surmontable) ; panne : pousse la poignée (lot 11).
- Carburant : brûle l'auxiliaire d'abord (POH p. 7-11 : il se vide le premier) ; la masse de l'hélicoptère ne bouge pas.
- `warnings` (l. 288-305) : `lowRpm` (rotor < 97 %, alimenté, moteur en marche ou rotor > 5 %), `lowRpmHorn` (même
  chose et collectif > 0,03), `clutch`, `starter`, `alt`, `brake`, `lowFuel` (principal < 3 gal, sans le retard de 2 s de
  la p. 7-26), `govOff`, `oil`. **Le voyant LOW RPM reste allumé collectif en bas** (POH p. 3-11 : klaxon ET voyant
  coupés) ; **pas d'avertisseur de survitesse** (p. 3-11 : modulation vers 108 %) ; pas de voyant FULL THROTTLE (p. 3-10,
  « si installé »).

## 4. Rendu, sons, interface

- `R44Model.js` : `R44Cockpit.update` (l. 492-) traduit l'état en propriétés FlightGear : rotor, commandes, voyants
  (`instrumentation/alerts/rpm` = `warnings.lowRpm`, l. 561), aiguille d'admission (l. 532), conicité. Badin du tableau :
  texture FlightGear (repères non vérifiés contre le POH p. 2-7 : arc vert 0-110, jaune 110-130, trait 130, hachures
  rouges 100).
- `R44Sound.js` : boucle `horn` (l. 131, 171) jouée sur `warnings.lowRpmHorn` ; pas de son de survitesse ni de
  « weightless ».
- `simulator.js` `updateHeli` (l. 1545) : `slap` (claquement) = descente + anneau + facteur de charge > 1,2 ; `horn`.
- `HudState.heliCockpitState` (l. 110-119) : régime, commandes, pas, conicité, dérapage.
- `FlightHud.js` l. 19 : `SPEED_MARKS.r44 = { vne: 130 }` fixe (POH p. 2-9 : Vne selon altitude-pression, OAT, masse ;
  -30 kt en autorotation).
- `FlightReview.js` l. 93 : écarts relevés pour le R44 : `bank-low`, `touchdown-vs`, `stall`, `crash` ; pas de `vne` ni
  de régime rotor.
- `AlarmGate.js` l. 65-69 : `r44: null` (pas de bandeau) ; `AnomalyThresholds.js` l. 37, 40 : vitesse 120 m/s et 8 g
  impossibles pour le R44 (diagnostic).
- `manuel.html` l. 200-206 (section R44 : dangers, autorotation « ~1 600 à 2 000 ft/min », mast bumping, anneaux) et
  l. 274 (limites : rotor ~134 % en autorotation, lacet tardif) ; `index.html` l. 211-217 (aide clavier R44).

## 5. Commandes, tablette, périphériques

- Clavier (`PilotKeys.js` l. 40-67) : T embrayage, G régulateur, Maj+G alternateur, X / Maj+X clé, Maj+T MASTER BATT,
  mixture ; Y / U poignée (`heliTick`, `GRIP_RATE` 0,35/s, `simulator.js` l. 1537) ; B frein rotor ; Espace / Ctrl
  collectif.
- Tablette (`TabletRegistry.js` l. 103-116) : page R44 : interrupteurs, clé, mixture, disjoncteur CLUTCH, poignée,
  régimes moteur / rotor, feux. Rien sur la masse, la Vne du jour ou l'autorotation.
- Périphériques (`GamepadMapping.js` l. 15-28) : profondeur et ailerons = cyclique, `collective` (axe, R44), `grip`
  (axe, R44), `brake` (frein rotor). Pas de bouton GOVERNOR.
- Tactile (`TouchUi.js` l. 28-40) : aide du R44, pas de volets.

## 6. Masse et centrage

`js/WeightBalance.js` : **Cessna seulement** (POH 172P ; `FlightModel.mass` et `cgOffset`). Le R44 vole à 930 kg et au
centrage fixe de `R44_HELI.cg`, quels que soient les occupants et le carburant ; aucune page R44 dans la fenêtre « Masse
et centrage ». `F15` : `model.mass = F15.emptyMass + jetSystems.fuelKg` (`jetTick`, `simulator.js` l. 1570) : modèle à
reprendre pour le R44.

## 7. Leçons et initiation

- `js/Initiation.js` (tour de piste niveaux 1 et 2, nuit, pilote automatique) et le registre `js/lessons/index.js`
  (décrochages, virages45, panne-decollage, panne-campagne, vor, ils, vent-travers, vrille, pannes) : **toutes sur le
  Cessna**. `js/sim/Lessons.js` l. 181 : `S.setAircraftType('c172')` en dur au lancement d'une leçon ;
  `startLessonSetup` (l. 40-100) place un avion (volets, trim, `throttle` = gaz) ; `InstructorPilot.js` ne sait piloter
  qu'un avion (profondeur, ailerons, gaz, trim).
- Outils utiles à une leçon R44 : `tools.fail('engine')` / `repair` (Failures `r44.engine` du lot 11, reposée après R),
  `FailureProcedures.r44.engine` (POH p. 3-1 à 3-3), `LessonGrade.js` (critères sourcés), banc Node des leçons
  `tests/helpers/systems-bench.js` (Cessna seulement).
- e2e : `tests/e2e/lecon-appareil.spec.js` exige qu'une leçon se fasse sur le Cessna même si le F-15 se charge : la
  leçon R44 devra garder cette règle pour les leçons du Cessna.

## 8. Tests existants qui touchent le R44

- `tests/heli-model.test.js` : posé, régulateur de test, décollage, départ en vol, autorotation (rotor > 60 %), route
  après redémarrage, interface, remise au sol.
- `tests/r44-systems.test.js` : `coldAndDark`.
- `tests/failures-r44.test.js` : empreinte au bit près du vol sans panne (`BEFORE`
  `f9e23dee…f184`, relevée sur ea61af4 ; `heliFingerprint`, `tests/helpers/aircraft-fingerprint.js` l. 91-121 : 80 s
  à 300 m, 60 kt, turbulence, régulateur coupé à 30 s, moteur coupé à 50 s) ; panne moteur (LOW RPM < 2 s, lacet > 5°
  en 6 s), autorotation MESURÉE (rotor > 85 %, plage 97-108 % écrite dans la sortie, pas exigée), régulateur,
  embrayage, hydraulique, alternateur, huile.
- e2e : `vol.spec.js` (R44 décolle sur chaque carte), `alarmes.spec.js` (aucun bandeau R44), `pannes.spec.js`,
  `parcours.spec.js`, `images-vol.spec.js`, `parcours-iphone.spec.js` (budget mémoire).

## 9. Points de la consigne : ce qui existe

| Point | Existe | Où | Constantes |
|---|---|---|---|
| Plafond HIGE / HOGE | non vérifié ; physique présente (effet de sol, puissance) mais moteur sans perte d'altitude | `HeliModel` l. 278, `R44Systems.drive` | `ige` ≤ 0,28 ; `Q_MAX` 700 |
| Vne selon altitude et masse | non (130 fixe au HUD, rien au modèle) | `FlightHud` l. 19 | `vne` 130 kt |
| Autorotation : régime | oui, trop haut collectif en bas | `collectiveMin` | -0,5° |
| Autorotation : vitesse, taux, finesse | mesurés au lot 11 | `failures-r44.test.js` | — |
| Arrondi | possible, non réglé | `rotorInertia`, `crashSink` | 620 kg·m², 3,6 m/s |
| Consommation | forme non sourcée | `R44Systems.fuelFlow` | 3 + 17 × charge gal/h |
| Masse et centrage | non | — | 930 kg fixes |
| Faible facteur de charge | règle de crash qui ne se déclenche pas | `_checkHazards` l. 554 | 0,25 g, 0,6 s, 0,6 rad/s |
| Roulis dynamique | angle fixe | `crashBank` | 32° |
| Anneau tourbillonnaire | oui, sans aggravation par le collectif | l. 292-297, 355 | 0,3-0,7 vh, 6-12 m/s, -30 % |
| Alarme régime bas | oui (voyant gardé collectif en bas : écart) | `warnings` | 97 % |
| Alarme régime haut | non | — | — |
| Régulateur | oui | `R44Systems.update` l. 387-396 | 80 %, 102 % |
| Couple transmis | non (couple aérodynamique au fuselage) | `HeliModel` l. 342 | — |
| Leçon « Autorotation » | non (leçons Cessna seulement) | `js/sim/Lessons.js` l. 181 | — |
