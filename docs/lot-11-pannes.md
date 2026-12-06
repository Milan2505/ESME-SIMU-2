# Lot 11 : pannes programmables et poste instructeur

Compte rendu et plan du chantier `chantier/lot-11-pannes` (consigne : `docs/consignes/02-programme-des-lots.md`,
« Règles communes à tous les lots » et « Lot 11 »). Carte du code : `docs/lot-11-carte.md` (lignes du commit c3c1d96 :
les noms de fonctions font foi). Sources de chaque panne, avec pages et degré de lecture : `docs/lot-11-sources.md`.

Règles pour toutes les étapes (rappel) :
- une étape = un agent seul, un commit ou quelques-uns, au format `type(zone): résumé`, ligne vide, détail (ce qui
  change, pourquoi, tests qui le couvrent), fin `Co-Authored-By: …` ; `npm run check` vert avant chaque commit ;
- jamais `git merge`, `push`, `npm run fusion`, `check:full`, `tools/version.sh` (le chef de séance s'en charge) ;
- jamais une tolérance assouplie ; `tests/perf-c172.test.js`, `tests/flight-regression.test.js` (et leurs variantes
  `-realiste`) verts à chaque commit ; aucune panne active par défaut : sans panne, aucun calcul ne change ;
- toute valeur de simulation citée dans le code avec sa source (figure, page) et son degré de lecture (« relu »,
  « OCR ManualsLib, scan non relu », « non relu ») ; toute valeur « non relu » ajoutée à la section « Non relu » ci-dessous ;
- ne pas toucher `js/F15Model.js` ni les fichiers des nuages (`VolumetricClouds*`, `Cloud*`) ;
- à la fin de l'étape : cocher la section « État », y écrire les notes de reprise (ce qui est fait, ce qui reste, pièges).

## Plan de réalisation

Vue d'ensemble des modules nouveaux (tous purs, sans three.js ni DOM, testés au banc Node, sauf la fenêtre et son
branchement) :

| Module | Étape | Rôle |
|---|---|---|
| `js/Failures.js` | 1 | catalogue des pannes par appareil, état (armée, active, réparée), déclencheurs, événements, pannes actives à l'instant t (rejeu) |
| `js/PitotStatic.js` | 1 | pressions totale et statique vues par les instruments (prises bouchées, prise de secours) -> IAS, altimètre, vario lus |
| `js/Gyros.js` | 1 | toupies de l'horizon et du conservateur : vitesse de rotation, ralentissement sans dépression, dérive |
| `js/InstrumentReadings.js` | 1 | filtre unique entre les valeurs vraies et tous les lecteurs (cabine, HUD, KAP 140, leçon, carnet) ; instrument bloqué |
| `js/FailureProcedures.js` | 3 | procédures d'urgence affichables (texte court fr / en, source et page) |
| `js/FailureReactions.js` | 3 | gestes attendus du pilote par panne, relevés sur l'état des systèmes et des commandes ; délai de réaction |
| `js/FailuresWindow.js` | 3 | fenêtre « Pannes » (classe autonome sur le modèle de `DevicesWindow.js`) |
| `js/sim/FailuresUi.js` | 3 | branchement de la fenêtre, de la tablette, des fonctions des périphériques (`installFailuresUi(S)`) |
| `js/lessons/pannes.js` | 4 | leçon « Pannes » (dépression, alternateur, Pitot) |

### Étape 1. Noyau des pannes et Cessna 172P

