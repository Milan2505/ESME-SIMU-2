# US-149 : à-coups au chargement de la page, avant le menu (iPad v725)

Enquête du 16/12/2026 (décision de Milan du même jour : recherche la plus poussée possible d'abord ; cause établie :
critères à relire avant le code ; sinon compte rendu). Branche `chantier/US-149-acoups-chargement`, depuis main d0418cd
(v957). Aucun code du jeu modifié.

## Question

Le rapport v725 de l'iPad de Milan (11/12/2026) note, au chargement de la page et avant le choix de la carte, un trou
de 220 ms « hors image », une image de 147 ms (« rendu 144 ms ») et un trou de 189 ms « hors image ». D'où viennent-ils,
sont-ils encore là sur main, et le joueur les voit-il ?

## Sources relues

### Rapport v725 (`esme-rapport-725-2026-12-11-10-03-02_5381.json`, dossier Téléchargements de Milan)

- Poste : iPad (user agent de Safari 27.2 « Macintosh », écran 820 × 1180 en densité 2, fenêtre 1180 × 788, 8 cœurs,
  « Apple GPU », WebGL 2, maxSamples 2) ; Moyen, qualité automatique ; carte Mer, F-15. Version 725 = commit 618627f.
- `aCoups` (at = secondes de `performance.now`, arrondies, à la fin de l'image) :
  `{at 2, image 3, horsImage 220, parts []}`, `{at 4, image 147, horsImage 31, parts ["rendu 144 ms"]}`,
  `{at 7, image 5, horsImage 189, parts []}`, `{at 62, horsImage 1332}` (ce dernier : erreur de mesure de l'écran de
  chargement, corrigée le 11/12, `docs/diagnostics/2026-12-11.md`).
- Journal de la session (étapes relevées chaque seconde) : chargement 10:01:44 > chargement (avion) 10:01:46 >
  chargement 10:01:47 > menu 10:01:49 > carte 10:01:51 > chargement (shaders) 10:02:45 > aerodrome 10:02:46.
- Recalage de l'horloge : l'à-coup de 1 332 ms (at 62) est la première image après l'écran de chargement, donc au
  passage à « aerodrome » (10:02:45-10:02:46) ; l'origine de `performance.now` tombe donc vers 10:01:44 (± 1 s). D'où :
  - **at 2 (220 ms hors image)** vers 10:01:46 : écran du lancement, pendant « chargement : avion » (Cessna) ;
  - **at 4 (image de 147 ms, rendu 144 ms)** vers 10:01:48 : juste avant l'affichage du menu (10:01:49) ;
  - **at 7 (189 ms hors image)** vers 10:01:51 : passage du menu au choix de la carte (Vol libre touché, vidéo).
- Ce que le rapport ne dit pas : le contenu d'un trou « hors image » (le jeu ne mesure que son propre rappel d'image) ;
  si l'écran du lancement couvrait le menu (marqueur `esme-menu-vu` non relevé) ; aucun i/s.

### Rapport v767 (`esme-rapport-767-2026-12-13-18-44-18.json`, même iPad, carte Provence ; récit US-139)

- Même poste (4 cœurs annoncés cette fois), Moyen automatique. Étapes : chargement 18:42:50 > chargement (avion)
  18:42:54 > menu (chargement : avion) 18:42:59 > carte 18:43:03 > chargement (avion, terrain, decor, shaders)
  18:43:12-18:43:20 > aerodrome 18:43:30.
- À-coups avant le menu (t = 0 vers 18:42:49,2, voir US-139) : at 4 image de 226 ms dont **« ombres, alarmes, tactile
  213 ms »** ; at 4, 5, 6 : 126, **534**, 100 ms hors image ; au menu et au choix de la carte (at 10 à 17) : 122, 404,
  222, 962, 706, 595, **1 781**, 377, 232, 181 ms hors image ; ensuite at 20, 43, 58 : gels traités par US-139.
- Même allure que v725 : quelques trous « hors image » de 0,1 à 0,5 s avant le menu, image courte ; v767 en a plus et
  de plus longs, sur Provence (plus de fichiers, trois téléchargements bloqués 20 s ce jour-là).

### Récits voisins (pour ne pas refaire le même travail)

- US-139 : gels de 0,4 à 2,6 s au choix de la carte, au hangar et au départ (v767, at 20, 43, 58) : après le chargement
  de la page, pas avant. Les trous v767 de at 10 à 17 (menu, choix de la carte) ne sont dans aucun récit.
