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

Sur iPhone, les cibles ne sont pas le problème (8 à 43 Mo sur un budget de 400) ; les voix y sont coupées d'office
(`voiceStartup`, `setLowMemory`) ; le poste lourd y est la géométrie (100 à 152 Mo en vol) et les textures (119 Mo).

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
- La passe du HUD a-t-elle besoin de sa profondeur (8 Mo) ?
- Les mesures de la voix sont faites sur page vide : la part d'ONNX Runtime et du phonétiseur (~270 Mo avec le
  premier modèle) n'est pas séparée de celle du modèle.
- « sons » (40 à 66 Mo sur PC, 22 à 27 sur iPhone à 24 kHz) : non étudié ici.