But : toutes les pannes du C172 existent et agissent, déclenchables par code (pas encore d'interface), testées au banc
Node contre leur source. Commits suggérés : (a) `Failures.js` + tests des déclencheurs ; (b) électricité (alternateur,
batterie, 28 V) ; (c) dépression et gyros ; (d) moteur (magnétos, totale, partielle, huile, givrage forcé) et
remplacement de la panne moteur des leçons ; (e) Pitot-statique et filtre des instruments ; (f) volets ; (g) radios et
transpondeur.

**Fichiers touchés** : nouveaux `js/Failures.js`, `js/PitotStatic.js`, `js/Gyros.js`, `js/InstrumentReadings.js` ;
modifiés `js/Systems.js`, `js/CarbIcing.js`, `js/Atmosphere.js` (ajout seul), `js/Cockpit.js` (gyros, aiguilles SUCTION
et huile, ampèremètre), `js/Avionics.js` (`powered`), `js/ATC.js` (réponse du transpondeur), `js/FlightModel.js` et
`js/RigidBodyModel.js` (`flapSplit`), `js/sim/HudState.js` (lectures filtrées), `simulator.js` (création et pas des
pannes dans `systemsTick`, champ `failures` de `AIRCRAFT_LOOP`, `autopilotSensors`, panne moteur des leçons, dépendances
de l'initiation), `js/sim/Lessons.js` (fin de leçon : `repairAll`), `js/sim/Logbook.js` (`flightSample` : `ias` / `alt`
lus), `js/Initiation.js` (`_context` : lectures, `c.failures` ; outils `fail` / `repair` / `failed`, `failEngine` gardé
comme raccourci), `js/sim/TestApi.js` (`engineFailed` lu dans le module). Tests nouveaux et étendus (ci-dessous).

**Interfaces** :

```js
// js/Failures.js (pur)
export const CATALOG = [                       // une entrée par panne ; 'aircraft' : appareils qui la proposent
  // { id, aircraft: ['c172'], group: 'electricite' | 'vide' | 'moteur' | 'instruments' | 'volets' | 'radio' | …,
  //   label: { fr, en }, params: { side?: ['gauche','droite'], level?: [...], instrument?: [...], cause?: [...] },
  //   source: '…' }
];
export function catalogFor(aircraft) → Array<entry>
export class Failures {
  constructor({ aircraft, random = Math.random })      // random : seededRandom(graine) de Random.js en mode test et au banc
  arm(id, trigger = { kind: 'now' }, params = {}) → bool // panne inconnue pour l'appareil : false
  //   trigger : { kind: 'now' } | { kind: 'delay', seconds } | { kind: 'altitude', feet, direction: 'above'|'below' }
  //           | { kind: 'speed', knots, direction: 'above'|'below' } | { kind: 'random', meanMinutes }
  //   id 'random' (aléatoire parmi une liste) : params.pool = [ids] (vide : tout le catalogue de l'appareil)
  disarm(id)                                   // retire un déclencheur pas encore parti
  trigger(id, params = {}, cause = 'instructeur') // panne active tout de suite
  repair(id) ; repairAll()                     // remise en état (événement 'fin')
  failed(id) → bool ; params(id) → object | null ; since(id) → s
  get active() → [{ id, params, since, cause }] ; get armed() → [{ id, trigger, params }]
  tick(dt, truth) → Array<{ t, id, action: 'debut'|'fin', cause, params }>
  //   truth : { time (s, horloge du vol), heightFt (au-dessus du terrain de départ), iasKt (IAS vraie), onGround }
  //   les événements sont aussi rendus par onEvent(fn) (carnet, messages, leçon)
}
export function activeAt(events, t) → Map<id, params>   // rejeu : pannes actives à l'instant t d'après les événements
```

Branchement : une instance par vol, créée au départ (`AIRCRAFT_LOOP[type].failures` donne la liste du catalogue),
avancée dans `systemsTick` **avant** `systems.update`, au pas de 1/120 s ; `systems.failures = failures` (Systems,
JetSystems, R44Systems lisent `this.failures?.failed(id)` : `null` au banc = aucune panne). Tirage du délai aléatoire
**une fois à l'armement** (loi exponentielle de moyenne `meanMinutes` : `t = −m·ln(1−u)`), pas à chaque pas : même
résultat à toute cadence, rejouable.

**Effets C172, chiffrés** (détail et pages : `docs/lot-11-sources.md`) :

| Panne (id) | Effet | Source |
|---|---|---|
| `alternator` | `Systems.alternatorOn` faux ; ampèremètre en décharge, puis voyant VOLTS ; la batterie alimente tout et se vide selon la charge | POH p. 3-9, 3-17/3-18 (OCR) ; IFH p. 11-6 ; AFH p. 18-13 (relu) |
| (réseau 28 V) | `volts` : ~28,5 V alternateur en charge, 24 V nominal sur batterie descendant vers ~20 V vide (forme de la courbe non relue) | POH p. 7-24 (OCR) |
| (autonomie) | `BATTERY_LIFE` remplacé par une autonomie selon la charge : **10 à 15 min tout allumé** (phares, Pitot, avionique), **30 à 45 min délesté** | AFH p. 18-13, IFH p. 11-6 (relu ; ordres de grandeur, capacité du 172P non relue) |
| `battery` | batterie à zéro, plus de recharge ; le réseau tient tant que l'alternateur débite ; plus de démarrage | décision (POH muet) |
| `vacuum` | `Systems.vacuum` faux ; jauge SUCTION de 4,5-5,4 inHg vers 0 ; toupies qui ralentissent (`Gyros.js`) : horizon et conservateur justes quelques dizaines de secondes, puis dérive croissante (horizon qui penche, cap qui tourne) ; coordonnateur de virage (électrique) intact | POH p. 2-6, 7-36 (OCR) ; IFH p. 11-7, PHAK p. 8-21 (relu, sans chiffre : constantes non relues) |
| `magneto` (`side`) | clé sur BOTH : comme une seule magnéto (chute de régime **> 0 et ≤ 125 tr/min** à 1 700 tr/min) + rugosité légère ; clé sur la magnéto en panne : plus d'allumage, arrêt | POH p. 4-7, 4-13, 3-16 (OCR) ; arrêt : décision |
| `engine` | `_stop('panne')`, démarreur sans effet ; reprend la panne des leçons (`lessons.lessonEngineFailed` supprimé) | POH p. 3-4 (OCR) |
| `enginePartial` (`level`) | facteur sur `Systems.power` (paliers 0,75 et 0,5) et `roughness` (0,3 et 0,6), ratés : modulation de la puissance | paliers non relus (POH p. 3-16 : description seule) |
| `oilPressure` | nouvel état `oilPsi` (25 psi ralenti, 60-90 psi en croisière, arc du POH) qui tombe vers 0 ; voyant OIL ; température d'huile qui monte ; moteur qui serre après un délai, plus court à forte puissance | POH fig. 2-3 p. 2-6, p. 3-16/3-17 (OCR) ; délai et montée de température non relus |
| `pitot` | pression totale piégée (entrée et purge bouchées) : IAS = `casFromImpact(P_tot_piégée − P_stat)` : monte en montée, baisse en descente, fixe en palier ; cause glace : PITOT HT la dégage après un délai ; cause insectes (`params.cause`) : rien ne la dégage | PHAK p. 8-10/8-11, IFH p. 5-3 (relu) ; délai de dégivrage non relu |
| `static` | pression statique piégée : altimètre figé, vario vers 0 (son retard), IAS trop basse au-dessus du blocage, trop haute en dessous ; prise de secours (`switches.altStatic`) : statique de cabine, IAS d'après la table du POH fig. 5-1 feuille 2 (chauffage et aérations fermés), altimètre un peu plus haut | PHAK p. 8-11, IFH p. 5-3, AFH p. 18-14 (relu) ; POH p. 3-8, fig. 5-1 f. 2 p. 5-9 (OCR) ; écart de l'altimètre non relu |
| `flapsJam` | `flapsPowered` forcé à faux : volets figés où ils sont | AFH p. 18-10/18-11 (relu) |
| `flapsSplit` (`side`) | un volet figé à sa position, l'autre suit le levier ; `model.flapSplit` = écart ; roulis vers l'aile qui a le moins de volet, lacet vers le volet sorti | AFH p. 18-11 (relu, sens) ; moments d'après les coefficients de volet de `data/C172pAero.js` par demi-aile (bras de levier : non relu) |
| `com1`, `com2` | `Avionics.powered(systems).navcom1/2` faux : écran éteint, ATC « radio éteinte » ; micro sur COM 2 rétablit | IFH p. 11-8 (relu, procédure) |
| `transponder` | `powered().xpdr` faux : lampe REPLY éteinte ; `ATC.setTransponderReply(false)` : le contrôleur le signale une fois en zone | décision (voir « Décisions ») |
| `carbIce` | `CarbIce.update({ …, forced: true })` : glace qui croît au taux de la zone la plus sévère quelle que soit la météo ; la réchauffe la fond en `MELT_TIME` | `CarbIcing.js` (POH p. 3-16, 7-15 ; CAA14 p. 8) |
| `instrument` (`instrument` : `asi`, `alt`, `vsi`, `ai`, `dg`, `tach`) | aiguille figée à sa dernière valeur dans `InstrumentReadings` | IFH p. 11-7 (relu, identification) ; effet : décision |

Autres interfaces de l'étape :

```js
// js/Atmosphere.js (ajout ; tasToCas réécrit par-dessus, résultat identique)
casFromImpact(impactPa) → m/s            // pression d'impact ≤ 0 -> 0 (jamais NaN)
impactPressure(tas, altitude, deltaT) → Pa
// js/PitotStatic.js
export class PitotStatic {
  update(dt, { tas, altitude, qnh, deltaT, setting, flaps, failures, switches }) → { casMs, iasKt, altimeterFt, vsFpm }
}
// js/Gyros.js
export class Gyros { update(dt, { vacuum, roll, pitch, heading, random }) → { roll, pitch, heading, spin } }
// js/InstrumentReadings.js
export class InstrumentReadings { update(dt, truth, { failures, systems, calibration }) → readings ; get readings }
//   readings : { iasKt, altimeterFt, vsFpm, attitude: { roll, pitch }, dgHeading, rpm, suctionInHg, oilPsi, volts }
// js/Systems.js : getters nouveaux suctionInHg, oilPsi, oilTempF, amps ; failures (référence, null par défaut)
// js/FlightModel.js, js/RigidBodyModel.js : flapSplit (0 -> 1, signé : + = volet droit plus sorti), 0 par défaut
// js/ATC.js : setTransponderReply(on)
```

`model.indicatedSpeed` reste la vitesse vraie de l'anémomètre (physique, rotation automatique, tests de performances) ;
seuls les lecteurs passent par `InstrumentReadings` : `HudState.cockpitState` / `updateHud` / `altimeterIndicated`,
`autopilotSensors`, `Initiation._context` (`c.ias` et `c.altimeterFt` lus, `c.trueIas` ajouté pour les critères
mesurés sur la réalité), `Logbook.flightSample` (`ias`, `alt` = lus ; `tas` déjà là).

**Tests** (Node, `npm test`) :
- `tests/failures.test.js` : catalogue par appareil (id inconnu refusé) ; `now`, `delay` (instant exact au pas près),
  `altitude` et `speed` dans les deux sens ; `random` : même graine -> même instant, moyenne de 1 000 tirages à ±10 % de
  `meanMinutes` ; `repair` / `repairAll` ; événements `debut` / `fin` ; `activeAt` sur une suite d'événements ; même
  instant de déclenchement à 120, 60 et 30 Hz d'appel de `tick` (pas variables).
- `tests/failures-c172.test.js` (Systems réel au pas, comme `tests/primer.test.js`) : alternateur (voyant VOLTS,
  ampèremètre négatif, tension 28 -> 24 V, autonomie dans les bornes AFH / IFH tout allumé et délesté, procédure du POH
  p. 3-9 sans effet tant que la panne dure) ; batterie ; dépression (SUCTION 0, VAC allumés, `vacuum` faux) ; magnéto
  (chute sur BOTH dans ]0 ; 125] tr/min à 1 700 tr/min par `Propulsion`, arrêt clé sur le côté en panne, rien clé sur
  l'autre) ; moteur total (arrêt, démarreur sans effet, remise en état -> redémarrage possible) ; partielle (régime
  d'équilibre plus bas, `roughness` > 0) ; huile (psi dans l'arc du POH sans panne, 0 en panne, voyant, arrêt après le
  délai) ; givrage forcé ; volets bloqués ; radios et transpondeur (`Avionics.powered`).
