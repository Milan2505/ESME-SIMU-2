# ESME-SIMU-2 : feuille de route d'améliorations pour Claude Code

Version analysée : 0.428 (14/11/2026), 428 commits, environ 44 000 lignes (simulator.js 6 553, style.css 5 017, 78 modules dans js/).

## 1. Constat

### Ce qui est déjà solide

- Code propre : ESLint (règles d'erreur) ne trouve aucune variable indéfinie, aucun code mort bloquant ; seulement 22 imports ou variables inutilisés.
- Commentaires abondants et précis, chaque réglage est justifié.
- Multijoueur sans serveur (MQTT public, trois relais), messages entrants filtrés champ par champ, tchat affiché en `textContent` (pas d'injection HTML possible).
- Boucle d'images protégée (une erreur ne fige plus le jeu), pas de physique fixe à 1/120 s.
- Contenu riche : trois appareils (C172, F-15C, R44), ATC à règles bilingue, ILS, VOR, DME, masse et centrage, initiation guidée, météo, combat.

### Ce qui bloque un saut de qualité

| # | Constat | Preuve |
|---|---|---|
| 1 | Claude Code ne teste presque jamais ce qu'il livre | La majorité des messages de commit récents disent « pas testé dans le navigateur », « Chrome sans fenêtre refusé », « VS Code ne signale aucune erreur ». Aucun test, aucun package.json, aucune commande de vérification dans CLAUDE.md |
| 2 | Le Cessna monte beaucoup trop bien | Mesure hors navigateur (FlightModel.js seul, niveau de la mer, plein gaz, masse 1 100 kg) : 1 230 ft/min à 86 kt et 1 360 ft/min à 75 kt. Le manuel du C172 donne environ 700 à 730 ft/min au niveau de la mer à la masse maxi |
| 3 | L'altitude n'a aucun effet sur le Cessna | `Cessna172.js` n'a pas `densityAltitude` : densité fixe à 1,225 kg/m³, vitesse indiquée égale à la vitesse vraie, pas de plafond, puissance moteur indépendante de l'altitude |
| 4 | Le « virage engagé » annoncé dans les commentaires n'existe pas | Mesure : manche lâché depuis 76° d'inclinaison, l'avion revient seul à 2° en 50 s. Depuis 44°, à 1° en 60 s. Le vrai C172 est neutre à légèrement instable en spirale |
| 5 | Tangage et lacet ne sont pas de la dynamique | Dans `_updateFlight`, le manche fixe une incidence visée et la vitesse de tangage est calculée directement (taux commandé, pas de moment ni d'inertie). Seul le roulis passe par un moment et une inertie. Pas de vrille possible |
| 6 | Variante du Cessna incohérente | Modèle 3D, moteur 160 ch et sons : 172P. Masse et centrage, performances : manuel du 172S (180 ch, injection) |
| 7 | Aucun manche, palonnier ou yoke USB | Aucun appel à `navigator.getGamepads()` dans tout le projet |
| 8 | QNH figé à 1013 | `ATC.js` : « le QNH reste standard : l'altimètre de l'avion n'a pas de calage », alors que la fenêtre de calage existe dans `Avionics.js` |
| 9 | Pas de pilote automatique | Le disjoncteur AUTOPILOT existe dans `Systems.js`, rien derrière |
| 10 | Architecture : un module central énorme | simulator.js : 6 553 lignes, 106 `let` globaux, 247 accès au DOM, 57 branches `aircraftType === …` / `jet &&` / `heli &&` |
| 11 | Masse modifiée sur l'objet partagé | `updateLoad()` écrit `controls.model.aircraft.mass`, c'est-à-dire la constante exportée `CESSNA_172` |
| 12 | Site lourd | asset/ = 157 Mo, dont 44 Mo de sons en double (WAV 29 Mo + FLAC 16 Mo), 14 Mo de fichiers Blender (dont `cabin.blend1`, une sauvegarde automatique) publiés sur GitHub Pages. Dépôt .git = 148 Mo |
| 13 | Messages de commit inutilisables | Le message de commit est la réponse de Claude au chat (« Tu avais raison de garder les gaz… »). L'historique ne dit pas ce qui a changé |
| 14 | .gitignore hors sujet | Modèle Python (Django, Celery…) ; rien pour node_modules, rapports de test, `*.blend1` |

Mesures du point 2 à 4 : script Node qui charge `FlightModel.js` et `Cessna172.js` tels quels, sans le reste du jeu. Le décollage (250 m de roulement, 410 m au passage des 15 m) et le plané moteur réduit (finesse proche de 10) sont, eux, cohérents.

## 2. Comment lancer ces chantiers dans Claude Code

1. Un lot par session. Faire `/clear` entre deux lots.
2. Commencer chaque lot en mode plan (Maj+Tab), relire le plan, puis le laisser exécuter.
3. Lot 0 obligatoire en premier : tous les autres lots s'appuient sur ses tests.
4. Ordre conseillé : 0, 1, 2, 3, 4, puis le reste selon l'envie.
5. Après chaque lot, jouer soi-même 10 minutes avant de passer au suivant.

## 3. Les lots

---

### Lot 0. Banc de test et règles de travail (prérequis)

**Pourquoi** : sans moyen de lancer le jeu et de mesurer, chaque correction est une hypothèse. C'est la cause directe des « pas testé » de l'historique.

**Prompt à coller :**

```
Objectif : que tu puisses vérifier toi-même chaque modification du simulateur, sans moi.

1. Crée un package.json à la racine (devDependencies uniquement, le site reste 100 % statique sur GitHub Pages)
   avec : eslint, playwright (Chromium), three@0.174.0 et mqtt@5.14.1 en local pour les tests.
2. Tests unitaires Node (node --test, dossier tests/) sur FlightModel.js, HeliModel.js et les modules sans DOM
   (WeightBalance computeLoad, ILS, VOR, Wind avec graine fixe). Ajoute un mode déterministe : graine fixe pour
   tous les Math.random des modèles de vol (rafales, aile qui tombe au décrochage) via un générateur injectable.
3. Tests de performances du C172 contre le manuel de vol (tests/perf-c172.test.js) : roulement et passage des 50 ft,
   taux de montée à Vy au niveau de la mer et à 5 000 ft, vitesse maxi en palier, vitesses de décrochage lisse et
   volets 30°, finesse et vitesse de meilleur plané, rayon et taux de virage à 30° et 45°. Chaque valeur avec sa
   tolérance et sa source (page du manuel). Les tests qui échouent aujourd'hui doivent échouer : ne les assouplis pas.
4. Test de bout en bout Playwright (tests/e2e/) : sert le dossier avec un petit serveur Node, ouvre index.html dans
   Chromium sans fenêtre (WebGL logiciel SwiftShader si pas de GPU), réécrit l'import map pour charger three et mqtt
   depuis node_modules (pas de réseau requis), puis : menu principal sans erreur console, départ en vol libre C172,
   10 s de vol, capture d'écran, idem F-15 et R44, idem cartes Ville et Mer. Ajoute un paramètre d'URL ?test=1 qui
   coupe le multijoueur, les arbres EZ-Tree du CDN et la musique, et expose window.__sim (état du modèle de vol,
   commandes) pour piloter et lire l'état depuis le test.
5. Scripts npm : "lint", "test", "test:e2e", "check" (les trois).
6. Donne-toi les permissions dans .claude/settings.json pour lancer npm, npx playwright et node sans me demander.
7. Remplace .gitignore par un fichier adapté (node_modules, test-results, playwright-report, *.blend1, .DS_Store)
   et retire asset/blender/cabin.blend1 du dépôt.
8. Corrige les 22 imports et variables inutilisés signalés par ESLint.
9. Réécris CLAUDE.md : carte de l'architecture (rôle de chaque module), commandes de test, et ces règles :
   - ne jamais annoncer une tâche finie sans "npm run check" vert, et dire quels tests couvrent la modification ;
   - toute modification du modèle de vol doit garder les tests de performances verts (ou les faire passer au vert) ;
   - message de commit : une ligne au format "type(zone): résumé" (ex. "fix(carrier): brin d'arrêt tient plein gaz"),
     puis le détail ; jamais la réponse du chat ;
   - garder la règle existante sur tools/version.sh.
Livre : la liste des tests, ceux qui échouent aujourd'hui et pourquoi.
```

**Critères d'acceptation** : `npm run check` tourne sur ma machine Windows et chez toi ; au moins un test e2e par appareil et par carte ; tests de perfs C172 présents (en rouge pour la montée, c'est attendu).

---

### Lot 1. Modèle de vol 6 degrés de liberté (le plus gros gain de réalisme)

**Pourquoi** : points 2, 3, 4, 5 et 6 du constat. Aujourd'hui l'avion est très agréable mais « sur rails » en tangage et en lacet : pas de vraie dynamique de courte période, pas de vrille, spirale toujours stable, performances indépendantes de l'altitude.

**Prompt à coller :**

```
Refais le cœur de FlightModel.js en modèle 6 degrés de liberté par forces ET moments, en gardant exactement son
interface publique (commandes, événements liftoff / touchdown / crash, assists, damage, train, volets, trim, cgOffset,
wind, turbulence) pour que le reste du jeu ne change pas.

Contraintes physiques :
- Corps rigide : forces et moments dans le repère avion, tenseur d'inertie (Ixx, Iyy, Izz, Ixz) du C172, intégration
  à pas fixe (1/120 s ou plus fin), quaternion d'attitude.
- Coefficients aérodynamiques en dérivées de stabilité : CL(α, volets, effet de sol), CD, CY(β), Cl(β, p, r, δa, δr),
  Cm(α, q, α̇, δe, volets, effet de sol, centrage), Cn(β, p, r, δa, δr). Décrochage par tables CL(α) au-delà de αmax,
  avec hystérésis, aile qui tombe, et vrille possible (autorotation) sans aide « protection décrochage ».
- Profondeur, ailerons, direction et trim deviennent des braquages de gouvernes qui créent des moments ; plus aucune
  vitesse de rotation imposée. Les aides au pilotage existantes restent, mais réalisées comme de vraies aides (petite
  boucle de commande au-dessus du modèle), désactivées par défaut comme aujourd'hui.
- Atmosphère type ISA pour TOUS les appareils (densité, pression, température, vitesse du son), plus l'écart de
  température de la météo. Vitesse indiquée calculée depuis la pression dynamique (IAS, CAS, TAS distinctes).
- Hélice à pas fixe : traction et couple selon le paramètre d'avancement J et le régime ; moteur dont la puissance
  dépend de la densité, du régime et de la mixture (le reste de Systems.js lit la puissance comme avant).
- Effets moteur (souffle hélicoïdal, facteur P, couple, effet gyroscopique) en moments, pas en vitesses ajoutées.
- Train : trois jambes ressort-amortisseur avec frottement de roulement et adhérence latérale, freins différentiels,
  roulette de nez orientable par le palonnier. Le passage sol / vol ne doit plus être un changement de mode : les
  efforts des roues s'annulent simplement quand elles quittent le sol.
- Ne mute plus l'objet CESSNA_172 partagé (updateLoad dans simulator.js écrit aircraft.mass) : masse et centrage
  deviennent des propriétés de l'instance.

Variante : aligne tout le projet sur UNE variante du C172. Le modèle 3D, les sons et le moteur de 160 ch sont ceux
du 172P ; WeightBalance.js utilise le manuel du 172S. Propose-moi le choix avec ses conséquences avant de coder,
puis aligne masse et centrage, performances et moteur sur cette variante.

Données : cherche des sources publiques fiables pour les dérivées et inerties du C172 (littérature NASA / Roskam,
manuels de vol). Si tu reprends des valeurs du fichier JSBSim c172p de FlightGear, il est sous GPL-2.0 : mets-les dans
un fichier de données séparé avec l'en-tête de licence, comme les modèles 3D, et signale-le dans le README.

Validation (obligatoire, tests du lot 0) :
- tous les tests de performances C172 au vert (montée, vitesses, décrochage, plané, virages), au niveau de la mer
  et en altitude, plafond pratique dans la bonne fourchette ;
- tests de qualités de vol : courte période amortie en ~1 à 2 s, phugoïde longue et peu amortie, roulis hollandais
  amorti, spirale neutre à légèrement instable, lacet inverse visible aux ailerons seuls, vrille entrée et sortie
  par la procédure PARE ;
- tests de non-régression des comportements que j'ai fait régler (envol sans saut, arrondi, vent de travers,
  relâchement du manche sans à-coup) : écris-les d'abord sur le modèle actuel, puis fais-les passer sur le nouveau.
Garde l'ancien modèle derrière un réglage « Modèle de vol : simplifié / réaliste » le temps que je compare en vol.
Livre un tableau mesuré / manuel pour chaque valeur.
```

**Critères d'acceptation** : montée au niveau de la mer entre 650 et 800 ft/min ; montée plus faible à 5 000 ft ; décrochage lisse 50 à 55 kt ; spirale légèrement stable, conforme au modèle linéaire UIUC (décision du 18/11/2026 : on
garde les données sourcées) : pente λ mesurée en test depuis 20° d'inclinaison, manche lâché, à ±0,01 /s de celle du
modèle UIUC au même point de vol (-0,014 /s à 100 KTAS et 1 000 m, constante de temps ~70 s ; mesuré -0,013 /s, soit
~79 s : `tests/flying-qualities.test.js`) ; ancien modèle sélectionnable. (Critère d'origine abandonné : « spirale qui ne
se redresse plus seule depuis 45° », sans source ; le point 4 du constat, « neutre à légèrement instable », n'est pas
sourcé non plus.)

**État (18/11/2026)** : modèle réaliste livré (`js/RigidBodyModel.js`, données `js/data/C172pAero.js`), au choix dans
Paramètres > Pilotage > « Modèle de vol (Cessna) », réaliste par défaut depuis le 21/11/2026 (simplifié au choix). Performances du POH 172P vertes sur les deux
modèles ; qualités de vol comparées au modèle linéaire UIUC (`tests/flying-qualities.test.js`) ; joueur au clavier avec
montée progressive des commandes (`js/InputRamp.js`, `tests/keyboard-pilot.test.js`).

**Reste à faire du lot 1** :
- Carte Mer : le Cessna y garde le modèle simplifié. La catapulte et les brins d'arrêt (`simulator.js`) pilotent des
  champs internes du modèle simplifié (`_liftoffEase`, vitesse posée directement…) ; il faut les réécrire en efforts
  (crochet, câble) pour le modèle réaliste.
- Initiation (`npm run test:initiation`) : corrigée le 20/11/2026. Le tour de piste suit la géométrie d'un vrai circuit
  (virage vent traversier vers 700 ft, AIM 4-3-3 ; vent arrière à 1 300 m de l'axe, AFH p. 8-3 ; voir `CIRCUIT` dans
  `js/Initiation.js`) : l'étape « 900 pieds » se fait en vent traversier. « Dégager la piste » n'accepte plus que la
  bretelle. Au niveau 1, le moniteur collationne aussi entre deux étapes (la leçon pouvait rester bloquée).
  Pompe électrique (signalée par la recherche du 20/11/2026) : retirée le 03/12/2026, le 172P n'en a pas (gravité) ;
  amorceur PRIMER à sa place (cabine, tablette, leçon : 3 coups ; « 2 to 6 strokes; none if engine is warm », check-lists
  du 172P, page du POH non relue ; `tests/primer.test.js`). Reste : l'étape « 900 pieds » (volets rentrés, phare éteint)
  n'a pas de source (POH p. 4-14 : volets rentrés à 60 KIAS, obstacles franchis).
- Jeu au clavier (25/11/2026, « le Cessna oscille dans tous les sens ») : les modes propres étaient conformes (UIUC),
  les oscillations venaient des réglages du jeu. Corrigé : profondeur en effort (15 psf / q) à piquer comme à cabrer,
  douceur « Vive » par défaut (profondeur et ailerons à fond en 1 s), palonnier automatique activé par défaut (aide
  `autoRudder`, Paramètres > Pilotage) ; `tests/keyboard-feel.test.js`, bornes prises sur le modèle simplifié. Reste :
  joueur qui réagit en 0,35 s, dépassement de l'inclinaison de 15° (9° au simplifié) ; manche lâché dans la turbulence
  des nuages, l'inclinaison dérive jusqu'à ~12° (spirale lente conforme UIUC, laissée telle quelle) ; les leçons et le
  pilote automatique sont testés au banc sans le palonnier automatique (aides coupées), en jeu il est actif.
- Joueur naïf au clavier (tient la touche jusqu'à l'assiette visée, sans anticiper) : depuis le 20/11/2026, la montée de
  la profondeur est 4 fois plus lente sous 60 KIAS (normale à 90 KIAS, `js/InputRamp.js`) : rotation à 17°/s, arrondi
  dans les limites (tests). Virage à 30° (93 KIAS) : 2,37 g, le joueur laisse descendre puis tire jusqu'à l'assiette
  visée ; test réglé sur les valeurs obtenues (2,5 g au plus, décision du 20/11/2026), `tests/keyboard-pilot.test.js`.
- Vrille : testée en catégorie utilitaire, seule configuration où le POH 172P l'autorise (2 100 lb, centrage avant
  36,5 in ; POH 1981 p. 2-7, 2-8, 4-18, 4-19), dans `tests/flying-qualities.test.js` : 2 tours décrochés à assiette
  prononcée, passage en spirale au 5e ou 6e tour avec vitesse et facteur de charge qui montent, sortie PARE en moins
  d'1/4 de tour, ~1 100 ft pour 1 tour et sa sortie, 2,3 à 2,7 fois plus pour 6 tours, comme au POH. Écarts restants,
  non sourcés en chiffres : la vitesse monte dès le 2e tour (67 -> 96 KIAS en 4 tours), ~1,5 s par tour ; « surtout à
  droite » non reproduit (spirale au 5e tour à gauche, au 6e à droite) ; au centrage arrière (40,5 in), la vrille reste
  décrochée 6 tours. À reprendre si une source chiffrée (essais en vol, NASA) donne vitesse et taux de rotation.
