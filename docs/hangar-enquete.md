# Enquête du hangar (11/12/2026) : conclusions des lectures du code

Rapport du joueur : « chargement des avions dans le hangar très lent et il rentre parfois dans le sol ».
Deux enquêtes par lecture du code (sans navigateur), rendues avant l'arrêt demandé pour le relais ; la mesure dans le navigateur (tools/mesure-hangar.mjs) n'a pas tourné (verrou GPU tenu par un autre chantier), et le contre-examen par un sceptique n'a pas été fait : **conclusions à vérifier par la mesure avant toute correction**.

## Corrections du 12/12/2026, mesurées (chantier/hangar)

Mesures : `node tools/mesure-hangar.mjs` (vrai simulateur, joueur ordinaire, Ultra, RTX 5070 Ti, vrais boutons, profil
neuf par carte, sous le verrou de la carte graphique, poste libre). Avant : relevé `mesures/hangar/2026-12-12T19-52-31-586Z.json`
(main cb655aa + banc). Après : `mesures/hangar/2026-12-12T20-13-57-593Z.json` (90af8b2) ; second relevé
`mesures/hangar/2026-12-12T20-35-28-293Z.json` (41e9ba5, banc corrigé pour les pièces tournées). Valeurs « après » : premier / second relevé. La mesure a confirmé les causes 1 et 3 et la part de S5 ; elle a infirmé la durée de l'enfoncement
annoncée (« plusieurs secondes » seulement au premier choix ; ensuite 40 à 90 ms, 5 à 8 images).

### Fait
1. **Enfoncement (cause 1, et cause 2)** : `placeInHangar` (`js/sim/SpawnChoice.js`, extrait d'`openHangar`) pose
   l'appareil juste après `setAircraftType`, avant `prepareAircraft`. Aucune image entre les deux : `setAircraftType`
   montre le nouvel appareil et rend la main sans attendre ; la suite de l'`await` est une microtâche, faite avant
   l'image suivante. Une préparation en échec laisse aussi l'appareil posé. Pas de calque caché pendant la
   préparation : l'appareil est montré posé, ce qui suffit (le calque aurait aussi évité le premier dessin d'un
   F-15 pas compilé, voir « Reste »).
2. **Roulette du Cessna (cause 3)** : venait du modèle 3D, pas de la hauteur de pose (roues principales à -1,3259,
   roulette à -1,3679 dans `asset/c172p.glb` et `c172p-mobile.glb` ; `GROUND_Y` réglé sur les roues principales,
   juste). `buildGear` (`js/C172Model.js`) remonte la jambe de nez entière (partie orientable et biellettes du compas)
   de l'écart lu sur la géométrie, comme un amortisseur tassé au sol ; le haut de la jambe (-0,656) entre dans le
   capot (-0,795 à -0,670 à son aplomb) : caché. Affichage seulement : modèle de vol, `WHEEL_HEIGHT`, empreintes
   inchangés ; corrige aussi la piste, les avions garés et ceux des autres joueurs (copies du même modèle).
   Test Node : `tests/c172-train.test.js`.