- `tests/pitot-static.test.js` : sans panne, IAS lue = `model.indicatedSpeed` à 0,1 kt près, altimètre =
  `altimeterReading` ; Pitot bouché : montée de 1 000 ft à TAS constante -> IAS qui **monte** du calcul de pression,
  palier -> fixe, descente -> baisse ; statique bouchée : altimètre figé, vario -> 0, IAS trop basse au-dessus du
  blocage, trop haute en dessous (PHAK p. 8-11) ; prise de secours : IAS = table du POH ±1 kt ; pression d'impact
  négative -> 0, jamais NaN.
- `tests/atmosphere.test.js` (ajout) : `casFromImpact(impactPressure(tas, h)) = tasToCas(tas, h)` à 1e-9 près.
- `tests/gyros.test.js` : dépression bonne -> attitude vraie ; panne -> écart < 1° les premières secondes, croissant
  ensuite ; même suite avec la même graine.
- `tests/instrument-readings.test.js` : sans panne, lectures = valeurs d'aujourd'hui (cabine, HUD, KAP 140, carnet) ;
  instrument bloqué : valeur figée, valeur vraie libre ; remise en état : l'aiguille repart.
- `tests/carb-icing.test.js` (ajout) : `forced` hors abaque -> glace croissante ; réchauffe -> fond en `MELT_TIME`.
- `tests/flaps-split.test.js` (deux modèles) : `flapSplit = 0` -> trajectoire identique au bit près à celle d'avant ;
  volet droit seul sorti -> roulis à gauche (aile au moins de volet), compensable aux ailerons à 70 KIAS.