- US-051 : une image de 200 à 315 ms au premier lancement sur ordinateur (Chromium qui ferme la page vide d'avant) :
  autre cause, autre appareil.
- `docs/diagnostics/2026-12-11.md` l. 113-114 et feuille de route archivée l. 820-821 : à-coups notés « non enquêtés ».

## Lecture du code (main d0418cd ; v725 = 618627f pour ce qui a changé)

- Les à-coups viennent de `js/sim/FreezeRecorder.js` : `freezeFrameStart` / `freezeFrameEnd` dans `drawFrame`
  (`simulator.js`), « hors image » = temps entre la fin du travail d'une image du jeu et le début de la suivante ; la
  première image n'a pas de trou (lastFrameEnd = 0) : l'évaluation de `simulator.js` avant `setAnimationLoop` n'est jamais
  notée. Seuil 100 ms, 40 derniers gardés.
- Écran du lancement (`menuCover`, `simulator.js` ~l. 1995-2021 ; `js/sim/Warmup.js` `watchMenuCover`, `endMenuCover`) :
  couvre le menu jusqu'à sa première image 3D, puis 400 ms d'images sans trou de plus de 50 ms ; au plus 8 s après le
  lancement du simulateur (« délai maximal »). Le marqueur `esme-menu-vu`, qui supprime l'écran aux visites suivantes, n'est
  posé que sur une fin « prêt ».
- Travail hors image avant le menu, propre aux iPhone / iPad (`memoryLimited`) :
  - **minuterie du journal** (`FreezeRecorder.js`, `setInterval` de 1 s) : `if (memoryLimited()) uploadWaiting(S.renderer)`
    (`js/CanvasMemory.js`) envoie d'un coup à la carte graphique (`renderer.initTexture`) toutes les textures dessinées
    sur canvas créées depuis la seconde précédente (planches du tableau du Cessna, `Panel172.js` ; sol des aérodromes,
    `Airport.js` ; livrée du Cessna jusqu'à 2048 px, `C172Model.js` ; Ville, `City.js`), sans tranche ni budget d'image,
    contrairement au préchauffage du menu (`Warmup.js` : une texture par image sans dessin). Présent en v725 et v767.
  - images des fichiers (`Loading.js` `canBitmap`) : pas de `createImageBitmap` sur `memoryLimited`, `<img>` décodée au
    premier envoi à la carte graphique (`texSubImage2D` d'un `HTMLImageElement`), dans le fil principal.
- Travail dans l'image :
  - en v725 (618627f), la lumière du ciel (IBL, `Graphics.updateEnvironment` : PMREM, programmes SkyShader,
    CubemapToCubeUV, SphericalGaussianBlur) n'était posée qu'au premier `graphics.render()`, donc à la première image 3D
    du menu, dans la part « rendu » ; depuis le 11/12 (`Graphics.setLightingLevel`), elle est faite pendant l'évaluation de
    `simulator.js`, avant la première image (jamais notée comme à-coup) ;
  - première image du menu : `Warmup.holdUncompiled` retient tout ce qui n'est pas compilé ; programmes du
    post-traitement (`precompilePasses`) préparés dans cette image.

## Documentation WebKit et three.js

- three.js r174 (`lib/three@0.174.0/build/three.module.js` l. 6596-6605) : sans `KHR_parallel_shader_compile`,
  `program.isReady()` est vrai tout de suite, « It may cause a stall when it's first used » ; avec, `isReady` lit
  `COMPLETION_STATUS_KHR`. `compileAsync` (l. 15395-15440) attend `isReady` par minuterie de 10 ms. `onFirstUse`
  (l. 6470) lit `getProgramInfoLog` / `LINK_STATUS` (`debug.checkShaderErrors`, vrai par défaut) : attente de la fin de la
  compilation au premier usage.
- WebKit, bug 251514 « KHR_parallel_shader_compile does not allow for shader compilation without blocking » (NEW,
  Safari 16, macOS Apple Silicon ; doublons 223371 iOS, 243820 Metal) : l'extension est annoncée mais la liaison du
  programme (`linkProgram`) bloque ; Kimmo Kinnunen (Apple) : « parallel linking is not yet implemented in ANGLE Metal
  backend ». <https://bugs.webkit.org/show_bug.cgi?id=251514>. Ce que fait Safari 27 aujourd'hui : non relu (bug toujours
  ouvert). Sur iPad, une compilation lancée d'avance (`compile`, `compileAsync`) peut donc coûter au fil principal là où
  elle est lancée ou au premier appel qui attend la carte graphique, pas en parallèle.
- WebKit, bug 234920 (« ImageBitmap created from a video element has poor performance », iOS 15, NEW) : Kimmo
  Kinnunen : « Context2D and ImageBitmap existing in GPU process while WebGL is in WebContent process », « each texImage2D
  causes the ImageBitmap to be copied multiple times and then sent across the IPC » ; trace : processus de la page bloqué
  ~14 ms par envoi d'une image vidéo (iPhone 12 Pro). <https://bugs.webkit.org/show_bug.cgi?id=234920>. Un canvas 2D envoyé
  à WebGL sur iPad passe donc par des copies et un aller-retour entre processus : coût proportionnel à sa taille, dans le
  fil principal. Valeur pour un canvas de 1024 à 2048 px sur l'iPad de Milan : non mesurée.
- WebKit, bug 241402 (canvas, NEW) : `img.decode()` ne supprime pas le travail du premier dessin d'une image (« The long
  duration after initial decode() is due to the way WP transfers the data to GPUP the first time »).
  <https://bugs.webkit.org/show_bug.cgi?id=241402>
- Prise en charge de `KHR_parallel_shader_compile` par Safari : annoncée depuis 14.1 / iOS 14.5 selon caniuse
  (<https://caniuse.com/wf-khr-parallel-shader-compile>, source secondaire) ; WebKit de Playwright sous Windows l'annonce
  aussi (relevé ci-dessous), sur ANGLE Direct3D et non Metal : il ne dit rien du coût d'une liaison sur l'iPad.

## Mesures au banc

Outil ajouté : `tools/mesure-chargement-ipad.mjs` (verrou commun de la carte graphique ; relevés dans
`test-results/mesure-chargement-ipad/`, non suivis). Profil de l'iPad du rapport (user agent de Safari 27.2 « Macintosh »,
5 points tactiles, 1180 × 788 en densité 2 : `memoryLimited`, interface tablette), joueur ordinaire (sans `?test=1`),
réseau coupé sauf le serveur local (en-têtes de cache de GitHub Pages), service worker bloqué ; « Vol libre » touché
2 s après l'affichage du menu, comme le joueur du rapport. Deux sondes posées avant les scripts du jeu : trous entre deux
images lus à `performance.now` au début du premier rappel de chaque image, avec le temps où le fil principal était
occupé (battement `MessageChannel`) ; travail WebGL et minuteries de chaque intervalle, appels lents nommés
(`tests/e2e/sonde-images.js`). Poste partagé avec d'autres bancs, toujours sous le verrou : seuls les rapports entre
cas comptent, pas les durées.

### WebKit de Playwright (Windows), main d0418cd, 3 lancements + 1 premier essai

WebKit de ce poste dessine 3 à 5 images par seconde (canvas de 2 360 × 1 576) : presque chaque image du menu dépasse
100 ms et le fil principal est occupé pendant tout le trou (rendu de WebKit dans le fil de la page) ; ces trous-là ne
disent rien. Restent les intervalles où la sonde trouve un travail nommé, identiques aux 4 lancements :

| Instant | Trou (ms) | Travail nommé |
| --- | --- | --- |
| ~0,5 s -> 2,0 s | 1 499 à 1 776 | évaluation des modules et de `simulator.js` avant la première image (jamais notée par le jeu) ; dedans, lumière du ciel (PMREM) : `getProgramInfoLog` SphericalGaussianBlur 57-64 ms, programme du ciel 35-38, SkyShader 23-25, CubemapToCubeUV 8 |
| ~2,3 s | 270 à 468 | première image : table du ciel de l'atmosphère (`AtmosphereRenderer.update` dans `graphics.update`, part « ombres, alarmes, tactile ») : programme `tTransmittance` compilé et utilisé, `getProgramInfoLog` 45-46 ms, travail de l'image 85-98 ms |
| **~3,2-3,4 s** | **307 à 321** | **minuterie du journal (`setInterval` de `FreezeRecorder.js`, 267 à 284 ms d'un bloc) : `uploadWaiting` envoie les canvas du tableau du Cessna et du sol des aérodromes, `texSubImage2D` 230 à 243 ms (`tableau-planches` 49-52, `tableau-cadrans` 40-44, `tableau-facade` 33-34, `tableau-inscriptions` 29-33, sol 10-13)** |
| première image du menu | 274 à 314 | textures `<img>` de 1 024 px envoyées dans l'image (3 × 7 à 19 ms), premiers dessins des programmes d'ombre des aérodromes |

- À-coups notés par le jeu avant le menu (3 lancements avec clic) : 4 à 5 par lancement entre 2 et 4 s, image de 5 à 17 ms, « hors image » de
  186 à 390 ms ; même allure que l'iPad (2 s : 220 ms hors image).
- Écran du lancement fini au délai maximal (8 s) 4 fois sur 4 : sous WebKit de ce poste, jamais 400 ms d'images
  régulières ; le marqueur `esme-menu-vu` n'est jamais posé.
- `KHR_parallel_shader_compile` annoncé ; 59 programmes au menu.

### WebKit, v725 (618627f, version du rapport), 2 lancements

- Mêmes trous avant le menu que sur main (minuterie du journal à ~3,2 s : 254-265 ms dont `texSubImage2D` 225-231 ms,
  mêmes canvas), sauf la lumière du ciel : seul SkyShader (23 ms) pendant l'évaluation des modules.
- **Première image 3D du menu : 6,5 et 7,0 s d'un bloc, part « rendu » (6 518 et 6 956 ms)** : `getProgramInfoLog` de
  chaque matière à l'écran (relief 616-618 ms, aérodromes 385-632, lacs 450-452…). Mécanisme du diagnostic du 11/12
  (Cause 2) : l'IBL n'était posée qu'au premier `graphics.render()`, le préchauffage du menu avait préparé les variantes
  sans IBL, la première image recompile tout. Absent de main (première image du menu : 274-314 ms sous WebKit).

### Chromium (vraie carte graphique), profil de l'iPad, main d0418cd, 3 lancements

Mêmes branches du code que l'iPad (`memoryLimited` : canvas envoyés par la minuterie du journal, images en `<img>`),
durées d'une RTX 5070 Ti.

- Lancement 1 (profil neuf, cache des programmes de Chromium froid) : menu à 7,5 s (écran du lancement fini « prêt »,
  première image 3D à 5,9 s). À-coups du jeu : **3 s, image de 814 ms dont « ombres, alarmes, tactile 788 ms »** : la
  sonde y trouve `getProgramInfoLog` du programme `tTransmittance` de l'atmosphère, **775 ms** (table du ciel, première
  image) ; 3 s, 437 ms hors image ; 5 s, 219 ms hors image ; **6 s, image de 156 ms « rendu 155 ms »** : première image 3D
  du menu (derrière l'écran du lancement), textures `<img>` 1 024 px envoyées dans l'image (15-19 ms chacune, 53 ms) et
  premier usage des programmes d'ombre. Minuterie du son (`setTimeout` de `simulator.js` l. 3932 : `unlock` des sons,
  contexte audio) : 422 ms d'un bloc, avant la première image.
- Lancements 2 et 3 (même profil : joueur qui revient, `esme-menu-vu` posé, caches chauds) : menu affiché à 1,5 s, sans
  écran du lancement. À-coups du jeu : **2 s, 150 et 162 ms hors image ; 3 s, 297 et 267 ms hors image ; 4-5 s, image
  de 178 et 107 ms « rendu 177 / 105 ms »** = première image 3D du menu (fin du premier lot du préchauffage du menu à
  3,9 et 3,2 s), juste après « Vol libre » touché (3,9-4,0 s), avec 3 textures `<img>` de 1 024 px envoyées (52 ms) et
  le premier usage des programmes d'ombre des aérodromes (36-39 ms). Atmosphère : 40-50 ms (cache chaud). Les trous
  hors image de 2 et 3 s ne sont ni des minuteries ni des appels WebGL (sonde) : travail des suites de promesses
  (chargeurs), voir le profil ci-dessous. Trou au passage au choix de la carte : 111 et 179 ms hors image.
- Minuterie du journal : sous Chromium, aucun intervalle de plus de 100 ms ne contient l'envoi des canvas (ni
  `tableau-*` ni la minuterie parmi les appels lents) : le coût de `uploadWaiting` vient de WebKit (8 lancements sur 8
  sous WebKit, 0 sur 6 sous Chromium ; copies et aller-retour entre processus, bug 234920).