- Décrochage du modèle réaliste (29/11/2026, `tests/decrochage-realiste.test.js`) : avertisseur 5,8 à 9,4 kt avant le
  décrochage (POH p. 4-17 : 5 à 10 kt), buffet, rupture sans aile qui tombe en vol coordonné, hystérésis (décroché à
  12,8°, recollé à 8,6°), décrochage secondaire si ressource trop tôt, 92 à 98 ft perdus en sortie standard (POH fig.
  5-3 : 230 ft au plus). Écarts restants, sans source chiffrée pour trancher : manche tenu 2 s en butée avant la sortie
  (méthode du 23.201(c)), la perte monte à 238 ft lisse moteur réduit (182 ft avec puissance), juste au-dessus des
  230 ft du POH, qui ne décrit pas sa technique ; ailerons braqués aile décrochée, l'inclinaison part loin (65 à 180°,
  sens confirmé par l'AFH p. 5-14, amplitude non sourcée) ; vrille prolongée moins décrochée aux 6e et 7e tours (9 % et
  0 %, la sortie PARE de fin moins éprouvée) ; son de l'avertisseur, buffet, tremblements de la caméra et du manche
  sans test automatique propre (les e2e montrent seulement qu'ils ne cassent rien).

**Suite possible** : même travail pour le F-15 (`F15.js` : CL et CD en fonction du Mach, commandes électriques comme vraie loi de pilotage) et vérification du R44 contre son manuel (le header de `HeliModel.js` est déjà de bonne facture : théorie de l'élément de pale). Écarts relevés au lot 11 (10/12/2026, `tests/failures-r44.test.js`, valeurs écrites dans sa sortie) : en autorotation à 70 KIAS collectif tout en bas, le rotor monte à ~134 % (POH R44 II p. 3-2 : 97-108 %, trait rouge 108 %) ; à la panne moteur, le lacet du nez à gauche (POH p. 3-1) n'arrive qu'avec le ralentissement du rotor (~14° en 6 s collectif tenu) : `HeliModel` applique au fuselage le couple aérodynamique du rotor au lieu du couple transmis par le moteur. Les points du POH p. 3-3 (finesse ~4 à 55 KIAS, ~4,7 à 90 KIAS, rotor 90 %) donnent 4,8 et 4,7. **Fait au lot 14** (R44 confronté à son manuel, ci-dessous) : couple transmis par le mât (nez à gauche tout de suite), rotor calé (collectif en bas 97 % au poids mini, 97-108 % au collectif sinon), plafonds, Vne, autorotation, faible G, anneau, masse et centrage.

---

### Lot 2. Manche, palonnier et yoke USB

**Pourquoi** : point 7. Sur un simulateur de vol, c'est souvent le changement le plus spectaculaire pour le joueur.

**Prompt à coller :**

```
Ajoute la prise en charge des manches, yokes, palonniers et manettes des gaz par la Gamepad API, en plus du clavier,
de la souris et du tactile (PlaneControls.setTouchInput montre comment les entrées se combinent aujourd'hui).
- Détection à chaud (gamepadconnected / disconnected), plusieurs périphériques à la fois (yoke + palonnier + manette).
- Fenêtre « Commandes > Périphériques » : pour chaque fonction (profondeur, ailerons, direction, gaz, mixture,
  frein gauche, frein droit, trim, volets, collectif R44, poussée F-15, tir, vue), bouton « Assigner » qui écoute le
  prochain axe ou bouton bougé ; inversion, zone morte, courbe (exponentielle), sensibilité ; barre de test en direct.
- Profils enregistrés dans localStorage par identifiant de périphérique, avec export / import JSON.
- Freins différentiels si deux axes de freins, sinon un seul axe ou un bouton.
- Vue libre au chapeau chinois (hat switch).
- Préréglages pour les périphériques courants (Logitech / Saitek Pro Flight Yoke et Rudder, Thrustmaster T.16000M et
  TFRP, manette Xbox), à vérifier par leur identifiant.
- Test e2e : périphérique simulé (mock de navigator.getGamepads) qui fait décoller le C172.
Le menu Commandes doit toujours s'adapter à l'appareil choisi au hangar, comme aujourd'hui.
```

**État (21/11/2026)** : livré. `js/GamepadMapping.js` (pur : fonctions, préréglages reconnus par le couple
fabricant:produit USB de l'identifiant Chrome ou Firefox, ou XInput / disposition standard pour la Xbox ; axes : inversion,
zone morte, courbe cubique, sensibilité ; profils dans localStorage `esme-peripheriques`, export et import JSON),
`js/Gamepads.js` (lecture une fois par image, branchement à chaud, fronts des boutons, écoute « Assigner »),
`js/DevicesWindow.js` (fenêtre Commandes > Périphériques, aussi au menu principal et sur tablette ; fonctions de
l'appareil choisi au hangar). Axes appliqués directement, sans montée progressive (`PlaneControls.setAxisInput`) ; gaz,
collectif, poussée et mixture d'un levier appliqués quand le levier bouge (clavier, souris, départ et leçon gardent la
main) ; freins roue par roue sur le modèle réaliste. Tests : `tests/gamepads.test.js`, `tests/e2e/peripheriques.spec.js`
(yoke et palonnier Saitek simulés : fenêtre, « Assigner », décollage et montée du C172 au yoke seul).
**Reste à faire** : la disposition des préréglages (sens des leviers, numéros des boutons, axes du TFRP, chapeau chinois
vu comme un axe hors plage au centre) vient des noms d'axes DirectInput et de l'usage courant, pas d'un essai sur le
matériel : à relever sur de vrais périphériques (Chrome et Firefox), comme le levier bleu du yoke Saitek pris pour la
poignée des gaz du R44. Fait le 03/12/2026 : poignée du R44 et commandes du F-15 (train, aérofrein, arme, leurres)
assignables (`tests/gamepads.test.js`).

---

### Lot 3. Atmosphère, altimètre et météo réelle

**Pourquoi** : point 8. QNH figé, température sans effet, météos en préréglages fixes.

**Prompt à coller :**

```
1. QNH variable par météo (et par partie, tiré avec la graine du vent), annoncé par l'ATIS et la tour ; l'altimètre
   du C172 lit la pression statique et suit son calage (fenêtre de Kollsman d'Avionics.js) ; erreur d'altitude si
   le calage est faux ; altitude-pression et altitude-densité affichées dans Masse et centrage depuis la météo du jeu.
2. Température et point de rosée de la météo appliqués à l'atmosphère du lot 1 (performances au décollage qui
   changent entre « nuit » à 9 °C et une journée chaude que tu ajoutes, 35 °C).
3. Option « Météo réelle » : récupère le METAR d'un aéroport choisi (par défaut LFMA Aix-les-Milles) depuis une API
   publique accessible depuis un navigateur (vérifie le CORS ; sinon garde les préréglages et dis-le-moi), et
   convertis-le en vent, rafales, visibilité, couches nuageuses, QNH, température.
4. Si la variante choisie au lot 1 est carburée (172P) : givrage carburateur selon température et humidité, perte
   de régime, réchauffage carburateur (commande en cabine, chute de régime à l'application).
5. Turbulence : remplace les rafales aléatoires de _updateGusts par un modèle de Dryden (intensité selon la
   hauteur et la météo), plus le cisaillement près du sol et les thermiques au-dessus du relief au soleil.
Tests : altimètre juste à ±20 ft avec le bon calage, faux de 30 ft par hPa d'erreur ; distances de décollage plus
longues par temps chaud.
```

**État (21/11/2026)** : livré, sauf l'atmosphère ISA et la température, déjà faites à l'étape 1a.
- QNH tiré avec la graine du vent (`Wind.js`, 4e tirage : le vent d'une graine ne change pas), de 995 à 1030 hPa, dans une
  plage par météo (`qnhRange` des METARS d'`ATC.js`) ; annoncé par l'ATIS et la tour. Altimètre du C172, du R44 et du HUD :
  pression statique au QNH et à la température du jour, lue avec le calage (`Atmosphere.altimeterReading`) ; avion prêt
  à partir déjà calé, avion éteint au parking à caler (nouvelle étape « Calage altimétrique » de l'initiation). Masse et
  centrage : altitude-pression et altitude-densité depuis la météo du jeu. Nouvelle météo « Chaud (35 °C) ».
- Météo réelle : METAR par `https://metar.vatsim.net` (CORS ouvert, sans clé ; vérifié le 21/11/2026). Ni aviationweather.gov
  ni tgftp (NOAA) n'envoient d'en-tête CORS, CheckWX et AVWX demandent une clé. **LFMA n'émet pas de METAR** (rien sur
  7 jours) : LFML (Marseille-Provence, ~25 km) sert de repli. Parseur et conversion dans `js/Metar.js`.
- Givrage carburateur (`js/CarbIcing.js`, `Systems.js`) : abaque CAA SSL 14, risque maximal à puissance réduite, régime qui
  baisse puis ratés et arrêt ; réchauffe (tirette CARB HEAT à gauche des gaz, touche ², périphériques, tablette, HUD) :
  air chaud moins dense (~100 tr/min de chute à l'essai, POH p. 7-15), fonte en ~20 s avec ratés ; son du moteur qui suit.
  Initiation : essai de la réchauffe au point fixe, tirée en vent arrière avant de réduire, repoussée après l'atterrissage,
  conseils en remise de gaz.
- Turbulence de Dryden (`js/Turbulence.js`, MIL-F-8785C) à la place des rafales aléatoires, tirage à graine propre ;
  cisaillement au-dessus de 10 m, thermiques de jour par beau temps (coupées en mode test : `__sim.setThermals`).
Tests : `altimeter.test.js`, `meteo.test.js`, `metar.test.js`, `turbulence.test.js`, `carb-icing.test.js`, `e2e/meteo.spec.js`.

**Reste à faire du lot 3** :
- Valeurs non relues dans une source primaire, choisies pour le jeu et marquées dans le code : vitesses de formation et de
  fonte de la glace, perte de puissance par la glace, échauffement de l'air de la réchauffe (calé sur la chute du POH),
  correspondance zones de l'abaque / sévérité ; position de la tirette (POH fig. 7-2 non lue) ; thermiques (ordre de
  grandeur du vol à voile) ; au-dessus de 2 000 ft, Dryden prend σ constant au lieu de la table de la norme.
- Météo réelle en multijoueur : faite le 03/12/2026, le METAR brut du créateur part avec son état (`mt`, 200 caractères
  au plus) ; le vent de la partie en est tiré chez les autres (`sharedMetar`, `tests/multiplayer-messages.test.js`). Le
  ciel reste celui que chaque joueur choisit (comme pour les météos préréglées).
- Scan du POH D1251-13 à relire pour les pages citées (texte lu sur l'édition 1980 par OCR).

---

### Lot 4. Pilote automatique KAP 140 et instruments manquants

**Pourquoi** : point 9. Le disjoncteur existe, c'est un élément attendu du tableau.

**Prompt à coller :**

```
Ajoute le pilote automatique Bendix/King KAP 140 du C172 (deux axes, modes ROL, HDG, NAV, APR, REV, VS, ALT, avec
présélecteur d'altitude), modélisé dans le tableau 3D de Panel172.js comme les autres radios, alimenté par le
disjoncteur AUTOPILOT existant, déconnexion par le bouton rouge du manche (déjà modélisé dans Cockpit.js) avec son
avertisseur sonore. Il agit sur les gouvernes du lot 1 par de petites boucles de commande (pas de pose directe de
l'attitude), avec ses limites réelles (taux de virage standard, trim électrique).
Ajoute aussi, s'ils manquent : balises NDB pour l'ADF, marqueurs d'ILS (OM, MM) avec voyants et sons, indicateur
de dépression et voltmètre qui réagissent aux pannes.
Mets à jour le manuel (manuel.html) et l'initiation : une leçon « tenir un cap et une altitude au pilote automatique ».
Tests : capture du KAP 140 allumé ; tenue d'altitude à ±50 ft et de cap à ±3° pendant 3 min en air calme.
```

**État (21/11/2026)** : livré.
- KAP 140 deux axes (`js/KAP140.js`, pur) : ROL, HDG, NAV, APR (et GS), REV, VS, ALT, présélection et ALT ARM, UP / DN,
  alerteur, test au démarrage (PFT), trim automatique (PT), déconnexions (A/P DISC du manche, bouton AP, trim manuel,
  disjoncteur AUTO PILOT ou barre avionique) avec alarme de 2 s et AP qui clignote. Il agit par des servos sur les
  commandes du modèle réaliste (`PlaneControls.setAutopilotOutput`), pas sur l'attitude ; inopérant sur le modèle
  simplifié. Façade dans la pile radio (tranche libre sous les NAV/COM), bouton rouge du manche cliquable, touche ù,
  fonction de périphérique, catégorie PILOTE AUTO sur tablette.
- Sources : KAP 140 Pilot's Guide 006-18034-0000 rév. 3 et supplément S15 du POH 172R. **Cessna n'a pas de supplément
  KAP 140 pour le 172P** (montage par STC, manuel non trouvé) : le 172R tient lieu de référence, c'est écrit dans le code.
- NDB et ADF : récepteur KR 87 sous le transpondeur, balises ALM 413 kHz (réelle, Aix-les-Milles), EM 344 (fictive, ESME),
  locators fictifs aux radiobornes extérieures ; aiguille, indicatif morse (touche ADF). Radiobornes OM (7,2 km) et MM
  (1 050 m), OACI annexe 10 : voyants bleu et ambre clignotant au rythme du code, sons 400 / 1 300 Hz (touche MKR).
- Leçon d'initiation « Pilote automatique » (départ en vol) : cap, altitude, virage, montée vers une altitude choisie,
  déconnexion. Tests : `autopilot.test.js` (tenue ±50 ft / ±3° pendant 3 min, virage au taux standard, capture
  d'altitude, NAV, déconnexions), `adf.test.js`, `markers.test.js`, `nav-audio.test.js`, `e2e/pilote-auto.spec.js`
  (leçon complète, capture du KAP 140 allumé).

**Reste à faire du lot 4** :
- Valeurs non relues (aucune dans les sources) : limite d'inclinaison (taux standard), plage de VS, gains et vitesses
  des servos, pas des boutons de présélection, tonalités des alarmes, durée du PFT ; disposition des touches d'après photos.
- Indicateur de dépression : aucune panne de pompe à vide simulée (seul l'arrêt du moteur coupe la dépression) ; le
  voltmètre réagit déjà aux pannes d'alternateur. Effets de nuit et d'orage sur l'ADF non simulés.
- Réchauffe carburateur en remise de gaz : le moniteur dit de la repousser dès le plein gaz (vérifié en vol le 21/11/2026).

---

### Lot 5. Rejeu et débriefing de vol

**Pourquoi** : valeur pédagogique forte pour une école d'ingénieurs : revoir le vol effectué, chiffres à l'appui.

**Prompt à coller :**

```
Enregistre chaque vol (10 échantillons par seconde : position, attitude, vitesses, commandes, régime, volets, phase
de vol, messages ATC). À la fin du vol ou sur demande :
- rejeu 3D avec avance rapide, pause, caméras libres et cabine ;
- débriefing : trajectoire vue de dessus sur MapView, profil vertical, courbes vitesse / altitude / vario /
  inclinaison / incidence, et un relevé automatique des écarts (vitesse d'approche hors tolérance, inclinaison
  > 30° sous 500 ft, vitesse verticale au toucher, distance au point d'aboutissement, plan d'approche ILS) ;
- export CSV et import du fichier pour le rejouer plus tard.
Stockage local (IndexedDB), les 20 derniers vols. Aucun envoi réseau.
```

**État (22/11/2026)** : livré. Enregistrement à 10 échantillons/s de temps de jeu (`FlightRecorder.js`), du premier pas en
vol jusqu'au crash, à l'arrêt au parking moteur coupé, à la fin de leçon, au changement de départ ou au retour au menu ;
carnet des 20 derniers vols dans IndexedDB (`FlightStore.js`). Carte « Vol enregistré » en fin de vol (s'il y a eu un
envol), Mes vols au menu principal, dans Commandes et sur tablette. Débriefing (`Debriefing.js`) : trajectoire sur MapView,
profil vertical, courbes (`Charts.js`), écarts relevés (`FlightReview.js`, seuils de la feuille de route et sources citées).
Rejeu 3D (`Replay.js`) : physique figée, échantillon posé sur l'avion (instruments, HUD, gouvernes, son), pause, ×1 à ×8,
caméras libre, cabine et extérieure. Export et import CSV. Tests : `flight-recorder`, `replay`, `flight-review`, `charts`,
`e2e/carnet.spec.js`.
**Mis à jour au lot 6 (25/11/2026)** : seuils sourcés dans `FlightReview.js` (approche +10 / −5 kt : ACS PA.IV.B.S7 ;
porte de 500 ft et 1 000 ft/min au plus : FSF ALAR BN 7.1 ; point d'aboutissement 0 à +122 m, +61 m en court : ACS
PA.IV.B.S10 / F.S10 ; ILS ½ échelle (un point FSF) puis ¾ (ACS IR IR.VI.B.S12) ; décrochage sévère sous 1 500 ft : ACS
PA.VII.B.S2 ; +3,8 / −1,52 g : 14 CFR 23.337 ; toucher dur 510 ft/min : ancien 23.473(d)) ; finale repérée par la
géométrie (`finalSegments` : avant le seuil, dans un cône de 10° autour de l'axe, route à ±30°, en descente, sous
1 000 ft et à 5 NM au plus) ; écarts ILS relevés en descente seulement (une remise de gaz n'en est plus un).
**Reste à faire** : seuils encore « non relu » (toucher ferme 300 ft/min, axe 5 m au toucher, inclinaison > 30° sous
500 ft, gaz au toucher, +3,0 g volets sortis, réglages de détection de la finale) ; VNE tranchée le 25/11/2026 : 158 kt
(POH 172P section 2, supplément FAA Air Plains 1987), repères du badin du 172P partout (js/data/C172pSpeeds.js) ; rejeu du
F-15 et du R44 : pose, commandes, HUD, sons des réacteurs et du rotor (01/12/2026), train, tuyères et rotor dessiné
(03/12/2026) d'après l'enregistrement ; vol d'une autre carte : débriefing seulement.

---

### Lot 6. Initiation : leçons supplémentaires

**Pourquoi** : `Initiation.js` (1 243 lignes) couvre un tour de piste complet. Le moteur des leçons est réutilisable.

**Prompt à coller :**

```
Sur le modèle d'Initiation.js (moniteur, étapes, clignotement des commandes, voix), ajoute des leçons :
1. Décrochages (lisse, volets sortis, en virage) et sortie ; 2. Virages à grande inclinaison (45°) ;
3. Panne moteur après décollage et en campagne (choix d'un champ, plané) ; 4. Navigation VOR (interception et
tenue d'un radial) ; 5. Approche ILS ; 6. Atterrissage par vent de travers ; 7. (si le lot 1 est fait) Vrille.
Chaque leçon : objectifs, critères chiffrés de réussite évalués automatiquement (avec le débriefing du lot 5 s'il
existe), note finale, et progression enregistrée. Écris d'abord le scénario de chaque leçon et soumets-le-moi.
```

**État (25/11/2026)** : livré, scénarios non soumis (à la demande). Huit leçons au registre `js/lessons/index.js` (la
panne moteur en deux : au décollage, en campagne), jouées par le moteur d'`Initiation.js` en modèle réaliste, départ
décrit par la leçon (`startLessonSetup` dans simulator.js : en vol, en finale, au seuil ; vent, masse utilitaire, NAV 1).
Chaque leçon : objectifs, critères chiffrés mesurés en vol, chacun avec sa source (FAA-S-ACS-6C et 8C, EASA AMC1
FCL.235, FSF ALAR BN 7.1, POH 172P ; le reste marqué « non relu »), note sur 100 et mention (`LessonGrade.js` : écarts du
débriefing retenus par la leçon, −5 / −15 ; réussite au sens de l'ACS : toute tolérance dépassée = non réussi),
progression (`esme-progression`, meilleure note et essais affichés dans la fenêtre d'initiation), note rangée dans le
carnet de vols (`meta.lesson`, `grade`, `criteria`). Bouton Montrer : le moniteur vole l'étape (`InstructorPilot.js`),
critères alors notés « démontré », hors note. Même trajectoire à 60, 30 et 15 images/s : physique, systèmes, vent,
pilote automatique et enregistrement au pas fixe de 1/120 s (`PlaneControls`, `tests/frame-rate.test.js`). Tests :
`lesson-grade`, `instructor-pilot`, `lessons-*` (leçons jouées au banc Node), `e2e/lecon-*.spec.js` (chaque leçon jouée
par le moniteur dans le simulateur, note et progression).
**Reste à faire** : le jeu ne juge pas un champ quelconque (panne en campagne : champ désigné, l'aérodrome) ; perte
d'altitude aux décrochages non notée (pas de chiffre dans l'ACS) ; vrille notée sur le POH seulement (l'ACS PA.VII.D est
une tâche de connaissances) ; gains des démonstrations réglés au banc (non relus) ; une étape avec `wait` déjà accomplie
pendant l'attente est sautée (comportement du tour de piste, contourné dans les leçons).
Fait le 02/12/2026 : pose rendue interpolée entre les deux derniers pas (plus de saccade au-dessus de 120 images/s,
`tests/interpolation.test.js`). Fait le 03/12/2026 : la leçon (`Initiation.tick`, un pas sur 4), l'état de l'ILS, la
poussée et la masse du F-15, la poignée et le frein rotor du R44 au pas de la physique ; par image, seulement ce qui se
voit et s'entend (`tests/lesson-tick.test.js`).

---

### Lot 7. Carte réelle « Provence » autour de LFMA

**Pourquoi** : aujourd'hui le relief est procédural et les terrains (ESME, AIX) sont fictifs. Un vrai bout de Provence avec un vrai terrain change complètement l'expérience. Gros chantier : à faire une fois les lots 0 à 2 terminés.

**Prompt à coller :**

```
Ajoute une 4e carte « Provence » à côté de Campagne, Ville et Mer : relief réel autour d'Aix-les-Milles (LFMA),
environ 40 × 40 km, Montagne Sainte-Victoire comprise.
- Relief : MNT libre de droits avec attribution (Copernicus GLO-30 ou IGN RGE ALTI si la licence le permet),
  prétraité par un script dans tools/ en tuiles de hauteurs compressées (PNG 16 bits ou format équivalent),
  chargées par Terrain.js avec ses niveaux de détail actuels. Le reste du terrain procédural reste en dehors.
- Aérodrome LFMA : piste 15/33 réelle (position, orientation, longueur, altitude), taxiways et parkings
  simplifiés, fréquences et procédures VFR réelles (points d'entrée publiés) intégrées à ATC.js.
- Occupation du sol (forêts, cultures, villages, autoroutes) à partir de données ouvertes (OpenStreetMap, ODbL,
  avec attribution), avec les arbres et maisons déjà présents (Scenery.js, Nature.js).
- Taille du téléchargement maîtrisée : indique-moi le poids total avant de livrer.
Soumets-moi d'abord le plan, les sources de données et leurs licences.
```

**Fait (29/11/2026, branche `chantier/provence`)** : carte « Provence » de 50 × 40 km (au lieu de ~40 × 40 : décalée de
5 km vers l'est pour avoir toute la Sainte-Victoire), téléchargée seulement si on la choisit.
- Relief : IGN RGE ALTI (Licence Ouverte Etalab 2.0), 4 niveaux de 100 à 12,5 m en tuiles « ERT1 » (gzip, sans
  bibliothèque) par `tools/provence-relief.mjs` ; le jeu charge le niveau de 12,5 m (500 tuiles). Bords adoucis sur 5 km.
- LFMA : piste à sa position, son orientation (145,65° vrai), sa longueur (1 604 m) et son altitude réelles (AIP du SIA,
  AIRAC du 26 NOV 2026, `data/provence/lfma.json`) ; plan au sol simplifié du jeu (tourné de 34,35°). Radio : Aix Sol
  121.605, Aix Tour 118.755, ATIS 136.230, Provence Approche / Information 124.355 ; points VFR AN, AT, AE, AR (entrée et
  sortie), AS, AW ; tour de piste à l'est à 1 500 ft QNH ; piste en service selon le vent ; NDB ALM, VOR-DME MRM.
- Initiation (niveaux 1 et 2) au tour de piste publié de LFMA : vent arrière à la verticale du centre commercial, en 14
  virage vent traversier au-delà de la prison de Luynes (repères relevés dans OSM, `tools/provence-reperes.mjs`).
- Occupation du sol : OpenStreetMap (ODbL), extrait Geofabrik (`tools/provence-osm.mjs`) : 20 classes, 507 083
  bâtiments, routes, voies ferrées, rivières ; arbres et maisons du jeu posés dessus.
- Poids : 11,9 Mo publiés, 8,9 Mo téléchargés au premier chargement (iPhone compris), budget de 30 Mo.
- Mémoire iPhone (parcours WebKit, `iphone.spec.js`) : 253 Mo au plus sur Provence (C172 puis F-15), budget 400 Mo ;
  rien à réduire. i/s sur RTX (`tools/mesure-vol.mjs`, « Haut », 100 %, non plafonné) : à la relecture, Provence à -13 %
  de Campagne en cabine du C172 (3 essais) : ~380 maillages de maisons (un par case de 500 m) parcourus à chaque image
  (options `--profil`, `--objets`). Maisons réunies par blocs de 2 km : -3 % en cabine (3 essais), -2 % en vue
  extérieure, 0 % en F-15 (2 essais) : dans les ±10 %. Trajectoire mesurée : l'axe de la piste, pas le survol d'Aix.

Écarts avec la demande :
- Piste nommée **14/32**, nom de l'AIP en vigueur (renommée le 01 OCT 2026, AMDT 10/26 : déclinaison), et non **15/33**
  comme dans la demande (ancien nom, et celui que donnerait le cap vrai) : décision du 29/11/2026 (`runwayNames`).
- Zone de la Tour : la CTR AIX (9 points, AD 2 LFMA.17) ramenée à un cercle de 4 NM ; pas de déclinaison magnétique
  dans le jeu (caps vrais) ; ni VOR ni ILS à LFMA (AIP) : les leçons du lot 6 restent sur la carte Campagne.
- Plan au sol : celui du jeu, pas celui de LFMA ; seuils aux bouts de la piste revêtue (les seuils réels sont 123 m et
  232 m en retrait). Multijoueur : Wardog indisponible sur cette carte (un seul aérodrome), vol libre seulement.
- Non relus : licence de réutilisation des données du SIA, secteur du SIV, contours de la TMA et des zones voisines,
  centre commercial du vent arrière (choisi dans OSM, à 1,9 km de l'axe).
- Mémoire : `MemoryInventory` compte la carte graphique, les canvas et les sons, pas le tas JavaScript (grille du relief :
  25,6 Mo en plus).

---

### Lot 8. Poids du site et chargement

**Pourquoi** : point 12. Sur iPad et téléphone, chaque Mo compte ; GitHub Pages limite aussi la taille.

**Prompt à coller :**

```
Réduis le poids de ce qui est publié sans perte visible ni audible :
1. Sons : un seul format compressé lisible partout (Opus en .webm/.ogg plus AAC .m4a en repli pour Safari si
   nécessaire), généré par un script dans tools/ ; retire les WAV et FLAC publiés (AudioUnlock.js choisit déjà un
   format : adapte-le). Garde les originaux hors de la publication.
2. Modèles GLB : compression meshopt (ou Draco) et textures KTX2 / Basis, via gltf-transform dans un script tools/ ;
   charge les décodeurs depuis le même CDN versionné que three.
3. Ne publie plus asset/blender/ ni les sources .ac/.png de asset/airport/source (dossier source séparé ou
   exclusion de la publication).
4. Service worker : précache des fichiers du cœur du jeu pour un démarrage hors ligne après la première visite,
   sans casser le mécanisme actuel de mise à jour.
5. Mesure avant / après : poids total publié, poids téléchargé au premier lancement C172 sur la carte Campagne,
   temps jusqu'au menu (test e2e avec réseau limité).
6. Propose-moi (sans l'exécuter) une stratégie pour alléger l'historique git de 148 Mo (Git LFS ou réécriture).
```

**Fait (lot 8, 11/12/2026 ; détail et mesures : `docs/poids-du-site.md`)** : copie publiée filtrée
(`tools/publication.mjs`) et publication par GitHub Actions (`.github/workflows/publication.yml`, à mettre en service
dans les réglages du dépôt) ; sons en Opus et AAC (`tools/sons.mjs`, `js/AudioUnlock.js` ; 8 sons gardés en FLAC,
`js/SoundFormats.js`) ; OBJ du décor en gzip (`tools/obj-gz.mjs`, `js/Utils3d.js`) ; image du mode troll à la demande ;
table des empreintes limitée aux fichiers publiés ; mesure `tools/mesure-poids.mjs`. Premier vol C172 Campagne en 4G,
cache vide : PC 31,4 -> 17,9 Mo, iPhone 27,4 -> 16,1 Mo ; poids publié 176,5 -> 121,9 Mo. Écartés, mesures à l'appui :
meshopt (GitHub Pages compresse déjà les .glb en gzip ; sans perte, pas de gain) et KTX2 (avec perte ; gain surtout en
mémoire de la carte graphique : chantier à part). Historique git : stratégie de `docs/historique-git.md` validée par Milan le 11/12/2026 (clone partiel ; réécriture ciblée plus tard, poussée forcée par lui ; pas de LFS), rien d'exécuté. Point 4
du prompt (précache pour un démarrage hors ligne) : pas fait.

**Fait hors lot (26/11/2026, image identique au pixel)** : préchargement du seul modèle du Cessna utile (`media` dans
`index.html` : 7,4 -> 3,4 Mo sur tablette) ; sons chargés une tâche après le démarrage ; côté rendu, plafonniers des
hangars hors du groupe de leur aérodrome (programmes de shaders 130 -> 66), pièces fixes des boîtiers d'instruments
fusionnées (~46 appels de dessin en moins), rien de calculé sous la vidéo du choix de la carte, DOM écrit seulement
quand la valeur change. Écartés faute de gain mesuré ou d'image garantie : `mergeStatic` sur tout le Cessna, envoi des
textures du F-15 et du R44 par tranches (à mesurer texture par texture), afficheurs du tableau redessinés par zone.
Aucun test ne verrouille ces gains (appels de dessin, identité au pixel).

**Fait hors lot (29/11/2026, plantage sur iPhone)** : l'onglet était tué par WebKit (limite de mémoire, sans erreur
JavaScript). Cause : les trois voix neuronales françaises préparées dès l'ouverture (ONNX Runtime en WebAssembly, même
processus que la page : +1,2 Go mesurés dans WebKit, jamais rendus), ajoutées à ~450 Mo de textures, canvas et sons.
Corrigé sur iPhone / iPad seulement (`memoryLimited`, Device.js ; ordinateurs et Android inchangés) : voix de l'ordinateur par défaut (un seul modèle neuronal, à la
demande, si le joueur le choisit), sons à 24 kHz et météo à la demande, planches du tableau à mi-résolution et canvas
rendus dès l'envoi, cockpit du F-15 en 1024, ciel étoilé la nuit seulement, MSAA 2x, ombres 1024, cube du ciel 256.
Pour tous, sans effet visible : livrée du Cessna à la taille de son image d'origine, textures peintes libérées. Journal
persistant (`Journal.js`, panneau P, `esmeFreezes()`) et inventaire mémoire calculé (`MemoryInventory.js`), vérifiés par
`tests/e2e/iphone.spec.js` (WebKit, profil iPhone 13) contre le budget iPhone (400 Mo, « non relu » : aucune limite
publiée par Apple). Restent à faire : textures KTX2 / Basis des `*-mobile.glb` (point 2 ci-dessus : aucun outil de
conversion ici, et ~60 % des textures sont des canvas dessinés, non compressibles ainsi), F-15 et R44 libérés au
changement d'appareil (aujourd'hui gardés : ~45 Mo pour le F-15 sur iPhone), `r44-cockpit-mobile.glb`, cache des
livrées du R44, ciel étoilé en 2048 sur iPhone, et la vraie livrée des avions garés (fusionnés avant d'être peints, ils
ont toujours montré la livrée d'origine du modèle ; leur peinture, jamais visible, n'est plus faite).

**Fait hors lot (29/11/2026, menu principal fluide)** : arrivée au menu mesurée sur RTX 5070 Ti, Chromium avec fenêtre,
qualité Haut, 30 s après l'affichage du menu, 3 lancements par cas (`tools/mesure-menu-serie.mjs`, causes par la trace
Chrome : `tools/mesure-menu-analyse.mjs`). Avant : 13 à 16 images de plus de 50 ms par lancement (jusqu'à 502 ms) :
premier usage des programmes au dessin (passe d'ombre comprise), compilation de toute la scène qui suspendait le dessin,
travaux du chargement entassés entre deux images (relief, maisons, rochers, fleurs, arbres, Cessna, OBJ du kart, avions
garés), fins de décodage d'images et de sons groupées, contexte audio créé une fois le menu affiché. Après : profil du
navigateur déjà servi, aucune ; profil neuf (première visite), une seule, de 200 à 315 ms, vers 0,3 s : Chromium ferme
la page vide d'avant (`widget_base` -> `ProxyMain::Stop`, ~1 s après l'ouverture) en attendant que le processus GPU ait
fini de compiler ses programmes de dessin des canvas (Dawn, première visite seulement). Moyens : `FrameBudget.js`
(tranches, reprises au début d'une image, décodages un par image), objets retenus tant que leurs programmes ne sont pas
prêts (`holdUncompiled`, `compileShadows`), premiers usages et envois de textures après une image sautée, relief du
survol hors de l'image, textures en ImageBitmap, OBJ dans un worker, contexte audio créé pendant le téléchargement des
modules (iPhone / iPad : inchangés). Coût : l'image 3D derrière le menu arrive ~1,3 s plus tard (elle attend que tout ce
qui est déjà là soit prêt) ; fin du chargement en arrière-plan +0,2 s (profil servi), -0,5 s (profil neuf). Menus
suivants inchangés (`tools/mesure-menus-suivants.mjs`). Image du menu (`tools/mesure-menu-pixels.mjs`) : 126 pixels sur
3,2 millions, sur des arêtes d'avions garés et de hangars (ordre de dessin d'objets à égalité ; deux captures « avant »
diffèrent déjà entre elles). Page WebGL vide dans les mêmes conditions : aucune image de plus de 50 ms. Tests :
`frame-budget.test.js`, `obj-worker.test.js`. Reste : la fermeture de la page vide d'avant au premier lancement.

---

### Lot 9. Architecture de simulator.js

**Pourquoi** : point 10. Chaque nouvelle fonction ajoute des branches `if (jet) … if (heli) …` dans un fichier de 6 500 lignes : c'est là que naissent les régressions. À faire seulement avec les tests du lot 0 en place.

**Prompt à coller :**

```
Découpe simulator.js sans changer le comportement, par petites étapes, chaque étape avec npm run check vert :
1. Une interface commune d'appareil (AircraftAdapter : chargement, modèle de vol, systèmes, son, cabine, HUD,
   feux, données multijoueur) et une classe par appareil (C172, F15, R44) : plus aucune branche aircraftType dans
   la boucle principale.
2. Une machine à états explicite du jeu (chargement, menu, hangar, choix de carte, choix du départ, vol, crash,
   photo) qui remplace les booléens inMenu, inHangar, choosingSpawn…
3. Modules séparés : caméra, menus et fenêtres (DOM), combat, porte-avions, boucle principale.
4. style.css découpé par zone (menus, HUD, tactile, fenêtres, manuel) avec les mêmes sélecteurs.
5. Les gros scripts en ligne d'index.html déplacés dans des fichiers.
Avant de commencer : écris les tests e2e manquants qui couvrent ce que tu vas déplacer. Après : tableau du nombre de
lignes par fichier, et liste de ce que tu n'as pas déplacé et pourquoi.
```

**Fait** (03/12/2026, point 1, sous forme d'une table plutôt que de classes) : `AIRCRAFT_LOOP` dans simulator.js, une
entrée par appareil (fonctions et drapeaux : pas de physique, image, HUD, cabine, combat, touches, manette, porte-avions,
départ, hangar, livrées, réseau), lue par `aircraftLoop()`. Tests `aircraftType === / !==` : 64 -> 3, en 9 étapes
commitées une par une, `npm run check` vert à chacune, `check:full` en fin. Restent : les trois moteurs de son mis à
jour à chaque image (chacun se tait quand il n'est pas l'appareil piloté : le test est ce silence) et l'interface
tablette (`tabletApi.jet()` / `heli()` : contrat de TabletRegistry.js).

**Fait** (03/12/2026, points 2 à 5, une étape par commit, `npm run check` vert à chacune) :
- Point 2 : `js/GameState.js` (menu, aérodrome, hangar, choix du départ, vol ; transitions nommées, chacune écrit ce
  qu'écrivait le code remplacé ; `tests/game-state.test.js`). Les phases chargement, carte, crash restent lues par
  `gamePhase()` (fenêtres et état du vol, pas des booléens).
- Point 3 : 25 modules dans `js/sim/`, chacun `install<Nom>(S)` à la place exacte de la section d'origine (même ordre
  d'exécution, mêmes écouteurs), déplacés par `tools/extraire-module.mjs` (analyse de portée d'ESLint : variables du
  fichier lues par l'objet `S` de getters, rien de copié ni de figé) ; `tools/verifier-installations.mjs` refuse toute
  utilisation d'un module avant son installation ; `tools/nettoyer-imports.mjs`.
- Point 4 : `css/01` à `css/09`, morceaux contigus de l'ancien style.css chargés dans le même ordre (cascade identique,
  concaténation vérifiée égale à l'ancien fichier).
- Point 5 : rien de déplacé, voir plus bas.

| Fichier | Lignes avant | Lignes après |
|---|---|---|
| simulator.js | 9 388 | 3 964 |
| style.css -> css/ (9 fichiers) | 5 590 | 5 599 (222 à 1 633 par fichier) |
| index.html | 986 | 995 (9 feuilles au lieu d'une) |
| js/GameState.js | | 53 |
| js/sim/ : MainMenu 693, SpawnChoice 672, Warmup 383, AtcWindow 376, CameraControls 342, Logbook 340, Combat 333, Diagnostic 327, WorldLoading 315, Carrier 277, Wardog 234, NavRadios 211, Lessons 195, TouchPanels 189, FreezeRecorder 186, Camera 164, CabinPointer 163, HudState 140, TouchUi 121, TestApi 116, SettingsUi 106, Peripherals 99, FreezeWatch 97, PilotKeys 90, PlaneCollisions 76 | | 6 245 |

Pas déplacé, et pourquoi :
- La boucle d'images (`drawFrame`, `simulateStep`, `physicsChecks`, crochets `beforeTick` / `afterTick`) : cœur lu par
  les tests de source (`tests/interpolation.test.js`, `tests/cabin-overlay.test.js`), et chaque image touche presque tout ;
  la sortir n'ôterait rien de simulator.js sans y ajouter autant d'accès par `S`.
- `AIRCRAFT_LOOP`, `setAircraftType`, `buildWorld`, `updateView`, `updateCabinOverlay`, la météo (`setWeather`,
  `updateFog`), la fenêtre multijoueur : liés à des dizaines de variables du fichier, à faire quand un besoin les touche.
- Les scripts en ligne d'index.html (point 5) : tous petits (43 lignes au plus) et ce sont les filets du démarrage
  (feuille de style ratée rechargée, import map, couverture du menu, menu contextuel, relance après un démarrage raté,
  contexte audio) : ils doivent marcher quand un fichier ne se charge pas, donc rester dans la page.
- `S` : getters écrits par l'outil (un par variable lue par un module), pas une API conçue ; à réduire quand un module
  est retravaillé.

---

### Lot 10. Multijoueur et combat : fiabilité

**Fait** : point 2 (débit par joueur, messages bornés : 01/12/2026, `tests/multiplayer-messages.test.js`). Point 3
(03/12/2026) : tampon de 0,2 s (`js/SnapshotBuffer.js`), horloge commune par l'instant d'envoi de chaque message
(plus court trajet sur 4 s, horloge montrée rattrapée à 2 % au plus), courbe de Hermite entre deux états, prédiction
de 0,5 s au plus, saut (remise au départ) montré d'un coup ; tests `snapshot-buffer.test.js` (F-15 en virage : écart
à la trajectoire 0,76 m au lieu de 9,15 m, à-coups 4,3 m/s au lieu de 99,5) et `e2e/multijoueur-fluide.spec.js`
(relais local à latence, gigue et pertes, pilote simulé par un client mqtt plutôt qu'une seconde page : trajectoire
connue exactement ; écart au cercle 1,1 m au lieu de 6,7 m). Conséquence : l'avion d'un autre est montré ~0,2 s plus
la latence dans le passé ; les coups au but restent décidés par le tireur sur ce qu'il voit.
Retard adaptatif (03/12/2026, choix de Milan) : retard = intervalle d'envoi + gigue mesurée (95e centile) + 0,01 s,
entre 0,2 et 0,4 s, rejoint avec l'horloge à 2 % au plus (0,2 s sur une bonne liaison, ~0,28 s avec 120 ms de gigue :
images prédites 2,8 % au lieu de 12,9 %) ; prédiction à taux de virage constant (deux messages perdus en virage : sur
l'arc au lieu de 2,7 m à côté). Pilote de `e2e/multijoueur-fluide.spec.js` dans un worker de la page ; limite des
images prédites revenue à 15 % (relevé : 1 à 5 %, écart au cercle 0,00 m sur 9 passages).
Point 1 (03/12/2026, `js/HitCheck.js`) : le coup porte l'instant où le tireur voyait sa cible (horloge de la cible,
donné par le tampon), sa position, sa vitesse et son orientation ; la victime le compare à sa trajectoire des 6
dernières secondes et à l'état publié du tireur : F-15 seulement, instant plausible, tir annoncé dans les 4 s, tireur là
où il vole (200 m + 25 % du chemin), portée du canon, cible dans un cône de 30° devant son nez, 100 coups par seconde au
plus ; éclats de missile seulement après un AIM-9 tiré sur elle. Refusé : ignoré, compté (`multiplayer.suspects`),
noté au journal. Munitions non vérifiées (illimitées dans le jeu). Tests `hit-check.test.js`,
`e2e/multijoueur-hostile.spec.js` (coups inventés refusés). Point 4 : pastille de liaison (verte, orange, rouge) après
le nom de chaque joueur dans « En ligne », pertes et gigue en bulle d'aide (`js/LinkQuality.js`, seuils non relus ;
`link-quality.test.js`, `e2e/multijoueur-fluide.spec.js`). Lot 10 fait.

**Pourquoi** : `Weapons.js` le dit lui-même : « le tireur décide des coups au but ». Sur des relais publics, n'importe qui peut envoyer des coups au but inventés. Pas de serveur possible sur GitHub Pages, mais nous pouvons rendre la triche plus difficile.

**Prompt à coller :**

```
1. Le joueur touché vérifie chaque coup reçu : le message porte l'instant, la position et la vitesse du tireur ;
   la victime vérifie que la géométrie est plausible avec sa propre trajectoire enregistrée (distance, angle, temps
   de vol de l'obus, cadence de tir, munitions restantes), sinon le coup est ignoré et compté comme suspect.
2. Limitation du débit par joueur pour tous les types de messages (hit, missile, chat, voice, atc).
3. Interpolation des autres avions : tampon de 100 à 200 ms avec horloge commune, extrapolation limitée, et test
   automatique avec latence et pertes simulées (deux pages Playwright reliées par un faux relais local).
4. Indicateur de qualité de liaison par joueur dans la liste « En ligne ».
```

---

### Lot 12. Checklist interactive du C172 (06/12/2026, fait)

Consigne : `docs/consignes/02-programme-des-lots.md`. Listes du POH 172P, normales (section 4) et d'urgence (section 3),
dans `js/Checklists.js` (pur) : cochage automatique sur l'état des systèmes (`Systems.js`, même détection que
l'initiation : mixture, robinet, amorceur, master, démarrage, essai des magnétos R / L / BOTH à 1 700 tr/min, essai de la
réchauffe, trim, volets, vitesses), cochage manuel de ce qui ne se détecte pas, élément détectable laissé derrière un
élément fait signalé « sauté » (liste jugée à partir de son ouverture). Panneau discret en surimpression
(`js/sim/ChecklistUi.js` : F2, tuiles CHECK-LIST et DÉFI CHECK-LIST de la tablette, fonction « Check-list » des
périphériques), voix du moniteur en option (réglage `checklistVoice`). Défi chronométré de la mise en route à
l'envol, temps rangé dans le vol (`meta.checklistChallenge`, débriefing). Urgences ouvertes d'elles-mêmes : moteur
arrêté sans action du pilote (au roulage, sous 1 000 ft, en vol), givrage du carburateur ; lien avec le lot 11 (pannes
programmables, en cours à cette date) : `checklist.openFor(id)` ouvre la liste d'une panne, à appeler par le lot 11.
Reste « non relu » : libellés et pages du POH (aucun scan sur le poste ; `relu: false` sur chaque liste). Tests :
`checklists.test.js`, `e2e/checklist.spec.js`. Manuel : section « Check-list (Cessna) ».

---

### Programme des lots 11 à 19 (consigne du 03/12/2026 : `docs/consignes/02-programme-des-lots.md`)

Les « idées plus légères » de la section 4 deviennent des lots, une session et une branche `chantier/lot-NN-nom` par
lot, dans l'ordre 11 à 19 ; règles communes de la consigne (source primaire citée ou « non relu », PC, tablette et
iPhone, solo et multijoueur, budgets tenus, diagnostic continu sans anomalie nouvelle, tests Node et e2e, manuel,
tablette, périphériques, compte rendu de 5 à 8 lignes).
- **Lot 11. Pannes programmables et poste instructeur** : fenêtre « Pannes », pannes du C172 (POH section 3, AFH, IFH),
  du F-15 et du R44, carnet et débriefing, procédures, leçon « Pannes ». État ci-dessous.
- **Lot 12. Checklist interactive du C172** : checklists normales et d'urgence, cochage automatique, mode défi ;
  la checklist d'urgence d'une panne du lot 11 s'ouvre d'elle-même.
- **Lot 13. Modèle de vol réaliste du F-15** : 6 axes, Mach, commandes électriques, F100-PW-220, tests de performances.
- **Lot 14. R44 confronté à son manuel** : plafonds, Vne, autorotation (écarts relevés au lot 11 : lot 1, « Suite
  possible »), low-G, roulis dynamique, leçon « Autorotation ». État ci-dessous.
- **Lot 15. Vol de nuit** : balisage réel, clics radio, feux de l'avion, lumières du paysage, leçon de nuit.
- **Lot 16. Caméras** : tour, spectateur au seuil, caméra fixe, rejeu cinématique, suivi d'un autre joueur.
- **Lot 17. Interface en anglais** : fichiers de langue, choix dans les Réglages, test des clés manquantes.
- **Lot 18. Chasse aux valeurs « non relu »** : liste, sources primaires, tableau final.
- **Lot 19. Réalité virtuelle (WebXR)**, en dernier.

### Lot 11. Pannes programmables et poste instructeur (10/12/2026, fait sur `chantier/lot-11-pannes`)

Plan, décisions, notes de reprise et compte rendu : `docs/lot-11-pannes.md` ; sources de chaque panne :
`docs/lot-11-sources.md`. Module pur `js/Failures.js` (catalogue des trois appareils, déclencheurs maintenant, délai,
hauteur, vitesse, aléatoire), avancé au pas de la physique ; effets dans `Systems.js`, `JetSystems.js`,
`R44Systems.js`, `FlightModel.js` / `RigidBodyModel.js` (volets dissymétriques), `PitotStatic.js`, `Gyros.js`,
`InstrumentReadings.js` (filtre unique des instruments) ; fenêtre Commandes > Pannes (`FailuresWindow.js`,
`js/sim/FailuresUi.js`), procédures (`FailureProcedures.js`), gestes attendus (`FailureReactions.js`), carnet,
débriefing et rejeu fidèle ; leçon « Pannes » (`js/lessons/pannes.js` : dépression au panneau partiel, alternateur,
Pitot givré ; ACS FAA-S-ACS-6C Area VIII, POH p. 3-9). Tests : `failures*.test.js`, `pitot-static`, `gyros`,
`instrument-readings`, `flaps-split`, `failure-procedures`, `failure-reactions`, `failures-window`, `replay-failures`,
`lessons-pannes`, `lessons-engine-failure` ; e2e `pannes.spec.js`, `lecon-pannes.spec.js`.
- **Non fait** : volets dissymétriques montrés au braquage moyen sur le modèle 3D (une seule pièce `flaps`) ; F-15 sans
  hydraulique : pilotage aux moteurs et lacet de poussée dissymétrique non modélisés ; pilote de test de la leçon qui ne
  lirait que les instruments (le moniteur vole sur les valeurs vraies) ; écarts du R44 (autorotation, lacet) : corrigés au lot 14 (E1 : couple transmis ; E2 : calage du rotor).
- **Non relu** : liste dans `docs/lot-11-pannes.md` (« Non relu ») ; entre autres, courants et capacité de la batterie,
  dérive des gyros, délais d'huile, tout le F-15, facteurs d'autorité, délai de 60 s du critère PITOT HT.

### Diagnostic en temps réel (03/12/2026, fait)

Le jeu relève seul toute anomalie, chez chaque joueur : `js/AnomalyMonitor.js` (détecteurs, purs), seuils dans
`js/AnomalyThresholds.js` seulement (non relus : réglés sur le jeu), sonde de l'image `js/OutputProbe.js` (vignette
32 × 18 de l'image en lumière linéaire, réduite dans la carte graphique, relue sans attente : NaN, valeurs aberrantes,
scintillement à caméra stable). Performance (image > 50 ms, chute d'i/s durable, tâches longues, fuite de mémoire JS et
GPU, résolution ou préréglage en rafale), rendu (contexte perdu, erreurs WebGL, sortie, scintillement, historique des
nuages remis à zéro), physique au pas fixe (NaN, vitesse, accélération, charge, téléportation, sous le sol, pas
manqués), chargement (échec, lenteur, essais, CDN), multijoueur (messages refusés, saccades, débit), erreurs JS.
Journal persistant (`Journal.anomaly`), instantané comme F9 pour une anomalie grave (un par minute), voyant, liste du
panneau P, « Envoyer le rapport » (fichier) ; envoi automatique et anonyme sur réglage, proposé une fois
(`js/ReportSender.js`, `js/AnomalyReport.js`, sujet MQTT retenu), récupéré et regroupé par `tools/rapports.mjs`.
Premiers défauts trouvés par lui (03/12/2026) : points NaN de temps en temps sur le Cessna (sommets à normale nulle :
nervures d'emplanture, verres des strobes, pièces du tableau et des fichiers d'origine ; réparés au chargement,
`js/Normals.js`), lectures synchrones du jeu à zéro pendant la relecture de la sonde (tampon de lecture laissé lié par
three.js), changement de carte qui perdait `?qualite=` en mode test. Reflet du soleil sur la mer : aucun point infini
ni NaN (balayage de chaque point, `e2e/reflet-mer.spec.js`). **Ouvert** : en Ultra, après plusieurs changements de
hauteur du soleil faits par le test (pas en vol normal : 10 min en Ultra sans alerte), une erreur WebGL INVALID_VALUE
(1281) relevée de temps en temps par le diagnostic ; appel fautif pas encore trouvé (disparaît quand chaque appel est
vérifié). Et une remise à zéro de l'historique des nuages juste après un déplacement de l'avion par le test (Bas) : la
raison est maintenant notée dans l'anomalie (`raison`). Coût mesuré : 0,04 à 0,06 ms par image. Tests : `anomalies.test.js`, `e2e/anomalies.spec.js` (anomalies provoquées),
`e2e/anomalies-vol.spec.js` (`npm run test:anomalies` : 10 min de vol par carte et préréglage sans alerte).

Rapports v650 enquêtés le 10/12/2026 (F-15 sur Provence, préréglages changés en vol) :
- « erreur-webgl » 1286 (INVALID_FRAMEBUFFER_OPERATION) : écran noir où seul le HUD restait. La texture de profondeur de
  la scène, détachée de la cible par un préréglage sans lissage temporel, ni occlusion ambiante, ni nuages volumiques
  (Bas), y était recréée à sa taille d'avant par le HUD du F-15 qui la lisait encore, puis rattachée telle quelle à une
  cible d'une autre taille (résolution automatique changée entretemps) : three.js 0.174 ne refait pas le stockage d'une
  texture de profondeur qui existe (`blitFramebuffer` : « Attachments are not all the same size »). Corrigé : cible de
  la scène et texture de profondeur toujours refaites ensemble (`Graphics._resetSceneTarget`), profondeur rendue par
  `HudPass` après son dessin.
- Trouvé en chemin : cartes d'ombres et cibles de rendu d'un effet coupé gardées en mémoire (cibles de rendu en Bas,
  1440 × 696 : 94 Mo après Haut, 318 Mo après Ultra, 30 Mo pour un Bas choisi dès le départ) : rendues à la carte
  graphique (30 Mo partout ; `Graphics.releaseTargets`, `setShadows`).
- Tests : `e2e/prereglages-vol.spec.js`, `cible-scene.test.js`, `cibles-effets.test.js`.
- **Ouvert** : « fuite-memoire-gpu » de 100,5 Mo, fausse alerte au changement de préréglage, démontrée, pas corrigée.
  Pas de fuite à préréglage égal (F-15 sur Provence, trois tours Haut, Moyen, Bas, Ultra : mêmes cibles de rendu à
  chaque retour ; Moyen tenu 6 min en vol : +11 Mo, des dalles de relief), mais +94 à +112 Mo légitimes de Moyen à Haut
  (seuil : 96 Mo), que le détecteur, qui ignore le préréglage, prend pour une fuite (mode réel, même poste, sur la
  piste : 907,6 Mo en Moyen, 1 001,9 à 1 010,3 Mo en Haut ; rapport : 904,6 puis 1 005,1 Mo). Essai rejeté le
  10/12/2026 (commits 0c9afee et a2e5707, annulés) : une série de mesures par configuration du rendu (réglages de
  qualité et taille de l'image) ne relevait plus de vraies fuites. Cas qu'un correctif devra continuer à relever
  (simulation de la vérification indépendante, mesures toutes les 10 s ; délai du détecteur actuel, puis de l'essai
  rejeté) : fuite de 1 Mo/s avec 3 préréglages de 200 s en boucle (310 s, puis jamais en 2 h) ; 60 Mo par cran de
  résolution, 4 ou 5 crans de 100 s en boucle (310 s, puis jamais) ; 110 Mo par changement de préréglage, séjours de
  360 s (780 s, puis jamais) ; 1 Mo/s avec la résolution automatique errant sur 6 crans, séjours de 20 à 60 s (310 s,
  puis 340 à 2 080 s). Piste, pas encore mise en œuvre : une série unique, indépendante de la configuration, pour
  textures + géométries (643 à 659 Mo sur les 8 étapes de `e2e/prereglages-vol.spec.js`), et les cibles de rendu seules
  jugées par configuration, avec un test de fuite sous résolution changeante relevée dans un délai borné.
- **Ouvert** : « erreur-webgl » 1280 (INVALID_ENUM) au chargement, une seule session (GTX 1660 Ti, Chrome 154, Ville,
  C172) : pas reproduite sur RTX 5070 Ti (chaque appel WebGL vérifié depuis la création du contexte, mode test puis mode
  réel : aucune erreur sur 0,8 million d'appels). Piste non vérifiée pour le 1281 ci-dessus :
  `program.isReady()` appelé sur un programme détruit (`js/sim/Warmup.js`, `js/sim/WorldLoading.js`), `getProgramParameter`
  d'un objet supprimé rendant INVALID_VALUE dans Chrome.

Rapport v653 du 10/12/2026 (Campagne, C172, Ultra automatique, portable sur batterie) et `resolution-rafale` (7
sessions), enquêtés le 10/12/2026 (`docs/diagnostics/2026-12-10.md`) :
- Corrigé : finesse du relief changée en vol sans tout refaire dans l'image, une dalle de pleine finesse par image
  (`js/Terrain.js`) ; répartition des arbres sans objet ni angle par arbre (`js/Scenery.js`) ; bouton de la tour écrit
  seulement s'il change (`js/sim/AtcWindow.js`) ; résolution automatique jugée contre le plafond d'images du moment
  (menu à 30 i/s : plus de descente au plancher en 24 s), `setResolution` seulement quand un réglage de qualité change.
- **Ouvert** : images de « rendu » de 54 à 93 ms en vol sur batterie (RTX 5070 Ti Laptop), part principale des 114
  `image-longue` du rapport ; aucune correction ne la touche. Coût de base du rendu relevé par l'enquête : ~23 appels à
  `renderer.render` et 750 appels de dessin par image, `updateMatrixWorld` en tête du profil.
- Corrigé le 11/12/2026 (lot 8 de l'optimisation, `js/Terrain.js`) : une dalle de pleine finesse n'est plus construite
  dans l'image en vol. Construction pas à pas (une rangée par pas) hors de l'image, par tranches de FrameBudget, en vol
  comme au menu, et finesse préparée 400 m avant la limite (8 géométries d'avance au plus) ; update la prend toute prête
  là où il l'aurait construite, au même budget : mêmes dalles affichées aux mêmes images, géométrie identique à l'octet
  près (`tests/terrain-dalles.test.js` : pas des dalles de pleine finesse faits dans l'image, 713 -> 26 sur une
  trajectoire Provence de banc). Index des triangles partagé par finesse, lac, facteur de relief et eau calculés une fois
  par point. **Ouvert** : après un changement de préréglage en vol, une bonne part des versions grossières (moitié,
  quart, huitième) reste faite dans l'image par update (l'arrière-plan prend les dalles les plus proches d'abord), dans
  le budget d'une dalle de pleine finesse par image, qui sous-estime toujours leur coût (8 à 24 ms sur une trentaine
  d'images, non remesuré) ; banc : sommets construits dans l'image divisés par deux seulement. Gain en images à
  mesurer : `tools/mesure-premier-vol.mjs`, plusieurs essais par condition.
- **Ouvert** : `pas-manques` dans les deux premières minutes du vol (10 sessions depuis la 587, dont 5 à 0-2 kt et
  deux sur la carte Mer, sans dalles) : l'image d'entrée en vol est comptée (`AnomalyMonitor.missed` n'a pas de délai de
  stabilisation, `frame` en a 3 s). Non modifié : aucune mesure sur ces appareils.
- Corrigé le 11/12/2026 (lot 13a de l'optimisation pour les appareils modestes) : quand la qualité automatique
  baisse le préréglage, la résolution garde son rapport de pixels et ne remonte pas pendant 15 s
  (`setResolution('auto', { keep: true })`, `js/sim/SettingsUi.js`) ; avant, remise au plafond puis 5 crans de
  descente (environ 22 s de plus sous 42 i/s). Le choix du joueur remet toujours au plafond.
- Corrigé le 11/12/2026 (lot 13a) : remontée de la résolution gelée tant que le plafond d'images du moment est sous
  les i/s visées (menu à 30 pour 60, `Graphics.adaptResolution`) ; la baisse reste suivie au menu. Avant, elle
  remontait au menu et un appareil lent payait la descente au début du vol (vol, 90 s de menu, vol : 44 s sous 42 i/s
  contre 25 ; premier vol après 30 s de menu : 25 s contre 0).
- Ajouté le 11/12/2026 (lot 13a, sans effet sur un ordinateur qui tient ses i/s) : hystérésis de la résolution
  automatique sur tout téléphone ou tablette (Android compris, plus seulement iPhone et iPad) ; grand écran (surface
  CSS au-delà de 2,1 Mpx : 2560 × 1440 à 100 %, ultralarge, 4K à 150 %) : plancher de la résolution automatique à
  √(budget / surface), jamais sous 0,75, plafond inchangé (avant : plancher et plafond à 1, seul le préréglage
  tombait) ; qualité automatique : pas de Moyen → Bas tant que les i/s restent à 37,5 ou plus (1,25 × le plafond de
  30 i/s de Bas). Tests Node : `resolution-auto.test.js`, `quality-auto.test.js` ; à vérifier sur appareil réel
  (`tools/mesure-vol.mjs --gpu=intel` en 2560 × 1440, `tools/mesure-premier-vol.mjs --cpu=3`).
- **Ouvert** : `Settings._load` remplace à chaque visite un préréglage baissé par la qualité automatique par celui de
  l'appareil : l'iPad repart en Moyen et refait la descente (choix de conception à trancher ; relevé le 11/12/2026).
- **Ouvert** : `resolution-rafale` de la v653 à 261 s de vol, inexpliquée (le rapport ne garde pas l'historique de la
  résolution). Essai rejeté le 10/12/2026 : ne plus compter les crans dans le même sens rendait muets un appareil
  durablement entre 20 et 42 i/s (seul signal du diagnostic pour ce cas) et une remise au plafond toutes les 30 s.
- **Ouvert** (outillage) : `tools/diagnostic.mjs lire` et le relevé de nuit ne lisent que `esme-diagnostic-*.json` ;
  le fichier « Envoyer le rapport » du panneau P (`esme-rapport-<version>-<date>.json`) n'est pas lu.
  `tools/mesure-premier-vol.mjs` : le pilote s'écrase encore dans certains essais sans que l'outil le signale, et une
  seule mesure par condition ne permet pas de citer un gain.
- **Ouvert** (`npm run test:images` rouge sur main acb63d1, mesuré le 10/12/2026) : programmes compilés au chargement
  mais dessinés pour la première fois en plein vol. Ordinateur, Ville et Mer en multijoueur : ombre en cabine du F-15
  à +30 s (`hors scène (tDiffuse) <- ? / Mesh BufferGeometry / ShaderMaterial`) ; iPhone (préchauffage par
  échantillon) : `Mesh InstancedBufferGeometry / ShaderMaterial` en cabine vers +37 s (nuages ou particules) et
  `petalesL` du F-15 à +13 s en multijoueur.

Rapport iPad v725 du 11/12/2026 (Mer, F-15 sur le pont, Moyen automatique ; le joueur a vu des saccades), enquêté le
11/12/2026 (`docs/diagnostics/2026-12-11.md`) :
- Corrigé : l'écran de chargement était noté comme un seul « hors image » à la première image d'après (les 1 332 ms du
  rapport, les 3,0 s du relevé v653) : chaque image de l'écran compte, seuls les vrais trous sont notés, avec la part
  « écran de chargement » (`js/sim/FreezeRecorder.js`, `simulator.js`). Lumière du ciel (`scene.environment`) posée
  dès `setLightingLevel` et non au premier rendu (`js/Graphics.js`) : un joueur qui quitte le menu avant sa première
  image entrait dans le préchauffage sans IBL, puis la première image compilait d'un coup le ciel (PMREM) et les
  variantes IBL du porte-avions (1,3 à 2,8 s sans image sur ce poste). Test : `tests/e2e/entree-carte.spec.js`.
- `resolution-rafale` de l'iPad v725 (41,4 s) : alerte juste. Cinq crans de 1,5 à 1,0 à la vitesse la plus rapide
  permise depuis la fin du chargement, tous venus d'`adaptResolution` ; la baisse Moyen -> Bas repose sur des images
  lentes en vol (déduit des règles et d'un appareil lent simulé, pas d'i/s réels dans le rapport).
- **Ouvert** : `compileScene` lance d'un coup les ~38 programmes de la première vue du préchauffage : l'écran de
  chargement gèle encore de 0,1 à 2,6 s sous Chromium selon la charge du poste et 0,3 à 0,5 s sous WebKit.
  Essai par tranches rejeté (entrée de 3 à 5 s portée à 6,5 à 11,5 s).
- **Ouvert** : un programme `depth` compilé pendant un rendu du préchauffage sous WebKit (55 ms, 1 lancement sur 8 de
  `entree-carte.spec.js`) : variante d'ombre probablement absente du préchauffage.
- **Ouvert** : la liste des à-coups garde les 40 derniers ; un appareil lent en note 37 à 40 pendant l'entrée dans la
  carte, ce qui peut chasser les plus anciens d'un rapport. Les à-coups de 220 et 189 ms et le rendu de 144 ms au
  chargement de la page (avant le menu) ne sont pas enquêtés.

### Lot 15. Vol de nuit (10/12/2026, fait ; consigne : `docs/consignes/02-programme-des-lots.md`)

- **Balisage** (`js/RunwayLights.js`, pur ; dessiné par `js/Airport.js`) : feux de bord tous les 60 m à LFMA (AIP
  AD 2 LFMA.14 : LIL, blanc, jaune sur les 600 derniers mètres, rouge avant les seuils décalés de 232 m et 123 m), barres
  de seuil vertes et d'extrémité rouges, couleur selon le côté d'où on les voit (shader des points) ; PAPI éteint avec
  le balisage ; feux de taxiway bleus.
- **PCL** (AIP AD 2 LFMA.23.2) : 3 coups d'alternat sur la fréquence de la tour : brillance 2/4 ; 5 : 4/4 ; 7 :
  extinction ; touche N (et bouton de la radio de la tablette), COM 1 ou COM 2 selon le micro, radio alimentée. Tour
  fermée la nuit : balisage éteint jusqu'aux coups, rappel affiché à la tombée de la nuit. Multijoueur : l'état décidé
  est transmis aux autres joueurs (`Multiplayer.sendPcl`).
- **Ciel daté** (`js/Ephemeris.js`, pur ; `js/NightSky.js`) : temps sidéral (Meeus 12.4), Soleil et Lune de basse
  précision (Astronomical Almanac), phase (Meeus 48.4) ; 904 étoiles du Yale Bright Star Catalogue (magnitude ≤ 4,5,
  `js/data/Stars.js`, `tools/etoiles.mjs`) ; Lune éclairée par le Soleil dans le shader du dôme ; lumière de nuit
  venue de la Lune quand elle est à plus de 10°. Date : le jour même à 22 h (Paris), vu d'Aix, l'heure avance avec le
  temps simulé.
- **Paysage** (`js/GroundLights.js`) : fenêtres et lampadaires (sodium, LED) des rues en agglomération, un seul nuage
  de points : bâtiments et routes réels de Provence (120 000 points, 40 000 sur iPhone), villages inventés ailleurs ;
  Ville : fenêtres et lampadaires de `City.js` (déjà là). Éclairs : `Storm.js` (déjà là).
- **Avion** : feux de navigation par secteurs, anticollision, strobes, phares d'atterrissage et de roulage à cône
  (`AircraftLights.js`, déjà là) ; projecteur rouge de la console de plafond réglé par le rhéostat des instruments
  (`Cockpit.js`, même lumière que le plafonnier).
- **Leçon** « Tour de piste de nuit » (`Initiation.js`, niveau 1) : le tour de piste de l'initiation, de nuit, avec
  l'éclairage des instruments et le balisage allumé par le pilote.
Tests : `tests/runway-lights.test.js`, `tests/ephemeris.test.js` (exemples de Meeus), `tests/ground-lights.test.js`,
`tests/e2e/nuit.spec.js`, `tests/e2e/initiation-nuit.spec.js` (`npm run test:initiation`).
- **Non relu** : durée de l'allumage par PCL (15 min, FAA AIM ; l'AIP ne la donne pas) et fenêtre de 5 s ; même PCL
  appliqué aux terrains inventés ESME et AIX ; projecteur rouge du plafond (POH 172P section 7) ; proportions des
  fenêtres allumées et des lampadaires ; Lune dessinée deux fois plus grande que vraie (lisibilité de la phase).
- **Non fait** : feux du prolongement d'arrêt (SWY 14, 103 m, rouges) ; la Tour répond encore la nuit à la radio ;
  Voie lactée du panorama non orientée ; clair de lune sans effet de la phase sur l'éclairage.

### Lot 16. Caméras (10/12/2026, fait ; consigne : `docs/consignes/02-programme-des-lots.md`)

Caméras extérieures (`js/CameraShots.js`, pur ; posées par `js/sim/Camera.js`, choisies par `js/sim/CameraControls.js`) :
touche F2 (Maj + F2 : sens inverse), tuile « CAMÉRA EXTÉRIEURE » de la tablette (NAV ET VUE), fonction « Caméra
extérieure suivante » des périphériques. Ordre : poursuite, **tour** de l'aérodrome le plus proche, **spectateur au
seuil** (seuil le plus proche de l'appareil, à gauche dans le sens de l'atterrissage, 80 m de l'axe ; porte-avions :
plateforme de l'officier d'appontage), **caméra fixe** (posée là où était la caméra ; glisser : la déplacer autour de
l'avion), puis chaque autre joueur en ligne (**suivi** : poursuite autour de son appareil, ombres et décor centrés sur
lui, modèle détaillé selon la distance à la caméra ; retour à la poursuite quand il part). Caméras posées : cadrage qui
garde l'appareil au quart de l'image (molette : zoom). Rejeu : caméra **Cinéma** (plans enchaînés : poursuites sous trois
angles, passage devant une caméra posée sur la trajectoire, tour et seuil à moins de 4 km d'un aérodrome). Chaque
changement de caméra et chaque plan remettent à zéro les historiques temporels (`graphics.resetTemporal`).
Tour de LFMA à sa position réelle (OpenStreetMap, nœud `aeroway=tower`, comme la carte d'aérodrome de l'AIP : au
sud-ouest de la piste) ; ESME et AIX : devant la vigie du modèle ; porte-avions : passerelle d'aviation de l'îlot.
Tests : `tests/cameras.test.js`, `tests/e2e/cameras.spec.js`.
- **Non relu** : hauteur de l'œil dans la tour de LFMA (15 m ; ni l'AIP ni OSM ne la donnent), vigie des modèles
  (4 m sous leur sommet), passerelle du porte-avions (20 m au-dessus du pont), écarts du spectateur et du LSO.
- **Non fait** : le modèle 3D de la tour de LFMA reste à sa place du plan type (la vraie tour tombe hors de la
  plateforme aplanie, sur le relief réel).

### Lot 14. R44 confronté à son manuel (12/12/2026, fait sur `chantier/lot-14-r44` ; consigne : `docs/consignes/02-programme-des-lots.md`)

Plan, décisions (D1 à D52), « non relu », mesures avant / après de chaque étape et notes de reprise : `docs/lot-14-r44.md` ;
sources (pages, degré de lecture) : `docs/lot-14-sources.md` (POH R44 II RTR 462, Safety Notices, FAA-H-8083-21,
FAA-S-ACS-15) ; carte du code : `docs/lot-14-carte.md`. Variante : R44 II (Raven II), stabilisateur récent. Cessna et
F-15 inchangés (`FlightModel.js` intouché, perf-c172, flight-regression, empreintes : verts à chaque commit).
- **Moteur et couple** (E1) : puissance selon la pression d'admission et la température, calée sur 205 ch continus /
  245 ch 5 min (p. 1-5) et la plaque p. 2-9 (44 cases, 0,11 inHg au plus) ; couple transmis par le mât au fuselage : nez
  à gauche tout de suite à la panne moteur (p. 3-1 ; écart du lot 11 corrigé).
- **Rotor** (E2) : effet de sol, puissance induite, butée basse du collectif calés : HIGE 8 783 ft (POH ~8 800), HOGE
  4 805 ft (~4 400) à 2 500 lb, jour standard, idem à +30 et -20 °C ; VH 106 KTAS (108) ; autorotation collectif en bas
  97 % au poids mini (p. 3-2 ; écart du lot 11, 134 %, corrigé), 97-108 % tenus au collectif sinon ; taux mini
  1 350 ft/min, finesse 4,5-5,1 (p. 3-3).
- **Décrochage du rotor à bas régime et arrondi** (E3, D35, D36) : borne de charge des pales avec un plancher à
  80 % + 1 %/1 000 ft (p. 4-11, décision de Milan) ; arrondi du POH (40 ft, 8 ft, collectif juste avant le toucher) posé
  à 930 et 1 134 kg (90 et 317 ft/min), crash sans arrondi.
- **Vne du jour** (E4, `js/R44Limits.js`) : plaque p. 2-9 par altitude-pression et température, -10 kt au-delà de
  2 200 lb, -30 kt moteur coupé ; HUD (trait, trait haché moteur coupé, « VNE -- »), carnet et débriefing ; décrochage de
  la pale reculante ~10 kt au-delà en altitude (vibrations, nez haut, roulis à gauche).
- **Faible G, contact rotor-mât, roulis dynamique** (E5, D41) : écart disque / mât et butée du balancier, roulis non
  commandé, rupture au cyclique latéral franc (p. 2-5, SN-11) avec coups et vibrations d'avertissement ; aide au
  stationnaire qui applique la sortie de SN-11 et empêche la rupture (décision de Milan) ; renversement par la
  géométrie des patins (SN-9).
- **Anneau tourbillonnaire, alarmes, régulateur** (E6) : lever le collectif dans l'anneau aggrave la descente (SN-22) ;
  LOW RPM coupé collectif en bas, avertisseur de survitesse, voyant FULL THROTTLE (premier voyant générique du tableau),
  LOW FUEL retardé de 2 s ; régulateur PI à 101-102 %.
- **Masse, centrage, consommation** (E7, `js/R44WeightBalance.js`, `js/R44WeightBalancePage.js`) : bras p. 6-4, limites
  p. 2-3, enveloppe p. 2-4, page R44 de la fenêtre « Masse et centrage » (statut rouge hors limites, D48), masse et
  centrage suivis au carburant ; centre de gravité aligné sur le POH (D46) ; débit selon la puissance (~17-18 gal/h).
- **Leçon « Autorotation »** (E8, `js/lessons/autorotation.js`, `js/HeliInstructorPilot.js`) : autorotation
  d'entraînement et contrôle des 100 ft (p. 4-11, SN-38), panne moteur réelle et posé (p. 3-2) ; carte Campagne.
- **Manuel, tablette, périphériques** (E9) : section R44 du manuel (chiffres, Vne du jour, autorotation, dangers et leurs
  signes, masse et centrage) ; tablette SYSTÈMES > R44 LIMITES (Vne du jour, masse et centrage) et R44 AUTOROTATION
  (aide-mémoire p. 3-2) ; fonction « Régulateur (GOVERNOR) » des périphériques.
Tests : `tests/perf-r44.test.js` (banc `tests/helpers/r44-perf.js` ; mesures : `tools/mesure-r44.mjs`,
`tools/arrondi-r44.mjs`), `r44-limits`, `r44-weight-balance`, `r44-cockpit`, `lessons-autorotation`
(`tests/helpers/heli-lesson-bench.js`), `tablet-registry`, `gamepads`, `heli-model`, `r44-systems`, `failures-r44`
(empreinte du R44 refaite à chaque étape qui change le vol, raison dans le commit), `flight-review` ; e2e
`masse-r44.spec.js`, `lecon-autorotation.spec.js`, `vol.spec.js` (Vne du HUD), `alarmes.spec.js`.
- **Écarts restants** :
  - arrondi près de la limite avant du centrage : 33 échecs sur 54 chargements (`node tools/arrondi-r44.mjs` ; course du
    cyclique en plané, limite du modèle depuis D46) : récit « Arrondi du R44 au centrage avant » (`docs/lot-14-r44.md`
    § 7), sorti de la suite par décision de Milan (« Banc d'E3 + récit ») ;
  - loi d'arrondi du banc et de la démonstration : ballon (remontée à 11-15 ft), remise à plat nez ~30°, rotor 111-116 %
    pendant l'arrondi (p. 2-2 non tenu) ; non jugé (rotor jugé jusqu'à 40 ft par la leçon) :
    même récit « Arrondi d'autorotation du R44 » (décision de Milan du 12/12/2026) ;
  - descente de l'autorotation à 930 kg : ~1 500-1 780 ft/min (banc r44-perf), au-dessus du « usually less than
    1 500 ft/min » de SN-38, non retenu en critère de la leçon (D51, décision de Milan du 12/12/2026 : descente stabilisée) ;
  - badin de la cabine (texture FlightGear) : ni arc jaune 110-130 kt ni hachures à 100 kt (POH p. 2-7, D40) : corrigé par
    US-040 (branche `chantier/US-040-badin-r44`) ;
  - VH 106 KTAS contre 108 (D34 : la finesse du plané maxi borne la traînée) ; HOGE 4 805 ft contre ~4 400 (dans la
    tolérance) ;
  - régulateur lent en altitude (p. 7-6, sans chiffre) non modélisé ; rotor décroché : « nez qui pique » de SN-24 non
    reproduit, pales dans la poutre non modélisées ; décrochage de pale reculante loin au-delà de la Vne sous 2 000 ft
    (D37 : la plaque basse est bornée par autre chose) ;
  - 1 134 kg, collectif levé dans l'anneau : le régime s'effondre aussi (rotor ~59 %), descente jusqu'à ~3 500 ft/min.
- **Non relu** : `docs/lot-14-r44.md` § 5 ; entre autres, loi puissance / pression d'admission, consommation
  spécifique, inertie du rotor, butée du balancier (10°) et rotor déchargé (0,5 g), seuil de survitesse (106 %), formes
  de l'anneau, critères du posé (360 ft/min, 15 kt), délai de réaction de la leçon (2 s).
- **Suite possible** :
  - **badin de la cabine** (D40, en cours : US-040, branche `chantier/US-040-badin-r44`) : **chantier séparé, décidé par
    Milan le 11/12/2026**, après la fusion du lot 14, avec son propre `npm run check:full` et `npm run test:images`
    (image PNG incluse dans `asset/r44/r44-cockpit.glb`, condensés `tools/asset-hashes.mjs`) ; angles de l'aiguille
    relevés : 100 kt ≈ 229°, 110 kt ≈ 253°, 130 kt ≈ 297° (rotation autour d'un pivot à 3,8 px du centre du cadran
    imprimé : ~101,9 kt lus face aux hachures, récit US-132) ;
  - **récit « Arrondi du R44 au centrage avant : course du cyclique en plané »** (`docs/lot-14-r44.md` § 7 : à recopier
    dans le backlog unique avec son identifiant ; critères : 0 échec sur les 54 cas de `tools/arrondi-r44.mjs`, tests
    sourcés intacts) ;
  - loi d'arrondi du pilote du banc et de la démonstration (selon la réponse aux questions 6 à 8 d'E3) ;
  - régulateur lent en altitude, SN-24, VH, leçons R44 de plus (stationnaire, anneau, faible G).

## 4. Idées plus légères (une demande chacune)

- Mode « vol de nuit » avec éclairage de piste piloté par le pilote (PCL, clics radio sur la fréquence) (fait : lot 15).
- Pannes programmables par le moniteur ou aléatoires (alternateur, dépression, magnéto, instruments bloqués, volets) (fait : lot 11).
- Vue extérieure : caméras « tour de contrôle » et « spectateur au seuil » (fait : lot 16).
- Interface en anglais (l'ATC est déjà bilingue).
- Mode VR WebXR (lunettes autonomes type Quest dans le navigateur), une fois le lot 9 fait.
- Checklist interactive du C172 qui coche seule les éléments faits : lot 12, fait (06/12/2026).

## 5. Ce que je n'ai pas pu vérifier

- Je n'ai pas pu lancer le jeu dans un navigateur ici (pas d'accès au CDN jsdelivr depuis mon environnement) : rien sur le rendu, les FPS ou le son.
- Les mesures du constat viennent de `FlightModel.js` seul dans Node, sans relief (sol à 0), sans vent ni turbulence. Elles portent sur la physique du Cessna, pas sur la sensation en jeu.
- Je n'ai pas audité en détail ATC.js, Weapons.js, City.js ni les cabines 3D (lus en survol).