3. **Variantes de nuit hors du chemin bloquant (S5)** : au hangar, `prepareAircraft({ night: false })`, puis
   `nightLightsInBackground` (`js/sim/WorldLoading.js`), lancé par `openHangar` : même travail, mêmes tranches entre les
   images, après la remise des boutons. Abandonné (appareil démarqué, refait au prochain passage au hangar) hors du
   hangar, si l'appareil est caché ou s'il change. Écran de chargement : variantes de l'appareil du départ plus faites
   là (avion caché, feux pas comptés : voir le point 5). **Pas d'image figée au premier vol ni au passage à la nuit, garanti ainsi :**
   - le bouton Partir attend la fin de la tâche (« Préparation… », boutons grisés), compilation finie comprise (attente
     des programmes, 8 s au plus comme avant) : au départ, l'appareil est marqué fait. `precompileNightLights` ne
     compile donc rien en vol, comme avant (cause A bis de `docs/images-premier-vol.md`). Hors du hangar, la tâche
     s'arrête : elle ne peut pas déborder sur le vol ;
   - départ en vol sans le hangar ni Partir (leçons, Initiation, du menu ou en vol ; relecture du 12/12/2026) : un
     appareil choisi au hangar puis quitté avant la fin de la tâche (retour au choix de l'aérodrome, menu, ou autre
     appareil choisi puis Partir) restait démarqué, et la leçon partait sans ses variantes de nuit, compilées en vol à
     +3 s (cause A bis) ; avant 90af8b2, un appareil choisi au hangar les avait toujours. Corrigé : `enterGame(start,
     { flight: true })` (`js/sim/Lessons.js`) passe par l'écran de chargement si la tâche du hangar n'est pas close ou
     si l'appareil n'est pas fait (de jour), et y fait `nightLightsBeforeFlight` (`js/sim/WorldLoading.js`) : tâche du
     hangar attendue, puis variantes compilées appareil montré (ses feux comptent), physique arrêtée (leçon lancée en
     vol : état du choix du départ le temps de la compilation), visibilité et état du jeu remis ensuite. Variantes déjà
     faites : la leçon part tout de suite, comme avant. Vol libre et Multijoueur (vers le hangar) : inchangés. Corrige
     aussi un cas plus ancien : leçon lancée en vol depuis un F-15 ou un R44, Cessna jamais fait (variantes compilées
     en vol). Coût : l'écran de chargement le temps des variantes (1,4 à 1,9 s sur la RTX, ce que coûtait le choix au
     hangar avant 90af8b2), seulement dans ces cas. Tests : `tests/nuit-depart-sans-hangar.test.js` (Node,
     `WorldLoading.js` réel, renderer simulé : rouge avant la correction, tâche close ou non, leçon lancée du menu ou
     en vol) ; `tests/e2e/hangar.spec.js`, troisième test (R44 au départ, Cessna choisi, aérodromes, menu, Initiation :
     Cessna fait au départ, rien en vol), écrit, pas encore tourné (check:full). Les programmes déjà lancés par la
     tâche abandonnée continuent leur compilation dans le processus graphique (rien ne l'annule) ; la file suivante du
     même appareil les retrouve (même clé) sans les attendre. Ils ont été lancés au hangar, avant le passage par les
     menus (ou, appareil changé, avant la préparation et la tâche du nouvel appareil, que Partir attend) : leur fin
     tombe hors du vol, par lecture du code, non mesuré ;
   - la tâche ne tourne que l'appareil visible au hangar (`keepGoing`). Ses feux comptent donc dans les variantes :
     `WebGLRenderer.compile` ne prend que les lumières visibles, un parent caché les retirerait. Les variantes de nuit
     sont celles du vol de nuit, comme avant ;
   - le passage à la nuit pendant la tâche n'est pas possible au hangar : pas de barre de menus, donc pas de météo.
     Une nuit venue d'ailleurs (partie à plusieurs) rendrait les feux visibles ; la file compilerait alors directement
     les programmes du dessin, les restants à leur premier usage.
   - Une file abandonnée démarque son appareil (avant, il restait marqué fait avec des variantes à moitié faites, cas
     limite noté plus bas).
4. **Double travail (S6)** : les combinaisons dessinées par `prepareAircraft` (tout l'appareil, d'un coup) sont rangées
   (`wholeDrawn`, `drawnCombos`) ; `prepareHidden` de l'extérieur (`setupJet` / `setupHeli`) et des avions des autres
   joueurs ne les redessinent plus une par image (premier choix du F-15 : 15 `drawOnce` -> 3). L'appareil est dessiné
   parents cachés montrés (point 5), donc toujours vraiment dessiné.
5. **Écran de chargement : appareil du départ marqué fait sans ses feux (relecture du 12/12/2026, prouvé par test
   Node)**. `openMainMenu` cache l'avion ; `warmUpWorld` remet la visibilité d'avant, donc caché ; `prepareAircraft`
   lançait `precompileNightLightsNow` : `WebGLRenderer.compile` ne prend que les lumières visibles, les feux de
   l'appareil (sous l'avion caché) ne comptaient pas, la file ne compilait que les variantes du jour, et l'appareil
   était pourtant marqué fait. Ni le hangar (`nightLightsInBackground`), ni une leçon (`nightLightsBeforeFlight`), ni
   le vol (`precompileNightLights`) ne refaisaient ses variantes : image figée possible à la première nuit d'une
   partie avec l'appareil du départ (non mesuré dans le navigateur). De même, `drawOnce(roots)` ne dessinait pas
   l'appareil (parent caché).
   - Preuve : `tests/nuit-depart-sans-hangar.test.js` (Node, `WorldLoading.js` réel, `prepareAircraft` réel, renderer
     simulé), trois tests ajoutés, rouges avant la correction : première entrée (Vol libre), Cessna marqué fait après 5
     compilations toutes feux cachés ; leçon lancée du menu dès la première entrée, aucune compilation feux comptés
     (`nightLightsBeforeFlight` trouvait le Cessna marqué) ; appareil dessiné par `drawOnce` : non. Le test « en vol,
     avion caché » est une garde (cas non observé : en vol, l'avion n'est caché qu'à l'épave, hors de la phase « vol »).
     Au passage : le banc de ces tests laissait `S.shaderWarmup` vrai (objet « n'importe quoi »), si bien que
     `precompileNightLights` n'y faisait jamais rien et que « rien de compilé en vol » ne vérifiait rien ; corrigé.
   - Correction retenue (décision de la session principale) : ne plus marquer un appareil fait quand ses feux ne
     comptent pas. `aircraftLightsCount` (`js/sim/WorldLoading.js`) : chaque feu de nuit de l'appareil dans la scène,
     tous ses parents visibles. Faux : `precompileNightLightsNow` ne fait rien et ne marque rien (avant : travail
     inutile sous l'écran de chargement, programmes du jour déjà là) ; avion caché en route, file abandonnée et
     appareil démarqué ; `precompileNightLights` (en vol) attend que l'avion soit montré. L'appareil du départ est alors
     fait au hangar par la tâche de fond (Partir l'attend), ou avant une leçon par `nightLightsBeforeFlight` (avion
     montré, écran de chargement). Autre voie écartée : montrer l'avion le temps de chaque `compile` sous l'écran de
     chargement, ce qui rallonge le chargement de l'ordre de 1,4 à 1,9 s sur la RTX (F-15 et R44 mesurés au hangar ;
     Cessna non mesuré ; plus sur iPhone), au-delà des quelques
     centaines de ms permises. Coût de la voie retenue : au premier passage au hangar, la tâche de fond fait aussi
     l'appareil du départ (Partir peut attendre jusqu'à la fin, du même ordre, s'il est cliqué tout de suite) ;
     une leçon lancée dès la première entrée garde l'écran de chargement le temps des variantes. Les deux sont le prix
     de variantes vraiment faites ; avant, elles manquaient.
   - `drawOnce(roots)` de `prepareAircraft` passe `ancestors: true` : parents cachés (l'avion) montrés le temps du
     dessin, même état que l'avion montré au hangar ou en vol (de jour, aucun de ses feux n'est visible : pas d'autre
     variante). Coût : un dessin de l'appareil dans la cible de 8 x 8 sous l'écran de chargement, programmes déjà
     compilés et utilisés (non mesuré, de l'ordre d'une image). Les combinaisons sont désormais toujours rangées
     (`drawnCombos`, `wholeDrawn`).
   - Non vérifié dans le navigateur (aucun Playwright pendant ce travail) : `tests/e2e/hangar.spec.js` et
     `tests/e2e/nuit-apres-prechauffage.spec.js` restent à passer (check:full) ; leurs attentes (Cessna fait au départ
     après Partir ou avant une leçon) restent vraies par lecture.

### Mesures avant / après (ms ; « boutons » : clic -> boutons rendus ; « départ possible » : boutons et variantes de nuit finies)

| Changement | Avant : boutons | Après : boutons | Après : départ possible | Avant : enfoncé / en l'air | Après |
|---|---|---|---|---|---|
| Campagne C172 -> F-15 (1er) | 2 994 (dont nuit 1 928) | **864 / 856** | 2 761 / 2 544 (nuit en fond 1 898 / 1 690) | 123 cm pendant 2,99 s | 0 |
| Campagne F-15 -> R44 (1er) | 1 990 (dont nuit 1 645) | **338 / 319** | 1 960 / 1 800 (nuit 1 624 / 1 482) | en l'air 41 cm, 1,8 s | 0 |
| Campagne R44 -> C172 | 168 | 121 / 93 | idem | roulette -5 cm permanent ; en l'air 78 cm | 0 |
| Campagne C172 -> F-15 | 76 | 78 / 81 | idem | 123 cm, 70 ms | 0 |
| Campagne F-15 -> C172 | 68 | 69 / 74 | idem | en l'air 118 cm, 62 ms | 0 |
| Campagne C172 -> R44 | 51 | 74 / 56 | idem | 83 cm, 48 ms | 0 |
| Campagne R44 -> F-15 | 78 | 101 / 64 | idem | 41 cm, 71 ms | 0 |
| Provence C172 -> F-15 (1er) | 2 578 (dont nuit 1 735) | **910 / 855** | 2 579 / 2 427 (nuit 1 671 / 1 574) | 123 cm pendant 2,58 s | 0 |
| Provence F-15 -> R44 (1er) | 1 738 (dont nuit 1 415) | **321 / 331** | 1 737 / 1 712 (nuit 1 418 / 1 383) | en l'air 41 cm, 1,6 s | 0 |
| Provence, changements suivants | 46 à 98 | 47 à 117 | idem | 41 à 123 cm / 78 à 118 cm, 43 à 89 ms ; roulette -5 cm | 0 |

Appareil posé (sommet exact) : Cessna -4,9 cm -> **0 cm** ; F-15 0 ; R44 +0,1 cm. À chaque image dessinée, plus aucun
enfoncement ni appareil en l'air. Second relevé : 0 enfoncement, 0 en l'air, sur les 14 changements. Exception dans le premier relevé après correction : 6 cm « enfoncé » sur Provence,
avant tout changement. C'était la boîte englobante de l'hélice du Cessna, arrêtée en biais, pas l'hélice elle-même ;
le banc et le test e2e revoient maintenant sommet par sommet une pièce dont la boîte passe sous le sol.
Pire image du changement : inchangée (premier F-15 : 367 / 525 puis 350 / 463 ms après, contre 483 / 404 ms avant ; R44
50 à 58 ms ; suivants 13 à 25 ms). `drawOnce` au premier choix du F-15 : 15 appels avant, 2 ou 3 après (S6). Le travail total jusqu'au départ possible est le même (variantes de nuit déplacées, pas
supprimées) ; le joueur récupère les boutons (livrée, choix) 2,1 à 1,4 s plus tôt sur ce PC. Sur iPhone, où la nuit
prend bien plus, l'écart sera plus grand, sous réserve de mesure.

