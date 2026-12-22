# US-183 — Voix et cibles de rendu trop lourdes en mémoire (journal du rapport GitHub n° 9)

Enquête du 21-22/12/2026, sans correction. Code mesuré : `chantier/US-183-memoire-pc` partie de `main` (33d1c3b).
Outil : `tools/memoire-cibles.mjs` (crochets WebGL posés avant le jeu, octets comptés par les fonctions de
`js/MemoryInventory.js`, comparés à `__sim.memory()` ; `--voix` : mémoire privée réelle des modèles Piper). Relevés
bruts : `test-results/memoire-cibles/` (non versionné : `pc-ultra-*.json`, `iphone-haut-*.json`, `iphone-bas-*.json`,
`voix-*.json`, journaux `pc-2..4.log`, `iphone-1..2.log`, `voix-1.log`). Chaque banc a pris le verrou GPU
(`tools/verrou-gpu.mjs`, il a attendu US-172 et US-173 avant de démarrer).

## 1. Données du joueur (journal du rapport n° 9, v1117, Ultra, RTX 5070 Ti)

| Poste (Mo) | menu, Campagne | vol F-15, Provence |
|---|---|---|
| textures | 203 | 523 |
| géométries | 25-29 | 301 |
| cibles de rendu | 444-472 | 484 |
| affichage | 16 | 16 |
| canvas 2D | 128 | 40 |
| sons | 40 | 66 |
| voix | 194 | 254 |
| total | 1 053-1 077 | 1 684 |

## 2. Le banc reproduit le journal

Chromium sur la carte graphique, Ultra, fenêtre 1707 x 1000 px CSS à la densité 1,5 (écran 2560 x 1600 à 150 %) :
rapport de pixels donné par la résolution automatique 1,109 au menu (tampon 1893 x 1109), 1,134 en vol (1935 x 1085).
Trois passages (pc-2, pc-3, pc-4) : mêmes valeurs à 0,1 Mo près.

| Étape | cibles (jeu) | cibles (outil) | journal |
|---|---|---|---|
| menu, Campagne | 466,1 | 466,3 | 444-472 |
| vol F-15 Provence, vue extérieure | 454,1 | 454,3 | 484 |
| vol, vue cabine (passe du HUD en plus) | 478,2 | 478,3 | 484 |
| menu après le vol | 438,1 | 438,3 | 444 |

L'outil retrouve l'inventaire du jeu à 0,2 Mo près : l'inventaire compte juste. Le poste « voix » vaut 0 au banc
(réseau extérieur coupé, voix non téléchargées) : mesuré à part (§ 4).

Ces relevés du 21/12/2026 sont faits **en ligne droite** (`placeInFlight` à 3 000 ft, 350 kt, cap 140, 15 s à 80 % des
gaz) : gardés en comparaison. Ils sont refaits ci-dessous (§ 2 bis) avec le vol réaliste demandé par Milan le 22/12/2026.

## 2 bis. Vol réaliste du F-15 (22/12/2026)

Pilote commun des mesures en vol (`tests/helpers/vol-realiste.js`, branche `chantier/vol-mesure-realiste`, repris ici
par `git cherry-pick`) : partie ouverte par les vrais boutons (Vol libre, Provence, LFMA, F-15, départ en piste),
décollage, 180 s de temps simulé **en temps réel** (graine 1), relevé de l'inventaire toutes les 15 s, cibles une par
une à mi-vol (demi-boucle, 2 582 m sol) et en fin de vol dans les deux vues. Vol obtenu, identique sur les trois bancs :
93 % du temps en postcombustion, -2,3 à 9,2 g, inclinaison jusqu'à 180°, jamais plus de 7,7 s en ligne droite, 14 à 15
blocs de 2 km survolés (2 retours), virages serrés x3, piqué, montée, demi-boucles x2, boucle, tonneau, passages bas
sur Aix et l'étang de Berre, aucun crash, aucune erreur de page. Relevés : `pc-vol-realiste-1.log`,
`iphone-vol-realiste-1.log` (Bas), `iphone-vol-realiste-2.log` (Haut) et leurs `.json`.

