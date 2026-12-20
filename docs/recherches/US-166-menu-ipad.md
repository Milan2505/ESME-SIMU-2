# US-166 : première image 3D du menu au profil iPad (test `chargement-ipad.spec.js:255`) instable

Enquête du 20/12/2026, branche `chantier/US-166-menu-ipad` (depuis main e33a42f). Aucun code du jeu modifié pour la
mesure.

## Question

`tests/e2e/chargement-ipad.spec.js:255` (US-149) juge sous Chromium que la première image 3D du menu du joueur qui
revient (page rechargée) dure au plus 100 ms. Lue à 111,7 et 113 ms dans les deux check:full de `backlog-statuts-2012`
(documentation seule), rouge aussi rejouée seule une fois sur trois (100,3 ms). Charge du poste, mesure qui compte
autre chose que l'image, ou image du jeu trop lourde ?

## Ce que le test mesure

Sonde `chargementProbe` (posée avant les scripts du jeu) : chaque rappel de `requestAnimationFrame` chronométré ; la
première image 3D du menu est le rappel où `Graphics.render` est appelé menu affiché. Sa durée est donc **tout le rappel
d'image** (`drawFrame` de simulator.js : physique, caméra, sons, HUD, relief, `Warmup.holdUncompiled`, `Graphics.render`),
plus le coût des sondes posées dans l'image : la sonde des images (`tests/e2e/sonde-images.js`, chaque dessin et chaque
appel WebGL des catégories suivies chronométrés) et celle du test (envois de textures, programmes).

## Relevés des journaux

Ligne « première image 3D du menu (chromium) : X ms » de `../sorties/chaine/logs/*.log` :

| Journal | Valeur (ms) | Conditions |
| --- | --- | --- |
| `check-full-US-149-acoups-chargement-1.log` (01:16) | 84,1 | check:full, 3 simulateurs |
| `check-full-US-156-autorotation-c172-1.log` (03:59) | 70,5 | idem |
| `check-full-US-162-sources-vrille-1.log` (08:26) | 74,7 | idem |
| `check-full-US-156-vrille-sourcee-1.log` (10:37) | 76,7 | idem |
| `check-full-backlog-statuts-2012-1.log` (12:12) | **111,7** | idem, 4 agents lancent des tests Node |
| `check-full-backlog-statuts-2012-2.log` (13:18) | **113** | idem |
| `check-full-US-142-autorotation-instable-1.log` (13:54) | 88,4 | check:full |
| `backlog-statuts-2012.log` (rejeux seuls du train, 1 simulateur) | 86,7 ; 96,2 ; 95 ; **104,4** ; 94,9 ; **116,2** | rejeux du test rouge, autres bancs et agents actifs (lignes « verrou GPU » : bancs des nuages, captures du F-15) |

Les deux valeurs « à situer » (104,4 et 116,2 ms) sont des rejeux seuls du train (`backlog-statuts-2012.log:78, 132`),
pas des check:full.

## Mesures

Banc : `tools/mesure-menu-ipad.spec.js` (`playwright.mesure-menu-ipad.config.js`, sous le verrou GPU), même parcours et
même sonde que le test, plus : durée de `Graphics.render` et des appels WebGL rares (checkFramebufferStatus,
bufferData) dans l'image, 20 images suivantes, charge du processeur du poste (os.cpus, 100 ms) dans la seconde qui
précède l'image, autres bancs sous navigateur (`tests/e2e/poste-libre.js`), profil du processeur de la page
(`ESME_US166_PROFIL=1`, CDP, échantillon toutes les 100 µs, calé sur `performance.now` par une fonction repère).
Variantes : `calme-*` / `charge-*` (boucle de `npm test` à priorité normale, `tools/mesure-menu-ipad-charge.sh`) ;
`*-sonde` (le test tel quel) / `*-sans-sonde` (sans la sonde des images). Relevés : `mesures/us166/` (non suivi).

### Profil du processeur (2 lancements, sonde du test, profileur actif : durées gonflées de ~30 %)

| | Lancement 1 | Lancement 2 |
| --- | --- | --- |
| Image (rappel) | 124,2 ms | 121,8 ms |
| `Graphics.render` | 105,9 | 99,4 |
| dont `composer.render` (dessin de la scène et des passes) | 67,6 | 66,9 |
| dont `_checkSceneTarget` -> `checkFramebufferStatus` | 32,9 | 25,6 |
| `Warmup.holdUncompiled` (`firstImageGate` : parcours de toute la scène) | 16,4 | 18,7 |
| feuilles notables | bufferData 5,1 ; getParameters 5,4 ; computeBoundingSphere 2,4 | bufferData 10,8 ; unsentTextures 5,5 ; ramasse-miettes 2 |
| Image suivante (6e) | 10,9 ms | 16,1 ms |