### Reste
- File de nuit commencée en vol puis interrompue (menu, avion caché) : marquée dès sa construction, elle était laissée
  pour le vol ; elle est maintenant reprise et finie avant le départ (nightQueueUnfinished, leçon ou Partir ;
  tests/nuit-depart-sans-hangar.test.js). Contrôle « tout fait » passé avant le parcours des feux à chaque image.
- Repli accepté (relecture du 12/12/2026) : rejeu d'un vol d'un autre appareil lancé depuis le vol, puis reprise en
  vol (Logbook.js, stopReplay -> spawnAt) : l'appareil rejoué n'a pas de préparation de nuit avant la reprise ; ses
  variantes sont compilées en vol 3 s après (cause A bis, déjà le cas avant ce chantier). À reprendre si mesuré.
- **Pire image au premier choix du F-15 (367 à 525 ms)** : l'image commence avant la fin du téléchargement
  (`jet-telecharge` à +285 / +331 ms) ; elle couvre la lecture du glTF, la construction, `prepareForDisplay` et le
  premier dessin du F-15 montré avant d'être compilé (S2, S3). Sans profil, la part de chacun n'est pas connue.
  Piste : garder les maillages du nouvel appareil sur un calque caché (pas `visible`) jusqu'à la fin de la compilation,
  et mesurer avec un profil.
- ~~Écran de chargement : variantes de nuit de l'appareil du départ faites avion caché~~ : corrigé, voir « Fait », point 5.
- S7 (tranches espacées), S8 (toute la scène redessinée à chaque changement : `drawOnce` scène 15 à 25 ms par
  changement), S9, plan § 3 points 2, 6 à 9 : non faits. Cause annexe « carte Mer : 5 cm au-dessus du pont » : non
  faite.
- Le test e2e `tests/e2e/hangar.spec.js` (trois tests, dont celui de la leçon après un hangar quitté) est écrit mais
  n'a pas encore tourné (check:full).


## Avion enfoncé dans le sol au hangar : causes trouvées par lecture du code

Enquête faite par lecture seule dans C:/Users/melia/Documents/IronCraft 25/ESME-SIMU-2-chantiers/hangar (branche chantier/hangar, 0fb8c6c). Je n'ai modifié aucun fichier du projet. J'ai aussi mesuré le bas réel des trois modèles 3D avec deux scripts jetables, qui lisent les sommets des GLB :
- C:/Users/melia/AppData/Local/Temp/claude/s/545452821307/scratchpad/glb-bas.mjs
- C:/Users/melia/AppData/Local/Temp/claude/s/545452821307/scratchpad/glb-exact.mjs
- C:/Users/melia/AppData/Local/Temp/claude/s/545452821307/scratchpad/nose-steer.mjs (hauteur de la roulette du Cessna selon le braquage)

Hauteur de l'origine de chaque appareil au-dessus du sol (`wheelHeight`) :
- **Cessna 172** : (1,326 − 0,637) × 1,18 = **0,813 m**
- **F-15** : **2,046 m**
- **R44** : **1,64 m**