| Poste (Mo), vol F-15 Provence | PC Ultra, ligne droite (21/12) | PC Ultra, vol réaliste (pic) | journal n° 9 |
|---|---|---|---|
| cibles de rendu (extérieure / cabine) | 454,1 / 478,2 | 454,1 / 478,2 | 484 |
| géométries | 271,8 à 275,9 | 290,2 (pic du vol), 298,6 en fin | 301 |
| textures | 388,8 | 388,8 | 523 |
| sons | 54,3 à 54,8 | 54,2 | 66 |
| canvas 2D | 37,7 | 37,7 | 40 |
| total (sans voix) | 1 225 à 1 251 | 1 241 (pic), 1 273 en cabine en fin | 1 430 sans voix |

- **Cibles de rendu : inchangées** par le vol réaliste (aucune variation pendant les 180 s, même liste cible par cible) :
  elles suivent la taille de l'écran, le préréglage et la vue, pas le décor ni les figures. Toute l'analyse du § 3 tient.
- **Géométries : +15 à +23 Mo** par rapport à la ligne droite (le décor balayé charge plus de blocs) ; le vol réaliste
  rejoint le journal (299 contre 301). Montée régulière de 268 (au sol) à 299 Mo, sans palier : à suivre dans US-177.
- Textures : 389 au banc contre 523 au journal, en ligne droite comme en vol réaliste : l'écart (134 Mo) ne vient pas du
  vol (non élucidé ici : partie plus longue, autre aérodrome, multijoueur, ou textures du réseau coupées au banc).

**Profil iPhone : le vol réaliste change le constat.**

| Poste (Mo), vol F-15 Provence | iPhone Bas, ligne droite | iPhone Bas, vol réaliste | iPhone Haut, ligne droite | iPhone Haut, vol réaliste |
|---|---|---|---|---|
| géométries | 99,7 à 100,1 | 93 (au sol) → **198,6** (pic) → 199,1 en fin | 150,2 à 152,1 | 132 (au sol) → **233,9** en fin |
| cibles de rendu | 8,3 | 8,3 | 42,6 | 42,6 à 44,7 |
| textures | 119,2 | 119,2 | 119,4 | 119,4 |
| total | 267,5 à 268,8 | **369,3** (pic), 366,8 au menu après le vol | 352,5 à 354,4 | **440,1** en fin, 437,8 au menu après le vol |

Sur iPhone, les géométries **doublent** en vol réaliste (+99 Mo en Bas, +82 Mo en Haut) et **ne redescendent pas au
retour au menu** (199 et 232 Mo). Au préréglage Haut (choix du joueur, plafond de l'iPhone), le total passe le budget
de 400 Mo d'ENF-1 à partir de 83 s de vol (402,9 Mo) et finit à 440 Mo ; en Bas (choix automatique), 369 Mo, à 31 Mo
du budget. Le budget des géométries n'est pas un poste d'ENF-1 (textures 200, canvas 64, sons 32, cibles 32) : seul le
total est jugé. `tests/e2e/iphone.spec.js` ne voit pas ce cas (vol court, sans figures). Hors du champ d'US-183 (voix et
cibles) : relève d'US-177 (géométries en vol) ; signalé à Milan.

## 3. Cibles de rendu, une par une (Ultra, vol, vue cabine, 478 Mo)

