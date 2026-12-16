# Lot 11 : pannes programmables et poste instructeur

Compte rendu (10/12/2026). Fait : pannes programmables des trois appareils (`js/Failures.js` : catalogue, déclencheurs
maintenant, délai, hauteur, vitesse, aléatoire), effets dans les systèmes, le Pitot-statique, les gyros et un filtre
unique des instruments ; fenêtre Commandes > Pannes (PC, tablette, iPhone, périphériques), procédures abrégées
sourcées, gestes relevés, carnet, débriefing et rejeu fidèle ; leçon « Pannes » notée (dépression au panneau partiel,
alternateur, Pitot givré ; ACS FAA-S-ACS-6C Area VIII relu, POH p. 3-9 par OCR) ; manuel, feuille de route, cartes.
Sans panne, aucun calcul changé (testé au bit près), sauf 28 V et gyros qui ralentissent. Non fait : volets 3D au braquage
moyen, F-15 piloté aux moteurs et lacet dissymétrique, pilote de test aux seuls instruments, écarts du R44 (lot 14 :
corrigés, voir « Mesures du R44 »).
Non relu : section « Non relu » ci-dessous (batterie, gyros, huile, tout le F-15, délai de 60 s du critère PITOT HT…).

Compte rendu et plan du chantier `chantier/lot-11-pannes` (consigne : `docs/consignes/02-programme-des-lots.md`,
« Règles communes à tous les lots » et « Lot 11 »). Carte du code : `docs/lot-11-carte.md` (lignes du commit c3c1d96 :
les noms de fonctions font foi). Sources de chaque panne, avec pages et degré de lecture : `docs/lot-11-sources.md`.

Règles pour toutes les étapes (rappel) :
- une étape = un agent seul, un commit ou quelques-uns, au format `type(zone): résumé`, ligne vide, détail (ce qui
  change, pourquoi, tests qui le couvrent), fin `Co-Authored-By: …` ; `npm run check` vert avant chaque commit ;
- jamais `git merge`, `push`, `npm run fusion`, `check:full`, `tools/version.sh` (le chef de séance s'en charge) ;
- jamais une tolérance assouplie ; `tests/perf-c172.test.js`, `tests/flight-regression.test.js` (et leurs variantes
  `-realiste`) verts à chaque commit ; aucune panne active par défaut : sans panne, aucun calcul ne change (sorties
  identiques au bit près, exigé par les tests), sauf les deux changements annoncés ci-dessous (28 V, gyros qui
  ralentissent), présentés et testés comme des changements de comportement ;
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
Node contre leur source. Trop grosse pour un agent seul (limite d'environ 2 M de jetons par agent) : quatre
sous-étapes, chacune faite par un agent, commitée, avec ses notes de reprise dans « État » :

- **1a. Noyau et électricité** : `Failures.js` + `tests/failures.test.js` ; branchement dans `systemsTick` ;
  alternateur, batterie, passage à 28 V, `com1` / `com2` / `transponder` (Avionics, ATC).
- **1b. Dépression, gyros, moteur** : `Gyros.js` (et `Cockpit.js` : gyros qui ralentissent) ; magnétos, totale (et
  remplacement de la panne moteur des leçons, avec son test Node), partielle, huile, givrage forcé.
- **1c. Pitot-statique et lectures** : `Atmosphere.js` (ajout seul), `PitotStatic.js`, `InstrumentReadings.js`,
  instrument bloqué ; branchement des lecteurs (HudState, capteurs du KAP 140 choisis un par un, Initiation, carnet :
  champs « lus » ajoutés, voir plus bas).
- **1d. Volets** : `flapsJam`, `flapsSplit` dans les deux modèles de vol (décrochage par demi-aile compris).

**Fichiers touchés** : nouveaux `js/Failures.js`, `js/PitotStatic.js`, `js/Gyros.js`, `js/InstrumentReadings.js` ;
modifiés `js/Systems.js`, `js/CarbIcing.js`, `js/Atmosphere.js` (ajout seul), `js/Cockpit.js` (gyros, aiguilles SUCTION
et huile, ampèremètre), `js/Avionics.js` (`powered`), `js/ATC.js` (réponse du transpondeur), `js/FlightModel.js` et
`js/RigidBodyModel.js` (`flapSplit`), `js/sim/HudState.js` (lectures filtrées), `simulator.js` (création et pas des
pannes dans `systemsTick`, champ `failures` de `AIRCRAFT_LOOP`, `autopilotSensors`, panne moteur des leçons, dépendances
de l'initiation), `js/sim/Lessons.js` (fin de leçon : `repairAll`), `js/sim/Logbook.js` (`flightSample` : champs
« lus » ajoutés, `ias` / `alt` / `vs` / `hdg` / `bank` / `pitch` inchangés), `js/Initiation.js` (`_context` : lectures, `c.failures` ; outils `fail` / `repair` / `failed`, `failEngine` gardé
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
  //   dt = 0 (choix du départ, crash, rejeu, systemsTick appelé hors physique) : rien n'avance, aucun déclenchement
}
// Déclencheurs 'altitude' et 'speed' : un FRANCHISSEMENT, pas un état. À l'armement, la valeur courante est notée ; la
// panne part quand la valeur passe du côté demandé du seuil en venant de l'autre côté (« au-dessous de 500 ft » armée
// au sol part dans la descente qui suit un passage au-dessus de 500 ft ; « au-dessus de 60 kt » armée en croisière part
// au prochain passage de 60 kt vers le haut). Testé dans les deux sens et pour l'armement déjà du côté demandé.
// 'delay' et 'random' : comptés en temps de vol seul (somme des dt > 0 passés à tick), pas en temps de page.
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
| (réseau 28 V) | **changement sans panne** : `volts` passe de 14,1 V / ~12 V (`Systems.js` l. 229-231) à ~28,5 V alternateur en charge, 24 V nominal sur batterie descendant vers ~20 V vide (forme de la courbe non relue) ; aucun test actuel ne lit `volts` (lecteurs : `Panel172.js`, `InstrumentArt.js`, `Avionics.js`) ; test ajouté qui exige 28 V en charge et 24 V batterie seule | POH p. 7-24 (OCR) |
| (autonomie) | `BATTERY_LIFE` remplacé par une autonomie selon la charge : **10 à 15 min tout allumé** (phares, Pitot, avionique), **30 à 45 min délesté** | AFH p. 18-13, IFH p. 11-6 (relu ; ordres de grandeur, capacité du 172P non relue) |
| `battery` | batterie à zéro, plus de recharge ; le réseau tient tant que l'alternateur débite ; plus de démarrage | décision (POH muet) |
| `vacuum` | `Systems.vacuum` faux ; jauge SUCTION de 4,5-5,4 inHg vers 0 ; toupies qui ralentissent (`Gyros.js`) : horizon et conservateur justes quelques dizaines de secondes, puis dérive croissante (horizon qui penche, cap qui tourne) ; coordonnateur de virage (électrique) intact. **Changement sans panne** : toute perte de dépression (moteur arrêté, dont les leçons de panne moteur du lot 6) passe aussi par `Gyros.js` : les gyros ralentissent au lieu d'être figés d'un coup (`Cockpit.js` l. 1001) | POH p. 2-6, 7-36 (OCR) ; IFH p. 11-7, PHAK p. 8-21 (relu, sans chiffre : constantes non relues) |
| `magneto` (`side`) | clé sur BOTH : comme une seule magnéto (chute de régime **> 0 et ≤ 125 tr/min** à 1 700 tr/min) + rugosité légère ; clé sur la magnéto en panne : plus d'allumage, arrêt | POH p. 4-7, 4-13, 3-16 (OCR) ; arrêt : décision |
| `engine` | `_stop('panne')`, démarreur sans effet ; reprend la panne des leçons (`lessons.lessonEngineFailed` supprimé) | POH p. 3-4 (OCR) |
| `enginePartial` (`level`) | facteur sur `Systems.power` (paliers 0,75 et 0,5) et `roughness` (0,3 et 0,6), ratés : modulation de la puissance | paliers non relus (POH p. 3-16 : description seule) |
| `oilPressure` | nouvel état `oilPsi` (25 psi ralenti, 60-90 psi en croisière, arc du POH) qui tombe vers 0 ; voyant OIL ; température d'huile qui monte ; moteur qui serre après un délai, plus court à forte puissance | POH fig. 2-3 p. 2-6, p. 3-16/3-17 (OCR) ; délai et montée de température non relus |
| `pitot` | pression totale piégée (entrée et purge bouchées) : IAS = `casFromImpact(P_tot_piégée − P_stat)` : monte en montée, baisse en descente, fixe en palier ; cause glace : PITOT HT la dégage après un délai ; cause insectes (`params.cause`) : rien ne la dégage | PHAK p. 8-10/8-11, IFH p. 5-3 (relu) ; délai de dégivrage non relu |
| `static` | pression statique piégée : altimètre figé, vario vers 0 (son retard), IAS trop basse au-dessus du blocage, trop haute en dessous ; prise de secours (`switches.altStatic`) : statique de cabine, IAS d'après la table du POH fig. 5-1 feuille 2 (chauffage et aérations fermés), altimètre un peu plus haut | PHAK p. 8-11, IFH p. 5-3, AFH p. 18-14 (relu) ; POH p. 3-8, fig. 5-1 f. 2 p. 5-9 (OCR) ; écart de l'altimètre non relu |
| `flapsJam` | `flapsPowered` forcé à faux : volets figés où ils sont | AFH p. 18-10/18-11 (relu) |
| `flapsSplit` (`side`) | un volet figé à sa position, l'autre suit le levier ; le modèle garde un braquage par demi-aile `flapsSide = [g, d]` (`flaps` = leur moyenne, inchangé quand ils sont égaux) ; portance, traînée, incidence de décrochage, avertisseur et séparation **par demi-aile** d'après le volet de chaque côté ; roulis vers l'aile qui a le moins de volet, lacet vers le volet sorti (traînée) | AFH p. 18-11 (relu, sens) ; portance et traînée des volets : `Cessna172.js` `flapLift` 0,7 / `flapDrag` 0,05, **sans source** (déjà non relu, pas de coefficient de volet par demi-aile dans `data/C172pAero.js`, qui n'a que `Cmdf`, tangage) ; part de chaque demi-aile : moitié chacune, bras de levier : non relu |
| `com1`, `com2` | partie COM seule : nouvel indicateur `Avionics.powered(systems).com1/2` (= `navcom1/2` et pas de panne) lu par la radio, l'écran COM et ATC (« radio éteinte ») ; `navcom1/2` (récepteur NAV : VOR, ILS, mode NAV du KAP 140) inchangé ; micro sur COM 2 rétablit | IFH p. 11-8 (relu, procédure) ; COM seule : décision |
| `transponder` | `powered().xpdr` faux : lampe REPLY éteinte ; `ATC.setTransponderReply(false)` : le contrôleur le signale une fois en zone | décision (voir « Décisions ») |
| `carbIce` | `CarbIce.update(dt, { temp, dew, throttle, heat, running, scale, forced: true })` (option ajoutée à la signature existante) : glace qui croît au taux de la zone la plus sévère (`ICING_TIME[3]` = 900 s jusqu'à l'arrêt, gaz tenus : chute de régime visible en quelques minutes, arrêt vers 15 min ; à dire dans la fenêtre) quelle que soit la météo ; la réchauffe la fond en `MELT_TIME` | `CarbIcing.js` (POH p. 3-16, 7-15 ; CAA14 p. 8 ; `ICING_TIME` : non relu) |
| `instrument` (`instrument` : `asi`, `alt`, `vsi`, `ai`, `dg`, `tach`) | aiguille figée à sa dernière valeur dans `InstrumentReadings` | IFH p. 11-7 (relu, identification) ; effet : décision |

Autres interfaces de l'étape :

```js
// js/Atmosphere.js (ajout seul ; tasToCas n'est PAS touché : lu à chaque pas par les deux modèles de vol)
casFromImpact(impactPa) → m/s            // pression d'impact ≤ 0 -> 0 (jamais NaN)
impactPressure(tas, altitude, deltaT) → Pa
// js/PitotStatic.js
export class PitotStatic {
  // Contournement : sans panne `pitot` ni `static` active et prise de secours fermée, rend les valeurs d'aujourd'hui
  // telles quelles (iasKt = model.indicatedSpeed, altimeterFt = altimeterIndicated(), vsFpm = vitesse verticale du jeu),
  // au bit près, sans calcul de pression ni retard du vario. Pressions piégées notées à l'instant où la panne commence.
  update(dt, { tas, altitude, qnh, deltaT, setting, flaps, failures, switches, today }) → { casMs, iasKt, altimeterFt, vsFpm }
}
// js/Gyros.js
export class Gyros { update(dt, { vacuum, roll, pitch, heading, random }) → { roll, pitch, heading, spin } }
// js/InstrumentReadings.js
export class InstrumentReadings { update(dt, truth, { failures, systems, calibration }) → readings ; get readings }
//   readings : { iasKt, altimeterFt, vsFpm, attitude: { roll, pitch }, dgHeading, rpm, suctionInHg, oilPsi, volts }
// js/Systems.js : getters nouveaux suctionInHg, oilPsi, oilTempF, amps ; failures (référence, null par défaut)
// js/FlightModel.js, js/RigidBodyModel.js : flapsSide = [g, d] (0 -> 1), null par défaut = les deux suivent `flaps`
//   (aucun calcul changé) ; posé seulement par la panne flapsSplit
// js/Avionics.js : powered(systems).com1 / com2 (partie COM seule), navcom1 / navcom2 inchangés
// js/ATC.js : setTransponderReply(on)
```

`model.indicatedSpeed` reste la vitesse vraie de l'anémomètre (physique, rotation automatique, tests de performances) ;
seuls les lecteurs d'instruments passent par `InstrumentReadings` : `HudState.cockpitState` / `updateHud` /
`altimeterIndicated`, `Initiation._context` (`c.ias` et `c.altimeterFt` lus, `c.trueIas` ajouté pour les critères
mesurés sur la réalité).

Capteurs du KAP 140 (`autopilotSensors`), choisis un par un comme dans l'avion (KAP 140 : roulis par le coordonnateur
de virage électrique, altitude et vario par sa prise sur la statique, cap par le conservateur en mode HDG) :
`altitude` et `vs` = lectures statiques (suivent la panne `static`) ; `heading` = conservateur (suit `Gyros.js`) ;
`bank`, `pitch` = valeurs vraies (pas l'horizon à dépression : la panne `vacuum` ne coupe pas le KAP 140) ; `ias`,
`tas` = vrais (le KAP 140 ne lit pas l'anémomètre). Le moniteur des leçons (`instructorOutput`) reçoit des capteurs
**tous vrais** (`trueSensors`, cap vrai comme aujourd'hui) : une démonstration vole juste même pendant une panne
d'instrument.

Carnet (`Logbook.flightSample`) : les champs actuels `ias`, `alt`, `vs`, `hdg`, `bank`, `pitch` gardent exactement
leur calcul d'aujourd'hui (valeurs vraies ; `FlightReview` et le débriefing les lisent : VNE, VFE, approche jugées sur
le vrai, aucune « VNE dépassée » fantôme sous Pitot bouché) ; champs ajoutés, lectures des instruments :
`iasLu`, `altLu`, `vsLu`, `aiRollLu`, `aiPitchLu`, `dgLu` (et `rpmLu` si l'instrument est bloqué), écrits seulement
quand la lecture s'écarte de la valeur vraie (panne active ou dépression perdue, gyros qui ralentissent ; sinon
absents : lecture = valeur vraie au rejeu, CSV inchangé sans panne). Au rejeu, ces lectures enregistrées sont posées
telles quelles sur les instruments (`InstrumentReadings.replay(sample)`), sans recalcul ni nouvelle dérive : la panne
ne compte qu'une fois et la dérive des gyros est celle du vol, à tout instant et à toute vitesse de rejeu (voir
étape 3b).

**Tests** (Node, `npm test`) :
- `tests/failures.test.js` : catalogue par appareil (id inconnu refusé) ; `now`, `delay` (instant exact au pas près,
  rien compté pendant des `tick(0, …)`), `altitude` et `speed` dans les deux sens, en franchissement (armée déjà du
  côté demandé : ne part pas avant un aller-retour au travers du seuil) ; `random` : même graine -> même instant, moyenne de 1 000 tirages à ±10 % de
  `meanMinutes` ; `repair` / `repairAll` ; événements `debut` / `fin` ; `activeAt` sur une suite d'événements ; même
  instant de déclenchement à 120, 60 et 30 Hz d'appel de `tick` (pas variables).
- `tests/failures-c172.test.js` (Systems réel au pas, comme `tests/primer.test.js`) : alternateur (voyant VOLTS,
  ampèremètre négatif, tension 28 -> 24 V, autonomie dans les bornes AFH / IFH tout allumé et délesté, procédure du POH
  p. 3-9 sans effet tant que la panne dure) ; batterie ; dépression (SUCTION 0, VAC allumés, `vacuum` faux) ; magnéto
  (chute sur BOTH dans ]0 ; 125] tr/min à 1 700 tr/min par `Propulsion`, arrêt clé sur le côté en panne, rien clé sur
  l'autre) ; moteur total (arrêt, démarreur sans effet, remise en état -> redémarrage possible) ; partielle (régime
  d'équilibre plus bas, `roughness` > 0) ; huile (psi dans l'arc du POH sans panne, 0 en panne, voyant, arrêt après le
  délai) ; givrage forcé ; volets bloqués ; radios (`com1` coupe la COM 1, laisse `navcom1` et le récepteur NAV) et
  transpondeur (`Avionics.powered`) ; 28 V : tension 28 V en charge, 24 V batterie seule (changement annoncé).