### WebKit, joueur qui revient (`--menu-vu`), main, 2 lancements

- Menu affiché à 2,1 s sans écran du lancement. La minuterie du journal tombe à 3,3 s, **menu affiché** : 260 et 269 ms
  d'un bloc, dont `texSubImage2D` 233-234 ms (mêmes canvas). À-coups du jeu au menu : 2 s, 279 et 306 ms ; 3 s, 188 à
  308 ms (×3) ; 4 s, 330 et 333 ms hors image.
- Total WebKit : minuterie du journal relevée **8 lancements sur 8** (main et v725), toujours la première seconde après
  la construction du tableau du Cessna (~3,2-3,4 s), 254 à 284 ms d'un bloc.

### Chromium, joueur qui revient, profil du processeur (`--menu-vu --profil`), main, 3 lancements

Blocages du fil principal de plus de 100 ms (`node tools/profil-blocages.mjs`, lancements 2 et 3 ; le profil commence
quelques ms avant la page) et à-coups du jeu en face :

| Instant | Durée (ms) | Travail (temps compris) | À-coup du jeu |
| --- | --- | --- | --- |
| 0,4 s | 1 215-1 242 | évaluation de `simulator.js` : réglages (`applySettings` 278-282), cabine (`Cockpit` 233), aérodromes (`Airport.build` 185, dont canvas du sol 156-159), bruit des nuages (`VolumetricClouds._ensureNoise` 159-161) | aucun (avant la première image) |
| 1,6-1,7 s | 267-351 | minuterie du son (`simulator.js` l. 3932) : `sharedAudioContext` (`AudioUnlock.js`) 140-151 ; puis première image : table du ciel (`AtmosphereRenderer.update`) 43-45 | 2 s : 156 et 166 ms hors image |
| 2,3-2,8 s | 243-631 | préchauffage du menu (`Warmup.warmUp`) : tranche de `renderer.compile` de 233 ms (`prepareMeshes`) ; une autre fois un seul appel WebGL de 618 ms (premier usage d'un programme ou envoi d'une texture `<img>`, non nommé par la sonde) | 3 s : 132 et 635 ms hors image |
| 2,6 s | 252 | construction du Cessna (`C172Model.sunVisors`, `clearAt`), relief, minuterie du journal (`uploadWaiting` 26) | |
| 3,2-3,6 s | 536-612 | rappel du chargeur d'OBJ (`Utils3d.js` l. 100, détail non lu) 254-263, avions garés (`addParkedPlanes`, `mergeStatic`) 45, dalles du relief (`Terrain.prebuild`) | 4 s : 263 et 335 ms hors image |
| 3,9-4,7 s | 151-569 | dalles du relief, maisons, arbres, herbe, fleurs (`Scenery._placeTrees`, `_grass`, `Nature._buildFlowers`, `Terrain.groundAt`) | 5-6 s : 100 à 123 ms hors image |
| 4,2 s | 369 | première image 3D du menu (`Graphics.render` 201) | 4 s : image de 165 ms « rendu 164 ms » |

