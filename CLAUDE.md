# Simulateur de vol ESME

Simulateur de vol dans le navigateur (three.js, modules ES, aucun outil de construction) : site 100 % statique publié
par GitHub Pages depuis la branche `main`. Trois appareils (Cessna 172P, F-15C Eagle, Robinson R44), trois cartes
(Campagne, Ville, Mer avec porte-avions), multijoueur sans serveur (relais MQTT publics). Code et commentaires en
français. Feuille de route des chantiers : `docs/feuille-de-route.md`.

## Vérifier son travail (obligatoire)

Outillage : Node.js LTS ; une fois : `npm install`, puis `npx playwright install chromium webkit` pour les tests de bout en bout
(WebKit : parcours iPhone, `tests/e2e/iphone.spec.js`).
Le site reste statique : `package.json` ne sert qu'aux vérifications, rien de `node_modules` n'est publié.

| Commande | Contenu | Durée |
|---|---|---|
| `npm run lint` | ESLint, règles recommandées (`eslint.config.js`) sur tout le code (cache dans `node_modules/.cache`) | ~1 s |
| `npm test` | tests Node (`tests/*.test.js`) : modèles de vol, atmosphère, moteur et hélice, comportements réglés en jeu (non-régression), ILS, VOR, vent, masse et centrage, import map, performances C172P, décrochage du modèle réaliste | ~3 s |
| `npm run check` | lint + tests Node : **à lancer après chaque modification** | ~5 s |
| `npm run test:e2e` | Playwright (`tests/e2e/`, sauf l'initiation complète) : le vrai simulateur dans Chromium sans fenêtre, sur la carte graphique détectée (sinon WebGL logiciel SwiftShader ; `ESME_E2E_GPU=0` l'impose), sans réseau ; 3 simulateurs en parallèle au plus, à priorité basse, en temps accéléré ; les leçons du lot 6 jouées en entier ; projet `webkit-iphone` : parcours iPhone dans WebKit (profil iPhone 13, cartes Campagne et Provence), mémoire sous le budget iPhone à chaque étape | ~10 min (carte graphique), ~40 min (SwiftShader) |
| `npm run check:full` | check + test:e2e (`tools/check-full.mjs`), résultat enregistré pour le commit vérifié (verrou de fusion) | ~10 min (carte graphique), ~40 min (SwiftShader) |
| `npm run fusion -- <branche>` | fusion dans main (avance rapide) et push, seulement si le dernier check:full enregistré est vert et porte exactement sur ce commit (`tools/fusion.mjs`) | quelques s |
| `npm run test:chargement` | Playwright : chargement robuste, 50 parties chargées d'affilée à travers le réseau simulé du serveur de test (4G partagée 1,1 Mo/s, latence 60 ms, 1 % de réponses coupées, 0,5 % de 503 ; `ESME_NET_*`, `ESME_LOADS`), mise en ligne simulée au milieu, cache vide et plein (`?sw=1`) : aucun message d'erreur toléré ; relevé dans `test-results/chargement-robuste.json` ; quand lancer : modification de `Net.js`, `Loading.js`, `sw.js`, des chargeurs ou de `lib/` | ~40 min |
| `npm run test:anomalies` | Playwright : diagnostic en temps réel, aucune fausse alerte sur 10 min de vol en temps réel par carte (4) et par préréglage (5), Cessna en vol au KAP 140 (carte Mer : pilote de test) (`tests/e2e/anomalies-vol.spec.js`, `ESME_ANOMALIES_MINUTES`) ; quand lancer : modification de `AnomalyThresholds.js`, `AnomalyMonitor.js`, `OutputProbe.js` ou des branchements du diagnostic | ~75 min |
| `npm run test:images` | Playwright : première minute de vol sans image de plus de 100 ms, C172, F-15 et R44 sur les 4 cartes, profils ordinateur et iPhone (`tests/e2e/images-vol.spec.js`, `playwright.images.config.js`, un simulateur à la fois, en temps réel ; hors de test:e2e et de check:full) ; poste libre exigé (`tests/e2e/poste-libre.js` : attend la fin de tout autre banc, sinon mesure non valable) ; WebKit : durées non jugées (~10 i/s sous Windows), programmes au premier usage en vol jugés ; quand lancer : modification du préchauffage (`js/sim/WorldLoading.js`, `prepareForDisplay`, `Graphics.js`, `Overlay.js`, modèles et cabines, lumières de la scène) ; résumé : `node tools/images-vol-resume.mjs` | ~45 min |
| `npm run test:initiation` | Playwright : initiation complète sur le modèle réaliste, chaque étape validée par sa condition, carte Campagne (`tests/e2e/initiation.spec.js`) et carte Provence à LFMA (`tests/e2e/initiation-provence.spec.js`, tour de piste publié), même pilote de test `initiation-driver.js` ; quand lancer : voir les règles ci-dessous ; en temps accéléré ×8 | ~4 min |

Règles :
- Quand lancer quoi (décision du 20/11/2026) : pendant le travail, seulement `npm run check` ; `npm run check:full` une
  seule fois, juste avant le commit ; `npm run test:initiation` seulement si la leçon ou le vol du Cessna ont changé
  (`js/Initiation.js`, `js/ATC.js`, `js/RigidBodyModel.js`, `js/FlightModel.js`, `js/data/C172pAero.js`, `js/Cessna172.js`,
  `js/Propulsion.js`, `js/Atmosphere.js`, `js/InputRamp.js`, `js/PlaneControls.js`), une seule fois avant le commit. Les
  tests de bout en bout tournent en parallèle et en temps accéléré (`window.__sim.setTimeScale`, mode test seulement : même
  physique, pas de 0,1 s au plus ; radio et moniteur muets et accélérés).
- Verrou commun de la carte graphique (05/12/2026, `tools/verrou-gpu.mjs`, `tests/verrou-gpu.test.js`) : tout banc de mesure de durées sur la carte graphique le prend (`await prendreVerrouGpu({ nom, attenteMax })` -> `rendre()` ; déjà pris par `npm run test:images` (globalSetup `tests/e2e/verrou-gpu-setup.js`) et par les bancs de `tools/` qui passent par `mesure-commun.mjs` `open()`, plus `mesure-menu-serie`, `mesure-charge-tests`) ; fichier `<.git commun>/esme-verrou-gpu.json`, un banc à la fois toutes copies confondues, verrou d'un processus mort repris (pid, redémarrage), hérité par les processus enfants ; `poste-libre.js` reste le second filet.
- PC utilisable pendant les tests (02/12/2026) : 3 simulateurs au plus, jamais plus du quart des cœurs logiques
  (`playwright.config.js`) ; tout le lancement à priorité « inférieure à la normale » (`tests/e2e/keep-awake.js`, héritée
  par workers et navigateurs ; Chromium en `--in-process-gpu`, sinon il relève son processus GPU au-dessus de la normale).
  Rendu (02/12/2026) : carte graphique par défaut quand Chromium sans fenêtre en trouve une (Direct3D 11 ; détection une
  fois au lancement par `tests/e2e/gpu-detect.js`, nom du moteur WebGL ; ligne `[e2e] Rendu : …` en tête de la sortie),
  repli automatique sur SwiftShader sinon ; `ESME_E2E_GPU=0` impose SwiftShader (même image sur tout poste),
  `ESME_E2E_GPU=1` la carte graphique. Références d'images à part pour la carte graphique (suffixe `-gpu`). Pas de
  limite de cœurs : en SwiftShader, le rendu logiciel prend tous les cœurs quel que soit le nombre de pages, la priorité
  basse garde le poste réactif. Mesures (`tools/mesure-charge-tests.mjs`,
  durée et charge processeur moyenne du poste, check:full complet, Core Ultra 7 270HX + RTX 5070 Ti) : avant (10
  simulateurs) 60 min, 85 %, 2 parcours iPhone hors délai ; SwiftShader 3 simulateurs 39,8 min, 95 %, 63/63 ;
  carte graphique 9,6 min, 20 %, 63/63. Pour une leçon du lot 6 seule : `npx playwright test tests/e2e/lecon-<id>.spec.js`.