| Mo | Cible | Taille, format, échantillons | Raison (pile du jeu) |
|---|---|---|---|
| 128 | carte d'ombre du soleil (décor, ±120 m) | 4096² RGBA8 (profondeur empaquetée) + 4096² DEPTH24 | ombres de three.js r174 (`WebGLShadowMap`), `Graphics.js:612` |
| 128 | carte d'ombre fine (avion ±12 m, cabine ±6 m) | 4096² RGBA8 + 4096² DEPTH24 | idem, `detailLight` |
| 64,1 | scène multi-échantillonnée | 1935x1085 RGBA16F x4 | `Graphics.js:669` (MSAA 4x) |
| 32 | profondeur de la scène multi-échantillonnée | 1935x1085 DEPTH24 x4 | idem |
| 16 | scène résolue (lue par les passes) | 1935x1085 RGBA16F | idem |
| 8 | texture de profondeur (TAA, AO, nuages) | 1935x1085 DEPTH24 | `_resetSceneTarget` |
| 32 | historique du lissage temporel (2) | 2 x 1935x1085 RGBA16F | `TemporalAA.js:232` |
| 16 + 8 | copie de l'image lissée pour le HUD + sa profondeur | 1935x1085 RGBA16F + DEPTH24 | `HudPass` (`Graphics.js:155`), vue cabine seulement |
| 16 | nuages volumiques (courant x2, historique x2) | 4 x 968x543 RGBA16F | `VolumetricClouds.js:420-421` |
| 2 | occlusion ambiante | 968x543 RG16F | `Lighting.js:370` |
| 12 + 6 | cube du ciel + 6 profondeurs | 512²x6 RGBA16F + 6 x 512² DEPTH24 | `Graphics.js:636` (`redrawSky`) |
| 3 + 1,5 | flou lumineux (bloom) + 3 profondeurs | 3 x 484x272 RGBA16F + 3 x DEPTH24 | `Graphics.js:261-277` |
| 3 | PMREM de l'éclairage du ciel (2 cibles) | 2 x 384x512 RGBA16F | `Lighting.js:153` |
| 0,8 | cube de l'environnement | 128²x6 RGBA16F | `Lighting.js:116` |

Constats :
- **Ombres : 256 Mo, 54 % des cibles.** Deux cartes de 4096 au réglage Ultra (`Settings.js` : `shadows: 4096`), chacune
  en double : three.js r174 écrit la profondeur empaquetée dans une couleur RGBA8 (64 Mo) et garde en plus un tampon de
  profondeur de même taille (64 Mo). La carte fine couvre ±12 m (avion) : à 4096, 0,59 cm par texel (le code vise
  « ~1 cm », `Graphics.js:419`, obtenu à 2048).
- **MSAA 4x par-dessus le lissage temporel : 96 Mo** (couleur 64 + profondeur 32). Le TAA s'en sert : son décalage
  n'est que de ±0,25 px parce que le MSAA lisse déjà les bords (`TemporalAA.js:12, 54`).
- **Profondeurs inutiles probables : 7,5 Mo** (6 profondeurs 512² du cube du ciel, 3 du bloom). Non vérifié que le
  ciel se dessine sans test de profondeur.
- **Doublons** : aucune cible en double au sens strict. Pleine résolution sans besoin évident : la profondeur de la
  passe du HUD (8 Mo, à vérifier).
- **Au menu** : tout ce qui est alloué au menu y sert (le menu dessine l'aérodrome en direct derrière lui, à 30 i/s,
  ombres comprises), sauf, probablement, la carte d'ombre fine (128 Mo : avion seulement, pas d'avion au menu ; à
  vérifier) et 28 Mo de cibles créées par `precompilePasses` (menu Campagne 466 contre 438 au menu après le vol).
  Les nuages volumiques et la passe du HUD sont rendus au retour au menu (absents de « menu après le vol »).

### Selon la densité d'écran (Ultra, vol, vue cabine)

| Rapport de pixels | Pleine résolution | Demi / quart | Fixe (ombres, ciel) | Total |
|---|---|---|---|---|
| 1,13 (mesuré, densité 1,5, résolution automatique) | 176 | 22,5 | 279,7 | **478** |
| 1,5 (calculé : 2561 x 1500, x1,83 des pixels) | 322 | 41 | 279,7 | **643** |

(Calcul : les cibles plein écran et demi-écran suivent le nombre de pixels ; les ombres et le ciel n'en dépendent
pas. La résolution automatique de ce poste ne monte pas à 1,5 à cette taille de fenêtre : cas d'un joueur qui fixe
la résolution à la main.)

### Profil iPhone (WebKit, iPhone 13, 390 x 664 px au rapport 1)

| Préréglage | menu Campagne | vol F-15 Provence | dont ombres | dont MSAA |
|---|---|---|---|---|
| Haut (plafond iPhone) | 32,4 | 42,6 | 16 (2 x 1024 : 4 + 4) | 6 (x2) |
| Bas (choix automatique) | 12,0 | 8,3 | 0 | 0 |