- Lancement 1 (cache des programmes froid) : **3 s, image de 913 ms, « ombres, alarmes, tactile 881 ms »**,
  `getProgramInfoLog` du programme `tTransmittance` 867 ms : table du ciel à la première image, menu affiché (2 lancements
  froids sur 2 : 788 et 881 ms ; caches chauds : 30-50 ms).
- Passage au choix de la carte : 166 ms hors image (lancement 2), première image 3D du menu juste après le toucher.

## Ce que les mesures montrent, à-coup par à-coup

| Relevé de l'iPad | Moment | Ce que le banc trouve au même moment | Statut |
| --- | --- | --- | --- |
| v725, 4 s : image de 147 ms, « rendu 144 ms » | ~1 s avant le menu | première image 3D du menu. Sur v725 (618627f) : toutes les matières à l'écran recompilées avec l'IBL dans cette image (WebKit, 6,5-7,0 s, 2 sur 2) ; corrigé le 11/12. Sur main : 105 à 177 ms (Chromium, profil iPad, 4 lancements sur 6, sous 100 ms les 2 autres) : textures `<img>` arrivées après le préchauffage envoyées dans l'image (décodage dans le fil principal sur `memoryLimited`) et premier usage des programmes d'ombre | **probable** (moment et part « rendu » identiques ; durée de l'iPad compatible avec des programmes déjà en cache, non vérifié) |
| v725, 2 s : 220 ms hors image | écran du lancement, Cessna en chargement | plusieurs travaux du chargement entre deux images, chacun de 140 à 630 ms au banc : contexte audio, tranche de compilation du préchauffage, premier usage d'un programme, envoi des canvas du tableau par la minuterie du journal (WebKit seulement : 254-284 ms, 8 sur 8), construction du Cessna, OBJ, relief, décor | **inconnue** parmi ces candidats : le rapport ne dit pas quel travail remplit un trou hors image (pas de tâches longues sous Safari) |
| v725, 7 s : 189 ms hors image | Vol libre touché, choix de la carte | Chromium : 111 à 179 ms hors image juste après le toucher (3 lancements sur 6), travail du chargement en arrière-plan et première image du menu | **inconnue** (même raison) |
| v767, 4 s : image de 226 ms, « ombres, alarmes, tactile 213 ms » | première image du jeu | table du ciel de l'atmosphère (`AtmosphereRenderer.update`, dans `graphics.update`) : programme `tTransmittance` compilé et utilisé dans l'image. Chromium : 788 et 881 ms cache froid (2 sur 2), 30-50 ms cache chaud ; WebKit : 45 ms (8 sur 8) | **établie** (seul travail de cette part de l'image qui attend la carte graphique ; reproduit à chaque lancement) |
| v767, 4-6 s : 126, 534, 100 ms hors image ; 10-17 s : jusqu'à 1 781 ms | avant le menu ; menu et choix de la carte (Provence) | même famille que la ligne 2 (travail du chargement entre les images) ; Provence non mesurée ici | **inconnue** |

- Le joueur les voit-il ? Première visite : tout ce qui précède le menu est derrière l'écran du lancement (texte fixe) :
  invisible, sauf l'étape affichée qui ne change pas. Joueur qui revient (`esme-menu-vu`) : le menu s'affiche à 1,5-2,1 s,
  et les trous de 2 à 6 s tombent menu affiché : un toucher pendant un trou attend sa fin (150 à 630 ms au banc), et la
  première image 3D du fond arrive d'un coup. Sous WebKit de ce poste, l'écran du lancement finit toujours au délai
  maximal (8 s) et ne pose jamais le marqueur ; ce que fait l'iPad (menu à ~5 s en v725, ~9,8 s en v767) : non relevé.
- Non reproduit au banc : les durées de l'iPad (pas d'iPad au banc ; WebKit de Windows dessine par ANGLE Direct3D, pas
  Metal ; son Web Audio est factice : le coût du contexte audio sur iPad n'est pas mesuré).

## Conclusion

**Cause de l'ensemble : probable, pas établie.** Les trois à-coups du rapport v725 tombent aux moments où le banc, au
profil de l'iPad, trouve du travail lourd du chargement de la page, mais le rapport ne dit pas quel travail remplit un
trou « hors image » (Safari n'a pas l'API des tâches longues ; le jeu ne chronomètre que son propre rappel d'image).

- **Image de 147 ms (« rendu 144 ms »)** : première image 3D du menu, cause probable. Le mécanisme de v725 (variantes
  IBL compilées à la première image) est reproduit au banc sur 618627f et corrigé depuis le 11/12 ; sur main, cette
  première image coûte encore 105 à 177 ms au profil iPad sous Chromium (textures `<img>` arrivées après le préchauffage,
  premier usage des programmes d'ombre).
- **Trous hors image de 220 et 189 ms** : cause inconnue, parmi des candidats tous mesurés de cette taille au même moment :
  contexte audio (140-157 ms), tranches du préchauffage du menu (233 à 631 ms), OBJ et avions garés (254-263 ms), relief et
  décor (150-570 ms), et, propre à WebKit donc à l'iPad, l'envoi d'un bloc des canvas du tableau du Cessna et du sol par la
  minuterie du journal (254 à 284 ms, 8 lancements WebKit sur 8, ~1 s après la construction du Cessna, donc vers 2-3 s).
  Le dernier est le candidat le plus probable pour le trou de 2 s (même moment, même taille, seul candidat que WebKit fait
  payer et pas Chromium), sans preuve.
- **v767, 213 ms « ombres, alarmes, tactile »** : cause établie, table du ciel de l'atmosphère compilée et dessinée dans la
  première image (`AtmosphereRenderer.update`) ; 788-881 ms au banc quand le cache des programmes est froid.
- Joueur concerné : celui qui revient (menu affiché tout de suite) ; à la première visite, l'écran du lancement cache tout.

Rien n'est corrigé (décision du 16/12 : cause non établie pour l'ensemble). Pistes pour Milan :

1. **Mesure qui tranche, sur l'iPad** : faire nommer au jeu le travail des trous hors image. Le jeu chronomètre déjà ses
   propres travaux en dehors des images (minuterie du journal et `uploadWaiting`, minuterie du son, tranches de `warmUp`,
   suites des chargeurs) : les noter dans les à-coups (`parts` d'un trou hors image : travaux du jeu de plus de 50 ms faits
   pendant le trou), puis un rapport de l'iPad au même parcours (page rechargée, Vol libre au menu).
2. Si Milan veut traiter dès maintenant les mécanismes établis au banc, critères proposés ci-dessous (à relire avant
   tout code ; niveau A).

### Critères proposés (Gherkin, à relire par Milan)

Mesure (piste 1) :

- Étant donné le profil iPad du banc (`tools/mesure-chargement-ipad.mjs`, WebKit), quand la page se charge jusqu'au
  choix de la carte, alors chaque à-coup « hors image » de plus de 100 ms noté par le jeu nomme dans ses `parts` le
  travail du jeu qui l'a rempli quand il en a chronométré un de plus de 50 ms (minuterie du journal, son, préchauffage,
  chargeur), et le rapport envoyé les garde.

Mécanismes établis (piste 2) :

- Étant donné un iPad (profil du banc, WebKit et Chromium), quand la minuterie du journal trouve des canvas à envoyer à
  la carte graphique, alors elle n'en envoie pas plus que le budget d'une tranche (`FrameBudget`) par passage, et aucun
  trou entre deux images de plus de 100 ms ne contient l'envoi des canvas `tableau-*` (sonde de
  `tests/e2e/sonde-images.js`), mémoire des canvas rendue comme avant (budget iPhone de `tests/e2e/iphone.spec.js`
  tenu).
- Étant donné un profil de navigateur neuf au profil iPad, quand la première image du jeu est dessinée, alors le
  programme de la table du ciel (`tTransmittance`) est déjà compilé hors de toute image (aucun `getProgramInfoLog`
  pendant une image du lancement ni du menu pour ce programme), et la première image ne dépasse pas 100 ms sous Chromium.
- Étant donné un joueur qui revient au profil iPad, quand la première image 3D du menu est dessinée, alors aucune
  texture n'est envoyée ni aucun programme utilisé pour la première fois dans cette image (tout passe par le préchauffage
  du menu), et elle ne dépasse pas 100 ms sous Chromium.
