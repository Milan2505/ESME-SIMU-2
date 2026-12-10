---
paths:
  - "tests/**"
  - "playwright.config.js"
  - "eslint.config.js"
  - "tools/check-full.mjs"
  - "tools/fusion.mjs"
---

# Carte : mode test, règles des tests e2e, liste des tests

(Déplacé tel quel de CLAUDE.md le 05/12/2026 ; chargé automatiquement quand un fichier de cette partie est lu ou modifié.)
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
  `ESME_E2E_WORKERS=N` (10/12/2026, `tests/e2e/workers.js`) : N simulateurs (1 à 16), sans la limite du quart des
  cœurs ; défaut inchangé. Banc `tools/mesure-essais-rapides.mjs` (sous le verrou GPU) : `vol.spec.js` à froid puis à
  chaud, puis test:e2e entier à 3, 5 et 6 simulateurs.
- `npm run test:touches` (10/12/2026, `tools/test-touches.mjs`, `tests/outillage-rapide.test.js`) : seulement les specs
  e2e touchées depuis origin/main, sous le verrou GPU (`-- --list` : la liste, sans lancer ni verrou). Module du jeu
  modifié : specs dont le texte nomme le module (nom ou premier mot, mot entier), sinon `vol.spec.js` ; aide de
  `tests/e2e/` modifiée : specs qui l'importent. Ne remplace pas check:full (verrou de fusion inchangé).
- Attentes des tests e2e en temps SIMULÉ (25/11/2026 : `check:full` passé 5 fois de suite sans relance) : toute attente
  d'un état du vol passe par `simWait` / `waitSimSeconds` (`tests/e2e/sim-time.js`, horloge `window.__sim.simTime`), jamais
  par un délai en temps réel ; chargement et menus : `waitStarted` / `waitPhase` (délai de chargement). Un pilote de test
  tourne dans la page à chaque pas de physique (crochet `controls.beforeTick`), pas dans un `setInterval`. Le délai
  Playwright par test (60 min) n'est qu'un filet. Chaque lancement Playwright a son propre serveur de test, sur un port
  libre choisi au lancement (`playwright.config.js`, `ESME_E2E_PORT`).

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
`failures` (pannes programmables, lot 11 : `catalog`, `arm(id, trigger, params)`, `trigger(id, params)`, `repair(id)`,
`repairAll()`, `failed(id)`, `active`, `armed`, `events`, `time`, `openWindow()`, `windowOpen`, `procedureShown`,
`reactions` (gestes relevés), `readings` (lectures des instruments, null = valeur vraie)), `engineFailed`.
`?proposer=1` : proposition d'envoi des rapports montrée aussi en mode test. Le changement de carte recharge la page en
gardant `?test=1`. `window.esmeDebug` existe aussi, en tout mode, ainsi que `esmeFreezes()` (avec `journal` : session
précédente, mémoire, plus gros éléments) et `esmeJournal()` (journal en texte, copié). Les tests e2e (`tests/e2e/vol.spec.js`) passent par les vrais
boutons du menu ; `tests/e2e/server.js` sert `index.html` avec three et mqtt pris dans `node_modules` (versions
épinglées dans `package.json`, vérifiées par `tests/import-map.test.js`) ; les captures sont dans `test-results/`.