- `tests/atc-*.test.js` (ajout) : transpondeur sans réponse -> message une fois.
- Inchangés et verts : `lessons-panne.test.js` (panne moteur des leçons par le module), `instruments.test.js`,
  `autopilot.test.js`, `perf-c172.test.js`, `flight-regression*.test.js`, `frame-rate.test.js`, `interpolation.test.js`.

**Risques** :
- Modèle de vol (`FlightModel.js`, `RigidBodyModel.js` pour `flapSplit`) : `perf-c172` et `flight-regression` verts à
  chaque commit ; `npm run test:initiation` à signaler au chef de séance (fichiers de la liste du CLAUDE.md : aussi
  `Initiation.js`, `ATC.js`). Rien ne change sans panne : le vérifier par un test « trajectoire identique ».
- 28 V : `Panel172` (Davtron), `InstrumentArt` et tout test qui lit `volts` ; seuil du voyant LOW VOLTAGE.
- `Cockpit.js` est une cabine : check:full obligatoire en fin de lot (chef de séance) ; pas de texture nouvelle.
- Diagnostic continu : aucune lecture NaN (pressions gelées à basse vitesse) ; un arrêt moteur voulu n'est pas une
  anomalie.
- Multijoueur : rien de nouveau envoyé ; `t` (gaz × `power`), `r`, `l` montrent déjà les conséquences.
- Leçons du lot 6 : `failEngine` passe par le module ; `e2e/lecon-panne-*.spec.js` à garder verts (chef de séance).

### Étape 2. F-15C et R44

But : pannes principales des deux autres appareils, dans le même module, testées au banc Node. Commits : (a) F-15 ;
(b) R44.

**Fichiers touchés** : `js/Failures.js` (catalogue), `js/JetSystems.js`, `js/F15Warnings.js`, `js/FlightModel.js`
(facteur d'autorité des gouvernes), `simulator.js` (argument `hydraulics` des entrées d'air, l. ~1479 ; **pas**
`js/F15Model.js`), `js/R44Systems.js`, éventuellement `js/HeliModel.js` (rien prévu : la roue libre et l'autorotation
existent).

**F-15** (manuel T.O. 1F-15A-1 non public : tout « non relu » sauf ce qui vient de la NASA) :

| Panne (id) | Effet | Source |
|---|---|---|
| `jetEngine` (`side`) | extinction : `JetEngine.running = false`, événement `stop` (`detail.side`) ; poussée de l'autre seul ; génératrice du côté perdu ; rallumage par le JFS (`crankEngine`) une fois la panne remise en état ou si `params.relight` | non relu |
| `generator` (`side`) | `generatorOn` du côté faux ; voyant L/R GEN OUT ; l'autre génératrice tient le réseau | non relu |
| `hydraulic` (`circuit` : `pc1`, `pc2`, `utility`, `all`) | état `hydraulics = { pc1, pc2, utility }` dans JetSystems ; voyant HYD (MASTER CAUTION, voix existante) ; entrées d'air en position haute de secours si toute pression perdue ; autorité des gouvernes : 1 avec un circuit de commande (PC-1 ou PC-2), 0,6 avec UTILITY seul, 0 sans rien (pilotage aux moteurs) | TM4590 p. 4 du PDF, TM4320 p. 3-4 (relu) ; architecture PC-1 / PC-2 / UTILITY et facteurs : non relu |

`FlightModel` : `controlAuthority = 1` par défaut, multiplié à `damage.control` (l. ~507) ; 1 -> aucun calcul changé.
Feu réacteur : pas dans le catalogue (décision : aucune procédure relue ; le combat montre déjà le feu).

**R44 II** (POH R44 II, relu) :

| Panne (id) | Effet | Source |
|---|---|---|
| `engine` | `_stop()` : roue libre, rotor qui ralentit, klaxon et voyant LOW RPM sous 97 %, lacet du nez à gauche ; autorotation à 70 KIAS tient le rotor entre 97 et 108 % collectif en bas ; rallumage refusé tant que la panne dure | R44 p. 3-1, 3-2, 3-10 |
| `governor` | le régulateur pousse la poignée (forme non relue : vers la survitesse, au taux de son embrayage à friction) ; le pilote le surmonte à la poignée, le coupe (voyant GOV OFF) et finit en manuel | R44 p. 3-7, 7-6 ; forme : non relu |
| `clutch` | voyant CLUTCH allumé en permanence ; courroies détendues : capacité de l'embrayage réduite -> le rotor perd des tours pendant que le moteur en prend sous forte charge | R44 p. 3-1, 3-9 (> 10 s : tirer CLUTCH, se poser), 7-9 ; patinage : non relu |
| `alternator` | `alternatorOn` faux ; voyant ALT ; batterie seule ; compte-tours gardés par leur ligne protégée | R44 p. 3-10, 7-12 |
| `oilPressure` | voyant OIL ; moteur qui serre après un délai | R44 p. 3-8 ; délai : non relu |