### 1. Changement d'appareil au hangar : le nouvel appareil reste à la hauteur de l'ancien pendant toute la préparation
**Confiance : certaine. C'est la cause principale et elle explique le « parfois ».**

**Code en cause :**
- `simulator.js:1724-1729` : `setAircraftType` rend aussitôt visible le nouveau modèle (`airframe/jetFrame/heliFrame.visible`).
- `simulator.js:1739` puis `1744-1745` : il change le modèle de vol, `WHEEL_HEIGHT` et `controls.minAltitude`, mais ne déplace pas `aircraft.position.y`.
- `js/sim/SpawnChoice.js:601-605` : l'ordre est `await setAircraftType` → `await prepareAircraft()` → `openHangar()`. Seul `openHangar` (`SpawnChoice.js:533-537`) repose l'appareil.
- Entre les deux, aucun calcul ne corrige la hauteur. La physique est arrêtée au hangar : `game.hangar()` met `choosingSpawn` à vrai, et `flightFrame` (`simulator.js:4027`) n'appelle alors pas `controls.update`. Il n'y a donc ni `_alignToGround` ni suspension.
- La caméra du hangar suit l'origine de l'avion (`js/sim/Camera.js:191-205`) : c'est le plancher qui paraît monter autour de l'appareil.

**Reproduction :** au hangar en Cessna, cliquer F-15 (ou R44). Après le téléchargement, le F-15 apparaît à la hauteur du Cessna. Il reste enfoncé jusqu'à la fin de `prepareAircraft` + `prepareHidden(combat.shieldMesh)` (`simulator.js:1705-1706`), puis remonte d'un coup quand `openHangar` le repose.

**Ampleur (bas du train par rapport au plancher, négatif = enfoncé) :**

| Changement | Écart | Ce qu'on voit |
|---|---|---|
| Cessna → F-15 | **−1,23 m** | train entier et bas du fuselage sous le plancher |
| Cessna → R44 | **−0,83 m** | patins et ~0,4 m de fuselage sous le plancher |
| R44 → F-15 | **−0,41 m** | |
| F-15 → R44 | +0,41 m | flotte |
| R44 → Cessna | +0,83 m | flotte |
| F-15 → Cessna | +1,23 m | flotte |

**Durée :** c'est la durée de `prepareAircraft` (`js/sim/WorldLoading.js:386-420`). La compilation y est attendue jusqu'à 8 s, puis des tranches d'images, `drawOnce` sur toute la scène et `precompileNightLightsNow` avec le reste des 8 s. S'y ajoute `prepareHidden(shield)`, jusqu'à 8 s de plus.
- **Premier choix d'un type dans la session :** plusieurs secondes.
- **Choix suivants du même type :** quelques images à environ 1 s, car les programmes sont déjà marqués dans `usedPrograms`.

C'est ce qui donne « parfois ». Le défaut est aussi lié au « chargement très lent » : l'enfoncement dure exactement le temps du chargement. Au hangar, le dessin peut en plus rester figé jusqu'à 8 s pendant les compilations (`simulator.js:4324`, `renderPause = 8000`). Au premier choix, `holdUncompiled` cache le F-15 jusqu'à sa compilation : il apparaît ensuite enfoncé, puis saute en place.

**Correction proposée :**
- **À la source, simple :** dans `setAircraftType`, juste avant `WHEEL_HEIGHT = profile.wheelHeight` (`simulator.js:1744`), ajouter `if (game.choosingSpawn) aircraft.position.y += profile.wheelHeight - WHEEL_HEIGHT;`. Cela garde les roues sur le sol pour tous les appelants hors vol (hangar, Wardog, carnet), sans remettre les systèmes à zéro.
- **Autre possibilité, limitée au hangar :** appeler `openHangar()` juste après `await S.setAircraftType(type)`, avant `prepareAircraft`, dans `SpawnChoice.js:601-605`. La préparation se ferait alors aussi avec l'appareil à sa vraie place.
- **Test à ajouter (e2e) :** au hangar, choisir le F-15, puis vérifier à chaque image pendant la préparation que `aircraft.position.y − WHEEL_HEIGHT − sol` vaut 0,05 m à 1 mm près. Aucun test actuel ne vérifie la hauteur au hangar.

### 2. Préparation en échec : l'appareil reste à la mauvaise hauteur jusqu'à la sortie du hangar
**Confiance : possible (rare).**

**Code en cause :** `SpawnChoice.js:604-606`. Si `prepareAircraft()` ou `prepareHidden(combat.shieldMesh)` lève une erreur (par exemple `drawOnce` ou `compileShadows` après une perte de contexte WebGL), `openHangar()` n'est jamais appelé. Le `catch` affiche alors à tort « chargement impossible ».

**Ampleur :** celle de la cause 1, mais sans limite de durée.

**Correction proposée :** reposer l'appareil dans le `finally` (`if (S.game.inHangar) openHangar()`). La correction 1 faite à la source rend aussi ce cas sans effet sur la hauteur.

### 3. Cessna : la roulette de nez est toujours 5 cm sous les roues principales
**Confiance : certaine. Défaut constant et petit, partout, pas seulement au hangar.**

**Mesure sur `asset/c172p.glb` :**
- `NoseWheel` descend à −1,3679, alors que `LeftWheel` et `RightWheel` sont à −1,3259. C'est 0,042 × 1,18 = **5,0 cm** plus bas.
- `GROUND_Y` (`js/C172Model.js:50`) se règle sur les roues principales.
- `buildGear` (`js/C172Model.js:378-418`) ne remonte pas la roulette, alors que le F-15 a `NOSE_DROP` (`js/F15Model.js:69` et `364`).
- Le braquage ne change rien : 5,0 cm de 0 à 30°, car la jambe est presque verticale.

**Conséquence :** au hangar, roues principales posées (`+0,05`), le pneu avant est enfoncé de 5 cm dans le plancher. C'est pareil sur la piste, pour les Cessna garés et pour les Cessna des autres joueurs, qui sont des copies du même modèle.