Lecture : la première image du menu fait un travail que les suivantes ne font plus (~10 à 15 ms) :
- `checkFramebufferStatus` (Graphics.js `_checkSceneTarget`, « jamais à chaque image, seulement à la création ») : la
  cible multi-échantillonnée de la scène est créée à cette image ; l'appel attend que le fil de la carte graphique ait
  traité toutes les commandes de l'image (Chromium `--in-process-gpu`, fil du processus du navigateur, à priorité
  basse) ;
- géométries envoyées à leur premier dessin (bufferData, createVertexArray), sphères englobantes calculées, paramètres
  des programmes (getParameters) relus au premier rendu de chaque matière ;
- `firstImageGate` (US-149) : vérification de tout ce que l'image montre, parcours complet de la scène.

### Série 1 : calme / charge, avec / sans la sonde des images (10 lancements par variante, entrelacés)

20/12/2026, 16:24-16:55 UTC, un simulateur à la fois sous le verrou GPU, **aucun autre banc sous navigateur relevé
pendant aucune mesure** (`autresBancs` vide, 40 sur 40). « Charge du poste » : part occupée des 20 cœurs dans la seconde
qui précède l'image, navigateur du banc compris (le rechargement lui-même en prend 20 à 35 %). Variante charge : une
boucle de `npm test` (tests Node du dépôt, priorité normale) pendant le rechargement. Durées en ms, dans l'ordre des
lancements ; `cFS` : `checkFramebufferStatus` dans l'image ; « hors render » : le reste du rappel d'image.

| Variante | Première image 3D du menu | cFS | hors render | > 100 ms |
| --- | --- | --- | --- | --- |
| calme, sonde (le test tel quel) | (391,6 : 1er lancement du navigateur) 109,2 128,9 125,2 116,8 91 74,9 77,6 96,2 78,7 | (333) 36 60 44 33 20 21 24 31 21 | 20 à 22, puis 13 à 14 | 4 sur 9 |
| calme, sans sonde | 93,8 105,6 104,5 90,1 84,4 68,7 78,2 69,4 71,6 87 | 30 39 36 34 30 18 21 16 22 35 | 12 à 17 | 2 sur 10 |
| charge, sonde | 105,4 106,8 113,4 95,6 135,1 114,3 93,9 104,1 74,1 81,5 | 33 35 31 35 48 35 19 31 17 22 | 13 à 17 | 6 sur 10 |
| charge, sans sonde | 117,9 126,2 125,7 119,7 78,9 102,5 78,3 85,9 81,1 65,9 | 49 35 50 50 28 39 18 29 24 17 | 13 à 17 | 5 sur 10 |

Images suivantes (médiane des 20 suivantes) : 8 à 13 ms dans toutes les variantes.

Lecture :
- **Rouge au calme, sans aucun autre banc, et même sans la sonde des images** (2 sur 10) : la charge n'est pas
  nécessaire à l'échec. Médianes : calme sans sonde ~86 ms, calme avec sonde ~96 ms, charge sans sonde ~94 ms, charge
  avec sonde ~105 ms : la boucle de `npm test` ajoute ~5 à 10 ms en médiane, la sonde des images ~6 ms (dans « hors
  render » : 20-22 contre 13-15 ms dans la première moitié de la série), sans changer l'ordre de grandeur.
- La plus grosse variation suit le temps (première moitié de la série : 90 à 135 ms partout ; seconde : 66 à 96 ms
  partout, images suivantes de 10-12 à 8 ms) et `checkFramebufferStatus` (16 à 60 ms) : attente du fil de la carte
  graphique, qui traite à ce moment toutes les commandes de la première image (cible multi-échantillonnée créée,
  géométries envoyées, premiers dessins).
- Sans `checkFramebufferStatus`, la première image ferait encore 50 à 75 ms : 5 à 8 fois une image ordinaire du menu
  (dessin des géométries à leur premier usage, `firstImageGate` ~13-15 ms).
- 1er lancement du navigateur du worker : 391,6 ms, dont `checkFramebufferStatus` 333 ms, malgré la première visite
  faite avant le rechargement ; non relevé dans les check:full (70 à 113 ms), où le test n'est pas forcément le
  premier de son worker : non creusé (hors du symptôme).

### Série 2 : le test tel quel, et vérification de la cible hors de l'image (10 lancements chacun, entrelacés)

20/12/2026, 17:06-17:11 UTC, poste calme : aucun autre banc relevé (20 sur 20), charge du poste 14 à 27 % (navigateur du
banc compris), aucune charge ajoutée. Variante `-differe` (**expérience du banc seulement, aucun code du jeu changé**) :
la sonde remplace `Graphics._checkSceneTarget` par le même appel fait par une minuterie, juste après l'image.