- Attentes des tests e2e en temps SIMULÉ (25/11/2026 : `check:full` passé 5 fois de suite sans relance) : toute attente
  d'un état du vol passe par `simWait` / `waitSimSeconds` (`tests/e2e/sim-time.js`, horloge `window.__sim.simTime`), jamais
  par un délai en temps réel ; chargement et menus : `waitStarted` / `waitPhase` (délai de chargement). Un pilote de test
  tourne dans la page à chaque pas de physique (crochet `controls.beforeTick`), pas dans un `setInterval`. Le délai
  Playwright par test (60 min) n'est qu'un filet. Chaque lancement Playwright a son propre serveur de test, sur un port
  libre choisi au lancement (`playwright.config.js`, `ESME_E2E_PORT`).
- Ne jamais annoncer une tâche finie sans `npm run check` vert, et dire quels tests couvrent la modification (tests
  existants qui l'exercent, ou tests ajoutés). Pas de test qui la couvre : le dire aussi.
- `npm run check:full` est obligatoire quand la modification touche au rendu (Graphics, shaders, modèles 3D, cabines),
  à l'interface (`index.html`, `css/`, menus, fenêtres, tactile), au chargement (`Loading.js`, écran de chargement,
  assets, import map) ou à `simulator.js`, et toujours en fin de lot.
- Toute modification du modèle de vol (`FlightModel.js`, `RigidBodyModel.js`, `data/C172pAero.js`, `InputRamp.js`, `HeliModel.js`, `Cessna172.js`, `F15.js`, `PlaneControls.js`,
  `Atmosphere.js`, `Propulsion.js`)
  doit garder les tests de performances verts (`tests/perf-c172.test.js`) ou les faire passer au vert. Ne jamais
  assouplir une tolérance ni changer une source : elles viennent du manuel de vol du 172P (POH édition 1985,
  D1251-13, relu sur scan ; mêmes performances que 1981) et de la fiche FAA TCDS 3A12 (rév. 69, p. 13-14), chaque
  valeur avec sa figure et sa page. `tests/flight-regression.test.js` (envol sans saut, arrondi,
  vent de travers, relâchement du manche : bornes mesurées sur le modèle d'avant le lot 1) doit rester vert aussi.
- Variante de référence : Cessna 172P (1981, Lycoming O-320-D2J de 160 ch, 2 400 lb) partout : modèle 3D, sons, moteur,
  masse et centrage (`WeightBalance.js`), performances. Ce qui n'a pas été relu dans une source primaire est marqué
  « non relu » dans le code.
- Aucun test en `todo` aujourd'hui. Un todo
  ne se pose que pour un chantier identifié de la feuille de route, jamais pour faire passer une vérification.
- Un test qui échoue à cause du banc d'essai (automatisme de test, tolérance numérique de l'intégration) se corrige dans
  `tests/helpers/` ; un test qui échoue parce que le simulateur est faux reste rouge.

## Mode test du simulateur (`?test=1`)

`index.html?test=1` (voir `TEST_MODE` dans `simulator.js`) : multijoueur coupé (`Multiplayer.offline`), arbres EZ-Tree
du CDN non chargés (`Scenery` : `trees: false`), voix muettes (`RadioVoices` mode 'silent' : chaque message dure son
temps de lecture), musique du mode troll coupée, service worker
non enregistré, graines fixes (vent, rafales, aile qui tombe : `Random.js`), vent sur le temps de vol (`Wind.now`, même vent à
chaque essai), qualité « Bas » sans toucher aux réglages
enregistrés (`Settings.persist = false`). `window.__sim` : `phase` (chargement, menu, carte, aerodrome, hangar, depart,
vol, crash), `state` (vitesse, altitude, cap, moteur…), `controls`, `model`, `setThrottle`, `setInput`, `setFlapLevel`,
`errors`, `preset` (`?qualite=nom` : autre préréglage que Bas), `visibility(a, b)` (visibilité de jeu), `cloudField()`, `cloudDensity(p)`, `setCloudClock(s)`, `setMetar(texte)` (météo réelle sans réseau), `setWeather(nom)`, `setThermals(on)` (thermiques, coupées en mode test),
`recorder`, `flightStore`, `endFlight`, `lastFlight`, `startReplay` / `stopReplay` / `replay` (carnet de vols),
`simTime` (temps simulé en s depuis le chargement : base des attentes e2e), `setTimeScale(n)` (temps accéléré, 1 à 32, mode test seulement : pas supplémentaires de 0,1 s au plus avant
chaque image, `simulateStep` ; attentes de la radio divisées d'autant, `js/TimeScale.js`), `memory()` (mémoire de l'instant, octets
par poste : `MemoryInventory.js`), `memoryDetail(n)` (plus gros éléments), `memoryBudget` / `overBudget()` (budget iPhone),
`contextEvents` (pertes et retours du contexte WebGL : perdu, rendu, restaure, echec), `failNextContextRestore()`,
`releasedTextures()`, `textureSpread(nom)` (contenu d'une texture dessinée, relu dans la carte graphique), `journal` (`Journal.js` ; en mémoire seulement en mode test),
`graphicsCaps()` (MSAA, demi-flottants, ombres, cube du ciel), `loadingDone`, `anomalies` (diagnostic en temps réel : `entries`,
`snapshots()`, `sent()`, `report()`, `probe()`, `cost()` / `resetCost()`, `configure(seuils)`, `provoke(type)` : physique-nan,
sortie-nan, scintillement, fuite, contexte, fichier, erreur), `placeInFlight({ altitudeFt, speedKt, headingDeg })`.
`?proposer=1` : proposition d'envoi des rapports montrée aussi en mode test. Le changement de carte recharge la page en
gardant `?test=1`. `window.esmeDebug` existe aussi, en tout mode, ainsi que `esmeFreezes()` (avec `journal` : session
précédente, mémoire, plus gros éléments) et `esmeJournal()` (journal en texte, copié). Les tests e2e (`tests/e2e/vol.spec.js`) passent par les vrais
boutons du menu ; `tests/e2e/server.js` sert `index.html` avec three et mqtt pris dans `node_modules` (versions
épinglées dans `package.json`, vérifiées par `tests/import-map.test.js`) ; les captures sont dans `test-results/`.

## Git

- Quand check:full est vert, fusionne la branche du chantier dans main et pousse sans attendre ma confirmation (règle du
  02/12/2026), **seulement par `npm run fusion -- <branche>`** (verrou du 03/12/2026, après une fusion poussée sur un
  check:full rouge). `npm run check:full` enregistre son résultat pour le commit vérifié (`tools/check-full.mjs` :
  copie de travail propre au départ et à l'arrivée, même commit, check complet sans argument ; relevés dans
  `<.git commun>/esme-verifications/<commit>.json`, le dernier lancement fait foi) ; `npm run fusion` (`tools/fusion.mjs`)
  refuse tout commit sans relevé vert à lui, fusionne en avance rapide dans la copie où main est extraite
  (`../ESME-SIMU-2-chantiers/fusion`) et pousse. `.claude/settings.json` interdit `git merge`, `git push`, tout
  `git pull` qui fusionne ou rebase (seul `git pull --ff-only` est permis, règle du 03/12/2026 : deux postes ; `npm install`
  règle aussi `pull.ff only`), `git update-ref`, `git branch -f main`, `gh pr merge` et l'écriture dans `.git/` : un
  chantier se met à jour par `git rebase main`. Testé par `tests/fusion-verrou.test.js` (check rouge : fusion refusée, main et origin inchangées).
- Message de commit : une ligne au format `type(zone): résumé` (ex. `fix(carrier): brin d'arrêt tient plein gaz`),
  puis une ligne vide et le détail (ce qui change, pourquoi, tests qui le couvrent). Types : `feat`, `fix`, `perf`,
  `refactor`, `test`, `docs`, `chore`. Zones : `flight`, `heli`, `f15`, `carrier`, `atc`, `ui`, `audio`, `multi`,
  `scenery`, `terrain`, `tests`, `tooling`… **Jamais la réponse du chat comme message de commit.**
- Hook `commit-msg` versionné (`.githooks/`, activé par `npm install` : script `prepare`, `core.hooksPath`) : il met au
  format tout message qui n'y est pas, sans jamais refuser le commit (depuis le 22/11/2026 : type deviné d'après les mots,
  zone d'après les fichiers ; un message bien écrit reste la règle) (sauf les messages écrits par git : fusion, annulation, `fixup!`/`squash!`/`amend!` d'un
  message au format). Testé par `tests/commit-msg.test.js`. `npm install` règle aussi `commit.template` = `.gitmessage` (VS Code pré-remplit le message au format) ; `.vscode/settings.json` limite la première ligne à 100 caractères et donne le format au bouton de génération du message. Avec `core.hooksPath`, git ne lit plus `.git/hooks` : un hook
  local s'ajoute dans `.githooks/`.