- `tests/lessons-engine-failure.test.js` (nouveau, sous-étape 1b) : la panne moteur des leçons passe par `Failures`
  avec `Systems` réel au pas : outil `failEngine` -> `failures.failed('engine')`, moteur arrêté au pas suivant,
  démarreur sans effet tant que la panne dure (même effet qu'aujourd'hui dans `updateAutopilot`, appliqué à chaque pas
  de `systemsTick`), fin de leçon -> remise en état et redémarrage possible. (`lessons-panne.test.js` remplace
  `failEngine` par une fonction vide : il ne prouve rien sur ce point.)
- `tests/pitot-static.test.js` : sans panne, IAS lue **identique** (`===`) à `model.indicatedSpeed`, altimètre
  identique à `altimeterIndicated()`, vario identique à la vitesse verticale du jeu (contournement) ; Pitot bouché : montée de 1 000 ft à TAS constante -> IAS qui **monte** du calcul de pression,
  palier -> fixe, descente -> baisse ; statique bouchée : altimètre figé, vario -> 0, IAS trop basse au-dessus du
  blocage, trop haute en dessous (PHAK p. 8-11) ; prise de secours : IAS = table du POH ±1 kt ; pression d'impact
  négative -> 0, jamais NaN.
- `tests/atmosphere.test.js` (ajout) : `casFromImpact(impactPressure(tas, h)) = tasToCas(tas, h)` à 1e-9 près.
- `tests/gyros.test.js` : dépression bonne -> attitude vraie, identique ; panne -> écart < 1° les premières secondes,
  croissant ensuite ; même suite avec la même graine ; moteur arrêté sans panne (changement annoncé) : même
  ralentissement, plus de gyros figés d'un coup.
- `tests/instrument-readings.test.js` : sans panne, lectures identiques (`===`) aux valeurs d'aujourd'hui (cabine, HUD,
  capteurs du KAP 140, carnet : aucun champ « lu » écrit) ; instrument bloqué : valeur figée, valeur vraie libre ;
  remise en état : l'aiguille repart ; capteurs du KAP 140 : `bank` / `pitch` vrais sous panne `vacuum`, `altitude`
  figée sous panne `static` ; capteurs du moniteur tous vrais.
- `tests/carb-icing.test.js` (ajout) : `forced` hors abaque -> glace croissante ; réchauffe -> fond en `MELT_TIME`.
- `tests/flaps-split.test.js` (deux modèles) : `flapsSide = null` -> trajectoire identique au bit près à celle d'avant
  (décrochage compris : `stallAlpha`, `warningAlpha`, séparation) ; volet droit seul sorti -> roulis à gauche (aile au
  moins de volet), compensable aux ailerons à 70 KIAS ; décrochage dissymétrique : l'aile au moins de volet décroche
  la première (incidence de décrochage plus basse sans volet). `decrochage-realiste.test.js`,
  `flying-qualities.test.js`, `perf-c172` verts sans changement.
- `tests/atc-*.test.js` (ajout) : transpondeur sans réponse -> message une fois.
- `tests/anomalies.test.js` (ajout) : `AnomalyMonitor` nourri d'un vol au banc avec chaque panne C172 active tour à
  tour (instrument figé, moteur arrêté volontairement, gyros qui dérivent, tension qui tombe, pression d'impact nulle) :
  aucune anomalie, aucune lecture NaN ou infinie (règle commune du lot : diagnostic continu sans anomalie nouvelle).
- Inchangés et verts : `lessons-panne.test.js`, `instruments.test.js`,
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
`js/F15Model.js`), `js/R44Systems.js`, `js/HeliModel.js` (facteur d'autorité des commandes pour la panne hydraulique
seulement ; la roue libre et l'autorotation existent et ne sont pas réglées dans ce lot).

**F-15** (manuel T.O. 1F-15A-1 non public : tout « non relu » sauf ce qui vient de la NASA) :

| Panne (id) | Effet | Source |
|---|---|---|
| `jetEngine` (`side`) | extinction : `JetEngine.running = false`, événement `stop` (`detail.side`) ; poussée de l'autre seul ; génératrice du côté perdu ; rallumage par le JFS (`crankEngine`) une fois la panne remise en état ou si `params.relight`. **Pas de lacet de poussée dissymétrique** : `FlightModel` n'a qu'une poussée sur l'axe (l. 488) et aucun moment de poussée ; les réacteurs du F-15 sont à ~1 m de l'axe, le lacet est faible et repris à la dérive : non modélisé, dit au manuel | non relu |
| `generator` (`side`) | les getters `generatorOn` et les voyants `genL` / `genR` (calculés en ligne, `JetSystems.js` l. 139-141, 244-245) lisent la panne du côté ; L ou R GEN OUT ; l'autre génératrice tient le réseau | non relu |
| `hydraulic` (`circuit` : `pc1`, `pc2`, `utility`, `all`) | état `hydraulics = { pc1, pc2, utility }` dans JetSystems ; voyant HYD (MASTER CAUTION, voix existante) ; entrées d'air en position haute de secours si toute pression perdue ; autorité des gouvernes : 1 avec un circuit de commande (PC-1 ou PC-2), 0,6 avec UTILITY seul, **0,1 sans rien** (plancher ; le pilotage aux moteurs de la NASA TM-4590 demande des moments de poussée que le modèle n'a pas : **non modélisé**, dit au manuel et dans la fenêtre : « commandes quasi perdues ») | TM4590 p. 4 du PDF, TM4320 p. 3-4 (relu) ; architecture PC-1 / PC-2 / UTILITY et facteurs : non relu |

`FlightModel` : `controlAuthority = 1` par défaut, multiplié à `damage.control` (l. ~507) ; 1 -> aucun calcul changé.
Pas de moment de poussée ajouté à `FlightModel` dans ce lot (décision : il toucherait aussi le Cessna et les tests de
performances, pour un effet que le jeu ne peut pas vérifier contre une source relue).
Feu réacteur : pas dans le catalogue (décision : aucune procédure relue ; le combat montre déjà le feu).

**R44 II** (POH R44 II, relu) :

| Panne (id) | Effet | Source |
|---|---|---|
| `engine` | `_stop()` : roue libre, rotor qui ralentit, klaxon et voyant LOW RPM sous 97 %, lacet du nez à gauche ; rallumage refusé tant que la panne dure. Autorotation : ce que fait `HeliModel` aujourd'hui (non modifié dans ce lot) ; la plage du POH (97-108 % à 70 KIAS collectif bas) est **mesurée et notée**, pas exigée par un test : un écart va dans la feuille de route (qualité du modèle d'hélicoptère, hors lot ; corrigé au lot 14, E1 et E2) | R44 p. 3-1, 3-2, 3-10 |
| `hydraulic` | nouvel état `R44Systems.hydraulics` (aucun « hyd » dans le code du R44 aujourd'hui : pas d'interrupteur HYD ni de voyant au tableau du jeu, pas de texture nouvelle ajoutée ; la panne se sent aux commandes et se lit dans la fenêtre) ; commandes dures : autorité des commandes du R44 réduite (facteur non relu) et retour vibrant (buffet léger) ; procédure : HYD vérifier ON, sinon OFF, se poser dès que possible | R44 p. 3-7 (relu) ; facteur d'autorité et vibration : non relu |
| `governor` | le régulateur pousse la poignée (forme non relue : vers la survitesse, au taux de son embrayage à friction) ; le pilote le surmonte à la poignée, le coupe (voyant GOV OFF) et finit en manuel | R44 p. 3-7, 7-6 ; forme : non relu |
| `clutch` | voyant CLUTCH allumé en permanence ; courroies détendues : capacité de l'embrayage réduite -> le rotor perd des tours pendant que le moteur en prend sous forte charge | R44 p. 3-1, 3-9 (> 10 s : tirer CLUTCH, se poser), 7-9 ; patinage : non relu |
| `alternator` | `alternatorOn` faux ; voyant ALT ; batterie seule ; compte-tours gardés par leur ligne protégée | R44 p. 3-10, 7-12 |
| `oilPressure` | voyant OIL ; moteur qui serre après un délai | R44 p. 3-8 ; délai : non relu |