| Variante | Première image 3D du menu (ms) | médiane / max | cFS dans l'image | écart avant l'image suivante | vérification hors image |
| --- | --- | --- | --- | --- | --- |
| calme, sonde (le test tel quel) | 85,7 69,1 82,4 85,3 72,1 86,4 75,9 94,8 73,6 64,7 | 82,4 / 94,8 | 17 à 38 | 1 à 9 ms | - |
| calme, sonde, vérification différée | 46,7 51,6 50,9 53,8 69,3 50,8 53,4 64,5 58,5 49,3 | 53,4 / 69,3 | 0 | 15 à 28 ms | 14,2 à 27,5 ms |

- Au calme, le test tel quel passe 10 fois sur 10, mais à 64,7-94,8 ms : la marge sous 100 ms va de 5 à 35 ms.
- La même attente du fil de la carte graphique, faite hors de l'image, coûte 14 à 28 ms et laisse l'image suivante
  inchangée (8 à 10 ms) : l'image tombe à 47-69 ms. « Hors render » (13 ms) : la sonde des images n'y ajoute rien au
  calme (13 ms avec ou sans elle, série 1 seconde moitié et série 2).

## Cause

**Le jeu** : la première image 3D du menu du joueur qui revient fait d'un bloc tout le travail d'une première image
(cible de la scène multi-échantillonnée créée, géométries envoyées à leur premier dessin, `firstImageGate`) **et
attend la carte graphique** : `Graphics._checkSceneTarget` appelle `checkFramebufferStatus` juste après le premier
dessin de la cible, ce qui fait attendre au fil principal que le fil de la carte graphique ait traité toute l'image
(17 à 60 ms selon la série). Au calme, l'image dure 65 à 95 ms (série 2) ; dès que le poste est moins calme (série 1,
première moitié, aucun autre banc mais charge diffuse ; check:full de `backlog-statuts-2012` avec quatre agents ; boucle
de `npm test`), l'attente et le dessin s'allongent et l'image passe 100 ms : 2 sur 10 au calme sans la sonde (105,6 et
104,5 ms), 4 sur 9 avec elle.

Preuves : profil du processeur (`checkFramebufferStatus` 26 à 33 ms, première feuille de l'image) ; séries 1 et 2
(cFS 16 à 60 ms, seule part qui varie autant ; « hors render » stable à 13-22 ms) ; vérification faite hors de l'image
dans le banc : image de 47 à 69 ms, même travail fait 14 à 28 ms plus tard hors image.

Part du banc, mesurée et secondaire : la boucle de `npm test` ajoute ~5 à 10 ms en médiane ; la sonde des images ~6 ms
quand le poste est chargé, rien au calme. Les retirer ne rend pas le test fiable (calme sans sonde : 2 rouges sur 10).
Une attente « poste calme » ne le rendrait pas fiable non plus : la charge relevée ne sépare pas les rouges des verts
(série 1 : 105,6 ms à 36 % de charge, 81,5 ms à 57 %).

Donc : correction dans le jeu (niveau A), critères proposés dans la carte US-166 de `docs/backlog.md`, à relire par
Milan avant tout code. Rien n'était corrigé à la fin de l'enquête (correction : voir plus bas).

## Outil

- `tools/mesure-menu-ipad.spec.js`, `playwright.mesure-menu-ipad.config.js` : `npx playwright test --config
  playwright.mesure-menu-ipad.config.js --repeat-each=10 --workers=1`, variantes par `ESME_US166_VARIANTES`
  (`calme-sonde`, `calme-sans-sonde`, `charge-sonde`, `charge-sans-sonde`, suffixe `-differe`), `ESME_US166_PROFIL=1`
  (profil du processeur), `ESME_US166_COMPTE=1` (appels WebGL comptés), `ESME_US166_ETIQUETTE`.
- `tools/mesure-menu-ipad-charge.sh` : boucle de `npm test` pour les variantes `charge-*`, à lancer à côté.
- Relevés : `mesures/us166/` (non suivi) : `essai-*` (profils), `serie1-*`, `serie2-*`, journaux `serie1.log`,
  `serie2.log` ; correction : `correction-*`, journaux dans `correction/`.

## Correction (20/12/2026, critères 1 à 5 relus par Milan)

`js/Graphics.js` : `render` n'appelle plus `_checkSceneTarget`. Après le dessin, `_scheduleSceneTargetCheck` pose une
minuterie (`setTimeout` 0), seulement quand la cible multi-échantillonnée du moment n'a pas encore été vérifiée (une
par création de la cible : premier dessin, changement de taille, d'échantillonnage ou de profondeur, retour du contexte ;
aucune par image). La minuterie fait `checkFramebufferStatus` hors image, chronométré et nommé par OffFrameWork
(« vérification de la cible de la scène » : un trou hors image de plus de 100 ms qu'elle remplirait la nommerait). Si
l'image suivante arrive avant la minuterie, la vérification est faite au début de cette image, avant son dessin : le
repli est le même qu'avant (`sceneTargetFallback`, `maxSamples` 0, cible libérée et recréée sans MSAA au dessin
suivant), une seule image au plus dessinée avec une cible refusée. Ce cas, dans un rappel d'image, n'a été vu dans aucun
des 40 lancements sous Chromium ci-dessous (aucun `checkFramebufferStatus` dans une image).