- `npm run check:full` sans échec nouveau ; `npm run test:images` (préchauffage touché) sans échec nouveau.

## Relevés et outil

- Outil : `tools/mesure-chargement-ipad.mjs` (options `--navigateur`, `--lancements`, `--secondes`, `--clic-carte`,
  `--menu-vu`, `--version`, `--sans-parallele`, `--profil`, `--test`).
- Séries du 16/12/2026 (test-results, non suivis) : `webkit-*` (main, 3 + 1 premier essai sans clic), `webkit-618627f-*`
  (v725, 2), `webkit-menu-vu-*` (2), `chromium-*` (profil neuf puis gardé, 3), `chromium-menu-vu-*` avec profils du
  processeur (3).
- Non fait : `--sans-parallele` (WebKit sans l'extension, pour imiter une liaison bloquante) ; carte Provence (v767) ;
  mesure sur un vrai iPad.

## Mise en œuvre des pistes 1 et 2 (19-20/12/2026, critères relus par Milan le 19/12/2026)

Branche `chantier/US-149-acoups-chargement`. Un test portant « US-149 » par critère, posé avant les corrections
(`tests/e2e/chargement-ipad.spec.js`, commit ff0a2fa) puis rejoué sur la copie d'avant (copie extraite de ff0a2fa,
servie par `ESME_SERVE_ROOT`) : 6 rouges sur 6 attendus ; sans navigateur, `tests/acoups-chargement.test.js`.