**Mesures du R44 (étape 2b, 10/12/2026, `tests/failures-r44.test.js`, écrites dans sa sortie, non exigées)** : banc
HeliModel + R44Systems, départ à 1 500 m, aide au stationnaire, cyclique réglé sur l'anémomètre, relevé de 30 à 50 s
après la panne. Autorotation à 70 KIAS **collectif tout en bas : rotor à 134-135 %** (POH R44 II p. 3-2 : 97-108 % ;
trait rouge 108 %, section 2), ~2 600 ft/min ; collectif réglé pour 102 % : collectif ~0,20, ~1 600 ft/min. Points du
POH p. 3-3 (rotor ~90 %) : 55 KIAS, ~1 150 ft/min, finesse 4,8 (POH ~1 350 ft/min, ~4) ; 90 KIAS, ~1 950 ft/min,
finesse 4,7 (POH ~4,7). Écart (survitesse du rotor collectif en bas ; cause non cherchée, modèle du rotor non réglé dans ce
lot) inscrit à la feuille de route (« Suite possible » du lot 1), hors de ce lot. Panne moteur collectif
tenu : lacet du nez à gauche, mais **tardif** (~1° à 3 s, ~14° à 6 s, quand le rotor ralentit) : `HeliModel` applique
au fuselage le couple aérodynamique du rotor, pas le couple transmis par le moteur ; le vrai lacet est immédiat (POH
p. 3-1) ; même inscription. Régulateur emballé : ~113 % de rotor en 20 s sans pilote. Embrayage en panne, collectif
0,75 : moteur 102,8 %, rotor 82,3 % (sans panne : 86,4 / 85,6 %) ; croisière : aucun patinage. Huile : moteur serré
239 s après la panne en croisière (charge ~0,7).
**Corrigés au lot 14** (`docs/lot-14-r44.md`, 11-12/12/2026) : lacet par le couple transmis du mât (E1, c5ded64 : +43,5° à gauche en 1 s en stationnaire commandes figées, +21,8° à 60 KIAS ; sans panne 0,0°) ; rotor calé (E2, d7d6c33 : 70 KIAS collectif tout en bas au niveau de la mer, 97,0 % à 726 kg, poids mini, POH p. 3-2 ; plus lourd, 110 % à 930 kg et 122 % à 1 134 kg, ramenés dans 97-108 % au collectif comme le demande p. 3-2) ; points de p. 3-3 : 1 350 ft/min à 55 KIAS, finesse 4,5 à 90 KIAS (930 kg). Tests sourcés : `tests/perf-r44.test.js` ; seuils du lot 11 (`failures-r44`) inchangés.

**Tests** : `tests/failures-f15.test.js` (poussée d'un seul réacteur ≈ moitié à régime égal, voyants L ENG OUT et GEN,
HYD et MASTER CAUTION, autorité 1 / 0,6 / 0,1, entrées d'air en secours sans pression ; génératrice : `generatorOn`
et voyant du côté ; F-15 sans panne inchangé) ;
`tests/f15-warnings.test.js` (ajout : HYD par la panne) ; `tests/failures-r44.test.js` (moteur : roue libre, LOW RPM
et klaxon sous 97 %, lacet du nez à gauche, rallumage refusé ; autorotation : rotor qui tourne encore, comme
`heli-model.test.js`, la plage 97-108 % du POH relevée dans la sortie du test et notée ici, pas assertée ; régulateur :
régime qui sort de 101-102 % sans pilote, tenu à la poignée régulateur coupé ; embrayage : voyant, rotor < moteur en
charge ; hydraulique : autorité réduite, 1 sans panne ; alternateur ; huile) ; `tests/r44-systems.test.js`,
`tests/heli-model.test.js` inchangés et verts. `HeliModel.js` touché seulement pour le facteur d'autorité de la panne
hydraulique (1 par défaut, aucun calcul changé).

**Risques** : `FlightModel.js` (autorité) -> perf-c172 et flight-regression ; ne pas toucher `F15Model.js` ; R44 :
le régulateur et l'embrayage sont réglés en jeu (tests existants), ne changer que sous la panne ; multijoueur : l'état
F-15 envoyé (`jet`) dit déjà le N2 : les entrées d'air des F-15 distants suivent (`RemotePlayers.js` inchangé).

### Étape 3. Interface, carnet, débriefing, rejeu

But : l'instructeur (ou le joueur) programme les pannes dans le jeu ; chaque panne est enregistrée et débriefée ; le
rejeu est fidèle. Trois sous-étapes, un agent chacune, notes de reprise dans « État » :

- **3a. Procédures, réactions, fenêtre** : `FailureProcedures.js`, `FailureReactions.js` (purs, tests Node) ; fenêtre,
  menu, tablette, périphériques ; `window.__sim.failures`.
- **3b. Carnet, débriefing, rejeu** : événements au carnet, champs « lus », débriefing, rejeu fidèle (test Node
  vol contre rejeu).
- **3c. Tests de bout en bout** : `tests/e2e/pannes.spec.js`, multijoueur, iPad, iPhone, diagnostic continu avec panne.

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
// GESTURES : une entrée par id du catalogue, de chaque appareil, sans exception (testé : catalogue entier couvert) ;
// gesture = premier geste de la procédure, relevé sur l'état, ou null = « aucun geste attendu » explicite (la panne est
// quand même enregistrée avec son heure ; le débriefing écrit « aucun geste attendu »).
// C172 :
//   alternator : AVIONICS OFF ou MASTER recyclé (POH p. 3-9) ; battery : null (POH muet) ;
//   vacuum : null (rien à actionner ; panneau partiel) ; magneto : clé quittée de BOTH (POH p. 3-16) ;
//   engine : IAS 65 ±5 KIAS (POH p. 3-4) ; enginePartial : CARB HEAT, mixture ou clé de magnéto touchée, le premier des
//     trois (POH p. 3-16) ; oilPressure : gaz réduits ; carbIce : CARB HEAT ;
//   pitot : PITOT HT ON ; static : ALT STATIC ON ;
//   flapsJam : levier des volets ramené à la position des volets (AFH p. 18-10) ;
//   flapsSplit : levier des volets ramené vers 0 ou ailerons contrés au-delà de 1/3 (AFH p. 18-11 : rentrer, contrer) ;
//   com1 : micro passé sur COM 2 (IFH p. 11-8) ; com2 : micro passé sur COM 1 (même procédure, symétrique) ;
//   transponder : null (7600 / 7700 hors lot) ; instrument : null (identifier, se fier aux autres : rien à actionner).
// F-15 (tout non relu) : jetEngine : manette du côté éteint au ralenti ; generator : null ; hydraulic : null.
// R44 : engine : collectif baissé (p. 3-1) ; governor : GOV OFF (p. 3-7) ; clutch : disjoncteur CLUTCH tiré
//   (p. 3-9) ; hydraulic : null (pas d'interrupteur HYD dans le jeu) ; alternator : ALT recyclé (p. 3-10) ;
//   oilPressure : null (se poser : jugé par le pilote, pas un geste mesurable).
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
délai, remise en état). `FlightReview` : simple relevé, aucune pénalité (aucun délai de réaction sourcé) ; ses
jugements (VNE, VFE, approche, inclinaison) lisent les champs vrais `ias`, `alt`, `vs`, `bank`, inchangés : une panne
d'instrument ne crée aucun écart fantôme. Courbes du débriefing : vraie et lue superposées quand des champs « lus »
existent.

Rejeu : `applySample` pose les valeurs vraies dans le modèle comme aujourd'hui ; les instruments prennent les champs
« lus » enregistrés (interpolés comme les autres champs, cap par le plus court chemin) par
`InstrumentReadings.replay(sample)`, qui court-circuite `PitotStatic` et `Gyros` (aucun recalcul, aucune dérive
nouvelle, aucun tirage) ; champ absent -> lecture = valeur vraie. `activeAt(events, t)` ne sert qu'aux voyants et à
l'état des systèmes montré (alternateur, dépression, moteur), pas aux lectures : la panne ne compte qu'une fois. Saut
dans le temps et vitesse ×1 à ×8 : rien d'intégré au rejeu, donc même image à un instant donné quel que soit le
chemin.

**Tests** : `tests/failure-procedures.test.js` (chaque panne du catalogue a une procédure ou un « pas de procédure »
explicite, chaque procédure a une source) ; `tests/failure-reactions.test.js` (chaque id du catalogue des trois
appareils a une entrée dans `GESTURES` ; chaque geste non nul relevé sur l'état qui le montre, délai juste ; geste
nul : aucun relevé, « aucun geste attendu ») ;
`tests/flight-recorder.test.js`, `tests/replay.test.js` (ajouts : événements `panne` au CSV, `activeAt` au rejeu) ;
`tests/replay-failures.test.js` (nouveau, 3b) : vol au banc avec `Systems`, `Failures`, `InstrumentReadings` réels,
pannes `vacuum` puis `pitot` puis `static`, enregistré par `FlightRecorder` ; au rejeu, à 20 instants tirés (sauts en
avant et en arrière, ×1 et ×8), lectures (IAS, altimètre, vario, horizon, conservateur) égales à celles du vol au même
instant, à la tolérance d'interpolation de l'enregistreur près (10 échantillons/s) ; voyants égaux ;
`tests/flight-review.test.js` (pas de pénalité ; Pitot bouché en montée avec `iasLu` > VNE et `ias` vrai sous VNE :
aucune « VNE dépassée ») ; `tests/gamepads.test.js` (fonctions `failuresWindow`, `repairAll`) ;
e2e `tests/e2e/pannes.spec.js` : par les vrais boutons, Commandes > Pannes, alternateur « maintenant » en vol -> voyant
et tension (`__sim.state`), pitot « à 500 ft au-dessus » au décollage -> IAS lue qui monte en montée, procédure affichée,
remise en état, fin du vol, Mes vols : pannes et réactions au débriefing, rejeu : pannes actives aux bons instants ;
multijoueur à deux par `relais-local.js` : la panne de l'un ne change rien chez l'autre (et aucun champ nouveau dans les
messages) ; F-15 et R44 : une panne chacun par la fenêtre. Tablette : tuile ouverte dans le profil iPad du parcours ;
iPhone : fenêtre ouverte dans `parcours-iphone.spec.js` sous le budget mémoire. Attentes en temps simulé (`simWait`).
Diagnostic continu : dans `pannes.spec.js`, `__sim.anomalies.entries` vide (aucune entrée nouvelle) après les pannes
alternateur, dépression, Pitot et moteur en vol (instruments figés, gyros qui dérivent, tension qui tombe, arrêt
moteur voulu). Givrage forcé : non attendu jusqu'à l'arrêt dans l'e2e (≈ 15 min de vol) ; seule la chute de régime
après quelques minutes simulées (temps accéléré) est vérifiée.

**Risques** : interface et `simulator.js` -> check:full obligatoire (chef de séance) ; budget iPhone (DOM seul, aucune
texture) ; `parcours.spec.js` « zéro erreur console » ; fenêtre utilisable au tactile ; multijoueur : ne rien envoyer.

### Étape 4. Leçon « Pannes », manuel, feuille de route, cartes

But : leçon notée de l'initiation sur trois pannes, documentation à jour. Commits : (a) leçon et tests ; (b) manuel ;
(c) feuille de route, `.claude/rules/*.md`, `CLAUDE.md`, compte rendu.

**Fichiers touchés** : nouveau `js/lessons/pannes.js`, `js/lessons/index.js` (import, après `vrille`),
`js/Initiation.js` (outils `fail(id, params)`, `repair(id)`, `failed(id)`, contexte `c.failures`, `c.readings`,
`c.trueIas`, si l'étape 1 ne l'a pas déjà fait ; démonstration des gestes, voir plus bas), `js/sim/Lessons.js`
(départ et fin ; dépendance nouvelle `setSwitch` donnée à l'initiation), `simulator.js` (si `setSwitch` doit passer
par la cabine : interrupteur 3D et son), `tests/helpers/flight.js` ou un banc à part `tests/helpers/systems-bench.js`
(**à écrire** : `helpers/flight.js` ne branche aucun `Systems` aujourd'hui), `index.html` (bouton de la leçon dans
le dialogue d'initiation, si la liste n'est pas générée), `manuel.html`, `docs/archive/feuille-de-route.md`,
`.claude/rules/vol.md`, `nav-multi.md`, `simulateur.md`, `tests.md`, `CLAUDE.md` (table `npm test` : pannes), ce
fichier (compte rendu final).

**Leçon** (`id: 'pannes'`, `setup` : en vol, 3 000 ft, croisière, vent calme, catégorie utilitaire, carte Campagne ;
grisée sur Provence comme les autres) :
1. Dépression : panne `vacuum` ; l'élève repère la jauge SUCTION et les voyants, tient cap et altitude au compas, au
   coordonnateur et à l'altimètre (panneau partiel) pendant 2 min, puis un virage de 90° au chronomètre (taux standard
   au coordonnateur). Critères : écart d'altitude ≤ 200 ft, de cap ≤ 20°, de vitesse ≤ 10 kt, tolérances de
   FAA-S-ACS-6C (pilote privé), Area VIII « Basic Instrument Maneuvers » (vol aux instruments de base, page à relever
   par l'étape, sinon « non relu »). Choix de la source dit dans le code : l'ACS IFR (FAA-S-ACS-8, « Loss of Primary
   Flight Instrument Indicators » : ±100 ft, ±10°, ±10 kt) traite le panneau partiel, mais vise un pilote qualifié
   IFR ; la leçon est une leçon d'initiation, comme le reste du lot 6, d'où l'ACS du pilote privé ; l'ACS IFR est cité
   en note comme objectif suivant. Mesures sur les valeurs vraies (ce qu'a fait l'avion).
2. Alternateur : panne `alternator` ; procédure POH p. 3-9 (AVIONICS OFF, disjoncteur vérifié, MASTER OFF puis ON,
   voyant toujours allumé -> ALT OFF, délestage). Critères : étapes de la procédure faites dans l'ordre (oublis ≤ 0,
   source POH p. 3-9, OCR) ; charge électrique finale ≤ celle du délestage (phares, Pitot coupés ; AFH p. 18-14).
3. Pitot : panne `pitot` (glace) en montée ; l'élève voit l'IAS monter avec l'altitude, met PITOT HT, vole à l'assiette
   et à la puissance connues. Critères : PITOT HT dans les 60 s (non relu : délai de jeu, à marquer) ; vitesse vraie
   tenue à ±10 kt de 75 KIAS en montée (ACS-6C, même Area) pendant que l'anémomètre ment.