(Relevés en ligne droite du 21/12/2026 ; en vol réaliste, mêmes cibles : 8,3 Mo en Bas, 42,6 à 44,7 en Haut, § 2 bis.)
Sur iPhone, les cibles ne sont pas le problème (8 à 45 Mo sur un budget de 400) ; les voix y sont coupées d'office
(`voiceStartup`, `setLowMemory`) ; le poste lourd y est la géométrie (100 à 152 Mo en ligne droite, **199 à 234 Mo en
vol réaliste**) et les textures (119 Mo).

## 4. Voix

- Ce ne sont pas des sons enregistrés : ce sont des modèles de synthèse Piper (`.onnx`), téléchargés de Hugging Face,
  préparés dans un fil de calcul (`VoiceWorker.js`, ONNX Runtime 1.18 en wasm, un fil). Aucune phrase de la radio
  n'est gardée décodée : chaque message est calculé puis joué par un `AudioBuffer` créé pour lui (`RadioVoices._play`)
  et libéré après. Seule exception : les 14 phrases d'alarme du F-15 (`F15Warnings._prepare`), calculées une fois et
  gardées en `AudioBuffer` mono 22 050 Hz (environ 25 s en tout, ~2 Mo, estimé, non mesuré : comptées dans « sons »).
- Fichiers (8 modèles déclarés, `RadioVoices.js:23-31`) ; en partie française : 3 préparés à l'ouverture de la page
  (`preload`, rôles pilote `fr_FR-tom-medium` 60,6 Mo, tour, info et ATIS `fr_FR-siwis-medium` 60,3 Mo, sol et
  approche `fr_FR-upmc-medium` 73,2 Mo) = **194,1 Mo : le chiffre du journal au menu** ; en vol F-15 s'y ajoute
  `en_GB-jenny_dioco-medium` 60,3 Mo (alarmes) = **254,4 Mo : le chiffre du journal en vol**. Le journal compte la
  taille des fichiers `.onnx` (`loadedBytes`) ; ils ne sont pas compressés (poids en flottants).
- Coût réel (Chromium, mémoire privée des processus de rendu, page vide, fil de calcul seul, `--voix`) :

| Étape | Mo privés | durée |
|---|---|---|
| page seule, fil créé | 86 | |
| + tom préparé (avec ONNX Runtime et le phonétiseur) | 418 | 4,1 s (téléchargé) |
| + siwis | 491 | 2,8 s |
| + upmc | 614 | 3,3 s |
| + jenny | 673 | 2,7 s |
| + une phrase par modèle (5,9 / 4,9 / 4,5 / 1,2 s de parole) | 797 à 801 | 3,2 / 1,4 / 1,3 / 0,3 s |
| fil arrêté | 100 | |
| nouveau fil : tom relu du cache et préparé | 410 | 2,2 s |
| puis sa première phrase | 539 | 3,2 s |

  Les trois voix françaises coûtent ~530 Mo réels au menu (journal : 194), les quatre ~715 Mo après leurs premières
  phrases (journal : 254). L'inventaire du jeu sous-estime donc la voix d'un facteur 2,7 à 2,8. Tout revient à l'arrêt
  du fil (100 Mo).