**Tests** : `tests/failures-f15.test.js` (poussée d'un seul réacteur ≈ moitié à régime égal, voyants L ENG OUT et GEN,
HYD et MASTER CAUTION, autorité 1 / 0,6 / 0, entrées d'air en secours sans pression ; F-15 sans panne inchangé) ;
`tests/f15-warnings.test.js` (ajout : HYD par la panne) ; `tests/failures-r44.test.js` (moteur : LOW RPM sous 97 %,
autorotation à 70 KIAS collectif bas -> rotor dans 97-108 % ; régulateur : régime qui sort de 101-102 % sans pilote,
tenu à la poignée régulateur coupé ; embrayage : voyant, rotor < moteur en charge ; alternateur ; huile) ;
`tests/r44-systems.test.js`, `tests/heli-model.test.js` inchangés et verts.

**Risques** : `FlightModel.js` (autorité) -> perf-c172 et flight-regression ; ne pas toucher `F15Model.js` ; R44 :
le régulateur et l'embrayage sont réglés en jeu (tests existants), ne changer que sous la panne ; multijoueur : l'état
F-15 envoyé (`jet`) dit déjà le N2 : les entrées d'air des F-15 distants suivent (`RemotePlayers.js` inchangé).

### Étape 3. Interface, carnet, débriefing, rejeu

But : l'instructeur (ou le joueur) programme les pannes dans le jeu ; chaque panne est enregistrée et débriefée ; le
rejeu est fidèle. Commits : (a) procédures et réactions (purs) ; (b) fenêtre, menu, tablette, périphériques ;
(c) carnet, débriefing, rejeu ; (d) `window.__sim.failures` et test e2e.

**Fichiers touchés** : `index.html` (bouton « Pannes… » `id="pannes"` du menu Commandes, `<dialog id="pannes-dialog">`),
`css/04-fenetres.css` (règles `pannes-*`), nouveaux `js/FailureProcedures.js`, `js/FailureReactions.js`,
`js/FailuresWindow.js`, `js/sim/FailuresUi.js` (installé dans `simulator.js` à côté de `installPeripherals` ; lancer
`tools/verifier-installations.mjs`), `js/TabletRegistry.js` (tuile « PANNES… » dans SOL > AVION et en vol),
`js/sim/TouchUi.js`, `js/GamepadMapping.js` (`FUNCTIONS` : `failuresWindow`, `repairAll`, trois appareils),
`js/sim/Peripherals.js` (boutons), `js/FlightRecorder.js` (événements), `js/sim/Logbook.js` (`applySample`,
`replayFrame`), `js/Replay.js` (si `activeAt` y est mieux), `js/Debriefing.js`, `js/FlightReview.js` (relevé sans
pénalité), `js/sim/TestApi.js`, `tests/e2e/parcours-commun.js` (fenêtre ouverte dans le parcours).

**Interfaces** :

```js
// js/FailureProcedures.js
export const PROCEDURES = { alternator: { title: {fr,en}, steps: [{fr,en}], source: 'POH 172P p. 3-9 (OCR)' }, … }
export function procedureFor(aircraft, id) → entry | null   // F-15 : « procédure non publique » + conseil non relu
// js/FailureReactions.js
export class FailureReactions {
  start(id, t) ; update(t, { switches, controls, iasKt, … }) → Array<{ t, id, gesture, delay }>
}
// gestes attendus (premier geste de la procédure, relevé sur l'état) : alternator : AVIONICS OFF ou MASTER recyclé ;
// vacuum : aucun geste mécanique (relevé : rien) ; pitot : PITOT HT ON ; static : ALT STATIC ON ; carbIce : CARB HEAT ;
// engine : IAS 65 ±5 KIAS (POH p. 3-4) ; magneto : clé quittée de BOTH ; oilPressure : gaz réduits ; R44 engine :
// collectif baissé ; R44 governor : GOV OFF ; R44 clutch : disjoncteur CLUTCH tiré ; F-15 : manette du côté éteint au ralenti
// js/FailuresWindow.js
export class FailuresWindow { constructor({ dialog, failures, aircraft, lang, onChange }) ; open() ; close() ; refresh() }
// window.__sim.failures (mode test) :
//   { catalog, arm(id, trigger, params), trigger(id, params), repair(id), repairAll(), active, armed, events }
//   engineFailed : failures.failed('engine')
```

Contenu de la fenêtre : liste des pannes de l'appareil piloté (groupées), pour chacune : déclencheur (maintenant,
après N s, à N ft au-dessus / au-dessous, à N kt au-dessus / au-dessous, aléatoire avec une moyenne de N min), paramètres
(côté, palier, instrument, cause), « Armer », état (armée, active depuis…), « Remettre en état » et « Tout remettre en
état » ; bouton « Procédure » qui affiche le texte de `FailureProcedures` (aussi lisible en vol, petite fenêtre
déplaçable `Draggable.js`). Multijoueur : la fenêtre n'agit que sur son propre avion (aucune liste de joueurs, rien
d'envoyé). Leçon en cours : fenêtre grisée (la leçon pilote ses pannes).

