---
paths:
  - "js/FlightModel.js"
  - "js/RigidBodyModel.js"
  - "js/HeliModel.js"
  - "js/PlaneControls.js"
  - "js/InputRamp.js"
  - "js/Atmosphere.js"
  - "js/Propulsion.js"
  - "js/Cessna172.js"
  - "js/F15*.js"
  - "js/data/**"
  - "js/Random.js"
  - "js/Systems.js"
  - "js/JetSystems.js"
  - "js/R44*.js"
  - "js/CarbIcing.js"
  - "js/Damage.js"
  - "js/Shield.js"
  - "js/Weapon*.js"
  - "js/C172Model.js"
  - "js/Cockpit.js"
  - "js/Panel172.js"
  - "js/InstrumentArt.js"
  - "js/PanelControls.js"
  - "js/Controls3D.js"
  - "js/ControlSurfaces.js"
  - "js/AircraftLights.js"
  - "js/LightFlare.js"
  - "js/Liveries.js"
  - "js/FGAnimator.js"
  - "js/Utils3d.js"
  - "js/Obj*.js"
  - "js/MergeStatic.js"
  - "js/Normals.js"
  - "js/AudioUnlock.js"
  - "js/AudioTarget.js"
  - "js/*Sound*.js"
  - "js/*Warning*.js"
  - "js/AlarmGate.js"
  - "js/Failure*.js"
  - "js/PitotStatic.js"
  - "js/Gyros.js"
  - "js/InstrumentReadings.js"
  - "asset/**"
---

# Carte : appareils, modèles de vol, systèmes, armes, modèles 3D, cabines, sons, alarmes