**Correction proposée :** dans `buildGear`, remonter de 0,042 (repère du modèle) la partie orientable (jambe, axe, carénage, roue), comme `NOSE_DROP` du F-15. Il faut vérifier sur capture que le haut de la jambe reste caché dans le capot. Le modèle de vol n'est pas touché : `RigidBodyModel` pose déjà les trois roues au même niveau.

### 4. Annexes : l'avion flotte au lieu de s'enfoncer (hors sujet direct)
- **Carte Mer, confiance certaine.** Le « hangar » est le pont (`js/Carrier.js:237-238`). Le `+0,05` de `SpawnChoice.js:537`, prévu pour le plancher des hangars (`js/Airport.js:1222`), fait flotter l'appareil 5 cm au-dessus du pont. Correction : une hauteur de plancher par aérodrome (`hangar.floor ?? 0.05`, 0 pour le porte-avions).
- **Cessna garés, confiance possible.** `simulator.js:1443` passe à `addParkedPlanes` le `WHEEL_HEIGHT` du moment. Si l'appareil gardé de la session précédente (R44 ou F-15) finit de se charger avant le Cessna (`simulator.js:3856` contre `1450`), les Cessna du parking flottent de 0,83 m ou 1,23 m. Correction : passer `AIRCRAFT_PROFILES.c172.wheelHeight`.