Tests (`tests/`) : `helpers/flight.js` (banc d'essai du modèle de vol : avion seul, automatismes de test, vitesses
tenues en indiqué), `flight-regression.test.js` (comportements réglés en jeu), `atmosphere.test.js`, `propulsion.test.js`,
`perf-c172.test.js` (performances contre le POH 172P), `*-realiste.test.js` (mêmes tests sur le modèle réaliste),
`flying-qualities.test.js` (modes propres comparés au modèle linéaire UIUC, spirale, lacet inverse, vrille),
`keyboard-pilot.test.js` (joueur au clavier sur le modèle réaliste), `decrochage-realiste.test.js` (décrochage du modèle
réaliste : alarme 5 à 10 kt avant, buffet, rupture et aile qui tombe seulement décoordonné, hystérésis, décrochage
secondaire, ressource trop tôt, perte d'altitude de la sortie contre le POH, joueur au clavier), `keyboard-feel.test.js` (réglages du jeu au clavier comparés au simplifié : touches tenues, virage d'un joueur qui réagit en 0,25 s), `straight-flight.test.js` (avion droit manche lâché : effets de l'hélice supprimés), `gamepads.test.js` (périphériques), `cameras.test.js` (lot 16 : ordre des caméras extérieures, cadrage, tour de LFMA à sa position réelle, spectateur au seuil et LSO, passage, plans du rejeu cinéma), `e2e/cameras.spec.js` (F2 dans le vrai jeu : tour, seuil, fixe, retour, depuis la cabine ; joueur suivi sur le relais local puis parti ; rejeu « Cinéma » ; historiques temporels repris de zéro à chaque changement), `auto-rudder.test.js` (palonnier automatique coupé quand un axe de direction est affecté), `autopilot.test.js` (KAP 140 sur le modèle réaliste, banc `helpers/autopilot.js`),
`adf.test.js`, `markers.test.js`, `nav-audio.test.js`, `flight-recorder.test.js`, `replay.test.js`, `flight-review.test.js`, `c172-speeds.test.js` (repères du badin du 172P), `charts.test.js`, `net.test.js` (téléchargements : essais, reprise, blocage, file, empreintes, corps gzip d'un fichier incompressible, journal ; lots relancés), `altimeter.test.js`, `meteo.test.js` (QNH, METAR réel, temps chaud,
Dryden branché), `metar.test.js`, `land-cover.test.js` (occupation du sol Provence : points connus), `relief-tiles.test.js` (tuiles du relief), `provence-lfma.test.js` (relevé de l'AIP), `provence.test.js` (LFMA du jeu contre l'AIP, relief et sol chargés comme dans le jeu, poids ≤ 30 Mo), `atc-provence.test.js` (radio de LFMA : indicatifs, fréquences, piste selon le vent, retour par un point d'entrée, sortie par un point VFR, ATIS ; ESME inchangé), `turbulence.test.js`, `carb-icing.test.js`, `primer.test.js` (amorceur du 172P), `frame-rate.test.js` (même vol à 60, 30 et 15 images/s), `interpolation.test.js` (affichage interpolé : même trajectoire, mouvement régulier, écritures du jeu gardées ; collisions, réseau et enregistreur sur l'état du calcul, vitesse envoyée régulière), `volumetric-clouds.test.js` (nuages lointains fondus dans le fond réel, table du ciel décodée, résolution de la marche stable quand la résolution automatique change), `weapon-help.test.js` (ligne d'aide des armes), `flap-motion.test.js` (sons des volets : moteur continu et un seul clac de 30 à 360 i/s, images sans pas de physique comprises), `alarm-gate.test.js` (alarmes affichées : hystérésis, pas de bascule image par image, seuils par appareil, rebonds, filtrage à basse vitesse), `snapshot-buffer.test.js` (tampon des avions distants), `hit-check.test.js` (coups au but vérifiés), `link-quality.test.js` (qualité de la liaison), `e2e/multijoueur-fluide.spec.js` (avion distant fluide à travers un relais local à latence, gigue et pertes : `relais-local.js` options `latency`, `jitter`, `drop`), `e2e/multijoueur-hostile.spec.js` (joueur malveillant), `resolution-auto.test.js` (résolution automatique : hystérésis de l'iPhone et de l'iPad, règles de l'ordinateur), `cabin-overlay.test.js` (transparents des cabines après les nuages en vue cabine), `f15-hud.test.js` (HUD du F-15 dessiné après les nuages, lisible sur un nuage ; symboles des armes placés sur le verre, plus de calque d'écran en cabine),
`normals.test.js` (normales nulles réparées), `e2e/reflet-mer.spec.js` (carte Mer, Bas et Ultra, soleil bas face à la caméra : chaque point de l'image balayé par `__sim.anomalies.scanImage()`, ni NaN ni infini ; aucune pièce éclairée à normale nulle), `e2e/nuit-apres-prechauffage.spec.js` (objet caché jamais compilé pendant la précompilation des feux de nuit, montré de nuit : dessiné sans erreur), `radio-voices.test.js` (arrêt de la radio ; voix réalistes indisponibles : repli sur la voix de l'ordinateur, une anomalie à la bonne gravité, aucun nouvel essai, chaque message dit une fois ; pas de changement de voix à l'abandon, worker libéré), `voice-worker.test.js` (essais du worker, modèle coupé en cours de transfert repris), `e2e/voix-cdn.spec.js` (voix réalistes coupées, en 404 ou lentes dans le vrai simulateur : vol possible, ATIS par la voix de l'ordinateur ou écrit), `verrou-gpu.test.js` (verrou de la carte graphique : exclusion, verrou mort repris, rendu sur erreur), `poste-libre.test.js` (autres bancs reconnus), `anomalies.test.js` (chaque détecteur sur une anomalie provoquée et sur un cas normal voisin, rapport anonyme, envoi et récupération par le relais local), `e2e/anomalies.spec.js` (coût < 0,2 ms par image, anomalies provoquées dans le vrai jeu, journal, instantané, voyant, panneau P, rapport, envoi proposé puis accepté ; « pas-manques » : réapparition après un crash et page cachée non comptées, vraies longues images en vol comptées), `e2e/prereglages-vol.spec.js` (F-15 sur Provence en vue cabine, préréglages changés en vol avec un cran de résolution automatique entre deux, Haut, Bas, Ultra : aucune erreur WebGL, scène à l'écran, mémoire égale à préréglage égal, cibles de rendu en Bas les mêmes après Ultra qu'après Haut), `cible-scene.test.js` (cible de la scène et texture de profondeur refaites ensemble, réglages appliqués dans l'ordre du jeu : jamais une profondeur d'une autre taille que la cible), `cibles-effets.test.js` (cartes d'ombres et cibles de rendu d'un effet coupé rendues à la carte graphique),
`checklists.test.js` (check-list du C172, lot 12 : cochage, élément sauté, urgences, défi), `e2e/checklist.spec.js` (F2, défi de l'avion froid à l'envol, urgence en vol, temps rangé dans le vol), `lesson-grade.test.js`, `instructor-pilot.test.js`, `lesson-tick.test.js` (leçon au pas de la physique, affichage par image), `sky-atmosphere.test.js`, `render-levels.test.js` (niveaux des effets du rendu par préréglage), `temporal-aa.test.js` (décalages du TAA, sauts de caméra, réglage), `blue-noise.test.js` (bruit bleu, PCSS posé, tramage de la passe finale), `quality-auto.test.js`, `cloud-field.test.js`, `lessons-*.test.js` (chaque leçon du lot 6 jouée au banc réaliste),
`helpers/modes.js` (modèle linéaire, identification), `frame-budget.test.js` (tranches entre les images),
`scenery-repartition.test.js` (répartition des arbres refaite en vol : même résultat que la règle d'origine, ni angle ni objet par arbre),
`terrain-dalles.test.js` (dalles du relief : une de pleine finesse par image en vol, finesse changée sans reconstruction d'un coup ni trou dans le sol),
`e2e/barre-vol.spec.js` (barre du haut pas remesurée par les événements de la radio),
`resolution-auto.test.js` et `e2e/resolution-auto.spec.js` (résolution automatique jugée contre le plafond d'images du moment : menu à 30 i/s sans baisse, menu vraiment trop lent toujours suivi, descente d'un appareil lent toujours relevée ; touche P sans remise au plafond),
`obj-worker.test.js` (OBJ lus par le worker identiques à l'OBJLoader),

`helpers/c172-perf.js` (procédures de mesure), `*.test.js` (node --test), `gpu-detect.test.js` (choix du rendu des tests e2e), `e2e/gpu-detect.js` (carte graphique ou SwiftShader), `e2e/server.js` (serveur local, CDN remplacé
par node_modules), `e2e/vol.spec.js` (scénarios Playwright), `e2e/stabilite.spec.js` (stabilité de l'image, pas de clignotement, par préréglage et par carte : sonde `e2e/stabilite-sonde.js`, aussi utilisée par `tools/stabilite.mjs` sur la vraie carte graphique ; `tools/sonde-ecran.mjs` : opérations WebGL sur le tampon de l'écran, image par image), `e2e/visibilite.spec.js` (Bas et Ultra : mêmes nuages, même visibilité de jeu), `e2e/nuages-rendu.spec.js` (nuages volumiques en Ultra comparés à deux images de référence, au-dessus et dans un nuage : `toHaveScreenshot`, références refaites volontairement par `--update-snapshots` après les avoir regardées), `e2e/realiste.spec.js` (modèle réaliste : initiation, vol libre), `e2e/peripheriques.spec.js` (yoke et palonnier
simulés : fenêtre Périphériques, décollage), `e2e/meteo.spec.js` (QNH et altimètre, METAR, réchauffe et givrage), `e2e/pilote-auto.spec.js` (leçon pilote automatique, capture du KAP 140), `e2e/carnet.spec.js` (vol enregistré, débriefing, CSV, rejeu 3D), `e2e/images-vol.spec.js` (première minute de vol sans image de plus de 100 ms, 04/12/2026 : C172, F-15 et R44 sur les 4 cartes, une page par carte, appareils changés au hangar, temps réel, vue extérieure, cabine et retour ; profils ordinateur et iPhone (réglages d'iPhone dans Chromium, et projet `webkit-iphone`) ; préréglage que le jeu choisirait pour le joueur ; ni « pas-manques » ni « image-longue » > 100 ms au diagnostic ; test « multijoueur » de chaque carte et profil (05/12/2026, rapport v590 : image de 203 ms à l'apparition d'un second joueur) : partie créée par les vrais boutons sur le relais local, premier appareil de la carte, trois autres joueurs simulés dans des workers (C172 à +5 s, F-15 à +12 s, R44 à +20 s) qui volent devant le joueur de 40 à 200 m (`startRemotePlayer`, `openMultiMap`), même critère plus aucun programme dessiné pour la première fois en vol dans tous les projets, `ESME_IMAGES_MULTI=0` : sans lui ; sonde `e2e/sonde-images.js` : images dessinées, travail WebGL par sorte d'appel, appels lents nommés, taille de l'image rendue à chaque image (`taille`, changements pendant le vol : `tailles`) ; banc `e2e/images-commun.js` ; `ESME_IMAGES_CARTES`, `ESME_IMAGES_AVIONS`, `ESME_IMAGES_CPU=1` : profil du processeur ; relevé `mesures/images-vol/`, mesures et causes de chaque image longue dans `docs/images-premier-vol.md` (WebKit sous Windows : rendu logiciel à ~10 i/s, pas fidèle pour les durées) ; à mesurer seul : `--workers=1`), `e2e/volets-sons.spec.js` (F-15, 06/12/2026 : sons des volets relevés à chaque image au sol et en vol, physique imposée à 60, 144 et 240 i/s : moteur lancé une fois, jamais coupé pendant la course, un seul clac ; aérofrein : un bruit par manœuvre, aucun au hangar), `e2e/alarmes.spec.js` (bandeaux relevés à chaque image : aucun à l'accueil, au hangar, au départ, au roulage, aux rebonds, C172, F-15, R44 ; décrochage réel : une seule apparition), `e2e/parcours.spec.js` (parcours complet, 03/12/2026, banc `e2e/parcours-commun.js` : tous les écrans par les vrais boutons, zéro erreur console, de page et de boucle à chaque étape ; ordinateur : fenêtres du menu, initiation, livrées des trois appareils, vol enregistré, débriefing, rejeu, profil, Mes vols, multijoueur avec un second joueur simulé dans un worker sur le relais local ; chaque carte avec chaque appareil ; profil tablette iPad ; profil iPhone : `e2e/parcours-iphone.spec.js`, projet `webkit-iphone`), `e2e/provence.spec.js` (carte Provence choisie au menu et chargée alors seulement, décollages de LFMA en 14 et 32, vol au-dessus de la Sainte-Victoire, altitudes du sol réelles), `e2e/initiation-provence.spec.js` (initiation complète niveau 1 à LFMA, dans `npm run test:initiation`), `e2e/iphone.spec.js` (projet `webkit-iphone`, banc
`e2e/webkit-iphone.js` : WebKit en profil iPhone 13, contact tactile, Web Audio factice qui compte la vraie taille des sons
décodés ; parcours chargement, menu, C172 et F-15 en vol 5 min, changement de carte, sans perte de contexte et sous le
budget mémoire à chaque étape ; second test : carte Provence, chargement, C172 puis F-15 au départ de LFMA), `memory-inventory.test.js`, `journal.test.js`, `e2e/lecon-*.spec.js` (chaque leçon du lot 6 jouée
par le moniteur : étapes, note, progression), `playwright.config.js`, `eslint.config.js`.
Pannes programmables (lot 11) : `failures.test.js` (noyau, déclencheurs, événements), `failures-c172.test.js`,
`failures-f15.test.js`, `failures-r44.test.js` (pannes de chaque appareil, empreintes `helpers/aircraft-fingerprint.js` :
vol sans panne inchangé au bit près), `pitot-static.test.js`, `gyros.test.js`, `instrument-readings.test.js`,
`flaps-split.test.js` (`helpers/flaps-fingerprint.js`), `failure-procedures.test.js` (chaque panne a sa procédure
sourcée), `failure-reactions.test.js`, `failures-window.test.js`, `replay-failures.test.js` (carnet et rejeu),
`lessons-engine-failure.test.js` (panne moteur des leçons du lot 6 par le module, reposée après R),
`lessons-pannes.test.js` (leçon « Pannes » jouée au banc `helpers/systems-bench.js` : vrais Systems, Failures, Gyros,
InstrumentReadings ; meilleure mention, une erreur provoquée par étape fait baisser la note), `e2e/pannes.spec.js`
(fenêtre, déclencheurs, instruments, carnet, rejeu, R pendant une leçon, dans la vraie page), `e2e/lecon-pannes.spec.js`.