- Ne pas committer `node_modules/`, `test-results/`, `playwright-report/`, `*.blend1` (voir `.gitignore`).
- Aucun travail ne vit hors du dépôt (règle du 29/11/2026, après la perte de deux chantiers dans un dossier temporaire
  vidé) : toute étape terminée, y compris par un agent ou une tâche de fond, est commitée sur une branche avant d'être
  annoncée. Pas de copie de travail dans un dossier temporaire : un travail en parallèle se fait dans un `git worktree`
  hors des dossiers temporaires (ex. `../ESME-SIMU-2-chantiers/<nom>`, branche `chantier/<nom>`), commité au fil de
  l'eau ; les scripts de mesure à garder vont dans `tools/`.

## Numéro de version (obligatoire après chaque modification)

Le numéro affiché au menu principal (« Version 0.N (date) ») vient de `js/Version.js`, généré par `tools/version.sh`
(N = nombre de commits, celui qu'on prépare compris).

À la fin de chaque tâche qui modifie le projet :
1. lancer `sh tools/version.sh` (après la dernière modification de fichier) ;
2. donner le numéro dans la réponse finale : « Version 0.N », N lu dans `js/Version.js`.

Ne jamais modifier `js/Version.js` à la main.

## Carte de l'architecture

Site statique : `index.html` (page, menus, fenêtres, scripts en ligne : relance après un démarrage raté, menu contextuel
coupé, contexte audio créé pendant le téléchargement des modules sauf sur iPhone / iPad, import map three / mqtt servis
par le site depuis `lib/<nom>@<version>/`, copiés de node_modules par `tools/vendor.mjs` : fermeture des imports du jeu,
vérifiée par `tests/import-map.test.js` ; ez-tree et voix neuronales restent sur des CDN, facultatifs), `css/` (feuille de style en 9 morceaux contigus chargés dans l'ordre : `01-page-vol` à
`09-carnet-diagnostic`, lot 9), `simulator.js` (cœur : ~4 000 lignes, voir plus bas) et ses sections dans `js/sim/`, les
modules de `js/`, `sw.js` (service worker : dernière version servie malgré le cache de GitHub Pages, assets et CDN en
cache ; fichiers à empreinte `?h=` et `lib/` gardés sans revérification), `manuel.html` + `manuel.js` + `manuel.css` (manuel du joueur), `asset/` (modèles 3D, sons, textures, vidéos du
menu ; `asset/blender/` : scripts et sources Blender), `data/` (CSV du décor), `tools/` (version.sh, musique du mode troll, banc du rendu `mesure-vol.mjs` (`--preset`, `--gpu=intel`, `--distants=N`, `--copie=`) et captures fixes `captures.mjs` (`docs/captures/`), `sonde-gpu.mjs`, `hud-f15.mjs` (captures du HUD du F-15 en cabine, en vol, par arme, cible factice), `cabine-transparents.mjs` (transparents des cabines face à un nuage et dedans : relevé et captures), `scintillement.mjs` (scintillement, netteté du sol, marches des dégradés du ciel, régularité du mouvement de la caméra, `--iphone` (réglages d'iPhone sur la carte graphique du PC), `--resolution`, `--avion=f15 --vitesse --tangage --tranche` : haut au-dessus des nuages, caméra fixe ou en vol, effets coupés un par un), `mesure-charge-tests.mjs` (durée et charge processeur d'une vérification),
mesures de l'arrivée au menu principal sur la vraie carte graphique : `mesure-*.mjs`, documentées en tête, résultats dans
`test-results/mesure-menu/`).

Découpage de simulator.js (lot 9, 03/12/2026) : état du jeu dans `js/GameState.js` (`game.inMenu`, `game.inHangar`,
`game.choosingSpawn`, transitions `menu()`, `hangar()`, `spawnChoice()`, `fly()`…). Sections déplacées dans `js/sim/`
(MainMenu, SpawnChoice, Camera, CameraControls, Combat, Carrier, Wardog, AtcWindow, NavRadios, Lessons, HudState,
SettingsUi, Peripherals, TouchUi, TouchPanels, CabinPointer, PilotKeys, PlaneCollisions, Logbook, Diagnostic,
FreezeRecorder, FreezeWatch, Warmup, WorldLoading, TestApi) : chacune `export function install<Nom>(S)`, appelée à la
place exacte de la section (même ordre d'exécution) ; `S` (en tête de simulator.js, entre les marqueurs « S : ») : un
getter (et un setter si écrit) par variable du fichier lue par un module ; ce qu'un module rend est lu par sa poignée
(`combat.x`, `nav.ils`…). Outils : `tools/extraire-module.mjs` (déplace une section, analyse de portée d'ESLint),
`tools/verifier-installations.mjs` (aucune utilisation d'un module avant son installation ; à lancer après chaque
déplacement), `tools/nettoyer-imports.mjs`. Un accès par `S` au moment de l'installation à un module installé plus bas
n'est vu que par les tests e2e.

`simulator.js` tient la scène three.js, la boucle d'images (`drawFrame`), les menus (principal, carte, aérodrome, hangar,
départ), les caméras, les fenêtres (paramètres, météo, carte, tour, en ligne, profil, masse et centrage), le mode test
(`TEST_MODE`, `window.__sim`), le branchement de tout ce qui suit, et ce qui est propre à chaque appareil : table `AIRCRAFT_LOOP` (juste après la
déclaration de `aircraftType`, lot 9 étape 1 : boucle de simulation, HUD et cabine, combat, touches et manette, porte-avions,
départ, hangar, livrées, réseau ; drapeaux et fonctions décrits en tête), lue par `aircraftLoop()` ; plus que 3 tests
`aircraftType ===` (sons, interface tablette).
Travail par image évité sans changer l'image : au choix de la carte, sous la vidéo, seul le réseau tourne (physique,
sons, décor reprennent quand elle s'efface) ; avion caché sans feu allumé, seule sa propre matrice est recalculée ; DOM
écrit seulement quand la valeur change (`setHidden`, `setText`). Plafonniers des hangars rangés hors du groupe de leur
aérodrome (`AirportNetwork.build`) : nombre de lumières constant, pas de seconde variante des shaders.
Menu principal sans image de plus de 50 ms (29/11/2026, première visite comprise ; mesure : `tools/mesure-menu.mjs`,
`tools/mesure-menu-serie.mjs`) : à la première visite seulement (marqueur localStorage `esme-menu-vu`), l'écran de chargement
couvre le menu jusqu'à ses premières images 3D et la fin de leur préparation (`menuCover` dans simulator.js, 8 s au plus ;
test « lancement » de `tests/e2e/vol.spec.js`) ;
tout ce qui se charge derrière lui passe par tranches entre les images (`FrameBudget.js` ; décodages d'images et de sons
lancés un par image : `oneByFrame`) ; un objet qui arrive dans la scène est retenu (calque caché) tant que ses
programmes (passe d'ombre comprise : `compileShadows`) ne sont pas compilés et utilisés une fois hors du dessin, et ses
textures envoyées (`holdUncompiled` / `warmUp`, post-traitement compris : `Graphics.precompilePasses` ; relevé :
`esmeDebug.menuWarm`) ; relief du survol construit hors de l'image (`Terrain._buildInBackground`) ; textures décodées
hors du fil principal (`Loading.loadTexture`, ImageBitmap ; pas sur iPhone / iPad) ; OBJ du décor lus dans un worker (`ObjWorker.js`,
`ObjData.js` ; pas sur iPhone / iPad).
Première minute de vol sans image de plus de 100 ms (04/12/2026, `npm run test:images`, `docs/images-premier-vol.md`) :
appareil choisi au hangar préparé avant de pouvoir partir, boutons grisés (`prepareAircraft` de `js/sim/WorldLoading.js` :
extérieur, cockpit, pièces cachées, passe d'ombre, premier usage des programmes, textures par tranches, variantes de nuit) ;
variantes de nuit de l'appareil du départ compilées sous l'écran de chargement (`precompileNightLightsNow`), sans changer le
programme de dessin des matières (`keepCurrentPrograms`) ; compilations faites avec les lumières de la scène seulement
(`prepareForDisplay`) ; passe des transparents (`OverlayPass`) dessinée avec les lumières de la scène (même variante).

Appareils et physique (`js/`) :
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
  sans aile qui tombe au hasard) ; données sous GPL-2.0 dans `data/C172pAero.js` (UIUC,
  JSBSim c172p). Choisi par le réglage « Modèle de vol (Cessna) » (`flightModel`, réaliste par défaut depuis le 21/11/2026, simplifié au choix), au départ
  (`syncPlaneModel` dans simulator.js), jamais sur la carte Mer. `InputRamp.js` : montée progressive des commandes
  clavier et tactiles du modèle réaliste (réglage `controlRamp`, « Vive » par défaut ; palonnier automatique : aide `autoRudder`). `HeliModel.js` : hélicoptère R44
  (élément de pale, patins), même interface. `PlaneControls.js` : clavier, tactile et axes des périphériques
  (`setAxisInput`, sans montée progressive) -> commandes du modèle, valeurs des instruments ; tout au pas fixe de 1/120 s
  (`update(delta)` rend le nombre de pas ; affichage interpolé entre les deux derniers pas, `interpolate`, activé par simulator.js : mouvement régulier à toute cadence d'images, état du calcul remis en place avant les pas, ce que le jeu écrit entre deux images gardé axe par axe ; `physicsScope(fn)` : contrôles d'une image sur l'état du calcul (collisions, eau, porte-avions : `physicsChecks` ; état réseau : `sendNetworkState` ; l'enregistreur échantillonne dans `afterTick`) ; crochets `beforeTick` : vent, masse d'air, état de l'ILS, poignée et frein rotor du R44, pilote automatique et moniteur ;
  `afterTick` : systèmes, poussée et masse du F-15, charge, enregistrement, leçon (`Initiation.tick`, un pas sur 4 ; `Initiation.update` par image : cibles, balises, cadres)), d'où la même trajectoire à toute cadence d'images
  (`tests/frame-rate.test.js`). `Random.js` : tirage à graine (mulberry32).
- Systèmes : `Systems.js` (C172 : électricité, moteur, carburant par gravité et amorceur PRIMER, pas de pompe électrique, dépression, feux ; réchauffe et givrage du carburateur,
  `CarbIcing.js` pur : abaque CAA SSL 14, chute de régime du POH), `JetSystems.js` (F-15 : JFS,
  réacteurs, postcombustion), `R44Systems.js` (R44 : embrayage, régulateur). `Damage.js`, `Shield.js`, `Weapons.js`,
  `WeaponHud.js` (calque d'écran des armes en vue extérieure ; en cabine du F-15, symboles des armes et état de l'arme choisie dessinés sur le verre du HUD par F15Cockpit, `hudSymbols` ; ligne d'aide masquable par F1, masquée après 5 vols : `WeaponHelp.js`, localStorage `esme-aide-armes`), `F15Stores.js`, `F15Warnings.js` : combat (F-15, multijoueur).
- Modèles 3D et cabines : `C172Model.js`, `Cockpit.js`, `Panel172.js`, `InstrumentArt.js`, `PanelControls.js`,
  `Controls3D.js`, `ControlSurfaces.js`, `AircraftLights.js`, `LightFlare.js`, `Liveries.js` (Cessna) ; `F15Model.js`,
  `F15Cockpit.js`, `F15Displays.js` (F-15) ; `R44Model.js`, `FGAnimator.js` (R44, animations FlightGear).
  `Utils3d.js` (OBJ lus dans un worker : `ObjWorker.js`, `ObjData.js`), `MergeStatic.js`, `CanvasMemory.js`, `Normals.js` (normales nulles réparées au chargement des modèles : sinon points NaN) : chargement
  et optimisations.
- Sons : `AudioUnlock.js` (contexte audio unique), `EngineSound.js`, `JetSound.js`, `R44Sound.js`, `SoundEffects.js`,
  `StallWarning.js` (avertisseur continu du 172 et bruit du buffet, synthétisés), `BankAngleWarning.js`, `TerrainWarning.js`. `AlarmGate.js` (pur : bandeaux DÉCROCHAGE, BANK ANGLE, SINK RATE / PULL UP et alarmes de vol du F-15 seulement en vol, jamais au sol, aux menus ni en rejeu ; hystérésis 0,3 s / 1 s ; `STALL_ALARMS` : seuil et vitesse minimale par appareil, bandeau du Cessna, tonalité d'incidence du F-15, rien sur le R44).
- Monde : `Lighting.js` (éclairage : IBL du ciel `SkyEnvironment` (PMREM recalculé seulement quand soleil ou météo changent), exposition automatique sur la carte graphique, occlusion ambiante à demi-résolution ; réglage « Éclairage » ; ombre du relief lointain : `Terrain.updateReliefShadow`), `SkyAtmosphere.js` (pur : atmosphère physique, Rayleigh, Mie, ozone, table de transmittance, couleur du soleil, radiance du ciel) et `AtmosphereRenderer.js` (table du ciel vu de la caméra, perspective aérienne dans les morceaux `fog_*` de three.js, dôme du ciel ; uniformes communs `uAtmo` + `uAtmoSky`, partagés par enveloppe de `UniformsUtils.clone` / `merge` ; réglage « Ciel et atmosphère » : coupé, léger par sommet, complet par pixel), `Overlay.js` (objets transparents dessinés après les nuages volumiques : étiquettes, repères, halos, fumées, HUD du F-15 et verre du collimateur ; en vue cabine, tous les transparents sans écriture de profondeur de l'avion piloté (verrières, vitres, bulle, verres des instruments : `updateCabinOverlay` dans simulator.js, `unmarkOverlay` en vue extérieure) ; `markOverlay`, passe OverlayPass de Graphics), `CloudField.js` (pur : nuages de la partie tirés de la graine du vent, la même pour tous les joueurs ; densité, visibilité de jeu `transmittance` : nuages, nappe, brume ; jamais du réglage de qualité ; chantier « rendu réaliste », `docs/rendu-realiste.md`), `Terrain.js` (relief procédural, dalles, lacs), `Airport.js` (aérodromes ESME et AIX : pistes, parking,
  hangars, départs, VOR, ILS), `Carrier.js` (porte-avions, carte Mer), `City.js` (carte Ville), `Scenery.js` (forêts
  EZ-Tree depuis le CDN, villages), `Nature.js` (rochers, fleurs), `Clouds.js`, `CloudLayer.js`, `Storm.js`,
  `NightSky.js`, `Graphics.js` (rendu, résolution, post-traitement ; tramage bruit bleu de la passe finale avant la sortie 8 bits, `DITHER_GLSL` : pas de marches dans les dégradés du ciel et de la brume ; ombres douces à pénombre : PCSS posé dans le shader des ombres de three.js, `patchSoftShadow`), `TemporalAA.js` (lissage temporel de toute l'image, réglage `taa` : caméra décalée d'une fraction de pixel (±0,25 px, `JITTER_SCALE` ; image courante renforcée, `SHARPEN` : sans eux, paysage flou en vol), historique reprojeté par la profondeur, décor ou point lié à l'avion `anchor`, boîte de variance du voisinage ; reprojection relative à la caméra, `reprojectionMatrices` ; occlusion ambiante appliquée dans la passe TAA quand elle est active ; `graphics.resetTemporal()` au changement de vue et au retour du contexte WebGL), `BlueNoise.js` (pur : bruit bleu du décalage de la marche des nuages volumiques), `Billboards.js`, `CrashEffect.js`, `Wind.js`
  (vent et QNH à graine), `Turbulence.js` (pur : Dryden MIL-F-8785C, cisaillement, thermiques), `Metar.js` (pur :
  METAR -> météo du jeu ; météo réelle par VATSIM, LFMA puis LFML ; en multijoueur, vent tiré du METAR du créateur), `PlaneCollision.js`.
  Carte « Provence » (lot 7, `MAP === 'provence'`, données téléchargées sur cette carte seulement) : `Provence.js` (pur :
  repère, LFMA réel pour Airport.js (`lfmaAirportConfig` : piste 14/32 (nom de l'AIP imposé, `runwayNames`) tournée de 34,35°, 1 604 m, à 107 m, départ en
  vol), `loadProvence` -> relief (`ReliefGrid`, niveau 3 de 12,5 m) et sol (`CoverGrid`), aspect du sol `COVER_LOOK`),
  `ReliefTiles.js` (pur : projection et format des tuiles ERT1, `data/provence/relief/` par `tools/provence-relief.mjs`,
  IGN RGE ALTI), `LandCover.js` (pur : occupation du sol, bâtiments, lignes ; données OSM ODbL dans `data/provence/sol/`,
  produites par `tools/provence-osm.mjs` depuis l'extrait Geofabrik, lecteur `tools/osm-pbf.mjs`), `Roads.js` (routes,
  voies ferrées, rivières en rubans sur le relief) ; Terrain.js en mode réel (`real`, `setReal`, `bounds`, couleurs du
  sol `TERRAIN_COVER`), Scenery.js avec `cover` (bois réels, maisons sur les bâtiments réels), Airport.js paramétré
  (`elevation`, `runwayLength`, rotation quelconque : boîtes de collision orientées), sources dans `docs/provence-sources.md`.
  LFMA à la radio (`aerodrome` de `lfmaAirportConfig`, lu par ATC.js) : indicatifs `callsign` / `stationNames` (Aix Sol,
  Aix Tour, Provence Approche et Provence Information sur 124.355), zone de la Tour `zoneNm` (CTR AIX : 4 NM), points VFR
  `vfrPoints` (VAC TXT 03 : retour par le point d'entrée le plus proche, sortie par le point de la direction annoncée),
  tour de piste `circuit` (à l'est, 1 500 ft QNH ; repères prison de Luynes et centre commercial, relevés dans OSM par
  `tools/provence-reperes.mjs`) repris par l'initiation (`Initiation.circuitFor`, `circuitGeometry`). Leçons du lot 6 :
  carte Campagne seulement (boutons grisés sur Provence : départs, VOR et ILS d'ESME). Mesure des i/s en vol sur la vraie
  carte graphique, Campagne contre Provence : `tools/mesure-vol.mjs` (sous le verrou e2e ; `--profil=N` : fonctions les plus
  coûteuses, `--objets` : objets de la scène). Wardog grisé sur Provence (un seul aérodrome).
- Navigation et radio : `ILS.js` (et radiobornes OM / MM, `markerAt`), `VOR.js`, `Avionics.js` (radios du tableau, calage
  altimétrique, ADF KR 87, `adfBearing`), `NavAudio.js` (sons des radiobornes, morse des NDB, alarmes du pilote
  automatique), `KAP140.js` (pilote automatique pur : modes, boucles, trim ; servos par `PlaneControls.setAutopilotOutput`),
  `ATC.js`
  (contrôleur à règles, bilingue), `RadioVoices.js` + `VoiceWorker.js` (voix Piper dans un worker, modèles téléchargés ; indisponibles : 3 essais dans le worker, puis modèle plus redemandé de la session, voix de l'ordinateur, une anomalie `cdn-indisponible` dont la gravité vient de `voiceFailureGravity` : « info » réseau ou CDN en panne, « alerte » 4xx, calcul ou sans repli),
  `Radio.js` (voix entre joueurs), `MapView.js` (carte vue de dessus), `FlightHud.js` (infos de vol en vue extérieure).
- Multijoueur : `Multiplayer.js` (relais MQTT publics, `offline` en mode test ; instant d'envoi `sent` de chaque message), `RemotePlayers.js` (avions distants montrés dans le passé par `SnapshotBuffer.js` : retard adaptatif de 0,2 à 0,4 s selon la gigue mesurée de chaque joueur, horloge commune, Hermite, prédiction limitée à taux de virage constant), `HitCheck.js` (pur : coups au but vérifiés par la victime, trajectoire `TrackHistory`, refusés comptés dans `multiplayer.suspects`), `LinkQuality.js` (pur : qualité de la liaison par joueur, pastille de la liste « En ligne », `multiplayer.linkQuality(id)`), `Chat.js`.
- Périphériques (Gamepad API : manches, yokes, palonniers, manettes) : `GamepadMapping.js` (pur : fonctions,
  préréglages Saitek / Thrustmaster / Xbox reconnus par l'identifiant, traitement des axes, profils localStorage
  `esme-peripheriques`, export / import JSON), `Gamepads.js` (lecture par image dans `drawFrame`, branchement à chaud),
  `DevicesWindow.js` (fenêtre Commandes > Périphériques). `window.__sim.gamepads` en mode test.
- Carnet de vols (lot 5) : `FlightRecorder.js` (pur : 10 échantillons/s, événements, interpolation, CSV),
  `FlightStore.js` (20 derniers vols dans IndexedDB ; mémoire en mode test), `Replay.js` (pur : lecture, ×1 à ×8),
  `FlightReview.js` (pur : écarts relevés, seuils sourcés), `Charts.js` (courbes canvas), `Debriefing.js` (fenêtre Mes
  vols / débriefing) ; enregistrement, fin du vol et rejeu 3D dans simulator.js (« Carnet de vols », fin du fichier).
  `FlightReview.js` : seuils sourcés (ACS, FSF, 14 CFR ; « non relu » sinon), finale repérée par la géométrie
  (`finalSegments`).
- Leçons (lot 6) : registre `js/lessons/index.js` (format d'une leçon décrit en tête : `setup`, `criteria` sourcés,
  `reviewKinds`, `build(lang, tools)` ; étapes au format de `buildSteps` plus `measure` et `demo`) ; leçons
  `decrochages.js`, `virages45.js`, `panne-decollage.js`, `panne-campagne.js`, `vor.js`, `ils.js`, `vent-travers.js`,
  `vrille.js` (pures, jouées aussi au banc Node). `LessonGrade.js` (pur : note, mention, progression localStorage
  `esme-progression`), `InstructorPilot.js` (pur : le moniteur vole l'étape, bouton Montrer). Départ de la leçon :
  `startLessonSetup` / `endLessonSetup` dans simulator.js (modèle réaliste imposé, vent, masse, NAV 1, panne moteur) ;
  note rangée dans le vol (`meta.lesson`, `grade`, `criteria`). `window.__sim.lessons`, `progress`, `engineFailed`.
- Chargement (02/12/2026, chargement robuste) : `Net.js` (tous les fichiers de `asset/` et `data/`, quel que soit le chargeur : `fetch` enveloppé et `ImageLoader` de three.js par `NetInstall.js`, importé juste après MemoryWatch ; file d'attente de 4, 3 essais à délai croissant, essai abandonné seulement après 20 s sans octet, reprise `Range` / `If-Range` (jamais sur un corps encodé), corps encodé (gzip de GitHub Pages : `Content-Length` = taille compressée) jugé par l'empreinte du contenu (SHA-1, `checkBody`, `contentHash`) et non par sa taille, empreinte du contenu dans l'adresse `?h=` d'après `AssetHashes.js`, généré par `tools/asset-hashes.mjs` depuis `tools/version.sh` ; journal de chaque échec : adresse, code HTTP, durée, essais, version ; `window.esmeNet`) ; `Loading.js` : lot relancé seul 3 fois (`LOT_ATTEMPTS`, `LOT_DELAYS`) avant « Réessayer », message qui nomme le fichier, blocage jugé sans octet reçu. Réseau simulé du serveur de test (`tests/e2e/server.js`, `ESME_NET_*`, `/__net/deploy` ; `.bin` servis en gzip comme par GitHub Pages, `ESME_NET_GZIP=0` : coupé). Page, modules et `lib/` : réessayés par le service worker (`robust`, réponse lue en entière), enregistré dès un démarrage raté (index.html) ; feuille de style ratée rechargée seule (`esmeRetryCss`, index.html et manuel.html).
- Diagnostic en temps réel (03/12/2026) : `AnomalyMonitor.js` (pur : détecteurs, une entrée par type et par minute,
  répétitions comptées), seuils dans `AnomalyThresholds.js` seulement (non relus), `OutputProbe.js` (passe avant la
  passe finale : vignette 32 × 18 de l'image linéaire, texelFetch, NaN et infini lus sur les bits, 4 images par
  relecture asynchrone ; scintillement = dérivée seconde de la luminance à caméra stable, rotation et défilement du sol sous 0,6° par image). Branchements dans simulator.js
  (« Diagnostic en temps réel ») : physique dans beforeTick / afterTick, images et secondes dans drawFrame / updatePerf,
  mémoire avec le journal (en vol), Net.js (`reseau-fini` : durée), Multiplayer (`rejected`, `stateCounts`),
  RemotePlayers (`onStep`), VolumetricClouds (`onHistoryReset`, raison), Graphics (`onPixelRatio`, `temporalResetAt`),
  CDN (`signalCdnFailure` : Scenery, RadioVoices ; gravité facultative du service). Aucun rapport envoyé par un navigateur piloté hors du mode test (`navigator.webdriver` : bancs de tools/). Performance jugée seulement en vol, page visible, temps réel (×1).
  Anomalie : `Journal.anomaly` (persistant), voyant `#anomalies-voyant` (réglage `anomalyIndicator`), liste du panneau P,
  grave : instantané (`Diagnostic.instantSnapshot`, un par minute) ; « Envoyer le rapport » (fichier) ; envoi automatique
  anonyme (réglage `anomalyReports`, désactivé, proposé une fois : localStorage `esme-rapports-propose`) par
  `ReportSender.js` (`AnomalyReport.js` : champs techniques en liste fermée, sujet MQTT retenu non annoncé) ; relais dans
  `Relays.js` ; `tools/rapports.mjs` les récupère et les regroupe (anomalie, appareil, version).
- Relevé de diagnostic (F9, `Diagnostic.js`) : 8 s de données (poste, carte graphique, réglages, état du rendu dont la cible des nuages, images une par une, captures du jeu et des cibles brutes de la passe des nuages, journaux), enregistrées dans `esme-diagnostic-<version>-<date>.json` (dossier Téléchargements, rien sur le réseau) ; `tools/diagnostic.mjs lire` (dernier relevé du dossier Téléchargements : résumé et images dans `test-results/diagnostic/`) ou `essai` (relevé fait ici sur la vraie carte graphique) ; test `tests/e2e/diagnostic.spec.js`.
  Erreurs WebGL relevées par le diagnostic continu (gl.getError toutes les 5 s) même quand le soleil change souvent en
  Ultra : `tests/e2e/webgl-soleil.spec.js` (mer et campagne, INVALID_VALUE provoquée relevée, aucune due au jeu).
- Équipe `/diagnostic` (03/12/2026, `.claude/skills/diagnostic/SKILL.md`, agents `.claude/agents/diagnostic-enqueteur.md`
  et `diagnostic-verificateur.md`) : relevés (rapports des joueurs, `test:anomalies`, relevé F9, points ouverts de la
  feuille de route), au plus 4 anomalies enquêtées en parallèle dans des worktrees, chaque correction relue par un
  vérificateur indépendant, compte rendu dans `docs/diagnostics/<date>.md`, fusion par `npm run fusion` seulement.
  De nuit (03/12/2026) : `tools/diagnostic-nuit.ps1` -> `tools/diagnostic-nuit.mjs` : rien sur batterie ; copie
  `../ESME-SIMU-2-chantiers/diagnostic-<date>` depuis origin/main ; relevé (rapports des joueurs, campagne
  `test:anomalies`, relevés F9) comparé aux anomalies connues `docs/diagnostics/connues.json` (clé sans la version ;
  « corrigee » revenue = nouvelle) ; agents (`/diagnostic nuit`, relevé dans `test-results/diagnostic-nuit/releve.json`)
  seulement s'il y a des anomalies nouvelles ; sinon, ou si les agents ne fusionnent pas de rapport, rapport
  `docs/diagnostics/<date>.md` écrit, check:full, `npm run fusion`. Journal : `test-results/diagnostic-nuit/<date>.log` de
  la copie de main. Tâche planifiée « ESME diagnostic de nuit » posée par `tools/diagnostic-nuit-installer.ps1` (3 h,
  poste réveillé, jamais sur batterie ; `-Heure`, `-Retirer`). Tests : `tests/diagnostic-nuit.test.js`.
- `git pull --ff-only` autorisé (travail sur deux postes ; `npm install` règle `pull.ff only`), tout pull qui fusionne
  ou rebase refusé (`.claude/settings.json`, `tests/fusion-verrou.test.js`).
- Interface : `Settings.js` (qualité, aides au pilotage ; `persist` ; `auto` : préréglage choisi par le jeu), `QualityAuto.js` (pur : préréglage du premier lancement d'après la carte graphique, baisse d'un cran en vol si les i/s restent bas, `FpsGovernor`), `TouchControls.js`, `TabletRegistry.js`,
  `TabletPanels.js`, `Draggable.js`, `Device.js` (`memoryLimited` : iPhone et iPad seulement ; `memoryLimitedPhone` : iPhone), `Loading.js` (écran de
  chargement, suivi des chargements, textures décodées hors du fil principal), `FrameBudget.js` (travail de fond par
  tranches entre les images),
  `Initiation.js` (moteur des leçons guidées : tour de piste niveaux 1 et 2, pilote automatique, et leçons du registre),
  `WeightBalance.js` (masse et centrage, `computeLoad` pur), `DataLoader.js`,
  `Version.js` (généré).
- Mémoire (iPhone : WebKit tue sans erreur l'onglet trop gourmand) : `MemoryInventory.js` (pur : octets calculés par
  allocation WebGL, canvas 2D, son décodé ; `IPHONE_BUDGET`), `MemoryWatch.js` (crochets sur le navigateur, importé en
  premier par simulator.js), `Journal.js` (pur : journal persistant localStorage `esme-journal`, étape, mémoire, pertes
  de contexte, arrêt brutal détecté au démarrage suivant ; panneau P et `esmeFreezes()`), `CanvasMemory.js` (canvas rendus
  après envoi, `shrinkCanvas` ; retour du contexte WebGL : sur ordinateur, chaque texture libérée se redessine (`redraw`,
  `restoreReleased` ; sans redraw, elle garde son canvas) et le vol continue (`restoreContext` dans simulator.js :
  restauration vérifiée, rechargement vers le menu seulement si elle échoue) ; sur `memoryLimited()`, rechargement
  propre vers le menu, comme avant). Sur `memoryLimited()`
  seulement : voix de l'ordinateur par défaut et un seul modèle neuronal à la demande (`RadioVoices.setLowMemory`), sons à
  24 kHz (`AudioUnlock.js`), sons de la météo à la demande (`SoundEffects` `lazy`), ciel étoilé la nuit seulement, MSAA 2x,
  ombres 1024, cube du ciel 256, résolution automatique avec hystérésis (`resolutionHysteresis`, `RESOLUTION_RULES` : baisse après 3 s d'i/s bas, remontée après 10 s, au plus un changement toutes les 5 s), lissage temporel coupé (`Graphics` options ; nuages volumiques alors à un point par pixel CSS quelle que soit la résolution automatique, `_updateCloudResolution` : ni taille ni coût changés par un cran de résolution, historique gardé), vidéo du menu retirée ; iPhone (`memoryLimitedPhone`) : planches du tableau à
  mi-résolution (`Panel172.js`), sol des parkings, textures des bâtiments et du F-15 réduites. Pour tous (sans effet visible) : livrée du Cessna jamais plus fine que l'image
  d'origine et textures peintes libérées quand plus rien ne les porte (`C172Model.js`), MSAA et demi-flottants selon les
  capacités réelles (`Graphics.js`). Perte du contexte WebGL : `tests/e2e/contexte-perdu.spec.js`.

Tests (`tests/`) : `helpers/flight.js` (banc d'essai du modèle de vol : avion seul, automatismes de test, vitesses
tenues en indiqué), `flight-regression.test.js` (comportements réglés en jeu), `atmosphere.test.js`, `propulsion.test.js`,
`perf-c172.test.js` (performances contre le POH 172P), `*-realiste.test.js` (mêmes tests sur le modèle réaliste),
`flying-qualities.test.js` (modes propres comparés au modèle linéaire UIUC, spirale, lacet inverse, vrille),
`keyboard-pilot.test.js` (joueur au clavier sur le modèle réaliste), `decrochage-realiste.test.js` (décrochage du modèle
réaliste : alarme 5 à 10 kt avant, buffet, rupture et aile qui tombe seulement décoordonné, hystérésis, décrochage
secondaire, ressource trop tôt, perte d'altitude de la sortie contre le POH, joueur au clavier), `keyboard-feel.test.js` (réglages du jeu au clavier comparés au simplifié : touches tenues, virage d'un joueur qui réagit en 0,25 s), `straight-flight.test.js` (avion droit manche lâché : effets de l'hélice supprimés), `gamepads.test.js` (périphériques), `auto-rudder.test.js` (palonnier automatique coupé quand un axe de direction est affecté), `autopilot.test.js` (KAP 140 sur le modèle réaliste, banc `helpers/autopilot.js`),
`adf.test.js`, `markers.test.js`, `nav-audio.test.js`, `flight-recorder.test.js`, `replay.test.js`, `flight-review.test.js`, `c172-speeds.test.js` (repères du badin du 172P), `charts.test.js`, `net.test.js` (téléchargements : essais, reprise, blocage, file, empreintes, corps gzip d'un fichier incompressible, journal ; lots relancés), `altimeter.test.js`, `meteo.test.js` (QNH, METAR réel, temps chaud,
Dryden branché), `metar.test.js`, `land-cover.test.js` (occupation du sol Provence : points connus), `relief-tiles.test.js` (tuiles du relief), `provence-lfma.test.js` (relevé de l'AIP), `provence.test.js` (LFMA du jeu contre l'AIP, relief et sol chargés comme dans le jeu, poids ≤ 30 Mo), `atc-provence.test.js` (radio de LFMA : indicatifs, fréquences, piste selon le vent, retour par un point d'entrée, sortie par un point VFR, ATIS ; ESME inchangé), `turbulence.test.js`, `carb-icing.test.js`, `primer.test.js` (amorceur du 172P), `frame-rate.test.js` (même vol à 60, 30 et 15 images/s), `interpolation.test.js` (affichage interpolé : même trajectoire, mouvement régulier, écritures du jeu gardées ; collisions, réseau et enregistreur sur l'état du calcul, vitesse envoyée régulière), `volumetric-clouds.test.js` (nuages lointains fondus dans le fond réel, table du ciel décodée, résolution de la marche stable quand la résolution automatique change), `weapon-help.test.js` (ligne d'aide des armes), `alarm-gate.test.js` (alarmes affichées : hystérésis, pas de bascule image par image, seuils par appareil, rebonds, filtrage à basse vitesse), `snapshot-buffer.test.js` (tampon des avions distants), `hit-check.test.js` (coups au but vérifiés), `link-quality.test.js` (qualité de la liaison), `e2e/multijoueur-fluide.spec.js` (avion distant fluide à travers un relais local à latence, gigue et pertes : `relais-local.js` options `latency`, `jitter`, `drop`), `e2e/multijoueur-hostile.spec.js` (joueur malveillant), `resolution-auto.test.js` (résolution automatique : hystérésis de l'iPhone et de l'iPad, règles de l'ordinateur), `cabin-overlay.test.js` (transparents des cabines après les nuages en vue cabine), `f15-hud.test.js` (HUD du F-15 dessiné après les nuages, lisible sur un nuage ; symboles des armes placés sur le verre, plus de calque d'écran en cabine),
`normals.test.js` (normales nulles réparées), `e2e/reflet-mer.spec.js` (carte Mer, Bas et Ultra, soleil bas face à la caméra : chaque point de l'image balayé par `__sim.anomalies.scanImage()`, ni NaN ni infini ; aucune pièce éclairée à normale nulle), `e2e/nuit-apres-prechauffage.spec.js` (objet caché jamais compilé pendant la précompilation des feux de nuit, montré de nuit : dessiné sans erreur), `radio-voices.test.js` (arrêt de la radio ; voix réalistes indisponibles : repli sur la voix de l'ordinateur, une anomalie à la bonne gravité, aucun nouvel essai, chaque message dit une fois), `anomalies.test.js` (chaque détecteur sur une anomalie provoquée et sur un cas normal voisin, rapport anonyme, envoi et récupération par le relais local), `e2e/anomalies.spec.js` (coût < 0,2 ms par image, anomalies provoquées dans le vrai jeu, journal, instantané, voyant, panneau P, rapport, envoi proposé puis accepté),
`lesson-grade.test.js`, `instructor-pilot.test.js`, `lesson-tick.test.js` (leçon au pas de la physique, affichage par image), `sky-atmosphere.test.js`, `render-levels.test.js` (niveaux des effets du rendu par préréglage), `temporal-aa.test.js` (décalages du TAA, sauts de caméra, réglage), `blue-noise.test.js` (bruit bleu, PCSS posé, tramage de la passe finale), `quality-auto.test.js`, `cloud-field.test.js`, `lessons-*.test.js` (chaque leçon du lot 6 jouée au banc réaliste),
`helpers/modes.js` (modèle linéaire, identification), `frame-budget.test.js` (tranches entre les images),
`obj-worker.test.js` (OBJ lus par le worker identiques à l'OBJLoader),

`helpers/c172-perf.js` (procédures de mesure), `*.test.js` (node --test), `gpu-detect.test.js` (choix du rendu des tests e2e), `e2e/gpu-detect.js` (carte graphique ou SwiftShader), `e2e/server.js` (serveur local, CDN remplacé
par node_modules), `e2e/vol.spec.js` (scénarios Playwright), `e2e/stabilite.spec.js` (stabilité de l'image, pas de clignotement, par préréglage et par carte : sonde `e2e/stabilite-sonde.js`, aussi utilisée par `tools/stabilite.mjs` sur la vraie carte graphique ; `tools/sonde-ecran.mjs` : opérations WebGL sur le tampon de l'écran, image par image), `e2e/visibilite.spec.js` (Bas et Ultra : mêmes nuages, même visibilité de jeu), `e2e/nuages-rendu.spec.js` (nuages volumiques en Ultra comparés à deux images de référence, au-dessus et dans un nuage : `toHaveScreenshot`, références refaites volontairement par `--update-snapshots` après les avoir regardées), `e2e/realiste.spec.js` (modèle réaliste : initiation, vol libre), `e2e/peripheriques.spec.js` (yoke et palonnier
simulés : fenêtre Périphériques, décollage), `e2e/meteo.spec.js` (QNH et altimètre, METAR, réchauffe et givrage), `e2e/pilote-auto.spec.js` (leçon pilote automatique, capture du KAP 140), `e2e/carnet.spec.js` (vol enregistré, débriefing, CSV, rejeu 3D), `e2e/images-vol.spec.js` (première minute de vol sans image de plus de 100 ms, 04/12/2026 : C172, F-15 et R44 sur les 4 cartes, une page par carte, appareils changés au hangar, temps réel, vue extérieure, cabine et retour ; profils ordinateur et iPhone (réglages d'iPhone dans Chromium, et projet `webkit-iphone`) ; préréglage que le jeu choisirait pour le joueur ; ni « pas-manques » ni « image-longue » > 100 ms au diagnostic ; sonde `e2e/sonde-images.js` : images dessinées, travail WebGL par sorte d'appel, appels lents nommés, taille de l'image rendue à chaque image (`taille`, changements pendant le vol : `tailles`) ; banc `e2e/images-commun.js` ; `ESME_IMAGES_CARTES`, `ESME_IMAGES_AVIONS`, `ESME_IMAGES_CPU=1` : profil du processeur ; relevé `mesures/images-vol/`, mesures et causes de chaque image longue dans `docs/images-premier-vol.md` (WebKit sous Windows : rendu logiciel à ~10 i/s, pas fidèle pour les durées) ; à mesurer seul : `--workers=1`), `e2e/alarmes.spec.js` (bandeaux relevés à chaque image : aucun à l'accueil, au hangar, au départ, au roulage, aux rebonds, C172, F-15, R44 ; décrochage réel : une seule apparition), `e2e/parcours.spec.js` (parcours complet, 03/12/2026, banc `e2e/parcours-commun.js` : tous les écrans par les vrais boutons, zéro erreur console, de page et de boucle à chaque étape ; ordinateur : fenêtres du menu, initiation, livrées des trois appareils, vol enregistré, débriefing, rejeu, profil, Mes vols, multijoueur avec un second joueur simulé dans un worker sur le relais local ; chaque carte avec chaque appareil ; profil tablette iPad ; profil iPhone : `e2e/parcours-iphone.spec.js`, projet `webkit-iphone`), `e2e/provence.spec.js` (carte Provence choisie au menu et chargée alors seulement, décollages de LFMA en 14 et 32, vol au-dessus de la Sainte-Victoire, altitudes du sol réelles), `e2e/initiation-provence.spec.js` (initiation complète niveau 1 à LFMA, dans `npm run test:initiation`), `e2e/iphone.spec.js` (projet `webkit-iphone`, banc
`e2e/webkit-iphone.js` : WebKit en profil iPhone 13, contact tactile, Web Audio factice qui compte la vraie taille des sons
décodés ; parcours chargement, menu, C172 et F-15 en vol 5 min, changement de carte, sans perte de contexte et sous le
budget mémoire à chaque étape ; second test : carte Provence, chargement, C172 puis F-15 au départ de LFMA), `memory-inventory.test.js`, `journal.test.js`, `e2e/lecon-*.spec.js` (chaque leçon du lot 6 jouée
par le moniteur : étapes, note, progression), `playwright.config.js`, `eslint.config.js`.