Note par `LessonGrade` (mêmes mentions, progression `esme-progression`). `reviewKinds` : `crash`.

Démonstration (bouton Montrer) : `InstructorPilot.js` reste pur et inchangé (il ne sort que tangage, roulis, lacet,
trim et gaz ; aucun interrupteur). Les gestes sont portés par l'étape : champ `gestures` de `demo(c)` (liste
`{ at: s depuis le début de l'étape, name: 'avionics' | 'master' | 'alt' | 'pitotHeat' | …, value }`), appliqués par
`Initiation.js` au moyen d'une dépendance nouvelle `setSwitch(name, value)` fournie par `js/sim/Lessons.js` (écrit
`systems.switches[name]`, comme un clic dans la cabine). Le moniteur vole sur des capteurs **vrais** (voir
`trueSensors`, étape 1c) : pendant l'étape Pitot, sa consigne `speed` suit l'IAS vraie, pas l'anémomètre bouché.
Limite dite dans le code et au manuel : les mesures faites au banc avec ce moniteur prouvent que la leçon se joue et se
note, pas qu'elle se vole au panneau partiel (le moniteur voit l'attitude vraie) ; la preuve « au panneau partiel »
serait un pilote de test qui ne lit que `c.readings` (coordonnateur, altimètre, compas) : ajouté au banc si le temps
de l'étape le permet, sinon noté dans « ce qui reste ».

**Tests** : `tests/lessons-pannes.test.js` (banc réaliste `helpers/flight.js` **avec** un `Systems`, un `Failures`
et un `InstrumentReadings` réels branchés par un banc nouveau à écrire dans `tests/helpers/` (avance de `Systems` au
pas, `setSwitch`, pannes) : le moniteur joue la leçon, gestes compris, et obtient la meilleure mention ; une erreur
provoquée par étape fait baisser la note) ; `tests/lesson-tick.test.js` (inchangé) ; e2e `tests/e2e/lecon-pannes.spec.js` (moniteur, étapes,
note, progression, carnet) ; `tests/e2e/initiation*.spec.js` à faire tourner par le chef de séance
(`npm run test:initiation`, `Initiation.js` touché).

Documentation : `manuel.html` : section « Pannes » (fenêtre, déclencheurs, liste par appareil, procédures abrégées et
sources, effet sur les instruments, carnet) et leçon ; `docs/archive/feuille-de-route.md` : section 3, après le lot 10,
inscrire le programme des lots 11 à 19 de `docs/consignes/02-programme-des-lots.md` s'il n'y est pas (il n'y est pas au
06/12/2026), avec l'état du lot 11 ; cartes `.claude/rules/*.md` (modules nouveaux, `__sim.failures`, tests) et
`CLAUDE.md` (une ligne : où sont les pannes) ; compte rendu final (5 à 8 lignes) en tête de ce fichier, avec ce qui
reste « non relu » ou non fait.

**Risques** : `Initiation.js` -> `npm run test:initiation` (chef de séance) ; leçons existantes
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
  faisable par un agent seul (revu à la relecture : étapes 1 et 3 découpées, voir plus bas) ; l'interface vient après tous les effets pour n'avoir qu'une fenêtre à construire.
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

Prises à la relecture du plan par le critique (06/12/2026 ; chaque défaut vérifié dans le code, tous retenus) :

- Carnet : plutôt qu'un champ `iasTrue` (proposé par le critique), les champs actuels (`ias`, `alt`, `vs`, `hdg`,
  `bank`, `pitch`) restent les valeurs vraies, calculées comme aujourd'hui, et les lectures des instruments vont dans
  des champs nouveaux (`iasLu`, `altLu`, `vsLu`, `aiRollLu`, `aiPitchLu`, `dgLu`), écrits seulement quand ils
  s'écartent du vrai. Raison : `FlightReview`, `Debriefing`, le CSV et les vols déjà enregistrés lisent `ias` comme
  vrai ; rien à changer chez eux, aucune « VNE dépassée » fantôme (`FlightReview.js` l. 365-374), vols anciens lus
  sans conversion.
- Rejeu : lectures enregistrées posées telles quelles, `activeAt` pour les voyants seulement (la panne ne compte
  qu'une fois ; `Logbook.applySample` l. 181 pose aujourd'hui `ias` dans le modèle) ; prouvé par un test Node vol
  contre rejeu au même instant, pas seulement par l'e2e.
- « Sans panne, aucun calcul ne change » exigé au bit près : contournement de `PitotStatic` sans panne Pitot ni
  statique (plus de « 0,1 kt près ») ; `tasToCas` non touché, `casFromImpact` et `impactPressure` ajoutés à côté.
  Deux changements sans panne assumés et annoncés : réseau à 28 V (POH p. 7-24) et gyros qui ralentissent à toute
  perte de dépression, arrêt moteur des leçons compris (`Cockpit.js` l. 1001 les fige d'un coup aujourd'hui).
- Volets dissymétriques : `data/C172pAero.js` n'a pas de coefficient de portance ou de roulis des volets (seul
  `Cmdf`) ; la portance vient de `Cessna172.js` (`flapLift`, `flapDrag`, sans source). Le plan passe à un braquage par
  demi-aile (`flapsSide`) qui entre dans le décrochage de chaque demi-aile (`stallAlpha`, `warningAlpha`,
  `_attachedLift`, séparation), `null` par défaut (aucun calcul changé), sous-étape 1d à part.
- R44 : panne hydraulique ajoutée (POH R44 II p. 3-7, relu). Autorotation : la plage 97-108 % n'est pas exigée par un
  test de la panne (ce serait tester `HeliModel`, non réglé dans ce lot) ; mesurée et notée.