### Ce qui change

- Piste 1 : `js/OffFrameWork.js` chronomètre le travail du jeu fait entre deux images (50 ms ou plus) : minuterie du
  journal (et son envoi des canvas), son (contexte audio au lancement, au geste), chargeurs OBJ (texte découpé dans le fil
  principal sur iPad) et rappel du décor, tranches de `FrameBudget` faites d'un seul tenant (aucune image ni autre tâche
  depuis leur reprise), nommées d'après leur appelant (« préchauffage », « chargeur Airport.js addParkedPlanes »…).
  `FreezeRecorder` les nomme en tête des `parts` de l'à-coup dont le trou hors image (100 ms ou plus) les contient, note
  `fin` (fin de l'image) ; `esmeFreezes().travaux`. Le rapport envoyé garde `aCoups` tels quels.
- Piste 2, canvas : la minuterie du journal n'envoie plus tous les canvas d'un bloc : un passage au début de l'intervalle
  qui suit une image, pas plus que le budget d'une tranche (`SLICE_MS`, un canvas au moins), seulement page calme depuis
  1 s (`FrameBudget.calmFor` : images à moins de 50 ms l'une de l'autre ; sinon au passage suivant, au plus 10 fois de
  suite). Sans l'attente du calme, WebKit : un envoi de 7 à 9 ms tombait 1,1 à 1,2 s après le menu dans un trou de 357 à
  455 ms rempli par le chargement (2 lancements sur 2).
- Piste 2, table du ciel : programme `tTransmittance` compilé dès que le niveau est posé (`compileAsync`, pendant
  l'évaluation de `simulator.js`) et utilisé une première fois dans une minuterie quand il est prêt
  (`AtmosphereRenderer.prepare`) ; table non dessinée avant, sauf par une image qui dessine la scène (`Graphics.render`) ;
  première image du menu retenue pendant la préparation.
- Piste 2, première image 3D du menu : vérifiée prête juste avant d'être dessinée (`Warmup.firstImageGate`) : programmes
  des matières et de leur passe d'ombre déjà utilisés une fois, textures envoyées (uniformes ajoutés par `onBeforeCompile`
  compris : table du relief, uniformes communs de l'atmosphère), matières du post-traitement et de la table du ciel ; ce qui
  reste passe par `warmUp` (une texture par image sans dessin), l'image attend.

### Mesures avant / après (tests de bout en bout, poste partagé avec le train de fusion, sous le verrou GPU)

| Critère | Avant (copie ff0a2fa) | Après (84cd988) |
| --- | --- | --- |
| 1, WebKit, à-coups hors image nommés | 3 s : 404 ms hors image, `parts` vides, minuterie du journal de 126 ms (sonde) dans le trou ; aucun travail relevé | 4 s : 374 et 390 ms hors image nommés « chargeur KarTech.obj 202 ms » et « 189 ms » ; travaux relevés : KarTech.obj 189-202 ms, `Airport.js addParkedPlanes` 50-59 ms ; minuterie du journal sous 50 ms ; `parts` identiques dans le corps du rapport (`relayBody`) |
| 2, canvas `tableau-*` dans un trou > 100 ms | WebKit : 4 (tableau-cadrans, -planches, -facade, -inscriptions, 7 à 11 ms, un seul trou de 169 ms) ; Chromium : 0 | 0 sous WebKit et Chromium (2 lancements chacun) ; 65 canvas envoyés et rendus, le dernier 4,4 s après le menu (Chromium), 15,4 à 16,1 s (WebKit) |
| 3, Chromium, navigateur neuf : table du ciel | `getProgramInfoLog` 1 039 ms **dans** la première image ; première image du jeu 1 076 ms | `getProgramInfoLog` 1 005 à 1 050 ms **hors image** ; première image du jeu 26 à 29 ms |
| 4, joueur qui revient : première image 3D du menu | Chromium 103,7 ms : 7 textures envoyées (données Uint8 / Uint16, 3 images de 1 024 px), 2 premiers usages, 1 programme créé ; WebKit 89 ms, 6 textures | Chromium 65 et 83 ms, WebKit 51 et 55 ms : aucune texture envoyée, aucun programme créé ni utilisé pour la première fois |

- Mémoire (critère 2, budget iPhone de `tests/e2e/iphone.spec.js`) : tenu, 2 parcours sur 2 verts à chaque lancement.
  Canvas au relevé « menu (chargement fini) » : 8,8 Mo avec le seul budget par passage, 20,9 Mo avec l'attente du calme
  (canvas gardés jusqu'à ~10 s de plus pendant le chargement) ; total 142,5 Mo, sous le budget.
- Autres specs rejouées vertes : `entree-carte` (Chromium, WebKit), `contexte-perdu`, `vol` (dont « lancement »),
  `iphone` (2 parcours).

### Ce qui reste

- Table du ciel, navigateur neuf sous Chromium : la compilation reste longue (~1 s, `getProgramInfoLog` qui attend
  malgré `KHR_parallel_shader_compile` annoncé et le programme jugé prêt par three.js) ; elle est sortie des images comme le
  demande le critère, mais elle fait un trou hors image de ~1 s à la première visite, sous l'écran du lancement. Cause
  (ANGLE Direct3D, `--in-process-gpu` du banc, ou extension qui ne compile pas en parallèle) : non cherchée.
- WebKit de ce poste : plusieurs trous hors image de 120 à 390 ms restent sans travail du jeu chronométré (travail des
  suites de promesses, rendu de WebKit) : le jeu ne les nomme pas, comme le critère le prévoit.
- Le rapport d'un vrai iPad au même parcours (page rechargée, Vol libre au menu) reste à demander pour trancher le trou de
  220 ms de v725 (piste 1).
- `npm run check:full` et `npm run test:images` (préchauffage touché) : laissés au train de fusion.