Carnet et débriefing : `FlightRecorder.event(t, 'panne', texte, { id, action: 'debut'|'fin', cause, params })` à chaque
événement du module ; `event(t, 'reaction', texte, { id, gesture, delay })` à chaque geste attendu relevé. Débriefing :
marqueurs « Panne » sur les courbes et la carte, liste des pannes en tête (heure du vol, cause, premier geste et son
délai, remise en état). `FlightReview` : simple relevé, aucune pénalité (aucun délai de réaction sourcé). Rejeu :
`activeAt(events, t)` appliqué aux systèmes et aux lectures à chaque image du rejeu (voyants, jauges, gyros dérivés de
l'état enregistré : `ias` / `alt` enregistrés sont déjà les lectures).

**Tests** : `tests/failure-procedures.test.js` (chaque panne du catalogue a une procédure ou un « pas de procédure »
explicite, chaque procédure a une source) ; `tests/failure-reactions.test.js` (chaque geste relevé, délai juste) ;
`tests/flight-recorder.test.js`, `tests/replay.test.js` (ajouts : événements `panne` au CSV, `activeAt` au rejeu) ;
`tests/flight-review.test.js` (pas de pénalité) ; `tests/gamepads.test.js` (fonctions `failuresWindow`, `repairAll`) ;
e2e `tests/e2e/pannes.spec.js` : par les vrais boutons, Commandes > Pannes, alternateur « maintenant » en vol -> voyant
et tension (`__sim.state`), pitot « à 500 ft au-dessus » au décollage -> IAS lue qui monte en montée, procédure affichée,
remise en état, fin du vol, Mes vols : pannes et réactions au débriefing, rejeu : pannes actives aux bons instants ;
multijoueur à deux par `relais-local.js` : la panne de l'un ne change rien chez l'autre (et aucun champ nouveau dans les
messages) ; F-15 et R44 : une panne chacun par la fenêtre. Tablette : tuile ouverte dans le profil iPad du parcours ;
iPhone : fenêtre ouverte dans `parcours-iphone.spec.js` sous le budget mémoire. Attentes en temps simulé (`simWait`).

**Risques** : interface et `simulator.js` -> check:full obligatoire (chef de séance) ; budget iPhone (DOM seul, aucune
texture) ; `parcours.spec.js` « zéro erreur console » ; fenêtre utilisable au tactile ; multijoueur : ne rien envoyer.

### Étape 4. Leçon « Pannes », manuel, feuille de route, cartes

But : leçon notée de l'initiation sur trois pannes, documentation à jour. Commits : (a) leçon et tests ; (b) manuel ;
(c) feuille de route, `.claude/rules/*.md`, `CLAUDE.md`, compte rendu.

**Fichiers touchés** : nouveau `js/lessons/pannes.js`, `js/lessons/index.js` (import, après `vrille`),
`js/Initiation.js` (outils `fail(id, params)`, `repair(id)`, `failed(id)`, contexte `c.failures`, `c.readings`,
`c.trueIas`, si l'étape 1 ne l'a pas déjà fait), `js/InstructorPilot.js` (démonstration des gestes : champ `gestures`
de `demo`, appliqué par `deps.setSwitch`), `js/sim/Lessons.js` (départ et fin), `index.html` (bouton de la leçon dans
le dialogue d'initiation, si la liste n'est pas générée), `manuel.html`, `docs/feuille-de-route.md`,
`.claude/rules/vol.md`, `nav-multi.md`, `simulateur.md`, `tests.md`, `CLAUDE.md` (table `npm test` : pannes), ce
fichier (compte rendu final).

**Leçon** (`id: 'pannes'`, `setup` : en vol, 3 000 ft, croisière, vent calme, catégorie utilitaire, carte Campagne ;
grisée sur Provence comme les autres) :
1. Dépression : panne `vacuum` ; l'élève repère la jauge SUCTION et les voyants, tient cap et altitude au compas, au
   coordonnateur et à l'altimètre (panneau partiel) pendant 2 min, puis un virage de 90° au chronomètre (taux standard
   au coordonnateur). Critères : écart d'altitude ≤ 200 ft, de cap ≤ 20°, de vitesse ≤ 10 kt (FAA-S-ACS-6C, Area VIII
   « Basic Instrument Maneuvers » ; page à relever par l'étape, sinon « non relu »). Mesures sur les valeurs vraies.
2. Alternateur : panne `alternator` ; procédure POH p. 3-9 (AVIONICS OFF, disjoncteur vérifié, MASTER OFF puis ON,
   voyant toujours allumé -> ALT OFF, délestage). Critères : étapes de la procédure faites dans l'ordre (oublis ≤ 0,
   source POH p. 3-9, OCR) ; charge électrique finale ≤ celle du délestage (phares, Pitot coupés ; AFH p. 18-14).
3. Pitot : panne `pitot` (glace) en montée ; l'élève voit l'IAS monter avec l'altitude, met PITOT HT, vole à l'assiette
   et à la puissance connues. Critères : PITOT HT dans les 60 s (non relu : délai de jeu, à marquer) ; vitesse vraie
   tenue à ±10 kt de 75 KIAS en montée (ACS-6C, même Area) pendant que l'anémomètre ment.
Note par `LessonGrade` (mêmes mentions, progression `esme-progression`). `reviewKinds` : `crash`.

**Tests** : `tests/lessons-pannes.test.js` (banc réaliste `helpers/flight.js` **avec** un `Systems` et un `Failures`
réels branchés : le moniteur joue la leçon et obtient la meilleure mention ; une erreur provoquée par étape fait
baisser la note) ; `tests/lesson-tick.test.js` (inchangé) ; e2e `tests/e2e/lecon-pannes.spec.js` (moniteur, étapes,
note, progression, carnet) ; `tests/e2e/initiation*.spec.js` à faire tourner par le chef de séance
(`npm run test:initiation`, `Initiation.js` touché).

Documentation : `manuel.html` : section « Pannes » (fenêtre, déclencheurs, liste par appareil, procédures abrégées et
sources, effet sur les instruments, carnet) et leçon ; `docs/feuille-de-route.md` : section 3, après le lot 10,
inscrire le programme des lots 11 à 19 de `docs/consignes/02-programme-des-lots.md` s'il n'y est pas (il n'y est pas au
06/12/2026), avec l'état du lot 11 ; cartes `.claude/rules/*.md` (modules nouveaux, `__sim.failures`, tests) et
`CLAUDE.md` (une ligne : où sont les pannes) ; compte rendu final (5 à 8 lignes) en tête de ce fichier, avec ce qui
reste « non relu » ou non fait.

**Risques** : `Initiation.js` et `InstructorPilot.js` -> `npm run test:initiation` (chef de séance) ; leçons existantes
inchangées ; check:full en fin de lot (chef de séance).

## Décisions