- F-15 : sans hydraulique, autorité plancher 0,1 et pilotage aux moteurs **non modélisé** ; réacteur éteint sans lacet
  de poussée dissymétrique (le modèle n'a pas de moment de poussée). Ajouter ces moments toucherait `FlightModel` pour
  le Cessna aussi, sans source relue pour le F-15 : écarté du lot, dit au manuel.
- Panne moteur des leçons : test Node nouveau qui passe par `Failures` et `Systems` réels (`lessons-panne.test.js`
  remplace `failEngine` par une fonction vide).
- Découpage : étape 1 en 1a-1d, étape 3 en 3a-3c (un agent par sous-étape, notes de reprise à chaque fin).
- Réactions : une entrée `GESTURES` par panne du catalogue des trois appareils, geste ou `null` (« aucun geste
  attendu ») explicite, test qui couvre tout le catalogue.
- Démonstration des gestes : par l'étape (`demo(c).gestures`) et une dépendance `setSwitch` d'`Initiation.js` ;
  `InstructorPilot.js` reste pur et inchangé. Le moniteur vole sur des capteurs vrais. Banc Node avec `Systems` à
  écrire dans `tests/helpers/`.
- KAP 140 : capteurs filtrés un par un (altitude et vario statiques, cap du conservateur ; roulis et tangage vrais,
  comme le coordonnateur électrique et l'accéléromètre de l'avion) ; pas de filtrage en bloc.
- Déclencheurs altitude et vitesse : franchissement ; délais en temps de vol seul (`dt > 0`).
- COM en panne : indicateur `com1` / `com2` séparé de `navcom1` / `navcom2` (le récepteur NAV, le VOR, l'ILS et le mode
  NAV du KAP 140 restent).
- Interfaces corrigées d'après le code : `CarbIce.update(dt, { …, forced })` ; panne `generator` du F-15 sur les
  getters et voyants calculés en ligne (pas de `generatorOn` par côté) ; givrage forcé ≈ 15 min jusqu'à l'arrêt
  (`ICING_TIME[3]` = 900 s), dit dans la fenêtre.
- Leçon, étape Dépression : tolérances de l'ACS pilote privé (FAA-S-ACS-6C, Area VIII), choix dit et justifié contre
  l'ACS IFR (FAA-S-ACS-8), qui traite le panneau partiel pour un pilote qualifié IFR.
- Diagnostic continu avec panne : test Node (`anomalies.test.js`, sous-étape 1c ou 1d) et vérification e2e (3c).

Prise à l'étape 1d (10/12/2026) :

- Décrochage dissymétrique : le plan disait « l'aile au moins de volet décroche la première (incidence de décrochage
  plus basse sans volet) ». Contraire aux données des deux modèles : `Cessna172.js` `flapStallAlpha` (« volets à fond :
  l'aile décroche 2° plus tôt », 13° -> 11°), comme l'aérodynamique des volets à fente (CLmax plus haut, incidence de
  décrochage plus basse). Chaque demi-aile décroche donc à l'incidence de son volet et la demi-aile au volet SORTI
  décroche la première (testé : `tests/flaps-split.test.js`) ; avant le décrochage, roulis vers l'aile qui a le moins
  de volet (AFH p. 18-11) ; au décrochage, l'aile au volet sorti perd sa portance et tombe. Aucune donnée n'a été
  changée pour suivre le plan.

Prises à l'étape 3a (10/12/2026) :

- F-15, geste de la panne jetEngine : le plan disait « manette du côté éteint au ralenti » ; le jeu n'a qu'une manette
  des gaz pour les deux réacteurs. Geste relevé : ENG MASTER du côté éteint sur OFF (arrêt carburant de ce côté) ou
  rallumage lancé (ENG CRANK de ce côté), non relu.
- Gestes « recyclés » (C172 : MASTER coupé puis remis ; R44 : ALT coupé puis remis) relevés au retour sur ON ; C172
  « AVIONICS OFF » : les deux interrupteurs avionique du jeu (AVIONIQUE 1 et 2) sur OFF (le 172P de 1981 n'en a qu'un).
- Geste déjà en place au début de la panne (réchauffe déjà mise…) : relevé au premier relevé, `already: true`.
- Fenêtre : un appui sur une panne déplie ses réglages (une à la fois) ; procédure affichée hors de la fenêtre (petite
  fenêtre déplaçable sur l'écran de vol), la fenêtre des pannes se referme ; « Une panne au hasard » gardée secrète
  jusqu'à ce qu'elle parte ; fenêtre grisée hors vol aussi (les pannes sont remises à zéro à chaque départ).
- Disjoncteur CLUTCH du R44 : pas de commande en cabine (aucun modèle 3D touché) ; tuile DISJ. CLUTCH de la tablette
  (catégorie R44) et bouton sous la procédure de la panne clutch (ordinateur), `heliCommand('clutchBreaker')`.
- Batterie et transpondeur du Cessna : aucune check-list dans les sources ; procédure « conseil du jeu », non relue.

Prises à l'étape 3b (10/12/2026) :

- Horloge unique au carnet : les événements des pannes, les gestes et les arrêts moteur sont mis en attente et écrits à
  l'heure du carnet (`S.flightClock`) du pas où ils arrivent (`FlightRecorder.FailureJournal`) ; une panne posée entre
  deux pas (fenêtre) est écrite au pas suivant. Pannes encore actives au début d'un nouveau vol enregistré : écrites à
  t = 0 (`ongoing`).
- Champs « Lu » : enregistrés dès la première panne d'un vol et jusqu'à sa fin, quand la lecture s'écarte du vrai ;
  jamais dans un vol sans panne (départ du parking compris).
- Arrêts moteur dus à une panne : événement `arret` au carnet (note de reprise 2b), rien pour les autres arrêts.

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
- Portance et traînée des volets du 172 (`Cessna172.js` `flapLift` 0,7, `flapDrag` 0,05 : sans source) et leur
  partage moitié par demi-aile.
- R44 : facteur d'autorité des commandes sans hydraulique et vibration de la commande.
- F-15 : plancher d'autorité 0,1 sans aucun circuit hydraulique.
- Délai de 60 s du critère « PITOT HT » de la leçon ; page de l'ACS FAA-S-ACS-6C (Area VIII) pour les tolérances
  ±200 ft, ±20°, ±10 kt, à relever par l'étape 4.

Ajouts de l'étape 1a (marqués « non relu » dans le code) :

- `Systems.js` : tensions `ALTERNATOR_VOLTS` 28,2 V (+0,4 V batterie vide), `BATTERY_VOLTS_FULL` 24 V,
  `BATTERY_VOLTS_EMPTY` 20 V ; capacité utile `BATTERY_AH` 4,8 Ah (réglée pour les ordres de grandeur de l'AFH et de
  l'IFH, pas la capacité nominale) ; courants `AMPS` (base 4 A, feux, phares 3,6 A, avionique 3 et 2 A, démarreur
  100 A ; réchauffe Pitot 6 A = calibre de son disjoncteur, POH p. 7-32, OCR) ; ampèremètre ±60 A ; recharge
  `BATTERY_CHARGE` (inchangée).
- `ATC.js` : `NO_REPLY_GRACE` 10 s avant que le contrôleur signale un transpondeur sans réponse.

Ajouts de l'étape 1b (marqués « non relu » dans le code) :

- `Gyros.js` : ralentissement des toupies (constante de temps 120 s), relance (60 s de l'arrêt au plein régime),
  rigidité perdue sous la moitié du régime, vitesses de dérive (roulis 0,5, assiette 0,2, cap 1 °/s à mi-ralentissement,
  facteur tiré de 0,5 à 1), redressement de l'horizon 0,5 °/s, butées d'écart (roulis 90°, assiette 30°). Mesuré au
  banc : écart < 1° les 10 premières secondes, ~10° (horizon) et ~30° (cap) à 2 min, ~25° et ~70° à 5 min.
- `Systems.js` : pression d'huile qui tombe en 3 s ; serrage après 900 s au ralenti, 180 s plein gaz (mesuré : 183 s
  plein gaz, 268 s à 60 %, 903 s au ralenti) ; +100 °F d'huile jusqu'au serrage ; 172,8 °F d'huile en marche (aiguille
  d'avant le lot 11) ; formule de la pression d'huile selon le régime (aiguille d'avant le lot 11 : ~54 psi au ralenti,
  ~87 psi à 2 400 tr/min) ; jauge SUCTION 5 à 5,2 inHg (aiguille d'avant le lot 11) ; paliers de la panne partielle
  (0,75 et 0,5 ; rugosité 0,3 et 0,6 ; creux des ratés 0,2 par unité de rugosité) ; rugosité d'une magnéto en panne
  (0,2) ; reprise sans démarreur, clé remise sur une bonne magnéto, au-dessus de 300 tr/min d'hélice.

Ajouts de l'étape 1c (marqués « non relu » dans le code) :

- `PitotStatic.js` : table de la prise de secours (POH fig. 5-1 feuille 2 p. 5-9, OCR ManualsLib, scan non relu :
  correspondance colonnes et conditions déduite de l'ordre des en-têtes), prolongée hors de la table (écart
  proportionnel à la vitesse sous le premier point, écart du dernier point au-delà) ; écart de l'altimètre et du vario
  sur prise de secours tiré de la même table (dépression de la cabine) ; retard du vario lu sur les pressions
  `VSI_TAU` 2 s.
- `InstrumentReadings.js` : `PITOT_DEICE_TIME` 30 s de réchauffe tenue pour dégager la glace (compte remis à zéro quand
  la réchauffe est coupée).

Ajouts de l'étape 1d (marqués « non relu » dans le code) :

- `Cessna172.js` : `flapSplitArm` 1,65 m (centre de la portance en plus d'un volet, pris à 0,3 demi-envergure : volets
  de l'emplanture à l'aileron, géométrie non relue) ; `flapSplitYaw` 0,14 rad/s (modèle simplifié : lacet vers le volet
  sorti, ~3,3° de dérapage tenu, celui de la traînée du volet au modèle réaliste par Cnβ du c172p) ; partage de
  `flapLift` / `flapDrag` (sans source) moitié par demi-aile. Mesuré au banc à 70 KIAS, un volet à 30° : ailerons à
  0,79 (simplifié) et 0,89 (réaliste) de leur débattement, ailes à plat (AFH p. 18-11 : « nearly full aileron »).
- `RigidBodyModel.js` : avertisseur sous volets dissymétriques réglé comme sans panne sur l'avion entier (CL au-delà du
  CLmax atteint quand la première demi-aile décroche / `warnLift`) : 6,9 kt avant le premier décollement à 1 kt/s
  (POH p. 4-17 : 5 à 10 kt, appliqué à cette configuration par choix) ; tables c172p de l'aile décrochée (`ClbStall`,
  `ClrStall`, `CnSpin`, `ClDaStall`) indexées sur l'incidence de décrochage moyenne (pas par demi-aile).
- Côté de la prise d'air de l'avertisseur du vrai 172 (bord d'attaque d'une seule aile) et effet des volets sur elle :
  non relus, pas modélisés.

Ajouts de l'étape 2, F-15 (marqués « non relu » dans le code, `JetSystems.js`) :

- Pompes hydrauliques sous pression au-delà de 40 % de N2 (`HYD_PUMP_N2`, seuil d'avant le lot 11 repris) ; PC-1 sur
  le réacteur gauche, PC-2 sur le droit, UTILITY sur les deux (d'après Andrews, source secondaire) ; autorité 1 avec
  PC-1 ou PC-2, 0,6 avec UTILITY seul, 0,1 sans rien (déjà listés) ; sans panne, deux réacteurs éteints laissent
  l'autorité à 1 (comportement d'avant gardé).
- Réacteur éteint par la panne : rallumage au JFS en vol (même lancement qu'au sol : JFS prêt, ENG CRANK, allumage à
  18 % de N2) ; enveloppe de rallumage en vol (altitude, vitesse, moulinet) non relue, pas modélisée.

Ajouts de l'étape 2, R44 (marqués « non relu » dans le code, `R44Systems.js`, `HeliModel.js`) :

- Régulateur en panne : il pousse la poignée vers l'ouverture à 0,1 de sa course par seconde (`GOV_RUNAWAY_RATE` ; le
  pilote la tourne à 0,35 par s aux touches : il le surmonte) ; actif comme le régulateur sain (au-dessus de 80 % moteur).
- Embrayage en panne : capacité des courroies × 0,7 (`CLUTCH_FAILED_CAPACITY`), patinage au-delà de ~3 500 N·m au rotor.
- Hydraulique : autorité du cyclique 0,6 (`HYD_AUTHORITY`, déjà listé) ; vibration ±0,03 de la course du cyclique à
  8 Hz, buffet de la cabine 0,3 (`HYD_SHAKE`, `HYD_SHAKE_HZ`, `HYD_BUFFET`) ; collectif et palonniers inchangés (non
  modélisé : le POH ne dit pas quelles commandes sont assistées dans le texte relu).
- Huile : pression qui tombe en 3 s, serrage après 900 s à charge nulle, 180 s à pleine charge (valeurs du Cessna,
  `Systems.js`, reprises) ; voyant OIL à 25 psi (seuil du manocontact non chiffré, p. 7-25 ; pris au minimum du POH au
  ralenti, section 2) ; aiguille de pression d'huile d'avant le lot 11 (`R44Model.js`, ~75 psi au-delà de 2 000 tr/min,
  non relue) gardée et multipliée par la pression restante.

Ajouts de l'étape 3a (marqués « non relu » dans le code, `FailureReactions.js`, `FailureProcedures.js`) :

- Seuils des gestes relevés (ce qui distingue un geste d'un tremblement de la commande) : gaz réduits de 10 % de la
  course (ou ralenti 2 %), mixture touchée 5 %, collectif du R44 baissé de 10 % (ou en bas 5 %), ailerons contrés au
  tiers (plan), demi-cran de volets ; tolérance de ±5 kt autour de 65 KIAS (panne moteur du Cessna).
- F-15 : tous les gestes et conseils (procédures non publiques) ; Cessna batterie et transpondeur : conseils du jeu.
- Étapes des procédures marquées « (jeu) » : pas dans la source citée (ex. volets bloqués : levier ramené sur la
  position des volets ; Pitot : voler à l'assiette et à la puissance connues).

Ajouts de l'étape 4 (leçon « Pannes », `js/lessons/pannes.js`, marqués « non relu » dans le code) :

- Tolérances de l'ACS relevées (FAA-S-ACS-6C, novembre 2023, PDF de la FAA lu) : PA.VIII.A.S2 p. 46 (±200 ft, ±20°,
  ±10 kt), PA.VIII.B.S2/S3 p. 47 (montées et mise en palier), PA.VIII.D.S1 p. 49 (virage au taux standard, sortie ±10°) ;
  ±10 kt appliqué à la montée au badin givré (choix de la leçon).
- Ordre des gestes de la panne d'alternateur : POH 172P p. 3-9 (OCR ManualsLib, scan non relu) ; équipement
  « nécessaire » gardé après le délestage (avionique 1, feux) : choix du jeu (AFH p. 18-14, relu, sans liste).
- Délai de 60 s du critère PITOT HT (déjà listé) ; 75 KIAS de montée (entre Vx et Vy, choix de la leçon) ; 2 min de
  panneau partiel, 5 s avant de mesurer la tenue après une panne, ALT tenu coupé 2 s : choix de la leçon.

## État

À cocher par chaque étape ; notes de reprise en dessous (ce qui est fait, commits, ce qui reste, pièges rencontrés).

- [x] Carte du code (`docs/lot-11-carte.md`, 5e4db12)
- [x] Sources des pannes (`docs/lot-11-sources.md`, adff044)
- [x] Plan (ce fichier)
- [x] Plan relu (défauts du critique traités, section « Décisions »)
- [x] Étape 1a. Noyau et électricité (alternateur, batterie, 28 V, radios, transpondeur)
- [x] Étape 1b. Dépression, gyros, moteur (et panne moteur des leçons)
- [x] Étape 1c. Pitot-statique, lectures des instruments, capteurs du KAP 140, carnet
- [x] Étape 1d. Volets (bloqués, dissymétriques)
- [x] Étape 2. F-15C et R44
- [x] Étape 3a. Procédures, réactions, fenêtre
- [x] Étape 3b. Carnet, débriefing, rejeu
- [x] Étape 3c. Tests de bout en bout
- [x] Étape 4. Leçon « Pannes », manuel, feuille de route, cartes
- [ ] Chef de séance : `npm run test:initiation`, `npm run check:full`, rebase sur origin/main, `tools/version.sh`,
      `npm run fusion -- chantier/lot-11-pannes`

Notes de reprise :

- 06/12/2026 14 h 35 (arrêt du PC) : étude faite (carte, sources) ; workflow arrêté pendant le plan.
- 06/12/2026 : plan écrit. Prochaine étape : étape 1, en commençant par `js/Failures.js` et `tests/failures.test.js`.
- 06/12/2026 : plan relu (18 défauts du critique, tous vérifiés et retenus). Prochaine étape : 1a.
- 10/12/2026 : étape 1a faite. Commits : 3348049 (premier jet, interrompu), ef7f976 (relu contre le plan, terminé,
  branché). Fait : `js/Failures.js` (catalogue C172 complet, déclencheurs, événements, `activeAt`) ; branchement dans
  `simulator.js` (un seul objet `failures`, `systems.failures` des trois appareils, `startFailures(groundY)` appelé
  par `applySpawnState` de `js/sim/SpawnChoice.js` à chaque départ et après la touche R, qui finit le vol ; catalogue
  par `AIRCRAFT_LOOP[type].failures`, `'c172'` seul pour l'instant ; `failures.tick` dans `systemsTick` avant
  `systems.update`, pas nul sans physique ; graine `FAILURE_SEED` en mode test ; `S.failures`, `S.startFailures`) ;
  alternateur, batterie (charge d'avant rendue à la remise en état), 28 V, autonomie selon la charge (tout allumé
  ~11 min, délesté ~41 min), ampèremètre (`Systems.amps`, `ammeterNeedle`, lu par `Cockpit.js`) ; `Avionics.powered`
  `com1` / `com2` / `xpdr` ; écran COM éteint sous la panne (`Panel172._displayState`, `com1Powered` de
  `NavRadios`) ; contrôle par la COM du micro et `ATC.setTransponderReply` (`AtcWindow.syncRadios`). Tests :
  `tests/failures.test.js`, `tests/failures-c172.test.js`, `tests/atc-transponder.test.js` ; `npm run check` vert
  (637 tests). Changement sans panne de plus que le 28 V : ampèremètre sur batterie seule en décharge selon la charge
  (0,38 du cadran fixe avant), et autonomie de la batterie moteur arrêté MASTER sur ON (~22 min feux et avionique
  allumés, 43 min avant) : suite de l'autonomie selon la charge annoncée au plan.
  Reste pour la suite : rien de l'étape 1a ; `Cockpit.js`, `Panel172.js`, `simulator.js` touchés -> check:full
  (chef de séance). Pièges : (1) l'horloge des événements est `Failures.time` (somme des pas de physique), pas
  `S.flightClock` du carnet, qui avance aussi pendant un crash : l'étape 3b doit les accorder (passer l'horloge du
  carnet dans `truth` ou noter l'écart) ; (2) `applySpawnState` est aussi rappelé par l'événement `reset` de
  `controls` alors que l'avion peut être en l'air (départ en vol) : la hauteur du sol vient de `spawnAt`
  (`spawnGroundY`), jamais de la position au moment de l'appel ; (3) la consommation des moteurs des volets (AFH
  p. 18-13) n'est pas comptée dans `loadAmps` (Systems ne voit pas les volets bouger) : à ajouter avec l'étape 1d si
  utile ; (4) `Radio.js` (voix entre joueurs) ne dépend d'aucune alimentation ni panne : laissé tel quel (rien de
  nouveau envoyé en multijoueur). Aucun fichier de la liste de `npm run test:initiation` touché à l'étape 1a sauf
  `js/ATC.js` (commit 3348049 : `setTransponderReply` et le rappel du contrôleur).