(Déplacé tel quel de CLAUDE.md le 05/12/2026 ; chargé automatiquement quand un fichier de cette partie est lu ou modifié.)
- `FlightModel.js` : modèle de vol des avions (portance par demi-aile, traînée, poussée, effet de sol, décrochage,
  roulage, toucher, obstacles, dégâts) ; commandes et événements `liftoff` / `touchdown` / `crash`. `random` : tirage
  remplaçable (rafales, aile qui tombe). Propriétés de l'instance : `mass`, `cgOffset`, `mixture`, `temperatureOffset`
  (l'objet des caractéristiques n'est jamais modifié) ; vitesses `airspeed` (TAS), `calibratedSpeed` (CAS),
  `indicatedSpeed` (IAS), `mach`, régime `rpm`. `data/C172pSpeeds.js` : repères du badin et vitesses limites du 172P (VNE 158, VNO 127, VA 99, VFE 110 / 85), seule source des badins (tableau, HUD) et du débriefing. `Cessna172.js`, `F15.js` : caractéristiques (le Cessna : blocs `engine`,
  `propeller`, `airspeedCalibration` du POH 172P). `Atmosphere.js` : atmosphère type OACI avec écart de température, et
  conversions TAS / CAS / IAS. `Propulsion.js` : moteur à pistons (puissance selon régime, densité, mixture) et hélice à
  pas fixe (Ct, Cp selon le paramètre d'avancement J), régime par équilibre des couples, moulinet moteur coupé.
  `RigidBodyModel.js` : modèle « réaliste » du Cessna (hérite de FlightModel, même interface) : corps rigide à 6 axes par
  forces et moments, train ressort-amortisseur, décrochage et vrille (décrochage : constantes `STALL`, part décollée de
  chaque demi-aile à hystérésis `separation`, avertisseur `stallWarning` / `warningAlpha`, vibrations `buffet` de 0 à 1,
  sans aile qui tombe au hasard ; US-156, sources de `docs/recherches/US-162-sources-vrille.md` : lacet des ailerons nul
  aile décrochée `STALL.aileronYawStalled`, dièdre de l'aile décrochée ×1 `ClbStall`, autorotation ClrStall du c172p
  gardée, la vrille d'un tour du POH l'exige) ; données sous GPL-2.0 dans `data/C172pAero.js` (UIUC,
  JSBSim c172p). Choisi par le réglage « Modèle de vol (Cessna) » (`flightModel`, réaliste par défaut depuis le 21/11/2026, simplifié au choix), au départ
  (`syncPlaneModel` dans simulator.js), jamais sur la carte Mer. `InputRamp.js` : montée progressive des commandes
  clavier et tactiles du modèle réaliste (réglage `controlRamp`, « Vive » par défaut ; palonnier automatique : aide `autoRudder`). `HeliModel.js` : hélicoptère R44
  (élément de pale, patins), même interface ; lot 14 (R44 confronté à son manuel, `docs/lot-14-r44.md`) : masse, centre de
  gravité et inertie de l'instance (`setLoad`, écarts au chargement par défaut de 930 kg), couple transmis par le mât au
  fuselage (`shaftTorque`), décrochage du rotor par la charge des pales avec plancher 80 % + 1 %/1 000 ft, décrochage de la
  pale reculante, écart disque / mât (butée du balancier, `mastContact`, mast bumping rotor déchargé), anneau
  tourbillonnaire, roulis dynamique par la géométrie des patins ; US-153 : pales dans la poutre de queue (battement vers le bas ≥ 15° sous 80 %, flexion de la pale décrochée « non relue », `tailboomCut`, événement `tailboom`, vol jusqu'au sol puis crash, bout de la poutre détaché et qui tombe : `R44Tailboom.js`, coupe du maillage en JavaScript, GLB inchangé ; `docs/recherches/US-153-pales-poutre.md`). `PlaneControls.js` : clavier, tactile et axes des périphériques
  (`setAxisInput`, sans montée progressive) -> commandes du modèle, valeurs des instruments ; tout au pas fixe de 1/120 s
  (`update(delta)` rend le nombre de pas ; affichage interpolé entre les deux derniers pas, `interpolate`, activé par simulator.js : mouvement régulier à toute cadence d'images, état du calcul remis en place avant les pas, ce que le jeu écrit entre deux images gardé axe par axe ; `physicsScope(fn)` : contrôles d'une image sur l'état du calcul (collisions, eau, porte-avions : `physicsChecks` ; état réseau : `sendNetworkState` ; l'enregistreur échantillonne dans `afterTick`) ; crochets `beforeTick` : vent, masse d'air, état de l'ILS, poignée et frein rotor du R44, pilote automatique et moniteur ;
  `afterTick` : systèmes, poussée et masse du F-15, charge, enregistrement, leçon (`Initiation.tick`, un pas sur 4 ; `Initiation.update` par image : cibles, balises, cadres)), d'où la même trajectoire à toute cadence d'images
  (`tests/frame-rate.test.js`). `Random.js` : tirage à graine (mulberry32).
- Systèmes : `Systems.js` (C172 : électricité, moteur, carburant par gravité et amorceur PRIMER, pas de pompe électrique, dépression, feux ; réchauffe et givrage du carburateur,
  `CarbIcing.js` pur : abaque CAA SSL 14, chute de régime du POH), `JetSystems.js` (F-15 : JFS,
  réacteurs, postcombustion), `R44Systems.js` (R44 : embrayage, régulateur ; lot 14 : puissance selon la pression d'admission et la température,
  calée sur la plaque p. 2-9, régulateur PI 101-102 %, poignée tournée au plus de 1/8 de course par seconde (US-152, ATSB AO-2018-006), alarmes LOW RPM / survitesse / FULL THROTTLE / LOW FUEL, débit selon
  la puissance).
- R44, limites et chargement (lot 14) : `R44Limits.js` (pur : Vne du jour, plaque POH p. 2-9, -10 KIAS au-delà de
  2 200 lb, -30 KIAS moteur coupé, `null` = vol interdit ; lue par `heliSpeedLimits` de simulator.js pour le HUD, le
  carnet, la leçon et la tablette), `R44WeightBalance.js` (pur : bras p. 6-4, limites p. 2-3, enveloppe p. 2-4,
  `modelLoad` : écarts donnés à `HeliModel.setLoad`), `R44WeightBalancePage.js` (page R44 de la fenêtre « Masse et
  centrage », statut rouge hors limites). Banc de performances : `tests/helpers/r44-perf.js` (stationnaire, plafonds par
  bilan de puissance, palier, autorotation, arrondi `flare` / `FLARE_POH`, faible G, anneau…), `tests/perf-r44.test.js`
  (contre le POH R44 II, chaque valeur avec sa page ; à relancer en entier à chaque changement du modèle du R44, tolérances
  jamais desserrées) ; mesures : `node tools/mesure-r44.mjs [partie]`, `node tools/arrondi-r44.mjs`. Empreinte du R44
  (`tests/failures-r44.test.js`) : changée seulement selon la procédure du § 2 de `docs/lot-14-r44.md`, raison dans le commit.
- Pannes programmables (lot 11, 10/12/2026 ; plan, décisions et « non relu » : `docs/lot-11-pannes.md`, sources :
  `docs/lot-11-sources.md`) : `Failures.js` (pur : catalogue par appareil, armée / active / remise en état, déclencheurs
  temps, altitude, vitesse, aléatoire ; événements `onEvent` ; avancé au pas de la physique dans `systemsTick` ; les
  systèmes lisent `failures?.failed(id)`, null = aucun calcul changé ; `lessonEngineFailure` : pannes de leçon
  reposées après R), `PitotStatic.js` (Pitot et statique bouchés, prise de secours), `Gyros.js` (toupies de l'horizon
  et du conservateur de cap à dépression), `InstrumentReadings.js` (UN SEUL filtre entre valeurs vraies et lecteurs :
  cabine, HUD, KAP 140, carnet ; `lessonReadings` pour les leçons ; PITOT HT 30 s dégivre), `FailureProcedures.js`
  (procédures abrégées sourcées), `FailureReactions.js` (premier geste relevé et son délai, sans note). Pannes dans
  `Systems.js`, `JetSystems.js`, `R44Systems.js`, volets bloqués / dissymétriques (`Systems.js` `flapJammedSide`, braquage par demi-aile `flapsSide` de `FlightModel.js` et
  `RigidBodyModel.js`). Non modélisé :
  F-15 piloté aux moteurs et lacet dissymétrique, volets 3D au braquage moyen (récits US-033.8 et US-044 du backlog) ; écarts R44 : récits US-129 et US-144.
- `Damage.js`, `Shield.js`, `Weapons.js`,
  `WeaponHud.js` (calque d'écran des armes en vue extérieure ; en cabine du F-15, symboles des armes et état de l'arme choisie dessinés sur le verre du HUD par F15Cockpit, `hudSymbols` ; ligne d'aide masquable par F1, masquée après 5 vols : `WeaponHelp.js`, localStorage `esme-aide-armes`), `F15Stores.js`, `F15Warnings.js` : combat (F-15, multijoueur).
- Modèles 3D et cabines : `C172Model.js`, `Cockpit.js`, `Panel172.js`, `InstrumentArt.js`, `PanelControls.js`,
  `Controls3D.js`, `ControlSurfaces.js`, `AircraftLights.js`, `LightFlare.js`, `Liveries.js` (Cessna) ; `F15Model.js`,
  `F15Cockpit.js`, `F15Displays.js` (F-15 ; écrans redessinés et renvoyés seulement si leur clé de contenu change,
  HUD sans courant effacé une fois : `tests/f15-ecrans.test.js`) ; `R44Model.js`, `FGAnimator.js` (R44, animations FlightGear ;
  voyant FULL THROTTLE sur le premier voyant générique `m32__lampon`, badin de la texture : arc jaune 110-130 et hachures
  rouges à 100 du POH p. 2-7 dessinés dans le GLB par `tools/badin-r44.mjs`, US-040, D40 ; `tests/badin-r44.test.js` ;
  aiguille : pivot à 3,8 px du centre du cadran imprimé, `PIVOT` et `vitesseLue` de l'outil, récit US-133).
  `Utils3d.js` (OBJ lus dans un worker : `ObjWorker.js`, `ObjData.js`), `MergeStatic.js`, `CanvasMemory.js`, `Normals.js` (normales nulles réparées au chargement des modèles : sinon points NaN) : chargement
  et optimisations.
- Sons : `AudioUnlock.js` (contexte audio unique), `AudioTarget.js` (pur : setTargetAtTime / setValueAtTime envoyés seulement si la cible change, comparaison exacte, `forgetTarget` après toute autre automatisation du paramètre ; sons du F-15 et du R44 muets hors de leur appareil : appel muet identique au précédent sauté), `EngineSound.js`, `JetSound.js`, `R44Sound.js`, `SoundEffects.js`, `FlapMotion.js` (pur : mouvement des volets vu par les sons, jugé sur les images qui ont fait un pas de physique),
  `StallWarning.js` (avertisseur continu du 172 et bruit du buffet, synthétisés), `BankAngleWarning.js`, `TerrainWarning.js`. `AlarmGate.js` (pur : bandeaux DÉCROCHAGE, BANK ANGLE, SINK RATE / PULL UP et alarmes de vol du F-15 seulement en vol, jamais au sol, aux menus ni en rejeu ; hystérésis 0,3 s / 1 s ; `STALL_ALARMS` : seuil et vitesse minimale par appareil, bandeau du Cessna, tonalité d'incidence du F-15, rien sur le R44).
