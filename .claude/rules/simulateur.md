---
paths:
  - "simulator.js"
  - "js/sim/**"
  - "js/GameState.js"
  - "index.html"
  - "css/**"
  - "manuel.*"
  - "sw.js"
  - "js/Settings.js"
  - "js/QualityAuto.js"
  - "js/Touch*.js"
  - "js/Tablet*.js"
  - "js/Draggable.js"
  - "js/Device.js"
  - "js/FrameBudget.js"
  - "js/Initiation.js"
  - "js/WeightBalance.js"
  - "js/DataLoader.js"
  - "js/Loading.js"
---

# Carte : simulator.js, menus, interface, réglages, travail par image

(Déplacé tel quel de CLAUDE.md le 05/12/2026 ; chargé automatiquement quand un fichier de cette partie est lu ou modifié.)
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
SettingsUi, Peripherals, FailuresUi, TouchUi, TouchPanels, CabinPointer, PilotKeys, PlaneCollisions, Logbook, Diagnostic,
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
écrit seulement quand la valeur change (`setHidden`, `setText` ; jauge et libellé des gaz tactiles) ; mise en page pas
lue sans besoin (lot 12 : taille du calque de `FlightHud` tenue par un ResizeObserver, rectangle du simulateur lu par
`tabletLeftReserve` seulement moniteur affiché) ; écrans du F-15 et sons : voir `vol.md`. Plafonniers des hangars rangés hors du groupe de leur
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
extérieur, cockpit, pièces cachées, passe d'ombre, premier usage des programmes, textures par tranches) ; posé sur le sol du
hangar dès qu'il est montré (`placeInHangar`, juste après `setAircraftType` ; `tests/e2e/hangar.spec.js`) ; ses variantes
de nuit faites ensuite en tâche de fond (`nightLightsInBackground`, lancé par `openHangar`, abandonné hors du hangar),
attendues par le bouton Partir (12/12/2026, `docs/hangar-enquete.md`) ;
variantes de nuit compilées (`precompileNightLightsNow`) seulement avion montré (ses feux comptent : `aircraftLightsCount`),
donc pas sous l'écran de chargement (avion caché) : appareil du départ fait au hangar ou avant une leçon
(`nightLightsBeforeFlight`), 12/12/2026 ; sans changer le programme de dessin des matières (`keepCurrentPrograms`) ; compilations faites avec les lumières de la scène seulement
(`prepareForDisplay`) ; passe des transparents (`OverlayPass`) dessinée avec les lumières de la scène (même variante).

- Interface : `Settings.js` (qualité, aides au pilotage ; `persist` (option du constructeur, faux en mode test) ; `auto` : préréglage choisi par le jeu ; US-175 : choix « Auto (recommandé) » en tête de la liste Qualité, ligne « Auto : Bas » (`autoLabel`), `choose` (auto, préréglage, « Personnalisé » qui rend les derniers réglages personnalisés, `customValues`, enregistrés sous `perso`), `qualityText` (« auto (bas) », « choisie (personnalisé) » : journal, rapports, issue du relais), sauvegarde version 6 : téléphone ou tablette à Auto éteint d'avant la version 6 repassé une fois en Auto, message au menu principal `#mp-qualite-auto`), `QualityAuto.js` (pur : préréglage du premier lancement d'après la carte graphique, baisse d'un cran en vol si les i/s restent bas, `FpsGovernor` ; pas de Moyen → Bas à 37,5 i/s ou plus, plafond de 30 i/s de Bas ; résolution gardée après la baisse, `setResolution('auto', { keep: true })` dans SettingsUi ; aucun programme recompilé par la baisse en vol, US-134 : ombres masquées, `Graphics.setShadows(0, { keepPrograms })`, cubemap de la lumière du ciel gardée, `setLightingLevel(niveau, { keepPrograms })` ; mode test : `__sim.lowerPresetAuto(nom)`), `TouchControls.js`, `TabletRegistry.js` (registre pur, testé par `tests/tablet-registry.test.js` ; tuiles R44 du lot 14 : Vne du jour, masse et centrage, aide-mémoire de l'autorotation),
  `TabletPanels.js`, `Draggable.js`, `Device.js` (`memoryLimited` : iPhone et iPad seulement ; `memoryLimitedPhone` : iPhone ; `memorySaving` : iPhone, iPad, appareils de 4 Go ou moins et Android sans `deviceMemory`, évalué à l'import, sans effet sur l'image : voix réalistes non préparées d'avance), `Loading.js` (écran de
  chargement, suivi des chargements, textures décodées hors du fil principal), `FrameBudget.js` (travail de fond par
  tranches entre les images),
  `Initiation.js` (moteur des leçons guidées : tour de piste niveaux 1 et 2, pilote automatique, et leçons du registre),
  `FailuresWindow.js` (fenêtre Commandes > Pannes, lot 11 : pannes de l'appareil piloté, réglages, déclencheur, Armer,
  Procédure, panne au hasard ; installée par `js/sim/FailuresUi.js`, procédure lisible en vol, fonctions des
  périphériques). Module des pannes du vol : `S.failures` (Failures.js), remis à zéro à chaque départ par `startFailures`
  (simulator.js : touche R, départ choisi) qui repose les pannes voulues par la leçon en cours (`S.lessonFailure`,
  `Failures.lessonEngineFailure` : `setFailure`, `restoreLessonFailure`, `forgetLessonFailure` au début et à la fin
  d'une leçon, `js/sim/Lessons.js`) ; `js/sim/Lessons.js` rend aussi `setSwitch(nom, valeur)` (interrupteur de
  `S.systems` basculé comme un clic en cabine : gestes de démonstration des leçons). Dépendances des leçons données
  par simulator.js à Initiation : `failures`, `setFailure`, `readInstruments` (`lessonReadings`), `setSwitch`.
  `WeightBalance.js` (masse et centrage, `computeLoad` pur), `DataLoader.js`,
  `Version.js` (généré).