- 10/12/2026 : étape 1b faite. Commit : 2dc1cd1 (code et tests) ; ce commit de notes. Fait : `js/Gyros.js` (pur,
  `update(dt, { vacuum, roll, pitch, heading, random })`, `indicate(roll, pitch, heading)`, `healthy`, `reset(spin)` ;
  degrés), avancé dans `systemsTick` après `systems.update` (Cessna seul, `aircraftLoop().pistonEngine`), graine
  `GYRO_SEED` en mode test (tirée par `startFailures`), remis par `applySpawnState` (`S.gyros.reset`, 0 au parking,
  1 sinon) ; lu par `Cockpit.js` (`state.gyros` de `HudState.cockpitState`, `null` au rejeu : comportement d'avant) et
  par `autopilotSensors` (cap du conservateur, donc aussi `dgHeading` de l'initiation) ; toupies saines : valeurs
  vraies telles quelles. `Systems.js` : `vacuum`, `magneto` (`side`), `engine`, `enginePartial` (`level`),
  `oilPressure` (états `oilPressure`, `oilDamage`, `oilOverheatF` ; getters `suctionInHg`, `oilPsi`, `oilTempF` ;
  `stopReason` `'magneto'` et `'huile'`), `carbIce` (`forced` de `CarbIce.update`) ; fonctions exportées
  `oilPressureNeedle`, `needleToOilPsi` (lues par la cabine). Panne moteur des leçons : `lessonEngineFailure(failures)`
  de `Failures.js` donne `setEngineFailure` / `engineFailed` à l'initiation (cause `'lecon'`), `Systems.update`
  l'applique ; `lessons.lessonEngineFailed` et le bloc d'`updateAutopilot` supprimés ; `endLessonSetup` :
  `failures.repairAll('lecon')` ; `setup.engine === false` : panne posée après `spawnAt` (qui remet les pannes à
  zéro) ; `__sim.engineFailed` = `failures.failed('engine')`. Tests : `tests/gyros.test.js`,
  `tests/lessons-engine-failure.test.js` (nouveaux), `tests/failures-c172.test.js`, `tests/carb-icing.test.js`
  (ajouts) ; `npm run check` vert (653 tests). Mesures : magnéto en panne sur BOTH, chute de 71 tr/min à ~1 790
  tr/min (POH p. 4-7 : 125 au plus) ; panne partielle plein gaz à l'arrêt 2 358 -> 2 001 (légère) -> 1 599 (forte).
  Changements sans panne : (1) toute perte de dépression passe par `Gyros.js` (annoncé) : moteur arrêté, gyros qui
  ralentissent puis dérivent au lieu d'être figés ; après une relance, le conservateur garde l'écart pris (avant : il
  revenait d'un coup au cap vrai) ; départ du parking : toupies arrêtées, relancées en 60 s au démarrage, l'horizon se
  redresse ensuite (un roulage dans les 30 premières secondes décale le conservateur) ; (2) panne moteur des leçons : la
  clé revient sur BOTH après un appui sur START (elle restait sur START), le reste identique (arrêt au même pas qu'avant :
  la puissance nulle passe au modèle au même `systemsTick`). Systèmes sans panne : sorties identiques au bit près
  (test). Fichiers de `npm run test:initiation` touchés : aucun (`Initiation.js` inchangé : la panne passe par les
  dépendances données par `simulator.js`) ; `Cockpit.js` et `simulator.js` touchés -> check:full (chef de séance) ;
  e2e `lecon-panne-*.spec.js` à garder verts (lisent `__sim.engineFailed`).
  Reste pour la suite : rien de l'étape 1b. Pour 1c : le cap du KAP 140 suit déjà `Gyros.js` (rien à refaire) ; les
  lectures « horizon » et « conservateur » d'`InstrumentReadings` sont `gyros.indicate(...)` (+ `aiOffset` et
  `dgOffset` comme dans la cabine) ; le carnet (`aiRollLu`, `dgLu`…) doit écrire ces lectures quand `!gyros.healthy` ;
  `tests/anomalies.test.js` (ajout prévu en 1c/1d) doit couvrir les arrêts `'magneto'`, `'huile'`, `'panne'`.
  Pièges : (1) une remise à zéro par `controls.reset` (touche R, crash) pendant une leçon remet aussi les pannes à
  zéro (nouveau vol, décision de 1a) : la panne moteur d'une leçon ne survit plus à la touche R (avant, le drapeau
  restait jusqu'à la fin de la leçon) ; aucune leçon ne continue après un R, à vérifier en 3c si besoin ; (2) le rejeu
  passe `gyros: null` à la cabine : gyros figés sans dépression comme avant, les lectures enregistrées viendront en 3b ;
  (3) `Gyros.update` ne tire au hasard qu'à la perte de dépression (pas à chaque pas) : même suite à toute cadence pour
  une même graine ; (4) la reprise de la magnéto (hélice > 300 tr/min) se fait dans `Systems._engineFailures`, appelée
  seulement avec un module de pannes branché.
- 10/12/2026 : étape 1c faite. Commit : 120626f (code et tests) ; ce commit de notes. Fait : `js/PitotStatic.js` (pur :
  pannes `pitot` et `static`, prise de secours `switches.altStatic` d'après la table du POH fig. 5-1 f. 2 ; contournement
  sans panne ni prise de secours : aucune pression calculée) ; `js/InstrumentReadings.js` (pur : filtre unique ; avance
  les toupies de `Gyros.js` à la place de l'ancien `gyros.update` de `systemsTick`, mêmes arguments, et les expose par
  `instrumentReadings.gyros`, même interface `healthy` / `indicate`, horizon ou conservateur bloqué compris ; instrument
  bloqué `asi`, `alt`, `vsi`, `ai`, `dg`, `tach` ; givre du Pitot dégagé par PITOT HT tenue 30 s, événement `fin` de
  cause `'rechauffe'` ; `sampleFields` pour le carnet ; `replay(sample)` ; fonctions pures `autopilotSensorValues` et
  `trueSensorValues`) ; `Atmosphere.js` : ajouts `impactPressure`, `casFromImpact`, `impactFromCas` (tasToCas
  inchangé). Branchements : `simulator.js` (lectures avancées dans `systemsTick`, Cessna seul ; remises par
  `startFailures` ; `liveReadings()` null au rejeu ; `autopilotSensors` : altitude et vario sur la statique du KAP 140,
  cap du conservateur par `instrumentReadings.gyros`, roulis, assiette, ias, tas vrais ; moniteur : `trueSensors` ;
  dépendance `altimeterFt` de l'initiation = altimètre lu ; accesseur `S.instrumentReadings`), `HudState` (cabine et
  HUD extérieur : IAS, altimètre, vario, compte-tours lus ; `trueSpeed` pour la pluie du pare-brise ; `tachRpm`),
  `Cockpit.js` (compte-tours bloqué, pluie sur l'IAS vraie), `Logbook.flightSample` (champs « Lu »). Tests :
  `tests/pitot-static.test.js`, `tests/instrument-readings.test.js` (nouveaux), `tests/atmosphere.test.js`,
  `tests/anomalies.test.js` (24 cas : chaque panne du catalogue C172, les 6 instruments, Pitot « insectes » en descente
  jusqu'à la pression d'impact nulle, statique avec prise de secours) ; `npm run check` vert (667 tests).
  Changements sans panne : aucun (lectures null, valeurs des lecteurs au bit près, testé ; ordre et arguments des
  toupies inchangés). Fichiers de `npm run test:initiation` touchés : `js/Atmosphere.js` (ajout seul de trois fonctions,
  aucun calcul existant changé) ; `Initiation.js` non touché (l'altimètre lu lui arrive par la dépendance `altimeterFt`
  de `simulator.js`, le cap du conservateur par `dgHeading`, comme avant). `simulator.js`, `HudState`, `Cockpit.js`
  touchés -> check:full (chef de séance).
  Écarts au plan (choix de 1c) : lectures en unités des lecteurs d'avant (m/s, m, m/s, tr/min) et null = « valeur
  vraie » au lieu de `iasKt` / `altimeterFt` / `vsFpm` toujours remplis (seul moyen d'avoir les valeurs au bit près par
  image : la cabine et le HUD lisent des valeurs interpolées à chaque image, les lectures en panne viennent du pas de
  physique) ; `PitotStatic.update(dt, truth, { pitot, static, altStatic })` prend la CAS et l'IAS du modèle (pas la TAS)
  et applique l'erreur de position comme une erreur de la prise statique ; un altimètre ou un vario bloqué au tableau ne
  touche pas le KAP 140 (sa propre prise statique) ; le HUD extérieur garde le cap vrai (il ne montrait pas le
  conservateur avant le lot 11).
  Reste pour la suite : (1) étape 3b : `FlightRecorder.record` ne garde que `FIELDS` : les champs « Lu » écrits par
  `flightSample` sont perdus tant que 3b ne les ajoute pas (colonnes facultatives, absentes du CSV sans panne,
  interpolées par `sampleAt`, cap par le plus court chemin) ; brancher `instrumentReadings.replay(sample)` dans
  `Logbook.applySample` et `replay(null)` à la fin du rejeu, puis donner `instrumentReadings.gyros` à la cabine au rejeu
  (aujourd'hui `HudState` passe `gyros: null` et les lectures vraies au rejeu) ; (2) étape 4 : `Initiation._context`
  (`c.readings`, `c.failures`, `c.trueIas`) pas encore ajouté (pas nécessaire en 1c : `c.speedKt` reste l'IAS vraie,
  `c.altitudeFt` et `c.dg` sont déjà les lectures) ; (3) étape 3c : `__sim.state` ne montre pas encore les lectures
  (IAS lue) : passer par `S.instrumentReadings.readings`.
  Pièges : (1) un accesseur du bloc S doit être de la forme `get x() { return y; }` (`tools/verifier-installations.mjs`) :
  d'où `S.instrumentReadings` et le test du rejeu dans `HudState` ; (2) le vario lu sur les pressions a son propre
  retard (`VSI_TAU`) en plus du lissage de la cabine ; (3) une remise en état de `pitot` ou `static` rend aussitôt la
  lecture vraie (contournement) ; (4) les toupies sont avancées par `InstrumentReadings.update` : ne plus appeler
  `gyros.update` ailleurs (double avance).
- 10/12/2026 : étape 1d faite. Commit : f6c0afa (code et tests) ; ce commit de notes. Fait : `Systems.js` (`flapsPowered`
  faux sous `flapsJam` ; getter `flapJammedSide` sous `flapsSplit`, 0 gauche, 1 droite, `params.side` = côté du volet
  FIGÉ, défaut du catalogue : gauche), copié dans le modèle par `systemsTick` (`simulator.js`, une ligne ;
  `tools/verifier-installations.mjs` vert). `FlightModel.js` : `flapsSide` (null par défaut), `flapJammedSide`,
  `_moveFlaps` (partagé par les deux modèles : volet figé, l'autre suit le levier, `flaps` = moyenne ; remise en état :
  ils se rejoignent puis `flapsSide = null` ; `flaps` posé de l'extérieur : les deux repartent de là, `_flapSides()`
  rend null si la moyenne ne correspond plus, d'où rien à faire au rejeu), `stallAlpha(flaps)`,
  `_liftCoefficient(alpha, stalled, flaps)`, décrochage par demi-aile `_splitStall` (aile qui tombe : celle qui a
  décroché seule, mêmes tirages), part du volet au bras `flapSplitArm`, lacet `flapSplitYaw`, `nearStall` sur la
  première demi-aile. `RigidBodyModel.js` : `stallAlpha`, `warningAlpha`, `_attachedLift`, `_liftCoefficient` avec un
  braquage ; décollement de chaque demi-aile à l'incidence de son volet ; Cl de la différence de portance des deux
  demi-ailes (volet et décollement qu'il avance) à l'incidence de l'avion, effacé aux grandes incidences comme le
  mélange CLpost ; Cn de la traînée du volet ; avertisseur `_firstWarningAlpha` ; buffet de la demi-aile la plus proche
  de son CLmax. Tests : `tests/flaps-split.test.js` (nouveau, 10 cas : empreinte SHA-256 de deux vols complets sans
  panne identique à celle du commit 975df2b, `tests/helpers/flaps-fingerprint.js` ; volet figé et remise en état ;
  roulis et lacet ; 70 KIAS compensable ; décrochage dissymétrique dans les deux sens), `tests/failures-c172.test.js`
  (flapsJam, flapsSplit par Systems et Failures, modèle branché comme `systemsTick`), `tests/anomalies.test.js` (levier
  sorti à 30° sous les deux pannes de volets) ; `npm run check` vert (679 tests). Changements sans panne : aucun
  (empreintes au bit près ; perf-c172, flight-regression, decrochage-realiste, flying-qualities, frame-rate,
  interpolation verts sans changement). Fichiers de `npm run test:initiation` touchés : `js/FlightModel.js`,
  `js/RigidBodyModel.js`, `js/Cessna172.js` (ajout de deux constantes) -> `npm run test:initiation` (chef de séance) ;
  `simulator.js` touché -> check:full (chef de séance).
  Reste pour la suite : (1) animation : le modèle 3D du Cessna n'a qu'une pièce `flaps` pour les deux volets (pivot
  `flapLeft` seul, `C172Model.js`) : les volets restent montrés au braquage moyen ; montrer chaque volet demande de
  couper la pièce en deux au chargement (`C172Model.js`, rendu -> check:full) : non fait ; (2) carnet et rejeu (3b) :
  `flapsSide` n'est pas enregistré (le rejeu montre `flaps`, la moyenne, et le modèle ignore alors `flapsSide`) ;
  (3) courant du moteur des volets (AFH p. 18-13 : il consomme beaucoup) non compté dans `loadAmps` : aucun chiffre
  relu (seul le disjoncteur FLAP de 10 A, POH p. 7-10, OCR) et le compter changerait l'autonomie sans panne ;
  (4) fenêtre (3a) : libellé du paramètre `side` à écrire « volet figé : gauche / droit » ; procédure AFH p. 18-11
  (rentrer, contrer) déjà au plan.
  Pièges : (1) l'ordre des multiplications de la portance d'une demi-aile ne doit pas changer (au bit près : un
  regroupement des facteurs change l'empreinte) ; (2) au banc, un modèle sans pilote qui vole 15 s volets en mouvement
  à 300 m peut s'écraser et figer tout ensuite (`step` ne fait plus rien) : bancs des volets à 1 500 m ; (3) la panne
  agit au pas suivant son déclenchement (copie dans le modèle après le pas des systèmes, comme `systemsTick`) : un pas
  de mouvement des volets en plus, à attendre dans les tests ; (4) avec un volet à 30° et sans palonnier, le modèle
  réaliste ne tient pas les ailes à 70 KIAS (lacet inverse des ailerons à fond, Cnδa) : le pilote coordonne au
  palonnier (AFH : commandes croisées) ; le test de compensation coordonne.
- 10/12/2026 (arrêt demandé par Milan) : étape 2a (F-15) faite, ec6f986, `npm run check` vert (687 tests). Reste :
  étape 2b (R44 : engine, hydraulic, governor, clutch, alternator, oilPressure ; tests/failures-r44.test.js ; empreinte
  par tests/helpers/aircraft-fingerprint.js), puis 3a, 3b, 3c, 4, et le chef de séance (test:initiation, check:full,
  rebase, version.sh, fusion).
- 10/12/2026 : étape 2b (R44) faite, étape 2 cochée. Commit : 273fd6a (code, tests, mesures, « Non relu », feuille de
  route) ; ce commit de notes. Fait : catalogue R44 de `js/Failures.js` (`engine`, `governor`, `clutch`, `hydraulic`,
  `alternator`, `oilPressure`, mêmes id que le Cessna ou le F-15 pour `engine`, `alternator`, `oilPressure`,
  `hydraulic` : entrées à part, une par appareil) ; `AIRCRAFT_LOOP.r44.failures = 'r44'` et `buffet` (secousses de la
  cabine sous la panne hydraulique) ; message à l'arrêt (`heliSystems` `stop`, `stopReason` `'panne'` ou `'huile'`).
  `R44Systems.js` : `_failed(id)`, `stopReason`, `_stop(reason)`, `hydraulics`, `controlAuthority` (copiée dans le
  modèle par la ligne de `systemsTick` posée à l'étape 2a, rien à ajouter), `oilPressure`, `oilDamage`, `oilPsi`,
  `clutchBreaker` (disjoncteur CLUTCH : enfoncé par défaut, tiré = ni vérin ni voyant), voyants CLUTCH, ALT et OIL par
  les pannes, démarrage refusé (messages des pannes en tête de `_startFailure`). `HeliModel.js` : `_hardControls`
  (cyclique borné puis × `controlAuthority`, vibration, `buffet`), appelé seulement si `controlAuthority !== 1`.
  `R44Model.js` : manomètre d'huile lu dans `oilPsi`. Tests : `tests/failures-r44.test.js` (10 cas) ; `npm run check`
  vert (697 tests). Changements sans panne : aucun (empreinte du vol R44 au banc identique à celle de ea61af4, module de
  pannes branché ou non ; heli-model, r44-systems, perf-c172, flight-regression, failures-f15 verts sans changement).
  Fichiers de `npm run test:initiation` touchés : aucun (`HeliModel.js` n'est pas dans la liste) ; `simulator.js` et
  `R44Model.js` (cabine) touchés -> check:full (chef de séance) ; `tools/verifier-installations.mjs` vert.
  Reste pour la suite : (1) 3a : aucune commande en cabine pour le disjoncteur CLUTCH (`clutchBreaker`), le geste
  « disjoncteur CLUTCH tiré » des réactions en dépend (à brancher dans `R44Model.js` ou la fenêtre, rendu -> check:full)
  ; procédures du R44 : POH p. 3-2 (moteur), 3-7 (régulateur, hydraulique), 3-8 (OIL), 3-9 (CLUTCH), 3-10 (ALT) ;
  (2) 3b : `stopReason` du R44 et pannes au carnet comme pour les autres appareils ; (3) feuille de route : écarts du
  modèle de l'hélicoptère relevés (autorotation collectif en bas ~134 %, lacet tardif), hors lot (corrigés au lot 14,
  E1 et E2).
  Pièges : (1) le hook `commit-msg` réécrit (zone `divers`, titre coupé) toute première ligne de plus de 100
  caractères : titre court ; (2) l'autorité est copiée après le pas des systèmes : prise par le modèle au pas suivant
  la panne (un pas à attendre dans les tests) ; (3) l'embrayé interdit déjà tout démarrage en vol (`_startFailure` :
  « Embrayé : débrayez ») : le refus de rallumage par la panne ne se voit qu'au sol, débrayé (test au sol) ; (4) juste
  après l'arrêt du moteur, le moteur qui ralentit entraîne encore le rotor un instant (inertie) : la roue libre se juge
  une fois le moteur sous le régime du rotor ; (5) la vibration du cyclique est un sinus déterministe (aucun tirage :
  `model.random` non touché, mêmes suites de rafales et d'anneaux tourbillonnaires).
- 10/12/2026 : étape 3a faite. Commit : 8967560 (code et tests) ; ce commit de notes. Fait : `js/FailureProcedures.js`
  (pur : `PROCEDURES[appareil][id]`, `procedureFor`, `READINGS`, `READING_LABELS` ; titre et étapes fr / en, source
  avec page, degré de lecture relu / OCR / non relu, `publicProcedure` faux pour le F-15, `controls` : commandes du jeu
  proposées sous la procédure, R44 clutch -> `clutchBreaker`) ; `js/FailureReactions.js` (pur : `GESTURES[appareil][id]`
  geste ou null, `gestureFor`, `NO_GESTURE`, `observe(appareil, { systems, model, avionics, iasKt })`, classe
  `FailureReactions` : `start` / `stop` / `handle(event)` / `update(t, état)` -> `{ t, id, gesture, delay, already }`,
  `records`, `reset`) ; `js/FailuresWindow.js` (`FailuresWindow`, `ProcedurePanel`, parties pures `buildTrigger`,
  `describeArmed`, `formatDuration`, `paramName`, `paramValue`) ; `js/sim/FailuresUi.js` (`installFailuresUi(S)` juste
  après `installPeripherals` : `failuresWindow`, `procedure`, `openFailures`, `toggleFailures`, `repairAll` ; accesseur
  `S.failuresUi`) ; `index.html` (bouton `#pannes` du menu Commandes, `<dialog id="pannes-dialog">`, panneau
  `#pannes-procedure` dans `#simulator`) ; `css/04-fenetres.css` (règles `pannes-*`) ; tablette (`PANNES…` en SOL >
  AVION, `DISJ. CLUTCH` en SYSTÈMES > R44) ; `R44Systems.toggle('clutchBreaker')` et `heliCommand('clutchBreaker')`
  (PilotKeys) ; périphériques `failuresWindow` (ouvre / ferme, même fenêtre ouverte) et `repairAll` (GamepadMapping,
  Peripherals) ; `window.__sim.failures` (catalog, arm, trigger, repair, repairAll, failed, active, armed, events, time,
  openWindow, windowOpen, procedureShown). Tests : `tests/failure-procedures.test.js`, `tests/failure-reactions.test.js`,
  `tests/failures-window.test.js` (nouveaux), `tests/gamepads.test.js` (ajout) ; `npm run check` vert (712 tests) ;
  `tools/verifier-installations.mjs` vert. Page chargée dans Chromium par un script jetable (hors dépôt, pas un test) :
  fenêtre par le vrai bouton du menu Commandes, alternateur « maintenant », Pitot « après 5 s » cause insectes, volet
  figé gauche / droit, anglais, procédure, tout remettre en état, R44 et disjoncteur CLUTCH par la procédure, profil
  étroit tactile (390 px) : zéro erreur console, zéro erreur de boucle. Changements sans panne : aucun (aucun fichier
  du modèle de vol touché). Fichiers de `npm run test:initiation` touchés : aucun ; `index.html`, `css/`,
  `simulator.js` touchés -> check:full (chef de séance).
  Reste pour la suite : (1) 3b : brancher `FailureReactions` (une instance par vol, `reset` dans `startFailures`,
  `failures.onEvent((e) => reactions.handle(e))`, `reactions.update(failures.time, observe(type, { systems, model:
  controls.model, avionics, iasKt: vraie }))` dans `systemsTick` après `failures.tick`), écrire au carnet
  `event(t, 'reaction', …)`, libellé du geste (`gestureFor(…).label`) et `NO_GESTURE` au débriefing ; (2) 3c, à
  tester dans la vraie page : Commandes > Pannes par les vrais boutons (`#commandes .menu-titre` puis `#pannes` ; barre
  affichée après le départ), lignes `[data-panne="id"]` (`.pannes-nom` déplie, `select[name="declencheur"]`,
  `input[name="valeur"]`, `select[name="sens"]`, `select[name=<paramètre>]`, `.pannes-armer`, `.pannes-desarmer`,
  `.pannes-reparer`, `.pannes-procedure`, `.pannes-etat`), `#pannes-tout-reparer`, `[data-pannes-langue]`, procédure
  `#pannes-procedure` (`.pannes-commande` : disjoncteur CLUTCH) ; fenêtre grisée pendant une leçon (`#pannes-avis`,
  classe `pannes-verrou`) et hors vol ; tuile PANNES… dans le profil iPad ; iPhone (WebKit) : fenêtre ouverte sous le
  budget mémoire ; multijoueur : rien de nouveau envoyé ; F-15 et R44 : une panne chacun par la fenêtre ; zéro erreur
  console ; périphérique simulé : bouton `failuresWindow` ouvre puis referme.
  Pièges : (1) règles générales de la page (`p` en retrait et justifié, `li` bleu : `css/01-page-vol.css`) : remises
  à zéro pour la fenêtre et la procédure ; (2) le panneau de procédure restait par-dessus le hangar : refermé dès
  qu'on n'est plus en vol (`shownWhen`, deux fois par seconde tant qu'il est montré) ; (3) Échap replie la barre de
  menus : pour ouvrir Commandes, cliquer `#commandes .menu-titre` sans Échap ; (4) une `dialog` ouverte coupe le
  pilotage aux périphériques (`updateGamepads`) : seule la fonction `failuresWindow` est lue avant ce test, pour
  refermer la fenêtre ; (5) chemins Git Bash : passer `C:/…` aux scripts Node, pas `"$PWD"` ; (6) une commande Bash
  entre guillemets doubles avec des accents graves (Markdown) fait des substitutions : scripts d'aide par fichier.
- 10/12/2026 : étape 3b faite. Commit : f398de1 (code et tests) ; ce commit de notes. Fait : `js/FlightRecorder.js`
  (colonnes facultatives `OPTIONAL_FIELDS` : `iasLu`, `altLu`, `vsLu`, `aiRollLu`, `aiPitchLu`, `dgLu`, `rpmLu`,
  `flapsLeft`, `flapsRight`, écrites seulement quand elles ont une valeur, au CSV seulement si un échantillon les a ;
  `sampleAt` les interpole, valeur vraie `TRUE_OF` de l'échantillon qui ne les a pas, `dgLu` par le plus court chemin ;
  classe `FailureJournal` : événements `panne` { id, action, cause, params (, ongoing) }, `reaction` { id, gesture,
  delay, already }, `arret` { reason (, side) } mis en attente et écrits par `flush(t)` à l'heure du carnet) ;
  `js/sim/Logbook.js` (journal abonné à `S.failures.onEvent`, `start` au début de chaque vol enregistré avec les
  pannes encore actives, `flush(S.flightClock)` à chaque pas et en fin de vol ; champs « Lu » seulement si
  `journal.seen` et Cessna ; `flapsSide` enregistré ; `applySample` : `instrumentReadings.replay(s)`,
  `failures.replayActive(replay.player.failuresAt(s.t))`, `flapsSide` rejoué ; `startReplay` : lectures et pannes du
  rejeu vides, `stopReplay` : `replay(null)`, `replayActive(null)` ; textes des pannes au rejeu ; `noteReaction`,
  `noteEngineStop`) ; `simulator.js` (`failureReactions` : une instance, `failures.onEvent` -> `handle`, `reset` dans
  `startFailures`, relevé dans `systemsTick` après `systems.update` si `waiting`, `observe(failures.aircraft, …)` ;
  `noteFailureStop` dans les écouteurs `stop` des trois systèmes ; accesseur `S.failureReactions`) ; `js/Failures.js`
  (`replayActive(map)` : `failed` / `params` lisent les pannes de l'instant rejoué ; `activeAt` ignore les événements du
  carnet autres que `panne`) ; `js/Replay.js` (`failureEvents`, `failuresAt(t)`) ; `js/InstrumentReadings.js`
  (`replay(null)` remet les lectures à null) ; `js/FailureReactions.js` (`waiting`) ; `js/sim/HudState.js` (cabine et
  HUD lisent `S.instrumentReadings` aussi au rejeu, toupies du rejeu données à la cabine) ; `js/FlightReview.js`
  (`failureLabel`, `failureParamsText`, `failureEventText`, `failureReport` : relevé sans pénalité ; `review()`
  inchangé) ; `js/Debriefing.js` (liste `#debrief-pannes` en tête, marqueurs « Panne » sur les courbes et la carte,
  `chartSeries` : courbes lues superposées) ; `index.html` (`<div id="debrief-pannes" hidden>`), `css/09-…` (règles
  `#debrief-pannes`, `.debrief-panne-*`) ; `window.__sim.failures.reactions` et `.readings`. Tests :
  `tests/replay-failures.test.js` (nouveau, 3 cas), ajouts à `tests/flight-recorder.test.js` (3), `tests/replay.test.js`
  (1), `tests/flight-review.test.js` (4) ; `npm run check` vert (723 tests) ; `tools/verifier-installations.mjs` vert.
  Page chargée dans Chromium par un script jetable (hors dépôt, pas un test) : Cessna en vol, vacuum + Pitot (insectes)
  puis statique par `__sim.failures.trigger`, fin du vol : événements `panne` au carnet, colonnes « Lu » présentes,
  débriefing avec la liste des pannes, IAS et altimètre lus superposés, marqueurs ; rejeu à t + 5 s après la statique :
  `failed('vacuum')` et `failed('static')` vrais, lectures du rejeu posées (HUD : IAS lue 118 kt, altimètre figé) ;
  sortie du rejeu : pannes et lectures du vol rendues ; zéro erreur console, zéro erreur de boucle.
  Changements sans panne : aucun (vol sans panne : aucune colonne « Lu » (avant, `flightSample` les donnait déjà mais
  l'enregistreur les jetait ; elles ne sont plus calculées sans panne), aucun événement de plus, en-tête du CSV
  identique (testé) ; rejeu d'un vol sans panne : lectures nulles, toupies « saines », mêmes branches de la cabine
  qu'avant). Changement de comportement au rejeu d'un vol avec panne voulu : voyants et état des systèmes montrés
  d'après les pannes de l'instant rejoué (avant : l'état du vol en cours au lancement du rejeu).
  Écarts au plan : (1) horloges : événements mis en attente et écrits à l'heure du carnet du pas où ils arrivent (une
  panne posée entre deux pas, fenêtre Pannes : au pas suivant, 1/120 s plus tard), plutôt que de passer l'horloge du
  carnet aux pannes ; (2) champs « Lu » enregistrés dès la première panne du vol et jusqu'à la fin (pas seulement
  pendant la panne : le conservateur garde l'écart pris après une panne de dépression remise en état), jamais dans un vol
  sans panne (un départ du parking, toupies arrêtées, n'en écrit pas : avant, le plan les écrivait dès que les toupies
  s'écartaient) ; (3) événement `arret` en plus (note 2b : `stopReason` au carnet), seulement pour les arrêts des
  pannes ; (4) liste « Pannes » du débriefing en français seulement, comme le reste du débriefing.
  Fichiers de `npm run test:initiation` touchés : aucun. `index.html`, `css/`, `simulator.js`, `HudState` touchés ->
  check:full (chef de séance).
  Reste pour la suite : (1) 3c, à vérifier dans la vraie page par les vrais boutons : Commandes > Pannes en vol,
  pannes au carnet (`__sim.lastFlight.flight.events`, kind `panne` / `reaction` / `arret`), geste relevé
  (`__sim.failures.reactions` ; ex. Pitot glace puis PITOT HT : événement `reaction`, puis `panne` `fin` de cause
  `rechauffe` après 30 s), Mes vols > Débriefing : `#debrief-pannes` visible avec une ligne par panne
  (`button.debrief-panne[data-panne=id]`, clic -> curseur), courbes lues (légende « IAS lue (anémomètre) »), « Rejouer
  depuis ce point » : `__sim.failures.failed(id)` vrai aux instants rejoués sous panne et faux avant, lectures du rejeu
  (`__sim.failures.readings`) égales aux champs « Lu » de l'échantillon (`sampleAt`), ×8 et saut arrière (flèche
  gauche) : mêmes valeurs à un même instant ; sortie du rejeu : `readings` toutes null, aucune panne ; un vol sans
  panne : CSV exporté au même en-tête qu'avant (`FIELDS`), aucune colonne `…Lu` ; leçons de panne moteur
  (`lecon-panne-*.spec.js`) : leurs vols ont maintenant des événements `panne` (cause `lecon`), `reaction` (vitesse de
  plané) et `arret`, et des colonnes « Lu » (gyros qui ralentissent) : rien de ce que lisent les tests actuels ;
  (2) étape 4 : cartes `.claude/rules/nav-multi.md` (carnet : colonnes facultatives, FailureJournal, failureReport) et
  `tests.md` (`__sim.failures.reactions`, `.readings`, test `replay-failures`) ; (3) modèle 3D : volets toujours montrés
  au braquage moyen (note 1d), même au rejeu.
  Pièges : (1) un script Python qui réécrit un fichier sous Windows en mode texte le passe en CRLF (le dépôt est en LF,
  `.gitattributes`) : `open(…, newline='')`, sinon `tests/cabin-overlay.test.js` échoue (il lit `simulator.js` avec des
  `\n`) ; (2) l'heure des événements est arrondie au centième par l'enregistreur (`round(t, 2)`) : au rejeu, un voyant
  peut basculer jusqu'à 0,005 s avant ou après le pas du vol ; (3) `InstrumentReadings.replay` garde son état de rejeu
  tant que `replay(null)` n'est pas appelé : à appeler à toute sortie du rejeu (fait dans `stopReplay` ; la remise d'un
  vol par `startFailures` -> `reset` le fait aussi) ; (4) au rejeu, `S.failures.failed(id)` répond pour l'instant rejoué,
  pas pour le vol en cours (fenêtre Pannes grisée hors vol de toute façon).
- 10/12/2026 : étape 3c faite. Commit : bcb97be (tests e2e, correctif de la panne des leçons et son test Node) ; ce
  commit de notes. Fait : `tests/e2e/pannes.spec.js` (5 tests, vrais boutons, attentes en temps simulé) : (1) Cessna :
  Pitot (glace) armé au sol par Commandes > Pannes « à 500 ft en passant au-dessus » (cause `altitude`), montée au KAP 140
  (VS 700 ft/min) : IAS lue 65,8 -> 105,8 kt pour +305 ft, vraie ~65 -> 69 kt ; PITOT HT -> réaction `pitotHeat`, fin
  `rechauffe` ; alternateur « maintenant » -> voyant LOW VOLTAGE, ≤ 24 V, ampèremètre < 0, tension qui baisse ;
  procédure (titre, étapes, source) ; Remettre en état ; dépression ; moteur (arrêt `panne`, geste `glideSpeed` sous
  KAP 140 en ALT) ; `__sim.anomalies.entries` : 0 entrée ; fin du vol, touche R (bouton Réinitialiser), Mes vols :
  `#debrief-pannes` (Premier geste Pitot et moteur, alternateur « non relevé », dépression « aucun geste attendu », arrêt) ;
  rejeu depuis la ligne de l'alternateur : `failed(id)` comparé aux événements du carnet et lectures comparées à
  `sampleAt` (champs « Lu ») 3 s avant et après chaque début de panne, après ×8, après deux flèches gauches, et à un même
  instant par deux chemins (identiques) ; sortie : aucune panne, lectures nulles ; (2) givrage forcé (banc
  `anomalies-commun.js`, 4 500 ft, ×16) : glace +0,27 en 240 s (taux `ICING_TIME[3]`), régime 2 016 -> 1 934 tr/min (seuil
  du test : 50 tr/min) ; (3) vol sans panne : en-tête du CSV = `FIELDS`, aucun événement de panne, `#debrief-pannes`
  caché ; F-15 `jetEngine` gauche (procédure non publique) ; R44 `clutch` (voyant, `.pannes-commande` tire le
  disjoncteur, voyant éteint) ; (4) multijoueur à deux (deux pages, relais local, observateur MQTT) : chez Bob ni panne ni
  événement, alternateur et moteur intacts, Alice suivie ; aucun champ nouveau dans les messages d'état d'Alice après ses
  pannes ; (5) leçon panne-decollage, touche R après la panne. `parcours.spec.js` (tablette : tuile SOL > AVION >
  PANNES…), `parcours-iphone.spec.js` (fenêtre ouverte, `overBudget()` vide, contexte gardé).
  Défaut trouvé et corrigé : touche R (ou remise après un crash) pendant une leçon de panne moteur : pannes remises à
  zéro (note 1b), moteur reparti, l'étape « Panne moteur ! » (`c.engineFailed`) ne finissait plus (vu dans la vraie
  page). `lessonEngineFailure` (Failures.js) garde la panne voulue par la leçon (`restoreLessonFailure`, appelé à la fin
  de `startFailures`, `forgetLessonFailure` au début et à la fin de la leçon, `Lessons.js` ; accesseur `S.lessonFailure`),
  comme le drapeau d'avant le lot 11. Test Node ajouté (`tests/lessons-engine-failure.test.js`) ; `npm run check` vert
  (724 tests) ; `tools/verifier-installations.mjs` vert.
  Lancements e2e (un à la fois, sous le verrou GPU par un lanceur du dossier temporaire de session qui appelle
  `prendreVerrouGpu` puis `npx playwright test`, carte graphique RTX 5070 Ti) : pannes.spec.js 5/5 en 1,2 min (premier
  essai : 4 défauts du banc corrigés, code de partie invalide `PANNE1` (chiffre 1 refusé), glace naturelle de la météo
  du mode test, carte de fin de vol seulement après un envol et 20 s, `#debrief-fermer` caché dans le volet « vol »),
  lecon-panne-decollage + lecon-panne-campagne 2/2 en 55 s, carnet.spec.js 1/1 en 29 s, parcours.spec.js 6/6 en 55 s,
  parcours-iphone.spec.js (webkit-iphone) 1/1 en 46 s.
  Fichiers de `npm run test:initiation` touchés : aucun (`Failures.js`, `Lessons.js`, `simulator.js` hors liste) ;
  `simulator.js` touché -> check:full (chef de séance).
  Reste : étape 4 (cartes `.claude/rules/tests.md` : `pannes.spec.js`, `S.lessonFailure`). Non vérifié en e2e : fenêtre
  grisée pendant une leçon (`#pannes-avis`), périphérique `failuresWindow`, déclencheurs `delay` / `speed` / `random`
  (couverts au banc Node).
  Pièges : (1) sans `actionTimeout`, un bouton jamais visible n'échoue qu'au délai du test (60 min) : `test.use({
  actionTimeout: 120_000 })` dans pannes.spec.js ; (2) le menu Commandes reste ouvert après Réinitialiser : déplier
  seulement s'il est replié (`commandButton`) ; (3) deux pages au même départ en vol se percutent : altitudes
  différentes ; (4) Playwright ne remplit pas un curseur `range` : valeur posée puis `input` et `change` ; (5) d'autres
  sessions prennent le verrou GPU (lot-15) : attendre, le lanceur le fait.
- 10/12/2026 : étape 4 faite. Commits : 5e46360 (leçon « Pannes », outils et contexte de leçon, banc, tests), 04da80f
  (manuel), et celui de cette note (feuille de route : programme des lots 11 à 19 et état du lot 11 ; cartes
  `.claude/rules/` vol, nav-multi, simulateur, tests, chargement-diagnostic ; CLAUDE.md ; compte rendu en tête).
  Fait : `js/lessons/pannes.js` (leçon pure, carte Campagne, grisée sur Provence, 8 critères sourcés : altitude, cap,
  vitesse, sortie de virage, procédure, délestage, réchauffe, montée), inscrite dans `js/lessons/index.js` ;
  `Initiation.js` : outils `fail` / `repair` / `failed`, contexte `c.failures`, `c.readings` (ce que lit l'élève,
  `InstrumentReadings.lessonReadings`), `c.trueIas`, gestes de démonstration `demo(c).gestures` (`_gestures`, appliqués
  une fois par étape par `setSwitch` de `js/sim/Lessons.js`) ; autres leçons et initiation inchangées (aucune n'a de
  `gestures` ni n'appelle les outils nouveaux). `Failures.lessonEngineFailure` généralisé (`setFailure(id, on, params)` :
  toute panne voulue par la leçon reposée après R, sauf celle finie autrement, Pitot dégagé par la réchauffe).
  Banc Node `tests/helpers/systems-bench.js` (vraie Initiation, vrais Systems, Failures, Gyros, InstrumentReadings,
  pas de 1/120 s dans l'ordre de simulator.js) ; `tests/lessons-pannes.test.js` (7 tests : le moniteur obtient
  Excellent 100 ; erreurs provoquées : cap 75, sortie de virage 88, AVIONICS oublié 75, sans PITOT HT 88, vitesse prise
  au badin givré 88) ; `tests/e2e/lecon-pannes.spec.js`. `npm run check` vert : 731 tests.
  Lancements e2e (un à la fois, sous le verrou GPU, RTX 5070 Ti, jamais forcé) : lecon-pannes.spec.js 1/1 en 45,7 s ;
  tous les `lecon-*.spec.js` (Initiation.js changé) 10/10 en 2,4 min ; pannes.spec.js (Failures.js changé) 5/5 en
  1,3 min (fini après le commit 36ea75e : attente du verrou GPU, pris tour à tour par lot-15 et un check:full ;
  diagnostic après les pannes : 0 entrée).
  Fichiers de `npm run test:initiation` touchés : `js/Initiation.js` -> `npm run test:initiation` (chef de séance).
  `simulator.js`, `js/sim/Lessons.js`, `manuel.html` touchés -> check:full (chef de séance) ;
  `tools/verifier-installations.mjs` vert.
  Reste (non fait) : pilote de test de la leçon qui ne lirait que `c.readings` (le moniteur vole sur les valeurs
  vraies) ; volets 3D au braquage moyen ; F-15 piloté aux moteurs et lacet dissymétrique ; écarts du R44 (lot 14 : corrigés
  en E1 et E2).
  Prochaine étape : chef de séance (ligne ci-dessus).