Prises sans question, au plus proche du réel (06/12/2026, étape « carte du code ») :

- Un seul module pur pour l'état des pannes et leurs déclencheurs (`js/Failures.js`), avancé au pas de la physique dans
  `systemsTick` (simulator.js) : même effet à toute cadence d'images, déclencheurs à l'instant exact, rejouable au banc.
- Les pannes agissent par les getters existants des systèmes (`alternatorOn`, `vacuum`, `power`, `flapsPowered`,
  `Avionics.powered`) : tout ce qui les lit (cabine, voyants, KAP 140, ATC, son, réseau) suit sans branchement de plus.
- Pannes d'instruments (Pitot, statique, instrument bloqué) : un seul filtre entre les valeurs vraies et leurs lecteurs
  (cabine, HUD extérieur, capteurs du KAP 140, leçon, carnet) ; `model.indicatedSpeed` reste la vitesse vraie de
  l'anémomètre pour la physique et les tests de performances. Le HUD extérieur montre les instruments en panne, comme
  la cabine (le joueur en vue extérieure ne doit pas contourner la panne).
- Déclencheurs « altitude » et « vitesse » jugés sur les valeurs vraies (altitude au-dessus du terrain de départ, vitesse
  indiquée vraie), pas sur un instrument éventuellement en panne.
- Panne moteur des leçons (lot 6) reprise par la panne « moteur totale » du module, même effet.
- Multijoueur : la fenêtre n'agit que sur son propre avion ; rien de nouveau n'est envoyé, les autres voient les
  conséquences par les champs existants (gaz × puissance, régime, feux).
- Pannes aléatoires : tirage à graine (`Random.js`), graine fixe en mode test.
- Transpondeur en panne : lampe REPLY éteinte ; le contrôleur ne réagit à l'absence de réponse que si l'étape ATC est
  faite (décision à confirmer à l'étape du transpondeur ; tranchée à l'étape « plan », ci-dessous).

Prises à l'étape « sources des pannes » (06/12/2026, détail et pages dans `docs/lot-11-sources.md`) :

- Tension du réseau du 172P : le POH (p. 7-24) donne un réseau de 28 V, le code affiche 14,1 V / ~12 V
  (`Systems.volts`). Le voltmètre et les seuils de la panne d'alternateur passent à 28 V (batterie de 24 V) à l'étape
  de l'alternateur ; le seuil du voyant LOW VOLTAGE, que le POH ne chiffre pas, est marqué non relu.
- Voyants de dépression (`vacL`, `vacR`) et de pression d'huile (`oilPress`) : le POH 172P de 1981 lu ne décrit qu'une
  jauge de dépression et un manomètre d'huile, pas de voyants (p. 7-34, 7-36 ; IFH p. 11-7 : beaucoup d'avions légers
  n'ont pas d'alarme de dépression). Ils restent (panneau d'annonciateurs du tableau du jeu, déjà là) ; la panne se lit
  d'abord sur la jauge et le manomètre, comme dans l'avion.
- Panne de dépression : gyroscopes qui ralentissent et dérivent peu à peu (IFH p. 11-7, PHAK p. 8-21), au lieu d'être
  figés d'un coup comme aujourd'hui (`Cockpit.js`).
- Magnéto en panne avec la clé sur cette magnéto : plus d'allumage, le moteur s'arrête (conséquence du circuit) ; sur
  BOTH, il tourne sur l'autre (chute de régime de l'essai, dans la plage du POH : 125 tr/min au plus).
- Panne partielle : paliers de puissance choisis par le lot (aucune source ne chiffre une perte partielle).
- Givrage forcé : la zone la plus sévère de `CarbIcing.js`, quelle que soit la météo ; mêmes remèdes.
- Instrument bloqué : aiguille figée à sa dernière valeur.
- Panne de batterie (non décrite par le POH 172P) : batterie à zéro, plus de recharge ; le réseau reste alimenté tant que
  l'alternateur débite, plus de démarrage possible.
- F-15 : pas de procédure ni de seuil relus (T.O. 1F-15A-1 non public) ; perte d'hydraulique : entrées d'air en position
  haute de secours et commande dégradée (NASA TM-4590, TM-4320) ; architecture PC-1 / PC-2 / UTILITY d'après une source
  secondaire, marquée non relue.

Prises à l'étape « plan » (06/12/2026) :

- Quatre étapes successives (noyau et C172 ; F-15 et R44 ; interface, carnet, rejeu ; leçon et documentation), chacune
  faisable par un agent seul ; l'interface vient après tous les effets pour n'avoir qu'une fenêtre à construire.
- Modules purs séparés : `Failures.js` (état et déclencheurs), `PitotStatic.js` (pressions), `Gyros.js` (toupies),
  `InstrumentReadings.js` (filtre unique et instrument bloqué) ; les systèmes lisent `this.failures?.failed(id)`,
  `null` au banc et par défaut : aucun test existant ne voit de différence.