Tests (chacun rouge sur l'ancien `Graphics.js`, f56bae4, vert sur la correction) :
- `tests/e2e/chargement-ipad.spec.js` (« première image 3D du menu du joueur qui revient », ligne 263) : sonde de
  `checkFramebufferStatus` ; aucun dans la première image 3D du menu ni dans aucun rappel d'image, vérification hors
  image relevée quand la cible est multi-échantillonnée. Ancien code : « checkFramebufferStatus dans l'image : 1, hors
  image : aucun », rouge (`correction/rouge-ancien-code.log`).
- `tests/msaa-format.test.js` : deux cas US-166 (vérification hors image une fois par création, aucune dans l'image ;
  cible refusée : même repli, une seule image avec elle, minuterie passée ou dépassée par l'image suivante).

Mesures, 20/12/2026 21:06-23:42, banc `tools/mesure-menu-ipad.spec.js` sous le verrou GPU (un simulateur, aucun autre
banc relevé : 20 sur 20), puis le test :

| Variante | Première image 3D du menu (ms) | min / médiane / max | vérification hors image | écart avant l'image suivante | images suivantes (médiane ; image juste après) |
| --- | --- | --- | --- | --- | --- |
| calme-sonde ×10 (charge 11 à 34 %) | 47,4 52,8 58,8 59 56,4 50,1 59,4 50,2 52 69,5 | 47,4 / 56,4 / 69,5 | 17,8 à 23,7 ms | 19 à 25 ms | 7,6 à 8,3 ; 8,5 à 12,2 |
| charge-sonde ×10 (charge 22 à 46 %) | 55,3 50 66,7 58,4 54 71,5 68,6 57,2 63,1 58,4 | 50 / 58,4 / 71,5 | 17,3 à 33,8 ms | 18 à 35 ms | 7,9 à 8,9 ; 8,5 à 16,1 |
| avant (série 2, calme-sonde) | 64,7 à 94,8 | 64,7 / 82,4 / 94,8 | - (17 à 38 dans l'image) | 1 à 9 ms | 7,8 à 8,3 ; 8,1 à 13,2 |
| avant (série 1, charge-sonde) | 74,1 à 135,1 | 6 sur 10 > 100 ms | - (17 à 48 dans l'image) | - | 8,3 à 13,3 ; 9,7 à 18,3 |

Aucun `checkFramebufferStatus` dans les 20 images suivantes (20 lancements sur 20), aucun programme créé dans la première
image (20 sur 20).

`npx playwright test tests/e2e/chargement-ipad.spec.js:263 --repeat-each=20 --workers=3` (projets chromium et
webkit-iphone, `correction/rejeux-20.log`) : 39 sur 40.
- WebKit : 20 sur 20 (48 à 69 ms, durées non jugées ; cible sans MSAA, aucune vérification).
- Chromium : **19 sur 20**. Images de 45,5 à 80,5 ms (aucune au-dessus de 100 ms), aucun `checkFramebufferStatus` dans
  une image (20 sur 20), vérification hors image de 24,6 à 63,5 ms (3 simulateurs en parallèle). Le rouge (répétition 3,
  77 ms, `correction/rouge-programme-cree/`) : « aucun programme créé dans cette image » (1 programme créé, 1 premier
  usage), assertion d'US-149 sans lien avec la vérification de la cible, faite après la fin de l'image (elle ne peut pas
  changer ce que la première image dessine). Même rouge sans cette correction : check:full n°1 d'US-013 (base 9bb0880,
  `sorties/chaine/logs/check-full-US-013-tas-js-1.log:1877`, 2 programmes) et son rejeu seul (`US-013-tas-js.log:74`,
  1 programme). Jamais vu dans les 82 lancements du banc (un simulateur à la fois). Programme en cause non identifié
  (la sonde du test ne le nomme pas).

Critère 5 (20 sur 20) donc pas tenu au sens strict : arrêté là, sans relancer la série ni toucher à l'assertion, pour
décision de Milan (carte pour le programme créé dans la première image du menu à 3 simulateurs, ou critère relu).