- Phrases réellement dites : au menu, aucune (les modèles sont prêts pour rien tant qu'on ne vole pas). En vol, le
  pilote et les contrôleurs ne parlent que si le joueur appelle (ou une leçon) ; le modèle des alarmes du F-15 est
  chargé dès le début du vol pour préparer 14 phrases fixes, même si aucune alarme ne sonne.

## 5. Corrections proposées (aucune faite)

| # | Correction | Gain (Ultra, PC) | Effet visible ou sonore | Risque d'à-coup |
|---|---|---|---|---|
| V1 | Phrases d'alarme du F-15 livrées en fichiers son (même voix, calculées une fois au banc), plus de modèle jenny | 60 Mo inventaire, ~60 à 130 Mo réels, en vol F-15 | aucun (mêmes phrases) | aucun (sons courts décodés au chargement) |
| V2 | Voix réalistes préparées au départ du vol, pas à l'ouverture de la page ; fil de calcul arrêté au retour au menu | 194 Mo inventaire, ~530 Mo réels, au menu | aucun ; premier message en vol prêt après ~2,2 s de préparation depuis le cache | aucun sur l'image (fil de calcul) ; risque : premier message retardé si le joueur appelle dès la mise en place |
| V3 | Un seul modèle français à plusieurs voix (distribution « mémoire comptée » de l'iPhone, `LOW_MEMORY_CAST`) | 121 Mo inventaire, ~200 Mo réels | voix moins variées (pilote et contrôleurs du même modèle) | aucun |
| V4 | Inventaire : compter le coût réel d'un modèle préparé, pas la taille du fichier | 0 (justesse du journal) | aucun | aucun |
| C1 | Carte d'ombre fine à la moitié du réglage (2048 en Ultra) | 96 Mo, menu et vol | ombre de l'avion à 1,2 cm par texel au lieu de 0,6 (celle de Haut aujourd'hui) | aucun (refaite au changement de réglage, comme aujourd'hui) |
| C2 | Cartes d'ombre en profondeur seule (texture de profondeur, sans la couleur RGBA8) : réglage de three.js à patcher ou version plus récente (non relu) | 128 Mo (64 par carte de 4096 ; 80 Mo après C1) | aucun attendu (même précision 24 bits) | programmes d'ombre recompilés : à juger par test:images |
| C3 | MSAA 2x au lieu de 4x quand le lissage temporel est actif (Haut et Ultra) | 48 Mo (au rapport 1,5 : 88 Mo) | bords un peu moins lisses ; à compenser peut-être par le décalage du TAA (±0,25 px, réglé pour le MSAA) | aucun : seule la cible de la scène est refaite au changement de réglage |
| C4 | Sans tampon de profondeur : cube du ciel (6) et bloom (3) | 7,5 Mo | aucun, si le ciel se dessine sans test de profondeur (à vérifier) | aucun |
| C5 | Carte d'ombre fine coupée au menu (pas d'avion à ombrer, à vérifier) | 128 Mo au menu (32 après C1) | aucun au menu | carte recréée au départ du vol, déjà dans le chargement |

Ensemble C1 + C2 + C3 + C4 : cibles en vol de 478 à ~246 Mo (Ultra, rapport 1,13) ; voix V1 + V2 : 0 au menu, 194
en vol (inventaire). Journal du joueur estimé : menu ~1 053 → ~620 Mo, vol ~1 684 → ~1 390 Mo (inventaire).

## 6. Ce qui reste ouvert

- La carte d'ombre fine sert-elle au menu (C5) ? Le menu survole l'aérodrome : un avion garé peut y porter une ombre.
- La passe du HUD a-t-elle besoin de sa profondeur (8 Mo) ? Indice : `HudPass.render` (`Graphics.js:162`) écrit « la
  cible du HUD n'a pas la profondeur de la scène : test fait dans le shader » (profondeur de la scène lue dans
  `tHudDepth`) ; le tampon de profondeur de sa propre cible semble donc inutile (non vérifié par une mesure d'image).
- Géométries sur iPhone en vol réaliste (§ 2 bis) : 199 à 234 Mo, total au-delà de 400 Mo en Haut, non rendues au
  menu ; à confier à US-177.
- Textures : 389 Mo au banc contre 523 au journal (§ 2 bis), écart non expliqué.
- Les mesures de la voix sont faites sur page vide : la part d'ONNX Runtime et du phonétiseur (~270 Mo avec le
  premier modèle) n'est pas séparée de celle du modèle.
- « sons » (40 à 66 Mo sur PC, 22 à 27 sur iPhone à 24 kHz) : non étudié ici.

## 7. Critères proposés à Milan

Critères Gherkin des corrections (V1 à V4, C1 à C5) : carte US-183 de `docs/backlog.md`. Mesure de contrôle commune :
`node tools/memoire-cibles.mjs --profil=pc` (Ultra, 1707 x 1000 à la densité 1,5, vol réaliste de 180 s en temps réel)
et `--profil=iphone [--preset=haut]`, sous le verrou GPU.

## 8. Corrections faites (22-23/12/2026, décision de Milan du 22/12/2026)

Retenues : V1, V2, V4, C1, C3, C4, C5 ; écartées : C2 et V3. **Voix faites (V1, V2, V4) ; cibles (C1, C3, C4, C5) en
attente** : sans C2, la cible de 250 Mo n'est pas tenable d'après le calcul de cette note (478,2 − 96 − 48 − 7,5 =
**326,7 Mo**, § 3 et § 5 ; 318,7 Mo même avec la profondeur de la passe du HUD, § 6). Signalé à Milan avant de coder
les cibles : cible à redire (par exemple ~330 Mo avec C1 + C3 + C4), ou C2 repris (~246 Mo), ou un autre levier.