### Pistes vérifiées et écartées
- **Physique, suspension, `_gear`, tassement au hangar :** rien ne tourne. `controls.update` n'est pas appelé tant que `choosingSpawn` est vrai (`simulator.js:4027`), donc `_alignToGround`, `_gearForces` et le tassement ne s'exécutent pas.
- **Affichage interpolé** (`physicsScope` / `_restorePhysics`, appelés à chaque image par `physicsChecks`, `simulator.js:4051`) : la pose posée par `openHangar` diffère de la pose montrée, elle est donc gardée et l'interpolation est invalidée. Pas de retour à l'ancienne pose.
- **Hauteur du sol au hangar :** les hangars (x 380-410, `Airport.js:76`) sont dans `FLAT_ZONE` (`Airport.js:49`, x 180-440), donc `reliefFactor = 0`.
  - Campagne et Ville : sol à 0 (`Terrain._baseHeight`).
  - Provence : sol à `flatHeight = LFMA_ELEVATION`, que les tuiles réelles soient arrivées ou non (`Terrain.js:621-634` ; avant `setReal`, c'est aussi `flatHeight`). Le relief chargé en asynchrone n'a donc aucun effet.
  - Le plancher est à élévation + 0,05 (`Airport.js:792` et `1222`), ce qui correspond au `+0,05`.
- **Ordre `minAltitude` / `useModel` / `placeOnGround` :** `useModel` puis `minAltitude` sont écrits avant `openHangar`. Il n'y a pas d'erreur d'ordre.
- **Porte-avions et cas particulier « sous le pont » de `groundHeight`** (`simulator.js:1146-1150`) : `placeOnGround` met `onGround` à vrai avant l'alignement (`FlightModel.js:189-201`).
- **Hauteurs des profils comparées aux modèles 3D :**
  - R44 : patins à −1,6395 pour 1,64.
  - F-15 : roues principales à −2,0457 pour 2,046 ; roulette −1,959 + 0,087 = −2,046.
  - Cessna : roues principales à −1,3259 pour 1,326.

  Tout est juste, sauf la roulette du Cessna (cause 3).
- **Train du F-15 :** `gearPosition = 1` est remis par `setAircraftType` (`simulator.js:1759`) et par `placeOnGround`, et `animateF15` tourne au hangar (`simulator.js:4190`). La verrière et le braquage de la roulette ne changent pas la hauteur.
- **Retour au hangar après un crash :** `gamePhase` répond « hangar » avant « crash » (`FreezeRecorder.js:137`), donc ni R ni le minuteur de crash ne téléportent l'avion. `cancelCrashReturn` est appelé dans `leaveFlightScreens`.
- **Avion coulé dans un lac :** l'assiette (`rotateX`) et `waterSink` sont écrasés par `placeOnGround`, et le hangar n'est pas sur un lac.
- **Hangar d'équipe Wardog :** `openTeamHangar` (`simulator.js:3051-3065`) appelle `openHangar` juste après `setAircraftType`, sans préparation entre les deux.
- **Livrée, réglage du modèle de vol, masse et centrage, retour au menu, changement de carte :** `setLivery` ne fait que repeindre. `syncPlaneModel` ne déplace rien. Le changement de carte recharge la page. Le préchauffage (`placeWarmView`) remet la position d'origine.
- **Caméra du hangar :** elle reste toujours au-dessus de l'avion (+3 m, ou +4,5 m pour le F-15). Elle ne passe pas sous le sol.

### Classement
1. Cause 1 (certaine, 0,4 à 1,2 m, de quelques images à plus de 8 s).
2. Cause 3 (certaine, 5 cm, permanente).
3. Cause 2 (possible, durée illimitée si elle arrive).
4. Annexes (flottement : carte Mer certaine 5 cm ; Cessna garés possible).

---

## Enquête : changement d'appareil au hangar lent, appareil enfoncé dans le sol

Enquête faite dans `C:/Users/melia/Documents/IronCraft 25/ESME-SIMU-2-chantiers/hangar` (branche chantier/hangar), par lecture du code et de la doc. Aucun fichier n'a été modifié et je n'ai lancé ni navigateur ni test.

J'ai aussi relu les relevés `test:images` déjà enregistrés : `ESME-SIMU-2-chantiers/diagnostic-2026-12-10/mesures/images-vol/*.json`, champs `hangar` et `hangarLongues`, pris sur la RTX 5070 Ti. Ils donnent la pire image pendant l'étape « hangar », mais **aucun relevé ne donne la durée totale d'un changement d'appareil**. Les durées totales ci-dessous sont donc des estimations.

### 1. L'appareil enfoncé dans le sol : l'hypothèse est confirmée

**Cause (confiance haute).** Le nouvel appareil devient visible avant d'être posé, et il reste à la hauteur de l'ancien pendant toute la préparation.
- `js/sim/SpawnChoice.js:601-605` : l'ordre est `setAircraftType`, puis `prepareAircraft`, puis seulement `openHangar()`.
- `simulator.js:1724-1729` (`setAircraftType`) rend le nouveau modèle visible tout de suite. Il change aussi `WHEEL_HEIGHT` et `minAltitude` (l.1744-1745), mais ne touche pas à `aircraft.position.y`.
- Au hangar, `choosingSpawn` est vrai, donc aucune physique ne tourne (`flightFrame`, simulator.js:4027). Rien ne recale l'appareil avant `openHangar` (SpawnChoice.js:534-538).
- Hauteurs des roues (simulator.js:473-497) : C172 0,813 m (`(1,326-0,637)×1,18`), F-15 2,046 m, R44 1,64 m.

Ce que voit le joueur pendant la préparation :

| Changement | Effet |
|---|---|
| C172 → F-15 | roues 1,23 m sous le sol |
| C172 → R44 | patins 0,83 m sous le sol |
| R44 → F-15 | 0,41 m sous le sol |
| Sens inverse | l'appareil flotte |

Le « parfois » du rapport s'explique ainsi : l'enfoncement n'arrive qu'en passant à un appareil plus haut sur ses roues.

**Effet lié, mesuré.** Ce même affichage trop tôt fige l'image du hangar.
- Le F-15 visible est dessiné à l'image suivante, alors que ses programmes viennent d'être lancés à la fin de `setupJet` (simulator.js:1484-1485).
- Le premier usage attend donc la fin de la compilation, et les textures partent d'un coup.
- Pires images de l'étape « hangar » au premier choix du F-15 :

| Carte | Pire image | Détail |
|---|---|---|
| Campagne | 517 ms | `petalesL` 163 ms (attente du programme), texture `all-interior-0` 114 ms, livrée 66 ms |
| Provence | 450 ms | |
| Ville | 417 ms | |
| Mer | 383 ms | |
| Profil iPhone (Chromium) | 200 à 283 ms | `fusion (2)`, `knob-freq-volume`, `master-caution-button-on` |
| R44, Provence | 233 ms | `m2__interieur` 185 ms |

- Le hangar ne retient pas les objets pas encore compilés : `holdUncompiled` ne joue qu'au menu (`js/sim/Warmup.js`).

**Autres causes cherchées, toutes réfutées :**
- Sol sous le hangar : il est plat partout. `FLAT_ZONE` couvre x 180-440 et les hangars sont à x 380-410 (`js/Airport.js:49`, `:76`). Sur Provence, la hauteur aplanie est l'altitude de LFMA. Le sol du hangar est à +0,05 m (Airport.js:1222), et `openHangar` ajoute 0,05 m.
- Porte-avions : la place du « hangar » est sur le pont (`platformAt`), et le navire est fixe.
- Train du F-15 : `gearPosition = 1` dans `setAircraftType`, et `updateJet` anime le train au hangar.
- Seul cas où l'appareil resterait enfoncé jusqu'au départ : si `prepareAircraft` levait une erreur, `openHangar` ne serait jamais appelé. C'est peu probable, presque tout est sous try/catch.

### 2. Pourquoi c'est lent : les sources, une par une

**Réponses directes aux pistes demandées :**
- **`paintingDone`** : écarté. `prepareCurrentAircraft` (simulator.js:1704-1707) appelle `prepareHidden(combat.shieldMesh)` sans `painted`, donc aucune attente de peinture.
- **`texturesLoaded` qui boucle** : écarté. Le bouclier (`js/Shield.js`) n'a aucune texture. La livrée du F-15 est une `new Texture()` dont l'image reste `null` tant qu'elle n'est pas décodée, et les textures glTF sont des ImageBitmap. Aucune boucle de 50 ms sans fin.
- **Attentes fixes** : il n'y en a aucune qui coûte des secondes quand tout est prêt. Les seules sont le sondage par pas de 10 ms (WorldLoading.js:166, 396, 477 ; `compileAsync` de three.js fait de même), quelques images d'attente (`nextSlice`, `afterFrame`), et la minuterie de 1,2 s de la verrière, qui ne bloque rien.
- **Le plafond de 8 s n'en est pas vraiment un** (WorldLoading.js:248, 386-419). Si `prepareForDisplay` atteint ses 8 s, la boucle d'attente est sautée, puis `getUniforms()` bloque le fil principal jusqu'à la fin de la compilation. La préparation de nuit reçoit alors 0 ms : elle construit et lance quand même toute sa file, mais n'attend plus la fin. Sur une machine lente, les compilations de nuit peuvent donc déborder sur les premières secondes de vol (cause A bis).

| # | Source | Où | Coût estimé | Quand | Confiance |
|---|---|---|---|---|---|
| S1 | **Téléchargement à la demande** : en solo, rien n'est préchargé (`preloadInBackground` seulement en multijoueur, simulator.js:3136-3140). F-15 ≈ 11,9 Mo (`f15.glb` 5,6 + `f15-cockpit.glb` 5,9 + `f15-stick.glb` 0,4) ; R44 ≈ 6,2 Mo. | `setupJet` simulator.js:1454, `setupHeli` :1506 | ≈ 11 s à 1,1 Mo/s (4G de `test:chargement`), 1 à 2 s en fibre ; quasi nul une fois dans le cache du service worker | 1er choix de l'appareil, cache vide | haute |
| S2 | **Lecture et construction** : glTF, `prepare`, `repairObjectNormals`, fusion, `cloneF15`, armement, d'un seul tenant. | F15Model.js:107, F15Cockpit.js:361 | quelques centaines de ms, non mesuré | 1er choix de la session | moyenne |
| S3 | **Appareil visible avant d'être prêt** : image du hangar figée (mesures du § 1). | simulator.js:1724-1729 | 200 à 520 ms en une seule image | 1er choix de la session | haute (mesuré) |
| S4 | **Compilation des programmes de jour** de l'appareil, cockpit et ombre compris : `prepareForDisplay` x2, `compileShadows`, attente de fin, premier usage par tranches. | WorldLoading.js:386-409 | surtout dans le processus graphique ; ≈ 0,5 s sur RTX, plusieurs s sur une petite carte graphique (estimation) | 1er choix de la session | moyenne |
| S5 | **Variantes de nuit, même de jour** : `precompileNightLightsNow` prend toute la scène, un maillage par matière (`buildNightQueue` l.96-109), parce que le nombre de projecteurs change d'un appareil à l'autre (C172 5 projecteurs + 3 ponctuelles, F-15 4, R44 2). Les ≈ 70 programmes du décor sont donc refaits pour chaque appareil. En plus, chaque `renderer.compile` d'un seul objet parcourt toute la scène pour réunir les lumières (three.js 0.174, l.15302-15345), une fois par objet de la file (l.136-137). | WorldLoading.js:154-169 | doc A bis : ≈ 0,1 s de fil + 0,65 s de processus graphique sur RTX ; plusieurs s ailleurs (estimation) | 1er choix de chaque appareil dans la session, de jour | haute (mécanisme), moyenne (coût) |
| S6 | **Travail fait deux fois** : `setupJet` / `setupHeli` lancent `prepareHidden(jetFrame / heliFrame)` sans l'attendre (simulator.js:1484, 1518). Il dessine un maillage par image pour chaque combinaison « fraîche », tant qu'il y en a, alors que `prepareAircraft` dessine déjà tout l'appareil d'un coup (`drawOnce(roots)` ne remplit pas `drawnCombos`). Il prend des images au budget de `prepareAircraft` et peut encore tourner au départ. | WorldLoading.js:461-506 | 1 à 3 ms de parcours de scène par image, pendant plusieurs secondes | 1er choix | moyenne |
| S7 | **Tranches de travail espacées** : 5 ms de travail par tranche ; si la dernière image date de plus de 8 ms, la tranche attend l'image suivante, et jusqu'à 3 de plus. Si le dessin du hangar dépasse 8 ms de fil principal, chaque tranche (envoi d'une texture, premier usage, pas de la file de nuit) coûte jusqu'à 4 images. | `js/FrameBudget.js:11-12, 46-69` | multiplie jusqu'à x4 les phases découpées ; à mesurer (on ne sait pas si le dessin du hangar passe 8 ms) | tous les choix, surtout le 1er | moyenne |
| S8 | **Toute la scène redessinée à chaque changement** : `drawOnce([S.scene], { extra: hiddenByDistance() })`. Sur ordinateur, chaque objet est marqué, dessiné sans tri par le champ, autres aérodromes et objets détaillés montrés, deux passes d'ombre (soleil + carte fine) sans tri, et une clé de programme recalculée pour chaque objet qui fait ombre (`onBeforeShadow`). C'est refait même pour un appareil déjà préparé. | WorldLoading.js:417 (`drawOnce` l.280-376) | au plus ≈ 50 ms sur RTX (pire image du hangar en passant au R44 sans 1er chargement : 50 ms ; retour au C172 : 17 ms) ; plus sur petite carte graphique ou Provence | **chaque** changement | moyenne |
| S9 | **Pause du dessin** : si le F-15 arrive dans la scène moins de 30 s après le choix de l'aérodrome (`watchNewShaders`), `checkNewShaders` compile et suspend le dessin jusqu'à 8 s au hangar (`renderPause`, simulator.js:4324). L'image reste figée sur l'ancien appareil. | Warmup.js:39-66 | jusqu'à la fin de la compilation, image figée | 1er choix juste après l'arrivée au hangar | moyenne |

**Appareil déjà préparé dans la session** (`usedPrograms`, `nightLightsCompiled`, `drawnCombos`) :
- Ce qui n'est pas refait : attente de compilation (ensemble vide), variantes de nuit (retour immédiat l.155), dessins du bouclier.
- Ce qui est refait : `prepareForDisplay` (clés déjà en cache, rapide), quelques images d'attente, `drawOnce(roots)` (≈ 10-30 ms), `drawOnce` de toute la scène (S8). Le passage suivant refait aussi un premier usage des programmes de nuit, jamais rangés dans `usedPrograms` (peu coûteux).
- Coût total estimé : moins de 0,5 s.
- **La lenteur ressentie vient donc surtout du premier choix de chaque appareil dans une session** : S1 + S2 + S3 + S4 + S5, aggravés par S6 et S7.

**À noter en passant :**
- `precompileNightLightsNow` marque l'appareil comme fait dès la construction de la file (l.97). Si la file est abandonnée (l.162), l'appareil reste marqué alors que ses variantes de nuit ne sont pas faites. C'est un cas limite.
- En Wardog, `openTeamHangar` (simulator.js:3061) appelle `setAircraftType('f15')` puis `openHangar` sans `prepareAircraft`. C'est hors sujet ici.

### 3. Plan de correction, classé (gain / risque pour test:images)

1. **Ne montrer le nouvel appareil que posé et prêt** — corrige l'enfoncement et S3 ; risque nul.
   - Correctif minimal : appeler `openHangar()`, ou au moins `placeOnGround()` puis `+0,05`, juste après `setAircraftType` et avant `prepareAircraft` (SpawnChoice.js:601-605). Le placement ne change aucune clé de programme.
   - Correctif complet : pendant la préparation, ranger les maillages du nouvel appareil sur un calque que la caméra ne voit pas, comme `HELD_LAYER` au menu. Les remettre après `openHangar`.
   - Changer seulement les calques des maillages, pas leur visibilité. Une lumière cachée (par exemple le projecteur rouge de cabine la nuit) changerait les lumières prises par `compile` et ferait revenir la cause C.
   - `drawOnce` active déjà `WARM_LAYER` ; `compile` et la file de nuit ignorent les calques.
   - Test à ajouter : e2e au hangar, du C172 au F-15. Pendant la préparation, vérifier que la hauteur reste sol + `WHEEL_HEIGHT` + 0,05 à 1 cm près, ou que l'appareil n'est pas montré. Dans les relevés `images-vol`, les images « etat-programmes » de l'étape hangar doivent disparaître.

2. **Montrer l'avancement** — gain perçu, risque nul. Afficher « Chargement… x/y Mo », puis « Préparation : programmes n/N », puis « Feux de nuit ». Aujourd'hui seul « Chargement… » s'affiche, et seulement pendant `setupJet` / `setupHeli` (SpawnChoice.js:599). Le reste de la préparation se passe sans aucun signe.

3. **Rendre la main tout de suite, faire attendre le départ** — gros gain perçu (la préparation se cache derrière le choix du départ), risque nul si le départ attend vraiment.
   - Garder la promesse de préparation, et rendre les boutons tout de suite (livrée, Partir).
   - `spawnAt` attend la promesse, avec « Préparation de l'appareil… » si elle n'est pas finie.
   - Un nouveau choix d'appareil annule la préparation en cours : jeton vérifié à chaque `await`.
   - Pendant le choix du départ, `S.aircraft` est caché : `drawOnce(roots)` doit alors passer `ancestors: true`.
   - Le banc `images-commun.js:219-223` reste valable.

4. **Supprimer le double travail S6** — gain moyen, risque faible (cause K à revérifier avec les relevés « -multi »). Après `drawOnce(roots)` dans `prepareAircraft`, inscrire dans `drawnCombos` la clé de chaque maillage. Ou bien ne lancer `prepareHidden(jetFrame / heliFrame)` que pour un préchargement pour les autres joueurs (`preloadInBackground`).

5. **Variantes de nuit (S5)** — gain ≈ 0,7 s sur RTX par 1er choix, plusieurs s ailleurs ; risque moyen. À revérifier : `nuit-apres-prechauffage.spec.js`, `test:images`, `test:anomalies`.
   - (a) Donner aux trois appareils le même nombre de lumières de nuit (lumières d'intensité nulle). Les variantes de nuit du décor seraient compilées une fois par session ; au hangar, la file se limiterait aux racines de l'appareil.
   - (b) Moins risqué : compiler par lots (un seul `compile` par tranche pour plusieurs objets), au lieu d'un parcours de toute la scène par objet.

6. **Laisser plus de place à la préparation au hangar (S7)** — gain jusqu'à x2-x4 sur les phases découpées (à mesurer) ; risque nul, à couper en quittant le hangar. Pendant que le joueur attend, prendre de plus grosses tranches et ne pas attendre d'images de plus. Ou suspendre le dessin du hangar (rideau « Préparation… »), ce qui libère aussi le processus graphique pour la compilation.

7. **Ne redessiner toute la scène (S8) que si des programmes sont nés depuis le dernier dessin complet** (comparer à un ensemble de `renderer.info.programs`) — gain ≤ 50 ms sur RTX à chaque changement, plus sur petite carte graphique ; risque faible. À vérifier par `test:images` (cause I : kart, aérodrome lointain, ombre des avions garés).

8. **Préparer à l'avance (ordinateur seulement, pas `memoryLimited`)** — gain : changement quasi immédiat ; risque moyen.
   - Au hangar, ou au menu au repos : télécharger, construire et préparer les autres appareils, variantes de nuit comprises.
   - `precompileNightLightsNow` devrait alors recevoir les lumières de l'appareil voulu au lieu de `S.landingLight` etc.
   - Risques : ≈ 18 Mo de plus pour tout le monde, et du travail graphique qui déborde sur le vol (cause A bis). Le départ doit donc attendre la fin de tous les programmes lancés.

9. **Rendre le plafond de 8 s réel** : au-delà, le départ attend au lieu de bloquer sur `getUniforms` ou de lancer la nuit sans l'attendre. Corriger aussi le marquage de nuit à l'abandon de la file (l.97/162). Ce sont surtout des sûretés pour `test:images` sur machine lente.

**À faire avant toute correction : mesurer.** Il manque la durée totale et le découpage par phase. Ajouter des repères dans `prepareAircraft` (relevé via `esmeDebug`) et un script `tools/mesure-hangar.mjs` :
- sur les 4 cartes, la suite C172 → F-15 → R44 → C172 → F-15 ;
- durée du clic jusqu'aux boutons rendus, temps de chaque phase, programmes neufs, longueur de la file de nuit, images attendues par `FrameBudget`, pire image ;
- sur la RTX puis sur une carte graphique modeste (`--gpu=intel` ou SwiftShader).

**Question pour le joueur :** quel appareil, sur quel ordinateur ou téléphone, et est-ce la première fois dans la session ? D'après le code et les relevés, la lenteur forte se concentre sur le premier choix du F-15 ou du R44 (téléchargement + compilation) ; un retour à un appareil déjà vu devrait prendre moins de 0,5 s.

### Fichiers
- `C:/Users/melia/Documents/IronCraft 25/ESME-SIMU-2-chantiers/hangar/js/sim/SpawnChoice.js` (l.523-560, 590-618)
- `C:/Users/melia/Documents/IronCraft 25/ESME-SIMU-2-chantiers/hangar/simulator.js` (l.473-497, 1454-1525, 1704-1781, 3136-3140, 4324)
- `C:/Users/melia/Documents/IronCraft 25/ESME-SIMU-2-chantiers/hangar/js/sim/WorldLoading.js` (l.96-169, 229-249, 267-376, 386-419, 446-506)
- `C:/Users/melia/Documents/IronCraft 25/ESME-SIMU-2-chantiers/hangar/js/FrameBudget.js` (l.11-12, 46-69)
- `C:/Users/melia/Documents/IronCraft 25/ESME-SIMU-2-chantiers/hangar/js/sim/Warmup.js` (l.39-66)
- `C:/Users/melia/Documents/IronCraft 25/ESME-SIMU-2-chantiers/hangar/lib/three@0.174.0/build/three.module.js` (l.6598-6610, 15302-15450)
- Relevés : `C:/Users/melia/Documents/IronCraft 25/ESME-SIMU-2-chantiers/diagnostic-2026-12-10/mesures/images-vol/chromium-ordinateur-*.json`, `chromium-iphone-*.json`

---