- Déclencheur aléatoire : délai tiré une seule fois à l'armement (loi exponentielle de moyenne réglable en minutes),
  pas un tirage par pas : même instant à toute cadence d'images et au rejeu. « Aléatoire » s'applique à une panne
  choisie ou à une liste de pannes cochées (l'une d'elles, tirée elle aussi à l'armement).
- Altitude des déclencheurs : hauteur au-dessus du terrain de départ (ce que règle un instructeur : « panne à 500 ft »).
- Pitot bouché : entrée et purge bouchées (le cas « badin qui se comporte en altimètre » de la consigne) ; cause
  « glace » (par défaut, PITOT HT la dégage) ou « insectes » (rien ne la dégage). L'entrée seule bouchée (badin à zéro)
  n'est pas proposée.
- Prise statique de secours : `switches.altStatic` prend effet (statique de cabine, table du POH fig. 5-1 feuille 2,
  chauffage et aérations fermés, la condition du vol normal du jeu).
- Autonomie de la batterie : `BATTERY_LIFE` constant remplacé par une décharge selon la charge, réglée pour tomber dans
  les ordres de grandeur de l'AFH (p. 18-13) et de l'IFH (p. 11-6) ; capacité et courants du 172P : non relus.
- Transpondeur : `ATC.setTransponderReply(on)` ; en zone de contrôle, absence de réponse signalée une fois par le
  contrôleur ; 7600 / 7700 restent sans traitement (hors lot).
- F-15 : catalogue réduit à réacteur, génératrice et hydraulique ; pas de « feu réacteur » (aucune procédure relue,
  le combat le montre déjà). Autorité des gouvernes par un facteur nouveau `controlAuthority` du modèle de vol (1 par
  défaut), jamais par `damage.control` (réservé au combat et à ses réparations).
- R44 : voyant CLUTCH jugé sur 10 s (POH R44 II p. 3-9, relu), pas 7 s comme noté dans la carte.
- Réaction du pilote : premier geste de la procédure relevé sur l'état des systèmes et des commandes ; aucune pénalité
  au débriefing (aucun délai de réaction sourcé) ; seule la leçon note, sur ses propres critères.
- Pendant une leçon, la fenêtre « Pannes » est grisée (la leçon pilote ses pannes) ; à la fin d'une leçon, toutes les
  pannes sont remises en état.

## Non relu

Valeurs à marquer « non relu » dans le code tant que leur source primaire n'est pas relue (liste tenue au fil du lot ;
détail par panne : `docs/lot-11-sources.md`, « non relu » de chaque section). Valeurs du POH 172P lues par l'OCR de
ManualsLib : à écrire « OCR ManualsLib, scan non relu » dans le code, comme `CarbIcing.js`.

- `BATTERY_LIFE = 1800` s (Systems.js l. 25) et charges électriques de `Systems.update` : autonomie de la batterie après
  une panne d'alternateur. Intensité de l'alternateur et capacité de la batterie du 172P absentes du texte lu ; ordre de
  grandeur seulement : 45 min ou quelques minutes (IFH p. 11-6), 10 à 15 min sous 40 A pour 25 Ah (AFH p. 18-13).
- Seuil du voyant LOW VOLTAGE du 172P (« below normal », POH p. 7-27, sans chiffre).
- Temps de ralentissement des gyroscopes et vitesse de leur dérive après une panne de dépression (IFH p. 11-7 et PHAK
  p. 8-21 décrivent sans chiffrer) ; décroissance de la jauge de dépression.
- Délai avant arrêt du moteur après une perte de pression d'huile, montée de la température d'huile.
- Rythme et amplitude des ratés (magnéto, panne partielle) ; paliers de la panne partielle.
- Moments de roulis et de lacet d'un seul volet sorti (à tirer de `data/C172pAero.js` par demi-aile si possible).
- Correction de l'altimètre sur prise statique de secours (pas de table trouvée dans le POH 172P lu) ; table de
  l'anémomètre sur prise de secours (POH fig. 5-1 feuille 2, p. 5-9) lue par l'OCR : correspondance colonnes et
  conditions à relire sur scan.
- Température d'huile du 172P : bas de l'arc vert lu « 1000 » par l'OCR (100 °F probable, POH fig. 2-3).
- F-15 : tout (procédures, voyants, rallumage en vol, efficacité des gouvernes sans hydraulique, pressions) ;
  architecture PC-1 / PC-2 / UTILITY d'après R. S. Andrews (McDonnell), reproduit par f15sim.com.
- R44 : forme de la panne du régulateur ; durée de tension des courroies (code : 20 s ; le POH dit seulement « pales
  qui tournent dans les 5 s ») et patinage ; seuil de décrochage du rotor (80 % + 1 % par 1 000 ft : copie tierce).

Ajouts de l'étape « plan » (valeurs que les étapes suivantes devront marquer « non relu » dans le code) :

- Courbe de la tension du réseau 28 V (charge, batterie seule, fin de décharge) ; tension de fin de décharge (~20 V).
- Délai de dégivrage du Pitot par la réchauffe (PITOT HT).
- Bras de levier des volets dans le calcul de `flapSplit` (position du centre de poussée de chaque volet).
- Facteurs d'autorité des gouvernes du F-15 selon les circuits hydrauliques (1 / 0,6 / 0).
- Délai de serrage du moteur du R44 sans huile.
- Délai de 60 s du critère « PITOT HT » de la leçon ; page de l'ACS FAA-S-ACS-6C (Area VIII) pour les tolérances
  ±200 ft, ±20°, ±10 kt, à relever par l'étape 4.

## État

À cocher par chaque étape ; notes de reprise en dessous (ce qui est fait, commits, ce qui reste, pièges rencontrés).

- [x] Carte du code (`docs/lot-11-carte.md`, 5e4db12)
- [x] Sources des pannes (`docs/lot-11-sources.md`, adff044)
- [x] Plan (ce fichier)
- [ ] Étape 1. Noyau des pannes et Cessna 172P
- [ ] Étape 2. F-15C et R44
- [ ] Étape 3. Interface, carnet, débriefing, rejeu, e2e
- [ ] Étape 4. Leçon « Pannes », manuel, feuille de route, cartes
- [ ] Chef de séance : `npm run test:initiation`, `npm run check:full`, rebase sur origin/main, `tools/version.sh`,
      `npm run fusion -- chantier/lot-11-pannes`

Notes de reprise :

- 06/12/2026 14 h 35 (arrêt du PC) : étude faite (carte, sources) ; workflow arrêté pendant le plan.
- 06/12/2026 : plan écrit. Prochaine étape : étape 1, en commençant par `js/Failures.js` et `tests/failures.test.js`.