- **V1** (`js/F15Phrases.js`, `js/F15Warnings.js`, `tools/alarmes-f15-voix.mjs`) : 12 phrases d'alarme calculées une
  fois par `js/VoiceWorker.js` tel quel dans Chromium, même voix (`en_GB-jenny_dioco-medium`, locuteur 0), même débit
  (0,85), même niveau (efficace 0,085, crête 0,4), jouées comme avant (débit 1,08, bande du casque). Fichiers :
  `asset/sounds/f15/voix-<clé>.wav`, 19,0 s de parole en tout, WAV 816 Ko (original du dépôt), publiés en Opus 215 Ko et
  AAC 215 Ko ; relevé `tools/alarmes-f15-voix.json`. Plus aucun modèle de synthèse chargé pour les alarmes. Sons décodés
  du F-15 : +4,2 Mo au pic du vol (54,2 → 58,4 Mo, tampons à 48 kHz), contre 60 Mo de fichier et 59 Mo réels mesurés
  pour le modèle jenny (relevé du 22/12, ci-dessous). Sur iPhone, les alarmes passent elles aussi de la voix de
  l'ordinateur à la voix Jenny (~2 Mo de sons à 24 kHz, non mesuré au profil iPhone).
- **V2** (`RadioVoices.enterGame` / `leaveGame`, appelés par `closeMainMenu` / `openMainMenu`) : vrai jeu sans mode test,
  réseau ouvert, Ultra, 1707 x 1000 à 1,5 (`node tools/memoire-cibles.mjs --voix-jeu [--copie=…]`, sous le verrou GPU) :

| Étape | avant (main 75522d4) | après |
|---|---|---|
| menu, 20 s après l'ouverture | 1 fil des voix, 1 180 Mo privés, poste « voix » 194 Mo | **0 fil, 687 Mo**, 0 |
| sortie du menu (Vol libre, même carte : choix de l'aérodrome), 25 s | 1 fil, 1 105 Mo, 194 | 1 fil, 1 199 Mo, 508 (trois modèles préparés) |
| retour au menu, 10 s | 1 fil, 1 075 Mo, 194 | **0 fil, 688 Mo**, 0 |

  Au menu : **−493 Mo** de mémoire privée (−387 au retour d'un vol). Les modèles sont relus du cache du navigateur à la
  sortie du menu (1,98 s pour le premier, relevé ci-dessous) : prêts bien avant la mise en place. Premier lancement
  (rien dans le cache) : le téléchargement (~194 Mo) commence à la sortie du menu et non plus à l'ouverture de la page.
- **V4** (`MemoryInventory.voiceModelBytes`) : 252 Mo pour le premier modèle (ONNX Runtime et phonétiseur compris),
  1,32 fois le fichier par modèle suivant, +100 Mo après la première phrase d'un fil, 0 sans fil. Relevé du 22/12
  (`--voix`, après la correction) : 0 % / +1 % / −4 % / 0 % pour 1 à 4 modèles préparés, −1 à 0 % après les phrases,
  +6 % puis +13 % pour un fil neuf (premier modèle relu du cache, puis première phrase : +69 Mo ce jour-là, +129 le
  21/12) ; dans le vrai jeu, 508 Mo d'inventaire pour 512 Mo mesurés (1 199 − 687). Critère des 20 % tenu partout.
- Vol réaliste du F-15 (`--profil=pc`, Ultra, 1707 x 1000 à 1,5, Provence, 180 s en temps réel, même vol que le § 2 bis :
  93 % de postcombustion, −2,34 à 9,17 g, 15 blocs, aucune erreur de page), mode test (voix muettes, poste « voix » à 0
  avant comme après) : cibles inchangées (466,1 au menu, 454,1 / 478,2 en vol, 438,1 au menu après le vol : C1 à C5 pas
  faits) ; sons 58,4 Mo au pic (54,2 avant : V1) ; total au pic 1 245 Mo (1 241 avant).
